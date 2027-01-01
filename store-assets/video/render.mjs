import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve } from 'node:path';
import { generatePromoAudio } from './generate-audio.mjs';

const args = process.argv.slice(2);
const flagVal = (name, fallback) => {
  const idx = args.indexOf(name);
  return idx !== -1 && args[idx + 1] ? args[idx + 1] : fallback;
};
const hasFlag = (name) => args.includes(name);

const ROOT = process.cwd();
const VIDEO_DIR = resolve(ROOT, 'store-assets', 'video');
const FPS = Number(flagVal('--fps', '60'));
const DURATION = 45.0;
const TOTAL_FRAMES = Math.round(DURATION * FPS);
const PREVIEW_ONLY = hasFlag('--preview');
const DISPLAY_URL = flagVal('--url', 'chromewebstore.google.com');
const DEFAULT_VO = resolve(VIDEO_DIR, 'voiceover.wav');
const VO_PATH = flagVal('--vo', existsSync(DEFAULT_VO) ? DEFAULT_VO : '');
const OUT_MP4 = resolve(
  ROOT,
  flagVal('--out', 'store-assets/adfree-webstore-promo-1080p60.mp4')
);
const WAV_PATH = resolve(VIDEO_DIR, 'audio.wav');
const PREVIEW_DIR = resolve(VIDEO_DIR, 'previews');

const CHROME_CANDIDATES = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
];
const CHROME_EXE = CHROME_CANDIDATES.find((p) => existsSync(p));
if (!CHROME_EXE) {
  throw new Error('Could not find Chrome or Edge executable for headless frame capture.');
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};

function startStaticServer() {
  const routes = new Map([
    ['/scene.html', resolve(VIDEO_DIR, 'scene.html')],
    ['/assets/panda-shield.png', resolve(ROOT, 'public', 'assets', 'panda-shield.png')],
    ['/icon/128.png', resolve(ROOT, 'public', 'icon', '128.png')],
    ['/fonts/inter-400.woff2', resolve(ROOT, 'node_modules/@fontsource/inter/files/inter-latin-400-normal.woff2')],
    ['/fonts/inter-500.woff2', resolve(ROOT, 'node_modules/@fontsource/inter/files/inter-latin-500-normal.woff2')],
    ['/fonts/inter-600.woff2', resolve(ROOT, 'node_modules/@fontsource/inter/files/inter-latin-600-normal.woff2')],
    ['/fonts/inter-700.woff2', resolve(ROOT, 'node_modules/@fontsource/inter/files/inter-latin-700-normal.woff2')],
    ['/fonts/inter-800.woff2', resolve(ROOT, 'node_modules/@fontsource/inter/files/inter-latin-800-normal.woff2')],
    ['/fonts/inter-900.woff2', resolve(ROOT, 'node_modules/@fontsource/inter/files/inter-latin-900-normal.woff2')],
    ['/fonts/mono-400.woff2', resolve(ROOT, 'node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2')],
    ['/fonts/mono-500.woff2', resolve(ROOT, 'node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-500-normal.woff2')],
  ]);

  const server = createServer((req, res) => {
    const pathname = (req.url || '/').split('?')[0];
    const filePath = routes.get(pathname);
    if (!filePath || !existsSync(filePath)) {
      res.statusCode = 404;
      res.end('Not found');
      return;
    }
    res.setHeader('Content-Type', MIME[extname(filePath)] || 'application/octet-stream');
    res.setHeader('Cache-Control', 'no-store');
    res.end(readFileSync(filePath));
  });

  return new Promise((resolveServer) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolveServer({ server, url: `http://127.0.0.1:${addr.port}` });
    });
  });
}

function launchChrome() {
  const proc = spawn(
    CHROME_EXE,
    [
      '--headless=new',
      '--disable-gpu-sandbox',
      '--disable-dev-shm-usage',
      '--no-sandbox',
      '--mute-audio',
      '--hide-scrollbars',
      '--force-device-scale-factor=1',
      '--window-size=1920,1080',
      '--remote-debugging-port=0',
      'about:blank',
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] }
  );

  const wsPromise = new Promise((resolveWs, rejectWs) => {
    let stderr = '';
    const timer = setTimeout(() => rejectWs(new Error(`Chrome launch timeout:\n${stderr}`)), 15000);
    proc.once('exit', (code) => {
      clearTimeout(timer);
      rejectWs(new Error(`Chrome exited early (${code}):\n${stderr}`));
    });
    proc.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
      const m = stderr.match(/DevTools listening on (ws:\/\/\S+)/);
      if (m) {
        clearTimeout(timer);
        resolveWs(m[1]);
      }
    });
  });

  return { proc, wsPromise };
}

class Cdp {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 1;
    this.pending = new Map();
    this.ready = new Promise((res, rej) => {
      this.ws.addEventListener('open', () => res());
      this.ws.addEventListener('error', (e) => rej(e));
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (!msg.id) return;
      const entry = this.pending.get(msg.id);
      if (!entry) return;
      this.pending.delete(msg.id);
      if (msg.error) entry.rej(new Error(`${entry.method}: ${msg.error.message}`));
      else entry.res(msg.result);
    });
  }
  send(method, params = {}, sessionId = undefined) {
    const id = this.id++;
    return new Promise((res, rej) => {
      this.pending.set(id, { res, rej, method });
      const payload = { id, method, params };
      if (sessionId) payload.sessionId = sessionId;
      this.ws.send(JSON.stringify(payload));
    });
  }
  close() {
    this.ws.close();
  }
}

