const SHEETS = [
  { name: 'INVENTORY EXC', process: 'Inventory', environment: null, kind: 'detail' },
  { name: 'INV. PROD', process: 'Inventory', environment: 'Prod', kind: 'trend' },
  { name: 'INV. SND', process: 'Inventory', environment: 'Sand', kind: 'trend' },
  { name: 'INV. QAT1', process: 'Inventory', environment: 'QAT1', kind: 'trend' },
  { name: 'RECEIVE EXC', process: 'Receiving', environment: null, kind: 'detail' },
  { name: 'REC. PROD', process: 'Receiving', environment: 'Prod', kind: 'trend' },
  { name: 'REC. SND', process: 'Receiving', environment: 'Sand', kind: 'trend' },
  { name: 'REC. QAT1', process: 'Receiving', environment: 'QAT1', kind: 'trend' },
];

const ENVIRONMENTS = { YT1: 'Prod', YTS1: 'Sand', QAT1: 'QAT1' };

function benchmarkDate(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Etc/GMT+4', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

function durationSeconds(value) {
  if (value === null || value === undefined || value === '' || value === '-') return null;
  if (typeof value === 'number') return Number.isFinite(value) && value >= 0 ? Math.round(value * 86400) : null;
  if (value instanceof Date) return durationSeconds((value.getTime() - Date.UTC(1899, 11, 30)) / 86400000);
  const match = /^(\d+):([0-5]\d):([0-5]\d)$/.exec(String(value));
  return match ? Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]) : null;
}

function recordKey(record) {
  return [record.date, record.environment, record.process, record.items].join('|');
}

function mergeRecords(previous, incoming) {
  const records = new Map(previous.map(record => [recordKey(record), record]));
  for (const record of incoming) records.set(recordKey(record), record);
  return [...records.values()].sort((left, right) => recordKey(left).localeCompare(recordKey(right)));
}

function recordsForSheet(sheet, records) {
  return records.filter(record => record.process === sheet.process && (!sheet.environment || record.environment === sheet.environment));
}

module.exports = { SHEETS, ENVIRONMENTS, benchmarkDate, durationSeconds, recordKey, mergeRecords, recordsForSheet };