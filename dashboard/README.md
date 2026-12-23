# Benchmark Dashboard

A static replacement for the daily Excel copy/paste process. The eight workbook tabs are represented by daily tables and interactive charts. Data can be copied as an Excel-compatible table or downloaded as CSV; charts can be copied as images or downloaded as PNG. The original workbook remains downloadable, including its original formulas, notes, formatting, and charts.

The main day-by-day bar chart groups 5k, 10k, and 15k workloads under each recorded date. It defaults to the latest seven recorded days in the selected sheet. Its date range, environment, and metric controls are independent of the daily view; missing measurements are gaps, not zeroes. On environment-specific tabs, its environment is fixed to that tab. Copied/downloaded images include the selected range and metric.

The full-history table at the bottom includes all recorded dates for the selected sheet and the main environment filter, newest first. It is not restricted by either the daily date or the comparison chart's date range. Pagination changes only the visible rows; Copy history and CSV export all matching rows.

## Local Preview

```powershell
npm ci
npm run dashboard:build
npm run dashboard:summary
npm run dashboard:serve
```

Open the URL printed by the server, normally http://127.0.0.1:4173. The server only listens on localhost and selects another port if occupied. Assets, fonts, and chart libraries are bundled locally; there are no external analytics or CDN requests.

## Workbook Migration

The source is `.github/excelFile/[YT1][YTS1][QAT1]-Daily Benchmarks Tests.xlsx`. `dashboard/data/history.json` contains 7,288 imported rows across all eight sheets, through December 22, 2026. It is the initial history snapshot and should be committed alongside the workbook.

| Workbook tab | Data |
| --- | --- |
| INVENTORY EXC | Inventory detail, all environments |
| INV. PROD / INV. SND / INV. QAT1 | Inventory trends for Prod / Sand / QAT1 |
| RECEIVE EXC | Receiving detail, all environments |
| REC. PROD / REC. SND / REC. QAT1 | Receiving trends for Prod / Sand / QAT1 |

YT1 maps to Prod; YTS1 maps to Sand. The workload mapping is 10/20/30 events, 500 items per event, giving 5,000/10,000/15,000 items in each process's three configured windows. These are planned workload sizes, not measured row counts. Update the test annotations if workloads change.

The importer reads cached Excel formula results; it does not recalculate formulas. Historical versions and durations remain as recorded, even where they differ from timestamp subtraction. Blank detailed timestamps are treated as missing measurements rather than charting a formula's cached zero. Genuine measured zero durations remain valid. The source workbook preserves every original cell for audit.

The Sand trend sheets end on December 17 and the QAT1 trend sheets on December 10, although their detailed sheets contain later data. These historical gaps are preserved, not silently backfilled. New automated results populate both the corresponding detailed and trend tabs. New versions remain blank because the benchmark does not currently collect application versions.

To re-import an intentionally updated workbook, run `npm run dashboard:import` and review the changed history before committing. The website does not modify the Excel file itself. Existing HTML reports are not backfilled over the authoritative workbook history.

## Daily Data Flow

1. Existing benchmark tests query their configured time windows, using the current date in fixed GMT-4.
2. Each test attaches its extracted row. The reporter writes final outcomes to `benchmark-results/data`, including failed, skipped, and no-data workloads.
3. The existing benchmark workflow uploads a separate `benchmark-data` artifact, even if tests fail. Credentials, screenshots, traces, and raw error messages are not included in these result documents.
4. Once explicitly enabled, the Dashboard workflow downloads results from that exact default-branch run and validates them. It retains each run/attempt on the `benchmark-data` branch.
5. The site combines the imported workbook with archived runs. The latest successful measurement wins for a matching date, environment, process, and workload. Empty, missing, failed, or skipped reruns do not replace existing measurements, whether imported from Excel or collected by an earlier run. A partial rerun updates only workloads that have data. Valid zero durations count as data. Reruns do not duplicate daily rows or erase other environments. All attempts remain in the archive, and retained measurements keep their original source and collection time.
6. A dated daily summary captures Inventory and Receiving and lists all 18 workloads, using the merged dashboard data. The source workflow conclusion is displayed separately from measurement availability. The source artifact supplies the date, so delayed runs do not get labeled as a different day. A manual Dashboard run uses the latest recorded date and labels the report as a snapshot.
7. Summary pages and screenshots are retained under `summaries/YYYY-MM-DD/` on the `benchmark-data` branch and restored into each deployment. A same-date rerun refreshes that day's report; older dates remain accessible. This adds PNG storage to the archive branch. `summary.html` links to the most recently generated summary. A missing process/date has an explicit unavailable-image message, never a screenshot of an older day.
8. GitHub Pages publishes the rebuilt dashboard and summaries. If separately enabled, a Teams notification sends the dashboard and dated summary links after deployment succeeds. A failed benchmark can still publish available results, with its failure status shown honestly.

