const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const source = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
const clone = value => JSON.parse(JSON.stringify(value));
const settle = async () => { for (let i = 0; i < 4; i++) await new Promise(resolve => setImmediate(resolve)); };
const rejection = message => ({ data: null, error: { code: '42501', message }, status: 403 });

function setup(t, options = {}) {
    const html = '<!doctype html><body><div class="hero-content"></div><div class="hero-image"><img src="old.jpg"></div><div class="contact-container"></div><section id="experience"><h2 class="section-title">Experience</h2><div id="experienceGrid"><div class="bento-card" data-id="1"><h3>Company</h3><p class="role" data-vi="Diễn viên" data-en="Actor">Diễn viên</p><span class="year">2025</span></div></div></section><section id="skills"><h2 class="section-title">Skills</h2><div id="skillsGrid"><div class="skill-card" data-id="1"><i class="fas fa-camera skill-icon"></i><h3>Video</h3><p data-vi="Mô tả" data-en="Description">Mô tả</p></div></div></section><section id="album"><h2 class="section-title">Album</h2><div id="albumGrid"><div class="masonry-item" data-id="20" data-file-path="old.jpg"><button class="album-open">Open</button></div><div class="masonry-item" data-id="21" data-file-path="other.jpg"><button class="album-open">Open</button></div></div></section></body>';
    const dom = new JSDOM(html, { url: 'https://portfolio.example/', runScripts: 'outside-only', pretendToBeVisual: true });
    const w = dom.window, doc = w.document, calls = [], storage = [], inputs = [], sortableOptions = new Map();
    let serial = 100, refreshed = 0;
    const db = {
        settings: [{ key: 'cv_url', value: 'https://example.com/cv.pdf' }, { key: 'intro_vi', value: 'Giới thiệu thật' }, { key: 'hero_subtitle', value: 'Creator "Tên"' }],
        experience_items: [{ id: 1, company: 'Company', role_vi: 'Diễn viên', role_en: 'Actor', year: '2025', sort_order: 0 }],
        skill_items: [{ id: 1, title_en: 'Video', title_vi: null, icon_class: 'fas fa-camera', desc_vi: 'Mô tả', desc_en: 'Description', sort_order: 0 }],
        album_items: [{ id: 10, type: 'text_link', experience_id: 1, url: 'https://example.com/a', file_path: JSON.stringify({ title: 'A' }), sort_order: 0 }, { id: 11, type: 'text_link', experience_id: 1, url: 'https://example.com/b', file_path: JSON.stringify({ title: 'B' }), sort_order: 1 }, { id: 20, type: 'image', experience_id: null, url: 'https://example.com/old.jpg', file_path: 'old.jpg', sort_order: 2 }, { id: 21, type: 'image', experience_id: null, url: 'https://example.com/other.jpg', file_path: 'other.jpg', sort_order: 3 }]
    };
    const client = {
        async rpc(name, args) {
            const call = { action: 'rpc', name, ...clone(args) };
            calls.push(call);
            const response = await options.intercept?.(call, db);
            if (response !== undefined) return response;
            // Check what the UI submitted. The SQL transaction itself is exercised in PGlite.
            if (name === 'save_portfolio_settings') {
                for (const { key, value } of call.p_changes) {
                    const row = db.settings.find(item => item.key === key);
                    if (row) row.value = value;
                    else db.settings.push({ key, value });
                }
            } else if (name === 'reorder_portfolio_items') {
                call.p_ids.forEach((id, index) => { db[call.p_table].find(row => row.id === id).sort_order = index; });
            } else if (name !== 'save_portfolio_experience') throw new Error('Unexpected RPC ' + name);
            return { data: true, error: null, status: 200 };
        },
        from(table) {
            const call = { table, action: 'select', filters: {}, payload: null }; let single = false, limit = null, pending;
            const order = [];
            const q = {
                select() { return q; }, eq(key, value) { call.filters[key] = value; return q; },
                in(key, values) { call.filters[key] = values; return q; }, is(key, value) { call.filters[key] = value; return q; },
                order(key, options) { order.push([key, options?.ascending === false]); return q; }, limit(n) { limit = n; return q; }, single() { single = true; return q; },
                update(payload) { call.action = 'update'; call.payload = payload; return q; }, insert(payload) { call.action = 'insert'; call.payload = payload; return q; },
                upsert(payload) { call.action = 'upsert'; call.payload = payload; return q; }, delete() { call.action = 'delete'; return q; },
                then(resolve, reject) {
                    pending ||= (async () => {
                        calls.push(clone(call));
                        const intercepted = await options.intercept?.(call, db); if (intercepted !== undefined) return intercepted;
                        let rows = db[table].filter(row => Object.entries(call.filters).every(([key, value]) =>
                            Array.isArray(value) ? value.some(id => String(row[key]) === String(id)) : String(row[key]) === String(value)));
                        if (call.action === 'insert') { rows = (Array.isArray(call.payload) ? call.payload : [call.payload]).map(value => ({ ...clone(value), id: ++serial })); db[table].push(...rows); }
                        else if (call.action === 'update') rows.forEach(row => Object.assign(row, clone(call.payload)));
                        else if (call.action === 'delete') db[table] = db[table].filter(row => !rows.includes(row));
                        else if (call.action === 'upsert') {
                            rows = (Array.isArray(call.payload) ? call.payload : [call.payload]).map(value => { let row = db[table].find(item => item.key === value.key); if (row) Object.assign(row, clone(value)); else { row = clone(value); db[table].push(row); } return row; });
                        }
                        for (const [key, desc] of order.reverse()) rows = [...rows].sort((a, b) => (a[key] - b[key]) * (desc ? -1 : 1));
                        if (limit !== null) rows = rows.slice(0, limit);
                        return { data: clone(single ? rows[0] : rows), error: null, status: 200 };
                    })();
                    return pending.then(resolve, reject);
                }
            }; return q;
        },
        storage: { from(bucket) { return {
            async upload(filePath, file) { const call = { action: 'upload', bucket, path: filePath, name: file.name }; storage.push(call); return await options.storage?.(call) || { data: { path: filePath }, error: null }; },
            getPublicUrl(filePath) { return { data: { publicUrl: 'https://ppzosahycxznuxeerfts.supabase.co/storage/v1/object/public/' + bucket + '/' + filePath } }; },
            async remove(paths) { const call = { action: 'remove', bucket, paths: [...paths] }; storage.push(call); return await options.storage?.(call) || { data: [], error: null }; }
        }; } }
    };
    const createElement = doc.createElement.bind(doc);
    doc.createElement = (tag, ...args) => { const element = createElement(tag, ...args); if (tag === 'input') inputs.push(element); return element; };
    w.fetch = () => { throw new Error('Tests must not access network'); };
    w.PortfolioAuth = { isOwner: true, client };
    w.getPortfolioRows = table => {
        const rows = (options.loaded || db)[table === 'project_links' ? 'album_items' : table];
        if (table === 'project_links' || table === 'album_items') return clone(rows.filter(row => (row.type === 'text_link') === (table === 'project_links')));
        return clone(rows);
    };
    w.Sortable = { create: (grid, config) => { sortableOptions.set(grid.id, config); return { option(key, value) { config[key] = value; } }; } };
    w.translations = { vi: { hero_subtitle: 'Default', hero_intro: 'Default VI' }, en: { hero_intro: 'Default EN' } };
    w.fetchDynamicData = async () => { refreshed++; return options.refresh?.(); };
    w.confirm = () => true;
    w.eval(source('portfolio-core.js')); w.eval(source('admin-mode.js'));
    t.after(async () => { doc.getElementById('adminModalClose')?.click(); await settle(); w.close(); });
    return { w, doc, db, calls, storage, inputs, sortableOptions, refreshed: () => refreshed, get: id => doc.getElementById(id), click: selector => doc.querySelector(selector).click(), toast: () => doc.querySelector('.admin-toast').textContent };
}

