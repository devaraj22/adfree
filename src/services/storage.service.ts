import { browser, type Browser } from 'wxt/browser';
import { APP_DEFAULTS, SUBSCRIPTION_CATALOG } from '../config/app.config';
import { normalizeDomainInput } from '../core/compiler/dnr-compiler';
import type {
  CompiledSummary,
  CustomSubscriptionEntry,
  DailyStatsCounts,
  ExtensionSettings,
  LocalStatsStore,
} from '../core/types';
import { createEmptyStatsStore } from '../core/stats';
import { isAllowedRemoteSubscriptionUrl } from '../core/url-security';

export const STORAGE_KEYS = {
  SETTINGS: 'adfree_settings_v1',
  COMPILED_SUMMARY: 'adfree_compiled_summary_v1',
  COSMETIC_UPDATED_AT: 'adfree_cosmetic_updated_v1',
  STATS: 'adfree_stats_v1',
} as const;

const LEGACY_SETTINGS_KEY = 'cleargate_settings_v1';

export const MAX_CUSTOM_RULES_CHARS = 1024 * 1024;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const KNOWN_SUBSCRIPTION_IDS = new Set(SUBSCRIPTION_CATALOG.map((s) => s.id));

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sanitizeEnabledSubscriptions(
  raw: unknown,
  fallback: Record<string, boolean>
): Record<string, boolean> {
  const result: Record<string, boolean> = { ...fallback };
  if (!isPlainObject(raw)) return result;

  for (const [key, val] of Object.entries(raw)) {
    if (FORBIDDEN_KEYS.has(key) || !KNOWN_SUBSCRIPTION_IDS.has(key)) continue;
    if (typeof val === 'boolean') {
      result[key] = val;
    }
  }
  return result;
}

function sanitizeRemoteOverrides(
  raw: unknown
): Record<string, { rawContent: string; lastUpdated: string }> {
  const result: Record<string, { rawContent: string; lastUpdated: string }> = {};
  if (!isPlainObject(raw)) return result;

  for (const [key, val] of Object.entries(raw)) {
    if (FORBIDDEN_KEYS.has(key) || !KNOWN_SUBSCRIPTION_IDS.has(key)) continue;
    if (!isPlainObject(val)) continue;
    if (
      typeof val.rawContent === 'string' &&
      val.rawContent.length <= APP_DEFAULTS.remoteMaxBytes &&
      typeof val.lastUpdated === 'string'
    ) {
      result[key] = {
        rawContent: val.rawContent,
        lastUpdated: val.lastUpdated,
      };
    }
  }
  return result;
}

function sanitizeCustomSubscriptions(raw: unknown): CustomSubscriptionEntry[] {
  if (!Array.isArray(raw)) return [];
  const result: CustomSubscriptionEntry[] = [];

  for (const item of raw) {
    if (!isPlainObject(item)) continue;
    if (
      typeof item.id !== 'string' ||
      typeof item.name !== 'string' ||
      typeof item.sourceUrl !== 'string' ||
      typeof item.enabled !== 'boolean' ||
      typeof item.lastUpdated !== 'string' ||
      typeof item.rawContent !== 'string'
    ) {
      continue;
    }
    if (!isAllowedRemoteSubscriptionUrl(item.sourceUrl)) continue;
    if (item.rawContent.length > APP_DEFAULTS.remoteMaxBytes) continue;
    result.push({
      id: item.id,
      name: item.name,
      sourceUrl: item.sourceUrl,
      enabled: item.enabled,
      lastUpdated: item.lastUpdated,
      rawContent: item.rawContent,
    });
  }
  return result;
}