Historical rows have a `historical` status, not an inferred test pass. When no measurement exists for the same date and workload, the latest missing/failed result appears as a gap, never a successful zero or a copy of another day's data. Dates without recorded runs do not get fabricated daily blocks. A run stopped before it can emit JSON cannot be recovered automatically; the publishing workflow fails rather than deleting previous data. Rerun the benchmark after resolving that failure. Artifacts last 14 days; the data branch retains collected history independently of artifact retention. Publication must be enabled for automatic archival to occur.

To preview real local test outputs, set `DASHBOARD_ARCHIVE_DIR` to `benchmark-results/data` before building. Do not run live benchmarks just to preview the site. The default local build uses only the historical snapshot.

## Enable GitHub Pages

**Visibility approval is required. Nothing is published by default.** A private repository does not necessarily mean its GitHub Pages site is private. The deployment contains benchmark results and the entire original workbook. Never enable public Pages without approval to share that data.

1. Confirm the required access model. For internal-only access, use your organization's supported private Pages access controls, or deploy the same `dashboard-dist` output to an authenticated internal static host. Do not use a JavaScript password screen as access control.
2. Commit and push the implementation, workbook, imported history, and lockfile to the default branch. No commits or remote changes are made by the local setup.
3. In repository Settings > Pages, select **GitHub Actions** as the build source. Confirm visibility and create/configure the `github-pages` environment and any approval rules under Settings > Environments. Until configured, the editor may flag that environment and the new repository variable as unknown.
4. Allow the publishing workflow to write to the dedicated `benchmark-data` branch. Organization rules or branch rulesets may require administrator configuration; the workflow does not bypass them.
5. In Settings > Secrets and variables > Actions > Variables, create `BENCHMARK_PAGES_ENABLED` with value `true` only after visibility approval.
6. Run **Benchmark Dashboard** manually from the default branch for the initial historical site. The deployment exposes its URL. Future default-branch **Falabella Benchmark** completions trigger updates automatically, including partial failures.

The publishing workflow checks out trusted default-branch code, checks the source repository/branch and expected run ID, and never executes code from downloaded benchmark artifacts. It uses the repository's short-lived `GITHUB_TOKEN`; no personal access token is required. The benchmark schedule remains 05:37 GMT-4 (09:37 UTC).

Setting `BENCHMARK_PAGES_ENABLED` to `false` stops future publication and archival; it does not unpublish an already deployed site. Use Settings > Pages to unpublish if access needs to be revoked.

## Teams Text and Links (Recommended)

This is the current delivery path: a short Teams card with **Dashboard** and **Daily summary** links. The summary page contains both screenshots and the day's measurements. Teams does not fetch the images, so readers can follow the links and sign in to an approved private site normally. It requires no Entra tenant ID, Graph PowerShell installation, or Graph token in this repository.

**The summary and PNGs inherit the website's visibility.** A public Pages deployment makes them public, even if the Teams chat and GitHub repository are private. Keep `BENCHMARK_PAGES_ENABLED` disabled until the hosting access model is approved. A webhook does not provide website access control. No deployment or Teams delivery has been verified remotely yet.

### Create the Teams Workflow