test('editing a pinned CV experience retains both languages and saves its links and visibility in one setting', async t => {
    const f = setup(t);
    const card = f.doc.createElement('div');
    card.className = 'bento-card';
    card.dataset.cvKey = 'cv_eyeplus';
    card.innerHTML = '<h3>Eyeplus Media</h3><p class="role" data-vi="Diễn viên" data-en="Actor">Actor</p>' +
        '<span class="year" data-vi="2026 – Nay" data-en="2026 – Present">2026 – Present</span>' +
        '<a class="bento-project-link" href="https://example.com/a" data-preview-image="https://example.com/a.jpg"><span data-vi="Kênh" data-en="Channel">Channel</span></a>';
    f.get('experienceGrid').prepend(card);
    const refreshed = failed => f.w.dispatchEvent(new f.w.CustomEvent('dynamicDataLoaded', { detail: { selected: ['settings'], failed } }));
    refreshed(['settings']);
    assert.equal(card.querySelector('button').disabled, true);
    refreshed([]);
    assert.equal(card.querySelectorAll('button').length, 1);
    card.querySelector('button').click();
    assert.equal(f.calls.length, 0);
    assert.equal(f.get('expYear').value, '2026 – Nay');
    assert.equal(f.get('expYearEn').value, '2026 – Present');
    f.get('expHidden').click();
    f.get('expCompany').value = '  Eyeplus  ';
    f.get('expRoleVi').value = 'Diễn viên phim ngắn';
    f.click('#expLinksList .admin-item-edit');
    assert.equal(f.get('expLinkTitle').value, 'Kênh');
    assert.equal(f.get('expLinkTitleEn').value, 'Channel');
    f.get('expLinkTitleEn').value = 'New channel';
    f.get('btnAddExpLink').click(); await settle();
    f.get('expLinkTitle').value = 'Video';
    f.get('expLinkUrl').value = 'javascript:alert(1)';
    f.get('adminModalSave').click(); await settle();
    assert.equal(f.calls.length, 0);
    f.get('expLinkUrl').value = 'https://example.com/b';
    f.get('adminModalSave').click(); await settle();
    assert.deepEqual(f.calls.map(call => call.name), ['save_portfolio_settings']);
    const saved = JSON.parse(f.db.settings.find(row => row.key === 'cv_eyeplus').value);
    assert.deepEqual(saved, {
        company: 'Eyeplus', role_vi: 'Diễn viên phim ngắn', role_en: 'Actor', year: '2026 – Nay', year_en: '2026 – Present', hidden: true,
        links: [
            { title: 'Kênh', title_en: 'New channel', url: 'https://example.com/a', preview_image: 'https://example.com/a.jpg' },
            { title: 'Video', title_en: '', url: 'https://example.com/b', preview_image: '' }
        ]
    });
});

