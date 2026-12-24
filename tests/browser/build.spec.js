const { test, expect } = require('@playwright/test');
const { dependencies } = require('../../package.json');
const { mockData } = require('./fixtures');

test('built site serves the selected portrait and excludes original media and browser fixtures', async ({ request }) => {
    const versions = await request.get('/vendor/versions.json');
    expect(versions.status()).toBe(200);
    expect(await versions.json()).toEqual(dependencies);

    const portrait = await request.head('/source/Lọc%20source/1.jpg');
    expect(portrait.status()).toBe(200);
    expect(portrait.headers()['content-type']).toBe('image/jpeg');
    for (const path of ['/source/8055881303727.mp4', '/source/Lọc%20source/8055902076146.mp4']) {
        expect((await request.head(path)).status()).toBe(404);
    }
});

test('portfolio and sign-in pages load their fonts and icon styles locally', async ({ page, baseURL }) => {
    const errors = await mockData(page);
    const remote = [];
    page.on('request', request => {
        if (['font', 'stylesheet'].includes(request.resourceType()) && new URL(request.url()).origin !== new URL(baseURL).origin) {
            remote.push(request.url());
        }
    });
    for (const path of ['/', '/admin']) {
        await page.goto(path);
        const fonts = await page.evaluate(async () => {
            const text = getComputedStyle(document.body).fontFamily;
            const sets = await Promise.all([
                document.fonts.load('700 16px ' + text, 'HÀ NGỌC'),
                document.fonts.load('900 16px "Font Awesome 6 Free"', '\uf061'),
                document.fonts.load('400 16px "Font Awesome 6 Brands"', '\uf09a')
            ]);
            return sets.map(faces => faces.length > 0 && faces.every(face => face.status === 'loaded'));
        });
        expect(fonts).toEqual([true, true, true]);
    }
    expect(remote).toEqual([]);
    expect(errors).toEqual([]);
});
