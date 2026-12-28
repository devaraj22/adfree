import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isValidChromeVersion, validateExtensionZip } from './validate-extension.mjs';
import { sha256File } from './zip-utils.mjs';

const OAUTH_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const CWS_API_BASE = 'https://chromewebstore.googleapis.com';
const REQUEST_TIMEOUT_MS = 60_000;
const UPLOAD_POLL_INTERVAL_MS = 5_000;
const UPLOAD_POLL_MAX_ATTEMPTS = 24;

const VALID_MODES = new Set([
  'dry-run',
  'upload-only',
  'stage',
  'publish',
  'status',
  'cancel',
  'rollback',
  'set-percentage',
]);

export function redactSecrets(message, secrets = []) {
  let sanitized = String(message ?? '');
  for (const secret of secrets) {
    if (typeof secret === 'string' && secret.length >= 6) {
      sanitized = sanitized.split(secret).join('[REDACTED]');
    }
  }
  return sanitized;
}

export function validatePublisherId(publisherId) {
  if (typeof publisherId !== 'string' || !/^[A-Za-z0-9._-]{1,128}$/.test(publisherId)) {
    throw new Error(
      'Invalid or missing CWS_PUBLISHER_ID. Find it under Account settings in the Chrome Web Store Developer Dashboard.'
    );
  }
  return publisherId;
}

export function validateItemId(itemId) {
  if (typeof itemId !== 'string' || !/^[a-p]{32}$/.test(itemId)) {
    throw new Error(
      'Invalid or missing CWS_ITEM_ID. Expected a 32-character lowercase Chrome extension ID (letters a-p).'
    );
  }
  return itemId;
}

export function validateDeployPercentage(rawValue) {
  if (rawValue === undefined || rawValue === null || String(rawValue).trim() === '') {
    return undefined;
  }
  const num = Number(rawValue);
  if (!Number.isInteger(num) || num < 1 || num > 100) {
    throw new Error(
      `Invalid deploy percentage "${rawValue}". Expected an integer between 1 and 100.`
    );
  }
  return num;
}

export function readAuthConfigFromEnv(env = process.env) {
  const accessToken = env.CWS_ACCESS_TOKEN?.trim() || '';
  const clientId = env.CWS_CLIENT_ID?.trim() || '';
  const clientSecret = env.CWS_CLIENT_SECRET?.trim() || '';
  const refreshToken = env.CWS_REFRESH_TOKEN?.trim() || '';

  if (accessToken) {
    return { kind: 'access-token', accessToken, secrets: [accessToken] };
  }
  if (clientId && clientSecret && refreshToken) {
    return {
      kind: 'refresh-token',
      clientId,
      clientSecret,
      refreshToken,
      secrets: [clientSecret, refreshToken],
    };
  }
  return null;
}

async function fetchJsonSafe(url, init, { fetchImpl, secrets, label }) {
  const res = await fetchImpl(url, {
    ...init,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const text = await res.text();
  let json = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
  }
  if (!res.ok) {
    const apiMsg =
      json?.error?.message ?? json?.error_description ?? json?.error ?? text.slice(0, 300);
    throw new Error(
      redactSecrets(`${label} failed (HTTP ${res.status}): ${apiMsg}`, secrets)
    );
  }
  return json ?? {};
}

export async function obtainAccessToken(authConfig, { fetchImpl = fetch } = {}) {
  if (!authConfig) {
    throw new Error(
      'Missing Chrome Web Store credentials. Provide CWS_ACCESS_TOKEN (preferred, via WIF/OIDC) or all of CWS_CLIENT_ID, CWS_CLIENT_SECRET, and CWS_REFRESH_TOKEN.'
    );
  }
  if (authConfig.kind === 'access-token') {
    return authConfig.accessToken;
  }

  const body = new URLSearchParams({
    client_id: authConfig.clientId,
    client_secret: authConfig.clientSecret,
    refresh_token: authConfig.refreshToken,
    grant_type: 'refresh_token',
  });

  const data = await fetchJsonSafe(
    OAUTH_TOKEN_URL,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    },
    { fetchImpl, secrets: authConfig.secrets, label: 'OAuth token exchange' }
  );

  if (typeof data.access_token !== 'string' || data.access_token.length === 0) {
    throw new Error('OAuth token exchange did not return an access_token.');
  }
  authConfig.secrets.push(data.access_token);
  return data.access_token;
}

