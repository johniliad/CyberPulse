import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import net from 'node:net';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const require = createRequire(import.meta.url);
const axeSource = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const frontendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = path.resolve(frontendRoot, '..');
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

function chromeExecutable() {
  if (process.env.PUPPETEER_EXECUTABLE_PATH && fs.existsSync(process.env.PUPPETEER_EXECUTABLE_PATH)) return process.env.PUPPETEER_EXECUTABLE_PATH;
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
  const candidates = process.platform === 'win32'
    ? [
        'C:/Program Files/Google/Chrome/Application/chrome.exe',
        'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
        'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
        'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
      ]
    : process.platform === 'darwin'
      ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge']
      : ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser'];
  const found = candidates.find((candidate) => fs.existsSync(candidate));
  if (!found) throw new Error('No Chrome/Edge executable found. Set PUPPETEER_EXECUTABLE_PATH or CHROME_PATH.');
  return found;
}

async function waitForUrl(url, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.status < 500) return;
    } catch (error) {
      lastError = error;
    }
    await delay(150);
  }
  throw new Error(`Server did not become ready at ${url}${lastError ? `: ${lastError.message}` : ''}`);
}

async function post(base, endpoint, payload) {
  const response = await fetch(`${base}/api/${endpoint}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CyberPulse-Request': '1' },
    body: JSON.stringify(payload),
  });
  const body = await response.json();
  if (!body.ok) throw new Error(`${endpoint} failed: ${body.error?.code ?? response.status}`);
  return body.data;
}

async function createAssessment(base, { complete = false } = {}) {
  const sessionData = await post(base, 'start-session.php', { previousSessions: [], turnstileToken: 'dev-bypass' });
  const session = sessionData.session;
  const profile = {
    name: complete ? 'Accessibility Completed Org' : 'Accessibility Draft Org',
    entity_type: 'Important',
    ai_use: 'Yes',
    ot_iot_iomt_use: 'Unsure',
    software_development: 'No',
    cloud_dependency: 'Medium',
  };
  const { id } = await post(base, 'create-assessment.php', { session, profile });
  const answerCount = complete ? 25 : 1;
  for (let index = 1; index <= answerCount; index += 1) {
    await post(base, 'save-answer.php', { id, token: session, question: `Q${String(index).padStart(2, '0')}`, option: ['C', 'B', 'D'][index % 3] });
  }
  if (complete) await post(base, 'calculate.php', { id, token: session });
  return { session, id };
}

async function activeInfo(page) {
  return page.evaluate(() => {
    const el = document.activeElement;
    if (!(el instanceof HTMLElement)) return { tag: '', text: '', id: '', value: '', aria: '', insideModal: false };
    return {
      tag: el.tagName.toLowerCase(),
      text: (el.innerText || el.value || el.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' '),
      id: el.id,
      value: el instanceof HTMLInputElement ? el.value : '',
      aria: el.getAttribute('aria-label') || '',
      insideModal: Boolean(el.closest('[role="alertdialog"]')),
    };
  });
}

async function activeMatches(page, selector) {
  return page.evaluate((wanted) => document.activeElement instanceof HTMLElement && document.activeElement.matches(wanted), selector);
}

async function tabUntil(page, predicate, label, maxTabs = 100) {
  for (let count = 0; count < maxTabs; count += 1) {
    await page.keyboard.press('Tab');
    const info = await activeInfo(page);
    if (predicate(info)) return info;
  }
  const current = await activeInfo(page);
  throw new Error(`Could not reach ${label} with Tab; current focus: ${JSON.stringify(current)}`);
}

async function focusByTabbingToSelector(page, selector, label = selector, maxTabs = 120) {
  for (let count = 0; count < maxTabs; count += 1) {
    await page.keyboard.press('Tab');
    if (await activeMatches(page, selector)) return;
  }
  const current = await activeInfo(page);
  throw new Error(`Could not reach ${label}; current focus: ${JSON.stringify(current)}`);
}

async function tabUntilText(page, text, label = text, maxTabs = 100) {
  return tabUntil(page, (info) => info.text === text || info.aria === text, label, maxTabs);
}

async function pressEnterAndWait(page, waitFor, description) {
  await page.keyboard.press('Enter');
  try {
    await page.waitForFunction(waitFor, { timeout: 10000 });
  } catch (error) {
    throw new Error(`Timed out waiting for ${description}: ${error.message}`);
  }
}

async function chooseRadio(page, name, value) {
  await focusByTabbingToSelector(page, `input[name="${name}"]`, `${name} radio group`, 120);
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const state = await page.evaluate(({ groupName, wanted }) => {
      const active = document.activeElement;
      const target = document.querySelector(`input[name="${groupName}"][value="${wanted}"]`);
      return {
        activeValue: active instanceof HTMLInputElement ? active.value : '',
        activeName: active instanceof HTMLInputElement ? active.name : '',
        targetChecked: target instanceof HTMLInputElement ? target.checked : false,
      };
    }, { groupName: name, wanted: value });
    if (state.targetChecked) return;
    if (state.activeName === name && state.activeValue === value) await page.keyboard.press('Space');
    else await page.keyboard.press('ArrowDown');
    await delay(80);
  }
  throw new Error(`Could not select ${name}=${value} using only the keyboard`);
}

async function injectSession(page, base, assessment) {
  if (!page.url().startsWith(base)) await page.goto(`${base}/`, { waitUntil: 'networkidle0' });
  await page.evaluate(({ session, id }) => {
    sessionStorage.setItem('nis2.session', session);
    sessionStorage.setItem(`nis2.token.${id}`, session);
  }, assessment);
}

function formatViolations(violations) {
  return violations.map((violation) => `${violation.id} (${violation.impact ?? 'unknown'}): ${violation.help}; ` +
    violation.nodes.slice(0, 3).map((node) => `${node.target.join(' ')} — ${node.failureSummary?.split('\n')[0] ?? 'no summary'}`).join(' | ')).join('\n');
}

async function axeScan(page, label, contrastOnly = false) {
  await page.addScriptTag({ content: axeSource });
  const options = contrastOnly
    ? { runOnly: { type: 'rule', values: ['color-contrast'] } }
    : { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] } };
  const result = await page.evaluate(async (scanOptions) => await window.axe.run(document, scanOptions), options);
  if (result.violations.length) {
    throw new Error(`${label}${contrastOnly ? ' color-contrast' : ''} axe violations:\n${formatViolations(result.violations)}`);
  }
}

async function runTest(name, fn) {
  process.stdout.write(`a11y - ${name} ... `);
  await fn();
  process.stdout.write('ok\n');
}

async function main() {
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const testStateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cyberpulse-a11y-'));
  const testConfig = path.join(testStateDir, 'config.php');
  const stateFile = path.join(testStateDir, 'state.json').replaceAll('\\', '/');
  fs.writeFileSync(testConfig, `<?php return ['environment'=>'development','app'=>['requireHttps'=>false],'store'=>['driver'=>'file','filePath'=>'${stateFile}'],'turnstile'=>['allowBypassInDevelopment'=>true],'cron'=>['token'=>'a11y-test-token']];
`, 'utf8');
  const php = spawn('php', ['-S', `127.0.0.1:${port}`, '-t', 'public', 'frontend/tests/serve-public.php'], {
    cwd: repoRoot,
    env: { ...process.env, CYBERPULSE_CONFIG: testConfig },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let phpLog = '';
  php.stdout.on('data', (chunk) => { phpLog += chunk; });
  php.stderr.on('data', (chunk) => { phpLog += chunk; });
  let browser;
  try {
    await waitForUrl(`${base}/api/health.php`);
    browser = await puppeteer.launch({
      executablePath: chromeExecutable(),
      headless: true,
      args: ['--disable-dev-shm-usage', '--no-first-run', '--disable-extensions'],
    });

    const draft = await createAssessment(base, { complete: false });
    const completed = await createAssessment(base, { complete: true });

    async function pageAt(url) {
      const page = await browser.newPage();
      await page.setViewport({ width: 1366, height: 900 });
      await page.goto(url, { waitUntil: 'networkidle0' });
      return page;
    }

    const scanTargets = [
      ['landing', `${base}/`],
      ['about', `${base}/about`],
      ['profile verification', `${base}/#/assessment/profile/new`],
      ['question', `${base}/#/assessment/${draft.id}/question/1`, draft],
      ['results', `${base}/#/assessment/${completed.id}/results`, completed],
    ];

    for (const [label, url, assessment] of scanTargets) {
      const page = await pageAt(url);
      if (assessment) {
        await injectSession(page, base, assessment);
        await page.reload({ waitUntil: 'networkidle0' });
      }
      if (label === 'question') await page.waitForSelector('input[name="question-Q01"]', { timeout: 10000 });
      if (label === 'results') await page.waitForFunction(() => document.body.innerText.includes('Cybersecurity readiness score'), { timeout: 10000 });
      await runTest(`axe scan: ${label}`, () => axeScan(page, label));
      await runTest(`color-contrast scan: ${label}`, () => axeScan(page, label, true));
      if (label === 'profile verification') {
        await page.evaluate(() => [...document.querySelectorAll('button')].find((button) => button.innerText.trim() === 'Development verification bypass')?.click());
        await page.waitForSelector('#organization-name', { timeout: 10000 });
        await runTest('axe scan: profile form', () => axeScan(page, 'profile form'));
        await runTest('color-contrast scan: profile form', () => axeScan(page, 'profile form', true));
      }
      await page.close();
    }

    await runTest('landing focus order', async () => {
      const page = await pageAt(`${base}/`);
      const positive = await page.evaluate(() => [...document.querySelectorAll('[tabindex]')].filter((el) => Number(el.getAttribute('tabindex')) > 0).length);
      if (positive !== 0) throw new Error(`${positive} positive tabindex value(s) found`);
      const expected = [
        ['.skip-link', 'skip link'],
        ['.cp-brand', 'brand'],
        ['nav a[href="/methodology"]', 'methodology navigation'],
        ['nav a[href="/about"]', 'about navigation'],
        ['nav a.cp-nav-cta', 'header start assessment'],
        ['nav a[href^="https://www.iliadis.net"]', 'author navigation'],
        ['.cp-actions a[href="#/assessment/profile"]', 'hero start assessment action'],
      ];
      for (const [selector, label] of expected) {
        await page.keyboard.press('Tab');
        if (!(await activeMatches(page, selector))) {
          const info = await activeInfo(page);
          throw new Error(`Expected focus on ${label} (${selector}), got ${JSON.stringify(info)}`);
        }
      }
      await page.close();
    });

    await runTest('modal focus trap and restoration', async () => {
      const page = await pageAt(`${base}/`);
      await injectSession(page, base, draft);
      await page.goto(`${base}/`, { waitUntil: 'networkidle0' });
      await focusByTabbingToSelector(page, '.cp-actions button', 'destructive start action', 100);
      await page.keyboard.press('Enter');
      await page.waitForSelector('[role="alertdialog"]', { timeout: 5000 });
      await page.waitForFunction(() => document.activeElement instanceof HTMLElement && document.activeElement.innerText.trim() === 'Cancel', { timeout: 5000 }).catch(() => undefined);
      let info = await activeInfo(page);
      if (info.text !== 'Cancel') throw new Error(`Expected initial modal focus on Cancel, got ${JSON.stringify(info)}`);
      for (let step = 0; step < 8; step += 1) {
        await page.keyboard.press('Tab');
        info = await activeInfo(page);
        if (!info.insideModal) throw new Error(`Focus escaped modal after Tab step ${step + 1}: ${JSON.stringify(info)}`);
      }
      for (let step = 0; step < 4; step += 1) {
        await page.keyboard.down('Shift');
        await page.keyboard.press('Tab');
        await page.keyboard.up('Shift');
        info = await activeInfo(page);
        if (!info.insideModal) throw new Error(`Focus escaped modal after Shift+Tab step ${step + 1}: ${JSON.stringify(info)}`);
      }
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => !document.querySelector('[role="alertdialog"]'), { timeout: 5000 });
      info = await activeInfo(page);
      if (info.text !== 'Start new assessment') throw new Error(`Focus was not restored to the trigger, got ${JSON.stringify(info)}`);
      await page.close();
    });

    await runTest('tagged PDF generation structure', async () => {
      const page = await pageAt(`${base}/#/assessment/${completed.id}/results`);
      await injectSession(page, base, completed);
      await page.reload({ waitUntil: 'networkidle0' });
      await page.waitForFunction(() => document.body.innerText.includes('Cybersecurity readiness score'), { timeout: 10000 });
      const downloadDir = path.join(testStateDir, 'downloads');
      fs.mkdirSync(downloadDir, { recursive: true });
      const cdp = await page.createCDPSession();
      await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloadDir, eventsEnabled: true });
      await page.evaluate(() => [...document.querySelectorAll('button')].find((button) => button.innerText.trim().startsWith('Export'))?.click());
      await page.waitForFunction(() => [...document.querySelectorAll('[role="menuitem"]')].some((button) => button.innerText.includes('Download PDF')), { timeout: 5000 });
      await page.evaluate(() => [...document.querySelectorAll('[role="menuitem"]')].find((button) => button.innerText.includes('Download PDF'))?.click());
      const deadline = Date.now() + 30000;
      let pdfFile = '';
      while (Date.now() < deadline) {
        pdfFile = fs.readdirSync(downloadDir).find((name) => name.endsWith('.pdf')) ?? '';
        if (pdfFile) break;
        await delay(250);
      }
      if (!pdfFile) throw new Error('Tagged PDF was not downloaded');
      const bytes = fs.readFileSync(path.join(downloadDir, pdfFile));
      const latin = bytes.toString('latin1');
      for (const marker of ['/StructTreeRoot', '/Marked true', '/Lang', '/Title', '/H1', '/H2', '/P', '/FontFile2']) {
        if (!latin.includes(marker)) throw new Error(`Tagged PDF marker missing: ${marker}`);
      }
      await page.close();
    });

    await runTest('keyboard-only complete assessment workflow', async () => {
      const page = await pageAt(`${base}/`);
      await focusByTabbingToSelector(page, '.cp-actions a[href="#/assessment/profile"]', 'start assessment', 30);
      await pressEnterAndWait(page, () => document.body.innerText.includes('Development verification bypass'), 'verification gate');
      await tabUntilText(page, 'Development verification bypass', 'development verification bypass', 30);
      await pressEnterAndWait(page, () => Boolean(document.querySelector('#organization-name')), 'organization profile form');
      await focusByTabbingToSelector(page, '#organization-name', 'organization name', 30);
      await page.keyboard.type('Keyboard Only Accessibility Test Org');
      await chooseRadio(page, 'entity', 'Important');
      await chooseRadio(page, 'ai', 'Yes');
      await chooseRadio(page, 'ot', 'Unsure');
      await chooseRadio(page, 'software', 'No');
      await chooseRadio(page, 'cloud', 'Medium');
      await tabUntilText(page, 'Continue to questions', 'continue to questions', 30);
      await pressEnterAndWait(page, () => location.hash.includes('/question/1') && Boolean(document.querySelector('input[name="question-Q01"]')), 'first question');

      for (let index = 1; index <= 25; index += 1) {
        const code = `Q${String(index).padStart(2, '0')}`;
        await page.waitForSelector(`input[name="question-${code}"]`, { timeout: 10000 });
        await chooseRadio(page, `question-${code}`, 'C');
        if (index < 25) {
          await tabUntilText(page, 'Continue', `question ${index} continue`, 40);
          await page.keyboard.press('Enter');
          await page.waitForFunction((next) => location.hash.includes(`/question/${next}`), { timeout: 10000 }, index + 1);
        } else {
          await tabUntilText(page, 'Review answers', 'review answers', 40);
          await page.keyboard.press('Enter');
          await page.waitForFunction(() => location.hash.includes('/review') && document.body.innerText.includes('Review your answers before calculation'), { timeout: 10000 });
          await tabUntilText(page, 'Confirm and calculate irreversibly', 'confirm and calculate', 60);
          await page.keyboard.press('Enter');
          await page.waitForFunction(() => location.hash.includes('/results') && document.body.innerText.includes('Cybersecurity readiness score'), { timeout: 30000 });
        }
      }
      await page.close();
    });

    await runTest('review awaits in-flight answer saves before calculation', async () => {
      const sessionData = await post(base, 'start-session.php', { previousSessions: [], turnstileToken: 'dev-bypass' });
      const session = sessionData.session;
      const profile = {
        name: 'Save Race Regression Org',
        entity_type: 'Important',
        ai_use: 'Yes',
        ot_iot_iomt_use: 'Unsure',
        software_development: 'No',
        cloud_dependency: 'Medium',
      };
      const { id } = await post(base, 'create-assessment.php', { session, profile });
      for (let index = 1; index <= 24; index += 1) {
        await post(base, 'save-answer.php', { id, token: session, question: `Q${String(index).padStart(2, '0')}`, option: 'C' });
      }
      const page = await pageAt(`${base}/`);
      await injectSession(page, base, { session, id });
      await page.goto(`${base}/#/assessment/${id}/question/25`, { waitUntil: 'networkidle0' });
      await page.waitForSelector('input[name="question-Q25"]', { timeout: 10000 });
      // Hold every save-answer POST in flight for 1200ms so navigation to the
      // review deterministically happens while the final save is still pending.
      await page.setRequestInterception(true);
      page.on('request', (request) => {
        if (request.method() === 'POST' && request.url().includes('/api/save-answer.php')) {
          setTimeout(() => request.continue().catch(() => undefined), 1200);
        } else {
          request.continue().catch(() => undefined);
        }
      });
      await page.evaluate(() => {
        const input = document.querySelector('input[name="question-Q25"][value="C"]');
        if (!(input instanceof HTMLInputElement)) throw new Error('Q25 option C input missing');
        input.click();
      });
      await page.evaluate((assessmentId) => { location.hash = `#/assessment/${assessmentId}/review`; }, id);
      // Without the drain the review renders while the save is still in flight,
      // shows the last answer as missing and never enables the confirm button.
      await page.waitForFunction(() => {
        const confirm = [...document.querySelectorAll('button')].find((button) => button.innerText.includes('Confirm and calculate'));
        return Boolean(confirm) && !confirm.disabled;
      }, { timeout: 15000 });
      await page.evaluate(() => {
        const confirm = [...document.querySelectorAll('button')].find((button) => button.innerText.includes('Confirm and calculate'));
        confirm.click();
      });
      await page.waitForFunction(() => location.hash.includes('/results') && document.body.innerText.includes('Cybersecurity readiness score'), { timeout: 30000 });
      const q25 = await post(base, 'get-assessment.php', { id, token: session }).catch(() => null);
      if (q25 && q25.answers?.Q25 !== 'C') throw new Error(`Q25 answer missing or wrong after calculation: ${q25?.answers?.Q25 ?? 'none'}`);
      await page.close();
    });
  } catch (error) {
    if (phpLog.trim()) console.error(`PHP server log tail:\n${phpLog.slice(-2500)}`);
    throw error;
  } finally {
    if (browser) await browser.close().catch(() => undefined);
    php.kill();
    fs.rmSync(testStateDir, { recursive: true, force: true });
  }
  console.log('All accessibility regression tests passed.');
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
