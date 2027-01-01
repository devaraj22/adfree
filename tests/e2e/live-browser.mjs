import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const EXTENSION_DIR = resolve(process.cwd(), '.output', 'chrome-mv3');
const HEADED = process.argv.includes('--headed');
const EXPECTED_STATIC_RULESETS = [
  'ads_core_static',
  'privacy_core_static',
  'peter_lowe_static',
];

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function waitForCondition(fn, description, timeoutMs = 15000, intervalMs = 150) {
  const deadline = Date.now() + timeoutMs;
  let lastValue;
  let lastError;
  while (Date.now() < deadline) {
    try {
      lastValue = await fn();
      if (lastValue) return lastValue;
    } catch (err) {
      lastError = err;
    }
    await sleep(intervalMs);
  }
  const detail = lastError
    ? `last error: ${lastError.message}`
    : `last value: ${JSON.stringify(lastValue)}`;
  throw new Error(`Timed out waiting for ${description} (${detail})`);
}

function findChromiumBinary() {
  if (process.env.CHROME_PATH && existsSync(process.env.CHROME_PATH)) {
    return process.env.CHROME_PATH;
  }

  const localAppData = process.env.LOCALAPPDATA;
  if (localAppData) {
    const pwDir = join(localAppData, 'ms-playwright');
    if (existsSync(pwDir)) {
      const entries = readdirSync(pwDir)
        .filter((name) => name.startsWith('chromium-'))
        .sort()
        .reverse();
      for (const entry of entries) {
        const candidate = join(pwDir, entry, 'chrome-win64', 'chrome.exe');
        if (existsSync(candidate)) return candidate;
      }
    }
  }

  const home = process.env.HOME;
  if (home) {
    const pwUnix = join(home, '.cache', 'ms-playwright');
    if (existsSync(pwUnix)) {
      const entries = readdirSync(pwUnix)
        .filter((name) => name.startsWith('chromium-'))
        .sort()
        .reverse();
      for (const entry of entries) {
        const linuxBin = join(pwUnix, entry, 'chrome-linux', 'chrome');
        const macBin = join(
          pwUnix,
          entry,
          'chrome-mac',
          'Chromium.app',
          'Contents',
          'MacOS',
          'Chromium'
        );
        if (existsSync(linuxBin)) return linuxBin;
        if (existsSync(macBin)) return macBin;
      }
    }
  }

  throw new Error(
    'No Chromium for Testing binary found. Set CHROME_PATH to a Chromium/Chrome-for-Testing executable that supports --load-extension.'
  );
}

function startFixtureServer() {
  const hits = [];

  const server = http.createServer((req, res) => {
    const reqUrl = req.url ?? '/';
    const pathname = reqUrl.split('?')[0] ?? '/';
    hits.push({ url: reqUrl, pathname, time: Date.now() });

    if (pathname === '/landing') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Landing</title></head>
<body><pre id="server-url">${reqUrl.replace(/</g, '&lt;')}</pre><script>window.__serverUrl = ${JSON.stringify(reqUrl)};</script></body></html>`);
      return;
    }

    if (pathname === '/cosmetic') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Cosmetic Test</title></head>
<body>
  <main id="app">
    <ins id="ad-test" class="adsbygoogle" data-ad-slot="123456">Global EasyList Ad Slot</ins>
    <div id="custom-ad" class="custom-ad-slot">Custom Ad Slot</div>
    <div id="outer-feed">
      <div id="inner-promo"><span>Sponsored Promo</span></div>
      <p id="real-content">Legitimate article body that must stay visible.</p>
    </div>
    <p id="legit">Article content that must stay visible.</p>
  </main>
</body></html>`);
      return;
    }

    if (pathname === '/scriptlets') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Scriptlets Test</title></head>
<body>
  <div id="status">ok</div>
  <script>
    window.__canRunAdsAtStart = window.canRunAds;
    try {
      const w = window.open('https://popads.net/pop-test', '_blank');
      window.__popadsReturn = w === null ? 'NULL' : 'WINDOW';
      if (w && w.close) w.close();
    } catch (e) {
      window.__popadsReturn = 'ERROR:' + String(e);
    }
  </script>
</body></html>`);
      return;
    }

    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Network Test</title></head>
<body><h1>AdFree Live Test Fixture</h1></body></html>`);
  });

  return new Promise((resolvePromise, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      resolvePromise({
        baseUrl: `http://127.0.0.1:${port}`,
        port,
        hits,
        close: () =>
          new Promise((resClose) => {
            server.close(() => resClose());
          }),
      });
    });
  });
}