1. In Teams, open **Workflows** and find a template for posting to a chat when a webhook request is received. Start with yourself as the recipient. Use the current Workflows integration, not the retired Incoming Webhook connector.
2. The trigger must be **When a Teams webhook request is received**. This sender supports its **Anyone** authentication setting only: the secret URL authorizes requests, and no bearer token is sent. Use this only if company policy permits it. If policy requires a tenant-authenticated trigger, leave notifications disabled and request an approved authentication integration; this sender does not implement that mode.
3. Confirm the template processes `attachments` and posts each attachment's `content` as an Adaptive Card. When configuring from blank: add **Apply to each** over `triggerBody()?['attachments']`; inside it use **Post card in a chat or channel**, with Adaptive Card set to `item()?['content']`. Choose Flow bot / Chat with Flow bot and your own account as recipient where available. UI labels and allowed destinations depend on your tenant. A plain-text-only flow cannot consume this card unchanged.
4. Save the flow. Store its webhook URL directly in GitHub: **Settings > Secrets and variables > Actions > New repository secret**, name `TEAMS_WEBHOOK_URL`. Never paste it into Copilot, source code, or logs. The supported commercial-cloud URL hosts end in `.logic.azure.com` or `.api.powerplatform.com`; other clouds need an explicit integration review.
5. Add repository variable `BENCHMARK_TEAMS_ENABLED=true` only when both the site visibility and the workflow destination are approved. `BENCHMARK_PAGES_ENABLED=true` must already be configured for the publishing pipeline. Add a flow co-owner where possible so delivery does not depend on one person's account remaining active.

After committing/pushing these changes, run **Benchmark Dashboard** manually to publish the initial site and check the summary. Manual Dashboard runs do not notify Teams. To test the complete integration, manually run **Falabella Benchmark**; when its dashboard deployment succeeds, the notification job sends the links to your configured recipient. Selected-environment runs can include retained same-day measurements from other environments in the summary.

The success message reads "Benchmarks completed". Failed/cancelled runs explicitly state their conclusion; counts describe available dashboard measurements, not the number of tests that passed. Notification errors fail only the notification job, not the already completed deployment or benchmark. The sender makes one request and does not automatically retry. A `202` response means the workflow accepted the request, not that Teams delivery was confirmed: check the chat and flow run history. Rerunning a notification can create duplicates, so inspect the destination first.

### Test the Webhook Only

The Teams webhook template may configure authentication and the selected group chat automatically; its simplified setup screen does not necessarily show the full trigger/action settings.

After storing the repository secret `TEAMS_WEBHOOK_URL`, open **Actions > Teams Webhook Test > Run workflow**, choose the default branch, check **Send one test message**, and run it once. The expected card starts with **TEST: Benchmark notifications**. This manual test does not require Pages, benchmark results, either enable variable, npm dependencies, or a tenant ID. It uses the same webhook sender as daily notifications and does not change the daily notification enable flags.

If the GitHub job succeeds but nothing appears, open your Teams workflow's run history and inspect its posting action. Webhook acceptance alone does not prove chat delivery. A `401`/`403` response can indicate an authentication mismatch or invalid trigger URL; a URL validation error can indicate the wrong type of webhook. Do not share the URL when reporting errors, and check the chat before retrying to avoid duplicates.

For a local preview only, `npm run teams:notify -- --test --dry-run` prints the test card without contacting Teams or requiring a secret.

### Local Summary Preview

```powershell
npm run dashboard:build
npm run dashboard:summary -- --date 2026-12-22
```

With the preview server running, open http://127.0.0.1:4173/summaries/2026-12-22/ or the dashboard's **Daily summary** link. The summary command starts and closes its own temporary localhost server for capture. Building cleans generated output; run `dashboard:summary` again after a local rebuild. The cloud workflow restores archived pages after that clean build.

For a notification preview without a webhook or network call:

```powershell
$env:DASHBOARD_URL = 'https://example.github.io/benchmarks/'
$env:BENCHMARK_DATE = '2026-12-22'
$env:BENCHMARK_MEASURED = '18'
$env:BENCHMARK_EXPECTED = '18'
$env:BENCHMARK_CONCLUSION = 'success'
npm run teams:notify -- --dry-run
```

Use actual counts when testing a real report. This example only prints the card; it does not claim the site is deployed.

## Optional Direct-Image Teams Test

This earlier, optional pilot uploads images directly into your own Teams chat as Microsoft Graph `hostedContents`. It is separate from the recommended text-and-links workflow above and is not needed for that setup. Nothing in this direct-image pilot is sent automatically. This does not change the dashboard's access controls: keep Pages disabled unless its visibility has been approved.

### Prepare the Two Screenshots

Build and serve the dashboard using Local Preview above. In a second terminal at the repository root:

```powershell
npm run dashboard:capture -- --date 2026-12-22
npm run teams:prepare -- --date 2026-12-22
```

