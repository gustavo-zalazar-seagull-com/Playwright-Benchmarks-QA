const { mkdir, writeFile, rm } = require('node:fs/promises');
const { resolve, join } = require('node:path');
const { createHash } = require('node:crypto');
const { parseArgs } = require('node:util');
const { chromium } = require('@playwright/test');
const { benchmarkDate } = require('./lib/benchmark-data.cjs');

function validateDate(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date) {
    throw new Error('Use a valid benchmark date in YYYY-MM-DD format.');
  }
}

async function captureDashboard(page, { url, date, outputDir, allowMissing = false }) {
  validateDate(date);
  const base = new URL(url);
  if (base.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(base.hostname) || base.username || base.password) {
    throw new Error('Capture requires the local dashboard server.');
  }
  await mkdir(outputDir, { recursive: true });
  await rm(join(outputDir, 'manifest.json'), { force: true });
  await rm(join(outputDir, 'message.json'), { force: true });
  const response = await page.request.get(new URL('data.json', base).href);
  if (!response.ok()) throw new Error('Could not load dashboard data. Build and serve the dashboard first.');
  const data = await response.json();
  const views = [{ name: 'Inventory', sheet: 'INVENTORY EXC' }, { name: 'Receiving', sheet: 'RECEIVE EXC' }];
  for (const view of views) {
    const records = data.sheets.find(sheet => sheet.name === view.sheet)?.records || [];
    if (!records.some(record => record.date === date)) {
      if (allowMissing) continue;
      throw new Error(`${view.name} has no rows for ${date}; refusing to capture an older day.`);
    }
    view.dates = [...new Set(records.filter(record => record.date <= date).map(record => record.date))].sort().slice(-7);
  }
  await page.setViewportSize({ width: 1440, height: 1400 });
  const images = [];
  for (const view of views) {
    if (!view.dates) continue;
    const target = new URL(base);
    target.search = new URLSearchParams({ sheet: view.sheet, date }).toString();
    await page.goto(target.href);
    await page.locator('#content').waitFor({ state: 'visible' });
    if (await page.locator('#date').inputValue() !== date) throw new Error('Dashboard date does not match the requested date.');
    await page.locator('#comparison-start').fill(view.dates[0]);
    await page.locator('#comparison-start').dispatchEvent('change');
    await page.locator('#comparison-end').fill(date);
    await page.locator('#comparison-end').dispatchEvent('change');
    await page.evaluate(async () => {
      await document.fonts.ready;
      document.activeElement?.blur();
      window.scrollTo(0, 0);
      await new Promise(resolveFrame => requestAnimationFrame(() => requestAnimationFrame(resolveFrame)));
    });
    const chart = await page.locator('.charts').boundingBox();
    if (!chart) throw new Error('Dashboard charts are not visible.');
    const height = Math.ceil(chart.y + chart.height + 16);
    const filename = `${view.name.toLowerCase()}-${date}.png`;
    const png = await page.screenshot({ path: join(outputDir, filename), clip: { x: 0, y: 0, width: 1440, height }, animations: 'disabled' });
    images.push({ name: view.name, filename, width: 1440, height, sha256: createHash('sha256').update(png).digest('hex') });
  }
  const manifest = { schemaVersion: 1, date, capturedAt: new Date().toISOString(), images };
  await writeFile(join(outputDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  return manifest;
}

async function main() {
  const { values } = parseArgs({ options: { date: { type: 'string', default: benchmarkDate() } } });
  const outputDir = resolve('benchmark-results/teams', values.date);
  validateDate(values.date);
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ deviceScaleFactor: 1 });
    const manifest = await captureDashboard(page, { url: `http://127.0.0.1:${process.env.DASHBOARD_PORT || 4173}/`, date: values.date, outputDir });
    console.log(`Captured ${manifest.images.length} screenshots for ${manifest.date} in ${outputDir}. Nothing sent to Teams.`);
  } finally {
    await browser.close();
  }
}

if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { captureDashboard, validateDate };