test('the owner can recover a hidden CV card and reset the override after confirmation', async t => {
    const f = setup(t);
    f.db.settings.push({ key: 'cv_vfc', value: '{"company":"VFC","role_vi":"Diễn viên","hidden":true,"links":[]}' });
    f.get('experienceGrid').insertAdjacentHTML('afterbegin',
        '<div class="bento-card" data-cv-key="cv_vfc" data-cv-edited="true" data-cv-hidden="true" hidden><h3>VFC</h3><p class="role" data-vi="Diễn viên"></p></div>');
    const card = f.get('experienceGrid').firstElementChild;
    f.w.dispatchEvent(new f.w.Event('dynamicDataLoaded'));
    assert.equal(card.hidden, false);
    assert.match(card.textContent, /Đang ẩn/);
    card.querySelector('button').click();
    assert.equal(f.get('expHidden').checked, true);
    f.w.confirm = () => false;
    f.get('expReset').click(); await settle();
    assert.equal(f.calls.length, 0);
    f.w.confirm = () => true;
    f.get('expReset').click(); await settle();
    assert.equal(f.db.settings.find(row => row.key === 'cv_vfc').value, '');
    assert.equal(f.calls.length, 1);
});

test('editing A then B preserves both stable IDs and the draft of A', async t => {
    const f = setup(t); f.click('#experienceGrid .admin-item-edit'); await settle();
    f.click('[data-key="id_10"] .admin-item-edit'); f.get('expLinkTitle').value = 'A changed';
    f.click('[data-key="id_10"] .admin-item-edit'); assert.equal(f.get('expLinkTitle').value, 'A changed');
    f.click('[data-key="id_11"] .admin-item-edit'); await settle(); f.get('adminModalSave').click(); await settle();
    const change = f.calls.find(call => call.name === 'save_portfolio_experience');
    assert.deepEqual(change.p_next_links.map(row => row.id), [10, 11]);
    assert.equal(JSON.parse(change.p_next_links[0].file_path).title, 'A changed');
    assert.equal(change.p_next_links[1].file_path, f.db.album_items[1].file_path);
    assert.deepEqual(change.p_changes, {});
    assert.equal(f.calls.filter(call => call.action !== 'select').length, 1);
});

test('a rejected experience and two links are retried as one transaction with the same payload', async t => {
    let rejected = false;
    const f = setup(t, { intercept: call => { if (call.action === 'rpc' && !rejected) { rejected = true; return rejection('Link rejected'); } } });
    f.click('#experience .admin-add-btn'); f.get('expCompany').value = 'New'; f.get('expRoleVi').value = 'Role';
    for (const title of ['First', 'Second']) { f.get('expLinkTitle').value = title; f.get('expLinkUrl').value = 'https://example.com/' + title; f.get('btnAddExpLink').click(); await settle(); }
    f.get('adminModalSave').click(); await settle();
    assert.equal(f.refreshed(), 0); assert.match(f.toast(), /Link rejected/); assert.equal(f.get('adminModalSave').disabled, false);
    f.get('adminModalSave').click(); await settle();
    assert.equal(f.refreshed(), 1);
    assert.equal(f.calls.length, 2);
    assert.deepEqual(f.calls[1], f.calls[0]);
    const { name, p_original, p_changes, p_next_links } = f.calls[1];
    assert.equal(name, 'save_portfolio_experience');
    assert.equal(p_original, null);
    assert.equal(p_changes.company, 'New');
    assert.deepEqual(p_next_links.map(row => [row.id, JSON.parse(row.file_path).title]), [[null, 'First'], [null, 'Second']]);
});

test('skill rejection restores the shared Save button and permits retry', async t => {
    let fail = true;
    const f = setup(t, { intercept: call => call.table === 'skill_items' && call.action === 'update' && fail ? rejection('Skill denied') : undefined });
    f.click('#skillsGrid .admin-item-edit'); f.get('skillTitle').value = 'Edited'; f.get('adminModalSave').click(); await settle();
    assert.equal(f.get('adminModalSave').disabled, false); assert.match(f.toast(), /Skill denied/); assert.equal(f.refreshed(), 0);
    fail = false; f.get('adminModalSave').click(); await settle(); assert.equal(f.refreshed(), 1);
});

