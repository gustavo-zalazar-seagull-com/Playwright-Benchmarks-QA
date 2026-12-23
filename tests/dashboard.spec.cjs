const { test, expect } = require('@playwright/test');
const { readFile } = require('node:fs/promises');
const { captureDashboard } = require('../scripts/capture-dashboard.cjs');

test('daily summary renders both images and all workloads on desktop and mobile', async ({ page }, testInfo) => {
  const { publishSummary } = require('../scripts/daily-summary.cjs');
  const report = await publishSummary({ date: '2026-12-22', conclusion: 'failure' });
  await page.goto(`/${report.path}`);
  await expect(page.getByRole('heading', { name: 'Daily benchmarks' })).toBeVisible();
  await expect(page.getByText('Source run: failure')).toBeVisible();
  await expect(page.locator('tbody tr')).toHaveCount(18);
  await expect(page.locator('img')).toHaveCount(2);
  await expect.poll(() => page.locator('img').evaluateAll(images => images.every(image => image.complete && image.naturalWidth === 1440))).toBe(true);
  await expect(page.locator('body')).toContainText('0:07:29');
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`summary-${width}.png`), fullPage: true });
  }
  await page.getByRole('link', { name: 'Open Receiving dashboard' }).click();
  await expect(page.locator('#date')).toHaveValue('2026-12-22');
  await expect(page.locator('#daily-title')).toContainText('Receiving');
});

test('Teams captures both main views for the exact date and rejects missing days', async ({ page, baseURL }, testInfo) => {
  const outputDir = testInfo.outputPath('teams');
  const manifest = await captureDashboard(page, { url: baseURL, date: '2026-12-17', outputDir });
  expect(manifest.images.map(image => image.name)).toEqual(['Inventory', 'Receiving']);
  await expect(page.locator('#date')).toHaveValue('2026-12-17');
  await expect(page.locator('#comparison-end')).toHaveValue('2026-12-17');
  await expect(page.locator('#daily-title')).toContainText('Receiving');
  for (const image of manifest.images) {
    const png = await readFile(require('node:path').join(outputDir, image.filename));
    expect(png.subarray(1, 4).toString()).toBe('PNG');
    expect(png.readUInt32BE(16)).toBe(1440);
    expect(png.readUInt32BE(20)).toBe(image.height);
    expect(image.height).toBeGreaterThan(800);
    expect(image.height).toBeLessThan(1400);
  }
  const bottom = await page.locator('.data-section').first().boundingBox();
  expect(manifest.images[1].height).toBeLessThanOrEqual(bottom.y);
  await expect(captureDashboard(page, { url: baseURL, date: '2030-01-01', outputDir })).rejects.toThrow('refusing to capture an older day');
  await expect(readFile(require('node:path').join(outputDir, 'manifest.json'))).rejects.toThrow();
  const missing = await captureDashboard(page, { url: baseURL, date: '2030-01-01', outputDir, allowMissing: true });
  expect(missing.images).toEqual([]);
});

test('desktop dashboard preserves eight tabs, daily values, exports and rendered charts', async ({ page }, testInfo) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 1080 });
  await page.goto('/');
  await expect(page.locator('#content')).toBeVisible();
  await expect(page.locator('#tabs button')).toHaveCount(8);
  await page.locator('#date').selectOption('2026-12-22');
  await expect(page.locator('#results tbody tr')).toHaveCount(9);
  await expect(page.locator('#results')).toContainText('0:07:29');
  await expect(page.locator('#results')).toContainText('0:00:30');
  for (const [environment, label, rgb] of [
    ['Prod', 'YT1 / Prod', [60, 114, 164]],
    ['Sand', 'YTS1 / Sand', [23, 110, 85]],
    ['QAT1', 'QAT1', [184, 92, 0]],
  ]) {
    for (const table of ['results', 'history-results']) {
      const value = page.locator(`#${table} tbody tr`).filter({ hasText: label }).first().locator('.vizix-time');
      await expect(value).toHaveCSS('color', `rgb(${rgb.join(', ')})`);
      await expect(value).toHaveCSS('font-weight', '700');
    }
    await page.getByLabel('Comparison environment').selectOption(environment);
    for (const chart of ['comparison-chart', 'daily-chart', 'trend-chart']) {
      const matchingPixels = await page.locator(`#${chart}`).evaluate((canvas, expected) => {
        const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
        let matches = 0;
        for (let index = 0; index < pixels.length; index += 4) {
          if (pixels[index] === expected[0] && pixels[index + 1] === expected[1] && pixels[index + 2] === expected[2] && pixels[index + 3] === 255) matches += 1;
        }
        return matches;
      }, rgb);
      expect(matchingPixels).toBeGreaterThan(20);
    }
  }
  await page.getByLabel('Comparison environment').selectOption('Prod');
  await page.screenshot({ path: testInfo.outputPath('desktop.png'), fullPage: true });
  for (const canvas of await page.locator('canvas').all()) {
    const painted = await canvas.evaluate(element => {
      const pixels = element.getContext('2d').getImageData(0, 0, element.width, element.height).data;
      let colored = 0;
      for (let index = 0; index < pixels.length; index += 4) if (pixels[index + 3] > 0 && Math.max(pixels[index], pixels[index + 1], pixels[index + 2]) - Math.min(pixels[index], pixels[index + 1], pixels[index + 2]) > 35) colored += 1;
      return colored;
    });
    expect(painted).toBeGreaterThan(50);
  }
  await page.getByRole('button', { name: 'Copy table', exact: true }).click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain('2026-12-22\tYT1 / Prod');
  expect(copied.split('\r\n')).toHaveLength(10);
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'CSV history', exact: true }).click();
  const csv = await downloadPromise;
  const csvPath = testInfo.outputPath('history.csv');
  await csv.saveAs(csvPath);
  expect((await readFile(csvPath, 'utf8')).split('\r\n').length).toBeGreaterThan(2200);
  const pngPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download daily chart PNG', exact: true }).click();
  const png = await pngPromise;
  await png.saveAs(testInfo.outputPath('chart.png'));
  expect((await readFile(testInfo.outputPath('chart.png'))).subarray(1, 4).toString()).toBe('PNG');
  await page.getByRole('button', { name: 'Copy daily chart', exact: true }).click();
  await expect(page.locator('#toast')).toHaveText('Chart copied.');
  for (const name of ['INV. PROD', 'INV. SND', 'INV. QAT1', 'RECEIVE EXC', 'REC. PROD', 'REC. SND', 'REC. QAT1']) {
    await page.getByRole('button', { name, exact: true }).click();
    await expect(page.locator('#sheet-name')).toHaveText(name);
    expect(await page.locator('#results tbody tr').count()).toBeGreaterThan(0);
  }
  await page.getByRole('button', { name: 'INVENTORY EXC', exact: true }).click();
  await page.locator('#date').selectOption('2026-12-21');
  await page.locator('#environment').selectOption('QAT1');
  await expect(page.locator('#results tbody tr')).toHaveCount(3);
  await expect(page.locator('#results .status.missing')).toHaveCount(3);
  await page.getByRole('button', { name: 'Cubes', exact: true }).click();
  await expect(page.locator('#daily-title')).toContainText('Cubes');
  const workbook = await page.request.get('/source-workbook.xlsx');
  expect((await workbook.body()).subarray(0, 2).toString()).toBe('PK');
  expect(errors).toEqual([]);
});

