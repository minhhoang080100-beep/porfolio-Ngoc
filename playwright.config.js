const { defineConfig } = require('@playwright/test');

const port = '4174';
const baseURL = `http://127.0.0.1:${port}`;

module.exports = defineConfig({
    testDir: './tests/browser',
    fullyParallel: true,
    workers: 2,
    timeout: 30000,
    reporter: 'list',
    use: {
        baseURL,
        channel: process.platform === 'win32' ? 'chrome' : undefined,
        headless: true,
        screenshot: 'only-on-failure',
        trace: 'retain-on-failure'
    },
    webServer: {
        command: 'node scripts/build.mjs && node scripts/check.mjs --dist && node scripts/serve.mjs --dist',
        env: { PORT: port },
        url: baseURL,
        reuseExistingServer: false,
        timeout: 30000
    }
});