test('saving locks stale controls until the new skill card arrives, even during a partial render', async t => {
    let release;
    const pending = new Promise(resolve => { release = resolve; });
    const f = setup(t, { refresh: () => pending });
    const edit = () => f.doc.querySelector('#skillsGrid .admin-item-edit');
    edit().click(); f.get('skillTitle').value = 'New title'; f.get('adminModalSave').click(); await settle();
    assert.equal(f.db.skill_items[0].title_en, 'New title');
    assert.equal(f.refreshed(), 1);
    assert.equal(edit().disabled, true);
    edit().click();
    assert.equal(f.doc.querySelector('.admin-modal-overlay').hidden, true);
    const card = f.doc.querySelector('#skillsGrid .skill-card').cloneNode(true);
    card.querySelector('.admin-item-controls').remove();
    card.querySelector('h3').textContent = f.db.skill_items[0].title_en;
    f.get('skillsGrid').replaceChildren(card); await settle();
    assert.equal(edit().disabled, true);
    release({ failed: [] }); await settle();
    assert.equal(edit().disabled, false);
    edit().click(); assert.equal(f.get('skillTitle').value, 'New title');
    f.get('skillDescEn').value = 'Updated description'; f.get('adminModalSave').click(); await settle();
    assert.equal(f.db.skill_items[0].title_en, 'New title');
    assert.equal(f.db.skill_items[0].desc_en, 'Updated description');
});

test('a failed refresh locks only stale sections and a successful retry unlocks its own controls', async t => {
    const f = setup(t, { refresh: () => ({ failed: ['settings', 'skill_items'] }) });
    f.click('#skillsGrid .admin-item-edit'); f.get('skillTitle').value = 'New title'; f.get('adminModalSave').click(); await settle();
    const edit = f.doc.querySelector('#skillsGrid .admin-item-edit');
    const retry = (selected, failed) => f.w.dispatchEvent(new f.w.CustomEvent('dynamicDataLoaded', { detail: { selected, failed } }));
    assert.match(f.toast(), /Thử lại/);
    assert.equal(edit.disabled, true);
    assert.equal(f.doc.querySelector('#skills .admin-add-btn').disabled, true);
    assert.equal(f.doc.querySelector('.contact-container .admin-edit-btn').disabled, true);
    assert.equal(f.sortableOptions.get('skillsGrid').disabled, true);
    assert.equal(f.sortableOptions.get('albumGrid').disabled, false);
    assert.equal(f.doc.querySelector('#experienceGrid .admin-item-edit').disabled, false);
    assert.equal(f.get('exitAdmin').disabled, false);
    retry(['settings'], []); assert.equal(edit.disabled, true);
    assert.equal(f.doc.querySelector('.contact-container .admin-edit-btn').disabled, false);
    retry(['skill_items'], ['skill_items']); assert.equal(edit.disabled, true);
    f.doc.querySelector('#skillsGrid h3').textContent = f.db.skill_items[0].title_en;
    retry(['skill_items'], []); assert.equal(edit.disabled, false);
    assert.equal(f.sortableOptions.get('skillsGrid').disabled, false);
    edit.click(); assert.equal(f.get('skillTitle').value, 'New title');
});

test('a thrown refresh error cannot silently re-enable outdated cards or prevent signing out', async t => {
    const f = setup(t, { refresh: () => { throw new Error('Refresh failed'); } });
    f.click('#skillsGrid .admin-item-edit'); f.get('skillTitle').value = 'Edited'; f.get('adminModalSave').click(); await settle();
    assert.match(f.toast(), /Refresh failed/);
    assert.equal(f.doc.querySelector('#skillsGrid .admin-item-edit').disabled, true);
    assert.equal(f.get('exitAdmin').disabled, false);
});

test('a superseded read leaves the affected grid locked until its replacement finishes', async t => {
    const f = setup(t, { refresh: () => ({ selected: ['settings', 'experience_items', 'album_items'], failed: [] }) });
    f.click('#skillsGrid .admin-item-edit'); f.get('skillTitle').value = 'Edited'; f.get('adminModalSave').click(); await settle();
    const edit = f.doc.querySelector('#skillsGrid .admin-item-edit');
    assert.equal(edit.disabled, true);
    f.w.dispatchEvent(new f.w.CustomEvent('dynamicDataLoaded', { detail: { selected: ['skill_items'], failed: [] } }));
    assert.equal(edit.disabled, false);
});

for (const kind of ['contact', 'intro']) test(kind + ' cannot save before its settings load, or after loading fails', async t => {
    let release;
    const pending = new Promise(resolve => { release = resolve; });
    const f = setup(t, { intercept: call => call.table === 'settings' && call.action === 'select' ? pending : undefined });
    f.click(kind === 'contact' ? '.contact-container .admin-edit-btn' : '.hero-content .admin-edit-btn');
    assert.equal(f.get('adminModalSave').disabled, true); await f.get('adminModalSave').onclick();
    assert.equal(f.calls.filter(call => call.name === 'save_portfolio_settings').length, 0);
    release(rejection('Read denied')); await settle(); assert.equal(f.get('adminModalSave').disabled, true);
    assert.equal(f.db.settings.find(row => row.key === 'cv_url').value, 'https://example.com/cv.pdf');
});

test('editing unrelated fields preserves relative CV and project preview paths', async t => {
    const f = setup(t);
    const cv = f.db.settings.find(row => row.key === 'cv_url');
    cv.value = '/Nguyen-Ha-Ngoc-CV.pdf';
    f.click('.contact-container .admin-edit-btn'); await settle();
    f.get('editPhone').value = '0987654321';
    f.get('adminModalSave').click(); await settle();
    assert.equal(f.db.settings.find(row => row.key === 'contact_phone').value, '0987654321');
    assert.equal(cv.value, '/Nguyen-Ha-Ngoc-CV.pdf');
    f.db.album_items[0].file_path = JSON.stringify({ title: 'Preview', preview_image: '/og-image.jpg' });
    f.click('#experienceGrid .admin-item-edit'); await settle();
    f.get('expYear').value = '2026';
    f.get('adminModalSave').click(); await settle();
    assert.deepEqual(f.calls.at(-1).p_changes, { year: '2026' });
    assert.deepEqual(f.calls.at(-1).p_next_links, f.calls.at(-1).p_links);
    assert.equal(JSON.parse(f.db.album_items[0].file_path).preview_image, '/og-image.jpg');
});