test('mobile dashboard stays within the viewport and navigates dates', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?sheet=INVENTORY%20EXC&date=2026-12-22');
  await expect(page.locator('#results tbody tr')).toHaveCount(9);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({ path: testInfo.outputPath('mobile.png'), fullPage: true });
  await page.getByRole('button', { name: 'Previous recorded day', exact: true }).click();
  await expect(page.locator('#date')).toHaveValue('2026-12-21');
  await page.getByRole('button', { name: 'Next recorded day', exact: true }).click();
  await expect(page.locator('#date')).toHaveValue('2026-12-22');
});

test('comparison dates are independent and full history remains accessible', async ({ page }, testInfo) => {
  await page.goto('/?sheet=INV.%20PROD&date=2026-12-22');
  await expect(page.locator('#results tbody tr')).toHaveCount(3);
  await expect(page.locator('#comparison-environment')).toBeDisabled();
  await page.getByLabel('Comparison start date').fill('2026-12-21');
  await page.getByLabel('Comparison end date').fill('2026-12-22');
  await page.getByLabel('Comparison end date').blur();
  await expect(page.locator('#comparison-count')).toHaveText('2 recorded days');
  await expect(page.locator('#date')).toHaveValue('2026-12-22');
  await expect(page.locator('#history-count')).toContainText('720 rows');
  await expect(page.locator('#history-results tbody tr')).toHaveCount(25);
  await page.getByRole('button', { name: 'Previous recorded day', exact: true }).click();
  await expect(page.locator('#date')).toHaveValue('2026-12-21');
  await expect(page.getByLabel('Comparison end date')).toHaveValue('2026-12-22');
  await page.getByRole('button', { name: 'Next history page', exact: true }).click();
  await expect(page.locator('#history-count')).toContainText('26-50 of 720');
  await page.locator('#history-size').selectOption('100');
  await expect(page.locator('#history-results tbody tr')).toHaveCount(100);
  await page.getByRole('button', { name: 'Copy history', exact: true }).click();
  expect((await page.evaluate(() => navigator.clipboard.readText())).split('\r\n')).toHaveLength(721);
  await page.getByLabel('Comparison metric').selectOption('cubesSeconds');
  await expect(page.locator('#comparison-title')).toContainText('Cubes');
  await expect(page.locator('#daily-title')).toContainText('ViZix');
  await page.getByLabel('Comparison metric').selectOption('vizixSeconds');
  const imagePromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download comparison chart PNG', exact: true }).click();
  const image = await imagePromise;
  expect(image.suggestedFilename()).toContain('2026-12-21-to-2026-12-22');
  await image.saveAs(testInfo.outputPath('comparison.png'));
  expect((await readFile(testInfo.outputPath('comparison.png'))).subarray(1, 4).toString()).toBe('PNG');
  await page.getByLabel('Comparison start date').fill('2026-12-23');
  await page.getByLabel('Comparison start date').blur();
  await expect(page.locator('#comparison-message')).toHaveText('Enter a valid start and end date.');
  await expect(page.getByRole('button', { name: 'Copy comparison chart', exact: true })).toBeDisabled();
  await page.getByLabel('Comparison start date').fill('2026-12-19');
  await page.getByLabel('Comparison end date').fill('2026-12-20');
  await page.getByLabel('Comparison end date').blur();
  await expect(page.locator('#comparison-message')).toHaveText('No measurements recorded in this date range.');
  await expect(page.locator('#history-count')).toContainText('720 rows');
});