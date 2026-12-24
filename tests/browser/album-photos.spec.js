const { test, expect } = require('@playwright/test');
const path = require('node:path');
const { mockData, tables } = require('./fixtures');

const original = 'https://ppzosahycxznuxeerfts.supabase.co/storage/v1/object/public/media/1784602995010_1.jpg';
const photo = { id: 1, type: 'image', url: original };
test.use({ locale: 'en-US', reducedMotion: 'reduce' });

async function mockPhotos(page, rows, originals) {
    return mockData(page, {
        tables: { ...tables, album_items: rows },
        async handle(route, table, request) {
            if (request.url() !== original) return false;
            originals.push(request.url());
            await route.fulfill({ path: path.resolve(__dirname, '../../source/Lọc source/1.jpg') });
            return true;
        }
    });
}

test('gallery uses a small preview, announces the photo and opens the original', async ({ page }) => {
    const requests = [];
    const errors = await mockPhotos(page, [photo], requests);
    await page.goto('/');
    const button = page.locator('#albumGrid .album-open');
    const image = button.locator('img');
    await image.scrollIntoViewIfNeeded();
    await expect(image).toHaveAttribute('src', 'album/1.webp');
    await expect.poll(() => image.evaluate(img => img.naturalWidth)).toBe(720);
    expect(requests).toEqual([]);
    await expect(image).toHaveAttribute('alt', /cream dress/);
    await expect(button).toHaveAccessibleName(/View image 1.*cream dress/);
    await page.locator('#lang-switch').click();
    await expect(button).toHaveAccessibleName(/Xem ảnh 1.*váy màu kem/);
    await button.click();
    await expect(page.locator('#modalImg')).toHaveAttribute('src', original);
    await expect(page.locator('#modalImg')).toHaveAttribute('alt', /váy màu kem/);
    await expect.poll(() => page.locator('#modalImg').evaluate(img => img.naturalWidth)).toBe(828);
    expect(requests).toEqual([original]);
    expect(errors).toEqual([]);
});

test('a missing preview falls back once and a replacement photo never reuses old content', async ({ page }) => {
    const requests = [];
    const errors = await mockPhotos(page, [
        { ...photo, id: 51, alt_text: 'Edited caption' },
        { ...photo, url: '/og-image.jpg', alt_text: 'Different portrait' }
    ], requests);
    await page.route('**/album/1.webp', route => route.fulfill({ status: 404 }));
    await page.goto('/');
    const images = page.locator('#albumGrid img');
    await images.first().scrollIntoViewIfNeeded();
    await expect(images.first()).toHaveAttribute('src', original);
    await expect.poll(() => images.first().evaluate(img => img.naturalWidth)).toBe(828);
    await expect(images.first()).toHaveAttribute('alt', 'Edited caption');
    await expect(images.last()).toHaveAttribute('src', /\/og-image\.jpg$/);
    await expect(images.last()).toHaveAttribute('alt', 'Different portrait');
    expect(requests).toEqual([original]);
    expect(errors).toEqual([]);
});
