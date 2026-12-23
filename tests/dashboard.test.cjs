const { test } = require('node:test');
const assert = require('node:assert/strict');
const { SHEETS, durationSeconds, mergeRecords, recordsForSheet } = require('../scripts/lib/benchmark-data.cjs');

test('Teams test card is explicitly labeled and works without dashboard settings or network access', async () => {
  const { execFileSync } = require('node:child_process');
  const { testNotificationPayload, notifyTeams } = require('../scripts/notify-teams.cjs');
  const payload = testNotificationPayload();
  assert.equal(payload.type, 'message');
  assert.equal(payload.attachments[0].contentType, 'application/vnd.microsoft.card.adaptive');
  const card = payload.attachments[0].content;
  assert.equal(card.body[0].text, 'TEST: Benchmark notifications');
  assert.match(card.body[2].text, /No benchmarks were run/);
  assert.equal(card.actions, undefined);
  const env = { ...process.env, BENCHMARK_TEAMS_ENABLED: 'false', TEAMS_WEBHOOK_URL: '', DASHBOARD_URL: '' };
  const preview = execFileSync(process.execPath, ['scripts/notify-teams.cjs', '--test', '--dry-run'], { env, encoding: 'utf8' });
  assert.deepEqual(JSON.parse(preview), payload);
  const disabled = execFileSync(process.execPath, ['scripts/notify-teams.cjs', '--test'], { env, encoding: 'utf8' });
  assert.match(disabled, /notifications are disabled/);
  let calls = 0;
  await notifyTeams(payload, { enabled: true, webhookUrl: 'https://test.logic.azure.com/workflow?sig=fake', fetchImpl: async (url, options) => {
    calls += 1;
    assert.deepEqual(JSON.parse(options.body), payload);
    return { ok: true, status: 202 };
  } });
  assert.equal(calls, 1);
});

test('Teams link notification preserves site subpaths and posts once without leaking webhook errors', async () => {
  const { notificationPayload, notifyTeams } = require('../scripts/notify-teams.cjs');
  const settings = { pageUrl: 'https://example.github.io/benchmarks', date: '2026-12-22', measured: 12, expected: 18, conclusion: 'failure' };
  const payload = notificationPayload(settings);
  const card = payload.attachments[0].content;
  assert.equal(card.actions[1].url, 'https://example.github.io/benchmarks/summaries/2026-12-22/');
  assert.equal(card.actions[0].url, 'https://example.github.io/benchmarks/?date=2026-12-22');
  assert.match(card.body[0].text, /failure/);
  assert.match(card.body[1].text, /12\/18/);
  assert.match(card.body[2].text, /retain earlier/);
  assert.equal(notificationPayload({ ...settings, conclusion: 'success' }).attachments[0].content.body[0].text, 'Benchmarks completed');
  assert.throws(() => notificationPayload({ ...settings, pageUrl: 'http://example.com' }));
  assert.throws(() => notificationPayload({ ...settings, measured: 19 }));
  let calls = 0;
  const fetchImpl = async (url, options) => {
    calls += 1;
    assert.equal(options.method, 'POST');
    assert.equal(options.redirect, 'error');
    assert.equal(options.headers.Authorization, undefined);
    assert.deepEqual(JSON.parse(options.body), payload);
    return { ok: true, status: 202 };
  };
  assert.deepEqual(await notifyTeams(payload, { fetchImpl }), { skipped: true });
  assert.equal(calls, 0);
  await notifyTeams(payload, { enabled: true, webhookUrl: 'https://test.logic.azure.com/workflows/test?sig=secret', fetchImpl });
  assert.equal(calls, 1);
  await assert.rejects(notifyTeams(payload, { enabled: true, webhookUrl: 'https://evil.example/hook', fetchImpl }), /approved HTTPS/);
  let failedCalls = 0;
  await assert.rejects(notifyTeams(payload, { enabled: true, webhookUrl: 'https://test.api.powerplatform.com/hook?sig=secret', fetchImpl: async () => {
    failedCalls += 1;
    throw new Error('secret URL');
  } }), error => !error.message.includes('secret URL') && error.message.includes('not confirmed'));
  assert.equal(failedCalls, 1);
  await assert.rejects(notifyTeams(payload, { enabled: true, webhookUrl: 'https://test.logic.azure.com/hook', fetchImpl: async () => ({ ok: false, status: 403 }) }), /HTTP 403/);
});