test('the editor uses the stored skill title even if a different translation is displayed', async t => {
    const f = setup(t);
    const title = f.doc.querySelector('.skill-card h3');
    title.dataset.en = 'Editing';
    title.textContent = 'Dựng phim';
    f.click('#skillsGrid .admin-item-edit');
    assert.equal(f.get('skillTitle').value, 'Editing');
});

test('late settings result does not populate a different editor', async t => {
    let release; const pending = new Promise(resolve => { release = resolve; });
    const f = setup(t, { intercept: call => call.table === 'settings' && call.action === 'select' ? pending : undefined });
    f.click('.contact-container .admin-edit-btn'); f.get('adminModalClose').click(); f.click('#skillsGrid .admin-item-edit');
    release({ data: [{ key: 'cv_url', value: 'https://example.com/late.pdf' }], error: null }); await settle();
    assert.equal(f.get('adminModalTitle').textContent, 'Sửa Kỹ Năng'); assert.equal(f.get('skillTitle').value, 'Video'); assert.equal(f.get('adminModalSave').disabled, false);
});

test('failed album DB deletion never removes storage or its visible tile', async t => {
    const f = setup(t, { intercept: call => call.table === 'album_items' && call.action === 'delete' ? rejection('Delete denied') : undefined });
    f.click('#albumGrid [data-id="20"] .admin-item-delete'); await settle();
    assert.equal(f.storage.filter(call => call.action === 'remove').length, 0); assert.ok(f.doc.querySelector('#albumGrid [data-id="20"]')); assert.match(f.toast(), /Delete denied/);
});

test('the wrong album ID in a delete response never triggers a Storage removal', async t => {
    const f = setup(t, { intercept: call => call.action === 'delete' ? { data: [{ id: 21 }], error: null } : undefined });
    f.click('#albumGrid [data-id="20"] .admin-item-delete'); await settle();
    assert.deepEqual(f.storage, []);
    assert.ok(f.doc.querySelector('#albumGrid [data-id="20"]'));
    assert.ok(f.doc.querySelector('.admin-toast.error'));
});

test('removing an album record retains shared originals and never trusts old cleanup paths', async t => {
    const f = setup(t);
    f.db.album_items[3].file_path = 'old.jpg';
    f.click('#albumGrid [data-id="20"] .admin-item-delete'); await settle();
    assert.equal(f.db.album_items.some(row => row.id === 20), false);
    assert.equal(f.db.album_items.find(row => row.id === 21).file_path, 'old.jpg');
    assert.deepEqual(f.storage, []);
    assert.equal(f.get('cleanupUploads').hidden, true);
    assert.match(f.toast(), /giữ lại/);
});

test('a stale album card cannot delete the replacement that now has the same ID', async t => {
    const f = setup(t, { intercept(call, db) {
        if (call.action === 'delete') db.album_items.find(row => row.id === 20).file_path = 'replacement.jpg';
    } });
    f.click('#albumGrid [data-id="20"] .admin-item-delete'); await settle();
    assert.equal(f.db.album_items.find(row => row.id === 20).file_path, 'replacement.jpg');
    assert.deepEqual(f.storage, []);
    assert.ok(f.doc.querySelector('.admin-toast.error'));
});

test('intro values and project titles render as text, and unsafe URLs are rejected', async t => {
    const payload = '"><img src=x onerror=alert(1)>';
    const f = setup(t); f.db.settings.push({ key: 'intro_en', value: '</textarea>' + payload });
    f.click('.hero-content .admin-edit-btn'); await settle(); assert.equal(f.get('editIntroEn').value, '</textarea>' + payload); assert.equal(f.get('adminModalBody').querySelector('img'), null);
    f.get('adminModalClose').click(); f.click('#experience .admin-add-btn'); f.get('expLinkTitle').value = payload; f.get('expLinkUrl').value = 'javascript:alert(1)';
    f.get('btnAddExpLink').click(); await settle(); assert.equal(f.get('expLinksList').children.length, 0); assert.match(f.toast(), /http/);
    f.get('expLinkUrl').value = 'https://example.com/'; f.get('btnAddExpLink').click(); await settle(); assert.equal(f.get('expLinksList').querySelector('img'), null); assert.match(f.get('expLinksList').textContent, /onerror/);
});