Omit `--date` for today's date in fixed GMT-4. If the preview server selected another port, set `DASHBOARD_PORT` in this terminal to match it. Local builds use workbook history unless `DASHBOARD_ARCHIVE_DIR` points to your archived results; capture does not fetch a deployed site or run live benchmarks.

The ignored `benchmark-results/teams/YYYY-MM-DD/` directory contains Inventory and Receiving PNGs, a manifest, and the prepared `message.json`. These files contain company data: do not commit them, copy them into `dashboard-dist`, or upload them publicly. Capture includes the upper dashboard through the daily/trend charts, not the long tables. The comparison shows Prod / ViZix over the last seven recorded dates through the requested day; daily charts include all environments. Both views must contain the requested date; capture fails instead of silently using an older day. Missing workloads remain visible, and retained same-day measurements follow the dashboard's empty-rerun policy.

The message says "Here are today's Benchmarks" only when the benchmark date is today; historical tests use the explicit date instead. It includes Inventory and Receiving labels and both images. Preparing a message checks the filenames, dates, PNG dimensions, SHA-256 hashes, and a conservative 4 MB total JSON limit. It performs no network requests.

### Send to Your Own Chat

Required one-time setup:

1. A company Microsoft 365 account with Teams and permission to use the Microsoft Graph PowerShell application. Ask IT to approve delegated `ChatMessage.Send` consent if your tenant requires it. A GitHub token or ordinary app client secret cannot replace this delegated permission.
2. Your Microsoft Entra tenant ID and the **chat ID of your own chat**, not your email address or a Teams channel ID. In Teams, create a message in that chat and use **Copy link** if available; the decoded `/l/message/{chat-id}/...` segment identifies the chat. If unavailable, ask IT to identify it using Graph's chat-list API with appropriate read consent. Do not grant extra read permissions just to send these messages.
3. Install the approved authentication module from your own terminal (no administrator elevation needed):

```powershell
Install-Module Microsoft.Graph.Authentication -Scope CurrentUser -Repository PSGallery
```

First perform a dry run with your real tenant and chat IDs:

```powershell
.\scripts\send-teams.ps1 -Date 2026-12-22 -ChatId '<your-own-chat-id>' -TenantId '<tenant-guid>' -WhatIf
```

`-WhatIf` validates/prepares the message but does not authenticate or post. Remove `-WhatIf` only when ready to send; the script asks for confirmation, opens Microsoft's interactive sign-in, and posts as your signed-in user. Complete MFA in Microsoft's browser window. Never paste passwords, access tokens, or sign-in codes into Copilot. Authentication is process-scoped and disconnected afterward; no token is written by these scripts.

Verify the message and both images in Teams. The destination is exactly the supplied chat ID; the script cannot infer that it belongs only to you. A successful Graph response still needs this visual check, particularly for self-chat support in your tenant. On an uncertain failure, check the chat before retrying because a second invocation can create a duplicate message. This is a manual pilot, not an idempotent delivery service.

### Daily Automation Next

After the personal-chat test, IT must approve an unattended sender, such as a managed Power Automate integration that can upload Teams-hosted images, or an approved Teams bot. The simple Teams webhook/card template cannot consume this Graph message directly, and embedding two full screenshots as card data URLs is not a suitable workaround for card-size limits. A short-lived token copied into GitHub Secrets is not a durable daily authentication solution; do not use migration permissions for routine notifications.

The eventual pipeline should capture the merged data for the source run's benchmark date, then deliver only after the relevant build/deployment succeeds, with explicit retry/duplicate handling. Scheduling and automatic delivery are deliberately not enabled during the personal-chat pilot. Microsoft reference: [Send chat messages, including inline images](https://learn.microsoft.com/en-us/graph/api/chatmessage-post?view=graph-rest-1.0#example-6-send-inline-images-along-with-the-message).

## Verification

```powershell
npm run test:dashboard
npm run dashboard:build
npm run test:dashboard:ui
```

The data tests verify known workbook values, missing data, GMT-4 dates, retries, run provenance, and updates to both detailed and trend tabs. Browser tests cover the eight tabs, desktop/mobile layouts, canvas pixels, clipboard controls, downloads, and date navigation. They use a separate Playwright configuration and do not log into the live environments.

Cloud permissions and GitHub Pages deployment still require verification in your repository after the access decision and initial publish.