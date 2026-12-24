const { test, expect } = require('@playwright/test');
const { mockData, tables } = require('./fixtures');

async function delayExperience(page) {
    let release;
    const waiting = new Promise(resolve => { release = resolve; });
    const errors = await mockData(page, {
        tables: {
            ...tables,
            experience_items: Array.from({ length: 12 }, (_, index) => ({
                ...tables.experience_items[0], id: index + 1
            }))
        },
        async handle(route, table) {
            if (table === 'experience_items') await waiting;
            return false;
        }
    });
    await page.goto('/');
    await expect(page.locator('#status-experience_items')).toHaveClass(/loading/);
    await expect(page.locator('.album-open')).toHaveCount(2);
    return { errors, release };
}

for (const width of [390, 1440]) {
    test('Album stays aligned if experience loads during smooth scrolling at ' + width + 'px', async ({ page }) => {
        await page.setViewportSize({ width, height: 844 });
        await page.emulateMedia({ reducedMotion: 'no-preference' });
        const { errors, release } = await delayExperience(page);
        await page.locator('.hero-buttons [href="#album"]').click();
        await page.waitForFunction(() => location.hash === '#album' && scrollY > 0);
        release();
        await expect(page.locator('#experienceGrid [data-id]')).toHaveCount(12);
        await expect.poll(() => page.evaluate(() => {
            const offset = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop);
            return Math.abs(document.querySelector('#album').getBoundingClientRect().top - offset);
        })).toBeLessThan(2);
        await expect(page.locator('#album h2')).toBeInViewport();
        expect(errors).toEqual([]);
    });
}

test('late results do not pull a visitor back after manual scrolling', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const { errors, release } = await delayExperience(page);
    await page.locator('.hero-buttons [href="#album"]').click();
    await expect(page.locator('#album h2')).toBeInViewport();
    await page.mouse.wheel(0, -5000);
    await page.waitForFunction(() => scrollY === 0);
    release();
    await expect(page.locator('#experienceGrid [data-id]')).toHaveCount(12);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    expect(errors).toEqual([]);
});

test.describe('Mobile gallery history', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' });

    test('one Back closes the viewer after changing photos, Forward restores it', async ({ page }) => {
        const errors = await mockData(page);
        await page.goto('/');
        await expect(page.locator('.album-open')).toHaveCount(2);
        await page.locator('.hero-buttons [href="#album"]').tap();
        const first = page.locator('.album-open').first();
        await expect(first).toBeInViewport();
        await expect.poll(() => first.locator('img').evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
        await first.evaluate(button => button.scrollIntoView({ block: 'center', behavior: 'instant' }));
        const y = await page.evaluate(() => scrollY);
        await first.tap();
        await page.locator('#modalNext').tap();
        await expect(page.locator('#modalCounter')).toHaveText('02 / 02');
        await page.goBack();
        await expect(page.locator('#mediaModal')).toBeHidden();
        await expect(page).toHaveURL(/#album$/);
        await expect(first).toBeFocused();
        expect(await page.evaluate(() => document.body.style.overflow)).not.toBe('hidden');
        await expect.poll(() => page.evaluate(() => scrollY)).toBe(y);
        await page.goForward();
        await expect(page.locator('#mediaModal')).toBeVisible();
        await expect(page.locator('#modalCounter')).toHaveText('02 / 02');
        await page.locator('.modal-close').tap();
        await expect.poll(() => page.evaluate(() => history.state?.galleryItem || null)).toBeNull();
        await page.goBack();
        await expect(page).toHaveURL(/\/$/);
        await expect(page.locator('#mediaModal')).toBeHidden();
        expect(errors).toEqual([]);
    });

    test('Back also closes a photo opened by scrolling without an anchor', async ({ page }) => {
        const errors = await mockData(page);
        await page.goto('/');
        const first = page.locator('.album-open').first();
        await first.scrollIntoViewIfNeeded();
        await expect.poll(() => first.locator('img').evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
        await first.tap();
        await expect(page.locator('#mediaModal')).toBeVisible();
        await page.goBack();
        await expect(page.locator('#mediaModal')).toBeHidden();
        await expect(first).toBeInViewport();
        await expect(page).toHaveURL(/\/$/);
        expect(errors).toEqual([]);
    });
});
