import { chromium } from 'playwright';
import { spawn, spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DEMO_DIR = dirname(fileURLToPath(import.meta.url));
const ARTIFACTS_DIR = join(DEMO_DIR, 'artifacts');
const FAILURE_DIR = join(DEMO_DIR, 'failures');
const BASE_URL = process.env.DEMO_BASE_URL ?? 'http://127.0.0.1:5173';
const FFMPEG = process.env.DEMO_FFMPEG ?? 'ffmpeg';
const FFPROBE = process.env.DEMO_FFPROBE ??
  (FFMPEG.includes('/') ? join(dirname(FFMPEG), 'ffprobe') : 'ffprobe');
const WIDTH = 1920;
const HEIGHT = 1080;
const SCENE_MS = [20_000, 55_000, 90_000, 130_000, 170_000, 195_000, 220_000, 240_000];
const SCENE_LABELS = [
  'GOAL IN · WORKFLOW OUT',
  'CLARIFY · COMPARE',
  'SERVER-SIDE PERMISSION GATE',
  'APPROVAL · VERIFIED STATE',
  'RECOVERY · SNAPSHOT ROLLBACK',
  'REPORT · VERIFIED CSV',
  'TAMPER-EVIDENT AUDIT TRAIL',
  'WEBINTENTOS · HONEST DEMO SCOPE',
];

mkdirSync(ARTIFACTS_DIR, { recursive: true });
mkdirSync(FAILURE_DIR, { recursive: true });
mkdirSync(join(DEMO_DIR, 'frames'), { recursive: true });

let server;
let serverExit;
let browser;
let context;
let page;
let downloadPath;
let rawVideoPath;
const consoleErrors = [];
const pageErrors = [];
const failedRequests = [];

function ffmpegAvailable() {
  const result = spawnSync(FFMPEG, ['-version'], { stdio: 'ignore' });
  return result.status === 0;
}

async function waitForHealth(baseURL) {
  const apiURL = new URL('/api/health', baseURL).toString();
  const deadline = Date.now() + 180_000;
  let lastError = 'The health endpoint did not become ready.';
  while (Date.now() < deadline) {
    try {
      const response = await fetch(apiURL, { signal: AbortSignal.timeout(8_000) });
      if (response.ok) {
        const health = await response.json();
        if (health.ok === true) return;
        lastError = `Unexpected health response: ${JSON.stringify(health)}`;
      } else {
        lastError = `Health endpoint returned HTTP ${response.status}.`;
      }
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
    await delay(1_000);
  }
  throw new Error(`Demo API failed its warm-up check: ${lastError}`);
}

async function startLocalServer() {
  if (!BASE_URL.includes('127.0.0.1') && !BASE_URL.includes('localhost')) return;
  try {
    const response = await fetch(new URL('/api/health', BASE_URL), {
      signal: AbortSignal.timeout(2_000),
    });
    if (response.ok) return;
  } catch {
    // Start the local server when no existing local demo is listening.
  }

  server = spawn('npm', ['run', 'dev'], {
    cwd: ROOT,
    env: { ...process.env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  serverExit = new Promise((resolveExit) => server.once('exit', resolveExit));
  server.stdout.on('data', (data) => process.stdout.write(`[demo app] ${data}`));
  server.stderr.on('data', (data) => process.stderr.write(`[demo app] ${data}`));
  server.once('exit', (code) => {
    if (code !== null && code !== 0) console.error(`Demo server exited with code ${code}.`);
  });
}

async function failLoudly(label, error) {
  const screenshot = join(FAILURE_DIR, `${Date.now()}-${label.replace(/[^a-z0-9-]/gi, '-')}.png`);
  if (page && !page.isClosed()) await page.screenshot({ path: screenshot, fullPage: true }).catch(() => undefined);
  throw new Error(`${label} did not complete: ${error instanceof Error ? error.message : String(error)}. Screenshot: ${screenshot}`);
}

async function waitFor(locator, label, timeout = 20_000) {
  try {
    await locator.waitFor({ state: 'visible', timeout });
  } catch (error) {
    await failLoudly(label, error);
  }
}

async function verifyAfterAction(action, expectation, label) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      await action();
      await expectation.waitFor({ state: 'visible', timeout: 18_000 });
      await delay(1_600);
      return;
    } catch (error) {
      if (attempt === 1) await failLoudly(label, error);
      await page.screenshot({
        path: join(FAILURE_DIR, `retry-${label.replace(/[^a-z0-9-]/gi, '-')}.png`),
        fullPage: true,
      }).catch(() => undefined);
    }
  }
}

async function humanClick(locator, label = 'target') {
  await waitFor(locator, label);
  const box = await locator.boundingBox();
  if (!box) throw new Error(`Cannot locate click target: ${label}`);
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await locator.evaluate((element) => {
    element.classList.add('demo-click-target');
    window.setTimeout(() => element.classList.remove('demo-click-target'), 1_100);
  });
  await page.mouse.move(x, y, { steps: 22 });
  await locator.click({ timeout: 8_000 });
}

async function typeHuman(locator, text, label) {
  await waitFor(locator, label);
  await humanClick(locator, label);
  await locator.press('Control+A');
  await locator.pressSequentially(text, { delay: 38 });
}

async function holdUntil(startedAt, milliseconds) {
  const wait = startedAt + milliseconds - Date.now();
  if (wait > 0) await delay(wait);
}

async function setLowerThird(text) {
  await page.evaluate((label) => {
    const element = document.querySelector('#demo-lower-third');
    const transition = document.querySelector('#demo-scene-transition');
    if (!element || !transition) return;
    transition.classList.add('is-active');
    window.setTimeout(() => {
      element.textContent = label;
      transition.classList.remove('is-active');
    }, 150);
  }, text);
  await delay(310);
}

async function captureVisible(label) {
  const file = join(ARTIFACTS_DIR, `${label}.png`);
  await page.screenshot({ path: file, fullPage: false, animations: 'disabled' });
  return file;
}

async function selectRole(role, name) {
  const selector = page.getByTestId('role-switcher');
  await waitFor(selector, 'role switcher');
  await humanClick(selector, 'role switcher');
  await selector.selectOption(role);
  await page.locator('.workspace-context').getByText(name, { exact: true })
    .waitFor({ state: 'visible', timeout: 15_000 });
}

async function setChaos(mode) {
  const controls = page.getByTestId('demo-controls-toggle');
  if (await controls.getAttribute('aria-expanded') !== 'true') {
    await humanClick(controls, 'demo controls');
  }
  const select = page.getByTestId('chaos-mode');
  await waitFor(select, 'fault-mode selector');
  await humanClick(select, 'fault-mode selector');
  await select.selectOption(mode);
  await page.getByText(`Simulation mode set to "${mode}".`, { exact: false })
    .waitFor({ state: 'visible', timeout: 10_000 });
  await delay(900);
  if (await controls.getAttribute('aria-expanded') === 'true') {
    await humanClick(controls, 'close demo controls');
  }
}

async function submitIntent(prompt) {
  const input = page.getByTestId('intent-input');
  await typeHuman(input, prompt, 'intent input');
  await humanClick(page.getByTestId('run-workflow'), 'run workflow');
}

async function waitForPlanStatus(status, timeout = 25_000) {
  await page.getByText(status, { exact: true }).first().waitFor({ state: 'visible', timeout });
}

async function run() {
  if (!ffmpegAvailable()) throw new Error(`ffmpeg was not found. Set DEMO_FFMPEG or install it before recording.`);
  await startLocalServer();
  await waitForHealth(BASE_URL);

  browser = await chromium.launch({
    headless: false,
    args: ['--disable-extensions', '--disable-infobars', '--no-first-run', '--disable-features=Translate'],
  });
  context = await browser.newContext({
    viewport: { width: WIDTH, height: HEIGHT },
    screen: { width: WIDTH, height: HEIGHT },
    deviceScaleFactor: 1,
    acceptDownloads: true,
    recordVideo: { dir: ARTIFACTS_DIR, size: { width: WIDTH, height: HEIGHT } },
    reducedMotion: 'reduce',
  });
  page = await context.newPage();
  page.setDefaultTimeout(18_000);
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.on('requestfailed', (request) => {
    if (!request.url().includes('favicon')) failedRequests.push(`${request.method()} ${request.url()}: ${request.failure()?.errorText}`);
  });
  page.on('download', async (download) => {
    const suggestedName = download.suggestedFilename();
    downloadPath = join(ARTIFACTS_DIR, suggestedName);
    await download.saveAs(downloadPath);
  });

  await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
  await page.addStyleTag({
    content: `
      html, body, *, *::before, *::after { cursor: none !important; }
      vite-error-overlay, #react-devtools-portal, [data-vite-dev-id] { display: none !important; }
      .demo-click-target { outline: 3px solid #65e5d0 !important; outline-offset: 4px !important; transition: outline-color 180ms ease; }
      #demo-cursor { position: fixed; z-index: 2147483647; width: 22px; height: 22px; pointer-events: none; transform: translate(-2px,-2px); filter: drop-shadow(0 1px 3px #001); }
      #demo-cursor::before { content: ''; position: absolute; width: 0; height: 0; border-top: 2px solid transparent; border-right: 7px solid transparent; border-bottom: 15px solid #fff; border-left: 2px solid transparent; transform: rotate(-24deg); }
      #demo-cursor::after { content: ''; position: absolute; top: 3px; left: 3px; width: 0; height: 0; border-top: 2px solid transparent; border-right: 5px solid transparent; border-bottom: 11px solid #101828; border-left: 2px solid transparent; transform: rotate(-24deg); }
      #demo-pointer-ripple { position: fixed; z-index: 2147483646; width: 28px; height: 28px; border: 2px solid #65e5d0; border-radius: 50%; pointer-events: none; transform: translate(-50%,-50%) scale(.35); opacity: 0; }
      #demo-pointer-ripple.is-active { animation: demo-ripple 480ms ease-out; }
      #demo-scene-transition { position: fixed; z-index: 2147483643; inset: 0; background: #070d14; opacity: 0; pointer-events: none; transition: opacity 150ms ease-in-out; }
      #demo-scene-transition.is-active { opacity: .46; }
      @keyframes demo-ripple { 0% { opacity: .8; transform: translate(-50%,-50%) scale(.35); } 100% { opacity: 0; transform: translate(-50%,-50%) scale(2.4); } }
      #demo-title-card, #demo-closing-card { position: fixed; z-index: 2147483645; inset: 0; display: grid; align-content: center; justify-items: center; gap: 20px; padding: 8vw; background: radial-gradient(900px circle at 74% 27%, #102f3a 0%, transparent 58%), #091019; color: #eef6f7; text-align: center; }
      #demo-title-card h1, #demo-closing-card h1 { margin: 0; font: 650 76px/1.05 Inter, system-ui, sans-serif; letter-spacing: -.055em; }
      #demo-title-card p, #demo-closing-card p { max-width: 1000px; margin: 0; color: #aec2ca; font: 400 28px/1.45 Inter, system-ui, sans-serif; }
      .demo-accent { width: 74px; height: 4px; border-radius: 9px; background: #65e5d0; }
      .demo-links { color: #65e5d0 !important; font-size: 21px !important; }
      #demo-lower-third { position: fixed; z-index: 2147483644; left: 58px; bottom: 104px; padding: 13px 18px; border: 1px solid #ffffff25; border-left: 3px solid #65e5d0; border-radius: 8px; background: #091019e8; color: #eff8f8; font: 650 16px/1.1 Inter, system-ui, sans-serif; letter-spacing: .12em; }
    `,
  });
  await page.evaluate(() => {
    const cursor = document.createElement('div');
    cursor.id = 'demo-cursor';
    const ripple = document.createElement('div');
    ripple.id = 'demo-pointer-ripple';
    const transition = document.createElement('div');
    transition.id = 'demo-scene-transition';
    const title = document.createElement('section');
    title.id = 'demo-title-card';
    title.innerHTML = '<div class="demo-accent"></div><h1>WebIntentOS</h1><p>Intent-based web navigation for operational workflows</p><p>From a stated goal to a permitted, verified action</p>';
    const lower = document.createElement('div');
    lower.id = 'demo-lower-third';
    lower.textContent = 'GOAL IN · WORKFLOW OUT';
    document.body.append(cursor, ripple, transition, lower, title);
    window.addEventListener('mousemove', (event) => {
      cursor.style.left = `${event.clientX}px`;
      cursor.style.top = `${event.clientY}px`;
    });
    window.addEventListener('mousedown', (event) => {
      ripple.style.left = `${event.clientX}px`;
      ripple.style.top = `${event.clientY}px`;
      ripple.classList.remove('is-active');
      void ripple.offsetWidth;
      ripple.classList.add('is-active');
    });
  });
  const timeline = Date.now();
  const titleCard = page.locator('#demo-title-card');
  await waitFor(titleCard, 'opening title card');
  await captureVisible('frame-01-title');

  await holdUntil(timeline, 5_000);
  await page.locator('#demo-title-card').evaluate((element) => element.remove());
  await waitFor(page.getByRole('heading', { name: 'Sign in to continue' }), 'signed-out opening screen');

  await humanClick(page.getByTestId('quick-login-admin'), 'admin quick login for demo reset');
  await waitFor(page.getByRole('button', { name: 'Overview', exact: true }), 'signed-in overview');
  await humanClick(page.getByTestId('demo-controls-toggle'), 'demo controls');
  await humanClick(page.getByTestId('reset-demo-data'), 'reset demo data');
  await page.getByText('Demo dataset and audit chain reset to initial state.', { exact: true })
    .waitFor({ state: 'visible', timeout: 12_000 });
  await humanClick(page.getByRole('button', { name: 'Sign out' }), 'sign out');
  await waitFor(page.getByRole('heading', { name: 'Sign in to continue' }), 'signed-out session after reset');
  await humanClick(page.getByTestId('quick-login-ops_analyst'), 'Operations Analyst quick login');
  await waitFor(page.getByTestId('intent-input'), 'intent command bar');
  await page.getByTestId('nav-overview').waitFor({ state: 'visible' });
  await captureVisible('frame-02-overview');
  await holdUntil(timeline, SCENE_MS[0]);

  await setLowerThird(SCENE_LABELS[1]);
  await submitIntent('I need to compare these three products');
  await waitFor(page.getByText('Clarification Required Before Execution'), 'product clarification picker');
  await captureVisible('frame-03-clarification');
  const productNames = ['AeroDock Pro X4', 'NovaSlate Compute S2', 'VaultEdge HSM-9'];
  for (const productName of productNames) {
    await humanClick(page.getByRole('button', { name: new RegExp(productName) }), `select ${productName}`);
  }
  await humanClick(page.getByRole('button', { name: /Resolve & Compile/ }), 'resolve product clarification');
  await waitFor(page.getByText(/Side-by-Side Technical & Value Matrix/), 'three-product comparison matrix', 30_000);
  for (const productName of productNames) {
    await page.getByText(productName, { exact: true }).last().waitFor({ state: 'visible' });
  }
  await captureVisible('frame-04-comparison');
  await holdUntil(timeline, SCENE_MS[1]);

  await setLowerThird(SCENE_LABELS[2]);
  await humanClick(page.getByTestId('nav-overview'), 'navigate to overview');
  await submitIntent('Find why payment PAY-8942 failed and refund it');
  await waitFor(page.getByText('Permission Gate Blocked', { exact: true }), 'Operations Analyst refund permission gate', 25_000);
  await page.getByText('payments:refund', { exact: false }).first().waitFor({ state: 'visible' });
  await captureVisible('frame-05-permission-block');
  const safeOnly = page.getByRole('button', { name: 'Run Permitted Steps Only', exact: true });
  await humanClick(safeOnly, 'run permitted diagnostic steps');
  await waitForPlanStatus('VERIFIED', 25_000);
  await page.getByText(/Root Cause:/).waitFor({ state: 'visible', timeout: 25_000 });
  await captureVisible('frame-06-safe-diagnosis');
  await holdUntil(timeline, SCENE_MS[2]);

  await setLowerThird(SCENE_LABELS[3]);
  await selectRole('finance_lead', 'Finance Lead');
  await submitIntent('Find why payment PAY-8942 failed and refund it');
  await waitFor(page.getByRole('button', { name: 'Approve & Execute', exact: true }), 'refund approval preview', 30_000);
  await page.getByText('Before:', { exact: false }).waitFor({ state: 'visible' });
  await page.getByText('After:', { exact: false }).waitFor({ state: 'visible' });
  await captureVisible('frame-07-approval-preview');
  await humanClick(page.getByRole('button', { name: 'Approve & Execute', exact: true }), 'approve demo refund');
  await page.getByText('payment(PAY-8942).status = "refunded"', { exact: true })
    .waitFor({ state: 'visible', timeout: 30_000 });
  await page.getByText('VERIFIED', { exact: true }).last().waitFor({ state: 'visible' });
  await captureVisible('frame-08-refund-verified');
  await holdUntil(timeline, SCENE_MS[3]);

  await setLowerThird(SCENE_LABELS[4]);
  await selectRole('admin', 'Principal Ops Admin');
  await humanClick(page.getByTestId('demo-controls-toggle'), 'demo controls for fault injection');
  await humanClick(page.getByTestId('reset-demo-data'), 'reset to seeded failure state');
  await page.getByText('Demo dataset and audit chain reset to initial state.', { exact: true })
    .waitFor({ state: 'visible', timeout: 12_000 });
  await setChaos('transient_503');
  await submitIntent('Find why payment PAY-8942 failed');
  await page.getByText('RECOVERED', { exact: true }).waitFor({ state: 'visible', timeout: 30_000 });
  await captureVisible('frame-09-503-recovered');
  await setChaos('persistent_500');
  await submitIntent('Find why payment PAY-8942 failed');
  await page.getByText('FAILED', { exact: true }).waitFor({ state: 'visible', timeout: 30_000 });
  await page.getByText(/No mutation was applied/i).first().waitFor({ state: 'visible', timeout: 10_000 });
  await captureVisible('frame-10-500-failed');
  await setChaos('none');
  await humanClick(page.getByTestId('demo-controls-toggle'), 'open controls before reset');
  await humanClick(page.getByTestId('reset-demo-data'), 'reset before verification-drift rollback');
  await page.getByText('Demo dataset and audit chain reset to initial state.', { exact: true })
    .waitFor({ state: 'visible', timeout: 12_000 });
  await setChaos('verification_drift');
  await submitIntent('Flag payment PAY-8942 and prepare a report using last month data');
  await page.getByText('ROLLED BACK', { exact: true }).waitFor({ state: 'visible', timeout: 30_000 });
  await page.getByText(/restored its pre-mutation snapshot/i).waitFor({ state: 'visible', timeout: 10_000 });
  await captureVisible('frame-11-verification-drift-rollback');
  await setChaos('none');
  await holdUntil(timeline, SCENE_MS[4]);

  await setLowerThird(SCENE_LABELS[5]);
  await submitIntent("Prepare report using last month's data and export CSV");
  await page.getByRole('heading', { name: /Financial Operations Report — November 2026/ })
    .waitFor({ state: 'visible', timeout: 30_000 });
  const downloadDeadline = Date.now() + 30_000;
  while (!downloadPath && Date.now() < downloadDeadline) await delay(100);
  if (!downloadPath || !existsSync(downloadPath)) {
    throw new Error('Expected last-month CSV export download was not created.');
  }
  const expectedDownloadName = 'nexusops-report-last_month.csv';
  if (!downloadPath.endsWith(expectedDownloadName)) {
    throw new Error(`CSV download filename was ${downloadPath.split('/').at(-1)}, expected ${expectedDownloadName}.`);
  }
  await setLowerThird(`CSV DOWNLOADED · ${expectedDownloadName.toUpperCase()}`);
  await captureVisible('frame-12-report-export');
  await holdUntil(timeline, SCENE_MS[5]);

  await setLowerThird(SCENE_LABELS[6]);
  await humanClick(page.getByTestId('nav-audit'), 'open audit trail');
  await humanClick(page.getByTestId('verify-audit-chain'), 'verify SHA-256 audit chain');
  await page.getByText(/Cryptographic Verification Passed: All \d+ audit entries/)
    .waitFor({ state: 'visible', timeout: 15_000 });
  const firstAuditEntry = page.locator('.glass-panel').filter({ hasText: /PAY-8942|Financial Operations Report|Configure Demo/ }).first();
  await waitFor(firstAuditEntry, 'an audit entry');
  await humanClick(firstAuditEntry.locator('div').first(), 'expand audit entry');
  await page.getByText('Permissions Verified:', { exact: true }).waitFor({ state: 'visible', timeout: 10_000 });
  await page.getByText('State Before', { exact: true }).waitFor({ state: 'visible' });
  await page.getByText('State After', { exact: true }).waitFor({ state: 'visible' });
  await captureVisible('frame-13-audit-entry');
  await holdUntil(timeline, SCENE_MS[6]);

  await setLowerThird(SCENE_LABELS[7]);
  await page.evaluate(() => {
    const card = document.createElement('section');
    card.id = 'demo-closing-card';
    card.innerHTML = '<div class="demo-accent"></div><h1>WebIntentOS</h1><p>Goal → plan → permission → action → verification → audit</p><p>Rule-based intent parsing · seeded demo roles and data<br>Approval is a demo control · audit is tamper-evident, not immutable<br>No real payment integration</p><p class="demo-links">github.com/AyushSahu-OpenSrc/WebIntentOS<br>webintentos-demo.onrender.com</p>';
    document.body.append(card);
  });
  await captureVisible('frame-14-closing');
  await holdUntil(timeline, SCENE_MS[7]);

  const video = page.video();
  if (!video) throw new Error('Chromium did not start video recording.');
  await context.close();
  context = undefined;
  rawVideoPath = await video.path();
  await browser.close();
  browser = undefined;
  const targetRawVideo = join(DEMO_DIR, 'recording.webm');
  copyFileSync(rawVideoPath, targetRawVideo);

  const duration = spawnSync(FFMPEG, [
    '-hide_banner', '-v', 'error', '-i', targetRawVideo, '-f', 'null', '-',
  ], { encoding: 'utf8' });
  if (duration.status !== 0) throw new Error(`Recorded video failed ffmpeg validation: ${duration.stderr}`);
  const metadata = spawnSync(FFPROBE, [
    '-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', targetRawVideo,
  ], { encoding: 'utf8' });
  if (metadata.status !== 0) throw new Error(`Unable to inspect recorded video duration: ${metadata.stderr}`);
  const seconds = Number(metadata.stdout.trim());
  if (!Number.isFinite(seconds) || seconds < 300 || seconds > 340) {
    throw new Error(`Raw recording duration ${seconds.toFixed(2)}s is outside the expected 5:00–5:40 editing window.`);
  }

  const report = {
    baseURL: BASE_URL,
    durationSeconds: seconds,
    resolution: `${WIDTH}x${HEIGHT}`,
    expectedCsv: downloadPath,
    consoleErrors,
    pageErrors,
    failedRequests,
    scenes: SCENE_LABELS,
    screenshots: readdirSync(ARTIFACTS_DIR).filter((file) => file.endsWith('.png')),
    rawVideo: targetRawVideo,
    rawVideoBytes: statSync(targetRawVideo).size,
  };
  writeFileSync(join(DEMO_DIR, 'recording-report.json'), `${JSON.stringify(report, null, 2)}\n`);
  if (consoleErrors.length || pageErrors.length) {
    throw new Error(`Browser reported ${consoleErrors.length} console error(s) and ${pageErrors.length} page error(s). Inspect demo/recording-report.json.`);
  }
  console.log(`Recorded ${seconds.toFixed(1)} seconds at ${WIDTH}x${HEIGHT}.`);
  console.log(`CSV download: ${downloadPath}`);
}

try {
  await run();
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  if (context) await context.close().catch(() => undefined);
  if (browser) await browser.close().catch(() => undefined);
  if (server && server.exitCode === null) {
    server.kill('SIGTERM');
    if (serverExit) await Promise.race([serverExit, delay(5_000)]);
  }
}
