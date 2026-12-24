const tables = {
    settings: [
        { key: 'contact_phone', value: '0123456789' },
        { key: 'contact_email', value: 'hello@example.com' },
        { key: 'cv_url', value: '/Nguyen-Ha-Ngoc-CV.pdf' }
    ],
    experience_items: [{ id: 1, company: 'Studio & Creative', year: '2026', role_vi: 'Diễn viên "chính"', role_en: 'Lead "actress"', sort_order: 0 }],
    skill_items: [{ id: 1, title_en: 'Video production', icon_class: 'fas fa-camera', desc_vi: 'Sáng tạo nội dung', desc_en: 'Create "stories" with purpose', sort_order: 0 }],
    album_items: [
        { id: 1, type: 'image', url: '/source/Lọc%20source/1.jpg', file_path: 'portrait.jpg', sort_order: 0 },
        { id: 2, type: 'image', url: '/og-image.jpg', file_path: 'portrait-2.jpg', sort_order: 1 },
        { id: 3, type: 'text_link', experience_id: 1, url: 'https://example.com/project', file_path: JSON.stringify({ title: 'Campaign "Stories"', preview_image: '/og-image.jpg' }), sort_order: 0 }
    ]
};

async function mockData(page, options = {}) {
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    // No test request reaches the real database or Storage, including unexpected mutations.
    await page.route(/https:\/\/[^/]+\.supabase\.co\/.*/, async route => {
        const request = route.request();
        const url = new URL(request.url());
        const table = url.pathname.split('/rest/v1/')[1];
        if (await options.handle?.(route, table, request, url)) return;
        if (request.method() !== 'GET') {
            options.writes?.push({ method: request.method(), table, body: request.postDataJSON() });
            if (options.allowOrderWrites && request.method() === 'PATCH' && Object.keys(request.postDataJSON()).every(key => key === 'sort_order')) {
                await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{ id: Number(url.searchParams.get('id')?.replace('eq.', '')) }]) });
                return;
            }
            await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ message: 'Simulated save failure', code: 'TEST_FAILURE' }) });
            return;
        }
        const data = options.tables || tables;
        if (!data[table]) { await route.fulfill({ status: 404, body: '{}' }); return; }
        if (table === 'skill_items' && options.failSkills) {
            await route.fulfill({ status: 503, body: '{}' }); return;
        }
        let rows = data[table];
        if (url.searchParams.get('type') === 'eq.text_link') rows = rows.filter(row => row.type === 'text_link');
        if (url.searchParams.get('or') === '(type.neq.text_link,type.is.null)') rows = rows.filter(row => row.type !== 'text_link');
        if (url.searchParams.get('key')) rows = rows.filter(row => row.key === url.searchParams.get('key').replace('eq.', ''));
        const single = request.headers().accept?.includes('vnd.pgrst.object');
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(single ? rows[0] || null : rows) });
    });
    await page.route(/https:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|cdnjs\.cloudflare\.com)\/.*/, route => route.abort());
    return errors;
}

async function login(page) {
    await page.goto('/admin');
    // Use the local /admin script so the test does not duplicate the PIN.
    const pin = await page.locator('script').last().textContent();
    await page.locator('#pinInput').fill(pin.match(/ADMIN_PIN\s*=\s*'([^']+)'/)[1]);
    await page.locator('#btnPin').click();
    await page.locator('.admin-bar').waitFor();
}

module.exports = { tables, mockData, login };
