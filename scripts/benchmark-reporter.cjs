const { mkdirSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { durationSeconds, recordKey } = require('./lib/benchmark-data.cjs');

class BenchmarkReporter {
  constructor(options = {}) {
    this.outputDir = options.outputDir || 'benchmark-results/data';
    this.records = new Map();
  }

  metadata(test) {
    const annotation = test.annotations.find(item => item.type === 'benchmark');
    return annotation ? JSON.parse(annotation.description) : null;
  }

  onBegin(config, suite) {
    for (const test of suite.allTests()) {
      const metadata = this.metadata(test);
      if (metadata) this.records.set(recordKey(metadata), this.record(metadata, 'missing'));
    }
  }

  record(metadata, status, row = {}) {
    return {
      ...metadata, tenant: 'FALA', events: metadata.items / 500, itemsPerEvent: 500,
      status, startSend: row.startSend && row.startSend !== '-' ? row.startSend : null,
      endVizix: row.endVizix && row.endVizix !== '-' ? row.endVizix : null,
      endCubes: row.endCubes && row.endCubes !== '-' ? row.endCubes : null,
      vizixSeconds: status === 'ok' ? durationSeconds(row.vizixTime) : null,
      cubesSeconds: status === 'ok' ? durationSeconds(row.cubesTime) : null,
      source: 'automation', version: null,
    };
  }

  onTestEnd(test, result) {
    const metadata = this.metadata(test);
    if (!metadata) return;
    const attachment = result.attachments.find(item => item.name === 'benchmark-row');
    const row = attachment?.body ? JSON.parse(attachment.body.toString()) : null;
    const status = result.status === 'passed' ? row ? row.noData ? 'no-data' : 'ok' : 'missing'
      : result.status === 'skipped' ? 'skipped' : 'failed';
    this.records.set(recordKey(metadata), this.record(metadata, status, status === 'ok' ? row : {}));
  }

  onEnd() {
    if (!this.records.size) return;
    mkdirSync(this.outputDir, { recursive: true });
    const groups = new Map();
    for (const record of this.records.values()) {
      const key = `${record.date}-${record.environment}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(record);
    }
    for (const [key, records] of groups) {
      const runId = process.env.GITHUB_RUN_ID || null;
      writeFileSync(join(this.outputDir, `${key}.json`), JSON.stringify({
        schemaVersion: 1, collectedAt: new Date().toISOString(), runId,
        runAttempt: Number(process.env.GITHUB_RUN_ATTEMPT || 1),
        runUrl: runId ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${runId}` : null,
        records,
      }, null, 2));
    }
  }
}

module.exports = BenchmarkReporter;