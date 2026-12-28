import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, posix, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { extractZipEntry, readZipEntries } from './zip-utils.mjs';

const DEFAULT_MAX_ZIP_BYTES = 128 * 1024 * 1024; // Conservative 128 MiB cap
const WARN_ZIP_BYTES = 50 * 1024 * 1024;
const CHROME_GUARANTEED_STATIC_RULES = 30000;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// Official Chrome Manifest V3 permission names (excludes enterprise-only webRequestBlocking)
const ALLOWED_MV3_PERMISSIONS = new Set([
  'activeTab',
  'alarms',
  'audio',
  'background',
  'bookmarks',
  'browsingData',
  'certificateProvider',
  'clipboardRead',
  'clipboardWrite',
  'contentSettings',
  'contextMenus',
  'cookies',
  'debugger',
  'declarativeContent',
  'declarativeNetRequest',
  'declarativeNetRequestFeedback',
  'declarativeNetRequestWithHostAccess',
  'desktopCapture',
  'dns',
  'documentScan',
  'downloads',
  'downloads.open',
  'downloads.ui',
  'enterprise.deviceAttributes',
  'enterprise.hardwarePlatform',
  'enterprise.networkingAttributes',
  'enterprise.platformKeys',
  'favicon',
  'fileBrowserHandler',
  'fileSystemProvider',
  'fontSettings',
  'gcm',
  'geolocation',
  'history',
  'identity',
  'identity.email',
  'idle',
  'loginState',
  'management',
  'nativeMessaging',
  'notifications',
  'offscreen',
  'pageCapture',
  'platformKeys',
  'power',
  'printerProvider',
  'printing',
  'printingMetrics',
  'privacy',
  'processes',
  'proxy',
  'readingList',
  'scripting',
  'search',
  'sessions',
  'sidePanel',
  'storage',
  'system.cpu',
  'system.display',
  'system.memory',
  'system.storage',
  'tabCapture',
  'tabGroups',
  'tabs',
  'topSites',
  'tts',
  'ttsEngine',
  'unlimitedStorage',
  'userScripts',
  'vpnProvider',
  'wallpaper',
  'webAuthenticationProxy',
  'webNavigation',
  'webRequest',
  'webRequestAuthProvider',
]);

const VALID_DNR_ACTION_TYPES = new Set([
  'block',
  'redirect',
  'allow',
  'upgradeScheme',
  'modifyHeaders',
  'allowAllRequests',
]);

const FORBIDDEN_BUNDLE_PATTERNS = [
  { regex: /(^|\/)_metadata(\/|$)/, reason: 'Chrome-generated _metadata directory must not be packaged.' },
  { regex: /(^|\/)\.env($|\.)/, reason: 'Environment file (.env) must not be packaged.' },
  { regex: /\.pem$/i, reason: 'Private key / certificate (.pem) must not be packaged.' },
  { regex: /\.key$/i, reason: 'Private key (.key) must not be packaged.' },
  { regex: /\.crx$/i, reason: 'Signed CRX archive (.crx) must not be nested in package.' },
  { regex: /\.map$/i, reason: 'Source map (.map) should not be shipped in production bundle.' },
  { regex: /(^|\/)node_modules(\/|$)/, reason: 'node_modules must not be packaged.' },
  { regex: /(^|\/)\.git(\/|$)/, reason: '.git metadata must not be packaged.' },
  { regex: /\.(ts|tsx)$/i, reason: 'Uncompiled TypeScript source file must not be packaged.' },
];

const EXTENSION_RUNTIME_SCRIPTS = ['scriptlets.js', 'youtube.js', 'picker.js'];

/**
 * Chrome extension version: 1 to 4 dot-separated integers 0..65535, no leading zeros except "0",
 * and not all zeros.
 * @param {unknown} version
 * @returns {boolean}
 */
export function isValidChromeVersion(version) {
  if (typeof version !== 'string' || version.length === 0) return false;
  const parts = version.split('.');
  if (parts.length < 1 || parts.length > 4) return false;
  let allZero = true;
  for (const part of parts) {
    if (!/^(0|[1-9]\d{0,4})$/.test(part)) return false;
    const num = Number(part);
    if (num < 0 || num > 65535) return false;
    if (num > 0) allZero = false;
  }
  return !allZero;
}

/**
 * Validate a Chrome match pattern used in host_permissions, content_scripts, or web_accessible_resources.
 * @param {unknown} pattern
 * @returns {boolean}
 */
