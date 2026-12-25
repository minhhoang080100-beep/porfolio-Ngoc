const { test, expect } = require('@playwright/test');
const { mockData, login, tables } = require('./fixtures');

test('mobile admin actions are visible without external fonts', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const errors = await mockData(page);
    await login(page);
    for (const selector of ['.hero-content .admin-edit-btn', '.hero-image .admin-edit-btn',
        '#skillsGrid .admin-item-edit', '#skillsGrid .admin-item-delete']) {
        await expect(page.locator(selector + ' svg')).toBeVisible();
    }
    await page.locator('#skillsGrid .admin-item-edit').click();
    await expect(page.locator('#adminModalClose svg')).toBeVisible();
    await page.locator('#adminModalClose').click();
    await expect(page.locator('.admin-modal-overlay')).toBeHidden();
    expect(errors).toEqual([]);
});

for (const failRefresh of [false, true]) {
    test(failRefresh ? 'failed refresh locks only stale skills until retry' : 'a saved skill stays locked until its new value is rendered', async ({ page }) => {
        const data = structuredClone(tables);
        const skill = data.skill_items[0];
        const oldTitle = skill.title_en;
        const savedTitle = 'Updated video production';
        const gate = Promise.withResolvers();
        const edits = [];
        let refreshes = 0;
        const errors = await mockData(page, {
            tables: data,
            handle: async (route, table, request) => {
                if (table !== 'skill_items') return false;
                if (request.method() === 'PATCH') {
                    const change = request.postDataJSON();
                    edits.push(change);
                    Object.assign(skill, change);
                    await route.fulfill({ json: [{ id: skill.id }] });
                    return true;
                }
                if (request.method() !== 'GET' || !edits.length) return false;
                refreshes++;
                if (refreshes !== 1) return false;
                await gate.promise;
                if (failRefresh) {
                    await route.fulfill({ status: 503, json: { message: 'Refresh unavailable' } });
                    return true;
                }
                return false;
            }
        });
        await login(page);
        const edit = page.locator('#skillsGrid .admin-item-edit').first();
        const title = page.locator('#skillsGrid h3').first();
        await edit.click();
        await page.locator('#skillTitle').fill(savedTitle);
        await page.locator('#adminModalSave').click();
        try {
            // The write has committed, but the visible card still contains the previous title.
            await expect.poll(() => refreshes).toBe(1);
            await expect(page.locator('.admin-modal-overlay')).toBeHidden();
            await expect(page.locator('#skillsGrid')).toHaveAttribute('aria-busy', 'true');
            await expect(title).toHaveText(oldTitle);
            await expect(edit).toBeDisabled();
            await expect(page.locator('#skills .admin-add-btn')).toBeDisabled();
            await expect(page.locator('.admin-toast.success')).toHaveCount(0);
        } finally {
            gate.resolve();
        }
        if (failRefresh) {
            await expect(page.locator('.admin-toast.error')).toContainText('Thử lại');
            await expect(page.locator('#experienceGrid .admin-item-edit').first()).toBeEnabled();
            await expect(edit).toBeDisabled();
            await expect(title).toHaveText(oldTitle);
            await page.locator('#status-skill_items button').click();
        } else {
            await expect(page.locator('.admin-toast.success')).toContainText('Đã lưu');
        }
        await expect(title).toHaveText(savedTitle);
        await expect(page.locator('#status-skill_items')).toBeHidden();
        await expect(edit).toBeEnabled();
        await edit.click();
        await expect(page.locator('#skillTitle')).toHaveValue(savedTitle);
        expect(refreshes).toBe(failRefresh ? 2 : 1);
        expect(edits).toHaveLength(1);
        expect(errors).toEqual([]);
    });
}

test('an empty DELETE result keeps the project link removal pending until a confirmed retry', async ({ page, baseURL }) => {
    const data = structuredClone(tables);
    const experience = data.experience_items[0];
    const link = {
        id: 77, type: 'text_link', experience_id: experience.id, sort_order: 0,
        url: new URL('/og-image.jpg', baseURL).href, file_path: JSON.stringify({ title: 'Project link' })
    };
    data.album_items = [link];
    const deletions = [];
    const errors = await mockData(page, {
        tables: data,
        handle: async (route, table, request, url) => {
            if (table === 'experience_items' && request.method() === 'PATCH') {
                await route.fulfill({ json: [{ id: experience.id }] });
                return true;
            }
            if (table !== 'album_items' || request.method() !== 'DELETE') return false;
            deletions.push(url.searchParams.get('id'));
            if (deletions.length === 1) {
                await route.fulfill({ json: [] });
            } else {
                data.album_items = [];
                await route.fulfill({ json: [{ id: link.id }] });
            }
            return true;
        }
    });
    await login(page);
    const project = page.locator('[data-source="supabase"] .bento-project-link');
    await expect(project).toHaveText('Project link');
    await page.locator('#experienceGrid .admin-item-edit').first().click();
    const remove = page.locator('#expLinksList .admin-item-delete');
    await expect(remove).toBeEnabled();
    await remove.press('Enter');
    const save = page.locator('#adminModalSave');
    await save.click();
    await expect(page.locator('.admin-toast.error')).toBeVisible();
    await expect(page.locator('.admin-modal-overlay')).toBeVisible();
    await expect(save).toBeEnabled();
    await expect(project).toHaveCount(1);
    expect(deletions).toEqual(['eq.77']);
    await save.click();
    await expect(page.locator('.admin-modal-overlay')).toBeHidden();
    await expect(page.locator('.admin-toast.success')).toContainText('Đã lưu');
    await expect(project).toHaveCount(0);
    expect(deletions).toEqual(['eq.77', 'eq.77']);
    expect(errors).toEqual([]);
});

test('opening a reordered album follows the saved sequence without a reload', async ({ page }) => {
    const data = structuredClone(tables);
    data.album_items = [1, 2, 3].map(id => ({ id, type: 'image', url: '/og-image.jpg?photo=' + id, sort_order: id - 1 }));
    const writes = [];
    const errors = await mockData(page, { tables: data, writes, allowOrderWrites: true });
    await login(page);
    const cards = page.locator('#albumGrid > .masonry-item');
    await cards.first().getByRole('button', { name: 'Đưa xuống sau' }).press('Enter');
    await expect(page.locator('.admin-toast.success')).toContainText('Đã lưu thứ tự');
    expect(writes).toHaveLength(3);
    await expect(cards.first()).toHaveAttribute('data-id', '2');
    const first = cards.first().locator('.album-open');
    await expect(first).toHaveAttribute('data-number', '1');
    await first.press('Enter');
    for (const [index, id] of [2, 1, 3].entries()) {
        if (index) await page.keyboard.press('ArrowRight');
        await expect(page.locator('#modalCounter')).toHaveText('0' + (index + 1) + ' / 03');
        await expect(page.locator('#modalImg')).toHaveAttribute('src', new RegExp('photo=' + id + '$'));
    }
    expect(errors).toEqual([]);
});
