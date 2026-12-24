const { test, expect } = require('@playwright/test');
const { mockData } = require('./fixtures');

test.describe('Vietnamese browser preferences', () => {
    test.use({ locale: 'vi-VN', viewport: { width: 390, height: 844 } });

    test('the first visit follows the browser and a chosen language survives reload', async ({ page }) => {
        const errors = await mockData(page);
        await page.goto('/');
        await expect(page.locator('html')).toHaveAttribute('lang', 'vi');
        await expect(page.locator('.skip-link')).toHaveText('Đến nội dung chính');
        await expect(page.locator('.navbar')).toHaveAccessibleName('Điều hướng chính');
        await expect(page.locator('.hero-image img')).toHaveAttribute('alt', 'Chân dung Hà Ngọc');
        await expect(page.locator('#modalVideo')).toHaveAttribute('aria-label', 'Video trong album');
        await expect(page.locator('#theme-switch')).toHaveAttribute('title', 'Chuyển giao diện sáng hoặc tối');
        await expect(page.locator('#lang-switch')).toHaveAttribute('title', 'Chuyển sang tiếng Anh');
        expect(await page.evaluate(() => localStorage.getItem('portfolioLang'))).toBeNull();

        await page.locator('#lang-switch').click();
        await expect(page.locator('html')).toHaveAttribute('lang', 'en');
        await expect(page.locator('.skip-link')).toHaveText('Skip to main content');
        await expect(page.locator('.navbar')).toHaveAccessibleName('Main navigation');
        await expect(page.locator('.hero-image img')).toHaveAttribute('alt', 'Portrait of Hà Ngọc');
        await expect(page.locator('#modalVideo')).toHaveAttribute('aria-label', 'Album video');
        await expect(page.locator('#theme-switch')).toHaveAttribute('title', 'Switch between light and dark themes');
        await expect(page.locator('#lang-switch')).toHaveAttribute('title', 'Switch to Vietnamese');
        await page.reload();
        await expect(page.locator('html')).toHaveAttribute('lang', 'en');
        await page.getByRole('button', { name: 'Open menu' }).click();
        await expect(page.getByRole('dialog', { name: 'Navigation' })).toBeVisible();
        await page.getByRole('button', { name: 'Close menu' }).click();
        await expect(page.locator('#menuToggle')).toBeFocused();
        expect(errors).toEqual([]);
    });
});

test('unsupported locales and invalid preferences use the first supported browser language', async ({ page }) => {
    const errors = await mockData(page);
    await page.addInitScript(() => {
        localStorage.setItem('portfolioLang', 'invalid');
        Object.defineProperty(navigator, 'languages', { value: ['fr-FR', 'vi', 'en-US'] });
    });
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('lang', 'vi');
    await expect(page.locator('.nav-links [data-cv-link]')).toHaveText('Xem CV');
    expect(errors).toEqual([]);
});