test('preview upload uses media bucket, failed DB save retains draft, cancel cleans unreferenced upload', async t => {
    const f = setup(t, { intercept: call => call.name === 'save_portfolio_experience' ? rejection('Create denied') : undefined });
    f.click('#experience .admin-add-btn'); f.get('expCompany').value = 'New'; f.get('expRoleVi').value = 'Role'; f.get('expLinkTitle').value = 'Preview'; f.get('expLinkUrl').value = 'https://example.com/';
    const file = new f.w.File(['image'], 'preview.png', { type: 'image/png' }); Object.defineProperty(f.get('expLinkPreviewFile'), 'files', { value: [file], configurable: true });
    f.get('expLinkPreviewFile').dispatchEvent(new f.w.Event('change')); f.get('adminModalSave').click(); await settle();
    assert.equal(f.storage[0].bucket, 'media'); assert.equal(f.get('adminModalSave').disabled, false); assert.equal(f.storage.filter(call => call.action === 'remove').length, 0);
    f.get('adminModalClose').click(); await settle(); assert.equal(f.storage.filter(call => call.action === 'remove').length, 1);
});

test('ambiguous creation blocks repeated insert and preserves possibly referenced files', async t => {
    const f = setup(t, { intercept: call => { if (call.name === 'save_portfolio_experience') throw new TypeError('Network response lost'); } });
    f.click('#experience .admin-add-btn'); f.get('expCompany').value = 'New'; f.get('expRoleVi').value = 'Role'; f.get('expLinkTitle').value = 'Preview'; f.get('expLinkUrl').value = 'https://example.com/';
    Object.defineProperty(f.get('expLinkPreviewFile'), 'files', { value: [new f.w.File(['image'], 'preview.png', { type: 'image/png' })] }); f.get('expLinkPreviewFile').dispatchEvent(new f.w.Event('change'));
    f.get('adminModalSave').click(); await settle(); assert.equal(f.get('adminModalSave').disabled, true); await f.get('adminModalSave').onclick();
    assert.equal(f.calls.filter(call => call.name === 'save_portfolio_experience').length, 1); f.get('adminModalClose').click(); await settle(); assert.equal(f.storage.filter(call => call.action === 'remove').length, 0);
});

test('album has a dedicated drag handle and keyboard buttons persist ordering', async t => {
    const f = setup(t); assert.equal(f.sortableOptions.get('albumGrid').handle, '.admin-drag-handle'); assert.ok(f.doc.querySelector('#albumGrid .admin-drag-handle'));
    const changed = [];
    f.w.addEventListener('albumOrderChanged', () => changed.push(f.db.album_items.find(row => row.id === 21).sort_order));
    f.doc.querySelector('#albumGrid [data-id="21"] .admin-order-btn').click(); await settle();
    assert.equal(f.get('albumGrid').firstElementChild.dataset.id, '21'); assert.equal(f.db.album_items.find(row => row.id === 21).sort_order, 0); assert.equal(f.db.album_items.find(row => row.id === 20).sort_order, 1);
    assert.deepEqual(changed, [0]);
});

test('a rejected album reorder does not notify the gallery of a successful change', async t => {
    const f = setup(t, { intercept: call => call.name === 'reorder_portfolio_items' ? rejection('Order denied') : undefined });
    let changed = 0;
    f.w.addEventListener('albumOrderChanged', () => changed++);
    f.click('#albumGrid [data-id="21"] .admin-order-btn'); await settle();
    assert.equal(changed, 0); assert.equal(f.refreshed(), 1); assert.match(f.toast(), /Order denied/);
});

test('deleting a group includes the original parent and links in one RPC and never removes Storage', async t => {
    const f = setup(t);
    f.db.album_items[2].experience_id = 1;
    f.click('#experienceGrid .admin-item-delete'); await settle();
    assert.equal(f.calls.length, 1);
    const call = f.calls[0];
    assert.equal(call.name, 'save_portfolio_experience');
    assert.equal(call.p_action, 'delete');
    assert.equal(call.p_original.company, 'Company');
    assert.deepEqual(call.p_links.map(row => row.id), [10, 11]);
    assert.deepEqual(call.p_next_links, []);
    assert.equal(f.refreshed(), 1);
    assert.deepEqual(f.storage, []);
});

for (const [kind, response] of [
    ['conflicting snapshot', { status: 409, error: { code: 'PT409', message: 'stale' } }],
    ['lost response', { status: 0, error: { message: 'Network lost' } }],
    ['incorrect acknowledgement', { status: 200, data: [] }]
]) test('deleting a group fails safely on ' + kind, async t => {
    const f = setup(t, { intercept: () => response });
    f.click('#experienceGrid .admin-item-delete'); await settle();
    assert.equal(f.calls.length, 1);
    assert.equal(f.refreshed(), 1);
    assert.deepEqual(f.storage, []);
    assert.ok(f.doc.querySelector('.admin-toast.error'));
});

test('editing only a role leaves metadata, hidden links and original order untouched', async t => {
    const f = setup(t);
    Object.assign(f.db.album_items[0], { category: 'work', file_path: JSON.stringify({ title: 'One', title_en: 'One EN', credit: 'Alice' }) });
    Object.assign(f.db.album_items[1], { sort_order: 12, url: 'https://www.tiktok.com/@demo/video/7628098678791687431', file_path: 'legacy/path' });
    f.click('#experienceGrid .admin-item-edit'); await settle();
    f.get('expRoleVi').value = 'Vai trò mới';
    f.get('adminModalSave').click(); await settle();
    const call = f.calls.at(-1);
    assert.equal(call.name, 'save_portfolio_experience');
    assert.deepEqual(call.p_changes, { role_vi: 'Vai trò mới' });
    assert.deepEqual(call.p_next_links, call.p_links);
    assert.equal(call.p_links.length, 2);
    assert.equal(call.p_links[0].file_path, f.db.album_items[0].file_path);
    assert.equal(call.p_links[1].file_path, 'legacy/path');
    assert.equal(call.p_links[1].sort_order, 12);
});