function launchChromium(executablePath, userDataDir) {
  const args = [
    ...(HEADED ? [] : ['--headless=new']),
    // Ubuntu 24.04 GitHub Actions runners restrict unprivileged user namespaces via AppArmor
    ...(process.platform === 'linux' && process.env.CI === 'true' ? ['--no-sandbox'] : []),
    `--disable-extensions-except=${EXTENSION_DIR}`,
    `--load-extension=${EXTENSION_DIR}`,
    '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--disable-sync',
    '--disable-gpu',
    'about:blank',
  ];

  const proc = spawn(executablePath, args, {
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const wsPromise = new Promise((resolveWs, rejectWs) => {
    let stderrBuf = '';
    const timer = setTimeout(() => {
      rejectWs(
        new Error(
          `Timed out waiting for Chromium DevTools WebSocket endpoint.\nStderr:\n${stderrBuf}`
        )
      );
    }, 15000);

    proc.once('exit', (code, signal) => {
      clearTimeout(timer);
      rejectWs(
        new Error(
          `Chromium exited prematurely (code=${code}, signal=${signal}).\nStderr:\n${stderrBuf}`
        )
      );
    });

    proc.stderr.on('data', (chunk) => {
      stderrBuf += chunk.toString('utf8');
      const match = stderrBuf.match(/DevTools listening on (ws:\/\/\S+)/);
      if (match && match[1]) {
        clearTimeout(timer);
        resolveWs(match[1]);
      }
    });
  });

  return { proc, wsPromise };
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    this.ready = new Promise((resolveOpen, rejectOpen) => {
      this.ws.addEventListener('open', () => resolveOpen());
      this.ws.addEventListener('error', (err) => rejectOpen(err));
    });
    this.ws.addEventListener('message', (event) => {
      const msg = JSON.parse(String(event.data));
      if (msg.id) {
        const entry = this.pending.get(msg.id);
        if (!entry) return;
        this.pending.delete(msg.id);
        clearTimeout(entry.timer);
        if (msg.error) {
          entry.reject(new Error(`CDP ${entry.method}: ${msg.error.message}`));
        } else {
          entry.resolve(msg.result);
        }
        return;
      }
      const key = `${msg.sessionId ?? ''}:${msg.method}`;
      const list = this.listeners.get(key);
      if (list) {
        for (const fn of [...list]) fn(msg.params);
      }
      const wildcard = this.listeners.get(`*:${msg.method}`);
      if (wildcard) {
        for (const fn of [...wildcard]) fn(msg.params, msg.sessionId);
      }
    });
  }

  on(method, fn, sessionId = '') {
    const key = `${sessionId}:${method}`;
    let list = this.listeners.get(key);
    if (!list) {
      list = new Set();
      this.listeners.set(key, list);
    }
    list.add(fn);
    return () => list.delete(fn);
  }

  send(method, params = {}, sessionId = undefined, timeoutMs = 15000) {
    const id = this.nextId++;
    return new Promise((resolveSend, rejectSend) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        rejectSend(new Error(`CDP command timed out: ${method}`));
      }, timeoutMs);
      this.pending.set(id, { resolve: resolveSend, reject: rejectSend, timer, method });
      const payload = { id, method, params };
      if (sessionId) payload.sessionId = sessionId;
      this.ws.send(JSON.stringify(payload));
    });
  }

  async evalIn(sessionId, expression, awaitPromise = true) {
    const res = await this.send(
      'Runtime.evaluate',
      { expression, awaitPromise, returnByValue: true },
      sessionId
    );
    if (res.exceptionDetails) {
      const desc =
        res.exceptionDetails.exception?.description ??
        res.exceptionDetails.text ??
        'Unknown JS exception';
      throw new Error(`Runtime exception: ${desc}`);
    }
    return res.result?.value;
  }

  async openTab(url) {
    const { targetId } = await this.send('Target.createTarget', { url });
    const { sessionId } = await this.send('Target.attachToTarget', {
      targetId,
      flatten: true,
    });
    await this.send('Runtime.enable', {}, sessionId);
    await this.send('Page.enable', {}, sessionId);
    await this.send('Network.enable', {}, sessionId);
    return { targetId, sessionId };
  }

  async closeTab(targetId) {
    try {
      await this.send('Target.closeTarget', { targetId });
    } catch {
      // Ignore if already closed
    }
  }

  close() {
    for (const entry of this.pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(new Error('CDP client closed'));
    }
    this.pending.clear();
    try {
      this.ws.close();
    } catch {
      // Ignore
    }
  }
}

async function navigateAndWait(cdp, sessionId, url, timeoutMs = 15000) {
  let done;
  const loadPromise = new Promise((r) => {
    done = r;
  });
  const off = cdp.on(
    'Page.loadEventFired',
    () => {
      off();
      done();
    },
    sessionId
  );

  await cdp.send('Page.navigate', { url }, sessionId);
  await Promise.race([
    loadPromise,
    sleep(timeoutMs).then(() => {
      off();
      throw new Error(`Page load timed out for ${url}`);
    }),
  ]);
}

async function setReactValue(cdp, sessionId, selector, value) {
  await cdp.evalIn(
    sessionId,
    `(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) throw new Error('Element not found: ' + ${JSON.stringify(selector)});
      const proto = el.tagName === 'TEXTAREA'
        ? HTMLTextAreaElement.prototype
        : el.tagName === 'SELECT'
          ? HTMLSelectElement.prototype
          : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (setter) setter.call(el, ${JSON.stringify(value)});
      else el.value = ${JSON.stringify(value)};
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`
  );
}

