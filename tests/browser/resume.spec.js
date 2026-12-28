const { test, expect } = require('@playwright/test');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { mockData, login, tables } = require('./fixtures');
const packagedCV = 'Nguyen-Ha-Ngoc-CV.pdf?v=20261227';

// Public settings before the 2026 refresh. The IDs and timestamps are exact.
// Only the introductions are abbreviated, preserving their original prefixes.
const legacySettings = [
    { id: 1, key: 'hero_subtitle', value: 'DIGITAL CREATOR & TALENT', updated_at: '2026-07-21T02:57:56.609676+00:00' },
    { id: 5, key: 'cv_url', value: 'https://ppzosahycxznuxeerfts.supabase.co/storage/v1/object/public/media/cv_1784604346822.pdf', updated_at: '2026-07-21T02:57:56.609676+00:00' },
    { id: 17, key: 'intro_en', value: "Hi, I'm Hà Ngọc — a Digital Creator, VJ, and freelance Actress.", updated_at: '2026-08-04T09:16:03.791122+00:00' },
    { id: 19, key: 'intro_vi', value: 'Xin chào, tôi là Hà Ngọc .\nVới hơn 2 năm kinh nghiệm trong lĩnh vực truyền thông marketing', updated_at: '2026-08-04T09:16:03.794352+00:00' }
];

const savedProfile = Object.fromEntries(legacySettings.map(({ key, value }) => [key, value]));

async function mockResume(page, overrides = {}) {
    const settings = legacySettings.map(row => Object.hasOwn(overrides, row.key)
        ? { ...row, value: overrides[row.key], updated_at: '2026-12-25T10:00:00+00:00' }
        : row);
    settings.push(tables.settings.find(row => row.key === 'contact_phone'));
    const experience_items = [
        ...tables.experience_items,
        ...['SJC Truong Hoang', 'SVM Media Company'].map((company, index) => ({
            id: index + 2, company, role_vi: 'Video Creator', role_en: 'Video Creator', year: '2024 - 2025'
        }))
    ];
    return mockData(page, { tables: { ...tables, settings, experience_items } });
}

async function expectCvLinks(page, url) {
    const links = page.locator('[data-cv-link]');
    await expect(links).toHaveCount(3);
    for (const link of await links.all()) await expect(link).toHaveJSProperty('href', url);
}

async function expectHero(page, lang, profile) {
    await expect(page.locator('html')).toHaveAttribute('lang', lang);
    await expect(page.locator('.intro')).toHaveJSProperty('textContent', profile['intro_' + lang]);
    await expect(page.locator('.pre-title')).toHaveJSProperty('textContent', profile.hero_subtitle);
}

for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    test('the bilingual 2026 resume and existing projects coexist at ' + viewport.width + 'px', async ({ page, baseURL }) => {
        await page.setViewportSize(viewport);
        const errors = await mockResume(page);
        await page.goto('/');
        // Wait for settings to arrive so the static HTML cannot make the test pass early.
        await expect(page.locator('#phoneItem')).toBeVisible();
        await expect(page.locator('.hero-buttons .btn-primary')).toHaveAttribute('href', '#album');
        await expect(page.locator('.hero-buttons .btn-outline')).toHaveAttribute('href', '#experience');
        await expect(page.locator('#experience h2')).toHaveCount(1);
        await expect(page.locator('#experience .work-history, #projects')).toHaveCount(0);
        const grid = page.locator('#experience > .bento-grid');
        await expect(grid).toHaveCSS('column-count', viewport.width === 390 ? '1' : '3');
        await expect(grid.locator(':scope > .bento-card')).toHaveCount(5);
        await expect(grid.locator('.year:visible')).toHaveCount(0);
        const cv = new URL(packagedCV, baseURL).href;
        for (const lang of ['en', 'vi']) {
            if (lang === 'vi') await page.locator('#lang-switch').click();
            await expectHero(page, lang, savedProfile);
            for (const name of ['Eyeplus Media', 'VFC', 'SJC Trường Hoàng', 'SVM Media']) {
                await expect(grid.getByRole('heading', { name, exact: true })).toBeVisible();
            }
            const channel = grid.locator('.bento-card').filter({ hasText: 'Eyeplus Media' }).getByRole('link');
            await expect(channel).toHaveAccessibleName(lang === 'en' ? 'TikTok channel · Ngọc Xíu Hon' : 'Kênh TikTok · Ngọc Xíu Hon');
            await expect(channel).toHaveAttribute('href', 'https://www.tiktok.com/@eyeplus.xiuhonmukbang');
            await expect(channel).toHaveAttribute('target', '_blank');
            await expect(channel).toHaveAttribute('rel', 'noopener noreferrer');
            await expect(grid.locator('.bento-card').filter({ hasText: 'VFC' }).locator('.role')).toHaveText(
                lang === 'en' ? 'Television actress' : 'Diễn viên phim truyền hình');
            await expect(page.locator('#skillsGrid .skill-card')).toBeVisible();
            await expect(page.locator('#skills + #album')).toBeVisible();
            await expect(page.locator('main')).not.toContainText(
                /Học vấn|Ngoại ngữ|Hoạt động và nghiên cứu|Định hướng nghề nghiệp|Education|Languages|Fieldwork & activities|Career goals|HSK\s*5|GPA/i);
            const project = page.locator('#experienceGrid').getByRole('link', { name: 'Campaign "Stories"' });
            await expect(project).toBeVisible();
            await expect(project).toHaveAttribute('href', 'https://example.com/project');
            await expectCvLinks(page, cv);
            expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        }
        const mobile = viewport.width === 390;
        if (mobile) await page.locator('#menuToggle').click();
        await page.locator(mobile ? '#mobileMenu [data-cv-link]' : '.nav-links [data-cv-link]').click();
        await expect(page.locator('#modalPdf')).toHaveJSProperty('src', cv);
        await expect(page.locator('#modalDownload')).toHaveJSProperty('href', cv);
        const pdf = await page.request.get(await page.locator('#modalDownload').getAttribute('href'));
        expect(pdf.status()).toBe(200);
        expect(pdf.headers()['content-type']).toBe('application/pdf');
        expect((await pdf.body()).equals(readFileSync(path.resolve(__dirname, '../../Nguyen-Ha-Ngoc-CV.pdf')))).toBe(true);
        expect(errors).toEqual([]);
    });
}