export function isValidHostPattern(pattern) {
  if (typeof pattern !== 'string' || pattern.length === 0) return false;
  if (pattern === '<all_urls>') return true;
  return /^(http|https|file|ftp|ws|wss|\*):\/\/(\*|(?:\*\.)?[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*)?\/.*$/.test(
    pattern
  );
}

/**
 * Parse PNG width and height from the IHDR chunk.
 * @param {Buffer} buf
 * @returns {{ width: number, height: number } | null}
 */
export function readPngDimensions(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 24) return null;
  if (!buf.subarray(0, 8).equals(PNG_SIGNATURE)) return null;
  const chunkType = buf.subarray(12, 16).toString('ascii');
  if (chunkType !== 'IHDR') return null;
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

function normalizeRelativeAssetPath(rawPath) {
  if (typeof rawPath !== 'string') return null;
  const cleaned = rawPath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!cleaned || cleaned.includes('\0')) return null;
  const normalized = posix.normalize(cleaned);
  if (normalized === '.' || normalized === '..' || normalized.startsWith('../')) {
    return null;
  }
  return normalized;
}

function globToRegex(pattern) {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`^${escaped}$`);
}

function isRemoteUrl(value) {
  return typeof value === 'string' && /^(https?:)?\/\//i.test(value.trim());
}

/**
 * Validate manifest.json structure, MV3 compliance, permissions, host patterns, and metadata limits.
 * @param {unknown} manifest
 * @param {{ expectedVersion?: string }} [options]
 */
