const { test, expect } = require('@playwright/test');
const { mockData, tables, login } = require('./fixtures');

function section(table, url) {
    return table === 'album_items' && url.searchParams.get('type') === 'eq.text_link' ? 'project_links' : table;
}

test('an unavailable album does not block projects or reload them on retry', async ({ page }) => {
    let fail = true;
    let projectReads = 0;
    const errors = await mockData(page, {
        async handle(route, table, request, url) {
            const key = section(table, url);
            if (key === 'project_links') projectReads++;
            if (key !== 'album_items' || !fail) return false;
            await route.fulfill({ status: 503 });
            return true;
        }
    });
    await page.goto('/');
    await expect(page.locator('#status-album_items button')).toBeVisible();
    await expect(page.locator('.bento-project-link')).toHaveText('Campaign "Stories"');
    await expect(page.locator('#experience .section-status.error')).toHaveCount(0);
    fail = false;
    await page.locator('#status-album_items button').click();
    await expect(page.locator('.album-open')).toHaveCount(2);
    expect(projectReads).toBe(1);
    expect(errors).toEqual([]);
});

test('saved contacts and working video links survive an outage, then live empty data wins', async ({ page }) => {
    const failing = new Set(['settings', 'project_links', 'experience_items']);
    const errors = await mockData(page, {
        tables: { ...tables, album_items: [], settings: [] },
        async handle(route, table, request, url) {
            if (!failing.has(section(table, url))) return false;
            await route.fulfill({ status: 503 });
            return true;
        }
    });
    await page.goto('/');
    await expect(page.locator('#contactInfo a')).toHaveCount(4);
    await expect(page.locator('#emailItem')).toHaveAttribute('href', /^mailto:/);
    await expect(page.locator('#experience .bento-card')).toHaveCount(11);
    const links = page.locator('#experience .bento-project-link');
    await expect(links).toHaveCount(29);
    const urls = await links.evaluateAll(nodes => nodes.map(a => a.href));
    expect(new Set(urls).size).toBe(urls.length);
    await expect(page.locator('[data-id="14"] .bento-project-link')).toHaveCount(2);
    await expect(page.locator('#experience [data-id="15"] a')).toHaveCount(0);
    await expect(page.locator('#experience #status-project_links button')).toBeVisible();
    failing.clear();
    await page.locator('#status-project_links button').click();
    await expect(links).toHaveCount(0);
    await page.locator('#status-experience_items button').click();
    await expect(page.locator('#experience .bento-card')).toHaveCount(3);
    await page.locator('#status-settings button').click();
    await expect(page.locator('#contactInfo a')).toHaveCount(1);
    await expect(page.locator('#contactInfo [data-cv-link]')).toBeVisible();
    expect(errors).toEqual([]);
});

test('replacing broken or duplicate videos preserves both the new URLs and custom titles', async ({ page }) => {
    const items = [95, 97, 98, 99].map(id => ({
        id, type: 'text_link', url: 'https://example.com/' + id, experience_id: id === 95 ? 14 : 15,
        file_path: JSON.stringify({ title: 'New clip ' + id })
    }));
    const errors = await mockData(page, { tables: {
        ...tables, album_items: items, experience_items: [{ id: 14, company: 'MENOW' }, { id: 15, company: 'Freelance' }]
    } });
    await page.goto('/');
    await expect(page.locator('.bento-project-link')).toHaveText(items.map(row => 'New clip ' + row.id));
    expect(errors).toEqual([]);
});

test('stale project data locks experience editing until the independent retry succeeds', async ({ page }) => {
    let fail = true;
    const errors = await mockData(page, {
        async handle(route, table, request, url) {
            if (!fail || section(table, url) !== 'project_links') return false;
            await route.fulfill({ status: 503 });
            return true;
        }
    });
    await login(page);
    await expect(page.locator('#status-project_links button')).toBeVisible();
    await expect(page.locator('#experienceGrid .admin-item-edit')).toBeDisabled();
    await expect(page.locator('#skillsGrid .admin-item-edit')).toBeEnabled();
    fail = false;
    await page.locator('#status-project_links button').click();
    await expect(page.locator('#experienceGrid .admin-item-edit')).toBeEnabled();
    await expect(page.locator('.bento-project-link')).toHaveCount(1);
    expect(errors).toEqual([]);
});
