const { test, expect } = require('@playwright/test');
const { mockData, tables, login } = require('./fixtures');

function section(table, url) {
    return table === 'album_items' && url.searchParams.get('type') === 'eq.text_link' ? 'project_links' : table;
}

async function offlineSkillsAndAlbum(page, data) {
    const failing = new Set(['skill_items', 'album_items']);
    const errors = await mockData(page, {
        tables: data,
        async handle(route, table, request, url) {
            if (!failing.has(section(table, url)) && !url.pathname.startsWith('/storage/')) return false;
            await route.fulfill({ status: 503 });
            return true;
        }
    });
    return { errors, failing };
}

test('saved skills and local album previews survive an outage, then successful empty lists take priority', async ({ page }) => {
    const { errors, failing } = await offlineSkillsAndAlbum(page, { ...tables, skill_items: [], album_items: [] });
    await page.goto('/');
    await expect(page.locator('#status-skill_items button')).toBeVisible();
    await expect(page.locator('#status-album_items button')).toBeVisible();
    const skills = page.locator('#skillsGrid h3');
    await expect(skills).toHaveText(['Video production', 'Editing & design', 'Scriptwriting', 'Hosting & acting']);
    await page.locator('#lang-switch').click();
    await expect(skills).toHaveText(['Sản xuất video', 'Dựng phim và thiết kế', 'Viết kịch bản', 'Dẫn kênh và diễn xuất']);
    const images = page.locator('#albumGrid [data-media-type="image"] img');
    await expect(images).toHaveCount(16);
    await expect(page.locator('#albumGrid video')).toHaveCount(3);
    expect(await images.evaluateAll(async nodes => {
        for (const image of nodes) image.loading = 'eager';
        await Promise.all(nodes.map(image => image.decode()));
        return nodes.every(image => new URL(image.src).origin === location.origin && image.naturalWidth > 0 && image.alt);
    })).toBe(true);
    await page.locator('#albumGrid .album-open').first().click();
    await expect(page.locator('#modalImg')).toBeVisible();
    await expect(page.locator('#modalImg')).toHaveAttribute('src', /album\/1\.webp$/);
    await expect.poll(() => page.locator('#modalImg').evaluate(img => img.naturalWidth)).toBe(720);
    await expect(page.locator('#modalDownload')).toHaveAttribute('href', /\/media\/1784602995010_1\.jpg$/);
    await page.keyboard.press('Escape');
    await expect(page.locator('#mediaModal')).toBeHidden();
    failing.clear();
    await page.locator('#status-skill_items button').click();
    await expect(skills).toHaveCount(0);
    await expect(page.locator('#status-skill_items')).toHaveClass(/empty/);
    await expect(page.locator('#albumGrid .album-open')).toHaveCount(19);
    await page.locator('#status-album_items button').click();
    await expect(page.locator('#albumGrid .album-open')).toHaveCount(0);
    await expect(page.locator('#status-album_items')).toHaveClass(/empty/);
    expect(errors).toEqual([]);
});

test('saved skills and album items cannot be edited until their own refresh succeeds', async ({ page }) => {
    const { errors, failing } = await offlineSkillsAndAlbum(page, tables);
    await login(page);
    const edit = page.locator('#skillsGrid .admin-item-edit').first();
    const remove = page.locator('#albumGrid .admin-item-delete').first();
    await expect(edit).toBeDisabled();
    await expect(remove).toBeDisabled();
    failing.clear();
    await page.locator('#status-skill_items button').click();
    await expect(edit).toBeEnabled();
    await expect(remove).toBeDisabled();
    await page.locator('#status-album_items button').click();
    await expect(remove).toBeEnabled();
    await expect(page.locator('#albumGrid .album-open')).toHaveCount(2);
    expect(errors).toEqual([]);
});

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
    await expect(page.locator('[data-source="supabase"] .bento-project-link')).toHaveText('Campaign "Stories"');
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
    const links = page.locator('#experience [data-source="supabase"] .bento-project-link');
    const channel = page.locator('#experience a[href="https://www.tiktok.com/@eyeplus.xiuhonmukbang"]');
    await expect(channel).toBeVisible();
    await expect(links).toHaveCount(27);
    const urls = await links.evaluateAll(nodes => nodes.map(a => a.href));
    expect(new Set(urls).size).toBe(urls.length);
    await expect(page.locator('#experience [data-id="8"] .bento-project-link')).toHaveCount(4);
    await expect(page.locator('#experience [data-id="14"] .bento-project-link')).toHaveText('MENOW Setting Powder Under Flash');
    await expect(page.locator('#experience [data-id="15"] a')).toHaveCount(0);
    const svm = page.locator('#experience [data-id="11"]');
    await expect(svm.locator('.project-summary')).toHaveText('Actress · 16M+ views across 4 featured videos');
    await expect(svm.locator('.project-stats-date')).toHaveText('TikTok views as of Dec 25, 2026');
    await expect(svm.locator('.project-views')).toHaveText(['246,800 views', '1.6M views', '9.2M views', '5.3M views']);
    const english = await links.allTextContents();
    await page.locator('#lang-switch').click();
    await expect(svm.locator('.project-summary')).toHaveText('Diễn viên · 16 triệu+ lượt xem trên 4 video tiêu biểu');
    await expect(svm.locator('.project-views')).toHaveText(['246.800 lượt xem', '1,6 triệu lượt xem', '9,2 triệu lượt xem', '5,3 triệu lượt xem']);
    await expect(svm.locator('.project-stats-date')).toHaveText('Lượt xem TikTok ngày 25/12/2026');
    for (const [video, title] of [
        ['7592192525230804246', 'Bí mật dưới đế giày'],
        ['7653331490595540245', 'Khám phá 100 món buffet Wulong'],
        ['7624510669374672135', 'Vừa vào công ty đã chọn phe'],
        ['7629167884442356999', 'Xoài Thái hay xoài Đài?'],
        ['7621907685453171976', 'Mẹo cuốn bánh phở không bị rách'],
        ['7644018841747492113', 'Thử sức chứa cốp xe MG5'],
        ['7659973198951320839', '3 tính năng nổi bật của Honda City RS'],
        ['7644521494957083912', 'Phấn phủ MENOW dưới ánh đèn flash']
    ]) {
        await expect(page.locator(`#experience a[href$="/video/${video}"] > span`)).toHaveText(title);
    }
    const vietnamese = await links.allTextContents();
    expect(vietnamese.every((title, i) => title && english[i] && title !== english[i])).toBe(true);
    await page.locator('#lang-switch').click();
    await expect(links).toHaveText(english);
    expect(await links.evaluateAll(nodes => nodes.map(a => a.href))).toEqual(urls);
    await expect(page.locator('#experience #status-project_links button')).toBeVisible();
    failing.clear();
    await page.locator('#status-project_links button').click();
    await expect(links).toHaveCount(0);
    await expect(svm.locator('.project-summary')).toHaveText('Actress');
    await expect(svm.locator('.project-stats-date')).toHaveCount(0);
    await page.locator('#status-experience_items button').click();
    await expect(page.locator('#experience .bento-card')).toHaveCount(3);
    await expect(channel).toBeVisible();
    await page.locator('#status-settings button').click();
    await expect(page.locator('#contactInfo a')).toHaveCount(1);
    await expect(page.locator('#contactInfo [data-cv-link]')).toBeVisible();
    expect(errors).toEqual([]);
});

