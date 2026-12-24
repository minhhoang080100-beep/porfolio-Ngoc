const { test, expect } = require('@playwright/test');
const path = require('node:path');
const { mockData, tables } = require('./fixtures');

const original = 'https://ppzosahycxznuxeerfts.supabase.co/storage/v1/object/public/media/1784602995010_1.jpg';
const second = { id: 2, type: 'image', url: '/og-image.jpg' };
test.use({ locale: 'vi-VN', viewport: { width: 390, height: 844 } });

async function openSlowPhoto(page) {
    const pending = Promise.withResolvers();
    const errors = await mockData(page, {
        tables: { ...tables, album_items: [{ id: 1, type: 'image', url: original }, second] },
        async handle(route, table, request) {
            if (request.url() !== original) return false;
            await route.fulfill(await pending.promise);
            return true;
        }
    });
    await page.goto('/');
    const first = page.locator('#albumGrid .album-open').first();
    await first.scrollIntoViewIfNeeded();
    await expect.poll(() => first.locator('img').evaluate(img => img.naturalWidth)).toBe(720);
    await first.click();
    return { complete: pending.resolve, first, errors };
}

test('a photo shows its preview and loading status until the original is ready', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const { complete, errors } = await openSlowPhoto(page);
    const preview = page.locator('#modalPreview');
    const status = page.locator('#modalStatus');
    try {
        await expect(preview).toBeVisible();
        await expect(preview).toHaveAttribute('src', /album\/1\.webp$/);
        await expect(preview).toHaveAttribute('alt', /váy màu kem/);
        await expect(status).toBeVisible();
        await expect(status).toHaveText('Đang tải nội dung…');
        await expect(page.locator('#modalImg')).toBeHidden();
        await expect(page.locator('#modalDownload')).toBeHidden();
    } finally {
        complete({ path: path.resolve(__dirname, '../../source/Lọc source/1.jpg') });
    }
    await expect(page.locator('#modalImg')).toBeVisible();
    await expect(page.locator('#modalImg')).toHaveAttribute('src', original);
    await expect(status).toBeHidden();
    await expect(preview).toHaveCount(0);
    expect(errors).toEqual([]);
});

test('navigation and closing clear a pending preview and leave the current item in control', async ({ page }) => {
    const { complete, first, errors } = await openSlowPhoto(page);
    try {
        await expect(page.locator('#modalPreview')).toBeVisible();
        await page.keyboard.press('ArrowRight');
        await expect(page.locator('#modalImg')).toBeVisible();
        await expect(page.locator('#modalImg')).toHaveAttribute('src', /og-image\.jpg$/);
        await expect(page.locator('#modalPreview')).toHaveCount(0);
        await expect(page.locator('#modalStatus')).toBeHidden();
        await page.keyboard.press('ArrowLeft');
        await expect(page.locator('#modalPreview')).toBeVisible();
        await page.keyboard.press('Escape');
    } finally {
        complete({ status: 503 });
    }
    await expect(first).toBeFocused();
    await expect(page.locator('#modalPreview')).toHaveCount(0);
    await expect(page.locator('#modalImg')).not.toHaveAttribute('src');
    expect(errors).toEqual([]);
});

test('an unavailable original replaces the loading state with the recovery link', async ({ page }) => {
    const { complete, errors } = await openSlowPhoto(page);
    complete({ status: 503 });
    await expect(page.locator('#modalStatus')).toHaveText(/Không tải được/);
    await expect(page.locator('#modalStatus')).toBeVisible();
    await expect(page.locator('#modalPreview')).toHaveCount(0);
    await expect(page.locator('#modalDownload')).toBeVisible();
    await expect(page.locator('#modalDownload')).toHaveAttribute('href', original);
    expect(errors).toEqual([]);
});
