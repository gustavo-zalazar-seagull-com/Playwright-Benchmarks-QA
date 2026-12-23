const ExcelJS = require('exceljs');
const { mkdirSync, readdirSync, writeFileSync } = require('node:fs');
const { join, basename } = require('node:path');
const { SHEETS, ENVIRONMENTS, durationSeconds } = require('./lib/benchmark-data.cjs');

function cellValue(cell) {
  const value = cell.value;
  if (value === null || value === undefined) return null;
  if (typeof value !== 'object' || value instanceof Date) return value;
  if ('formula' in value || 'sharedFormula' in value) return value.result ?? null;
  if (value.richText) return value.richText.map(part => part.text).join('');
  return value.text ?? null;
}

function dateValue(value, date1904) {
  const date = value instanceof Date ? value : typeof value === 'number' && value > 30000
    ? new Date(Date.UTC(1899, 11, 30) + (value + (date1904 ? 1462 : 0)) * 86400000) : null;
  return date && Number.isFinite(date.getTime()) && date.getUTCFullYear() >= 2000 ? date.toISOString().slice(0, 10) : null;
}

function timeValue(value) {
  if (value instanceof Date) return value.toISOString().slice(11, 19);
  if (typeof value === 'number' && value >= 0 && value < 1) return new Date(Math.round(value * 86400) * 1000).toISOString().slice(11, 19);
  return typeof value === 'string' && /^\d{1,2}:\d{2}:\d{2}$/.test(value) ? value : null;
}

async function importWorkbook(filename) {
  const workbook = await new ExcelJS.Workbook().xlsx.readFile(filename);
  const sheets = SHEETS.map(definition => {
    const worksheet = workbook.getWorksheet(definition.name);
    if (!worksheet) throw new Error(`Missing expected worksheet: ${definition.name}`);
    const records = [];
    let currentDate = null;
    let currentEnvironment = definition.environment;
    worksheet.eachRow(row => {
      const value = column => cellValue(row.getCell(column));
      const inventory = definition.process === 'Inventory';
      const dateColumn = definition.kind === 'trend' ? 3 : inventory ? 8 : 4;
      const rowDate = dateValue(value(dateColumn), workbook.properties.date1904);
      if (rowDate && rowDate !== currentDate) {
        currentDate = rowDate;
        currentEnvironment = definition.environment;
      }
      if (definition.kind === 'detail') currentEnvironment = ENVIRONMENTS[String(value(inventory ? 9 : 5)).trim()] || currentEnvironment;
      if (!currentDate || !currentEnvironment) return;
      let record;
      if (definition.kind === 'trend') {
        const workload = /^(\d+(?:\.\d+)?)k$/i.exec(String(value(4)).trim());
        if (!workload) return;
        record = {
          items: Number(workload[1]) * 1000, version: value(2),
          vizixSeconds: durationSeconds(value(6)), cubesSeconds: durationSeconds(value(5)),
        };
      } else {
        const offset = inventory ? 4 : 0;
        const process = String(value(7 + offset)).trim();
        if (!['Inventory', 'Receive', 'Receiving'].includes(process)) return;
        const items = value(10 + offset);
        if (typeof items !== 'number' || items <= 0) return;
        const startSend = timeValue(value(12 + offset));
        const endVizix = timeValue(value(13 + offset));
        const endCubes = timeValue(value(14 + offset));
        record = {
          items, tenant: value(6 + offset), events: value(8 + offset), itemsPerEvent: value(9 + offset),
          startSend, endVizix, endCubes,
          vizixSeconds: startSend && endVizix ? durationSeconds(value(16 + offset)) : null,
          cubesSeconds: startSend && endCubes ? durationSeconds(value(17 + offset)) : null,
          rangeStart: timeValue(value(18 + offset)), rangeEnd: timeValue(value(19 + offset)),
        };
      }
      records.push({
        date: currentDate, environment: currentEnvironment, process: definition.process,
        ...record, status: record.vizixSeconds === null ? 'missing' : 'historical',
        source: 'workbook', sourceRow: row.number,
      });
    });
    return { ...definition, records };
  });
  return { schemaVersion: 1, sourceWorkbook: basename(filename), importedAt: new Date().toISOString(), sheets };
}

if (require.main === module) {
  const filename = process.argv[2] || join('.github', 'excelFile', readdirSync('.github/excelFile').find(name => name.endsWith('.xlsx')) || 'missing.xlsx');
  importWorkbook(filename).then(data => {
    mkdirSync('dashboard/data', { recursive: true });
    writeFileSync('dashboard/data/history.json', JSON.stringify(data));
    for (const sheet of data.sheets) {
      const dates = sheet.records.map(record => record.date).sort();
      console.log(`${sheet.name}: ${sheet.records.length} rows, ${dates[0]} to ${dates.at(-1)}`);
    }
  }).catch(error => { console.error(error); process.exitCode = 1; });
}

module.exports = { importWorkbook, cellValue, dateValue, timeValue };