const { test, expect } = require('@playwright/test');
const { PGlite } = require('@electric-sql/pglite');
const { resolve } = require('node:path');
const { schema, migration, owner } = require('../../supabase/tests/fixture.cjs');
const { login, mockData } = require('./fixtures');

// Keep the browser and SDK real, but route their edit payloads only to in-memory
// PostgreSQL. The fixture acts as PostgREST and never connects to a project.
async function testSite(db) {
    await db.exec(schema);
    await db.exec(migration);
    await db.exec(`
        update settings set value = '/Nguyen-Ha-Ngoc-CV.pdf' where key = 'cv_url';
        insert into settings (key, value) values ('contact_phone', '0900000000');
        update experience_items set company = 'Studio', role_vi = 'Diễn viên', year = '2026';
        update album_items set url = '/og-image.jpg', file_path = 'original.jpg', sort_order = 1;
        insert into album_items (type,url,experience_id,file_path,sort_order,category) values
            ('text_link','https://example.com/first',1,'{"title":"Một","title_en":"First","credit":"An"}',1,'campaign'),
            ('text_link','https://example.com/last',1,'{"title":"Hai","title_en":"Last"}',2,'campaign'),
            ('image','/og-image.jpg?second',null,'second.jpg',2,'all');
        alter table album_items add constraint reject_last_link check (file_path not like '%blocked-edit%');
    `);
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [owner]);
    await db.exec('set role authenticated');
    const tables = {};
    const calls = [];
    async function read() {
        for (const table of ['settings', 'album_items', 'experience_items', 'skill_items']) {
            const order = table === 'settings' ? 'id' : 'sort_order,id';
            tables[table] = (await db.query('select * from public.' + table + ' order by ' + order)).rows;
        }
    }
    await read();
    const routes = {
        'rpc/save_portfolio_settings': ['p_changes'],
        'rpc/reorder_portfolio_items': ['p_table', 'p_before', 'p_ids'],
        'rpc/save_portfolio_experience': ['p_action', 'p_original', 'p_links', 'p_changes', 'p_next_links']
    };
    return {
        calls, tables, read,
        async handle(route, table, request) {
            if (!Object.hasOwn(routes, table)) return false;
            const payload = request.postDataJSON();
            calls.push({ table, payload });
            const names = routes[table];
            expect(Object.keys(payload).sort()).toEqual([...names].sort());
            const params = names.map(key => typeof payload[key] === 'string' ? payload[key] : JSON.stringify(payload[key]));
            const sql = 'select public.' + table.slice(4) + '(' + names.map((_, i) => '$' + (i + 1)).join(',') + ') as ok';
            try {
                const result = await db.query(sql, params);
                await read();
                await route.fulfill({ json: result.rows[0].ok });
            } catch (error) {
                await route.fulfill({ status: error.code === 'PT409' ? 409 : 400, json: { code: error.code, message: error.message } });
            }
            return true;
        }
    };
}

test('two tabs preserve unrelated edits and block an older edit to the same field', async ({ page, context }) => {
    const db = new PGlite();
    try {
        const site = await testSite(db);
        const second = await context.newPage();
        const errors = await mockData(page, site);
        const otherErrors = await mockData(second, site);
        for (const tab of [page, second]) {
            await login(tab);
            await tab.locator('.contact-container .admin-edit-btn').click();
            await expect(tab.locator('#editPhone')).toHaveValue('0900000000');
        }
        await page.locator('#editPhone').fill('0911111111');
        await page.locator('#adminModalSave').click();
        await expect(page.locator('#phoneItem')).toContainText('0911111111');
        await second.locator('#editEmail').fill('other@example.com');
        await second.locator('#adminModalSave').click();
        await expect(second.locator('#emailItem')).toContainText('other@example.com');
        await expect(second.locator('#phoneItem')).toContainText('0911111111');
        expect(site.calls.map(call => call.payload.p_changes.map(row => row.key))).toEqual([['contact_phone'], ['contact_email']]);
        for (const tab of [page, second]) {
            await tab.locator('.contact-container .admin-edit-btn').click();
            await expect(tab.locator('#editPhone')).toHaveValue('0911111111');
        }
        await page.locator('#editPhone').fill('0922222222');
        await page.locator('#adminModalSave').click();
        await expect(page.locator('#phoneItem')).toContainText('0922222222');
        await second.locator('#editPhone').fill('0933333333');
        await second.locator('#adminModalSave').click();
        await expect(second.locator('.admin-toast.error')).toContainText('đã thay đổi');
        await expect(second.locator('#adminModalSave')).toBeDisabled();
        await expect(second.locator('.admin-modal-footer [role="alert"]')).toContainText('sao chép');
        await expect(second.locator('#editPhone')).toHaveValue('0933333333');
        await expect(second.locator('#editPhone')).toBeEnabled();
        await expect(second.locator('#editPhone')).toHaveJSProperty('readOnly', true);
        await second.locator('#adminModalClose').click();
        await expect(second.locator('#phoneItem')).toContainText('0922222222');
        await second.reload();
        await expect(second.locator('#emailItem')).toContainText('other@example.com');
        await expect(second.locator('#phoneItem')).toContainText('0922222222');
        expect([...errors, ...otherErrors]).toEqual([]);
    } finally { await db.close(); }
});

