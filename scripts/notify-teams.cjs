const { parseArgs } = require('node:util');

function testNotificationPayload() {
  return { type: 'message', attachments: [{ contentType: 'application/vnd.microsoft.card.adaptive', contentUrl: null, content: {
    $schema: 'http://adaptivecards.io/schemas/adaptive-card.json', type: 'AdaptiveCard', version: '1.2',
    body: [
      { type: 'TextBlock', weight: 'Bolder', text: 'TEST: Benchmark notifications', wrap: true },
      { type: 'TextBlock', text: 'GitHub Actions reached this Teams chat through the configured webhook.', wrap: true },
      { type: 'TextBlock', text: 'Connection test only. No benchmarks were run and no dashboard was published.', wrap: true },
    ],
  } }] };
}

function notificationPayload({ pageUrl, date, measured, expected, conclusion }) {
  const base = new URL(pageUrl);
  if (base.protocol !== 'https:' || base.username || base.password || base.search || base.hash) throw new Error('Dashboard URL must be HTTPS without credentials, query parameters or fragments.');
  if (!base.pathname.endsWith('/')) base.pathname += '/';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date) throw new Error('Invalid benchmark date.');
  if (expected !== 18 || !Number.isInteger(measured) || measured < 0 || measured > expected) throw new Error('Invalid measurement counts.');
  if (!['success', 'failure', 'cancelled', 'timed_out', 'action_required', 'neutral', 'skipped', 'stale', 'startup_failure'].includes(conclusion)) throw new Error('Invalid benchmark conclusion.');
  return { type: 'message', attachments: [{ contentType: 'application/vnd.microsoft.card.adaptive', contentUrl: null, content: {
    $schema: 'http://adaptivecards.io/schemas/adaptive-card.json', type: 'AdaptiveCard', version: '1.2',
    body: [
      { type: 'TextBlock', weight: 'Bolder', text: conclusion === 'success' ? 'Benchmarks completed' : `Benchmark run finished: ${conclusion}`, wrap: true },
      { type: 'TextBlock', text: `${date} / GMT-4. ${measured}/${expected} workloads have both measurements in the dashboard.`, wrap: true },
      { type: 'TextBlock', text: 'Here are the dashboard and daily summary, including Inventory and Receiving screenshots. Empty reruns retain earlier same-day measurements.', wrap: true },
    ],
    actions: [
      { type: 'Action.OpenUrl', title: 'Dashboard', url: new URL(`?date=${date}`, base).href },
      { type: 'Action.OpenUrl', title: 'Daily summary', url: new URL(`summaries/${date}/`, base).href },
    ],
  } }] };
}

async function notifyTeams(payload, { webhookUrl, enabled = false, fetchImpl = fetch } = {}) {
  if (!enabled) return { skipped: true };
  let endpoint;
  try { endpoint = new URL(webhookUrl); } catch { throw new Error('Set the TEAMS_WEBHOOK_URL secret to the Teams Workflows trigger URL.'); }
  if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || endpoint.port || endpoint.hash ||
      !['.logic.azure.com', '.api.powerplatform.com'].some(suffix => endpoint.hostname.endsWith(suffix))) {
    throw new Error('Use an approved HTTPS Teams Workflows URL on logic.azure.com or api.powerplatform.com.');
  }
  const body = JSON.stringify(payload);
  if (Buffer.byteLength(body) > 28_000) throw new Error('Teams notification exceeds the message size budget.');
  let response;
  try {
    response = await fetchImpl(endpoint.href, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body,
      redirect: 'error', signal: AbortSignal.timeout(30_000) });
  } catch {
    throw new Error('Teams request was not confirmed. Check workflow history before retrying to avoid duplicates.');
  }
  if (!response.ok) throw new Error(`Teams workflow returned HTTP ${response.status}. Check workflow history before retrying.`);
  return { accepted: true };
}

if (require.main === module) {
  const { values } = parseArgs({ options: { 'dry-run': { type: 'boolean', default: false }, test: { type: 'boolean', default: false } } });
  if (!values['dry-run'] && process.env.BENCHMARK_TEAMS_ENABLED !== 'true') {
    console.log('Teams notifications are disabled.');
  } else {
    Promise.resolve().then(async () => {
      const payload = values.test ? testNotificationPayload() : notificationPayload({ pageUrl: process.env.DASHBOARD_URL, date: process.env.BENCHMARK_DATE,
        measured: Number(process.env.BENCHMARK_MEASURED), expected: Number(process.env.BENCHMARK_EXPECTED), conclusion: process.env.BENCHMARK_CONCLUSION });
      if (values['dry-run']) { console.log(JSON.stringify(payload, null, 2)); return; }
      await notifyTeams(payload, { webhookUrl: process.env.TEAMS_WEBHOOK_URL, enabled: true });
      console.log('Teams workflow accepted the notification. Confirm delivery in Teams or the flow run history.');
    }).catch(error => { console.error(error.message); process.exitCode = 1; });
  }
}

module.exports = { notificationPayload, testNotificationPayload, notifyTeams };