for (const edited of [false, true]) {
    test(edited ? 'the hero and editor preserve newer edits' : 'the hero and editor preserve the original introductions while using the new CV', async ({ page, baseURL }) => {
        const overrides = edited ? {
            hero_subtitle: 'Video producer',
            intro_en: 'Updated introduction from the editor.',
            intro_vi: 'Giới thiệu mới từ trình chỉnh sửa.',
            cv_url: new URL('/Nguyen-Ha-Ngoc-CV.pdf?revision=next', baseURL).href
        } : {};
        const profile = { ...savedProfile, ...overrides };
        const errors = await mockResume(page, overrides);
        await login(page);
        await expect(page.locator('#phoneItem')).toBeVisible();
        await expect(page.locator('#experienceGrid [data-source="cv"] .admin-item-controls')).toHaveCount(0);
        await expect(page.locator('#experienceGrid [data-source="cv"] .admin-edit-btn')).toHaveCount(2);
        await page.locator('[data-cv-key="cv_eyeplus"] .admin-edit-btn').click();
        await expect(page.locator('#expYear')).toHaveValue('09/2026 – Nay');
        await expect(page.locator('#expYearEn')).toHaveValue('09/2026 – Present');
        await page.locator('#expLinksList .admin-item-edit').click();
        await expect(page.locator('#expLinkUrl')).toHaveValue('https://www.tiktok.com/@eyeplus.xiuhonmukbang');
        await page.locator('#adminModalClose').click();
        await page.locator('[data-cv-key="cv_vfc"] .admin-edit-btn').click();
        await expect(page.locator('#expCompany')).toHaveValue('VFC');
        await expect(page.locator('#expRoleVi')).toHaveValue('Diễn viên phim truyền hình');
        await page.locator('#adminModalClose').click();
        await expect(page.locator('#experienceGrid [data-id] .admin-item-edit')).toHaveCount(3);
        const svm = page.locator('#experienceGrid .bento-card').filter({ hasText: 'SVM Media' });
        await expect(svm.locator('.role')).toHaveCount(0);
        await svm.locator('.admin-item-edit').click();
        await expect(page.locator('#expRoleVi')).toHaveValue('Diễn viên');
        await expect(page.locator('#expRoleEn')).toHaveValue('Actress');
        await expect(page.locator('#adminModalSave')).toBeEnabled();
        await page.locator('#adminModalClose').click();
        await expectCvLinks(page, overrides.cv_url || new URL(packagedCV, baseURL).href);
        await expectHero(page, 'en', profile);
        await page.locator('#lang-switch').click();
        await expectHero(page, 'vi', profile);
        await page.locator('.hero-content .admin-edit-btn').click();
        await expect(page.locator('#adminModalSave')).toBeEnabled();
        await expect(page.locator('#editIntroEn')).toHaveValue(profile.intro_en);
        await expect(page.locator('#editIntroVi')).toHaveValue(profile.intro_vi);
        await expect(page.locator('#editSubtitle')).toHaveValue(profile.hero_subtitle);
        await page.locator('#adminModalClose').click();
        await page.locator('.contact-container .admin-edit-btn').click();
        await expect(page.locator('#adminModalSave')).toBeEnabled();
        await expect(page.locator('#editCv')).toHaveValue(overrides.cv_url || packagedCV);
        expect(errors).toEqual([]);
    });
}
