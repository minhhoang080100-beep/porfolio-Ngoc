const { test, expect } = require('@playwright/test');
const { mockData } = require('./fixtures');

test.use({ locale: 'vi-VN', viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });

test('the Vietnamese introduction and buttons stay put while settings load', async ({ page }) => {
    let release;
    const settings = new Promise(resolve => { release = resolve; });
    const errors = await mockData(page, {
        async handle(route, table) {
            if (table !== 'settings') return false;
            await route.fulfill({ json: await settings });
            return true;
        }
    });
    const response = await page.goto('/', { waitUntil: 'domcontentloaded' });
    const saved = await page.evaluate(html => {
        const doc = new DOMParser().parseFromString(html, 'text/html');
        return { intro_vi: doc.querySelector('.intro').textContent, hero_subtitle: doc.querySelector('.pre-title').textContent };
    }, await response.text());
    expect(saved.intro_vi).toContain('Với hơn 2 năm kinh nghiệm trong lĩnh vực truyền thông marketing');
    await expect(page.locator('#status-settings')).toHaveClass(/loading/);
    const hero = () => page.evaluate(() => ({
        intro: document.querySelector('.intro').textContent,
        subtitle: document.querySelector('.pre-title').textContent,
        top: document.querySelector('.hero-buttons').getBoundingClientRect().top
    }));
    const before = await hero();
    release(Object.entries(saved).map(([key, value]) => ({ key, value })));
    await expect(page.locator('#status-settings')).toBeHidden();
    expect(before.intro).toBe(saved.intro_vi);
    expect(before.subtitle).toBe(saved.hero_subtitle);
    expect(await hero()).toEqual(before);
    expect(errors).toEqual([]);
});
