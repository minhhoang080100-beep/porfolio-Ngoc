const { test, expect } = require('@playwright/test');
const { resolve } = require('node:path');
const { mockData, login } = require('./fixtures');

const portrait = resolve(__dirname, '../../hero-current.webp');
const key = 'media/share/portfolio.jpg';

test('the raw page advertises a public landscape JPEG without requiring JavaScript', async ({ page, request }) => {
    const html = await (await request.get('/')).text();
    const preview = await page.evaluate(source => {
        const doc = new DOMParser().parseFromString(source, 'text/html');
        const meta = name => doc.querySelector(`meta[property="${name}"], meta[name="${name}"]`).content;
        return { title: doc.title, social: meta('og:title'), description: meta('description'),
            image: meta('og:image'), twitter: meta('twitter:image') };
    }, html);
    expect(preview.social).toBe(preview.title);
    expect(preview.social).toContain('Creative Producer');
    expect(preview.title + preview.description).not.toMatch(/diễn viên/i);
    expect(preview.twitter).toBe(preview.image);
    const image = new URL(preview.image);
    expect(image.origin + image.pathname).toBe('https://portfolio-ngoc.vercel.app/share-cover.jpg');
    const response = await page.goto(image.pathname + image.search);
    expect(response.status()).toBe(200);
    expect(response.headers()['content-type']).toContain('image/jpeg');
    await expect(page.locator('img')).toHaveJSProperty('naturalWidth', 1200);
    await expect(page.locator('img')).toHaveJSProperty('naturalHeight', 630);
});

async function editor(page, options = {}) {
    const writes = [], uploads = [];
    const errors = await mockData(page, {
        writes,
        async handle(route, table, request, url) {
            if (url.pathname === '/storage/v1/object/list/media') {
                expect(request.postDataJSON()).toMatchObject({ prefix: 'share', search: 'portfolio.jpg' });
                if (options.listError) {
                    await route.fulfill({ status: 403, json: { message: 'Cannot list files' } });
                } else {
                    const file = { name: 'portfolio.jpg', id: 'cover', updated_at: options.version };
                    await route.fulfill({ json: options.version ? [file] : [] });
                }
            } else if (url.pathname === '/storage/v1/object/public/' + key && request.method() === 'GET') {
                await route.fulfill({ path: resolve(__dirname, '../../og-image.jpg'), headers: { 'Access-Control-Allow-Origin': '*' } });
            } else if (url.pathname === '/storage/v1/object/' + key && request.method() === 'POST') {
                uploads.push(request.headers()['x-upsert']);
                expect(request.postDataBuffer().includes('image/jpeg')).toBe(true);
                if (options.uncertain) await route.abort();
                else await route.fulfill({ json: { Key: key, Id: 'cover' } });
            } else return false;
            return true;
        }
    });
    await login(page);
    await page.locator('#editShareCover').click();
    const file = page.locator('#shareCoverFile');
    const save = page.locator('#adminModalSave');
    await expect(save).toBeDisabled();
    if (!options.listError) await expect(file).toBeEnabled();
    return { file, save, uploads, check: () => expect([...errors, ...writes]).toEqual([]) };
}

test('mobile cover drafts stay local until Save and never update the profile or album', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    const { file, save, uploads, check } = await editor(page);
    const preview = page.locator('#shareCoverPreview');
    await expect(preview).toHaveJSProperty('width', 1200);
    await expect(preview).toHaveJSProperty('height', 630);
    expect(await preview.evaluate(el => el.getBoundingClientRect().right <= innerWidth)).toBe(true);
    const status = page.locator('#shareCoverStatus');
    const previous = await status.innerText();
    await file.setInputFiles({ name: 'broken.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('broken') });
    await expect(status).not.toHaveText(previous);
    await expect(file).toBeEnabled();
    await expect(save).toBeDisabled();
    await file.setInputFiles(portrait);
    await expect(save).toBeEnabled();
    await page.locator('#adminModalClose').click();
    await page.locator('#editShareCover').click();
    await expect(file).toBeEnabled();
    await expect(save).toBeDisabled();
    await file.setInputFiles(portrait);
    await expect(save).toBeEnabled();
    const layout = page.locator('#shareCoverLayout');
    await expect(layout).toHaveValue('portrait');
    const sample = () => preview.evaluate(el => el.toDataURL('image/jpeg').slice(0, 12000));
    const withText = await sample();
    await layout.selectOption('full');
    const full = await sample();
    expect(full === withText).toBe(false);
    await page.locator('#sharePosition').press('End');
    expect(await sample() === full).toBe(false);
    expect(uploads).toEqual([]);
    await save.click();
    await expect(page.locator('.admin-modal-overlay')).toBeHidden();
    expect(uploads).toEqual(['false']);
    check();
});

test('restoring the default cover only overwrites an existing cover after Save', async ({ page }) => {
    const { save, uploads, check } = await editor(page, { version: '2026-12-28T01:00:00Z' });
    await page.locator('#shareCoverReset').click();
    await expect(save).toBeEnabled();
    expect(uploads).toEqual([]);
    await save.click();
    await expect(page.locator('.admin-modal-overlay')).toBeHidden();
    expect(uploads).toEqual(['true']);
    check();
});

test('failed reads and newer remote covers prevent overwrites', async ({ page }) => {
    const options = { listError: true, version: '2026-12-28T01:00:00Z' };
    const { file, save, uploads, check } = await editor(page, options);
    await expect(page.locator('#shareCoverStatus')).toHaveClass(/error/);
    await expect(save).toBeDisabled();
    await page.locator('#adminModalClose').click();
    options.listError = false;
    await page.locator('#editShareCover').click();
    await expect(file).toBeEnabled();
    await file.setInputFiles(portrait);
    await expect(save).toBeEnabled();
    options.version = '2026-12-28T02:00:00Z';
    await save.click();
    await expect(page.locator('.admin-modal-footer [role="alert"]')).toBeVisible();
    await expect(save).toBeDisabled();
    expect(uploads).toEqual([]);
    check();
});

test('an uncertain cover upload locks retries and closing never deletes the file', async ({ page }) => {
    const { file, save, uploads, check } = await editor(page, { uncertain: true });
    await file.setInputFiles(portrait);
    await save.click();
    await expect(page.locator('.admin-modal-footer [role="alert"]')).toBeVisible();
    await expect(save).toBeDisabled();
    await page.locator('#adminModalClose').click();
    await expect(page.locator('.admin-modal-overlay')).toBeHidden();
    expect(uploads).toEqual(['false']);
    check();
});
