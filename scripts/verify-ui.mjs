import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn, execFileSync } from 'node:child_process';
import { startServer } from './dev-server.mjs';

const OVERALL_TIMEOUT_MS = 60_000;
const OP_TIMEOUT_MS = 10_000;

const CHROME_CANDIDATES = [
  process.env.CHROME_BIN,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].filter(Boolean);

async function findPlaywrightHeadlessShell() {
  const cacheDir = path.join(os.homedir(), 'Library', 'Caches', 'ms-playwright');
  try {
    const entries = await fs.readdir(cacheDir);
    const shells = entries.filter((e) => e.startsWith('chromium_headless_shell-')).sort().reverse();
    for (const dir of shells) {
      for (const archDir of ['chrome-headless-shell-mac-arm64', 'chrome-headless-shell-mac-x64']) {
        const candidate = path.join(cacheDir, dir, archDir, 'chrome-headless-shell');
        try {
          await fs.access(candidate);
          return candidate;
        } catch {
          continue;
        }
      }
    }
  } catch {
    return null;
  }
  return null;
}

async function findChromeBinary() {
  if (process.env.CHROME_BIN) {
    await fs.access(process.env.CHROME_BIN);
    return process.env.CHROME_BIN;
  }
  if (process.platform === 'darwin') {
    const shell = await findPlaywrightHeadlessShell();
    if (shell) return shell;
  }
  for (const candidate of CHROME_CANDIDATES) {
    try {
      await fs.access(candidate);
      return candidate;
    } catch {
      continue;
    }
  }
  for (const cmd of ['google-chrome', 'chromium', 'chromium-browser']) {
    try {
      const resolved = execFileSync('which', [cmd], { encoding: 'utf8' }).trim();
      if (resolved) return resolved;
    } catch {
      continue;
    }
  }
  throw new Error('Chrome binary not found. Set CHROME_BIN to a Chrome or Chromium executable.');
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

async function waitForJson(url, timeoutMs = OP_TIMEOUT_MS) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 2000);
      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timer);
      if (res.ok) return await res.json();
    } catch (err) {
      lastError = err;
    }
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error(`Timed out waiting for ${url}: ${lastError?.message || 'no response'}`);
}

