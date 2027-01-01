import { browser } from 'wxt/browser';
import { APP_DEFAULTS, SUBSCRIPTION_CATALOG } from '../config/app.config';
import {
  loadStaticCosmeticForSub,
  STATIC_COSMETIC_COUNTS,
} from '../config/static-cosmetic';
import {
  buildCosmeticIndex,
  countCosmeticEntries,
  mergeCosmeticIndices,
} from '../core/compiler/cosmetic-compiler';
import {
  buildAllowlistDnrRules,
  compileNetworkFiltersToDnr,
  normalizeDomainInput,
} from '../core/compiler/dnr-compiler';
import { CHROME_MV3_QUOTAS } from '../core/constants';
import { parseFilterList } from '../core/parser/abp-parser';
import { AtomicRuleManager } from '../core/rules/rule-manager';
import { buildYouTubeDnrRules } from '../core/youtube-rules';
import { validateRemoteSubscriptionUrl } from '../core/url-security';
import type {
  CompiledSummary,
  CosmeticFilterIR,
  CosmeticIndex,
  DnrRule,
  ExtensionSettings,
  NetworkFilterIR,
  PureDnrRule,
  QuotaUsage,
  UnsupportedFilterReport,
} from '../core/types';
import {
  findMatchingAllowlistEntry,
  resolveCosmeticCssFromCache,
} from './cosmetic-runtime.service';
import { applyExtensionRulesAtomically } from './dnr.service';
import { saveCompiledSummary } from './storage.service';

export { findMatchingAllowlistEntry, resolveCosmeticCssFromCache };

const SCRIPTLET_ID = 'adfree-scriptlets';
const YOUTUBE_SCRIPTLET_ID = 'adfree-youtube';
const YOUTUBE_MATCHES = ['*://*.youtube.com/*', '*://*.youtube-nocookie.com/*'];

export interface CompiledExtensionState {
  enableStaticRulesetIds: string[];
  disableStaticRulesetIds: string[];
  staticRuleCount: number;
  dynamicRules: DnrRule[];
  cosmeticIndex: CosmeticIndex;
  unsupported: UnsupportedFilterReport[];
  duplicatesRemoved: number;
  validationErrors: { raw: string; error: string }[];
  quota: QuotaUsage;
  summary: CompiledSummary;
}

function getExtensionAssetUrl(relativePath: string): string {
  const clean = `/${relativePath.replace(/^\/+/, '')}`;
  try {
    if (browser?.runtime?.getURL) {
      return browser.runtime.getURL(clean as Parameters<typeof browser.runtime.getURL>[0]);
    }
  } catch {
    // Fallback outside extension runtime
  }
  return clean;
}

export function computeCosmeticSignature(settings: ExtensionSettings): string {
  const enabledSubs = SUBSCRIPTION_CATALOG.filter(
    (s) => settings.enabledSubscriptions[s.id] ?? s.enabled
  ).map((s) => `${s.id}:${settings.remoteOverrides[s.id]?.lastUpdated ?? 'bundled'}`);

  const customSubs = settings.customSubscriptions
    .filter((c) => c.enabled)
    .map((c) => `${c.id}:${c.lastUpdated}`);

  return JSON.stringify({
    protectionEnabled: settings.protectionEnabled,
    cosmeticEnabled: settings.cosmeticEnabled,
    allowlist: [...settings.allowlist].sort(),
    customRulesRaw: settings.customRulesRaw,
    enabledSubs,
    customSubs,
  });
}