export function validateManifestObject(manifest, { expectedVersion } = {}) {
  const errors = [];
  const warnings = [];
  const referencedFiles = [];
  const referencedGlobs = [];
  const iconExpectations = [];
  const staticRulesets = [];

  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    return {
      ok: false,
      errors: ['manifest.json must be a JSON object.'],
      warnings,
      referencedFiles,
      referencedGlobs,
      iconExpectations,
      staticRulesets,
    };
  }

  const m = /** @type {Record<string, any>} */ (manifest);

  // Required MV3 core fields
  if (m.manifest_version !== 3) {
    errors.push(`manifest_version must be 3 (received ${JSON.stringify(m.manifest_version)}).`);
  }

  if (typeof m.name !== 'string' || m.name.trim().length === 0) {
    errors.push('manifest.name is required and must be a non-empty string.');
  } else {
    if (m.name.length > 75) {
      errors.push(`manifest.name exceeds Chrome Web Store limit of 75 characters (${m.name.length}).`);
    } else if (m.name.length > 45) {
      warnings.push(`manifest.name is ${m.name.length} characters (CWS recommends <= 45 characters).`);
    }
  }

  if (m.description !== undefined) {
    if (typeof m.description !== 'string') {
      errors.push('manifest.description must be a string.');
    } else if (m.description.length > 132) {
      errors.push(
        `manifest.description exceeds Chrome Web Store limit of 132 characters (${m.description.length}).`
      );
    }
  }

  if (!isValidChromeVersion(m.version)) {
    errors.push(
      `manifest.version "${m.version}" is invalid for Chrome Web Store (expected 1-4 dot-separated integers 0..65535 without leading zeros).`
    );
  }
  if (expectedVersion !== undefined && m.version !== expectedVersion) {
    errors.push(
      `manifest.version "${m.version}" does not match expected version "${expectedVersion}".`
    );
  }

  if (m.minimum_chrome_version !== undefined) {
    const major = Number(String(m.minimum_chrome_version).split('.')[0]);
    if (!Number.isInteger(major) || major < 88) {
      errors.push(
        `minimum_chrome_version "${m.minimum_chrome_version}" is invalid for Manifest V3 (must be >= 88).`
      );
    }
  }

  if (m.key !== undefined) {
    warnings.push(
      'manifest.json contains a "key" field. Ensure no private key is committed and confirm Chrome Web Store ID preservation before uploading.'
    );
  }

  // Reject MV2-only top-level keys
  for (const mv2Key of ['browser_action', 'page_action', 'app', 'user_scripts']) {
    if (mv2Key in m) {
      errors.push(`Manifest V2 key "${mv2Key}" is not allowed in Manifest V3.`);
    }
  }

  // Background service worker (MV3)
  if (m.background !== undefined) {
    if (!m.background || typeof m.background !== 'object' || Array.isArray(m.background)) {
      errors.push('manifest.background must be an object.');
    } else {
      for (const mv2BgKey of ['scripts', 'page', 'persistent']) {
        if (mv2BgKey in m.background) {
          errors.push(`Manifest V2 key "background.${mv2BgKey}" is not allowed in Manifest V3.`);
        }
      }
      if (m.background.service_worker !== undefined) {
        if (isRemoteUrl(m.background.service_worker)) {
          errors.push('background.service_worker must be a local extension file, not a remote URL.');
        } else {
          const sw = normalizeRelativeAssetPath(m.background.service_worker);
          if (!sw) {
            errors.push(`Invalid background.service_worker path: ${JSON.stringify(m.background.service_worker)}.`);
          } else {
            referencedFiles.push({ path: sw, field: 'background.service_worker' });
          }
        }
      }
    }
  }

  // Content Security Policy (MV3 requires object)
  if (m.content_security_policy !== undefined) {
    if (typeof m.content_security_policy === 'string') {
      errors.push(
        'Manifest V3 content_security_policy must be an object ({ extension_pages, sandbox }), not a string.'
      );
    } else if (m.content_security_policy && typeof m.content_security_policy === 'object') {
      const extPages = m.content_security_policy.extension_pages;
      if (extPages !== undefined) {
        if (typeof extPages !== 'string') {
          errors.push('content_security_policy.extension_pages must be a string.');
        } else {
          if (/'unsafe-eval'/i.test(extPages)) {
            errors.push("content_security_policy.extension_pages must not contain 'unsafe-eval' in MV3.");
          }
          if (/https?:\/\//i.test(extPages)) {
            errors.push(
              'content_security_policy.extension_pages must not allow remote http/https origins in MV3.'
            );
          }
        }
      }
    }
  }

  // Permissions & host permissions
  const validatePermissionList = (field, list) => {
    if (list === undefined) return;
    if (!Array.isArray(list)) {
      errors.push(`manifest.${field} must be an array of strings.`);
      return;
    }
    const seen = new Set();
    for (const perm of list) {
      if (typeof perm !== 'string' || perm.trim().length === 0) {
        errors.push(`manifest.${field} contains an invalid non-string entry: ${JSON.stringify(perm)}.`);
        continue;
      }
      if (seen.has(perm)) {
        errors.push(`manifest.${field} contains duplicate permission "${perm}".`);
      }
      seen.add(perm);
      if (perm === 'webRequestBlocking') {
        errors.push(
          `Permission "webRequestBlocking" in ${field} is not allowed for public Manifest V3 Chrome Web Store extensions.`
        );
      } else if (!ALLOWED_MV3_PERMISSIONS.has(perm)) {
        errors.push(`Unknown or invalid MV3 permission "${perm}" in manifest.${field}.`);
      }
    }
  };

  validatePermissionList('permissions', m.permissions);
  validatePermissionList('optional_permissions', m.optional_permissions);

  const validateHostList = (field, list) => {
    if (list === undefined) return;
    if (!Array.isArray(list)) {
      errors.push(`manifest.${field} must be an array of match patterns.`);
      return;
    }
    const seen = new Set();
    for (const pat of list) {
      if (seen.has(pat)) {
        warnings.push(`manifest.${field} contains duplicate host pattern "${pat}".`);
      }
      seen.add(pat);
      if (!isValidHostPattern(pat)) {
        errors.push(`Invalid host match pattern "${pat}" in manifest.${field}.`);
      }
    }
  };

  validateHostList('host_permissions', m.host_permissions);
  validateHostList('optional_host_permissions', m.optional_host_permissions);

  // Icons
  const checkIconMap = (field, iconObj, require128) => {
    if (iconObj === undefined) {
      if (require128) warnings.push(`manifest.${field} is not defined; Chrome Web Store expects a 128x128 icon.`);
      return;
    }
    if (typeof iconObj === 'string') {
      const p = normalizeRelativeAssetPath(iconObj);
      if (!p) errors.push(`Invalid icon path in ${field}: ${JSON.stringify(iconObj)}.`);
      else referencedFiles.push({ path: p, field });
      return;
    }
    if (!iconObj || typeof iconObj !== 'object' || Array.isArray(iconObj)) {
      errors.push(`manifest.${field} must be an object mapping size to file path.`);
      return;
    }
    if (require128 && !('128' in iconObj)) {
      errors.push('manifest.icons must include a "128" (128x128 PNG) icon for the Chrome Web Store.');
    }
    for (const [sizeKey, rawPath] of Object.entries(iconObj)) {
      const size = Number(sizeKey);
      const p = normalizeRelativeAssetPath(rawPath);
      if (!Number.isInteger(size) || size <= 0) {
        errors.push(`Invalid icon size key "${sizeKey}" in manifest.${field}.`);
        continue;
      }
      if (!p) {
        errors.push(`Invalid icon path "${rawPath}" in manifest.${field}["${sizeKey}"].`);
        continue;
      }
      referencedFiles.push({ path: p, field: `${field}.${sizeKey}` });
      iconExpectations.push({ path: p, size, field: `${field}.${sizeKey}` });
    }
  };

  checkIconMap('icons', m.icons, true);

  // Action
  if (m.action !== undefined) {
    if (!m.action || typeof m.action !== 'object' || Array.isArray(m.action)) {
      errors.push('manifest.action must be an object.');
    } else {
      if (m.action.default_popup !== undefined) {
        const p = normalizeRelativeAssetPath(m.action.default_popup);
        if (!p) errors.push(`Invalid action.default_popup: ${JSON.stringify(m.action.default_popup)}.`);
        else referencedFiles.push({ path: p, field: 'action.default_popup' });
      }
      checkIconMap('action.default_icon', m.action.default_icon, false);
    }
  }

  // Options / DevTools / Side Panel / URL overrides
  if (m.options_ui?.page !== undefined) {
    const p = normalizeRelativeAssetPath(m.options_ui.page);
    if (!p) errors.push(`Invalid options_ui.page: ${JSON.stringify(m.options_ui.page)}.`);
    else referencedFiles.push({ path: p, field: 'options_ui.page' });
  }
  if (m.options_page !== undefined) {
    const p = normalizeRelativeAssetPath(m.options_page);
    if (!p) errors.push(`Invalid options_page: ${JSON.stringify(m.options_page)}.`);
    else referencedFiles.push({ path: p, field: 'options_page' });
  }
  if (m.devtools_page !== undefined) {
    const p = normalizeRelativeAssetPath(m.devtools_page);
    if (!p) errors.push(`Invalid devtools_page: ${JSON.stringify(m.devtools_page)}.`);
    else referencedFiles.push({ path: p, field: 'devtools_page' });
  }
  if (m.side_panel?.default_path !== undefined) {
    const p = normalizeRelativeAssetPath(m.side_panel.default_path);
    if (!p) errors.push(`Invalid side_panel.default_path: ${JSON.stringify(m.side_panel.default_path)}.`);
    else referencedFiles.push({ path: p, field: 'side_panel.default_path' });
  }
  if (m.chrome_url_overrides && typeof m.chrome_url_overrides === 'object') {
    for (const [key, val] of Object.entries(m.chrome_url_overrides)) {
      const p = normalizeRelativeAssetPath(val);
      if (!p) errors.push(`Invalid chrome_url_overrides.${key}: ${JSON.stringify(val)}.`);
      else referencedFiles.push({ path: p, field: `chrome_url_overrides.${key}` });
    }
  }

  // Content scripts
  if (m.content_scripts !== undefined) {
    if (!Array.isArray(m.content_scripts)) {
      errors.push('manifest.content_scripts must be an array.');
    } else {
      m.content_scripts.forEach((cs, idx) => {
        if (!Array.isArray(cs?.matches) || cs.matches.length === 0) {
          errors.push(`content_scripts[${idx}].matches must be a non-empty array.`);
        } else {
          for (const pat of cs.matches) {
            if (!isValidHostPattern(pat)) {
              errors.push(`Invalid match pattern "${pat}" in content_scripts[${idx}].matches.`);
            }
          }
        }
        for (const key of ['js', 'css']) {
          if (cs?.[key] === undefined) continue;
          if (!Array.isArray(cs[key])) {
            errors.push(`content_scripts[${idx}].${key} must be an array.`);
            continue;
          }
          for (const entry of cs[key]) {
            if (isRemoteUrl(entry)) {
              errors.push(`content_scripts[${idx}].${key} must not reference remote URL "${entry}".`);
              continue;
            }
            const p = normalizeRelativeAssetPath(entry);
            if (!p) errors.push(`Invalid path "${entry}" in content_scripts[${idx}].${key}.`);
            else referencedFiles.push({ path: p, field: `content_scripts[${idx}].${key}` });
          }
        }
      });
    }
  }

  // Declarative Net Request static rule resources
  if (m.declarative_net_request?.rule_resources !== undefined) {
    const resources = m.declarative_net_request.rule_resources;
    if (!Array.isArray(resources)) {
      errors.push('declarative_net_request.rule_resources must be an array.');
    } else {
      const seenIds = new Set();
      for (const [idx, res] of resources.entries()) {
        if (!res || typeof res !== 'object') {
          errors.push(`declarative_net_request.rule_resources[${idx}] must be an object.`);
          continue;
        }
        if (typeof res.id !== 'string' || res.id.length === 0) {
          errors.push(`rule_resources[${idx}].id must be a non-empty string.`);
        } else if (seenIds.has(res.id)) {
          errors.push(`Duplicate DNR ruleset id "${res.id}".`);
        } else {
          seenIds.add(res.id);
        }
        if (typeof res.enabled !== 'boolean') {
          errors.push(`rule_resources[${idx}].enabled must be a boolean.`);
        }
        const p = normalizeRelativeAssetPath(res.path);
        if (!p) {
          errors.push(`Invalid rule_resources[${idx}].path: ${JSON.stringify(res.path)}.`);
        } else {
          referencedFiles.push({ path: p, field: `declarative_net_request.rule_resources[${idx}].path` });
          staticRulesets.push({ id: res.id, enabled: res.enabled, path: p });
        }
      }
    }
  }

  // Web accessible resources (MV3 object array syntax)
  if (m.web_accessible_resources !== undefined) {
    if (!Array.isArray(m.web_accessible_resources)) {
      errors.push('manifest.web_accessible_resources must be an array.');
    } else {
      m.web_accessible_resources.forEach((war, idx) => {
        if (typeof war === 'string') {
          errors.push(
            `Manifest V2 string entry in web_accessible_resources[${idx}] is invalid in MV3; use { resources, matches }.`
          );
          return;
        }
        if (!Array.isArray(war?.resources) || war.resources.length === 0) {
          errors.push(`web_accessible_resources[${idx}].resources must be a non-empty array.`);
        } else {
          for (const res of war.resources) {
            const p = normalizeRelativeAssetPath(res);
            if (!p) {
              errors.push(`Invalid resource "${res}" in web_accessible_resources[${idx}].resources.`);
            } else if (p.includes('*')) {
              referencedGlobs.push({ pattern: p, field: `web_accessible_resources[${idx}].resources` });
            } else {
              referencedFiles.push({ path: p, field: `web_accessible_resources[${idx}].resources` });
            }
          }
        }
        if (!Array.isArray(war?.matches) || war.matches.length === 0) {
          if (!Array.isArray(war?.extension_ids) || war.extension_ids.length === 0) {
            errors.push(`web_accessible_resources[${idx}] must declare non-empty matches or extension_ids.`);
          }
        } else {
          for (const pat of war.matches) {
            if (!isValidHostPattern(pat)) {
              errors.push(`Invalid match pattern "${pat}" in web_accessible_resources[${idx}].matches.`);
            }
          }
        }
      });
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    referencedFiles,
    referencedGlobs,
    iconExpectations,
    staticRulesets,
  };
}