class CdpClient {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(String(event.data));
      if (msg.id) {
        const entry = this.pending.get(msg.id);
        if (!entry) return;
        this.pending.delete(msg.id);
        clearTimeout(entry.timer);
        if (msg.error) {
          entry.reject(new Error(`${msg.error.code}: ${msg.error.message}`));
        } else {
          entry.resolve(msg.result);
        }
      } else if (msg.method) {
        const handlers = this.listeners.get(msg.method) || [];
        for (const fn of [...handlers]) fn(msg.params);
      }
    });
    ws.addEventListener('close', () => {
      for (const [id, entry] of this.pending.entries()) {
        clearTimeout(entry.timer);
        entry.reject(new Error('CDP WebSocket closed'));
        this.pending.delete(id);
      }
    });
  }

  static async connect(wsUrl, timeoutMs = OP_TIMEOUT_MS) {
    const ws = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        try {
          ws.close();
        } catch {}
        reject(new Error(`Timed out connecting to CDP WebSocket after ${timeoutMs}ms`));
      }, timeoutMs);
      ws.addEventListener(
        'open',
        () => {
          clearTimeout(timer);
          resolve();
        },
        { once: true }
      );
      ws.addEventListener(
        'error',
        (err) => {
          clearTimeout(timer);
          reject(new Error(err.message || 'WebSocket error'));
        },
        { once: true }
      );
    });
    return new CdpClient(ws);
  }

  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(fn);
  }

  off(method, fn) {
    const handlers = this.listeners.get(method);
    if (!handlers) return;
    const idx = handlers.indexOf(fn);
    if (idx !== -1) handlers.splice(idx, 1);
  }

  send(method, params = {}, timeoutMs = OP_TIMEOUT_MS) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP timeout (${timeoutMs}ms) on ${method}`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval(expression, timeoutMs = OP_TIMEOUT_MS) {
    const res = await this.send(
      'Runtime.evaluate',
      {
        expression,
        awaitPromise: true,
        returnByValue: true,
      },
      timeoutMs
    );
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.text || 'Runtime evaluation failed');
    }
    return res.result?.value;
  }

  close() {
    try {
      this.ws.close();
    } catch {}
  }
}

async function terminateProcess(proc) {
  if (!proc || proc.exitCode !== null || proc.killed) return;
  const exited = new Promise((resolve) => proc.once('exit', resolve));
  try {
    proc.kill('SIGTERM');
  } catch {}
  await Promise.race([exited, new Promise((r) => setTimeout(r, 1000))]);
  if (proc.exitCode === null) {
    try {
      proc.kill('SIGKILL');
    } catch {}
    await Promise.race([exited, new Promise((r) => setTimeout(r, 500))]);
  }
}

async function launchChrome() {
  const chromeBin = await findChromeBinary();
  const debugPort = await getFreePort();
  const userDataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cairo-apple-hub-chrome-'));
  const stderrChunks = [];

  const isHeadlessShell = path.basename(chromeBin).includes('headless-shell');
  const chromeArgs = [
    ...(isHeadlessShell ? [] : ['--headless=new']),
    '--no-sandbox',
    '--disable-gpu',
    '--disable-dev-shm-usage',
    '--disable-extensions',
    '--disable-background-networking',
    '--no-proxy-server',
    '--no-first-run',
    '--no-default-browser-check',
    `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${userDataDir}`,
    'about:blank',
  ];

  const proc = spawn(chromeBin, chromeArgs, { stdio: ['ignore', 'ignore', 'pipe'] });

  proc.stderr.on('data', (chunk) => {
    stderrChunks.push(String(chunk));
    if (stderrChunks.length > 40) stderrChunks.shift();
  });

  const getStderr = () => stderrChunks.join('').trim();

  try {
    const targets = await waitForJson(`http://127.0.0.1:${debugPort}/json/list`, OP_TIMEOUT_MS);
    const pageTarget = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
    if (!pageTarget) throw new Error('No page target exposed by headless Chrome');
    const cdp = await CdpClient.connect(pageTarget.webSocketDebuggerUrl, OP_TIMEOUT_MS);
    return {
      cdp,
      proc,
      getStderr,
      close: async () => {
        cdp.close();
        await terminateProcess(proc);
        await fs.rm(userDataDir, { recursive: true, force: true }).catch(() => {});
      },
    };
  } catch (err) {
    await terminateProcess(proc);
    await fs.rm(userDataDir, { recursive: true, force: true }).catch(() => {});
    const stderr = getStderr();
    throw new Error(`${err.message}${stderr ? `\nChrome stderr:\n${stderr}` : ''}`);
  }
}

async function navigateAndWait(cdp, url) {
  let resolveLoad;
  const loaded = new Promise((resolve) => {
    resolveLoad = resolve;
  });
  const onLoad = () => resolveLoad();
  cdp.on('Page.loadEventFired', onLoad);
  try {
    await cdp.send('Page.navigate', { url }, OP_TIMEOUT_MS);
    await Promise.race([loaded, new Promise((r) => setTimeout(r, 4000))]);
  } finally {
    cdp.off('Page.loadEventFired', onLoad);
  }
  await cdp.eval(
    `new Promise((resolve) => {
      const start = Date.now();
      const check = () => {
        const ready = document.querySelectorAll('#catalogGrid .card, [data-testid="empty-state"]').length > 0;
        if (ready || Date.now() - start > 3000) resolve(true);
        else setTimeout(check, 50);
      };
      check();
    })`,
    OP_TIMEOUT_MS
  );
}

async function setViewport(cdp, width, height) {
  await cdp.send(
    'Emulation.setDeviceMetricsOverride',
    {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: width < 600,
    },
    OP_TIMEOUT_MS
  );
  await new Promise((r) => setTimeout(r, 60));
}

function parseArgs(argv) {
  let dir = '.';
  let json = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--dir' && argv[i + 1]) dir = argv[++i];
    else if (argv[i] === '--json') json = true;
  }
  return { dir, json };
}

const { dir, json } = parseArgs(process.argv.slice(2));
let server;
let chrome;
let currentStep = 'init';

