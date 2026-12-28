const { test, expect } = require('@playwright/test');
const { login, mockData, password, tables } = require('./fixtures');

const hasSession = page => page.evaluate(() => Boolean(sessionStorage.getItem(window.Portfolio.config.adminSessionKey)));
const editor = '.admin-bar, .admin-edit-btn, script[src="admin-mode.js"]';

test('visitors and legacy session flags do not load editing tools', async ({ page }) => {
    const errors = await mockData(page);
    await page.addInitScript(() => sessionStorage.setItem('adminMode', 'true'));
    await page.goto('/');
    await expect(page.locator('#skillsGrid h3')).toHaveText(tables.skill_items[0].title_en);
    await expect(page.locator(editor + ', script[src="admin-auth.js"], script[src="vendor/supabase.min.js"]')).toHaveCount(0);
    expect(errors).toEqual([]);
});

test('mobile login takes only one password, handles rejection and supports Enter to retry', async ({ page }) => {
    const options = {};
    const errors = await mockData(page, options);
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto('/admin');
    const input = page.getByLabel('Mật khẩu', { exact: true });
    await expect(page.locator('input')).toHaveCount(1);
    await expect(input).toHaveAttribute('type', 'password');
    await input.fill('wrong');
    await page.getByRole('button', { name: 'Hiện mật khẩu' }).click();
    await expect(input).toHaveAttribute('type', 'text');
    await page.getByRole('button', { name: 'Ẩn mật khẩu' }).click();
    await input.press('Enter');
    await expect(page.locator('#loginStatus')).toContainText('Mật khẩu chưa đúng');
    expect(await hasSession(page)).toBe(false);
    options.throttled = true;
    await input.press('Enter');
    await expect(page.locator('#loginStatus')).toContainText('thử quá nhiều lần');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    options.throttled = false;
    await input.fill(password);
    await input.press('Enter');
    await expect(page.locator('.admin-bar')).toBeVisible();
    expect(await hasSession(page)).toBe(true);
    expect(await page.evaluate(() => Object.values(sessionStorage).join('').includes('browser-fixture-only'))).toBe(false);
    expect(await page.evaluate(() => localStorage.getItem(window.Portfolio.config.adminSessionKey))).toBeNull();
    expect(errors).toEqual([]);
});

test('only a confirmed owner can enter and approval is rechecked when reloading', async ({ page }) => {
    const options = { owner: false };
    const errors = await mockData(page, options);
    await page.goto('/admin');
    await page.locator('#loginPassword').fill(password);
    await page.locator('#loginSubmit').click();
    await expect(page.locator('#loginStatus')).toContainText('chưa có quyền');
    expect(await hasSession(page)).toBe(false);
    options.owner = true;
    await login(page);
    await page.reload();
    await expect(page.locator('.admin-bar')).toBeVisible();
    options.rpcError = 403;
    await page.reload();
    await expect.poll(() => hasSession(page)).toBe(false);
    await expect(page.locator(editor)).toHaveCount(0);
    expect(errors).toEqual([]);
});

test('an interrupted permission check keeps the page public until retry succeeds', async ({ page }) => {
    const options = {};
    const errors = await mockData(page, options);
    await login(page);
    options.rpcError = 503;
    await page.reload();
    const status = page.locator('#adminToolsStatus');
    await expect(status.locator('button')).toHaveCount(2);
    await expect(page.locator(editor)).toHaveCount(0);
    await expect(page.locator('#skillsGrid h3')).toHaveText(tables.skill_items[0].title_en);
    options.rpcError = 0;
    await status.locator('button').first().click();
    await expect(page.locator('.admin-bar')).toBeVisible();
    await expect(status).toHaveCount(0);
    expect(errors).toEqual([]);
});

test('sign out clears the current tab even if the logout service fails', async ({ page }) => {
    const errors = await mockData(page, { logoutError: true });
    await login(page);
    const logout = page.waitForRequest(req => req.url().includes('/auth/v1/logout?scope=local'));
    await Promise.all([logout, page.waitForEvent('load'), page.locator('#exitAdmin').click()]);
    expect(await hasSession(page)).toBe(false);
    await expect(page.locator(editor)).toHaveCount(0);
    expect(errors).toEqual([]);
});

