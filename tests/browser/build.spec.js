const { test, expect } = require('@playwright/test');
const { dependencies } = require('../../package.json');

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