test('changing one project title preserves the English title and foreign metadata', async t => {
    const f = setup(t);
    const meta = { title: 'Tiêu đề', title_en: 'English title', credit: 'Alice', preview_image: '/preview.webp' };
    f.db.album_items[0].file_path = JSON.stringify(meta);
    f.click('#experienceGrid .admin-item-edit'); await settle();
    f.click('[data-key="id_10"] .admin-item-edit');
    assert.equal(f.get('expLinkTitleEn').value, 'English title');
    f.get('expLinkTitle').value = 'Tiêu đề mới';
    f.get('adminModalSave').click(); await settle();
    assert.deepEqual(JSON.parse(f.calls.at(-1).p_next_links[0].file_path), { ...meta, title: 'Tiêu đề mới' });
});

test('a replacement company cannot hide a pinned experience', async t => {
    const f = setup(t);
    f.get('experienceGrid').insertAdjacentHTML('afterbegin', '<div class="bento-card" data-cv-key="cv_vfc"><h3>VFC</h3></div>');
    f.click('#experience .admin-add-btn');
    f.get('expCompany').value = '  vfc  '; f.get('expRoleVi').value = 'Diễn viên';
    f.get('adminModalSave').click(); await settle();
    assert.ok(f.doc.querySelector('.admin-toast.error'));
    assert.equal(f.calls.length, 0);
});