/**
 * Validate a parsed DNR static ruleset array.
 * @param {Buffer} rawJson
 * @param {string} rulesetId
 */
export function validateDnrRulesetBuffer(rawJson, rulesetId) {
  const errors = [];
  let rules;
  try {
    rules = JSON.parse(rawJson.toString('utf8'));
  } catch (err) {
    return {
      ok: false,
      ruleCount: 0,
      errors: [`DNR ruleset "${rulesetId}" is invalid JSON: ${err instanceof Error ? err.message : err}`],
    };
  }

  if (!Array.isArray(rules)) {
    return {
      ok: false,
      ruleCount: 0,
      errors: [`DNR ruleset "${rulesetId}" must be a JSON array.`],
    };
  }

  const seenIds = new Set();
  for (let i = 0; i < rules.length; i++) {
    const r = rules[i];
    if (!r || typeof r !== 'object') {
      errors.push(`DNR ruleset "${rulesetId}" rule[${i}] must be an object.`);
      break;
    }
    if (!Number.isInteger(r.id) || r.id < 1) {
      errors.push(`DNR ruleset "${rulesetId}" rule[${i}] has invalid id: ${JSON.stringify(r.id)}.`);
      break;
    }
    if (seenIds.has(r.id)) {
      errors.push(`DNR ruleset "${rulesetId}" contains duplicate rule id ${r.id}.`);
      break;
    }
    seenIds.add(r.id);

    if (r.priority !== undefined && (!Number.isInteger(r.priority) || r.priority < 1)) {
      errors.push(`DNR ruleset "${rulesetId}" rule id=${r.id} has invalid priority: ${JSON.stringify(r.priority)}.`);
      break;
    }
    if (!r.action || typeof r.action !== 'object' || !VALID_DNR_ACTION_TYPES.has(r.action.type)) {
      errors.push(
        `DNR ruleset "${rulesetId}" rule id=${r.id} has invalid action.type: ${JSON.stringify(r.action?.type)}.`
      );
      break;
    }
    if (!r.condition || typeof r.condition !== 'object' || Array.isArray(r.condition)) {
      errors.push(`DNR ruleset "${rulesetId}" rule id=${r.id} is missing a valid condition object.`);
      break;
    }
  }

  return {
    ok: errors.length === 0,
    ruleCount: rules.length,
    errors,
  };
}

