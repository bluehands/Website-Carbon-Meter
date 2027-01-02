import { defineConfig } from '@playwright/test';

export default defineConfig({
    testDir: './tests/e2e',
    use: {
        baseURL: 'http://127.0.0.1:4173',
        browserName: 'chromium',
        locale: 'de-DE',
    },
    webServer: {
        command: 'npm run build && npm run serve:test',
        url: 'http://127.0.0.1:4173',
        reuseExistingServer: !process.env.CI,
        timeout: 180_000,
    },
});