test('logout in another tab leaves an active draft alone, local session expiry preserves a read-only copy', async ({ page, context }) => {
    const second = await context.newPage();
    const errors = await mockData(page);
    const otherErrors = await mockData(second);
    await login(page);
    await login(second);
    await page.locator('.hero-content .admin-edit-btn').click();
    const input = page.locator('#editIntroVi');
    await input.fill('Dòng chưa lưu');
    await page.evaluate(() => {
        window.otherTabEvent = new Promise(resolve => window.PortfolioAuth.client.auth.onAuthStateChange(event => {
            if (event === 'SIGNED_OUT') resolve(true);
        }));
    });
    await Promise.all([second.waitForEvent('load'), second.locator('#exitAdmin').click()]);
    expect(await page.evaluate(() => window.otherTabEvent)).toBe(true);
    await expect(input).toHaveValue('Dòng chưa lưu');
    await expect(input).toBeEditable();
    await expect(page.locator('#adminModalSave')).toBeEnabled();
    await page.evaluate(() => window.PortfolioAuth.client.auth.signOut({ scope: 'local' }));
    await expect(page.locator('.admin-modal-footer [role=alert]')).toContainText('Phiên đăng nhập');
    await expect(input).toHaveValue('Dòng chưa lưu');
    await expect(input).toHaveJSProperty('readOnly', true);
    await expect(page.locator('#adminModalSave')).toBeDisabled();
    await page.locator('#adminModalClose').click();
    await expect(page).toHaveURL(/\/admin$/);
    expect(await hasSession(page)).toBe(false);
    expect([...errors, ...otherErrors]).toEqual([]);
});

test('missing authentication library leaves login safely disabled', async ({ page }) => {
    const errors = await mockData(page);
    await page.route('**/vendor/supabase.min.js', route => route.abort());
    await page.goto('/admin');
    await expect(page.locator('#loginSubmit')).toBeDisabled();
    await expect(page.locator('#loginStatus')).toContainText('Chưa tải được');
    expect(errors).toEqual([]);
});

test('a duplicate pinned company remains editable for its owner and visitors see only one card', async ({ page }) => {
    const data = structuredClone(tables);
    data.experience_items[0].company = 'VFC';
    const errors = await mockData(page, { tables: data });
    await page.goto('/');
    await expect(page.locator('#experienceGrid [data-id="1"] h3')).toHaveText('VFC');
    const pinned = page.locator('[data-cv-key="cv_vfc"]');
    await expect(pinned).toHaveCount(0);
    await login(page);
    await expect(pinned).toContainText('trùng tên');
    await pinned.locator('.admin-edit-btn').click();
    await expect(page.locator('#expCompany')).toHaveValue('VFC');
    await expect(page.locator('#expHidden')).not.toBeChecked();
    expect(errors).toEqual([]);
});

test('an incomplete company list cannot silently hide an edited CV card', async ({ page }) => {
    const writes = [];
    const errors = await mockData(page, {
        writes,
        async handle(route, table, request) {
            if (table !== 'experience_items' || request.method() !== 'GET') return false;
            await route.fulfill({ status: 503, json: {} });
            return true;
        }
    });
    await login(page);
    await expect(page.locator('#status-experience_items.error')).toBeVisible();
    await page.locator('[data-cv-key="cv_eyeplus"] .admin-edit-btn').click();
    await page.locator('#expCompany').fill(tables.experience_items[0].company);
    await page.locator('#adminModalSave').click();
    await expect(page.locator('.admin-toast.error')).toContainText('Chưa tải đủ');
    await expect(page.locator('#expCompany')).toHaveValue(tables.experience_items[0].company);
    expect(writes).toEqual([]);
    expect(errors).toEqual([]);
});

test('an authenticated edit of a CV card persists, can be hidden, then reset without changing the other card', async ({ page }) => {
    const data = structuredClone(tables);
    const changes = [];
    const errors = await mockData(page, {
        tables: data,
        async handle(route, table, request) {
            if (table !== 'rpc/save_portfolio_settings' || request.method() !== 'POST') return false;
            const [change] = request.postDataJSON().p_changes;
            changes.push(change);
            data.settings = data.settings.filter(row => row.key !== change.key).concat(change);
            await route.fulfill({ json: true });
            return true;
        }
    });
    await login(page);
    const card = page.locator('[data-cv-key="cv_vfc"]');
    const edit = card.locator('.admin-edit-btn');
    await edit.click();
    await page.locator('#expCompany').fill('VFC Studio');
    await page.locator('#expHidden').check();
    await page.locator('#adminModalSave').click();
    await expect(card.locator('h3')).toHaveText('VFC Studio');
    await expect(card).toContainText('Đang ẩn');
    await Promise.all([page.waitForEvent('load'), page.locator('#exitAdmin').click()]);
    await expect(card).toHaveAttribute('data-cv-hidden', 'true');
    await expect(card).toBeHidden();
    await expect(page.locator('[data-cv-key="cv_eyeplus"]')).toBeVisible();
    await login(page);
    await edit.click();
    page.once('dialog', dialog => dialog.accept());
    await page.locator('#expReset').click();
    await expect(card.locator('h3')).toHaveText('VFC');
    expect(changes.map(row => row.key)).toEqual(['cv_vfc', 'cv_vfc']);
    expect(changes[1].value).toBe('');
    expect(errors).toEqual([]);
});