const hardTimer = setTimeout(async () => {
  console.error(`verify:ui timed out after ${OVERALL_TIMEOUT_MS}ms during step: ${currentStep}`);
  if (chrome) {
    const stderr = chrome.getStderr();
    if (stderr) console.error(`Chrome stderr:\n${stderr}`);
    try {
      chrome.proc.kill('SIGKILL');
    } catch {}
  }
  if (server) {
    try {
      await server.close();
    } catch {}
  }
  process.exit(1);
}, OVERALL_TIMEOUT_MS);

const results = [];
function record(name, pass, detail) {
  results.push({ name, pass, detail });
}

let exitCode = 1;
try {
  currentStep = 'start-server';
  server = await startServer({ rootDir: dir, port: 0 });
  currentStep = 'launch-chrome';
  chrome = await launchChrome();
  const { cdp } = chrome;

  const consoleErrors = [];
  const pageErrors = [];
  const failedRequests = [];
  const jsDialogs = [];

  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Network.enable');

  cdp.on('Runtime.consoleAPICalled', (params) => {
    if (params.type === 'error') {
      const text = (params.args || []).map((a) => a.value || a.description || '').join(' ');
      consoleErrors.push(text);
    }
  });

  cdp.on('Runtime.exceptionThrown', (params) => {
    pageErrors.push(params.exceptionDetails?.exception?.description || params.exceptionDetails?.text || 'Unknown error');
  });

  cdp.on('Network.responseReceived', (params) => {
    if (params.response.status >= 400 && !params.response.url.includes('favicon.ico')) {
      failedRequests.push(`${params.response.status} ${params.response.url}`);
    }
  });

  cdp.on('Page.javascriptDialogOpening', async (params) => {
    jsDialogs.push(`${params.type}: ${params.message}`);
    try {
      await cdp.send('Page.handleJavaScriptDialog', { accept: true }, 3000);
    } catch {}
  });

  const locales = [
    { code: 'ar', expectedDir: 'rtl', expectedLang: 'ar' },
    { code: 'zh', expectedDir: 'ltr', expectedLang: 'zh-CN' },
    { code: 'en', expectedDir: 'ltr', expectedLang: 'en' },
  ];
  const viewports = [
    { name: 'desktop', width: 1440, height: 900 },
    { name: 'mobile', width: 390, height: 844 },
  ];

  currentStep = 'anno-check';
  await setViewport(cdp, 1440, 900);
  await navigateAndWait(cdp, `${server.baseUrl}/`);

  const annoState = await cdp.eval(`(() => ({
    annoCount: document.querySelectorAll('.anno').length,
    annoBtnCount: document.querySelectorAll('.anno-btn').length,
    hasShowAnno: document.body.classList.contains('show-anno')
  }))()`);
  record(
    'no-operator-anno-leak',
    annoState.annoCount === 0 && annoState.annoBtnCount === 0 && !annoState.hasShowAnno,
    `anno=${annoState.annoCount}, annoBtn=${annoState.annoBtnCount}, showAnnoClass=${annoState.hasShowAnno}`
  );

  for (const vp of viewports) {
    await setViewport(cdp, vp.width, vp.height);
    for (const loc of locales) {
      currentStep = `viewport-${vp.name}-${loc.code}`;
      await navigateAndWait(cdp, `${server.baseUrl}/?lang=${loc.code}`);
      const langState = await cdp.eval(`(() => {
        const btn = document.getElementById('l' + '${loc.code[0].toUpperCase() + loc.code.slice(1)}');
        return {
          dir: document.documentElement.dir,
          lang: document.documentElement.lang,
          title: document.title,
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
          cardCount: document.querySelectorAll('#catalogGrid .card').length,
          activeBtn: btn ? btn.classList.contains('active') : false,
        };
      })()`);

      if (vp.name === 'desktop') {
        const dirOk = langState.dir === loc.expectedDir && langState.lang === loc.expectedLang && langState.activeBtn;
        record(
          `query-lang-dir-${loc.code}`,
          dirOk,
          `dir=${langState.dir}, lang=${langState.lang}, activeBtn=${langState.activeBtn}`
        );
      }

      const overflowOk = langState.scrollWidth <= langState.innerWidth + 1;
      record(
        `no-overflow-${vp.name}-${loc.code}`,
        overflowOk,
        `scrollWidth=${langState.scrollWidth}, innerWidth=${langState.innerWidth}`
      );
    }
  }

  await setViewport(cdp, 1440, 900);

  for (const loc of locales) {
    currentStep = `localization-${loc.code}`;
    await navigateAndWait(cdp, `${server.baseUrl}/?lang=${loc.code}`);
    const locAudit = await cdp.eval(`(() => {
      const btn = document.getElementById('l' + '${loc.code[0].toUpperCase() + loc.code.slice(1)}');
      if (btn) btn.click();
      const buyBtn = document.querySelector('#catalogGrid .card .btn-buy');
      if (buyBtn) buyBtn.click();
      const modal = document.getElementById('orderMask');
      const modalText = modal ? modal.innerText : '';
      const specsText = Array.from(document.querySelectorAll('#catalogGrid .specs-grid')).map((e) => e.innerText).join(' ');
      const titleText = document.title;
      const closeBtn = modal ? modal.querySelector('[data-close-modal], button') : null;
      if (closeBtn) closeBtn.click();
      return {
        modalText,
        specsText,
        titleText,
        hasChineseInModal: /[\\u4e00-\\u9fff]/.test(modalText),
        hasArabicInModal: /[\\u0600-\\u06ff]/.test(modalText),
        hasRawPaidBadge: /\\bPaid\\b/.test(specsText),
      };
    })()`);

    let ok = false;
    if (loc.code === 'ar') {
      ok = !locAudit.hasChineseInModal && !locAudit.hasRawPaidBadge && /[\u0600-\u06ff]/.test(locAudit.titleText) && !/[\u4e00-\u9fff]/.test(locAudit.titleText);
    } else if (loc.code === 'zh') {
      ok = !locAudit.hasArabicInModal && !locAudit.hasRawPaidBadge && /[\u4e00-\u9fff]/.test(locAudit.titleText) && !/[\u0600-\u06ff]/.test(locAudit.titleText);
    } else {
      ok = !locAudit.hasArabicInModal && !locAudit.hasChineseInModal && !/[\u0600-\u06ff\u4e00-\u9fff]/.test(locAudit.titleText);
    }
    record(
      `trilingual-localization-${loc.code}`,
      ok,
      `zhInModal=${locAudit.hasChineseInModal}, arInModal=${locAudit.hasArabicInModal}, rawPaid=${locAudit.hasRawPaidBadge}, title="${locAudit.titleText}"`
    );
  }

  currentStep = 'xss-check';
  await navigateAndWait(cdp, `${server.baseUrl}/?lang=en`);
  const xssResult = await cdp.eval(`(() => {
    window.__xss = undefined;
    const buyBtn = document.querySelector('#catalogGrid .card .btn-buy');
    if (!buyBtn) return { ok: false, reason: 'no buy button' };
    buyBtn.click();
    const nameInput = document.getElementById('oName');
    const phoneInput = document.getElementById('oPhone');
    const form = document.querySelector('#orderMask form');
    const payload = '<img src=x onerror="window.__xss=1">';
    nameInput.value = payload;
    phoneInput.value = '01012345678';
    form.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    return new Promise((resolve) => {
      setTimeout(() => {
        const preview = document.getElementById('waPreview');
        const injectedImgs = preview ? preview.querySelectorAll('img').length : 0;
        const textHasPayload = preview ? preview.textContent.includes(payload) : false;
        resolve({
          xssFired: window.__xss !== undefined,
          injectedImgs,
          textHasPayload,
        });
      }, 150);
    });
  })()`);
  record(
    'dom-xss-protection',
    !xssResult.xssFired && xssResult.injectedImgs === 0 && xssResult.textHasPayload,
    `xssFired=${xssResult.xssFired}, injectedImgs=${xssResult.injectedImgs}, literalPayload=${xssResult.textHasPayload}`
  );

  currentStep = 'whatsapp-check';
  jsDialogs.length = 0;
  const waChecks = [];
  for (const loc of locales) {
    await navigateAndWait(cdp, `${server.baseUrl}/?lang=${loc.code}`);
    const waResult = await cdp.eval(`(() => {
      const waEl = document.querySelector('#catalogGrid .card .btn-wa');
      if (!waEl) return { found: false };
      const tag = waEl.tagName;
      const href = waEl.getAttribute('href') || '';
      if (tag === 'BUTTON') setTimeout(() => waEl.click(), 0);
      return { found: true, tag, href };
    })()`);
    await new Promise((r) => setTimeout(r, 100));
    waChecks.push({ lang: loc.code, ...waResult });
  }
  const waOk =
    jsDialogs.length === 0 &&
    waChecks.every((w) => w.found && /^https:\/\/wa\.me\/\d+\?text=/.test(w.href));
  record(
    'whatsapp-real-link-no-alert',
    waOk,
    `checkedLocales=${waChecks.map((w) => `${w.lang}:${w.tag}`).join(',')}, dialogs=${jsDialogs.length}`
  );

  currentStep = 'phone-validation-check';
  const phoneChecks = [];
  for (const loc of locales) {
    await navigateAndWait(cdp, `${server.baseUrl}/?lang=${loc.code}`);
    const phoneResult = await cdp.eval(`(() => {
      const buyBtn = document.querySelector('#catalogGrid .card .btn-buy');
      if (!buyBtn) return { found: false };
      buyBtn.click();
      const nameInput = document.getElementById('oName');
      const phoneInput = document.getElementById('oPhone');
      const form = document.querySelector('#orderMask form');
      nameInput.value = 'Karim Hassan';
      phoneInput.value = '12345';
      form.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
      const errEl = document.getElementById('formError');
      const preview = document.getElementById('waPreview');
      const blockedInvalid = Boolean(errEl && errEl.textContent.trim().length > 0 && getComputedStyle(preview).display === 'none');

      phoneInput.value = '+20 101-234-5678';
      form.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
      const waLink = preview ? preview.querySelector('a[href^="https://wa.me/"]') : null;
      const refMatch = preview ? /CAH-[A-Z0-9-]+/.test(preview.textContent) : false;
      return {
        found: true,
        blockedInvalid,
        hasWaHandoff: Boolean(waLink),
        hasRefId: refMatch,
      };
    })()`);
    phoneChecks.push({ lang: loc.code, ...phoneResult });
  }
  record(
    'phone-validation-and-reservation-handoff',
    phoneChecks.every((p) => p.blockedInvalid && p.hasWaHandoff && p.hasRefId),
    phoneChecks.map((p) => `${p.lang}(err=${p.blockedInvalid},wa=${p.hasWaHandoff},ref=${p.hasRefId})`).join(' ')
  );

  currentStep = 'empty-filter-check';
  await navigateAndWait(cdp, `${server.baseUrl}/?lang=en`);
  const emptyStateResult = await cdp.eval(`(() => {
    const search = document.getElementById('searchInput');
    const battery = document.getElementById('batteryFilter');
    if (search) {
      search.value = 'ZZZ-NO-MATCH-999';
      search.dispatchEvent(new Event('input', { bubbles: true }));
    } else if (battery) {
      const pills = Array.from(document.querySelectorAll('#modelFilters .f-pill'));
      const ip12 = pills.find((p) => p.textContent.includes('iPhone 12'));
      if (ip12) ip12.click();
      battery.value = '90';
      battery.dispatchEvent(new Event('change', { bubbles: true }));
    }
    const emptyEl = document.querySelector('[data-testid="empty-state"]');
    const resetBtn = document.querySelector('[data-testid="reset-filters"]');
    const cardsWhenEmpty = document.querySelectorAll('#catalogGrid .card').length;
    let cardsAfterReset = 0;
    if (resetBtn) {
      resetBtn.click();
      cardsAfterReset = document.querySelectorAll('#catalogGrid .card').length;
    }
    return {
      hasEmptyState: Boolean(emptyEl),
      hasResetBtn: Boolean(resetBtn),
      cardsWhenEmpty,
      cardsAfterReset,
    };
  })()`);
  record(
    'empty-filter-state-and-reset',
    emptyStateResult.hasEmptyState && emptyStateResult.hasResetBtn && emptyStateResult.cardsWhenEmpty === 0 && emptyStateResult.cardsAfterReset > 0,
    `emptyState=${emptyStateResult.hasEmptyState}, resetBtn=${emptyStateResult.hasResetBtn}, emptyCards=${emptyStateResult.cardsWhenEmpty}, afterReset=${emptyStateResult.cardsAfterReset}`
  );

  currentStep = 'sku-deep-link-check';
  await navigateAndWait(cdp, `${server.baseUrl}/?lang=en&sku=IP13PM-256-12`);
  const deepLinkResult = await cdp.eval(`(() => {
    const dialog = document.querySelector('#detailMask.open [role="dialog"]');
    const text = dialog ? dialog.innerText : '';
    return {
      opened: Boolean(dialog),
      hasSku: text.includes('IP13PM-256-12'),
      has3uTools: /3uTools/i.test(text),
      seriesFilterExists: Array.from(document.querySelectorAll('#modelFilters .f-pill')).some((b) => b.textContent.trim() === 'iPhone 13 Pro Max'),
    };
  })()`);
  record(
    'sku-deep-link-and-series-integrity',
    deepLinkResult.opened && deepLinkResult.hasSku && deepLinkResult.has3uTools && deepLinkResult.seriesFilterExists,
    `opened=${deepLinkResult.opened}, hasSku=${deepLinkResult.hasSku}, has3uTools=${deepLinkResult.has3uTools}, series13PM=${deepLinkResult.seriesFilterExists}`
  );

  currentStep = 'a11y-escape-check';
  await navigateAndWait(cdp, `${server.baseUrl}/?lang=en`);
  const a11yBeforeEsc = await cdp.eval(`(() => {
    const buyBtn = document.querySelector('#catalogGrid .card .btn-buy');
    if (!buyBtn) return { found: false };
    buyBtn.focus();
    buyBtn.click();
    const dialog = document.querySelector('#orderMask [role="dialog"][aria-modal="true"]');
    const radiogroup = document.querySelector('#orderMask [role="radiogroup"]');
    const radios = document.querySelectorAll('#orderMask button[type="button"][role="radio"][aria-checked]');
    return {
      found: true,
      hasDialogRole: Boolean(dialog),
      hasRadiogroup: Boolean(radiogroup),
      radioCount: radios.length,
    };
  })()`);
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await new Promise((r) => setTimeout(r, 80));
  const a11yAfterEsc = await cdp.eval(`(() => ({
    closed: !document.getElementById('orderMask').classList.contains('open'),
    focusRestoredToBuyBtn: Boolean(document.activeElement && document.activeElement.classList.contains('btn-buy')),
  }))()`);
  record(
    'a11y-dialog-radios-and-escape-close',
    Boolean(a11yBeforeEsc.hasDialogRole && a11yBeforeEsc.hasRadiogroup && a11yBeforeEsc.radioCount >= 2 && a11yAfterEsc.closed && a11yAfterEsc.focusRestoredToBuyBtn),
    `dialog=${a11yBeforeEsc.hasDialogRole}, radiogroup=${a11yBeforeEsc.hasRadiogroup}, radios=${a11yBeforeEsc.radioCount}, escClosed=${a11yAfterEsc.closed}, focusRestored=${a11yAfterEsc.focusRestoredToBuyBtn}`
  );

  record(
    'zero-runtime-and-network-errors',
    consoleErrors.length === 0 && pageErrors.length === 0 && failedRequests.length === 0,
    `consoleErrors=${consoleErrors.length}, pageErrors=${pageErrors.length}, failedRequests=${failedRequests.length}`
  );

  const passed = results.filter((r) => r.pass).length;
  const failed = results.length - passed;
  exitCode = failed === 0 ? 0 : 1;

  if (json) {
    console.log(JSON.stringify({ dir, passed, failed, total: results.length, results }, null, 2));
  } else {
    console.log(`UI Verification (${path.resolve(dir)})`);
    for (const r of results) {
      console.log(`${r.pass ? 'PASS' : 'FAIL'} ${r.name}: ${r.detail}`);
    }
    console.log(`Summary: ${passed}/${results.length} passed, ${failed} failed`);
  }
} catch (err) {
  console.error(`verify:ui error during step "${currentStep}": ${err.message}`);
  if (chrome) {
    const stderr = chrome.getStderr();
    if (stderr) console.error(`Chrome stderr:\n${stderr}`);
  }
  exitCode = 1;
} finally {
  clearTimeout(hardTimer);
  if (chrome) await chrome.close().catch(() => {});
  if (server) await server.close().catch(() => {});
  process.exit(exitCode);
}
