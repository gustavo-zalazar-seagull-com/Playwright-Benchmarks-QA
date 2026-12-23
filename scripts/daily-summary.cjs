const { readFile, writeFile, mkdir, appendFile } = require('node:fs/promises');
const { resolve, join } = require('node:path');
const { parseArgs } = require('node:util');
const { chromium } = require('@playwright/test');
const { captureDashboard, validateDate } = require('./capture-dashboard.cjs');
const { createDashboardServer } = require('./serve-dashboard.cjs');
const { readRuns } = require('./build-dashboard.cjs');

const environments = ['Prod', 'Sand', 'QAT1'];
const workloads = [5000, 10000, 15000];
const views = [{ name: 'Inventory', sheet: 'INVENTORY EXC' }, { name: 'Receiving', sheet: 'RECEIVE EXC' }];
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
const duration = value => Number.isFinite(value) ? `${Math.floor(value / 3600)}:${String(Math.floor(value % 3600 / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}` : '-';

function summarizeDay(data, date) {
  validateDate(date);
  const processes = views.map(view => {
    const sheet = data.sheets.find(sheet => sheet.name === view.sheet);
    if (!sheet) throw new Error(`Missing detail sheet: ${view.sheet}`);
    const rows = environments.flatMap(environment => workloads.map(items => {
      const record = sheet.records.find(record => record.date === date && record.environment === environment && record.items === items);
      const measured = Number.isFinite(record?.vizixSeconds) && Number.isFinite(record?.cubesSeconds);
      return { environment, items, vizixSeconds: record?.vizixSeconds ?? null, cubesSeconds: record?.cubesSeconds ?? null,
        measured, status: record?.status || 'unrecorded', source: record?.source || null };
    }));
    return { ...view, rows, measured: rows.filter(row => row.measured).length, expected: rows.length };
  });
  const measured = processes.reduce((total, process) => total + process.measured, 0);
  return { date, processes, measured, expected: 18 };
}

function renderSummary(summary, { images = [], conclusion = 'snapshot' } = {}) {
  const sections = summary.processes.map(process => {
    const image = images.find(image => image.name === process.name);
    return `<section class="data-section"><h2>${process.name}</h2><p>${process.measured} of ${process.expected} workloads have both measurements.</p>
      ${image ? `<a href="${escapeHtml(image.filename)}"><img class="report-image" src="${escapeHtml(image.filename)}" alt="${process.name} dashboard for ${summary.date}" width="${image.width}" height="${image.height}"></a>` : '<p>No dashboard screenshot is available for this date.</p>'}
      <div class="report-table"><table><thead><tr><th>Environment</th><th>Items</th><th>ViZix</th><th>Cubes</th><th>Record status</th><th>Source</th></tr></thead><tbody>
      ${process.rows.map(row => `<tr><td>${row.environment}</td><td>${row.items.toLocaleString('en-US')}</td><td class="vizix-time report-${row.environment}">${duration(row.vizixSeconds)}</td><td>${duration(row.cubesSeconds)}</td><td>${escapeHtml(row.status)}</td><td>${escapeHtml(row.source || '-')}</td></tr>`).join('')}
      </tbody></table></div><p><a href="../../?sheet=${encodeURIComponent(process.sheet)}&amp;date=${summary.date}">Open ${process.name} dashboard</a></p></section>`;
  }).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>Daily benchmarks | ${summary.date}</title><link rel="stylesheet" href="../../assets/app.css">
    <style>.daily-report{max-width:1440px;margin:auto;padding:32px}.daily-report h1{font-size:32px;letter-spacing:0}.daily-report h2{font-size:22px}.daily-report p{margin:12px 0;line-height:1.6}.report-image{display:block;width:100%;height:auto;border:1px solid #dce3df}.report-table{overflow-x:auto;margin-top:20px}.daily-report table{width:100%}.report-Prod{color:#3c72a4}.report-Sand{color:#176e55}.report-QAT1{color:#b85c00}.report-overview{display:flex;flex-wrap:wrap;gap:16px 40px;padding:20px 0;border-block:1px solid #dce3df}.daily-report a{color:#176e55;text-underline-offset:3px}@media(max-width:600px){.daily-report{padding:16px}.daily-report h1{font-size:26px}}</style>
    </head><body><main class="daily-report"><header><a href="../../">Falabella / Benchmark dashboard</a><h1>Daily benchmarks</h1><p>${summary.date} / GMT-4</p></header>
    <div class="report-overview"><strong>${summary.measured} / ${summary.expected} workloads measured</strong><span>Source run: ${escapeHtml(conclusion)}</span></div>
    <p>Latest available measurements for this date. Empty reruns retain earlier same-day results; historical values are not evidence that the latest run passed. Missing workloads are not zero-duration results.</p>
    ${sections}</main></body></html>`;
}

function summaryDate(data, runs = []) {
  if (runs.length) {
    const dates = [...new Set(runs.flatMap(run => run.records.map(record => record.date)))];
    if (dates.length !== 1) throw new Error('The source run must have exactly one benchmark date.');
    return dates[0];
  }
  const dates = data.sheets.filter(sheet => views.some(view => view.sheet === sheet.name)).flatMap(sheet => sheet.records.map(record => record.date));
  if (!dates.length) throw new Error('No benchmark date is available.');
  return dates.sort().at(-1);
}

async function publishSummary({ date, outputRoot = 'dashboard-dist', runDirectory, conclusion = 'snapshot' } = {}) {
  const root = resolve(outputRoot);
  const data = JSON.parse(await readFile(join(root, 'data.json'), 'utf8'));
  const runs = readRuns(runDirectory);
  if (runDirectory && !runs.length) throw new Error('No source run data available for the summary.');
  const selectedDate = runDirectory ? summaryDate(data, runs) : date || summaryDate(data);
  const summary = summarizeDay(data, selectedDate);
  const directory = join(root, 'summaries', selectedDate);
  await mkdir(directory, { recursive: true });
  const server = createDashboardServer(root);
  let browser;
  try {
    await new Promise((resolveListening, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolveListening);
    });
    browser = await chromium.launch();
    const page = await browser.newPage({ deviceScaleFactor: 1 });
    const manifest = await captureDashboard(page, { url: `http://127.0.0.1:${server.address().port}/`, date: selectedDate, outputDir: directory, allowMissing: true });
    await writeFile(join(directory, 'index.html'), renderSummary(summary, { images: manifest.images, conclusion }));
    await writeFile(join(root, 'summary.html'), `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=summaries/${selectedDate}/"><title>Daily summary</title></head><body><a href="summaries/${selectedDate}/">Daily summary for ${selectedDate}</a></body></html>`);
  } finally {
    try { await browser?.close(); }
    finally { await new Promise(resolveClosed => server.close(resolveClosed)); }
  }
  return { date: selectedDate, path: `summaries/${selectedDate}/`, measured: summary.measured, expected: summary.expected };
}

if (require.main === module) {
  const { values } = parseArgs({ options: { date: { type: 'string' } } });
  publishSummary({ date: values.date, runDirectory: process.env.SUMMARY_RUN_DIR, conclusion: process.env.BENCHMARK_CONCLUSION || 'snapshot' })
    .then(async result => {
      if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, Object.entries(result).map(([key, value]) => `${key}=${value}\n`).join(''));
      console.log(`Daily summary ready: ${result.path} (${result.measured}/${result.expected} workloads measured).`);
    }).catch(error => { console.error(error.message); process.exitCode = 1; });
}

module.exports = { summarizeDay, renderSummary, summaryDate, publishSummary };