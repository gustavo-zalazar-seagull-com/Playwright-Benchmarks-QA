import Chart from 'chart.js/auto';
import { createIcons, Copy, Download, FileSpreadsheet, ChevronLeft, ChevronRight, Clock3, ImageDown } from 'lucide';
import './style.css';

const icons = { Copy, Download, FileSpreadsheet, ChevronLeft, ChevronRight, Clock3, ImageDown };
const byId = id => document.getElementById(id);
const environmentNames = { Prod: 'YT1 / Prod', Sand: 'YTS1 / Sand', QAT1: 'QAT1' };
const colors = { Prod: '#3c72a4', Sand: '#176e55', QAT1: '#b85c00' };
const state = { data: null, sheet: 0, date: null, metric: 'vizixSeconds', historyPage: 0, charts: {} };
const formatDate = date => new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`));
const duration = value => value === null || value === undefined ? '-' : `${Math.floor(value / 3600)}:${String(Math.floor(value % 3600 / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
const sheet = () => state.data.sheets[state.sheet];
const environment = () => sheet().environment || byId('environment').value;
const filtered = () => sheet().records.filter(record => environment() === 'All' || record.environment === environment());
const daily = () => filtered().filter(record => record.date === state.date).sort((left, right) => ['Prod', 'Sand', 'QAT1'].indexOf(left.environment) - ['Prod', 'Sand', 'QAT1'].indexOf(right.environment) || left.items - right.items);
let toastTimer;

function toast(message) {
  byId('toast').textContent = message;
  byId('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { byId('toast').hidden = true; }, 4500);
}

function syncDates() {
  const dates = [...new Set(sheet().records.map(record => record.date))].sort().reverse();
  if (!dates.includes(state.date)) state.date = dates[0];
  byId('date').innerHTML = dates.map(date => `<option value="${date}">${formatDate(date)}</option>`).join('');
  byId('date').value = state.date;
}

function drawChart(name, type, labels, datasets, overrides = {}) {
  state.charts[name]?.destroy();
  state.charts[name] = new Chart(byId(`${name}-chart`), {
    type, data: { labels, datasets },
    plugins: [{ id: 'white-background', beforeDraw(chart) {
      const context = chart.ctx;
      context.save(); context.globalCompositeOperation = 'destination-over'; context.fillStyle = '#ffffff';
      context.fillRect(0, 0, chart.width, chart.height); context.restore();
    } }],
    options: { responsive: true, maintainAspectRatio: false, animation: false,
      interaction: { mode: 'index', intersect: false },
      plugins: { legend: { position: 'bottom', labels: { usePointStyle: true, boxWidth: 7, padding: 18, font: { family: 'IBM Plex Sans', size: 11 } } },
        tooltip: { callbacks: { label: context => `${context.dataset.label}: ${duration(context.parsed.y)} (${context.parsed.y}s)` } } },
      scales: { y: { beginAtZero: true, title: { display: true, text: 'Seconds' }, grid: { color: '#e9eeeb' } }, x: { grid: { display: false }, ticks: { maxTicksLimit: 7, maxRotation: 0 } } },
      ...overrides,
    },
  });
}

function resetComparison() {
  const dates = [...new Set(sheet().records.map(record => record.date))].sort();
  byId('comparison-start').value = dates[Math.max(0, dates.length - 7)];
  byId('comparison-end').value = dates.at(-1);
  byId('comparison-environment').value = sheet().environment || 'Prod';
  byId('comparison-environment').disabled = Boolean(sheet().environment);
  renderComparison();
}

function renderComparison() {
  const start = byId('comparison-start').value;
  const end = byId('comparison-end').value;
  const selectedEnvironment = byId('comparison-environment').value;
  const metric = byId('comparison-metric').value;
  const invalid = !start || !end || start > end;
  const records = invalid ? [] : sheet().records.filter(record => record.environment === selectedEnvironment && record.date >= start && record.date <= end);
  const dates = [...new Set(records.map(record => record.date))].sort();
  const points = dates.flatMap(date => [5000, 10000, 15000].map(items => ({ date, items, record: records.find(record => record.date === date && record.items === items) })));
  byId('comparison-title').textContent = `${environmentNames[selectedEnvironment]} / ${sheet().process} / ${metric === 'vizixSeconds' ? 'ViZix' : 'Cubes'}`;
  byId('comparison-count').textContent = `${dates.length} recorded days`;
  byId('comparison-message').textContent = invalid ? 'Enter a valid start and end date.' : dates.length ? '' : 'No measurements recorded in this date range.';
  byId('comparison-message').hidden = !invalid && dates.length > 0;
  byId('comparison-scroll').hidden = invalid || dates.length === 0;
  for (const button of document.querySelectorAll('[data-copy-chart="comparison"], [data-download-chart="comparison"]')) button.disabled = invalid || !dates.length;
  state.charts.comparison?.destroy();
  delete state.charts.comparison;
  if (invalid || !dates.length) return;
  byId('comparison-size').style.minWidth = `${dates.length * 150 + 70}px`;
  drawChart('comparison', 'bar', points.map(point => [`${point.items / 1000}k`, point.items === 10000 ? `${point.date.slice(5, 7)}/${point.date.slice(8, 10)}/${point.date.slice(0, 4)}` : '']), [{
    label: environmentNames[selectedEnvironment], backgroundColor: colors[selectedEnvironment], maxBarThickness: 16, categoryPercentage: .8, barPercentage: .7,
    data: points.map(point => point.record?.[metric] ?? null),
  }], {
    plugins: { legend: { display: false }, tooltip: { callbacks: {
      title: contexts => { const point = points[contexts[0].dataIndex]; return `${formatDate(point.date)} / ${point.items.toLocaleString()} items`; },
      label: context => `${metric === 'vizixSeconds' ? 'ViZix' : 'Cubes'}: ${duration(context.parsed.y)} (${context.parsed.y}s)`,
    } } },
    scales: { y: { beginAtZero: true, title: { display: true, text: 'Seconds' }, grid: { color: '#e9eeeb' } },
      x: { ticks: { autoSkip: false, maxRotation: 0, font: { size: 10 } }, grid: { color: context => context.index % 3 === 0 ? '#dce3df' : 'transparent', offset: true, drawOnChartArea: false } } },
  });
}

function renderCharts() {
  const metricName = state.metric === 'vizixSeconds' ? 'ViZix' : 'Cubes';
  byId('daily-title').textContent = `${sheet().process} / ${metricName}`;
  byId('trend-title').textContent = `${Number(byId('workload').value).toLocaleString()} items / ${metricName}`;
  const environments = environment() === 'All' ? ['Prod', 'Sand', 'QAT1'] : [environment()];
  const workloads = [...new Set(daily().map(record => record.items))].sort((left, right) => left - right);
  const shownWorkloads = workloads.length ? workloads : [5000, 10000, 15000];
  drawChart('daily', 'bar', shownWorkloads.map(items => `${items / 1000}k items`), environments.map(name => ({
    label: environmentNames[name], backgroundColor: colors[name], borderRadius: 2, maxBarThickness: 35,
    data: shownWorkloads.map(items => daily().find(record => record.environment === name && record.items === items)?.[state.metric] ?? null),
  })));
  const endDate = new Date(`${state.date}T00:00:00Z`);
  const startDate = new Date(endDate);
  const period = byId('period').value;
  startDate.setUTCDate(startDate.getUTCDate() - (Number(period) || 1) + 1);
  const start = startDate.toISOString().slice(0, 10);
  const records = filtered().filter(record => record.items === Number(byId('workload').value) && record.date <= state.date && (period === 'all' || record.date >= start));
  const dates = period === 'all' ? [...new Set(records.map(record => record.date))].sort() : Array.from({ length: Number(period) }, (_, index) => new Date(startDate.getTime() + index * 86400000).toISOString().slice(0, 10));
  drawChart('trend', 'line', dates.map(date => period === 'all' ? date.slice(2).replaceAll('-', '/') : date.slice(5).replace('-', '/')), environments.map(name => ({
    label: environmentNames[name], borderColor: colors[name], backgroundColor: colors[name], borderWidth: 2,
    pointRadius: dates.length > 60 ? 1 : 3, tension: 0, spanGaps: false,
    data: dates.map(date => records.find(record => record.environment === name && record.date === date)?.[state.metric] ?? null),
  })));
  for (const button of document.querySelectorAll('[data-metric]')) button.setAttribute('aria-pressed', String(button.dataset.metric === state.metric));
}

function columns() {
  const common = [['Date', record => record.date], ['Environment', record => environmentNames[record.environment]]];
  const detail = [['Tenant', record => record.tenant], ['Events', record => record.events], ['Items/event', record => record.itemsPerEvent],
    ['Total items', record => record.items], ['tsEdgeIn', record => record.startSend], ['tsMongoIn', record => record.endVizix], ['tsCoreIn', record => record.endCubes]];
  const trend = [['Version', record => record.version], ['Total items', record => record.items]];
  return [...common, ...(sheet().kind === 'detail' ? detail : trend), ['ViZix time', record => duration(record.vizixSeconds)], ['Cubes time', record => duration(record.cubesSeconds)],
    ...(sheet().kind === 'detail' ? [['Range start', record => record.rangeStart], ['Range end', record => record.rangeEnd]] : []), ['Status', record => record.status]];
}

function renderTable(id, records) {
  const headers = columns();
  byId(id).innerHTML = `<thead><tr>${headers.map(([name]) => `<th scope="col">${escapeHtml(name)}</th>`).join('')}</tr></thead><tbody>${records.map(record => `<tr>${headers.map(([name, getter]) => {
    const value = getter(record);
    if (name === 'ViZix time') return `<td class="duration vizix-time" style="color: ${colors[record.environment]}">${escapeHtml(value)}</td>`;
    return name === 'Status' ? `<td><span class="status ${escapeHtml(record.status)}">${escapeHtml(value)}</span></td>` : `<td class="${name.endsWith('time') ? 'duration' : typeof value === 'number' ? 'numeric' : ''}">${escapeHtml(value ?? '-')}</td>`;
  }).join('')}</tr>`).join('')}</tbody>`;
}

function historical() {
  return [...filtered()].sort((left, right) => right.date.localeCompare(left.date) || left.environment.localeCompare(right.environment) || left.items - right.items);
}

function renderHistory() {
  const records = historical();
  const pageSize = Number(byId('history-size').value);
  const pages = Math.ceil(records.length / pageSize);
  state.historyPage = Math.max(0, Math.min(state.historyPage, pages - 1));
  const offset = state.historyPage * pageSize;
  renderTable('history-results', records.slice(offset, offset + pageSize));
  byId('history-count').textContent = records.length ? `${offset + 1}-${Math.min(offset + pageSize, records.length)} of ${records.length.toLocaleString()} rows / newest first` : 'No historical rows';
  byId('history-previous').disabled = state.historyPage === 0;
  byId('history-next').disabled = state.historyPage >= pages - 1;
  byId('copy-history').disabled = records.length === 0;
  byId('history-csv').disabled = records.length === 0;
}

function render() {
  const records = daily();
  const valid = records.filter(record => record.vizixSeconds !== null);
  const worst = valid.length ? Math.max(...valid.map(record => record.vizixSeconds)) : null;
  const expected = (environment() === 'All' ? 3 : 1) * 3;
  const stats = [['Measured workloads', `${valid.length} / ${expected}`, '5k, 10k, 15k'], ['Environments', `${new Set(valid.map(record => record.environment)).size}`, environment() === 'All' ? 'YT1 / YTS1 / QAT1' : environmentNames[environment()]],
    ['Slowest ViZix', duration(worst), 'h:mm:ss'], ['Missing or unsuccessful', String(Math.max(0, expected - valid.length)), 'workloads']];
  byId('summary').innerHTML = stats.map(([label, value, detail]) => `<div class="stat"><span class="stat-label">${label}</span><span class="stat-value">${value}</span><span class="stat-detail">${detail}</span></div>`).join('');
  byId('sheet-name').textContent = sheet().name;
  byId('block-title').textContent = formatDate(state.date);
  byId('row-count').textContent = `${records.length} rows`;
  renderTable('results', records);
  renderHistory();
  byId('empty').hidden = records.length > 0;
  byId('copy-table').disabled = records.length === 0;
  const dates = [...byId('date').options].map(option => option.value);
  byId('previous').disabled = dates.indexOf(state.date) === dates.length - 1;
  byId('next').disabled = dates.indexOf(state.date) <= 0;
  byId('source-info').textContent = records.some(record => record.source === 'automation') ? 'Source: automated benchmark run' : 'Source: imported Excel history';
  const runUrl = records.find(record => record.runUrl)?.runUrl;
  if (runUrl && /^https:\/\/github\.com\/[^/]+\/[^/]+\/actions\/runs\/\d+$/.test(runUrl)) {
    const link = document.createElement('a'); link.href = runUrl; link.textContent = ' View run'; link.target = '_blank'; link.rel = 'noopener'; byId('source-info').append(link);
  }
  byId('updated').textContent = `Built ${new Date(state.data.generatedAt).toLocaleString('en-US', { timeZone: 'Etc/GMT+4' })} GMT-4`;
  renderCharts();
  const url = new URL(location.href); url.searchParams.set('sheet', sheet().name); url.searchParams.set('date', state.date); history.replaceState(null, '', url);
}

function selectSheet(index) {
  state.sheet = index;
  byId('environment').disabled = Boolean(sheet().environment);
  byId('environment').value = sheet().environment || 'All';
  for (const button of byId('tabs').children) button.setAttribute('aria-current', Number(button.dataset.sheet) === index ? 'page' : 'false');
  state.historyPage = 0;
  resetComparison();
  syncDates(); render();
}

function exportText(records, separator) {
  const clean = value => {
    const text = String(value ?? '').replace(/[\t\r\n]/g, ' ');
    const safe = /^[=+@-]/.test(text) ? `'${text}` : text;
    return separator === ',' ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const headers = columns();
  return [headers.map(([name]) => clean(name)).join(separator), ...records.map(record => headers.map(([, getter]) => clean(getter(record))).join(separator))].join('\r\n');
}

function download(blob, filename) {
  const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href = url; anchor.download = filename; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function chartImage(name) {
  const source = state.charts[name].canvas;
  const output = document.createElement('canvas');
  output.width = Math.max(900, source.width);
  const chartHeight = Math.round(source.height * output.width / source.width);
  output.height = chartHeight + 90;
  const context = output.getContext('2d');
  context.fillStyle = '#ffffff'; context.fillRect(0, 0, output.width, output.height);
  context.fillStyle = '#202c29'; context.font = '500 22px "IBM Plex Sans"';
  const metric = name === 'comparison' ? byId('comparison-metric').value : state.metric;
  const selectedEnvironment = name === 'comparison' ? byId('comparison-environment').value : environment();
  context.fillText(`${sheet().name} / ${metric === 'vizixSeconds' ? 'ViZix' : 'Cubes'} processing time`, 24, 32);
  context.fillStyle = '#68746f'; context.font = '16px "IBM Plex Sans"';
  const contextLabel = name === 'comparison' ? `${formatDate(byId('comparison-start').value)} - ${formatDate(byId('comparison-end').value)} / 5k, 10k, 15k items` : name === 'daily' ? formatDate(state.date)
    : `Through ${formatDate(state.date)} / ${byId('workload').value} items / ${byId('period').selectedOptions[0].textContent}`;
  context.fillText(`${contextLabel} / ${selectedEnvironment === 'All' ? 'All environments' : environmentNames[selectedEnvironment]} / GMT-4`, 24, 62);
  context.drawImage(source, 0, 90, output.width, chartHeight);
  return new Promise(resolve => output.toBlob(resolve, 'image/png'));
}

byId('previous').onclick = () => { byId('date').selectedIndex += 1; state.date = byId('date').value; render(); };
byId('next').onclick = () => { byId('date').selectedIndex -= 1; state.date = byId('date').value; render(); };
byId('date').onchange = () => { state.date = byId('date').value; render(); };
byId('environment').onchange = () => { state.historyPage = 0; render(); };
for (const id of ['comparison-start', 'comparison-end', 'comparison-environment', 'comparison-metric']) byId(id).onchange = renderComparison;
byId('history-size').onchange = () => { state.historyPage = 0; renderHistory(); };
byId('history-previous').onclick = () => { state.historyPage -= 1; renderHistory(); };
byId('history-next').onclick = () => { state.historyPage += 1; renderHistory(); };
byId('copy-history').onclick = async () => {
  try { await navigator.clipboard.writeText(exportText(historical(), '\t')); toast('Full history copied.'); }
  catch { download(new Blob([exportText(historical(), '\t')], { type: 'text/tab-separated-values' }), `${sheet().name}-history.tsv`); toast('Clipboard unavailable. History downloaded.'); }
};
byId('history-csv').onclick = () => download(new Blob(['\uFEFF' + exportText(historical(), ',')], { type: 'text/csv;charset=utf-8' }), `${sheet().name}-history.csv`);
byId('workload').onchange = renderCharts;
byId('period').onchange = renderCharts;
for (const button of document.querySelectorAll('[data-metric]')) button.onclick = () => { state.metric = button.dataset.metric; renderCharts(); };
byId('copy-table').onclick = async () => {
  try { await navigator.clipboard.writeText(exportText(daily(), '\t')); toast('Daily table copied.'); }
  catch { download(new Blob([exportText(daily(), '\t')], { type: 'text/tab-separated-values' }), `${sheet().name}-${state.date}.tsv`); toast('Clipboard unavailable. Table downloaded.'); }
};
byId('download-csv').onclick = () => download(new Blob(['\uFEFF' + exportText(filtered(), ',')], { type: 'text/csv;charset=utf-8' }), `${sheet().name}-history.csv`);
for (const button of document.querySelectorAll('[data-copy-chart], [data-download-chart]')) button.onclick = async () => {
  const name = button.dataset.copyChart || button.dataset.downloadChart;
  const chart = state.charts[name];
  if (!chart) return;
  const blob = await chartImage(name);
  if (!blob) return toast('Chart export failed.');
  if (button.dataset.copyChart) {
    try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]); toast('Chart copied.'); return; }
    catch { toast('Image clipboard unavailable. PNG downloaded.'); }
  }
  const rangeLabel = name === 'comparison' ? `${byId('comparison-start').value}-to-${byId('comparison-end').value}` : state.date;
  const metric = name === 'comparison' ? byId('comparison-metric').value : state.metric;
  download(blob, `${sheet().name}-${rangeLabel}-${name}-${metric}.png`);
};

createIcons({ icons });
document.querySelectorAll('.toolbar button, .toolbar select').forEach(control => { control.disabled = true; });
fetch('./data.json').then(response => { if (!response.ok) throw new Error(`HTTP ${response.status}`); return response.json(); }).then(data => {
  state.data = data;
  const parameters = new URLSearchParams(location.search);
  state.date = parameters.get('date');
  byId('tabs').innerHTML = data.sheets.map((item, index) => `<button data-sheet="${index}">${escapeHtml(item.name)}</button>`).join('');
  for (const button of byId('tabs').children) button.onclick = () => selectSheet(Number(button.dataset.sheet));
  byId('loading').hidden = true;
  byId('content').hidden = false;
  document.querySelectorAll('.toolbar button, .toolbar select').forEach(control => { control.disabled = false; });
  selectSheet(Math.max(0, data.sheets.findIndex(item => item.name === parameters.get('sheet'))));
}).catch(error => { byId('loading').textContent = `Benchmark data could not be loaded (${error.message}).`; });