test('a CV upload only goes live after Save, survives reload on all three links and leaves the introduction untouched', async ({ page }) => {
    const db = new PGlite();
    try {
        const site = await testSite(db);
        const uploaded = [];
        const errors = await mockData(page, {
            ...site,
            async handle(route, table, request, url) {
                if (!url.pathname.startsWith('/storage/v1/object/media/')) return site.handle(route, table, request);
                if (request.method() !== 'POST') return false;
                const key = url.pathname.slice('/storage/v1/object/'.length);
                uploaded.push(url.origin + '/storage/v1/object/public/' + key);
                await route.fulfill({ json: { Key: key, Id: 'local-object' } });
                return true;
            }
        });
        await login(page);
        const links = page.locator('[data-cv-link]');
        await expect(links).toHaveCount(3);
        const initial = await links.first().getAttribute('href');
        await page.locator('.contact-container .admin-edit-btn').click();
        await expect(page.locator('#btnUploadCv')).toBeEnabled();
        await page.locator('#cvFileInput').setInputFiles(resolve(__dirname, '../../Nguyen-Ha-Ngoc-CV.pdf'));
        await expect(page.locator('#editCv')).toHaveValue(/\/media\/cv_.*\.pdf$/);
        await expect(links.first()).toHaveAttribute('href', initial);
        expect(site.calls).toHaveLength(0);
        await page.locator('#adminModalSave').click();
        await expect(page.locator('.admin-toast.success')).toContainText('Đã lưu');
        expect(uploaded).toHaveLength(1);
        expect(site.calls[0].payload.p_changes).toEqual([{ key: 'cv_url', previous: '/Nguyen-Ha-Ngoc-CV.pdf', value: uploaded[0] }]);
        await page.locator('.hero-content .admin-edit-btn').click();
        await page.locator('#editIntroVi').fill('Nội dung thử nghiệm');
        await page.locator('#adminModalSave').click();
        await expect(page.locator('.admin-modal-overlay')).toBeHidden();
        expect(site.calls[1].payload.p_changes).toEqual([{ key: 'intro_vi', previous: null, value: 'Nội dung thử nghiệm' }]);
        await page.reload();
        for (const link of await links.all()) await expect(link).toHaveAttribute('href', uploaded[0]);
        await page.locator('#lang-switch').click();
        await expect(page.locator('.intro')).toHaveText('Nội dung thử nghiệm');
        expect(errors).toEqual([]);
    } finally { await db.close(); }
});

test('a failed last link rolls back the whole edit, retry commits once, reorder survives reload and deleting retains media', async ({ page }) => {
    const db = new PGlite();
    try {
        const site = await testSite(db);
        const errors = await mockData(page, site);
        await login(page);
        const group = page.locator('#experienceGrid [data-id="1"]');
        await group.locator('.admin-item-edit').click();
        await page.locator('#expCompany').fill('Studio edited');
        await page.locator('[data-key="id_2"] .admin-item-edit').click();
        await page.locator('#expLinkTitle').fill('Đã đổi');
        await page.locator('[data-key="id_3"] .admin-item-edit').click();
        await page.locator('#expLinkTitle').fill('blocked-edit');
        await page.locator('#adminModalSave').click();
        await expect(page.locator('.admin-toast.error')).toContainText('reject_last_link');
        await site.read();
        expect(site.tables.experience_items[0].company).toBe('Studio');
        expect(JSON.parse(site.tables.album_items.find(row => row.id === 2).file_path).title).toBe('Một');
        await page.locator('[data-key="id_3"] .admin-item-edit').click();
        await page.locator('#expLinkTitle').fill('Đã sửa');
        await page.locator('#adminModalSave').click();
        await expect(group.locator('h3')).toHaveText('Studio edited');
        const first = site.tables.album_items.find(row => row.id === 2);
        expect(first.category).toBe('campaign');
        expect(JSON.parse(first.file_path)).toEqual({ title: 'Đã đổi', title_en: 'First', credit: 'An' });
        await expect(group.locator('.bento-project-link')).toHaveCount(2);
        await page.locator('#albumGrid [data-id="4"] .admin-order-btn').first().click();
        await expect(page.locator('.admin-toast.success')).toContainText('Đã lưu thứ tự');
        await page.reload();
        await expect(page.locator('#albumGrid .masonry-item').first()).toHaveAttribute('data-id', '4');
        await expect(group.locator('h3')).toHaveText('Studio edited');
        page.once('dialog', dialog => dialog.accept());
        await group.locator('.admin-item-delete').click();
        await expect(group).toHaveCount(0);
        expect(site.tables.album_items.map(row => [row.type, row.experience_id])).toEqual([['image', null], ['image', null]]);
        expect(errors).toEqual([]);
    } finally { await db.close(); }
});