test('busy save prevents double submission and Escape until the request finishes', async t => {
    let release; const pending = new Promise(resolve => { release = resolve; });
    const f = setup(t, { intercept: call => call.table === 'skill_items' && call.action === 'update' ? pending : undefined });
    f.click('#skillsGrid .admin-item-edit'); f.get('skillTitle').value = 'Edited'; f.get('adminModalSave').click(); await settle();
    await f.get('adminModalSave').onclick(); f.doc.dispatchEvent(new f.w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert.equal(f.doc.querySelector('.admin-modal-overlay').style.display, 'flex'); assert.equal(f.calls.filter(call => call.action === 'update').length, 1);
    release(rejection('Retry now')); await settle(); assert.equal(f.get('adminModalSave').disabled, false); f.get('adminModalClose').click(); assert.equal(f.doc.querySelector('.admin-modal-overlay').style.display, 'none');
});

test('hero image write rejection reports failure and removes only its newly uploaded file', async t => {
    const f = setup(t, { intercept: call => call.name === 'save_portfolio_settings' ? rejection('Image save denied') : undefined });
    f.click('.hero-image .admin-edit-btn'); const picker = f.inputs.at(-1); Object.defineProperty(picker, 'files', { value: [new f.w.File(['image'], 'hero.png', { type: 'image/png' })] });
    picker.dispatchEvent(new f.w.Event('change')); await settle();
    assert.match(f.toast(), /Image save denied/); assert.equal(f.refreshed(), 0); assert.equal(f.storage[1].action, 'remove'); assert.equal(f.storage[1].paths[0], f.storage[0].path); assert.equal(f.doc.querySelector('.hero-image img').getAttribute('src'), 'old.jpg');
});

test('uncertain settings write prevents replay and keeps an uploaded CV if the editor closes', async t => {
    const f = setup(t, { intercept: call => { if (call.name === 'save_portfolio_settings') throw new TypeError('Response lost'); } });
    f.click('.contact-container .admin-edit-btn'); await settle();
    Object.defineProperty(f.get('cvFileInput'), 'files', { value: [new f.w.File(['%PDF-1.7\n...\n%%EOF'], 'cv.pdf', { type: 'application/pdf' })] }); f.get('cvFileInput').dispatchEvent(new f.w.Event('change')); await settle();
    f.get('adminModalSave').click(); await settle(); assert.equal(f.get('adminModalSave').disabled, true); assert.match(f.toast(), /Chưa xác định/);
    f.get('adminModalClose').click(); await settle(); assert.equal(f.storage.filter(call => call.action === 'remove').length, 0);
});

for (const data of [null, {}, [{ key: 'cv_url' }], [{ key: 'cv_url', value: 'one' }, { key: 'cv_url', value: 'two' }]]) {
    test('malformed settings do not enable editing ' + JSON.stringify(data), async t => {
        const f = setup(t, { intercept: () => ({data, error: null}) });
        f.click('.contact-container .admin-edit-btn'); await settle();
        assert.equal(f.get('adminModalSave').disabled, true);
        assert.match(f.get('contactLoadStatus').textContent, /không hợp lệ/);
        await f.get('adminModalSave').onclick();
        assert.equal(f.calls.length, 1);
    });
}

test('editing a phone number cannot revert a CV replaced while the dialog is open', async t => {
    const f = setup(t);
    f.click('.contact-container .admin-edit-btn'); await settle();
    const cv = f.db.settings.find(row => row.key === 'cv_url');
    cv.value = 'https://example.com/replaced.pdf';
    f.get('editPhone').value = 'invalid'; f.get('adminModalSave').click(); await settle();
    assert.equal(f.calls.length, 1);
    f.get('editPhone').value = '0912 345 678'; f.get('adminModalSave').click(); await settle();
    assert.deepEqual(f.calls.at(-1).p_changes, [{key: 'contact_phone', previous: null, value: '0912 345 678'}]);
    assert.equal(cv.value, 'https://example.com/replaced.pdf');
});

test('no-op saves leave default copy, skill labels and link metadata untouched', async t => {
    const f = setup(t);
    for (const button of ['.hero-content .admin-edit-btn', '.contact-container .admin-edit-btn', '#skillsGrid .admin-item-edit', '#experienceGrid .admin-item-edit']) {
        f.click(button); await settle();
        f.get('adminModalSave').click(); await settle();
        assert.match(f.toast(), /Không có thay đổi/);
    }
    assert.ok(f.calls.every(call => call.action === 'select'));
});

test('a change to a skill in another tab prevents update and deletion of the stale card', async t => {
    const f = setup(t, { intercept(call, db) {
        if (call.action === 'update') db.skill_items[0].desc_vi = 'Edited elsewhere';
        if (call.action === 'delete') db.skill_items[0].title_en = 'Renamed elsewhere';
    } });
    f.click('#skillsGrid .admin-item-edit');
    f.get('skillTitle').value = 'Replace';
    f.get('adminModalSave').click(); await settle();
    assert.match(f.toast(), /đã thay đổi/);
    assert.equal(f.get('adminModalSave').disabled, true);
    f.get('adminModalClose').click(); await settle();
    f.click('#skillsGrid .admin-item-delete'); await settle();
    assert.match(f.toast(), /đã thay đổi/);
    assert.equal(f.db.skill_items[0].desc_vi, 'Edited elsewhere');
    assert.equal(f.db.skill_items[0].title_en, 'Renamed elsewhere');
});

test('renaming an English skill keeps the Vietnamese title and translated description', async t => {
    const f = setup(t);
    f.doc.querySelector('#skillsGrid h3').dataset.vi = 'Sản xuất video';
    f.doc.querySelector('#skillsGrid p').dataset.vi = 'Mô tả đã cập nhật';
    f.click('#skillsGrid .admin-item-edit');
    f.get('skillTitle').value = 'New title';
    f.get('adminModalSave').click(); await settle();
    assert.equal(f.db.skill_items[0].title_vi, 'Sản xuất video');
    assert.equal(f.db.skill_items[0].desc_vi, 'Mô tả đã cập nhật');
});

function choose(f, input, files) {
    Object.defineProperty(input, 'files', { value: files, configurable: true });
    input.dispatchEvent(new f.w.Event('change'));
    return settle();
}

test('empty, disguised and truncated PDFs cannot replace the current CV', async t => {
    const f = setup(t);
    f.click('.contact-container .admin-edit-btn'); await settle();
    for (const content of ['', 'disguised\n%%EOF', '%PDF-1.7\ntruncated']) {
        await choose(f, f.get('cvFileInput'), [new f.w.File([content], 'cv.pdf', {type:'application/pdf'})]);
        assert.equal(f.get('editCv').value, 'https://example.com/cv.pdf');
        assert.ok(f.doc.querySelector('.admin-toast.error'));
    }
    assert.deepEqual(f.storage, []);
});

test('only an abandoned upload can be retried after cleanup fails', async t => {
    let fail = true;
    const f = setup(t, {storage: call => call.action === 'remove' && fail ? rejection('Cannot remove') : undefined});
    f.click('.contact-container .admin-edit-btn'); await settle();
    await choose(f, f.get('cvFileInput'), [new f.w.File(['%PDF-1.7\n...\n%%EOF'], 'cv.pdf', {type:'application/pdf'})]);
    f.get('adminModalClose').click(); await settle();
    assert.equal(f.get('cleanupUploads').hidden, false);
    fail = false;
    f.get('cleanupUploads').click(); await settle();
    assert.equal(f.get('cleanupUploads').hidden, true);
    assert.deepEqual(f.storage.filter(call => call.action === 'remove').map(call => call.paths), [[f.storage[0].path], [f.storage[0].path]]);
});

for (const committed of [true, false]) test('lost album response stops the batch and reconciles before another insert, committed=' + committed, async t => {
    const f = setup(t, { intercept(call, db) {
        if (call.action === 'insert') {
            if (committed) db.album_items.push({ id: 55, ...call.payload });
            throw new Error('No response');
        }
    } });
    f.click('#album .admin-add-btn');
    await choose(f, f.inputs.at(-1), ['one', 'two'].map(name => new f.w.File(['image'], name + '.jpg', { type: 'image/jpeg' })));
    assert.equal(f.storage.length, 1);
    assert.equal(f.calls.filter(call => call.action === 'insert').length, 1);
    assert.equal(f.refreshed(), 1);
    assert.equal(f.db.album_items.some(row => row.file_path === f.storage[0].path), committed);
    assert.match(f.toast(), committed ? /Đã kiểm tra lại/ : /Chưa xác nhận được/);
});
