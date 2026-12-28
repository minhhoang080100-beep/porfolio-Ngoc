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

// Only the intercepted local test service recognizes these values.
const password = 'browser-fixture-only';
const authHeader = 'Bearer local-test-session';
async function mockAuth(route, url, options) {
    const request = route.request();
    if (url.pathname === '/auth/v1/token') {
        const login = request.postDataJSON();
        if (options.throttled) return route.fulfill({ status: 429, json: { message: 'Too many requests' } });
        if (url.searchParams.get('grant_type') !== 'password' || login.password !== password ||
            login.email !== 'admin@portfolio-ngoc.vercel.app') {
            return route.fulfill({ status: 400, json: { error_code: 'invalid_credentials', message: 'Invalid login' } });
        }
        return route.fulfill({ json: {
            access_token: 'local-test-session', token_type: 'bearer', refresh_token: 'local-test-refresh', expires_in: 3600,
            user: { id: 'local-user', email: login.email, role: 'authenticated', aud: 'authenticated' }
        } });
    }
    if (url.pathname === '/auth/v1/logout') return route.fulfill({ status: options.logoutError ? 503 : 204 });
    if (url.pathname === '/rest/v1/rpc/is_portfolio_owner') {
        if (options.rpcError) return route.fulfill({ status: options.rpcError, json: { message: 'Cannot verify' } });
        return route.fulfill({ json: request.headers().authorization === authHeader && options.owner !== false });
    }
    return route.fulfill({ status: 404, json: { message: 'Unexpected auth request' } });
}

async function mockData(page, options = {}) {
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    // No test request reaches the real database or Storage, including unexpected mutations.
    await page.route(/https:\/\/[^/]+\.supabase\.co\/.*/, async route => {
        const request = route.request();
        const url = new URL(request.url());
        const table = url.pathname.split('/rest/v1/')[1];
        if (url.pathname.startsWith('/auth/v1/') || table === 'rpc/is_portfolio_owner') {
            return mockAuth(route, url, options);
        }
        if (request.method() !== 'GET' && request.headers().authorization !== authHeader) {
            errors.push('Expected authenticated write');
            return route.fulfill({ status: 403, json: { message: 'Unauthorized' } });
        }
        if (await options.handle?.(route, table, request, url)) return;
        if (request.method() !== 'GET') {
            options.writes?.push({ method: request.method(), table, body: request.postDataJSON() });
            if (options.allowOrderWrites && table === 'rpc/reorder_portfolio_items') {
                const { p_table, p_ids } = request.postDataJSON();
                const data = options.tables ||= structuredClone(tables);
                data[p_table] = [...p_ids.map(id => data[p_table].find(item => item.id === id)),
                    ...data[p_table].filter(item => !p_ids.includes(item.id))];
                data[p_table].slice(0, p_ids.length).forEach((row, index) => { row.sort_order = index; });
                await route.fulfill({ json: true });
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
        if (url.searchParams.get('experience_id')) rows = rows.filter(row => 'eq.' + row.experience_id === url.searchParams.get('experience_id'));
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
    await page.locator('#loginPassword').fill(password);
    await page.locator('#loginSubmit').click();
    await page.locator('.admin-bar').waitFor();
}

module.exports = { tables, mockData, login, password };