test('project titles follow the original video and respect later title or URL edits', async ({ page }) => {
    const item = {
        id: 96, experience_id: 14, type: 'text_link',
        url: 'https://www.tiktok.com/@menow.mall/video/7644521494957083912?share=1',
        file_path: JSON.stringify({ title: 'Menow 2' })
    };
    const errors = await mockData(page, { tables: {
        ...tables, album_items: [item], experience_items: [{ id: 14, company: 'MENOW' }]
    } });
    await page.goto('/');
    const link = page.locator('#experience [data-id="14"] .bento-project-link');
    await expect(link).toHaveText('MENOW Setting Powder Under Flash');
    await page.locator('#lang-switch').click();
    await expect(link).toHaveText('Phấn phủ MENOW dưới ánh đèn flash');
    await expect(link).toHaveAttribute('href', item.url);

    item.file_path = JSON.stringify({ title: 'Edited caption' });
    await page.evaluate(() => window.fetchDynamicData(['project_links']));
    await expect(link).toHaveText('Edited caption');
    await page.locator('#lang-switch').click();
    await expect(link).toHaveText('Edited caption');

    item.url = 'https://www.tiktok.com/@menow.mall/video/1234567890123456789';
    item.file_path = JSON.stringify({ title: 'Menow 2' });
    await page.evaluate(() => window.fetchDynamicData(['project_links']));
    await expect(link).toHaveAttribute('href', item.url);
    await expect(link).toHaveText('Menow 2');
    expect(errors).toEqual([]);
});

test('unavailable TikToks stay hidden across groups and replacement clips on the same accounts appear', async ({ page }) => {
    const items = [
        [71, 8, 'https://www.tiktok.com/@cskh.truonghoang/video/7628098678791687431?share=1'],
        [95, 14, 'https://www.tiktok.com/@mia_storyy/video/7572503128306699537'],
        [99, 15, 'https://m.tiktok.com/@mia_storyy/video/7572503128306699537/#clip'],
        [96, 14, 'https://www.tiktok.com/@menow.mall/video/7644521494957083912']
    ].map(([id, experience_id, url]) => ({ id, experience_id, url, type: 'text_link' }));
    const errors = await mockData(page, { tables: {
        ...tables, album_items: items, experience_items: [
            { id: 8, company: 'SJC' }, { id: 14, company: 'MENOW' }, { id: 15, company: 'Freelance' }
        ]
    } });
    await page.goto('/');
    const videos = page.locator('#experience [data-source="supabase"] .bento-project-link');
    await expect(videos).toHaveCount(1);
    await expect(videos).toHaveAttribute('href', items[3].url);
    items[0].url = 'https://www.tiktok.com/@cskh.truonghoang/video/7653331490595540245';
    items[1].url = 'https://www.tiktok.com/@mia_storyy/video/1234567890123456789';
    await page.evaluate(() => window.fetchDynamicData(['project_links']));
    await expect(videos).toHaveCount(3);
    await expect(page.locator('#experience [data-id="15"] a')).toHaveCount(0);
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
    await expect(page.locator('[data-source="supabase"] .bento-project-link')).toHaveText(items.map(row => 'New clip ' + row.id));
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
    await expect(page.locator('[data-source="supabase"] .bento-project-link')).toHaveCount(1);
    expect(errors).toEqual([]);
});