function listDirRelativePosix(dirPath) {
  const out = [];
  const walk = (current) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = resolve(current, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile()) {
        out.push(relative(dirPath, full).split(sep).join('/'));
      }
    }
  };
  walk(dirPath);
  return out;
}

function checkForbiddenPaths(relPaths, errors) {
  for (const rel of relPaths) {
    for (const rule of FORBIDDEN_BUNDLE_PATTERNS) {
      if (rule.regex.test(rel)) {
        errors.push(`Forbidden file in bundle "${rel}": ${rule.reason}`);
        break;
      }
    }
  }
}

function loadExpectedCosmeticFiles(rootDir) {
  const subsPath = resolve(rootDir, 'src', 'config', 'subscriptions.json');
  if (!existsSync(subsPath)) return [];
  try {
    const subs = JSON.parse(readFileSync(subsPath, 'utf8'));
    if (!Array.isArray(subs)) return [];
    return subs
      .filter((s) => s.bucket === 'static' && typeof s.id === 'string')
      .map((s) => `cosmetic/${s.id}.json`);
  } catch {
    return [];
  }
}

/**
 * Validate an unpacked MV3 build directory (e.g. .output/chrome-mv3).
 * @param {string} dirPath
 * @param {{ expectedVersion?: string, checkRuntimeAssets?: boolean, rootDir?: string }} [options]
 */
