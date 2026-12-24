const { test, expect } = require('@playwright/test');

test.beforeEach(async ({ page, baseURL }) => {
    const site = new URL(baseURL).origin;
    const tables = {
        settings: [{ key: 'cv_url', value: '/Nguyen-Ha-Ngoc-CV.pdf?version=2' }],
        experience_items: [],
        skill_items: [],
        album_items: [1, 2, 3].map(id => ({ id, type: 'image', url: '/og-image.jpg?photo=' + id }))
    };
    await page.route('**/*', route => {
        const request = route.request();
        const url = new URL(request.url());
        if (request.method() !== 'GET' || request.resourceType() === 'font') return route.abort();
        if (url.origin === site) return route.continue();
        if (url.hostname.endsWith('.supabase.co') && url.pathname.startsWith('/rest/v1/')) {
            return route.fulfill({ json: tables[url.pathname.split('/').pop()] || [] });
        }
        // No fonts, icon CDN or external requests.
        return route.abort();
    });
});

test('mobile controls remain visible without icon fonts and all CV links use the current file', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await expect(page.locator('#menuToggle svg')).toBeVisible();
    await expect(page.locator('#theme-switch .icon-moon')).toBeVisible();
    await expect(page.locator('#theme-switch .icon-sun')).toBeHidden();
    await page.locator('#theme-switch').click();
    await expect(page.locator('#theme-switch .icon-sun')).toBeVisible();
    await expect(page.locator('#theme-switch .icon-moon')).toBeHidden();
    await page.locator('#menuToggle').click();
    await expect(page.locator('.close-menu svg')).toBeVisible();
    await page.locator('.close-menu').click();
    await expect(page.locator('#mobileMenu')).toBeHidden();
    for (const container of ['.nav-links', '#mobileMenu', '#contactInfo']) {
        await expect(page.locator(container + ' [data-cv-link]')).toHaveAttribute('href', /\.pdf\?version=2$/);
    }
    const contact = page.locator('#contactInfo [data-cv-link]');
    await contact.click();
    await expect(page.locator('#modalPdf')).toHaveAttribute('src', /\.pdf\?version=2$/);
    await page.locator('.modal-close').click();
    await expect(contact).toBeFocused();
});

test('Enter can activate the same gallery button repeatedly without losing focus', async ({ page }) => {
    await page.goto('/');
    await page.locator('.album-open').first().focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    const next = page.locator('#modalNext');
    await expect(next).toBeFocused();
    for (const count of ['02 / 03', '03 / 03', '01 / 03']) {
        await page.keyboard.press('Enter');
        await expect(page.locator('#modalCounter')).toHaveText(count);
        await expect(next).toBeFocused();
    }
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Enter');
    await expect(page.locator('#modalCounter')).toHaveText('03 / 03');
    await expect(page.locator('#modalPrev')).toBeFocused();
});
