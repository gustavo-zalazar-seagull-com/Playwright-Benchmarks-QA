const { readFileSync, writeFileSync, readdirSync, mkdirSync, copyFileSync, existsSync, rmSync } = require('node:fs');
const { join, basename } = require('node:path');
const { SHEETS, recordKey, recordsForSheet } = require('./lib/benchmark-data.cjs');

function validateRun(run) {
  if (run.schemaVersion !== 1 || !Array.isArray(run.records) || !Number.isFinite(Date.parse(run.collectedAt))) throw new Error('Invalid benchmark run document');
  for (const record of run.records) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(record.date) || new Date(`${record.date}T00:00:00Z`).toISOString().slice(0, 10) !== record.date ||
      !['Prod', 'Sand', 'QAT1'].includes(record.environment) || !['Inventory', 'Receiving'].includes(record.process) ||
      ![5000, 10000, 15000].includes(record.items) || !['ok', 'missing', 'no-data', 'failed', 'skipped'].includes(record.status)) throw new Error('Invalid benchmark record identity');
    for (const field of ['vizixSeconds', 'cubesSeconds']) {
      if (record[field] !== null && (!Number.isFinite(record[field]) || record[field] < 0)) throw new Error(`Invalid ${field}`);
      if (record.status === 'ok' && record[field] === null) throw new Error('Successful records must contain measurements');
      if (record.status !== 'ok' && record[field] !== null) throw new Error('Non-successful records must not contain measurements');
    }
  }
  return run;
}

function readRuns(directory) {
  if (!directory || !existsSync(directory)) return [];
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => entry.isDirectory()
    ? readRuns(join(directory, entry.name))
    : entry.name.endsWith('.json') ? [validateRun(JSON.parse(readFileSync(join(directory, entry.name), 'utf8')))] : []);
}

function buildData(history, runs) {
  const ordered = [...runs].map(validateRun).sort((left, right) => Date.parse(left.collectedAt) - Date.parse(right.collectedAt));
  const latest = new Map();
  for (const run of ordered) {
    for (const record of run.records) {
      const key = recordKey(record);
      if (record.status !== 'ok' && latest.get(key)?.status === 'ok') continue;
      latest.set(key, { ...record, collectedAt: run.collectedAt, runUrl: run.runUrl || null });
    }
  }
  const incoming = [...latest.values()];
  return {
    schemaVersion: 1, generatedAt: new Date().toISOString(), sourceWorkbook: history.sourceWorkbook,
    sheets: SHEETS.map(definition => {
      const original = history.sheets.find(sheet => sheet.name === definition.name);
      if (!original) throw new Error(`Missing historical sheet: ${definition.name}`);
      const measuredKeys = new Set(original.records
        .filter(record => Number.isFinite(record.vizixSeconds) || Number.isFinite(record.cubesSeconds))
        .map(recordKey));
      const additions = recordsForSheet(definition, incoming)
        .filter(record => record.status === 'ok' || !measuredKeys.has(recordKey(record)));
      const keys = new Set(additions.map(recordKey));
      return { ...definition, records: [...original.records.filter(record => !keys.has(recordKey(record))), ...additions]
        .sort((left, right) => recordKey(left).localeCompare(recordKey(right))) };
    }),
  };
}

async function build() {
  const history = JSON.parse(readFileSync('dashboard/data/history.json', 'utf8'));
  const data = buildData(history, readRuns(process.env.DASHBOARD_ARCHIVE_DIR));
  rmSync('dashboard-dist', { recursive: true, force: true });
  mkdirSync('dashboard-dist/assets', { recursive: true });
  const esbuild = require('esbuild');
  await esbuild.build({ entryPoints: ['dashboard/app.js'], bundle: true, minify: true, sourcemap: false,
    outdir: 'dashboard-dist/assets', loader: { '.woff2': 'file', '.woff': 'file' }, target: ['es2022'] });
  copyFileSync('dashboard/index.html', 'dashboard-dist/index.html');
  copyFileSync(join('.github/excelFile', basename(history.sourceWorkbook)), 'dashboard-dist/source-workbook.xlsx');
  writeFileSync('dashboard-dist/data.json', JSON.stringify(data));
  writeFileSync('dashboard-dist/.nojekyll', '');
  console.log(`Built ${data.sheets.length} tabs with ${data.sheets.reduce((total, sheet) => total + sheet.records.length, 0)} rows in dashboard-dist/`);
}

if (require.main === module) build().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { buildData, readRuns, validateRun };