test('daily summary uses detail sheets, counts zero durations and never backfills another date', () => {
  const { summarizeDay, renderSummary, summaryDate } = require('../scripts/daily-summary.cjs');
  const record = { date: '2026-12-22', environment: 'Prod', items: 5000, vizixSeconds: 0, cubesSeconds: 0, status: 'ok', source: 'automation' };
  const data = { sheets: [
    { name: 'INVENTORY EXC', records: [record, { ...record, items: 10000, date: '2026-12-21' }] },
    { name: 'RECEIVE EXC', records: [{ ...record, vizixSeconds: null, cubesSeconds: null, status: 'failed' }] },
  ] };
  const summary = summarizeDay(data, record.date);
  assert.equal(summary.measured, 1);
  assert.equal(summary.expected, 18);
  assert.equal(summary.processes[0].rows[1].status, 'unrecorded');
  assert.equal(summary.processes[1].measured, 0);
  const html = renderSummary(summary, { conclusion: '<failure>' });
  assert.match(html, /Source run: &lt;failure&gt;/);
  assert.match(html, /0:00:00/);
  assert.match(html, /Empty reruns retain earlier/);
  assert.doesNotMatch(html, /<failure>/);
  assert.equal(summarizeDay(data, '2026-12-23').measured, 0);
  assert.throws(() => summarizeDay(data, '2026-02-30'));
  assert.equal(summaryDate(data), '2026-12-22');
  assert.equal(summaryDate(data, [{ records: [{ ...record, date: '2026-12-21' }] }]), '2026-12-21');
  assert.throws(() => summaryDate(data, [{ records: [record, { ...record, date: '2026-12-21' }] }]), /exactly one/);
});

