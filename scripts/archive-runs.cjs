const { mkdirSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { readRuns } = require('./build-dashboard.cjs');

function archiveRuns(source, destination, expectedRunId) {
  const runs = readRuns(source);
  if (!runs.length) throw new Error('No benchmark data was downloaded; refusing to publish an empty run.');
  for (const run of runs) {
    if (!/^\d+$/.test(String(run.runId)) || !Number.isInteger(run.runAttempt) || run.runAttempt < 1 ||
      (expectedRunId && String(run.runId) !== String(expectedRunId)) || !run.records.length) throw new Error('Invalid benchmark run provenance');
    const dates = new Set(run.records.map(record => record.date));
    const environments = new Set(run.records.map(record => record.environment));
    if (dates.size !== 1 || environments.size !== 1) throw new Error('Expected one date and environment per run file');
  }
  mkdirSync(destination, { recursive: true });
  for (const run of runs) {
    const record = run.records[0];
    writeFileSync(join(destination, `${record.date}-${record.environment}-${run.runId}-${run.runAttempt}.json`), JSON.stringify(run, null, 2));
  }
  return runs.length;
}

if (require.main === module) {
  try {
    if (!process.argv[2] || !process.argv[3]) throw new Error('Usage: node scripts/archive-runs.cjs INPUT_DIRECTORY ARCHIVE_DIRECTORY');
    console.log(`Archived ${archiveRuns(process.argv[2], process.argv[3], process.env.EXPECTED_RUN_ID)} result documents.`);
  } catch (error) { console.error(error); process.exitCode = 1; }
}
module.exports = { archiveRuns };