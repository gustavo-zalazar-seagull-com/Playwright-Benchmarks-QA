const { defineConfig } = require('@playwright/test');
const port = Number(process.env.DASHBOARD_PORT || 4173);
module.exports = defineConfig({
  testDir: '../tests', testMatch: 'dashboard.spec.cjs', fullyParallel: false, workers: 1,
  reporter: 'list', outputDir: '../test-results/dashboard',
  use: { baseURL: `http://127.0.0.1:${port}`, browserName: 'chromium', permissions: ['clipboard-read', 'clipboard-write'] },
  webServer: { command: 'node scripts/serve-dashboard.cjs', cwd: '..', url: `http://127.0.0.1:${port}`, reuseExistingServer: !process.env.CI },
});