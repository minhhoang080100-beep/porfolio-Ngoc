const { test, expect } = require('@playwright/test');
const { mockData } = require('./fixtures');

async function startInsideExperience(page) {
    const errors = await mockData(page);
    await page.goto('/');
    await expect(page.locator('.album-open')).toHaveCount(2);
    await page.locator('.hero-buttons [href="#experience"]').click();
    await expect(page.locator('#experience h2')).toBeInViewport();
    const y = await page.evaluate(() => {
        window.scrollBy({ top: 180, behavior: 'instant' });
        return scrollY;
    });
    return { errors, y };
}

async function expectClosedAt(page, y, trigger) {
    await expect(page.locator('#mediaModal')).toBeHidden();
    await expect(page.locator('#mobileMenu')).toBeHidden();
    await expect(page).toHaveURL(/#experience$/);
    await expect.poll(() => page.evaluate(() => history.state?.portfolioDialog || null)).toBeNull();
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(y);
    await expect(page.locator(trigger)).toBeFocused();
    expect(await page.evaluate(() => document.body.style.overflow)).not.toBe('hidden');
}

test.describe('Mobile menu and CV history', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' });

    test('Back closes the menu and a selected link leaves no menu entry behind', async ({ page }) => {
        const { errors, y } = await startInsideExperience(page);
        await page.locator('#menuToggle').tap();
        await expect(page.locator('#mobileMenu')).toBeVisible();
        await page.goBack();
        await expectClosedAt(page, y, '#menuToggle');
        await page.goForward();
        await expect(page.locator('#mobileMenu')).toBeVisible();
        await page.locator('#mobileMenu [href="#album"]').tap();
        await expect(page).toHaveURL(/#album$/);
        await expect(page.locator('#album h2')).toBeInViewport();
        await page.goBack();
        await expect(page).toHaveURL(/#experience$/);
        await expect(page.locator('#mobileMenu')).toBeHidden();
        expect(errors).toEqual([]);
    });

    test('CV replaces the menu, Back closes both and Forward reopens just the CV', async ({ page }) => {
        const { errors, y } = await startInsideExperience(page);
        await page.locator('#menuToggle').tap();
        const response = page.waitForResponse(r => r.url().includes('Nguyen-Ha-Ngoc-CV.pdf'));
        await page.locator('#mobileMenu [data-cv-link]').tap();
        await response;
        await expect(page.locator('#modalPdf')).toBeVisible();
        await expect(page.locator('#mobileMenu')).toBeHidden();
        await page.goBack();
        await expectClosedAt(page, y, '#menuToggle');
        await page.goForward();
        await expect(page.locator('#modalPdf')).toBeVisible();
        await expect(page.locator('#mobileMenu')).toBeHidden();
        await page.locator('.modal-close').tap();
        await expectClosedAt(page, y, '#menuToggle');
        await page.goBack();
        await expect(page).toHaveURL(/\/$/);
        expect(errors).toEqual([]);
    });

    test('Back cancels smooth scrolling to the section heading when closing either dialog', async ({ page }) => {
        const { errors, y } = await startInsideExperience(page);
        await page.emulateMedia({ reducedMotion: 'no-preference' });
        for (const openCV of [false, true]) {
            await page.locator('#menuToggle').tap();
            if (openCV) await page.locator('#mobileMenu [data-cv-link]').tap();
            await expect(page.locator(openCV ? '#modalPdf' : '#mobileMenu')).toBeVisible();
            await page.goBack();
            await expectClosedAt(page, y, '#menuToggle');
            // A pending smooth scroll may start after focus has returned.
            await page.evaluate(async () => {
                for (let i = 0; i < 8; i++) await new Promise(requestAnimationFrame);
            });
            expect(await page.evaluate(() => scrollY)).toBe(y);
        }
        expect(errors).toEqual([]);
    });
});

test('desktop CV uses one history entry and Escape consumes it', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const { errors, y } = await startInsideExperience(page);
    const link = '.nav-links [data-cv-link]';
    await page.locator(link).click();
    await expect(page.locator('#modalPdf')).toBeVisible();
    await page.keyboard.press('Escape');
    await expectClosedAt(page, y, link);
    await page.goBack();
    await expect(page).toHaveURL(/\/$/);
    expect(errors).toEqual([]);
});