test('private Teams messages embed both PNGs, label historical dates and reject changed images', () => {
  const { createHash } = require('node:crypto');
  const { buildTeamsMessage } = require('../scripts/teams-message.cjs');
  const { validateDate } = require('../scripts/capture-dashboard.cjs');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64');
  const manifest = { schemaVersion: 1, date: '2026-12-22', images: ['Inventory', 'Receiving'].map(name => ({ name, width: 1, height: 1, sha256: createHash('sha256').update(png).digest('hex') })) };
  const message = buildTeamsMessage(manifest, [png, png], '2026-12-22');
  assert.match(message.body.content, /Here are today's Benchmarks/);
  assert.match(message.body.content, /Inventory:.*Receiving:/);
  assert.match(message.body.content, /empty reruns retain earlier values/);
  assert.equal(message.hostedContents.length, 2);
  message.hostedContents.forEach((image, index) => {
    assert.equal(image['@microsoft.graph.temporaryId'], String(index + 1));
    assert.equal(image.contentType, 'image/png');
    assert.deepEqual(Buffer.from(image.contentBytes, 'base64'), png);
    assert.ok(message.body.content.includes(`../hostedContents/${index + 1}/$value`));
  });
  assert.doesNotMatch(message.body.content, /https?:|data:image/);
  assert.doesNotMatch(buildTeamsMessage(manifest, [png, png], '2026-12-23').body.content, /today/);
  assert.throws(() => buildTeamsMessage(manifest, [png, Buffer.from('changed')]));
  assert.throws(() => buildTeamsMessage({ ...manifest, date: '2026-02-30' }, [png, png]));
  assert.throws(() => buildTeamsMessage(manifest, [png]));
  assert.throws(() => validateDate('../../outside'));
  const oversized = Buffer.concat([png, Buffer.alloc(2_000_000)]);
  const oversizedManifest = { ...manifest, images: manifest.images.map(image => ({ ...image, sha256: createHash('sha256').update(oversized).digest('hex') })) };
  assert.throws(() => buildTeamsMessage(oversizedManifest, [oversized, oversized]), /4 MB/);
});

test('Excel durations and benchmark durations use seconds without inventing missing values', () => {
  assert.equal(durationSeconds(4.6296296296294281E-5), 4);
  assert.equal(durationSeconds('0:01:53'), 113);
  assert.equal(durationSeconds(0), 0);
  for (const value of [null, undefined, '-', '', -1, 'broken', '0:99:00']) assert.equal(durationSeconds(value), null);
});

test('reruns replace a daily workload without duplicating it or deleting other environments', () => {
  const original = { date: '2026-12-22', environment: 'Prod', process: 'Inventory', items: 5000, vizixSeconds: 30 };
  const other = { ...original, environment: 'Sand' };
  const updated = { ...original, vizixSeconds: 40 };
  const merged = mergeRecords([original, other], [updated]);
  assert.equal(merged.length, 2);
  assert.equal(merged.find(record => record.environment === 'Prod').vizixSeconds, 40);
  assert.equal(merged.find(record => record.environment === 'Sand').vizixSeconds, 30);
  assert.equal(recordsForSheet(SHEETS[0], merged).length, 2);
  assert.equal(recordsForSheet(SHEETS[1], merged).length, 1);
});

test('all eight workbook sheets import with verified December 22 values and missing rows', async () => {
  const { readdirSync } = require('node:fs');
  const { importWorkbook } = require('../scripts/import-workbook.cjs');
  const filename = readdirSync('.github/excelFile').find(name => name.endsWith('.xlsx'));
  const data = await importWorkbook(`.github/excelFile/${filename}`);
  assert.equal(data.sheets.length, 8);
  assert.ok(data.sheets.every(sheet => sheet.records.length > 200));
  const inventory = data.sheets[0].records.filter(record => record.date === '2026-12-22');
  assert.equal(inventory.length, 9);
  assert.deepEqual(inventory.filter(record => record.environment === 'Prod').map(record => record.vizixSeconds), [30, 80, 108]);
  assert.deepEqual(inventory.filter(record => record.environment === 'QAT1').map(record => record.vizixSeconds), [113, 260, 449]);
  const missing = data.sheets[0].records.find(record => record.date === '2026-12-21' && record.environment === 'QAT1');
  assert.equal(missing.status, 'missing');
  assert.equal(missing.vizixSeconds, null);
  const receiving = data.sheets[4].records.filter(record => record.date === '2026-12-22');
  assert.equal(receiving.length, 9);
  assert.deepEqual(receiving.filter(record => record.environment === 'Prod').map(record => record.vizixSeconds), [189, 75, 75]);
  assert.equal(data.sheets[1].records.at(-1).version, 'V.12.7.5');
});

test('benchmark date follows fixed GMT-4, even when the UTC runner is on tomorrow', () => {
  const { benchmarkDate } = require('../scripts/lib/benchmark-data.cjs');
  assert.equal(benchmarkDate(new Date('2026-12-23T02:00:00Z')), '2026-12-22');
});

test('reporter keeps final retry outcomes, skipped workloads and no-data separately', () => {
  const Reporter = require('../scripts/benchmark-reporter.cjs');
  const { mkdtempSync, readFileSync, rmSync } = require('node:fs');
  const { tmpdir } = require('node:os');
  const { join } = require('node:path');
  const outputDir = mkdtempSync(join(tmpdir(), 'benchmark-reporter-'));
  try {
    const reporter = new Reporter({ outputDir });
    const tests = [5000, 10000, 15000].map(items => ({ annotations: [{ type: 'benchmark', description: JSON.stringify({ date: '2026-12-22', environment: 'Prod', process: 'Inventory', items }) }] }));
    reporter.onBegin({}, { allTests: () => tests });
    reporter.onTestEnd(tests[0], { status: 'failed', attachments: [] });
    reporter.onTestEnd(tests[0], { status: 'passed', attachments: [{ name: 'benchmark-row', body: Buffer.from(JSON.stringify({ vizixTime: '0:00:30', cubesTime: '0:00:00' })) }] });
    reporter.onTestEnd(tests[1], { status: 'skipped', attachments: [] });
    reporter.onTestEnd(tests[2], { status: 'passed', attachments: [{ name: 'benchmark-row', body: Buffer.from('{"noData":true}') }] });
    reporter.onEnd();
    const { records } = JSON.parse(readFileSync(join(outputDir, '2026-12-22-Prod.json'), 'utf8'));
    assert.deepEqual(records.map(record => record.status), ['ok', 'skipped', 'no-data']);
    assert.deepEqual(records.map(record => record.vizixSeconds), [30, null, null]);
  } finally {
    rmSync(outputDir, { recursive: true, force: true });
  }
});

test('new daily runs populate detail and trend tabs and reject false successful measurements', () => {
  const { buildData, validateRun } = require('../scripts/build-dashboard.cjs');
  const history = { sheets: SHEETS.map(sheet => ({ ...sheet, records: [] })) };
  const record = { date: '2026-12-23', environment: 'Sand', process: 'Inventory', items: 5000, status: 'ok', vizixSeconds: 30, cubesSeconds: 1 };
  const first = { schemaVersion: 1, collectedAt: '2026-12-23T10:00:00Z', records: [record] };
  const latest = { ...first, collectedAt: '2026-12-23T11:00:00Z', records: [{ ...record, vizixSeconds: 40 }] };
  const data = buildData(history, [latest, first]);
  assert.equal(data.sheets[0].records[0].vizixSeconds, 40);
  assert.equal(data.sheets[2].records[0].vizixSeconds, 40);
  assert.equal(data.sheets[1].records.length, 0);
  assert.throws(() => validateRun({ ...first, records: [{ ...record, status: 'failed' }] }), /Non-successful/);
  assert.throws(() => validateRun({ ...first, records: [{ ...record, vizixSeconds: -1 }] }), /Invalid vizix/);
  assert.throws(() => validateRun({ ...first, records: [{ ...record, vizixSeconds: null }] }), /Successful records/);
});

test('empty second and third runs preserve the last successful measurements and provenance', () => {
  const { buildData } = require('../scripts/build-dashboard.cjs');
  const history = { sheets: SHEETS.map(sheet => ({ ...sheet, records: [] })) };
  const record = { date: '2026-12-23', environment: 'Prod', process: 'Inventory', items: 5000, status: 'ok', vizixSeconds: 0, cubesSeconds: 0 };
  const first = { schemaVersion: 1, collectedAt: '2026-12-23T10:00:00Z', runUrl: 'https://github.com/team/repo/actions/runs/1', records: [record] };
  for (const status of ['no-data', 'missing', 'failed', 'skipped']) {
    const second = { ...first, collectedAt: '2026-12-23T11:00:00Z', runUrl: 'https://github.com/team/repo/actions/runs/2', records: [{ ...record, status, vizixSeconds: null, cubesSeconds: null }] };
    const third = { ...second, collectedAt: '2026-12-23T12:00:00Z' };
    const data = buildData(history, [third, first, second]);
    for (const sheetIndex of [0, 1]) {
      assert.equal(data.sheets[sheetIndex].records.length, 1);
      const retained = data.sheets[sheetIndex].records[0];
      assert.equal(retained.status, 'ok');
      assert.equal(retained.vizixSeconds, 0);
      assert.equal(retained.cubesSeconds, 0);
      assert.equal(retained.collectedAt, first.collectedAt);
      assert.equal(retained.runUrl, first.runUrl);
    }
    const fourth = { ...first, collectedAt: '2026-12-23T13:00:00Z', records: [{ ...record, vizixSeconds: 40 }] };
    assert.equal(buildData(history, [third, fourth, first, second]).sheets[0].records[0].vizixSeconds, 40);
  }
});

test('empty reruns preserve workbook data in each sheet but new measurements replace it', () => {
  const { buildData } = require('../scripts/build-dashboard.cjs');
  const historical = { date: '2026-12-22', environment: 'Sand', process: 'Receiving', items: 5000, status: 'historical', vizixSeconds: 0, cubesSeconds: null, source: 'workbook', sourceRow: 2203 };
  const history = { sheets: SHEETS.map(sheet => ({ ...sheet, records: recordsForSheet(sheet, [historical]) })) };
  for (const status of ['no-data', 'missing', 'failed', 'skipped']) {
    const empty = { schemaVersion: 1, collectedAt: '2026-12-22T12:00:00Z', records: [{ ...historical, status, vizixSeconds: null, cubesSeconds: null }] };
    const data = buildData(history, [empty]);
    assert.deepEqual(data.sheets[4].records, [historical]);
    assert.deepEqual(data.sheets[6].records, [historical]);
    const valid = { ...empty, collectedAt: '2026-12-22T13:00:00Z', records: [{ ...historical, status: 'ok', source: 'automation', vizixSeconds: 25, cubesSeconds: 1 }] };
    for (const sheetIndex of [4, 6]) assert.equal(buildData(history, [valid, empty]).sheets[sheetIndex].records[0].vizixSeconds, 25);
  }
});

test('partially empty runs update only measured workloads and retain gaps for new dates', () => {
  const { buildData } = require('../scripts/build-dashboard.cjs');
  const history = { sheets: SHEETS.map(sheet => ({ ...sheet, records: [] })) };
  const record = { date: '2026-12-23', environment: 'QAT1', process: 'Inventory', items: 5000, status: 'ok', vizixSeconds: 30, cubesSeconds: 1 };
  const first = { schemaVersion: 1, collectedAt: '2026-12-23T10:00:00Z', records: [record, { ...record, items: 10000 }, { ...record, environment: 'Sand' }] };
  const empty = { ...record, status: 'no-data', vizixSeconds: null, cubesSeconds: null };
  const later = { ...first, collectedAt: '2026-12-24T12:00:00Z', records: [empty, { ...record, items: 10000, vizixSeconds: 0, cubesSeconds: 0 }, { ...empty, date: '2026-12-24' }] };
  const data = buildData(history, [later, first]);
  const qat = data.sheets[3].records;
  assert.equal(qat.length, 3);
  assert.equal(qat.find(row => row.date === '2026-12-23' && row.items === 5000).vizixSeconds, 30);
  assert.equal(qat.find(row => row.items === 10000).vizixSeconds, 0);
  assert.equal(qat.find(row => row.date === '2026-12-24').status, 'no-data');
  assert.equal(data.sheets[2].records[0].vizixSeconds, 30);
  assert.equal(data.sheets[4].records.length, 0);
});

test('run archive is idempotent, checks provenance and preserves separate attempts', () => {
  const { archiveRuns } = require('../scripts/archive-runs.cjs');
  const { mkdtempSync, mkdirSync, writeFileSync, readdirSync, rmSync } = require('node:fs');
  const { tmpdir } = require('node:os');
  const { join } = require('node:path');
  const temporary = mkdtempSync(join(tmpdir(), 'benchmark-archive-'));
  const incoming = join(temporary, 'incoming');
  const archive = join(temporary, 'archive');
  mkdirSync(incoming);
  const run = { schemaVersion: 1, runId: '12345', runAttempt: 1, collectedAt: '2026-12-23T10:00:00Z',
    records: [{ date: '2026-12-23', environment: 'Prod', process: 'Inventory', items: 5000, status: 'failed', vizixSeconds: null, cubesSeconds: null }] };
  try {
    writeFileSync(join(incoming, 'prod.json'), JSON.stringify(run));
    assert.throws(() => archiveRuns(incoming, archive, '999'), /provenance/);
    archiveRuns(incoming, archive, '12345');
    archiveRuns(incoming, archive, '12345');
    assert.equal(readdirSync(archive).length, 1);
    writeFileSync(join(incoming, 'prod.json'), JSON.stringify({ ...run, runAttempt: 2 }));
    archiveRuns(incoming, archive, '12345');
    assert.equal(readdirSync(archive).length, 2);
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
});