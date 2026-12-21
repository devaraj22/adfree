import { browser } from 'wxt/browser';
import { APP_DEFAULTS, SUBSCRIPTION_CATALOG } from '../config/app.config';
import {
  formatCosmeticCss,
  resolveCosmeticSelectorsFromIndex,
  resolveProceduralRulesFromIndex,
} from '../core/compiler/cosmetic-compiler';
import type { CosmeticIndex, ExtensionSettings, ProceduralCosmeticRule } from '../core/types';
import { findMatchingAllowlistEntry } from '../services/cosmetic-runtime.service';
import { normalizeDomainInput } from '../core/compiler/dnr-compiler';
import {
  buildFullCosmeticIndexAsync,
  computeCosmeticSignature,
  fetchRemoteFilterList,
  syncEngineAndPersist,
} from '../services/engine.service';
import {
  loadSettings,
  saveSettings,
  STORAGE_KEYS,
  subscribeStorageChanges,
} from '../services/storage.service';

const SYNC_ALARM_NAME = 'adfree-rules-refresh';

interface CosmeticResponse {
  cssText: string;
  proceduralRules: ProceduralCosmeticRule[];
}

let cachedCosmeticSig: string | null = null;
let cachedCosmeticIndex: CosmeticIndex | null = null;
let pendingCosmeticBuild: Promise<{ sig: string; index: CosmeticIndex }> | null = null;
let lastNotifiedCosmeticSig: string | null = null;

async function ensureCosmeticCache(
  settings: ExtensionSettings
): Promise<CosmeticIndex> {
  const sig = computeCosmeticSignature(settings);
  if (cachedCosmeticSig === sig && cachedCosmeticIndex) {
    return cachedCosmeticIndex;
  }

  if (!pendingCosmeticBuild) {
    pendingCosmeticBuild = buildFullCosmeticIndexAsync(settings)
      .then((index) => {
        cachedCosmeticSig = sig;
        cachedCosmeticIndex = index;
        return { sig, index };
      })
      .finally(() => {
        pendingCosmeticBuild = null;
      });
  }

  const built = await pendingCosmeticBuild;
  if (built.sig !== sig) {
    return ensureCosmeticCache(settings);
  }
  return built.index;
}

async function resolveCosmeticForHost(hostname: string): Promise<CosmeticResponse> {
  if (!hostname) {
    return { cssText: '', proceduralRules: [] };
  }

  const settings = await loadSettings();
  if (
    !settings.protectionEnabled ||
    !settings.cosmeticEnabled ||
    findMatchingAllowlistEntry(settings.allowlist, hostname)
  ) {
    return { cssText: '', proceduralRules: [] };
  }

  const index = await ensureCosmeticCache(settings);
  const selectors = resolveCosmeticSelectorsFromIndex(index, hostname);
  const proceduralRules = resolveProceduralRulesFromIndex(index, hostname);

  return {
    cssText: formatCosmeticCss(selectors),
    proceduralRules,
  };
}

async function ensureSyncAlarm(): Promise<void> {
  if (!browser?.alarms?.get || !browser?.alarms?.create) return;
  const existing = await browser.alarms.get(SYNC_ALARM_NAME);
  if (!existing) {
    await browser.alarms.create(SYNC_ALARM_NAME, {
      periodInMinutes: APP_DEFAULTS.syncIntervalMinutes,
    });
  }
}

async function updateToolbarBadge(
  protectionEnabled: boolean,
  showBadgeCount: boolean
): Promise<void> {
  if (browser?.declarativeNetRequest?.setExtensionActionOptions) {
    await browser.declarativeNetRequest.setExtensionActionOptions({
      displayActionCountAsBadgeText: protectionEnabled && showBadgeCount,
    });
  }

  if (browser?.action) {
    await browser.action.setBadgeText({
      text: protectionEnabled ? '' : 'OFF',
    });
    if (!protectionEnabled) {
      await browser.action.setBadgeBackgroundColor({ color: '#52555e' });
    }
  }
}