export function validateExtensionDir(
  dirPath,
  { expectedVersion, checkRuntimeAssets = false, rootDir = process.cwd() } = {}
) {
  const errors = [];
  const warnings = [];
  const rulesetCounts = {};

  if (!existsSync(dirPath) || !statSync(dirPath).isDirectory()) {
    return { ok: false, errors: [`Extension build directory not found: ${dirPath}`], warnings, manifest: null, rulesetCounts };
  }

  const manifestPath = resolve(dirPath, 'manifest.json');
  if (!existsSync(manifestPath)) {
    return { ok: false, errors: [`Missing manifest.json in ${dirPath}`], warnings, manifest: null, rulesetCounts };
  }

  let manifest;
  try {
    manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  } catch (err) {
    return {
      ok: false,
      errors: [`Invalid JSON in manifest.json: ${err instanceof Error ? err.message : err}`],
      warnings,
      manifest: null,
      rulesetCounts,
    };
  }

  const mv = validateManifestObject(manifest, { expectedVersion });
  errors.push(...mv.errors);
  warnings.push(...mv.warnings);

  const allFiles = listDirRelativePosix(dirPath);
  const fileSet = new Set(allFiles);
  checkForbiddenPaths(allFiles, errors);

  for (const ref of mv.referencedFiles) {
    if (!fileSet.has(ref.path)) {
      errors.push(`Missing file referenced by ${ref.field}: "${ref.path}".`);
    }
  }

  for (const glob of mv.referencedGlobs) {
    const regex = globToRegex(glob.pattern);
    if (!allFiles.some((f) => regex.test(f))) {
      errors.push(`No files match ${glob.field} pattern: "${glob.pattern}".`);
    }
  }

  for (const icon of mv.iconExpectations) {
    if (!fileSet.has(icon.path)) continue;
    const dims = readPngDimensions(readFileSync(resolve(dirPath, icon.path)));
    if (!dims) {
      errors.push(`Icon "${icon.path}" (${icon.field}) is not a valid PNG file.`);
    } else if (dims.width !== icon.size || dims.height !== icon.size) {
      errors.push(
        `Icon "${icon.path}" (${icon.field}) dimensions are ${dims.width}x${dims.height}, expected ${icon.size}x${icon.size}.`
      );
    }
  }

  let enabledStaticRules = 0;
  for (const rs of mv.staticRulesets) {
    if (!fileSet.has(rs.path)) continue;
    const res = validateDnrRulesetBuffer(readFileSync(resolve(dirPath, rs.path)), rs.id);
    errors.push(...res.errors);
    rulesetCounts[rs.id] = { count: res.ruleCount, enabled: rs.enabled };
    if (rs.enabled) enabledStaticRules += res.ruleCount;
  }

  if (enabledStaticRules > CHROME_GUARANTEED_STATIC_RULES) {
    errors.push(
      `Total enabled static DNR rules (${enabledStaticRules}) exceeds Chrome's guaranteed minimum quota (${CHROME_GUARANTEED_STATIC_RULES}).`
    );
  }

  if (checkRuntimeAssets) {
    for (const rel of [...EXTENSION_RUNTIME_SCRIPTS, ...loadExpectedCosmeticFiles(rootDir)]) {
      if (!fileSet.has(rel)) {
        errors.push(`Missing required runtime asset: "${rel}".`);
      }
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    manifest,
    rulesetCounts,
    enabledStaticRules,
    fileCount: allFiles.length,
  };
}

/**
 * Validate a packaged Chrome extension ZIP archive.
 * @param {string} zipPath
 * @param {{ expectedVersion?: string, maxSizeBytes?: number, checkRuntimeAssets?: boolean, rootDir?: string }} [options]
 */
export function validateExtensionZip(
  zipPath,
  {
    expectedVersion,
    maxSizeBytes = DEFAULT_MAX_ZIP_BYTES,
    checkRuntimeAssets = false,
    rootDir = process.cwd(),
  } = {}
) {
  const errors = [];
  const warnings = [];
  const rulesetCounts = {};

  if (!existsSync(zipPath) || !statSync(zipPath).isFile()) {
    return { ok: false, errors: [`Extension ZIP not found: ${zipPath}`], warnings, manifest: null, rulesetCounts, sizeBytes: 0, entryCount: 0 };
  }

  const sizeBytes = statSync(zipPath).size;
  if (sizeBytes === 0) {
    return { ok: false, errors: [`Extension ZIP is empty: ${zipPath}`], warnings, manifest: null, rulesetCounts, sizeBytes, entryCount: 0 };
  }
  if (sizeBytes > maxSizeBytes) {
    errors.push(`Extension ZIP size (${sizeBytes} bytes) exceeds maximum limit (${maxSizeBytes} bytes).`);
  } else if (sizeBytes > WARN_ZIP_BYTES) {
    warnings.push(`Extension ZIP is large (${(sizeBytes / (1024 * 1024)).toFixed(2)} MiB).`);
  }

  let buf;
  let entries;
  try {
    buf = readFileSync(zipPath);
    entries = readZipEntries(buf);
  } catch (err) {
    return {
      ok: false,
      errors: [err instanceof Error ? err.message : String(err)],
      warnings,
      manifest: null,
      rulesetCounts,
      sizeBytes,
      entryCount: 0,
    };
  }

  const entryMap = new Map();
  const fileNames = [];
  for (const entry of entries) {
    if (entry.name.includes('\\')) {
      errors.push(`ZIP entry uses Windows backslash separator: "${entry.name}".`);
    }
    if (entry.name.startsWith('/')) {
      errors.push(`ZIP entry must not use absolute path: "${entry.name}".`);
    }
    const normalized = posix.normalize(entry.name.replace(/\\/g, '/'));
    if (normalized === '..' || normalized.startsWith('../')) {
      errors.push(`ZIP entry attempts path traversal: "${entry.name}".`);
    }
    if (entryMap.has(entry.name)) {
      errors.push(`ZIP contains duplicate entry: "${entry.name}".`);
    }
    entryMap.set(entry.name, entry);
    if (!entry.name.endsWith('/')) {
      fileNames.push(entry.name);
    }
  }

  checkForbiddenPaths(fileNames, errors);

  const manifestEntry = entryMap.get('manifest.json');
  if (!manifestEntry) {
    errors.push(
      'ZIP is missing root-level "manifest.json" (do not zip a parent wrapper directory).'
    );
    return {
      ok: false,
      errors,
      warnings,
      manifest: null,
      rulesetCounts,
      sizeBytes,
      entryCount: fileNames.length,
    };
  }

  let manifest;
  try {
    manifest = JSON.parse(extractZipEntry(buf, manifestEntry).toString('utf8'));
  } catch (err) {
    errors.push(`Failed to read/parse manifest.json inside ZIP: ${err instanceof Error ? err.message : err}`);
    return { ok: false, errors, warnings, manifest: null, rulesetCounts, sizeBytes, entryCount: fileNames.length };
  }

  const mv = validateManifestObject(manifest, { expectedVersion });
  errors.push(...mv.errors);
  warnings.push(...mv.warnings);

  const fileSet = new Set(fileNames);
  for (const ref of mv.referencedFiles) {
    if (!fileSet.has(ref.path)) {
      errors.push(`ZIP missing file referenced by ${ref.field}: "${ref.path}".`);
    }
  }
  for (const glob of mv.referencedGlobs) {
    const regex = globToRegex(glob.pattern);
    if (!fileNames.some((f) => regex.test(f))) {
      errors.push(`ZIP has no files matching ${glob.field} pattern: "${glob.pattern}".`);
    }
  }

  for (const icon of mv.iconExpectations) {
    const entry = entryMap.get(icon.path);
    if (!entry) continue;
    try {
      const dims = readPngDimensions(extractZipEntry(buf, entry));
      if (!dims) {
        errors.push(`ZIP icon "${icon.path}" (${icon.field}) is not a valid PNG file.`);
      } else if (dims.width !== icon.size || dims.height !== icon.size) {
        errors.push(
          `ZIP icon "${icon.path}" (${icon.field}) dimensions are ${dims.width}x${dims.height}, expected ${icon.size}x${icon.size}.`
        );
      }
    } catch (err) {
      errors.push(`ZIP failed to extract icon "${icon.path}": ${err instanceof Error ? err.message : err}`);
    }
  }

  let enabledStaticRules = 0;
  for (const rs of mv.staticRulesets) {
    const entry = entryMap.get(rs.path);
    if (!entry) continue;
    try {
      const res = validateDnrRulesetBuffer(extractZipEntry(buf, entry), rs.id);
      errors.push(...res.errors);
      rulesetCounts[rs.id] = { count: res.ruleCount, enabled: rs.enabled };
      if (rs.enabled) enabledStaticRules += res.ruleCount;
    } catch (err) {
      errors.push(`ZIP failed to extract ruleset "${rs.path}": ${err instanceof Error ? err.message : err}`);
    }
  }

  if (enabledStaticRules > CHROME_GUARANTEED_STATIC_RULES) {
    errors.push(
      `ZIP total enabled static DNR rules (${enabledStaticRules}) exceeds Chrome's guaranteed minimum quota (${CHROME_GUARANTEED_STATIC_RULES}).`
    );
  }

  if (checkRuntimeAssets) {
    for (const rel of [...EXTENSION_RUNTIME_SCRIPTS, ...loadExpectedCosmeticFiles(rootDir)]) {
      if (!fileSet.has(rel)) {
        errors.push(`ZIP missing required runtime asset: "${rel}".`);
      }
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    manifest,
    rulesetCounts,
    enabledStaticRules,
    sizeBytes,
    entryCount: fileNames.length,
  };
}

function parseCliArgs(argv) {
  const opts = {
    dir: null,
    zip: null,
    expectedVersion: undefined,
    report: null,
    checkRuntimeAssets: true,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dir') opts.dir = argv[++i] ?? null;
    else if (arg === '--zip') opts.zip = argv[++i] ?? null;
    else if (arg === '--expected-version') opts.expectedVersion = argv[++i];
    else if (arg === '--report') opts.report = argv[++i] ?? null;
    else if (arg === '--skip-runtime-assets') opts.checkRuntimeAssets = false;
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return opts;
}

function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  if (!opts.dir && !opts.zip) {
    opts.dir = resolve(process.cwd(), '.output', 'chrome-mv3');
  }

  const report = {
    ok: true,
    dir: null,
    zip: null,
  };

  if (opts.dir) {
    const dirRes = validateExtensionDir(resolve(opts.dir), {
      expectedVersion: opts.expectedVersion,
      checkRuntimeAssets: opts.checkRuntimeAssets,
    });
    report.dir = dirRes;
    if (!dirRes.ok) report.ok = false;
    for (const w of dirRes.warnings) console.warn(`WARN [dir]: ${w}`);
    for (const e of dirRes.errors) console.error(`ERROR [dir]: ${e}`);
    console.log(
      `Directory validation ${dirRes.ok ? 'PASSED' : 'FAILED'} (${dirRes.fileCount ?? 0} files, ${dirRes.enabledStaticRules ?? 0} enabled static DNR rules).`
    );
  }

  if (opts.zip) {
    const zipRes = validateExtensionZip(resolve(opts.zip), {
      expectedVersion: opts.expectedVersion,
      checkRuntimeAssets: opts.checkRuntimeAssets,
    });
    report.zip = zipRes;
    if (!zipRes.ok) report.ok = false;
    for (const w of zipRes.warnings) console.warn(`WARN [zip]: ${w}`);
    for (const e of zipRes.errors) console.error(`ERROR [zip]: ${e}`);
    console.log(
      `ZIP validation ${zipRes.ok ? 'PASSED' : 'FAILED'} (${zipRes.entryCount} files, ${(zipRes.sizeBytes / (1024 * 1024)).toFixed(2)} MiB, ${zipRes.enabledStaticRules ?? 0} enabled static DNR rules).`
    );
  }

  if (opts.report) {
    const reportPath = resolve(opts.report);
    writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  }

  if (!report.ok) {
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main();
}