/** Validates and normalizes an untrusted JSON settings import payload. */
export function sanitizeSettingsImport(
  raw: unknown,
  current: ExtensionSettings
): ExtensionSettings {
  if (!isPlainObject(raw)) {
    throw new Error('Settings backup must be a JSON object.');
  }

  let nextCustomRules = current.customRulesRaw;
  if (typeof raw.customRulesRaw === 'string') {
    if (raw.customRulesRaw.length > MAX_CUSTOM_RULES_CHARS) {
      throw new Error('Custom rules exceed the 1 MB import limit.');
    }
    nextCustomRules = raw.customRulesRaw;
  }

  const nextAllowlist = Array.isArray(raw.allowlist)
    ? Array.from(
        new Set(
          raw.allowlist
            .filter((entry): entry is string => typeof entry === 'string')
            .map(normalizeDomainInput)
            .filter(Boolean)
        )
      ).sort()
    : current.allowlist;

  return {
    ...current,
    protectionEnabled:
      typeof raw.protectionEnabled === 'boolean'
        ? raw.protectionEnabled
        : current.protectionEnabled,
    cosmeticEnabled:
      typeof raw.cosmeticEnabled === 'boolean'
        ? raw.cosmeticEnabled
        : current.cosmeticEnabled,
    scriptletsEnabled:
      typeof raw.scriptletsEnabled === 'boolean'
        ? raw.scriptletsEnabled
        : current.scriptletsEnabled,
    youtubeAdsEnabled:
      typeof raw.youtubeAdsEnabled === 'boolean'
        ? raw.youtubeAdsEnabled
        : current.youtubeAdsEnabled,
    showBadgeCount:
      typeof raw.showBadgeCount === 'boolean'
        ? raw.showBadgeCount
        : current.showBadgeCount,
    autoUpdateRemoteLists:
      typeof raw.autoUpdateRemoteLists === 'boolean'
        ? raw.autoUpdateRemoteLists
        : current.autoUpdateRemoteLists,
    allowlist: nextAllowlist,
    customRulesRaw: nextCustomRules,
    enabledSubscriptions: sanitizeEnabledSubscriptions(
      raw.enabledSubscriptions,
      current.enabledSubscriptions
    ),
  };
}

async function readStorageValue<T>(key: string): Promise<T | null> {
  if (browser?.storage?.local) {
    const stored = await browser.storage.local.get(key);
    return (stored[key] as T | undefined) ?? null;
  }
  if (typeof globalThis.localStorage !== 'undefined') {
    const raw = globalThis.localStorage.getItem(key);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }
  return null;
}

async function writeStorageValues(entries: Record<string, unknown>): Promise<void> {
  if (browser?.storage?.local) {
    try {
      await browser.storage.local.set(entries);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/quota/i.test(msg)) {
        throw new Error(
          'Extension local storage quota exceeded. Remove large custom lists or reset a built-in list to bundled.'
        );
      }
      throw err;
    }
    return;
  }
  if (typeof globalThis.localStorage !== 'undefined') {
    for (const [k, v] of Object.entries(entries)) {
      globalThis.localStorage.setItem(k, JSON.stringify(v));
    }
  }
}

export function createDefaultSettings(): ExtensionSettings {
  const enabledSubscriptions: Record<string, boolean> = {};
  for (const sub of SUBSCRIPTION_CATALOG) {
    enabledSubscriptions[sub.id] = sub.enabled;
  }

  return {
    protectionEnabled: APP_DEFAULTS.protectionEnabled,
    cosmeticEnabled: APP_DEFAULTS.cosmeticEnabled,
    scriptletsEnabled: APP_DEFAULTS.scriptletsEnabled,
    youtubeAdsEnabled: APP_DEFAULTS.youtubeAdsEnabled,
    showBadgeCount: APP_DEFAULTS.showBadgeCount,
    autoUpdateRemoteLists: APP_DEFAULTS.autoUpdateRemoteLists,
    allowlist: [...APP_DEFAULTS.allowlist],
    customRulesRaw: APP_DEFAULTS.customRulesTemplate,
    enabledSubscriptions,
    remoteOverrides: {},
    customSubscriptions: [],
    lastSyncedAt: null,
  };
}

