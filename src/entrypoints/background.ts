import { browser } from 'wxt/browser';
import { APP_DEFAULTS, SUBSCRIPTION_CATALOG } from '../config/app.config';
import {
  formatCosmeticCss,
  isSafeCssSelector,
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
  MAX_CUSTOM_RULES_CHARS,
  saveSettings,
  STORAGE_KEYS,
  subscribeStorageChanges,
  updateSettings,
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
    if (browser.action.setIcon) {
      const prefix = protectionEnabled ? 'icon/' : 'icon/paused-';
      await browser.action.setIcon({
        path: {
          16: `${prefix}16.png`,
          32: `${prefix}32.png`,
          48: `${prefix}48.png`,
        },
      }).catch(() => {});
    }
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

async function appendCustomCosmeticRule(
  hostname: string,
  selector: string
): Promise<{ ok: boolean; error?: string }> {
  const cleanHost = normalizeDomainInput(hostname);
  const cleanSelector = selector.trim();
  if (!cleanHost) {
    return { ok: false, error: 'Unsupported page hostname.' };
  }
  if (
    !cleanSelector ||
    cleanSelector.length > 256 ||
    /[\r\n]/.test(cleanSelector) ||
    !isSafeCssSelector(cleanSelector)
  ) {
    return { ok: false, error: 'Invalid CSS selector.' };
  }

  const ruleLine = `${cleanHost}##${cleanSelector}`;
  let duplicate = false;
  let tooLarge = false;

  await updateSettings((current) => {
    const existingLines = current.customRulesRaw.split(/\r?\n/).map((l) => l.trim());
    if (existingLines.includes(ruleLine)) {
      duplicate = true;
      return current;
    }
    const separator =
      current.customRulesRaw.length === 0 || current.customRulesRaw.endsWith('\n')
        ? ''
        : '\n';
    const nextRaw = `${current.customRulesRaw}${separator}${ruleLine}\n`;
    if (nextRaw.length > MAX_CUSTOM_RULES_CHARS) {
      tooLarge = true;
      return current;
    }
    return {
      ...current,
      customRulesRaw: nextRaw,
      lastSyncedAt: new Date().toISOString(),
    };
  });

  if (tooLarge) return { ok: false, error: 'Custom rules exceed 1 MB limit.' };
  return { ok: true, ...(duplicate ? { error: 'Rule already exists.' } : {}) };
}

async function removeCustomCosmeticRule(
  hostname: string,
  selector: string
): Promise<{ ok: boolean; error?: string }> {
  const cleanHost = normalizeDomainInput(hostname);
  const cleanSelector = selector.trim();
  if (!cleanHost || !cleanSelector) {
    return { ok: false, error: 'Invalid rule target.' };
  }
  const ruleLine = `${cleanHost}##${cleanSelector}`;
  let removed = false;

  await updateSettings((current) => {
    const lines = current.customRulesRaw.split(/\r?\n/);
    const nextLines = lines.filter((line) => {
      if (line.trim() === ruleLine && !removed) {
        removed = true;
        return false;
      }
      return true;
    });
    if (!removed) return current;
    return {
      ...current,
      customRulesRaw: nextLines.join('\n').replace(/\n{3,}/g, '\n\n'),
      lastSyncedAt: new Date().toISOString(),
    };
  });

  return { ok: removed };
}

export default defineBackground(() => {
  browser.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message || typeof message !== 'object') {
      return false;
    }

    if (browser?.runtime?.id && sender.id !== browser.runtime.id) {
      return false;
    }

    const msg = message as {
      type?: unknown;
      hostname?: unknown;
      selector?: unknown;
    };

    if (msg.type === 'ADFREE_GET_COSMETIC') {
      const hostname = resolveSenderHostname(sender, msg.hostname);
      void resolveCosmeticForHost(hostname)
        .then((res) => sendResponse(res))
        .catch(() => sendResponse({ cssText: '', proceduralRules: [] }));
      return true;
    }

    if (msg.type === 'ADFREE_ADD_CUSTOM_RULE') {
      // Strictly derive hostname from sender.url so a frame cannot target another site
      const hostname = resolveSenderHostname(sender, undefined);
      const selector = typeof msg.selector === 'string' ? msg.selector : '';
      void appendCustomCosmeticRule(hostname, selector)
        .then((res) => sendResponse(res))
        .catch(() => sendResponse({ ok: false, error: 'Failed to save rule.' }));
      return true;
    }

    if (msg.type === 'ADFREE_REMOVE_CUSTOM_RULE') {
      // Strictly derive hostname from sender.url so a frame cannot remove rules for another site
      const hostname = resolveSenderHostname(sender, undefined);
      const selector = typeof msg.selector === 'string' ? msg.selector : '';
      void removeCustomCosmeticRule(hostname, selector)
        .then((res) => sendResponse(res))
        .catch(() => sendResponse({ ok: false, error: 'Failed to undo rule.' }));
      return true;
    }

    return false;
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
