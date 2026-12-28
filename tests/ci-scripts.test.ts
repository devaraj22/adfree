import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { executeCwsOperation, redactSecrets, validateItemId } from '../scripts/cws-publish.mjs';
import { buildReleaseNotesMarkdown } from '../scripts/generate-release-notes.mjs';
import { runLint } from '../scripts/lint.mjs';
import {
  isValidChromeVersion,
  isValidHostPattern,
  validateDnrRulesetBuffer,
  validateExtensionZip,
  validateManifestObject,
} from '../scripts/validate-extension.mjs';
import { verifyReleaseVersion } from '../scripts/verify-version.mjs';
import { sha256File } from '../scripts/zip-utils.mjs';

const tempDirs: string[] = [];

function makeTempDir(prefix = 'adfree-ci-test-') {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

/**
 * Minimal uncompressed (STORE) ZIP writer for testing validateExtensionZip cross-platform.
 */
function createStoredZip(files: Record<string, Buffer | string>): Buffer {
  const localParts: Buffer[] = [];
  const cdParts: Buffer[] = [];
  let offset = 0;

  for (const [name, raw] of Object.entries(files)) {
    const nameBuf = Buffer.from(name, 'utf8');
    const dataBuf = Buffer.isBuffer(raw) ? raw : Buffer.from(raw, 'utf8');

    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(0, 8); // STORE
    local.writeUInt32LE(0, 14);
    local.writeUInt32LE(dataBuf.length, 18);
    local.writeUInt32LE(dataBuf.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    nameBuf.copy(local, 30);

    const cd = Buffer.alloc(46 + nameBuf.length);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0, 8);
    cd.writeUInt16LE(0, 10); // STORE
    cd.writeUInt32LE(0, 16);
    cd.writeUInt32LE(dataBuf.length, 20);
    cd.writeUInt32LE(dataBuf.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt16LE(0, 30);
    cd.writeUInt16LE(0, 32);
    cd.writeUInt32LE(offset, 42);
    nameBuf.copy(cd, 46);

    localParts.push(local, dataBuf);
    cdParts.push(cd);
    offset += local.length + dataBuf.length;
  }

  const cdBuf = Buffer.concat(cdParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(cdParts.length, 8);
  eocd.writeUInt16LE(cdParts.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, cdBuf, eocd]);
}

function makeFakePng(width: number, height: number): Buffer {
  const buf = Buffer.alloc(24);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  buf.writeUInt32BE(13, 8);
  buf.write('IHDR', 12, 'ascii');
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  return buf;
}

function makeValidManifest(overrides: Record<string, unknown> = {}) {
  return {
    manifest_version: 3,
    name: 'AdFree — Ad & Tracker Blocker',
    version: '1.0.1',
    description: 'Local-first MV3 content blocker.',
    minimum_chrome_version: '105',
    permissions: ['declarativeNetRequest', 'storage', 'alarms', 'activeTab', 'scripting'],
    host_permissions: ['http://*/*', 'https://*/*'],
    icons: { 16: 'icon/16.png', 128: 'icon/128.png' },
    background: { service_worker: 'background.js' },
    action: { default_popup: 'popup.html' },
    web_accessible_resources: [
      { resources: ['redirects/*'], matches: ['http://*/*', 'https://*/*'], use_dynamic_url: true },
    ],
    ...overrides,
  };
}

function writeSampleValidZip(dir: string, extraFiles: Record<string, Buffer | string> = {}, manifestOverrides: Record<string, unknown> = {}) {
  const zipPath = join(dir, 'adfree-adblock-1.0.1-chrome.zip');
  const zipBuf = createStoredZip({
    'manifest.json': JSON.stringify(makeValidManifest(manifestOverrides)),
    'background.js': 'console.log("ok");',
    'popup.html': '<!doctype html>',
    'icon/16.png': makeFakePng(16, 16),
    'icon/128.png': makeFakePng(128, 128),
    'redirects/noop.js': '',
    ...extraFiles,
  });
  writeFileSync(zipPath, zipBuf);
  return zipPath;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('manifest & MV3 validation', () => {
  it('accepts a valid MV3 manifest', () => {
    const res = validateManifestObject(makeValidManifest(), { expectedVersion: '1.0.1' });
    expect(res.ok).toBe(true);
    expect(res.errors).toEqual([]);
  });

  it('rejects MV2 manifest keys, string CSP, string web_accessible_resources, and webRequestBlocking', () => {
    const res = validateManifestObject(
      makeValidManifest({
        manifest_version: 2,
        browser_action: {},
        background: { scripts: ['bg.js'], persistent: true },
        content_security_policy: "script-src 'self' 'unsafe-eval'; object-src 'self'",
        web_accessible_resources: ['redirects/*'],
        permissions: ['webRequestBlocking', 'totallyFakePermission', 'storage', 'storage'],
        host_permissions: ['not-a-pattern'],
      })
    );
    expect(res.ok).toBe(false);
    expect(res.errors.some((e) => e.includes('manifest_version must be 3'))).toBe(true);
    expect(res.errors.some((e) => e.includes('browser_action'))).toBe(true);
    expect(res.errors.some((e) => e.includes('background.scripts'))).toBe(true);
    expect(res.errors.some((e) => e.includes('background.persistent'))).toBe(true);
    expect(res.errors.some((e) => e.includes('content_security_policy'))).toBe(true);
    expect(res.errors.some((e) => e.includes('web_accessible_resources[0]'))).toBe(true);
    expect(res.errors.some((e) => e.includes('webRequestBlocking'))).toBe(true);
    expect(res.errors.some((e) => e.includes('totallyFakePermission'))).toBe(true);
    expect(res.errors.some((e) => e.includes('duplicate permission "storage"'))).toBe(true);
    expect(res.errors.some((e) => e.includes('Invalid host match pattern'))).toBe(true);
  });

  it('rejects remote service worker URLs, unsafe-eval CSP, missing 128 icon, and oversized name/description', () => {
    const res = validateManifestObject(
      makeValidManifest({
        name: 'A'.repeat(76),
        description: 'B'.repeat(133),
        icons: { 16: 'icon/16.png' },
        background: { service_worker: 'https://cdn.example.com/sw.js' },
        content_security_policy: {
          extension_pages: "script-src 'self' 'unsafe-eval' https://cdn.example.com;",
        },
      })
    );
    expect(res.ok).toBe(false);
    expect(res.errors.some((e) => e.includes('75 characters'))).toBe(true);
    expect(res.errors.some((e) => e.includes('132 characters'))).toBe(true);
    expect(res.errors.some((e) => e.includes('"128"'))).toBe(true);
    expect(res.errors.some((e) => e.includes('remote URL'))).toBe(true);
    expect(res.errors.some((e) => e.includes('unsafe-eval'))).toBe(true);
    expect(res.errors.some((e) => e.includes('remote http/https origins'))).toBe(true);
  });

  it('validates Chrome version strings and host match patterns', () => {
    expect(isValidChromeVersion('1.0.1')).toBe(true);
    expect(isValidChromeVersion('1.0.1.0')).toBe(true);
    expect(isValidChromeVersion('0.1')).toBe(true);
    expect(isValidChromeVersion('0.0.0')).toBe(false);
    expect(isValidChromeVersion('01.0.1')).toBe(false);
    expect(isValidChromeVersion('1.0.1-beta')).toBe(false);
    expect(isValidChromeVersion('1.0.70000')).toBe(false);

    expect(isValidHostPattern('<all_urls>')).toBe(true);
    expect(isValidHostPattern('https://*.example.com/*')).toBe(true);
    expect(isValidHostPattern('http://*/*')).toBe(true);
    expect(isValidHostPattern('ftp://')).toBe(false);
  });

  it('validates DNR ruleset JSON buffers', () => {
    const valid = Buffer.from(
      JSON.stringify([{ id: 1, priority: 1, action: { type: 'block' }, condition: { urlFilter: 'ads' } }])
    );
    expect(validateDnrRulesetBuffer(valid, 'ads_core_static').ok).toBe(true);

    const dup = Buffer.from(
      JSON.stringify([
        { id: 1, action: { type: 'block' }, condition: {} },
        { id: 1, action: { type: 'allow' }, condition: {} },
      ])
    );
    expect(validateDnrRulesetBuffer(dup, 'ads_core_static').ok).toBe(false);
  });
});

describe('ZIP archive validation', () => {
  it('accepts a clean production ZIP with root manifest and valid PNG icons', () => {
    const dir = makeTempDir();
    const zipPath = writeSampleValidZip(dir);
    const res = validateExtensionZip(zipPath, { expectedVersion: '1.0.1', checkRuntimeAssets: false });
    expect(res.ok).toBe(true);
    expect(res.entryCount).toBe(6);
  });

  it('rejects wrapper folders, _metadata, .pem keys, traversal, and wrong icon dimensions', () => {
    const dir = makeTempDir();
    const nestedZip = join(dir, 'nested.zip');
    writeFileSync(
      nestedZip,
      createStoredZip({ 'chrome-mv3/manifest.json': JSON.stringify(makeValidManifest()) })
    );
    expect(validateExtensionZip(nestedZip).errors.some((e) => e.includes('root-level'))).toBe(true);

    const dirtyZip = writeSampleValidZip(dir, {
      '_metadata/generated_indexed_rulesets/_ruleset1': 'bad',
      'private.pem': 'bad',
      '../escape.js': 'bad',
      'icon/128.png': makeFakePng(64, 64),
    });
    const res = validateExtensionZip(dirtyZip, { expectedVersion: '1.0.1' });
    expect(res.ok).toBe(false);
    expect(res.errors.some((e) => e.includes('_metadata'))).toBe(true);
    expect(res.errors.some((e) => e.includes('.pem'))).toBe(true);
    expect(res.errors.some((e) => e.includes('path traversal'))).toBe(true);
    expect(res.errors.some((e) => e.includes('64x64'))).toBe(true);
  });

  it('rejects missing files referenced by manifest.json', () => {
    const dir = makeTempDir();
    const zipPath = join(dir, 'missing.zip');
    writeFileSync(
      zipPath,
      createStoredZip({
        'manifest.json': JSON.stringify(makeValidManifest()),
        'background.js': 'ok',
        'icon/16.png': makeFakePng(16, 16),
        'icon/128.png': makeFakePng(128, 128),
      })
    );
    const res = validateExtensionZip(zipPath);
    expect(res.ok).toBe(false);
    expect(res.errors.some((e) => e.includes('popup.html'))).toBe(true);
    expect(res.errors.some((e) => e.includes('redirects/*'))).toBe(true);
  });
});

describe('version verification', () => {
  it('passes when tag, package.json, and manifest.json match', () => {
    const res = verifyReleaseVersion({
      tag: 'v1.0.1',
      packageVersion: '1.0.1',
      manifestVersion: '1.0.1',
      appConfigFallbackVersion: '1.0.1',
    });
    expect(res.ok).toBe(true);
    expect(res.version).toBe('1.0.1');
    expect(res.warnings).toEqual([]);
  });

  it('rejects mismatches and prerelease tags, and warns on fallback drift', () => {
    expect(
      verifyReleaseVersion({ tag: 'v1.0.2-beta.1', packageVersion: '1.0.2', manifestVersion: '1.0.2' }).ok
    ).toBe(false);

    const mismatch = verifyReleaseVersion({
      tag: 'v1.0.2',
      packageVersion: '1.0.1',
      manifestVersion: '1.0.1',
      appConfigFallbackVersion: '1.0.0',
    });
    expect(mismatch.ok).toBe(false);
    expect(mismatch.errors.length).toBe(2);
    expect(mismatch.warnings.length).toBe(1);
  });
});

describe('lint checks', () => {
  it('detects eval, innerHTML, MV2 executeScript, and secret patterns', () => {
    const dir = makeTempDir();
    mkdirSync(join(dir, 'src'), { recursive: true });
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'test', version: '1.0.0' }));
    const fakeSecret = 'GOCSPX-' + 'ABCDEFGHIJKLMN12345';
    writeFileSync(
      join(dir, 'src', 'bad.ts'),
      `const s = "${fakeSecret}";\neval("1");\nel.innerHTML = "x";\nchrome.tabs.executeScript(1, {});\n`
    );
    const res = runLint({ rootDir: dir });
    expect(res.ok).toBe(false);
    expect(res.errors.some((e) => e.includes('google-oauth-client-secret'))).toBe(true);
    expect(res.errors.some((e) => e.includes('no-eval'))).toBe(true);
    expect(res.errors.some((e) => e.includes('no-inner-html'))).toBe(true);
    expect(res.errors.some((e) => e.includes('no-mv2-execute-script'))).toBe(true);
  });
});