function collectDynamicCosmeticAndNetwork(settings: ExtensionSettings): {
  dynamicNetworkIR: NetworkFilterIR[];
  dynamicCosmeticFilters: CosmeticFilterIR[];
  unsupported: UnsupportedFilterReport[];
  enableStaticRulesetIds: string[];
  disableStaticRulesetIds: string[];
  activeStaticSubIds: string[];
  enabledListCount: number;
  staticRuleCount: number;
  staticCosmeticCount: number;
  totalListCount: number;
} {
  const dynamicNetworkIR: NetworkFilterIR[] = [];
  const dynamicCosmeticFilters: CosmeticFilterIR[] = [];
  const unsupported: UnsupportedFilterReport[] = [];

  const enableStaticRulesetIds: string[] = [];
  const disableStaticRulesetIds: string[] = [];
  const activeStaticSubIds: string[] = [];

  let enabledListCount = 0;
  let staticRuleCount = 0;
  let staticCosmeticCount = 0;
  const totalListCount =
    SUBSCRIPTION_CATALOG.length + settings.customSubscriptions.length;

  for (const sub of SUBSCRIPTION_CATALOG) {
    const userEnabled = settings.enabledSubscriptions[sub.id] ?? sub.enabled;
    const override = settings.remoteOverrides[sub.id];
    const staticActive = settings.protectionEnabled && userEnabled && !override;

    if (sub.bucket === 'static' && sub.dnrRulesetId) {
      if (staticActive) {
        enableStaticRulesetIds.push(sub.dnrRulesetId);
        staticRuleCount += sub.staticRuleCount ?? 0;
      } else {
        disableStaticRulesetIds.push(sub.dnrRulesetId);
      }
    }

    if (!userEnabled) continue;
    enabledListCount++;

    if (override) {
      const parsed = parseFilterList(override.rawContent, sub.id);
      dynamicNetworkIR.push(...parsed.networkFilters);
      dynamicCosmeticFilters.push(...parsed.cosmeticFilters);
      unsupported.push(...parsed.unsupported);
    } else if (sub.bucket === 'static') {
      activeStaticSubIds.push(sub.id);
      if (settings.protectionEnabled && settings.cosmeticEnabled) {
        staticCosmeticCount += STATIC_COSMETIC_COUNTS[sub.id] ?? 0;
      }
    }
  }

  for (const customSub of settings.customSubscriptions) {
    if (!customSub.enabled) continue;
    enabledListCount++;
    const parsed = parseFilterList(customSub.rawContent, customSub.id);
    dynamicNetworkIR.push(...parsed.networkFilters);
    dynamicCosmeticFilters.push(...parsed.cosmeticFilters);
    unsupported.push(...parsed.unsupported);
  }

  const parsedCustom = parseFilterList(settings.customRulesRaw, 'custom');
  dynamicNetworkIR.push(...parsedCustom.networkFilters);
  dynamicCosmeticFilters.push(...parsedCustom.cosmeticFilters);
  unsupported.push(...parsedCustom.unsupported);

  return {
    dynamicNetworkIR,
    dynamicCosmeticFilters,
    unsupported,
    enableStaticRulesetIds,
    disableStaticRulesetIds,
    activeStaticSubIds,
    enabledListCount,
    staticRuleCount,
    staticCosmeticCount,
    totalListCount,
  };
}

export function compileFromSettings(settings: ExtensionSettings): CompiledExtensionState {
  const collected = collectDynamicCosmeticAndNetwork(settings);

  const dynamicCompiled = compileNetworkFiltersToDnr(
    collected.dynamicNetworkIR,
    'dynamic',
    50001
  );
  const allowlistRules = buildAllowlistDnrRules(settings.allowlist, 90001);
  const youtubeRules = settings.youtubeAdsEnabled ? buildYouTubeDnrRules(85001) : [];

  const activeDynamicRules = settings.protectionEnabled
    ? [...dynamicCompiled.rules, ...youtubeRules, ...allowlistRules]
    : [];

  const manager = new AtomicRuleManager();
  const dynamicResult = manager.applyBucketUpdate('dynamic', activeDynamicRules);

  const validationErrors = [...dynamicCompiled.validationErrors];
  if (!dynamicResult.ok && dynamicResult.error) {
    validationErrors.push({ raw: 'dynamic-bucket', error: dynamicResult.error });
  }

  const snapshot = manager.getSnapshot();
  const cosmeticIndex: CosmeticIndex =
    settings.protectionEnabled && settings.cosmeticEnabled
      ? buildCosmeticIndex(collected.dynamicCosmeticFilters)
      : {
          globalSelectors: [],
          scopedRules: [],
          scopedByDomain: {},
          proceduralRules: [],
          exceptions: [],
        };

  const cosmeticCount =
    settings.protectionEnabled && settings.cosmeticEnabled
      ? collected.staticCosmeticCount + countCosmeticEntries(cosmeticIndex)
      : 0;

  const quota: QuotaUsage = {
    staticCount: collected.staticRuleCount,
    staticLimit: CHROME_MV3_QUOTAS.STATIC_GUARANTEED_MINIMUM,
    dynamicCount: snapshot.dynamicRules.length,
    dynamicLimit: CHROME_MV3_QUOTAS.DYNAMIC_MAX,
    sessionCount: snapshot.sessionRules.length,
    sessionLimit: CHROME_MV3_QUOTAS.SESSION_MAX,
    cosmeticCount,
    unsupportedCount: collected.unsupported.length,
  };

  const totalActiveRules = collected.staticRuleCount + snapshot.dynamicRules.length;

  const summary: CompiledSummary = {
    totalActiveRules,
    enabledListCount: collected.enabledListCount,
    totalListCount: collected.totalListCount,
    quota,
    lastError: validationErrors[0]?.error ?? null,
    syncedAt: new Date().toISOString(),
  };

  return {
    enableStaticRulesetIds: collected.enableStaticRulesetIds,
    disableStaticRulesetIds: collected.disableStaticRulesetIds,
    staticRuleCount: collected.staticRuleCount,
    dynamicRules: snapshot.dynamicRules,
    cosmeticIndex,
    unsupported: collected.unsupported,
    duplicatesRemoved: dynamicCompiled.duplicatesRemoved,
    validationErrors,
    quota,
    summary,
  };
}