async function main() {
  if (!existsSync(join(EXTENSION_DIR, 'manifest.json'))) {
    throw new Error(
      `Built extension not found at ${EXTENSION_DIR}. Run "npm run build" first.`
    );
  }

  const executablePath = findChromiumBinary();
  const userDataDir = mkdtempSync(join(tmpdir(), 'adfree-e2e-'));
  const fixture = await startFixtureServer();
  const { proc, wsPromise } = launchChromium(executablePath, userDataDir);
  let cdp;

  const extensionErrors = [];
  const results = [];

  async function runTest(name, fn) {
    const start = Date.now();
    try {
      await fn();
      const ms = Date.now() - start;
      results.push({ name, ok: true, ms });
      console.log(`  PASS  ${name} (${ms}ms)`);
    } catch (err) {
      const ms = Date.now() - start;
      const msg = err instanceof Error ? err.message : String(err);
      results.push({ name, ok: false, ms, msg });
      console.error(`  FAIL  ${name} (${ms}ms)\n        ${msg}`);
    }
  }

  try {
    console.log(`Chromium: ${executablePath}`);
    console.log(`Extension: ${EXTENSION_DIR}`);
    console.log(`Fixture: ${fixture.baseUrl}`);

    const wsUrl = await wsPromise;
    cdp = new CdpClient(wsUrl);
    await cdp.ready;

    // Discover targets & capture any uncaught errors on extension targets
    const targets = new Map();
    const extensionSessions = new Set();

    cdp.on(
      'Target.targetCreated',
      (params) => {
        targets.set(params.targetInfo.targetId, params.targetInfo);
      },
      ''
    );
    cdp.on(
      'Target.targetInfoChanged',
      (params) => {
        targets.set(params.targetInfo.targetId, params.targetInfo);
      },
      ''
    );
    cdp.on(
      'Runtime.exceptionThrown',
      (params, sessionId) => {
        if (!extensionSessions.has(sessionId)) return;
        const text =
          params.exceptionDetails?.exception?.description ??
          params.exceptionDetails?.text ??
          'Unknown exception';
        extensionErrors.push(`EXCEPTION: ${text}`);
      },
      '*'
    );
    cdp.on(
      'Runtime.consoleAPICalled',
      (params, sessionId) => {
        if (!extensionSessions.has(sessionId)) return;
        if (params.type !== 'error') return;
        const msg = (params.args ?? [])
          .map((a) => a.value ?? a.description ?? '')
          .join(' ');
        extensionErrors.push(`CONSOLE.ERROR: ${msg}`);
      },
      '*'
    );

    await cdp.send('Target.setDiscoverTargets', { discover: true });

    // Match AdFree explicitly — newer Chromium builds ship built-in component
    // extensions (e.g. "Gemini in Chrome") that also expose /background.js.
    const checkedSwTargets = new Set();
    const adfreeSw = await waitForCondition(async () => {
      for (const info of targets.values()) {
        if (
          info.type !== 'service_worker' ||
          !info.url.startsWith('chrome-extension://') ||
          !info.url.endsWith('/background.js') ||
          checkedSwTargets.has(info.targetId)
        ) {
          continue;
        }
        let sessionId;
        try {
          ({ sessionId } = await cdp.send('Target.attachToTarget', {
            targetId: info.targetId,
            flatten: true,
          }));
          await cdp.send('Runtime.enable', {}, sessionId);
          const manifestName = await cdp.evalIn(
            sessionId,
            `chrome?.runtime?.getManifest?.()?.short_name ?? chrome?.runtime?.getManifest?.()?.name ?? null`
          );
          if (manifestName === 'AdFree' || manifestName === 'AdFree — Ad & Tracker Blocker') {
            return { target: info, sessionId };
          }
          if (manifestName) checkedSwTargets.add(info.targetId);
          await cdp.send('Target.detachFromTarget', { sessionId }).catch(() => {});
        } catch {
          if (sessionId) {
            await cdp.send('Target.detachFromTarget', { sessionId }).catch(() => {});
          }
        }
      }
      return null;
    }, 'AdFree service worker target');

    const swTarget = adfreeSw.target;
    const swSession = adfreeSw.sessionId;
    const extensionId = new URL(swTarget.url).hostname;
    extensionSessions.add(swSession);

    const readExtensionState = () =>
      cdp.evalIn(
        swSession,
        `(async () => {
          const manifest = chrome.runtime.getManifest();
          const enabledRulesets = await chrome.declarativeNetRequest.getEnabledRulesets();
          const dynamicRules = await chrome.declarativeNetRequest.getDynamicRules();
          const registeredScripts = await chrome.scripting.getRegisteredContentScripts();
          const badgeText = await chrome.action.getBadgeText({});
          return { manifest, enabledRulesets, dynamicRuleCount: dynamicRules.length, dynamicRules, registeredScripts, badgeText };
        })()`
      );

    await runTest('Service worker initializes manifest, rulesets, and dynamic scriptlets', async () => {
      const state = await waitForCondition(async () => {
        const s = await readExtensionState();
        return s.enabledRulesets.length === 3 && s.registeredScripts.length === 2 ? s : null;
      }, 'initial AdFree sync');

      assert.equal(state.manifest.name, 'AdFree — Ad & Tracker Blocker');
      assert.equal(state.manifest.short_name, 'AdFree');
      assert.deepEqual([...state.enabledRulesets].sort(), [...EXPECTED_STATIC_RULESETS].sort());
      assert.equal(state.manifest.web_accessible_resources?.[0]?.use_dynamic_url, true);
      // Newer Chromium returns the internal DNR counter placeholder when displayActionCountAsBadgeText is enabled
      assert.ok(
        state.badgeText === '' || state.badgeText === '<<declarativeNetRequestActionCount>>',
        `Unexpected badgeText when active: ${JSON.stringify(state.badgeText)}`
      );

      const generalScript = state.registeredScripts.find((s) => s.id === 'adfree-scriptlets');
      const ytScript = state.registeredScripts.find((s) => s.id === 'adfree-youtube');
      assert.ok(generalScript, 'adfree-scriptlets should be registered');
      assert.equal(generalScript.world, 'MAIN');
      assert.equal(generalScript.runAt, 'document_start');
      assert.equal(generalScript.allFrames, true);
      assert.equal(generalScript.persistAcrossSessions, true);
      assert.ok(
        generalScript.excludeMatches?.includes('*://*.youtube.com/*') &&
          generalScript.excludeMatches?.includes('*://*.youtube-nocookie.com/*'),
        'adfree-scriptlets must exclude YouTube origins'
      );
      assert.ok(ytScript, 'adfree-youtube should be registered');
      assert.equal(ytScript.world, 'MAIN');
      assert.equal(ytScript.runAt, 'document_start');
      assert.deepEqual([...ytScript.matches].sort(), [
        '*://*.youtube-nocookie.com/*',
        '*://*.youtube.com/*',
      ]);
    });

    await runTest('DNR blocks ad-network requests with ERR_BLOCKED_BY_CLIENT', async () => {
      const tab = await cdp.openTab(`${fixture.baseUrl}/`);
      try {
        await navigateAndWait(cdp, tab.sessionId, `${fixture.baseUrl}/`);
        const failedEvents = [];
        const off = cdp.on(
          'Network.loadingFailed',
          (ev) => failedEvents.push(ev),
          tab.sessionId
        );
        await cdp.evalIn(
          tab.sessionId,
          `fetch('https://doubleclick.net/adfree-live-test.js').catch(() => 'failed')`
        );
        await waitForCondition(
          () => failedEvents.some((e) => e.errorText === 'net::ERR_BLOCKED_BY_CLIENT'),
          'ERR_BLOCKED_BY_CLIENT for doubleclick.net',
          8000
        );
        off();
      } finally {
        await cdp.closeTab(tab.targetId);
      }
    });

    await runTest('DNR strips multiple tracking params in a single redirect pass', async () => {
      const tab = await cdp.openTab('about:blank');
      try {
        const before = fixture.hits.filter((h) => h.pathname === '/landing').length;
        const target = `${fixture.baseUrl}/landing?utm_source=test&utm_medium=email&fbclid=abc123&keep=yes`;
        await navigateAndWait(cdp, tab.sessionId, target);
        const landedUrl = await cdp.evalIn(tab.sessionId, 'location.href');
        const serverUrl = await cdp.evalIn(tab.sessionId, 'window.__serverUrl');
        const afterHits = fixture.hits.filter((h) => h.pathname === '/landing').slice(before);

        assert.equal(landedUrl, `${fixture.baseUrl}/landing?keep=yes`);
        assert.equal(serverUrl, '/landing?keep=yes');
        assert.equal(afterHits.length, 1, `Expected 1 server hit (no redirect loop), got ${afterHits.length}`);
      } finally {
        await cdp.closeTab(tab.targetId);
      }
    });

    await runTest('DNR redirect stubs work with randomized dynamic extension URLs', async () => {
      const tab = await cdp.openTab(`${fixture.baseUrl}/`);
      try {
        await navigateAndWait(cdp, tab.sessionId, `${fixture.baseUrl}/`);
        const responses = [];
        const off = cdp.on(
          'Network.responseReceived',
          (ev) => responses.push(ev.response),
          tab.sessionId
        );

        await cdp.evalIn(
          tab.sessionId,
          `new Promise((resolve) => {
            let done = 0;
            const finish = () => { if (++done === 2) resolve(true); };
            const img = document.createElement('img');
            img.onload = finish;
            img.onerror = finish;
            img.src = 'https://d21y75miwcfqoq.cloudfront.net/436f3341';
            document.body.appendChild(img);

            const scr = document.createElement('script');
            scr.onload = finish;
            scr.onerror = finish;
            scr.src = 'https://askdriver.com/adfree-live-stub.js';
            document.body.appendChild(scr);
            setTimeout(() => resolve(false), 6000);
          })`
        );

        await waitForCondition(
          () =>
            responses.some((r) => r.url.endsWith('/redirects/1x1.gif')) &&
            responses.some((r) => r.url.endsWith('/redirects/noop.js')),
          'dynamic extensionPath redirect responses',
          8000
        );
        off();

        const gifResp = responses.find((r) => r.url.endsWith('/redirects/1x1.gif'));
        const jsResp = responses.find((r) => r.url.endsWith('/redirects/noop.js'));
        assert.equal(gifResp.status, 200);
        assert.equal(gifResp.mimeType, 'image/gif');
        assert.equal(jsResp.status, 200);

        // Verify use_dynamic_url prevents webpages from probing the static extension ID
        const directProbe = await cdp.evalIn(
          tab.sessionId,
          `fetch('chrome-extension://${extensionId}/redirects/noop.js')
            .then(() => 'ACCESSIBLE')
            .catch(() => 'BLOCKED')`
        );
        assert.equal(
          directProbe,
          'BLOCKED',
          'use_dynamic_url must block direct webpage fetches to the static extension ID'
        );
      } finally {
        await cdp.closeTab(tab.targetId);
      }
    });

    await runTest('Cosmetic hiding applies global rules at document_start without hiding content', async () => {
      const tab = await cdp.openTab('about:blank');
      try {
        await navigateAndWait(cdp, tab.sessionId, `${fixture.baseUrl}/cosmetic`);
        const info = await waitForCondition(async () => {
          const res = await cdp.evalIn(
            tab.sessionId,
            `({
              hasFingerprintId: Boolean(document.getElementById('adfree-cosmetic-rules')),
              adDisplay: getComputedStyle(document.getElementById('ad-test')).display,
              legitDisplay: getComputedStyle(document.getElementById('legit')).display,
            })`
          );
          return res.adDisplay === 'none' ? res : null;
        }, 'cosmetic stylesheet injection');

        assert.equal(info.hasFingerprintId, false, 'Cosmetic style must not leak adfree-* ID');
        assert.equal(info.adDisplay, 'none');
        assert.notEqual(info.legitDisplay, 'none');
      } finally {
        await cdp.closeTab(tab.targetId);
      }
    });

    await runTest('Scriptlets inject in MAIN world (canRunAds & popup guard)', async () => {
      const tab = await cdp.openTab('about:blank');
      try {
        await navigateAndWait(cdp, tab.sessionId, `${fixture.baseUrl}/scriptlets`);
        const res = await cdp.evalIn(
          tab.sessionId,
          `({ canRunAds: window.__canRunAdsAtStart, popadsReturn: window.__popadsReturn })`
        );
        assert.equal(res.canRunAds, true);
        assert.equal(res.popadsReturn, 'NULL');
      } finally {
        await cdp.closeTab(tab.targetId);
      }
    });

    await runTest('Options UI: Custom rules block network, hide selectors, and keep outer wrapper visible', async () => {
      const optTab = await cdp.openTab(`chrome-extension://${extensionId}/options.html`);
      extensionSessions.add(optTab.sessionId);
      try {
        await navigateAndWait(cdp, optTab.sessionId, `chrome-extension://${extensionId}/options.html`);
        const heading = await waitForCondition(
          () => cdp.evalIn(optTab.sessionId, `document.querySelector('h1')?.textContent`),
          'options h1'
        );
        assert.equal(heading, 'AdFree');

        // Navigate to Custom Rules
        await cdp.evalIn(
          optTab.sessionId,
          `Array.from(document.querySelectorAll('nav button')).find(b => b.textContent?.trim() === 'Custom Rules')?.click()`
        );
        await waitForCondition(
          () => cdp.evalIn(optTab.sessionId, `Boolean(document.querySelector('textarea'))`),
          'custom rules textarea'
        );

        const customRules = [
          '||custom-blocked.example.test^',
          '127.0.0.1##.custom-ad-slot',
          '127.0.0.1#?#div:-abp-contains(Sponsored Promo)',
          'example.com##:style(color: red)',
        ].join('\n');
        await setReactValue(cdp, optTab.sessionId, 'textarea', customRules);

        // Verify unsupported warning appears for :style()
        const warnText = await cdp.evalIn(optTab.sessionId, `document.body.innerText`);
        assert.match(warnText, /1 unsupported/i);

        await cdp.evalIn(
          optTab.sessionId,
          `Array.from(document.querySelectorAll('button')).find(b => b.textContent?.trim() === 'Save rules')?.click()`
        );

        await waitForCondition(async () => {
          const s = await readExtensionState();
          return s.dynamicRules.some((r) =>
            r.condition.requestDomains?.includes('custom-blocked.example.test')
          );
        }, 'custom dynamic DNR rule synced');

        // Verify live network blocking + custom cosmetic + innermost procedural hiding
        const testTab = await cdp.openTab(`${fixture.baseUrl}/cosmetic`);
        try {
          await navigateAndWait(cdp, testTab.sessionId, `${fixture.baseUrl}/cosmetic`);
          const cos = await waitForCondition(async () => {
            const r = await cdp.evalIn(
              testTab.sessionId,
              `({
                customAd: getComputedStyle(document.getElementById('custom-ad')).display,
                innerPromo: getComputedStyle(document.getElementById('inner-promo')).display,
                innerHiddenAttr: document.getElementById('inner-promo').getAttribute('data-adfree-hidden'),
                outerFeed: getComputedStyle(document.getElementById('outer-feed')).display,
                realContent: getComputedStyle(document.getElementById('real-content')).display,
              })`
            );
            return r.customAd === 'none' && r.innerPromo === 'none' ? r : null;
          }, 'custom cosmetic & procedural rules applied');

          assert.equal(cos.customAd, 'none');
          assert.equal(cos.innerPromo, 'none');
          assert.equal(cos.innerHiddenAttr, null, 'Procedural hiding must not leak data-adfree-hidden attribute');
          assert.notEqual(cos.outerFeed, 'none', 'Outer wrapper must NOT be hidden by procedural rule');
          assert.notEqual(cos.realContent, 'none', 'Legitimate sibling text must remain visible');

          const failedEvents = [];
          const off = cdp.on(
            'Network.loadingFailed',
            (ev) => failedEvents.push(ev),
            testTab.sessionId
          );
          await cdp.evalIn(
            testTab.sessionId,
            `fetch('https://custom-blocked.example.test/x.js').catch(() => 'failed')`
          );
          await waitForCondition(
            () => failedEvents.some((e) => e.errorText === 'net::ERR_BLOCKED_BY_CLIENT'),
            'ERR_BLOCKED_BY_CLIENT for custom rule',
            8000
          );
          off();
        } finally {
          await cdp.closeTab(testTab.targetId);
        }

        // Verify Diagnostics matches bundled static rules
        await cdp.evalIn(
          optTab.sessionId,
          `Array.from(document.querySelectorAll('nav button')).find(b => b.textContent?.trim() === 'Diagnostics')?.click()`
        );
        await waitForCondition(
          () => cdp.evalIn(optTab.sessionId, `/\\d[\\d,]* rules indexed/.test(document.body.innerText)`),
          'diagnostics static rules loaded'
        );

        await setReactValue(
          cdp,
          optTab.sessionId,
          'input[placeholder*="cdn.adnetwork.example"]',
          'https://doubleclick.net/ad.js'
        );
        await setReactValue(
          cdp,
          optTab.sessionId,
          'input[placeholder*="publisher.example"]',
          'https://publisher.example/article'
        );
        const diagTextBlock = await cdp.evalIn(optTab.sessionId, `document.body.innerText`);
        assert.match(diagTextBlock, /Outcome\s+BLOCK/i);
        assert.match(diagTextBlock, /Bundled rule/i);

        await setReactValue(
          cdp,
          optTab.sessionId,
          'input[placeholder*="cdn.adnetwork.example"]',
          'https://trusted-clean-site.example/app.js'
        );
        const diagTextAllow = await cdp.evalIn(optTab.sessionId, `document.body.innerText`);
        assert.match(diagTextAllow, /Outcome\s+ALLOW/i);

        // Verify Filter Lists toggling enables annoyances_core_static live
        await cdp.evalIn(
          optTab.sessionId,
          `Array.from(document.querySelectorAll('nav button')).find(b => b.textContent?.trim() === 'Filter Lists')?.click()`
        );
        await waitForCondition(
          () => cdp.evalIn(optTab.sessionId, `Boolean(document.querySelector('button[aria-label*="Overlays"]'))`),
          'annoyances switch'
        );
        await cdp.evalIn(
          optTab.sessionId,
          `document.querySelector('button[aria-label*="Overlays"]')?.click()`
        );
        await waitForCondition(async () => {
          const s = await readExtensionState();
          return s.enabledRulesets.includes('annoyances_core_static');
        }, 'annoyances_core_static enabled');
        // Toggle back off to keep default state
        await cdp.evalIn(
          optTab.sessionId,
          `document.querySelector('button[aria-label*="Overlays"]')?.click()`
        );
        await waitForCondition(async () => {
          const s = await readExtensionState();
          return !s.enabledRulesets.includes('annoyances_core_static');
        }, 'annoyances_core_static disabled');
      } finally {
        extensionSessions.delete(optTab.sessionId);
        await cdp.closeTab(optTab.targetId);
      }
    });

    await runTest('YouTube 4-layer shield: DNR, response/global pruning, CSS, auto-skip & toggle', async () => {
      const mockYtHtml = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>YouTube Mock</title>
<script>
  window.ytInitialPlayerResponse = {
    videoDetails: { videoId: 'abc123', title: 'Test Video' },
    adPlacements: [{ adPlacementRenderer: {} }],
    playerAds: [{ playerLegacyDesktopWatchAdsRenderer: {} }],
    adSlots: [{ adSlotRenderer: {} }],
    adBreakHeartbeatParams: 'secret'
  };
  window.__parsedPlayer = JSON.parse(JSON.stringify({
    responseContext: {},
    videoDetails: { videoId: 'abc123' },
    adPlacements: [{ id: 1 }],
    playerAds: [{ id: 2 }]
  }));
</script>
</head>
<body>
  <div id="masthead-ad">Masthead Ad</div>
  <ytd-ad-slot-renderer id="yt-ad-slot">Ad Slot</ytd-ad-slot-renderer>
  <ytd-in-feed-ad-layout-renderer id="yt-in-feed">In-feed Ad</ytd-in-feed-ad-layout-renderer>
  <div id="movie_player">
    <video class="html5-main-video"></video>
    <button class="ytp-skip-ad-button" type="button">Skip Ad</button>
  </div>
  <h1 id="video-title">Real Video Title</h1>
</body></html>`;

      const mockPlayerApiJson = JSON.stringify({
        responseContext: {},
        videoDetails: { videoId: 'spa-video', title: 'SPA Video' },
        adPlacements: [{ ad: true }],
        playerAds: [{ ad: true }],
        adSlots: [{ ad: true }],
        contents: [
          { adSlotRenderer: { slot: 1 } },
          { richItemRenderer: { content: { inFeedAdLayoutRenderer: { slot: 2 } } } },
          { videoRenderer: { videoId: 'keep-me' } },
        ],
      });

      const ytTab = await cdp.openTab('about:blank');
      const popTab = await cdp.openTab(`chrome-extension://${extensionId}/popup.html`);
      extensionSessions.add(popTab.sessionId);
      const offFetch = cdp.on(
        'Fetch.requestPaused',
        async (ev) => {
          try {
            if (ev.request.url.startsWith('https://www.youtube.com/watch')) {
              await cdp.send(
                'Fetch.fulfillRequest',
                {
                  requestId: ev.requestId,
                  responseCode: 200,
                  responseHeaders: [
                    { name: 'Content-Type', value: 'text/html; charset=utf-8' },
                  ],
                  body: Buffer.from(mockYtHtml, 'utf8').toString('base64'),
                },
                ytTab.sessionId
              );
              return;
            }
            if (ev.request.url.startsWith('https://www.youtube.com/youtubei/v1/player')) {
              await cdp.send(
                'Fetch.fulfillRequest',
                {
                  requestId: ev.requestId,
                  responseCode: 200,
                  responseHeaders: [
                    { name: 'Content-Type', value: 'application/json; charset=utf-8' },
                  ],
                  body: Buffer.from(mockPlayerApiJson, 'utf8').toString('base64'),
                },
                ytTab.sessionId
              );
              return;
            }
            await cdp.send('Fetch.continueRequest', { requestId: ev.requestId }, ytTab.sessionId);
          } catch {
            // Ignore races if tab closes
          }
        },
        ytTab.sessionId
      );

      try {
        await cdp.send(
          'Fetch.enable',
          {
            patterns: [
              { urlPattern: 'https://www.youtube.com/watch*', requestStage: 'Request' },
              { urlPattern: 'https://www.youtube.com/youtubei/v1/player*', requestStage: 'Request' },
            ],
          },
          ytTab.sessionId
        );

        await navigateAndWait(cdp, ytTab.sessionId, 'https://www.youtube.com/watch?v=adfree-test');

        // 1. Verify YouTube global & JSON.parse pruning + CSS hiding (without DOM fingerprints or probe tampering)
        const pruned = await waitForCondition(async () => {
          const r = await cdp.evalIn(
            ytTab.sessionId,
            `({
              hasFingerprintId: Boolean(document.getElementById('adfree-youtube-css')),
              jsonParseName: JSON.parse.name,
              respJsonName: Response.prototype.json.name,
              probeKept: 'adPlacements' in JSON.parse('{"adPlacements":[{"probe":true}]}'),
              initHasAds: 'adPlacements' in window.ytInitialPlayerResponse || 'playerAds' in window.ytInitialPlayerResponse || 'adSlots' in window.ytInitialPlayerResponse || 'adBreakHeartbeatParams' in window.ytInitialPlayerResponse,
              initVideoId: window.ytInitialPlayerResponse?.videoDetails?.videoId,
              parsedHasAds: 'adPlacements' in window.__parsedPlayer || 'playerAds' in window.__parsedPlayer,
              adSlotDisplay: getComputedStyle(document.getElementById('yt-ad-slot')).display,
              inFeedDisplay: getComputedStyle(document.getElementById('yt-in-feed')).display,
              titleDisplay: getComputedStyle(document.getElementById('video-title')).display,
            })`
          );
          return r.adSlotDisplay === 'none' ? r : null;
        }, 'YouTube scriptlet & CSS injection');

        assert.equal(pruned.hasFingerprintId, false, 'YouTube style must not leak adfree-* ID');
        assert.equal(pruned.jsonParseName, 'parse');
        assert.equal(pruned.respJsonName, 'json');
        assert.equal(pruned.probeKept, true, 'Bare probe objects must not be stripped by JSON.parse');
        assert.equal(pruned.initHasAds, false, 'ytInitialPlayerResponse ad fields must be stripped');
        assert.equal(pruned.initVideoId, 'abc123');
        assert.equal(pruned.parsedHasAds, false, 'JSON.parse player ad fields must be stripped');
        assert.equal(pruned.adSlotDisplay, 'none');
        assert.equal(pruned.inFeedDisplay, 'none');
        assert.notEqual(pruned.titleDisplay, 'none');

        // 2. Verify fetch + Response.prototype.json pruning on /youtubei/v1/player
        const apiRes = await cdp.evalIn(
          ytTab.sessionId,
          `fetch('https://www.youtube.com/youtubei/v1/player?test=1').then(r => r.json())`
        );
        assert.equal(apiRes.videoDetails.videoId, 'spa-video');
        assert.equal('adPlacements' in apiRes, false);
        assert.equal('playerAds' in apiRes, false);
        assert.equal('adSlots' in apiRes, false);
        assert.equal(apiRes.contents.length, 1, 'Ad renderers must be removed from contents');
        assert.equal(apiRes.contents[0].videoRenderer.videoId, 'keep-me');

        // 3. Verify YouTube DNR rules block /pagead/ and redirect ad_status.js -> noop.js
        const failed = [];
        const responses = [];
        const offFail = cdp.on('Network.loadingFailed', (e) => failed.push(e), ytTab.sessionId);
        const offResp = cdp.on('Network.responseReceived', (e) => responses.push(e.response), ytTab.sessionId);
        await cdp.evalIn(
          ytTab.sessionId,
          `Promise.all([
            fetch('https://www.youtube.com/pagead/adview?ai=1').catch(() => null),
            fetch('https://www.youtube.com/api/stats/ads?ns=yt').catch(() => null),
            new Promise((resolve) => {
              const s = document.createElement('script');
              s.src = 'https://static.doubleclick.net/instream/ad_status.js';
              s.onload = () => resolve('ok');
              s.onerror = () => resolve('err');
              document.body.appendChild(s);
              setTimeout(() => resolve('timeout'), 4000);
            }),
          ])`
        );
        await waitForCondition(
          () =>
            failed.filter((e) => e.errorText === 'net::ERR_BLOCKED_BY_CLIENT').length >= 2 &&
            responses.some((r) => r.url.endsWith('/redirects/ad_status.js')),
          'YouTube DNR blocks & ad_status.js stub redirect',
          8000
        );
        const adStatusVal = await cdp.evalIn(ytTab.sessionId, 'window.google_ad_status');
        assert.equal(adStatusVal, 1, 'ad_status.js stub must set window.google_ad_status = 1');
        offFail();
        offResp();

        // 4. Verify playback fallback mutes, fast-forwards, clicks skip, and restores user mute/speed
        const playback = await cdp.evalIn(
          ytTab.sessionId,
          `new Promise((resolve) => {
            const player = document.getElementById('movie_player');
            const video = player.querySelector('video');
            const skipBtn = player.querySelector('.ytp-skip-ad-button');
            let skipClicks = 0;
            skipBtn.addEventListener('click', () => { skipClicks++; });
            video.muted = false;
            video.playbackRate = 1.25;
            player.classList.add('ad-showing');

            setTimeout(() => {
              const duringAd = {
                muted: video.muted,
                playbackRate: video.playbackRate,
                skipClicks,
              };
              player.classList.remove('ad-showing');
              setTimeout(() => {
                resolve({
                  duringAd,
                  afterAd: {
                    muted: video.muted,
                    playbackRate: video.playbackRate,
                  },
                });
              }, 120);
            }, 200);
          })`
        );
        assert.equal(playback.duringAd.muted, true, 'Ad must be muted');
        assert.equal(playback.duringAd.playbackRate, 16, 'Ad must fast-forward');
        assert.equal(playback.duringAd.skipClicks, 0, 'Skip button must not receive synthetic untrusted clicks');
        assert.equal(playback.afterAd.muted, false, 'Original mute state must be restored');
        assert.equal(playback.afterAd.playbackRate, 1.25, 'Original playbackRate must be restored');

        // 5. Verify Popup YouTube toggle cleanly disables & re-enables the shield
        await navigateAndWait(cdp, popTab.sessionId, `chrome-extension://${extensionId}/popup.html`);
        await waitForCondition(
          () => cdp.evalIn(popTab.sessionId, `Boolean(document.querySelector('button[aria-label="Toggle YouTube video ad blocking"]'))`),
          'popup YouTube toggle'
        );
        await cdp.evalIn(
          popTab.sessionId,
          `document.querySelector('button[aria-label="Toggle YouTube video ad blocking"]')?.click()`
        );
        await waitForCondition(async () => {
          const s = await readExtensionState();
          return (
            !s.registeredScripts.some((sc) => sc.id === 'adfree-youtube') &&
            !s.dynamicRules.some((r) => r.condition.urlFilter === '/pagead/')
          );
        }, 'YouTube shield disabled');

        await navigateAndWait(cdp, ytTab.sessionId, 'https://www.youtube.com/watch?v=adfree-test');
        const offCheck = await cdp.evalIn(
          ytTab.sessionId,
          `({
            adSlotDisplay: getComputedStyle(document.getElementById('yt-ad-slot')).display,
            initHasAds: 'adPlacements' in window.ytInitialPlayerResponse,
          })`
        );
        assert.notEqual(offCheck.adSlotDisplay, 'none', 'YouTube CSS must NOT inject when disabled');
        assert.equal(offCheck.initHasAds, true, 'ytInitialPlayerResponse must stay untouched when disabled');

        // Restore toggle ON
        await cdp.evalIn(
          popTab.sessionId,
          `document.querySelector('button[aria-label="Toggle YouTube video ad blocking"]')?.click()`
        );
        await waitForCondition(async () => {
          const s = await readExtensionState();
          return s.registeredScripts.some((sc) => sc.id === 'adfree-youtube');
        }, 'YouTube shield re-enabled');
      } finally {
        offFetch();
        extensionSessions.delete(popTab.sessionId);
        await cdp.closeTab(popTab.targetId);
        await cdp.closeTab(ytTab.targetId);
      }
    });

    await runTest('Allowlist bypasses DNR blocking, cosmetic CSS, and MAIN-world scriptlets (no race)', async () => {
      const optTab = await cdp.openTab(`chrome-extension://${extensionId}/options.html`);
      extensionSessions.add(optTab.sessionId);
      try {
        await navigateAndWait(cdp, optTab.sessionId, `chrome-extension://${extensionId}/options.html`);
        await waitForCondition(
          () => cdp.evalIn(optTab.sessionId, `document.querySelectorAll('nav button').length >= 5`),
          'options nav buttons'
        );
        await cdp.evalIn(
          optTab.sessionId,
          `Array.from(document.querySelectorAll('nav button')).find(b => b.textContent?.trim() === 'Allowlist')?.click()`
        );
        await waitForCondition(
          () => cdp.evalIn(optTab.sessionId, `Boolean(document.querySelector('input[aria-label="Website domain to allowlist"]'))`),
          'allowlist input'
        );

        await setReactValue(
          cdp,
          optTab.sessionId,
          'input[aria-label="Website domain to allowlist"]',
          '127.0.0.1'
        );
        await cdp.evalIn(
          optTab.sessionId,
          `Array.from(document.querySelectorAll('button')).find(b => b.textContent?.trim() === 'Add site')?.click()`
        );

        await waitForCondition(async () => {
          const s = await readExtensionState();
          const hasAllowRule = s.dynamicRules.some(
            (r) => r.priority === 100 && r.condition.initiatorDomains?.includes('127.0.0.1')
          );
          const excluded = s.registeredScripts[0]?.excludeMatches ?? [];
          return hasAllowRule && excluded.some((p) => p.includes('127.0.0.1'));
        }, 'allowlist DNR rule + scriptlet excludeMatches');

        const sTab = await cdp.openTab('about:blank');
        try {
          await navigateAndWait(cdp, sTab.sessionId, `${fixture.baseUrl}/scriptlets`);
          const res = await cdp.evalIn(
            sTab.sessionId,
            `({
              canRunAds: window.__canRunAdsAtStart,
              hasStyle: Array.from(document.querySelectorAll('style')).some(s => s.textContent?.includes('display: none !important')),
            })`
          );
          assert.equal(res.canRunAds, undefined, 'Scriptlet must NOT run on allowlisted site');
          assert.equal(res.hasStyle, false, 'Cosmetic stylesheet must NOT inject on allowlisted site');

          const failedEvents = [];
          const off = cdp.on(
            'Network.loadingFailed',
            (ev) => failedEvents.push(ev),
            sTab.sessionId
          );
          await cdp.evalIn(
            sTab.sessionId,
            `fetch('https://doubleclick.net/allowlist-check.js').catch(() => 'failed')`
          );
          await waitForCondition(() => failedEvents.length > 0, 'network result on allowlisted site', 8000);
          off();
          assert.ok(
            !failedEvents.some((e) => e.errorText === 'net::ERR_BLOCKED_BY_CLIENT'),
            `Allowlisted site should not block requests with ERR_BLOCKED_BY_CLIENT (got ${JSON.stringify(failedEvents)})`
          );
        } finally {
          await cdp.closeTab(sTab.targetId);
        }

        // Remove 127.0.0.1 from allowlist
        await cdp.evalIn(
          optTab.sessionId,
          `Array.from(document.querySelectorAll('button')).find(b => b.textContent?.trim() === 'Remove')?.click()`
        );
        await waitForCondition(async () => {
          const s = await readExtensionState();
          return !s.dynamicRules.some((r) => r.priority === 100);
        }, 'allowlist cleared');
      } finally {
        extensionSessions.delete(optTab.sessionId);
        await cdp.closeTab(optTab.targetId);
      }
    });

    await runTest('Popup UI displays AdFree metadata and pauses/resumes protection globally', async () => {
      const popTab = await cdp.openTab(`chrome-extension://${extensionId}/popup.html`);
      extensionSessions.add(popTab.sessionId);
      try {
        await navigateAndWait(cdp, popTab.sessionId, `chrome-extension://${extensionId}/popup.html`);
        const popText = await waitForCondition(async () => {
          const t = await cdp.evalIn(popTab.sessionId, `document.body.innerText`);
          return /\d[\d,]* rules/.test(t) ? t : null;
        }, 'popup rule count');
        assert.match(popText, /AdFree/);
        assert.match(popText, /3\/4 lists/);

        // Pause globally
        await cdp.evalIn(
          popTab.sessionId,
          `document.querySelector('button[aria-label="Toggle network blocking"]')?.click()`
        );
        await waitForCondition(async () => {
          const s = await readExtensionState();
          return (
            s.badgeText === 'OFF' &&
            s.enabledRulesets.length === 0 &&
            s.registeredScripts.length === 0
          );
        }, 'global pause state');

        const cTab = await cdp.openTab('about:blank');
        try {
          await navigateAndWait(cdp, cTab.sessionId, `${fixture.baseUrl}/cosmetic`);
          const pausedCheck = await cdp.evalIn(
            cTab.sessionId,
            `({
              hasStyle: Array.from(document.querySelectorAll('style')).some(s => s.textContent?.includes('display: none !important')),
              canRunAds: window.canRunAds,
            })`
          );
          assert.equal(pausedCheck.hasStyle, false);
          assert.equal(pausedCheck.canRunAds, undefined);
        } finally {
          await cdp.closeTab(cTab.targetId);
        }

        // Resume globally
        await cdp.evalIn(
          popTab.sessionId,
          `document.querySelector('button[aria-label="Toggle network blocking"]')?.click()`
        );
        await waitForCondition(async () => {
          const s = await readExtensionState();
          return (
            s.badgeText === '' &&
            s.enabledRulesets.length === 3 &&
            s.registeredScripts.length === 2
          );
        }, 'global resume state');
      } finally {
        extensionSessions.delete(popTab.sessionId);
        await cdp.closeTab(popTab.targetId);
      }
    });

    await runTest('Zero uncaught runtime/console errors in extension contexts', async () => {
      assert.deepEqual(extensionErrors, []);
    });
  } finally {
    if (cdp) cdp.close();
    try {
      proc.kill('SIGTERM');
    } catch {
      // Ignore
    }
    await fixture.close();
    await sleep(300);
    try {
      rmSync(userDataDir, { recursive: true, force: true });
    } catch {
      // Ignore Windows temp file lock timing
    }
  }

  const failed = results.filter((r) => !r.ok);
  console.log(
    `\nSummary: ${results.length - failed.length}/${results.length} passed`
  );
  if (failed.length > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