/**
 * Execute a Chrome Web Store API v2 operation with strict preflight, approval, and secret-redaction guards.
 */
export async function executeCwsOperation({
  mode = 'dry-run',
  zipPath,
  expectedVersion,
  expectedSha256,
  deployPercentage,
  targetCrxVersion,
  newVersion,
  rollbackReason,
  validateOnly = false,
  confirm = false,
  env = process.env,
  fetchImpl = fetch,
  sleepImpl = (ms) => new Promise((r) => setTimeout(r, ms)),
  log = console.log,
}) {
  if (!VALID_MODES.has(mode)) {
    throw new Error(
      `Invalid mode "${mode}". Allowed: ${[...VALID_MODES].join(', ')}.`
    );
  }

  const parsedDeployPct = validateDeployPercentage(deployPercentage);
  const authConfig = readAuthConfigFromEnv(env);
  const publisherIdRaw = env.CWS_PUBLISHER_ID?.trim() ?? '';
  const itemIdRaw = env.CWS_ITEM_ID?.trim() ?? '';

  const needsZip =
    mode === 'dry-run' || mode === 'upload-only' || mode === 'stage' || mode === 'publish';

  let zipInfo = null;
  if (needsZip) {
    if (!zipPath) {
      throw new Error(`--zip <path> is required for mode "${mode}".`);
    }
    const resolvedZip = resolve(zipPath);
    const validation = validateExtensionZip(resolvedZip, {
      expectedVersion,
      checkRuntimeAssets: true,
    });
    if (!validation.ok) {
      throw new Error(
        `Refusing CWS operation; ZIP validation failed:\n- ${validation.errors.join('\n- ')}`
      );
    }
    const actualSha256 = sha256File(resolvedZip);
    if (expectedSha256 && actualSha256.toLowerCase() !== expectedSha256.trim().toLowerCase()) {
      throw new Error(
        `ZIP SHA-256 mismatch! Expected ${expectedSha256}, computed ${actualSha256}.`
      );
    }
    zipInfo = {
      path: resolvedZip,
      version: validation.manifest.version,
      name: validation.manifest.name,
      sha256: actualSha256,
      sizeBytes: validation.sizeBytes,
    };
  }

  if (mode === 'dry-run') {
    const authStatus = authConfig ? authConfig.kind : 'missing';
    log('Chrome Web Store API v2 DRY RUN (no network calls made).');
    if (zipInfo) {
      log(`  ZIP:            ${zipInfo.path}`);
      log(`  Version:        ${zipInfo.version}`);
      log(`  Size:           ${zipInfo.sizeBytes} bytes`);
      log(`  SHA-256:        ${zipInfo.sha256}`);
    }
    log(`  Auth configured:${authStatus}`);
    log(`  Publisher ID:   ${publisherIdRaw ? 'present' : 'missing'}`);
    log(`  Item ID:        ${itemIdRaw ? 'present' : 'missing'}`);
    log(`  Upload endpoint:POST ${CWS_API_BASE}/upload/v2/publishers/{publisherId}/items/{itemId}:upload`);
    log(`  Status endpoint:GET  ${CWS_API_BASE}/v2/publishers/{publisherId}/items/{itemId}:fetchStatus`);
    log(`  Publish endpoint:POST ${CWS_API_BASE}/v2/publishers/{publisherId}/items/{itemId}:publish`);
    return { ok: true, mode, dryRun: true, zipInfo, authConfigured: authStatus !== 'missing' };
  }

  // Validate IDs and credentials for live API modes
  const publisherId = validatePublisherId(publisherIdRaw);
  const itemId = validateItemId(itemIdRaw);
  const itemResource = `publishers/${publisherId}/items/${itemId}`;

  const isMutating = mode !== 'status';
  if (isMutating && !confirm) {
    throw new Error(
      `Refusing mutating Chrome Web Store operation "${mode}" without explicit confirmation (set CWS_CONFIRM_UPLOAD=true or pass --confirm).`
    );
  }

  const accessToken = await obtainAccessToken(authConfig, { fetchImpl });
  const secrets = authConfig?.secrets ?? [accessToken];
  const authHeader = { Authorization: `Bearer ${accessToken}` };

  if (mode === 'status') {
    const status = await fetchJsonSafe(
      `${CWS_API_BASE}/v2/${itemResource}:fetchStatus`,
      { method: 'GET', headers: authHeader },
      { fetchImpl, secrets, label: 'CWS fetchStatus' }
    );
    log(`Fetched CWS status for item ${itemId}.`);
    return { ok: true, mode, status };
  }

  if (mode === 'cancel') {
    await fetchJsonSafe(
      `${CWS_API_BASE}/v2/${itemResource}:cancelSubmission`,
      { method: 'POST', headers: { ...authHeader, 'Content-Length': '0' } },
      { fetchImpl, secrets, label: 'CWS cancelSubmission' }
    );
    log(`Canceled pending CWS submission for item ${itemId}.`);
    return { ok: true, mode };
  }

  if (mode === 'set-percentage') {
    if (parsedDeployPct === undefined) {
      throw new Error('--deploy-percentage (1..100) is required for set-percentage mode.');
    }
    await fetchJsonSafe(
      `${CWS_API_BASE}/v2/${itemResource}:setPublishedDeployPercentage`,
      {
        method: 'POST',
        headers: { ...authHeader, 'Content-Type': 'application/json' },
        body: JSON.stringify({ deployPercentage: parsedDeployPct }),
      },
      { fetchImpl, secrets, label: 'CWS setPublishedDeployPercentage' }
    );
    log(`Updated published deploy percentage to ${parsedDeployPct}% for item ${itemId}.`);
    return { ok: true, mode, deployPercentage: parsedDeployPct };
  }

  if (mode === 'rollback') {
    if (!targetCrxVersion || !isValidChromeVersion(targetCrxVersion)) {
      throw new Error('--target-crx-version must be a valid Chrome version (e.g. 1.0.0).');
    }
    if (!newVersion || !isValidChromeVersion(newVersion)) {
      throw new Error(
        '--new-version must be a valid Chrome version strictly higher than the current published version (e.g. 1.0.2).'
      );
    }
    if (!rollbackReason || rollbackReason.trim().length === 0) {
      throw new Error('--rollback-reason is required for auditing and dashboard visibility.');
    }
    await fetchJsonSafe(
      `${CWS_API_BASE}/v2/${itemResource}:rollback`,
      {
        method: 'POST',
        headers: { ...authHeader, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetCrxVersion: targetCrxVersion.trim(),
          newVersion: newVersion.trim(),
          rollbackReason: rollbackReason.trim(),
          validateOnly: Boolean(validateOnly),
        }),
      },
      { fetchImpl, secrets, label: 'CWS rollback' }
    );
    log(
      `Rollback ${validateOnly ? 'validation ' : ''}succeeded (${targetCrxVersion} -> ${newVersion}) for item ${itemId}.`
    );
    return { ok: true, mode, targetCrxVersion, newVersion, validateOnly: Boolean(validateOnly) };
  }

  // upload-only | stage | publish
  const zipBytes = readFileSync(zipInfo.path);
  log(`Uploading ${zipInfo.path} (v${zipInfo.version}, ${zipBytes.length} bytes) to CWS API v2...`);
  const uploadRes = await fetchJsonSafe(
    `${CWS_API_BASE}/upload/v2/${itemResource}:upload`,
    {
      method: 'POST',
      headers: {
        ...authHeader,
        'Content-Type': 'application/zip',
      },
      body: zipBytes,
    },
    { fetchImpl, secrets, label: 'CWS upload' }
  );

  let uploadState = uploadRes.uploadState ?? 'UPLOAD_STATE_UNSPECIFIED';
  let uploadedVersion = uploadRes.crxVersion;

  if (uploadState === 'IN_PROGRESS') {
    for (let attempt = 1; attempt <= UPLOAD_POLL_MAX_ATTEMPTS; attempt++) {
      await sleepImpl(UPLOAD_POLL_INTERVAL_MS);
      const status = await fetchJsonSafe(
        `${CWS_API_BASE}/v2/${itemResource}:fetchStatus`,
        { method: 'GET', headers: authHeader },
        { fetchImpl, secrets, label: 'CWS fetchStatus (poll)' }
      );
      uploadState = status.lastAsyncUploadState ?? uploadState;
      log(`  Upload poll ${attempt}/${UPLOAD_POLL_MAX_ATTEMPTS}: ${uploadState}`);
      if (uploadState === 'SUCCEEDED' || uploadState === 'FAILED') {
        break;
      }
    }
  }

  if (uploadState !== 'SUCCEEDED') {
    throw new Error(`Chrome Web Store upload did not succeed (state: ${uploadState}).`);
  }

  if (uploadedVersion && uploadedVersion !== zipInfo.version) {
    throw new Error(
      `Chrome Web Store reported uploaded crxVersion "${uploadedVersion}", expected "${zipInfo.version}". Aborting publish.`
    );
  }

  log(`Upload succeeded for item ${itemId} (v${uploadedVersion ?? zipInfo.version}).`);

  if (mode === 'upload-only') {
    log('Stopping after upload (upload-only mode). Review and submit in Developer Dashboard.');
    return { ok: true, mode, uploadState, zipInfo, published: false };
  }

  const publishPayload = {
    publishType: mode === 'stage' ? 'STAGED_PUBLISH' : 'DEFAULT_PUBLISH',
    skipReview: false, // Never bypass Chrome Web Store review
    ...(parsedDeployPct !== undefined
      ? { deployInfos: [{ deployPercentage: parsedDeployPct }] }
      : {}),
  };

  const publishRes = await fetchJsonSafe(
    `${CWS_API_BASE}/v2/${itemResource}:publish`,
    {
      method: 'POST',
      headers: { ...authHeader, 'Content-Type': 'application/json' },
      body: JSON.stringify(publishPayload),
    },
    { fetchImpl, secrets, label: 'CWS publish' }
  );

  log(
    `CWS publish submitted (publishType=${publishPayload.publishType}${
      parsedDeployPct !== undefined ? `, deployPercentage=${parsedDeployPct}%` : ''
    }).`
  );
  return { ok: true, mode, uploadState, zipInfo, published: true, publishResponse: publishRes };
}