/** Loads and merges static + dynamic cosmetic indices lazily in the service worker. */
export async function buildFullCosmeticIndexAsync(
  settings: ExtensionSettings
): Promise<CosmeticIndex> {
  if (!settings.protectionEnabled || !settings.cosmeticEnabled) {
    return {
      globalSelectors: [],
      scopedRules: [],
      scopedByDomain: {},
      proceduralRules: [],
      exceptions: [],
    };
  }

  const collected = collectDynamicCosmeticAndNetwork(settings);
  const staticIndices = await Promise.all(
    collected.activeStaticSubIds.map((id) => loadStaticCosmeticForSub(id))
  );

  const validIndices = staticIndices.filter(
    (idx): idx is CosmeticIndex => idx !== null
  );
  validIndices.push(buildCosmeticIndex(collected.dynamicCosmeticFilters));
  return mergeCosmeticIndices(validIndices);
}

const staticRulesCache = new Map<string, DnrRule[]>();

/** Lazily loads active bundled static DNR rulesets for Diagnostics rule matching. */
export async function loadActiveStaticRules(
  settings: ExtensionSettings
): Promise<DnrRule[]> {
  if (!settings.protectionEnabled) return [];

  const activeSubs = SUBSCRIPTION_CATALOG.filter((sub) => {
    const enabled = settings.enabledSubscriptions[sub.id] ?? sub.enabled;
    const hasOverride = Boolean(settings.remoteOverrides[sub.id]);
    return sub.bucket === 'static' && enabled && !hasOverride && Boolean(sub.outputRulesetPath);
  });

  const chunks = await Promise.all(
    activeSubs.map(async (sub) => {
      const cached = staticRulesCache.get(sub.id);
      if (cached) return cached;

      try {
        const res = await fetch(getExtensionAssetUrl(sub.outputRulesetPath!));
        if (!res.ok) return [];
        const pure = (await res.json()) as PureDnrRule[];
        const annotated: DnrRule[] = pure.map((rule) => ({
          ...rule,
          _meta: {
            sourceFilter: `Bundled rule (${sub.name})`,
            subscriptionId: sub.id,
            bucket: 'static',
          },
        }));
        staticRulesCache.set(sub.id, annotated);
        return annotated;
      } catch {
        return [];
      }
    })
  );

  return chunks.flat();
}

function buildAllowlistMatchPatterns(allowlist: string[]): string[] {
  const patterns = new Set<string>();
  for (const raw of allowlist) {
    const domain = normalizeDomainInput(raw);
    if (!domain) continue;
    patterns.add(`*://${domain}/*`);
    patterns.add(`*://*.${domain}/*`);
  }
  return Array.from(patterns).sort();
}

let lastScriptletSig: string | null = null;

/**
 * Registers or removes MAIN-world scripts natively via chrome.scripting
 * so excludeMatches are enforced by the browser before document_start (no race condition).
 */