describe('Chrome Web Store API v2 publisher', () => {
  const VALID_ITEM_ID = 'abcdefghijklmnopabcdefghijklmnop';
  const VALID_PUB_ID = '12345678-1234-1234-1234-1234567890ab';

  function writeCwsReadyZip(dir: string) {
    return writeSampleValidZip(dir, {
      'scriptlets.js': '',
      'youtube.js': '',
      'picker.js': '',
      'cosmetic/ads-core.json': '{}',
      'cosmetic/privacy-core.json': '{}',
      'cosmetic/peter-lowe.json': '{}',
      'cosmetic/annoyances-core.json': '{}',
    });
  }

  it('validates extension IDs and redacts secrets', () => {
    expect(validateItemId(VALID_ITEM_ID)).toBe(VALID_ITEM_ID);
    expect(() => validateItemId('not-valid')).toThrow();
    expect(redactSecrets('token=supersecret123 failed', ['supersecret123'])).toBe(
      'token=[REDACTED] failed'
    );
  });

  it('runs dry-run without calling fetch', async () => {
    const dir = makeTempDir();
    const zipPath = writeCwsReadyZip(dir);
    const fetchSpy = vi.fn();
    const res = await executeCwsOperation({
      mode: 'dry-run',
      zipPath,
      expectedVersion: '1.0.1',
      env: {},
      fetchImpl: fetchSpy,
      log: () => {},
    });
    expect(res.ok).toBe(true);
    expect(res.dryRun).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('refuses mutating operations without explicit confirm and aborts on SHA-256 mismatch', async () => {
    const dir = makeTempDir();
    const zipPath = writeCwsReadyZip(dir);
    await expect(
      executeCwsOperation({
        mode: 'upload-only',
        zipPath,
        confirm: false,
        env: { CWS_PUBLISHER_ID: VALID_PUB_ID, CWS_ITEM_ID: VALID_ITEM_ID, CWS_ACCESS_TOKEN: 'tok123456' },
        log: () => {},
      })
    ).rejects.toThrow(/without explicit confirmation/);

    await expect(
      executeCwsOperation({
        mode: 'dry-run',
        zipPath,
        expectedSha256: '0'.repeat(64),
        log: () => {},
      })
    ).rejects.toThrow(/SHA-256 mismatch/);
  });

  it('polls async upload and stops before publish in upload-only mode', async () => {
    const dir = makeTempDir();
    const zipPath = writeCwsReadyZip(dir);
    const expectedSha256 = sha256File(zipPath);
    const calls: string[] = [];
    const fetchMock = vi.fn(async (url: string) => {
      calls.push(url);
      if (url.endsWith(':upload')) {
        return new Response(JSON.stringify({ uploadState: 'IN_PROGRESS' }), { status: 200 });
      }
      if (url.endsWith(':fetchStatus')) {
        return new Response(JSON.stringify({ lastAsyncUploadState: 'SUCCEEDED' }), { status: 200 });
      }
      return new Response('{}', { status: 500 });
    });

    const res = await executeCwsOperation({
      mode: 'upload-only',
      zipPath,
      expectedVersion: '1.0.1',
      expectedSha256,
      confirm: true,
      env: { CWS_PUBLISHER_ID: VALID_PUB_ID, CWS_ITEM_ID: VALID_ITEM_ID, CWS_ACCESS_TOKEN: 'short-lived-token' },
      fetchImpl: fetchMock,
      sleepImpl: async () => {},
      log: () => {},
    });

    expect(res.ok).toBe(true);
    expect(res.published).toBe(false);
    expect(calls.length).toBe(2);
    expect(calls[0]).toContain('/upload/v2/publishers/');
    expect(calls[1]).toContain(':fetchStatus');
  });

  it('publishes with deployInfos and skipReview=false when explicitly approved', async () => {
    const dir = makeTempDir();
    const zipPath = writeCwsReadyZip(dir);
    let publishBody: Record<string, unknown> | null = null;
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === 'https://oauth2.googleapis.com/token') {
        return new Response(JSON.stringify({ access_token: 'minted-access-token' }), { status: 200 });
      }
      if (url.endsWith(':upload')) {
        return new Response(JSON.stringify({ uploadState: 'SUCCEEDED', crxVersion: '1.0.1' }), { status: 200 });
      }
      if (url.endsWith(':publish')) {
        publishBody = JSON.parse(String(init?.body ?? '{}'));
        return new Response(JSON.stringify({ state: 'PENDING_REVIEW' }), { status: 200 });
      }
      return new Response('{}', { status: 404 });
    });

    const res = await executeCwsOperation({
      mode: 'publish',
      zipPath,
      expectedVersion: '1.0.1',
      deployPercentage: 25,
      confirm: true,
      env: {
        CWS_PUBLISHER_ID: VALID_PUB_ID,
        CWS_ITEM_ID: VALID_ITEM_ID,
        CWS_CLIENT_ID: 'client-id',
        CWS_CLIENT_SECRET: 'client-secret-value',
        CWS_REFRESH_TOKEN: 'refresh-token-value',
      },
      fetchImpl: fetchMock,
      log: () => {},
    });

    expect(res.ok).toBe(true);
    expect(res.published).toBe(true);
    expect(publishBody).toEqual({
      publishType: 'DEFAULT_PUBLISH',
      skipReview: false,
      deployInfos: [{ deployPercentage: 25 }],
    });
  });

  it('supports cancel, set-percentage, and rollback validation calls', async () => {
    const called: { url: string; body: unknown }[] = [];
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      called.push({ url, body: init?.body ? JSON.parse(String(init.body)) : null });
      return new Response('{}', { status: 200 });
    });
    const env = {
      CWS_PUBLISHER_ID: VALID_PUB_ID,
      CWS_ITEM_ID: VALID_ITEM_ID,
      CWS_ACCESS_TOKEN: 'short-lived-token',
    };

    await executeCwsOperation({ mode: 'cancel', confirm: true, env, fetchImpl: fetchMock, log: () => {} });
    await executeCwsOperation({
      mode: 'set-percentage',
      deployPercentage: 50,
      confirm: true,
      env,
      fetchImpl: fetchMock,
      log: () => {},
    });
    await executeCwsOperation({
      mode: 'rollback',
      targetCrxVersion: '1.0.0',
      newVersion: '1.0.2',
      rollbackReason: 'Regression in popup rendering',
      validateOnly: true,
      confirm: true,
      env,
      fetchImpl: fetchMock,
      log: () => {},
    });

    expect(called[0]?.url).toContain(':cancelSubmission');
    expect(called[1]?.url).toContain(':setPublishedDeployPercentage');
    expect(called[1]?.body).toEqual({ deployPercentage: 50 });
    expect(called[2]?.url).toContain(':rollback');
    expect(called[2]?.body).toEqual({
      targetCrxVersion: '1.0.0',
      newVersion: '1.0.2',
      rollbackReason: 'Regression in popup rendering',
      validateOnly: true,
    });
  });
});

describe('release notes generator', () => {
  it('renders integrity, permissions, ruleset counts, and checklist', () => {
    const md = buildReleaseNotesMarkdown(
      {
        zipFile: 'adfree-adblock-1.0.1-chrome.zip',
        zipSizeBytes: 2_673_318,
        sha256: 'abc123',
        gitSha: 'deadbeef',
        version: '1.0.1',
        manifestVersion: 3,
        minimumChromeVersion: '105',
        entryCount: 80,
        enabledStaticRules: 29000,
        permissions: ['declarativeNetRequest', 'storage'],
        rulesetCounts: { ads_core_static: { count: 16000, enabled: true } },
        cwsChecklist: ['Verify item ID'],
      },
      'v1.0.1'
    );
    expect(md).toContain('## Release v1.0.1');
    expect(md).toContain('adfree-adblock-1.0.1-chrome.zip');
    expect(md).toContain('abc123');
    expect(md).toContain('`declarativeNetRequest`');
    expect(md).toContain('blob/v1.0.1/docs/RELEASE.md');
  });
});
