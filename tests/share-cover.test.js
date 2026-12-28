const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { default: shareCover } = require('../api/share-cover.mjs');

const bundled = readFileSync(path.join(__dirname, '../og-image.jpg'));
const url = 'https://portfolio-ngoc.vercel.app/share-cover.jpg';
const jpeg = body => new Response(body, { headers: { 'Content-Type': 'image/jpeg' } });

// A JPEG comment distinguishes the uploaded image from the bundled fallback.
const custom = Buffer.concat([bundled.subarray(0, 2), Buffer.from([0xff, 0xfe, 0, 3, 65]), bundled.subarray(2)]);

test('share cover has a stable public path and Vercel bundles the fallback', () => {
    const config = require('../vercel.json');
    const route = config.rewrites.find(item => item.source === new URL(url).pathname);
    assert.equal(route.destination, '/api/share-cover');
    assert.equal(config.functions['api/share-cover.mjs'].includeFiles, 'og-image.jpg');
});

test('GET and HEAD serve the selected 1200 × 630 JPEG from the same fixed Storage object', async t => {
    const fetch = t.mock.method(globalThis, 'fetch', async () => jpeg(custom));
    const response = await shareCover.fetch(new Request(url + '?url=https://example.com/other.jpg'));
    const head = await shareCover.fetch(new Request(url, { method: 'HEAD' }));
    assert.equal(fetch.mock.calls.length, 2);
    for (const call of fetch.mock.calls) {
        const [target, options] = call.arguments;
        const object = new URL(target);
        assert.equal(object.origin, 'https://ppzosahycxznuxeerfts.supabase.co');
        assert.equal(object.pathname, '/storage/v1/object/public/media/share/portfolio.jpg');
        assert.match(object.search, /^\?v=\d+$/);
        assert.equal(options.redirect, 'error');
        assert.ok(options.signal instanceof AbortSignal);
    }
    for (const result of [response, head]) {
        assert.equal(result.status, 200);
        assert.equal(result.headers.get('content-type'), 'image/jpeg');
        assert.equal(result.headers.get('content-length'), String(custom.length));
        assert.equal(result.headers.get('x-content-type-options'), 'nosniff');
        assert.match(result.headers.get('cache-control'), /s-maxage=30/);
    }
    assert.ok(Buffer.from(await response.arrayBuffer()).equals(custom));
    assert.equal(head.body, null);
});

test('no upstream call on unsupported requests', async t => {
    const fetch = t.mock.method(globalThis, 'fetch', async () => jpeg(custom));
    const response = await shareCover.fetch(new Request(url, { method: 'POST' }));
    assert.equal(response.status, 405);
    assert.equal(response.headers.get('allow'), 'GET, HEAD');
    assert.equal(fetch.mock.calls.length, 0);
});

test('serve the bundled image when Storage is missing, slow, oversized or contains a bad image', async t => {
    const wrongSize = Buffer.from(custom);
    const frame = wrongSize.findIndex((byte, i) => byte === 0xff && [0xc0, 0xc2].includes(wrongSize[i + 1]));
    assert.ok(frame > 0);
    wrongSize.writeUInt16BE(400, frame + 7);
    const tooLarge = Buffer.concat([custom.subarray(0, -2), Buffer.alloc(2 * 1024 * 1024), custom.subarray(-2)]);
    const fetch = t.mock.method(globalThis, 'fetch', async () => null);
    for (const [reason, mock] of Object.entries({
        offline: () => { throw new TypeError('fetch failed'); },
        timeout: () => { throw new DOMException('Timeout', 'TimeoutError'); },
        missing: () => new Response('', { status: 404 }),
        contentType: () => new Response(custom, { headers: { 'Content-Type': 'text/html' } }),
        invalid: () => jpeg('<html>not an image</html>'),
        dimensions: () => jpeg(wrongSize),
        truncated: () => jpeg(custom.subarray(0, -10)),
        oversized: () => jpeg(tooLarge)
    })) {
        fetch.mock.mockImplementation(mock);
        const response = await shareCover.fetch(new Request(url));
        assert.equal(response.status, 200, reason);
        assert.ok(Buffer.from(await response.arrayBuffer()).equals(bundled), reason);
    }
});