async function syncFromCurrentSettings(options?: {
  forceScriptlets?: boolean;
}): Promise<void> {
  const settings = await loadSettings();
  const nextCosmeticSig = computeCosmeticSignature(settings);
  const cosmeticChanged = nextCosmeticSig !== lastNotifiedCosmeticSig;

  if (cosmeticChanged) {
    cachedCosmeticSig = null;
    cachedCosmeticIndex = null;
  }

  await syncEngineAndPersist(settings, {
    notifyCosmeticChange: cosmeticChanged,
    forceScriptlets: options?.forceScriptlets,
  });
  await updateToolbarBadge(settings.protectionEnabled, settings.showBadgeCount);
  lastNotifiedCosmeticSig = nextCosmeticSig;
}

async function refreshRemoteSubscriptions(): Promise<void> {
  const settings = await loadSettings();
  if (!settings.autoUpdateRemoteLists) return;

  let changed = false;
  const nextOverrides = { ...settings.remoteOverrides };
  const nextCustomSubs = [...settings.customSubscriptions];

  for (const sub of SUBSCRIPTION_CATALOG) {
    if (!settings.remoteOverrides[sub.id]) continue;
    try {
      const content = await fetchRemoteFilterList(sub.sourceUrl);
      nextOverrides[sub.id] = {
        rawContent: content,
        lastUpdated: new Date().toISOString(),
      };
      changed = true;
    } catch {
      // Preserve last valid cached ruleset on transient network failure
    }
  }

  for (let i = 0; i < nextCustomSubs.length; i++) {
    const custom = nextCustomSubs[i];
    if (!custom || !custom.enabled) continue;
    try {
      const content = await fetchRemoteFilterList(custom.sourceUrl);
      nextCustomSubs[i] = {
        ...custom,
        rawContent: content,
        lastUpdated: new Date().toISOString(),
      };
      changed = true;
    } catch {
      // Preserve existing content on transient network failure
    }
  }

  if (changed) {
    await saveSettings({
      ...settings,
      remoteOverrides: nextOverrides,
      customSubscriptions: nextCustomSubs,
      lastSyncedAt: new Date().toISOString(),
    });
  }
}

function resolveSenderHostname(
  sender: { url?: string; origin?: string; tab?: { url?: string } },
  fallbackHostname: unknown
): string {
  const candidateUrl = sender.url ?? sender.origin ?? sender.tab?.url;
  if (typeof candidateUrl === 'string' && candidateUrl.length > 0) {
    try {
      const parsed = new URL(candidateUrl);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return normalizeDomainInput(parsed.hostname);
      }
      return '';
    } catch {
      return '';
    }
  }
  return typeof fallbackHostname === 'string'
    ? normalizeDomainInput(fallbackHostname)
    : '';
}

export default defineBackground(() => {
  browser.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (
      !message ||
      typeof message !== 'object' ||
      (message as { type?: unknown }).type !== 'ADFREE_GET_COSMETIC'
    ) {
      return false;
    }

    if (browser?.runtime?.id && sender.id !== browser.runtime.id) {
      return false;
    }

    const hostname = resolveSenderHostname(
      sender,
      (message as { hostname?: unknown }).hostname
    );

    void resolveCosmeticForHost(hostname)
      .then((res) => sendResponse(res))
      .catch(() => sendResponse({ cssText: '', proceduralRules: [] }));

    return true;
  });

  browser.runtime.onStartup.addListener(() => {
    void ensureSyncAlarm().catch((err) => {
      console.error('AdFree alarm setup failed:', err);
    });
    void syncFromCurrentSettings({ forceScriptlets: true }).catch((err) => {
      console.error('AdFree startup sync failed:', err);
    });
  });

  browser.runtime.onInstalled.addListener(() => {
    void ensureSyncAlarm().catch((err) => {
      console.error('AdFree alarm setup failed:', err);
    });
    void syncFromCurrentSettings({ forceScriptlets: true }).catch((err) => {
      console.error('AdFree install setup failed:', err);
    });
  });

  browser.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name !== SYNC_ALARM_NAME) return;
    void refreshRemoteSubscriptions().catch((err) => {
      console.error('AdFree scheduled refresh failed:', err);
    });
  });

  subscribeStorageChanges([STORAGE_KEYS.SETTINGS], () => {
    void syncFromCurrentSettings().catch((err) => {
      console.error('AdFree settings sync failed:', err);
    });
  });
});