export async function syncDynamicScriptlets(
  settings: ExtensionSettings,
  force = false
): Promise<void> {
  if (!browser?.scripting?.registerContentScripts) return;

  const enableScriptlets = settings.protectionEnabled && settings.scriptletsEnabled;
  const enableYouTube = settings.protectionEnabled && settings.youtubeAdsEnabled;
  const excludeMatches = buildAllowlistMatchPatterns(settings.allowlist);
  const sig = JSON.stringify({ enableScriptlets, enableYouTube, excludeMatches });

  if (!force && lastScriptletSig === sig) return;

  try {
    const existing = await browser.scripting.getRegisteredContentScripts({
      ids: [SCRIPTLET_ID, YOUTUBE_SCRIPTLET_ID],
    });
    if (existing.length > 0) {
      await browser.scripting.unregisterContentScripts({
        ids: existing.map((s) => s.id),
      });
    }

    const toRegister: Parameters<typeof browser.scripting.registerContentScripts>[0] = [];
    if (enableScriptlets) {
      // Keep YouTube free of generic MAIN-world window.open / canRunAds hooks
      const scriptletExcludeMatches = Array.from(
        new Set([...excludeMatches, ...YOUTUBE_MATCHES])
      ).sort();
      toRegister.push({
        id: SCRIPTLET_ID,
        js: ['scriptlets.js'],
        matches: ['http://*/*', 'https://*/*'],
        excludeMatches: scriptletExcludeMatches,
        allFrames: true,
        runAt: 'document_start',
        world: 'MAIN',
        persistAcrossSessions: true,
      });
    }
    if (enableYouTube) {
      toRegister.push({
        id: YOUTUBE_SCRIPTLET_ID,
        js: ['youtube.js'],
        matches: YOUTUBE_MATCHES,
        ...(excludeMatches.length > 0 ? { excludeMatches } : {}),
        allFrames: true,
        runAt: 'document_start',
        world: 'MAIN',
        persistAcrossSessions: true,
      });
    }
    if (toRegister.length > 0) {
      await browser.scripting.registerContentScripts(toRegister);
    }

    lastScriptletSig = sig;
  } catch (err) {
    lastScriptletSig = null;
    throw err;
  }
}

export async function syncEngineAndPersist(
  settings: ExtensionSettings,
  options?: { notifyCosmeticChange?: boolean; forceScriptlets?: boolean }
): Promise<CompiledExtensionState> {
  const compiled = compileFromSettings(settings);

  await applyExtensionRulesAtomically({
    enableStaticRulesetIds: compiled.enableStaticRulesetIds,
    disableStaticRulesetIds: compiled.disableStaticRulesetIds,
    dynamicRules: compiled.dynamicRules,
  });

  await syncDynamicScriptlets(settings, options?.forceScriptlets);
  await saveCompiledSummary(compiled.summary, Boolean(options?.notifyCosmeticChange));
  return compiled;
}

async function readResponseTextWithLimit(
  response: Response,
  maxBytes: number
): Promise<string> {
  const contentLengthHeader = response.headers?.get('content-length');
  if (contentLengthHeader) {
    const declaredLength = Number(contentLengthHeader);
    if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
      throw new Error('Filter list exceeds maximum supported size.');
    }
  }

  if (!response.body || typeof response.body.getReader !== 'function') {
    const text = await response.text();
    if (text.length > maxBytes) {
      throw new Error('Filter list exceeds maximum supported size.');
    }
    return text;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let receivedBytes = 0;
  let result = '';

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      receivedBytes += value.byteLength;
      if (receivedBytes > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new Error('Filter list exceeds maximum supported size.');
      }
      result += decoder.decode(value, { stream: true });
    }
    result += decoder.decode();
    return result;
  } finally {
    reader.releaseLock();
  }
}

export async function fetchRemoteFilterList(sourceUrl: string): Promise<string> {
  const parsedUrl = validateRemoteSubscriptionUrl(sourceUrl);

  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(),
    APP_DEFAULTS.remoteFetchTimeoutMs
  );

  try {
    const response = await fetch(parsedUrl.toString(), {
      method: 'GET',
      signal: controller.signal,
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      redirect: 'follow',
      headers: { Accept: 'text/plain' },
    });

    if (response.url) {
      validateRemoteSubscriptionUrl(response.url);
    }

    if (!response.ok) {
      throw new Error(`HTTP ${response.status} while fetching filter list.`);
    }

    const text = await readResponseTextWithLimit(
      response,
      APP_DEFAULTS.remoteMaxBytes
    );

    const testParse = parseFilterList(text, 'remote-check');
    if (
      testParse.networkFilters.length === 0 &&
      testParse.cosmeticFilters.length === 0
    ) {
      throw new Error('Fetched file contains no valid ABP filter rules.');
    }

    return text;
  } finally {
    clearTimeout(timer);
  }
}
