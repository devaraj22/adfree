import { browser, type Browser } from 'wxt/browser';
import { APP_DEFAULTS, SUBSCRIPTION_CATALOG } from '../config/app.config';
import type { CompiledSummary, ExtensionSettings } from '../core/types';

export const STORAGE_KEYS = {
  SETTINGS: 'cleargate_settings_v1',
  COMPILED_SUMMARY: 'cleargate_compiled_summary_v1',
  COSMETIC_UPDATED_AT: 'adfree_cosmetic_updated_v1',
} as const;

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
  const raw = await readStorageValue<Partial<ExtensionSettings>>(STORAGE_KEYS.SETTINGS);
  if (!raw) {
    return defaults;
  }

  return {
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
    allowlist: Array.isArray(raw.allowlist) ? raw.allowlist : defaults.allowlist,
    customRulesRaw:
      typeof raw.customRulesRaw === 'string'
        ? raw.customRulesRaw
        : defaults.customRulesRaw,
    enabledSubscriptions: {
      ...defaults.enabledSubscriptions,
      ...(raw.enabledSubscriptions ?? {}),
    },
    remoteOverrides: raw.remoteOverrides ?? {},
    customSubscriptions: Array.isArray(raw.customSubscriptions)
      ? raw.customSubscriptions
      : [],
    lastSyncedAt: typeof raw.lastSyncedAt === 'string' ? raw.lastSyncedAt : null,
  };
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