function parseCliArgs(argv) {
  const opts = {
    mode: 'dry-run',
    zipPath: undefined,
    expectedVersion: undefined,
    expectedSha256: undefined,
    deployPercentage: undefined,
    targetCrxVersion: undefined,
    newVersion: undefined,
    rollbackReason: undefined,
    validateOnly: false,
    confirm: process.env.CWS_CONFIRM_UPLOAD === 'true',
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--mode') opts.mode = argv[++i] ?? '';
    else if (arg === '--zip') opts.zipPath = argv[++i];
    else if (arg === '--expected-version') opts.expectedVersion = argv[++i];
    else if (arg === '--expected-sha256') opts.expectedSha256 = argv[++i];
    else if (arg === '--deploy-percentage') opts.deployPercentage = argv[++i];
    else if (arg === '--target-crx-version') opts.targetCrxVersion = argv[++i];
    else if (arg === '--new-version') opts.newVersion = argv[++i];
    else if (arg === '--rollback-reason') opts.rollbackReason = argv[++i];
    else if (arg === '--validate-only') opts.validateOnly = true;
    else if (arg === '--confirm') opts.confirm = true;
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return opts;
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  await executeCwsOperation(opts);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((err) => {
    console.error(`ERROR: ${err instanceof Error ? err.message : err}`);
    process.exit(1);
  });
}