async function waitForPageReady(cdp, sessionId) {
  for (let i = 0; i < 60; i++) {
    const res = await cdp.send(
      'Runtime.evaluate',
      { expression: 'Boolean(window.__ready)', returnByValue: true },
      sessionId
    );
    if (res.result?.value) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('Timed out waiting for scene.html window.__ready');
}

function spawnFfmpeg() {
  mkdirSync(resolve(OUT_MP4, '..'), { recursive: true });
  const ffArgs = [
    '-y',
    '-f', 'image2pipe',
    '-framerate', String(FPS),
    '-vcodec', 'mjpeg',
    '-i', '-',
    '-i', WAV_PATH,
  ];

  if (VO_PATH && existsSync(resolve(ROOT, VO_PATH))) {
    ffArgs.push(
      '-i', resolve(ROOT, VO_PATH),
      '-filter_complex',
      '[1:a]volume=0.40[music];[2:a]volume=1.15,apad=whole_dur=45,asplit=2[vo1][vo2];[music][vo1]sidechaincompress=threshold=0.025:ratio=5:attack=20:release=260[ducked];[ducked][vo2]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.95[aout]',
      '-map', '0:v',
      '-map', '[aout]'
    );
  } else {
    ffArgs.push('-map', '0:v', '-map', '1:a');
  }

  ffArgs.push(
    '-c:v', 'libx264',
    '-preset', 'medium',
    '-crf', '18',
    '-pix_fmt', 'yuv420p',
    '-r', String(FPS),
    '-c:a', 'aac',
    '-b:a', '192k',
    '-shortest',
    '-movflags', '+faststart',
    OUT_MP4
  );

  const ff = spawn('ffmpeg', ffArgs, { stdio: ['pipe', 'ignore', 'pipe'] });
  let errBuf = '';
  ff.stderr.on('data', (c) => { errBuf += c.toString('utf8'); });
  ff.stdin.on('error', () => {});
  const done = new Promise((res, rej) => {
    ff.once('close', (code) => {
      if (code === 0) res();
      else rej(new Error(`ffmpeg failed (${code}):\n${errBuf.slice(-1500)}`));
    });
  });
  return { ff, done };
}

async function main() {
  const { server, url } = await startStaticServer();
  const { proc: chrome, wsPromise } = launchChrome();
  const wsUrl = await wsPromise;
  const cdp = new Cdp(wsUrl);
  await cdp.ready;

  try {
    const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
    await cdp.send('Page.enable', {}, sessionId);
    await cdp.send(
      'Emulation.setDeviceMetricsOverride',
      { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false },
      sessionId
    );
    const pageUrl = `${url}/scene.html?url=${encodeURIComponent(DISPLAY_URL)}`;
    await cdp.send('Page.navigate', { url: pageUrl }, sessionId);
    await waitForPageReady(cdp, sessionId);

    if (PREVIEW_ONLY) {
      mkdirSync(PREVIEW_DIR, { recursive: true });
      const { writeFileSync } = await import('node:fs');
      const samples = [
        [1.8, '01-hook.png'],
        [4.8, '02-reveal.png'],
        [11.7, '03-grid.png'],
        [15.4, '04-video.png'],
        [19.5, '05-safe-download.png'],
        [23.0, '06-before-after.png'],
        [27.8, '07-counter.png'],
        [32.1, '08-toolbar.png'],
        [36.6, '09-url-typing.png'],
        [41.5, '10-cta-endcard.png'],
      ];
      for (const [sec, name] of samples) {
        await cdp.send(
          'Runtime.evaluate',
          { expression: `window.__seek(${sec})`, awaitPromise: true },
          sessionId
        );
        const shot = await cdp.send('Page.captureScreenshot', { format: 'png' }, sessionId);
        const file = join(PREVIEW_DIR, name);
        writeFileSync(file, Buffer.from(shot.data, 'base64'));
        console.log(`Saved preview ${file} (t=${sec}s)`);
      }
      return;
    }

    console.log(`Generating 45s stereo music + synced UI SFX...`);
    const audio = generatePromoAudio(WAV_PATH, DISPLAY_URL.length);
    console.log(`Audio ready: ${(audio.bytes / 1024 / 1024).toFixed(2)} MiB`);

    console.log(`Rendering ${TOTAL_FRAMES} frames (${FPS} fps, 1920x1080) -> ${OUT_MP4}`);
    const { ff, done } = spawnFfmpeg();
    const startMs = Date.now();

    for (let frame = 0; frame < TOTAL_FRAMES; frame++) {
      const t = frame / FPS;
      await cdp.send(
        'Runtime.evaluate',
        { expression: `window.__seek(${t.toFixed(5)})`, awaitPromise: false },
        sessionId
      );
      const { data } = await cdp.send(
        'Page.captureScreenshot',
        { format: 'jpeg', quality: 96 },
        sessionId
      );
      const buf = Buffer.from(data, 'base64');
      if (!ff.stdin.write(buf)) {
        await new Promise((r) => ff.stdin.once('drain', r));
      }
      if ((frame + 1) % 300 === 0 || frame + 1 === TOTAL_FRAMES) {
        const elapsed = ((Date.now() - startMs) / 1000).toFixed(1);
        console.log(`  Frame ${frame + 1}/${TOTAL_FRAMES} (${(((frame + 1) / TOTAL_FRAMES) * 100).toFixed(0)}%) — ${elapsed}s`);
      }
    }

    ff.stdin.end();
    await done;
    console.log(`Done! Output: ${OUT_MP4}`);
  } finally {
    cdp.close();
    chrome.kill();
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
