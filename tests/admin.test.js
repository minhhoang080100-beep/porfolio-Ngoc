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
        skill_items: [{ id: 1, title_en: 'Video', icon_class: 'fas fa-camera', sort_order: 0 }],
        album_items: [{ id: 10, type: 'text_link', experience_id: 1, url: 'https://example.com/a', file_path: JSON.stringify({ title: 'A' }), sort_order: 0 }, { id: 11, type: 'text_link', experience_id: 1, url: 'https://example.com/b', file_path: JSON.stringify({ title: 'B' }), sort_order: 1 }, { id: 20, type: 'image', experience_id: null, url: 'https://example.com/old.jpg', file_path: 'old.jpg', sort_order: 2 }, { id: 21, type: 'image', experience_id: null, url: 'https://example.com/other.jpg', file_path: 'other.jpg', sort_order: 3 }]
    };
    const client = {
        from(table) {
            const call = { table, action: 'select', filters: {}, payload: null }; let single = false, limit = null, ordered = null, descending = false, pending;
            const q = {
                select() { return q; }, eq(key, value) { call.filters[key] = value; return q; },
                in(key, values) { call.filters[key] = values; return q; }, is(key, value) { call.filters[key] = value; return q; },
                order(key, options) { ordered = key; descending = options?.ascending === false; return q; }, limit(n) { limit = n; return q; }, single() { single = true; return q; },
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
                        if (ordered) rows = [...rows].sort((a, b) => ((a[ordered] || 0) - (b[ordered] || 0)) * (descending ? -1 : 1));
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
    w.supabase = { createClient: () => client };
    w.Sortable = { create: (grid, config) => { sortableOptions.set(grid.id, config); return { option(key, value) { config[key] = value; } }; } };
    w.translations = { vi: { hero_subtitle: 'Default', hero_intro: 'Default VI' }, en: { hero_intro: 'Default EN' } };
    w.fetchDynamicData = async () => { refreshed++; return options.refresh?.(); };
    w.confirm = () => true;
    w.eval(source('portfolio-core.js')); w.eval(source('admin-mode.js'));
    t.after(async () => { doc.getElementById('adminModalClose')?.click(); await settle(); w.close(); });
    return { w, doc, db, calls, storage, inputs, sortableOptions, refreshed: () => refreshed, get: id => doc.getElementById(id), click: selector => doc.querySelector(selector).click(), toast: () => doc.querySelector('.admin-toast').textContent };
}

test('editing A then B preserves both stable IDs and the draft of A', async t => {
    const f = setup(t); f.click('#experienceGrid .admin-item-edit'); await settle();
    f.click('[data-key="id_10"] .admin-item-edit'); f.get('expLinkTitle').value = 'A changed';
    f.click('[data-key="id_10"] .admin-item-edit'); assert.equal(f.get('expLinkTitle').value, 'A changed');
    f.click('[data-key="id_11"] .admin-item-edit'); await settle(); f.get('adminModalSave').click(); await settle();
    assert.equal(JSON.parse(f.db.album_items.find(row => row.id === 10).file_path).title, 'A changed');
    assert.equal(JSON.parse(f.db.album_items.find(row => row.id === 11).file_path).title, 'B');
    assert.equal(f.calls.filter(call => call.table === 'album_items' && ['insert', 'delete'].includes(call.action)).length, 0);
});

test('retry after a partial create updates successful IDs and does not duplicate experience or links', async t => {
    let rejected = false;
    const f = setup(t, { intercept: call => { if (call.table === 'album_items' && call.action === 'insert' && JSON.parse(call.payload.file_path).title === 'Second' && !rejected) { rejected = true; return rejection('Link rejected'); } } });
    f.click('#experience .admin-add-btn'); f.get('expCompany').value = 'New'; f.get('expRoleVi').value = 'Role';
    for (const title of ['First', 'Second']) { f.get('expLinkTitle').value = title; f.get('expLinkUrl').value = 'https://example.com/' + title; f.get('btnAddExpLink').click(); await settle(); }
    f.get('adminModalSave').click(); await settle();
    assert.equal(f.refreshed(), 0); assert.match(f.toast(), /Link rejected/); assert.equal(f.get('adminModalSave').disabled, false);
    f.get('adminModalSave').click(); await settle();
    assert.equal(f.db.experience_items.filter(row => row.company === 'New').length, 1);
    const created = f.db.album_items.filter(row => row.experience_id > 1); assert.equal(created.length, 2);
    assert.equal(f.calls.filter(call => call.table === 'experience_items' && call.action === 'insert').length, 1);
});

test('skill rejection restores the shared Save button and permits retry', async t => {
    let fail = true;
    const f = setup(t, { intercept: call => call.table === 'skill_items' && call.action === 'update' && fail ? rejection('Skill denied') : undefined });
    f.click('#skillsGrid .admin-item-edit'); f.get('adminModalSave').click(); await settle();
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
    f.click('#skillsGrid .admin-item-edit'); f.get('adminModalSave').click(); await settle();
    assert.match(f.toast(), /Refresh failed/);
    assert.equal(f.doc.querySelector('#skillsGrid .admin-item-edit').disabled, true);
    assert.equal(f.get('exitAdmin').disabled, false);
});

test('a superseded read leaves the affected grid locked until its replacement finishes', async t => {
    const f = setup(t, { refresh: () => ({ selected: ['settings', 'experience_items', 'album_items'], failed: [] }) });
    f.click('#skillsGrid .admin-item-edit'); f.get('adminModalSave').click(); await settle();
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
    assert.equal(f.calls.filter(call => call.action === 'upsert').length, 0);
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
    assert.equal(f.db.experience_items[0].year, '2026');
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

test('storage cleanup failure offers a persistent manual retry after DB deletion', async t => {
    let fail = true;
    const f = setup(t, { storage: call => call.action === 'remove' && fail ? rejection('Storage denied') : undefined });
    f.click('#albumGrid [data-id="20"] .admin-item-delete'); await settle();
    assert.equal(f.db.album_items.some(row => row.id === 20), false); assert.equal(f.get('cleanupUploads').hidden, false); assert.match(f.get('cleanupUploads').textContent, /1/);
    fail = false; f.get('cleanupUploads').click(); await settle(); assert.equal(f.get('cleanupUploads').hidden, true); assert.equal(f.w.localStorage.getItem('portfolioPendingCleanup'), '[]');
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
    const f = setup(t, { intercept: call => call.table === 'experience_items' && call.action === 'insert' ? rejection('Create denied') : undefined });
    f.click('#experience .admin-add-btn'); f.get('expCompany').value = 'New'; f.get('expRoleVi').value = 'Role'; f.get('expLinkTitle').value = 'Preview'; f.get('expLinkUrl').value = 'https://example.com/';
    const file = new f.w.File(['image'], 'preview.png', { type: 'image/png' }); Object.defineProperty(f.get('expLinkPreviewFile'), 'files', { value: [file], configurable: true });
    f.get('expLinkPreviewFile').dispatchEvent(new f.w.Event('change')); f.get('adminModalSave').click(); await settle();
    assert.equal(f.storage[0].bucket, 'media'); assert.equal(f.get('adminModalSave').disabled, false); assert.equal(f.storage.filter(call => call.action === 'remove').length, 0);
    f.get('adminModalClose').click(); await settle(); assert.equal(f.storage.filter(call => call.action === 'remove').length, 1);
});

test('ambiguous creation blocks repeated insert and preserves possibly referenced files', async t => {
    const f = setup(t, { intercept: call => { if (call.table === 'experience_items' && call.action === 'insert') throw new TypeError('Network response lost'); } });
    f.click('#experience .admin-add-btn'); f.get('expCompany').value = 'New'; f.get('expRoleVi').value = 'Role'; f.get('expLinkTitle').value = 'Preview'; f.get('expLinkUrl').value = 'https://example.com/';
    Object.defineProperty(f.get('expLinkPreviewFile'), 'files', { value: [new f.w.File(['image'], 'preview.png', { type: 'image/png' })] }); f.get('expLinkPreviewFile').dispatchEvent(new f.w.Event('change'));
    f.get('adminModalSave').click(); await settle(); assert.equal(f.get('adminModalSave').disabled, true); await f.get('adminModalSave').onclick();
    assert.equal(f.calls.filter(call => call.action === 'insert').length, 1); f.get('adminModalClose').click(); await settle(); assert.equal(f.storage.filter(call => call.action === 'remove').length, 0);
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
    const f = setup(t, { intercept: call => call.action === 'update' ? rejection('Order denied') : undefined });
    let changed = 0;
    f.w.addEventListener('albumOrderChanged', () => changed++);
    f.click('#albumGrid [data-id="21"] .admin-order-btn'); await settle();
    assert.equal(changed, 0); assert.equal(f.refreshed(), 1); assert.match(f.toast(), /Order denied/);
});

test('no rows returned for project link deletion keeps the request pending and permits retry', async t => {
    let denied = true;
    const f = setup(t, { intercept: call => denied && call.action === 'delete' && call.filters.id === 10 ? { data: [], error: null, status: 200 } : undefined });
    f.click('#experienceGrid .admin-item-edit'); await settle();
    f.click('[data-key="id_10"] .admin-item-delete');
    f.get('adminModalSave').click(); await settle();
    assert.ok(f.db.album_items.some(row => row.id === 10));
    assert.equal(f.doc.querySelector('.admin-modal-overlay').hidden, false);
    assert.equal(f.get('adminModalSave').disabled, false);
    assert.ok(f.doc.querySelector('.admin-toast.error'));
    denied = false; f.get('adminModalSave').click(); await settle();
    assert.equal(f.db.album_items.some(row => row.id === 10), false);
    assert.equal(f.calls.filter(call => call.action === 'delete').length, 2);
    assert.equal(f.doc.querySelector('.admin-modal-overlay').hidden, true);
});

const isParentDelete = call => call.table === 'experience_items' && call.action === 'delete';
const isLinkDelete = call => call.table === 'album_items' && call.action === 'delete';
const isDetach = call => call.table === 'album_items' && call.action === 'update' && call.payload.experience_id === null;

test('experience deletion detaches the snapshot in one request and removes only confirmed project links', async t => {
    const f = setup(t);
    f.db.album_items.find(row => row.id === 20).experience_id = 1;
    f.db.album_items.push({ id: 22, type: 'video', experience_id: 1 }, { id: 23, type: 'text_link', experience_id: 2 });
    f.click('#experienceGrid .admin-item-delete'); await settle();
    assert.equal(f.calls.filter(isDetach).length, 1);
    assert.deepEqual(f.calls.find(isDetach).filters, { experience_id: '1', id: [10, 11, 20, 22] });
    assert.ok(f.calls.findIndex(isParentDelete) < f.calls.findIndex(isLinkDelete));
    assert.deepEqual(f.calls.find(isLinkDelete).filters, { id: [10, 11], type: 'text_link', experience_id: null });
    assert.deepEqual(f.db.experience_items, []);
    assert.deepEqual(f.db.album_items.map(row => [row.id, row.experience_id]), [[20, null], [21, null], [22, null], [23, 2]]);
    assert.deepEqual(f.storage, []);
    assert.equal(f.refreshed(), 1); assert.match(f.toast(), /Đã xóa kinh nghiệm/);
});

test('a lost response after the detach restores every child without deleting the parent', async t => {
    const f = setup(t, { intercept: (call, db) => {
        if (!isDetach(call)) return;
        db.album_items.forEach(row => { if (row.experience_id === 1) row.experience_id = null; });
        throw new TypeError('Detach response lost');
    } });
    f.click('#experienceGrid .admin-item-delete'); await settle();
    assert.deepEqual(f.db.album_items.map(row => row.experience_id), ['1', '1', null, null]);
    assert.equal(f.calls.some(call => call.action === 'delete'), false);
    assert.match(f.toast(), /Detach response lost/);
});

test('a truncated child list prevents deletion and restores the detached subset', async t => {
    let firstRead = true;
    const f = setup(t, { intercept: (call, db) => {
        if (!firstRead || call.table !== 'album_items' || call.action !== 'select') return;
        firstRead = false;
        return { data: clone(db.album_items.slice(0, 1)), error: null };
    } });
    f.click('#experienceGrid .admin-item-delete'); await settle();
    assert.equal(f.calls.some(call => call.action === 'delete'), false);
    assert.deepEqual(f.db.album_items.slice(0, 2).map(row => String(row.experience_id)), ['1', '1']);
    assert.ok(f.doc.querySelector('.admin-toast.error'));
});

for (const [name, response] of [
    ['rejected', () => rejection('Parent delete denied')],
    ['zero rows', () => ({ data: [], error: null })],
    ['wrong ID', () => ({ data: [{ id: 2 }], error: null })],
    ['lost response', () => { throw new TypeError('Connection lost'); }]
]) test('an unconfirmed parent delete restores links while the parent exists: ' + name, async t => {
    const f = setup(t, { intercept: call => isParentDelete(call) ? response() : undefined });
    f.click('#experienceGrid .admin-item-delete'); await settle();
    assert.equal(f.db.experience_items.length, 1);
    assert.deepEqual(f.db.album_items.map(row => row.experience_id), ['1', '1', null, null]);
    assert.equal(f.calls.filter(isParentDelete).length, 1);
    assert.equal(f.calls.some(isLinkDelete), false);
    assert.ok(f.doc.querySelector('.admin-toast.error'));
});

test('a lost parent response after commit is reconciled before cleaning links, without replaying the delete', async t => {
    const f = setup(t, { intercept: (call, db) => {
        if (!isParentDelete(call)) return;
        db.experience_items = [];
        throw new TypeError('Connection lost');
    } });
    f.click('#experienceGrid .admin-item-delete'); await settle();
    assert.equal(f.calls.filter(isParentDelete).length, 1);
    assert.equal(f.calls.filter(call => call.table === 'experience_items' && call.action === 'select').length, 2);
    assert.deepEqual(f.db.album_items.map(row => row.id), [20, 21]);
    assert.deepEqual(f.storage, []);
    assert.ok(f.doc.querySelector('.admin-toast.success'));
});

test('when both the delete and reconciliation responses are lost, no links are destroyed or blindly restored', async t => {
    let offline = false;
    const f = setup(t, { intercept: call => {
        if (isParentDelete(call)) offline = true;
        if (offline) throw new TypeError('Offline');
    } });
    f.click('#experienceGrid .admin-item-delete'); await settle();
    assert.equal(f.calls.filter(isParentDelete).length, 1);
    assert.equal(f.calls.some(isLinkDelete), false);
    assert.equal(f.calls.filter(call => call.action === 'update').length, 1);
    assert.match(f.toast(), /Cần kiểm tra lại/);
});

test('an incomplete cleanup response is reported even though the parent has been removed', async t => {
    const f = setup(t, { intercept: call => isLinkDelete(call) ? { data: [{ id: 10 }, { id: 10 }], error: null } : undefined });
    f.click('#experienceGrid .admin-item-delete'); await settle();
    assert.deepEqual(f.db.experience_items, []);
    assert.ok(f.doc.querySelector('.admin-toast.error'));
    assert.match(f.toast(), /kiểm tra lại các link cũ/);
});

test('busy save prevents double submission and Escape until the request finishes', async t => {
    let release; const pending = new Promise(resolve => { release = resolve; });
    const f = setup(t, { intercept: call => call.table === 'skill_items' && call.action === 'update' ? pending : undefined });
    f.click('#skillsGrid .admin-item-edit'); f.get('adminModalSave').click(); await settle();
    await f.get('adminModalSave').onclick(); f.doc.dispatchEvent(new f.w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert.equal(f.doc.querySelector('.admin-modal-overlay').style.display, 'flex'); assert.equal(f.calls.filter(call => call.action === 'update').length, 1);
    release(rejection('Retry now')); await settle(); assert.equal(f.get('adminModalSave').disabled, false); f.get('adminModalClose').click(); assert.equal(f.doc.querySelector('.admin-modal-overlay').style.display, 'none');
});

test('hero image write rejection reports failure and removes only its newly uploaded file', async t => {
    const f = setup(t, { intercept: call => call.table === 'settings' && call.action === 'upsert' ? rejection('Image save denied') : undefined });
    f.click('.hero-image .admin-edit-btn'); const picker = f.inputs.at(-1); Object.defineProperty(picker, 'files', { value: [new f.w.File(['image'], 'hero.png', { type: 'image/png' })] });
    picker.dispatchEvent(new f.w.Event('change')); await settle();
    assert.match(f.toast(), /Image save denied/); assert.equal(f.refreshed(), 0); assert.equal(f.storage[1].action, 'remove'); assert.equal(f.storage[1].paths[0], f.storage[0].path); assert.equal(f.doc.querySelector('.hero-image img').getAttribute('src'), 'old.jpg');
});

test('uncertain settings upsert can retry and keeps an uploaded CV if the editor closes', async t => {
    const f = setup(t, { intercept: call => { if (call.table === 'settings' && call.action === 'upsert') throw new TypeError('Response lost'); } });
    f.click('.contact-container .admin-edit-btn'); await settle();
    Object.defineProperty(f.get('cvFileInput'), 'files', { value: [new f.w.File(['pdf'], 'cv.pdf', { type: 'application/pdf' })] }); f.get('cvFileInput').dispatchEvent(new f.w.Event('change')); await settle();
    f.get('adminModalSave').click(); await settle(); assert.equal(f.get('adminModalSave').disabled, false); assert.match(f.toast(), /Chưa xác định/);
    f.get('adminModalClose').click(); await settle(); assert.equal(f.storage.filter(call => call.action === 'remove').length, 0);
});
