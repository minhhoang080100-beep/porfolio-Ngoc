const { test, expect } = require('@playwright/test');
const path = require('node:path');
const { mockData, tables } = require('./fixtures');

const original = 'https://ppzosahycxznuxeerfts.supabase.co/storage/v1/object/public/media/1784602999824_8055881384902.mp4';
const video = { id: 4, type: 'video', url: original };
test.use({ viewport: { width: 390, height: 844 }, locale: 'vi-VN' });

test('a delayed video preserves the poster size and loads the original only in the viewer', async ({ page }) => {
    const gate = Promise.withResolvers();
    const originals = [];
    const errors = await mockData(page, {
        tables: { ...tables, album_items: [video, tables.album_items[0]] },
        async handle(route, table, request) {
            if (request.url() !== original) return false;
            originals.push(request.url());
            await route.fulfill({ path: path.resolve(__dirname, '../../album/video-4.mp4') });
            return true;
        }
    });
    await page.route('**/album/video-4.mp4', async route => {
        await gate.promise;
        await route.continue();
    });
    await page.goto('/');
    const button = page.locator('#albumGrid .album-open').first();
    const clip = button.locator('video');
    const next = page.locator('#albumGrid .masonry-item').last();
    const nextTop = () => next.evaluate(el => el.getBoundingClientRect().top + scrollY);
    let before;
    try {
        await clip.scrollIntoViewIfNeeded();
        await expect(clip).toHaveAttribute('src', 'album/video-4.mp4');
        await expect(clip).toHaveAttribute('poster', 'album/video-4.webp');
        await expect(button).toHaveAccessibleName(/Xem video 1.*studio/);
        const box = await clip.boundingBox();
        expect(Math.abs(box.height - box.width * 16 / 9)).toBeLessThan(1);
        before = await nextTop();
    } finally {
        gate.resolve();
    }
    await expect.poll(() => clip.evaluate(el => el.videoWidth)).toBe(432);
    expect(Math.abs(await nextTop() - before)).toBeLessThan(1);
    expect(originals).toEqual([]);
    await button.click();
    await expect(page.locator('#modalVideo')).toHaveAttribute('src', original);
    await expect.poll(() => originals.length).toBeGreaterThan(0);
    expect(errors).toEqual([]);
});

test('reduced motion uses stills and the offline viewer plays a local copy with an original link', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const errors = await mockData(page, {
        async handle(route, table, request, url) {
            if (table !== 'album_items' || !url.searchParams.has('or')) return false;
            await route.fulfill({ status: 503 });
            return true;
        }
    });
    await page.goto('/');
    const clips = page.locator('#albumGrid video');
    await expect(clips).toHaveCount(3);
    await clips.first().scrollIntoViewIfNeeded();
    const sizes = await clips.evaluateAll(nodes => Promise.all(nodes.map(async clip => {
        const poster = new Image();
        poster.src = clip.poster;
        await poster.decode();
        return [poster.naturalWidth, poster.naturalHeight, clip.hasAttribute('src')];
    })));
    expect(sizes).toEqual(Array(3).fill([540, 960, false]));
    await clips.first().click();
    const player = page.locator('#modalVideo');
    await expect(player).toHaveAttribute('src', /album\/video-4\.mp4$/);
    await expect.poll(() => player.evaluate(el => el.videoHeight)).toBe(768);
    await expect(page.locator('#modalDownload')).toBeVisible();
    await expect(page.locator('#modalDownload')).toHaveAttribute('href', original);
    expect(errors).toEqual([]);
});