export async function loadSettings(): Promise<ExtensionSettings> {
  const defaults = createDefaultSettings();
  let raw = await readStorageValue<Partial<ExtensionSettings>>(STORAGE_KEYS.SETTINGS);
  let migrated = false;
  if (!isPlainObject(raw)) {
    const legacy = await readStorageValue<Partial<ExtensionSettings>>(LEGACY_SETTINGS_KEY);
    if (isPlainObject(legacy)) {
      raw = legacy;
      migrated = true;
    }
  }
  if (!isPlainObject(raw)) {
    return defaults;
  }

  const settings: ExtensionSettings = {
    protectionEnabled:
      typeof raw.protectionEnabled === 'boolean'
        ? raw.protectionEnabled
        : defaults.protectionEnabled,
    cosmeticEnabled:
      typeof raw.cosmeticEnabled === 'boolean'
        ? raw.cosmeticEnabled
        : defaults.cosmeticEnabled,
    scriptletsEnabled:
      typeof raw.scriptletsEnabled === 'boolean'
        ? raw.scriptletsEnabled
        : defaults.scriptletsEnabled,
    youtubeAdsEnabled:
      typeof raw.youtubeAdsEnabled === 'boolean'
        ? raw.youtubeAdsEnabled
        : defaults.youtubeAdsEnabled,
    showBadgeCount:
      typeof raw.showBadgeCount === 'boolean'
        ? raw.showBadgeCount
        : defaults.showBadgeCount,
    autoUpdateRemoteLists:
      typeof raw.autoUpdateRemoteLists === 'boolean'
        ? raw.autoUpdateRemoteLists
        : defaults.autoUpdateRemoteLists,
    allowlist: Array.isArray(raw.allowlist)
      ? Array.from(
          new Set(
            raw.allowlist
              .filter((entry): entry is string => typeof entry === 'string')
              .map(normalizeDomainInput)
              .filter(Boolean)
          )
        ).sort()
      : defaults.allowlist,
    customRulesRaw:
      typeof raw.customRulesRaw === 'string' &&
      raw.customRulesRaw.length <= MAX_CUSTOM_RULES_CHARS
        ? raw.customRulesRaw
        : defaults.customRulesRaw,
    enabledSubscriptions: sanitizeEnabledSubscriptions(
      raw.enabledSubscriptions,
      defaults.enabledSubscriptions
    ),
    remoteOverrides: sanitizeRemoteOverrides(raw.remoteOverrides),
    customSubscriptions: sanitizeCustomSubscriptions(raw.customSubscriptions),
    lastSyncedAt: typeof raw.lastSyncedAt === 'string' ? raw.lastSyncedAt : null,
  };

  if (migrated) {
    try {
      await saveSettings(settings);
    } catch {
      // Preserve loaded settings in memory even if persisting the migrated key fails
    }
  }

  return settings;
}

export async function saveSettings(settings: ExtensionSettings): Promise<void> {
  await writeStorageValues({ [STORAGE_KEYS.SETTINGS]: settings });
}

export async function updateSettings(
  updater: (current: ExtensionSettings) => ExtensionSettings
): Promise<ExtensionSettings> {
  const current = await loadSettings();
  const next = updater(current);
  await saveSettings(next);
  return next;
}

export async function saveCompiledSummary(
  summary: CompiledSummary,
  notifyCosmeticChange = false
): Promise<void> {
  const payload: Record<string, unknown> = {
    [STORAGE_KEYS.COMPILED_SUMMARY]: summary,
  };
  if (notifyCosmeticChange) {
    payload[STORAGE_KEYS.COSMETIC_UPDATED_AT] = new Date().toISOString();
  }
  await writeStorageValues(payload);
}

export async function loadCompiledSummary(): Promise<CompiledSummary | null> {
  return readStorageValue<CompiledSummary>(STORAGE_KEYS.COMPILED_SUMMARY);
}

function sanitizeDailyCounts(raw: unknown): DailyStatsCounts | null {
  if (!isPlainObject(raw)) return null;
  const num = (v: unknown) =>
    typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0;
  return {
    ads: num(raw.ads),
    trackers: num(raw.trackers),
    youtube: num(raw.youtube),
    other: num(raw.other),
  };
}

export async function loadStats(): Promise<LocalStatsStore> {
  const raw = await readStorageValue<unknown>(STORAGE_KEYS.STATS);
  if (!isPlainObject(raw)) return createEmptyStatsStore();

  const days: Record<string, DailyStatsCounts> = {};
  if (isPlainObject(raw.days)) {
    for (const [k, v] of Object.entries(raw.days)) {
      if (FORBIDDEN_KEYS.has(k) || !/^\d{4}-\d{2}-\d{2}$/.test(k)) continue;
      const sanitized = sanitizeDailyCounts(v);
      if (sanitized) days[k] = sanitized;
    }
  }

  const seenKeys = Array.isArray(raw.seenKeys)
    ? raw.seenKeys.filter((k): k is string => typeof k === 'string').slice(-400)
    : [];

  return { days, seenKeys };
}

export async function saveStats(store: LocalStatsStore): Promise<void> {
  await writeStorageValues({ [STORAGE_KEYS.STATS]: store });
}

export async function resetStats(): Promise<LocalStatsStore> {
  const empty = createEmptyStatsStore();
  await saveStats(empty);
  return empty;
}

export function subscribeStorageChanges(
  keys: string[],
  callback: (changedKeys: string[]) => void
): () => void {
  if (!browser?.storage?.onChanged) {
    return () => {};
  }

  const keySet = new Set(keys);
  const listener = (
    changes: Record<string, Browser.storage.StorageChange>,
    areaName: string
  ): void => {
    if (areaName !== 'local') return;
    const matched = Object.keys(changes).filter((k) => keySet.has(k));
    if (matched.length > 0) {
      callback(matched);
    }
  };

  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}
