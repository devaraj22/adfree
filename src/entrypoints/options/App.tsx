import { useCallback, useMemo, useState } from 'react';
import { browser } from 'wxt/browser';
import { IconArrowLeft, IconBrandMark } from '../../components/Icons';
import { getAppMetadata, SUBSCRIPTION_CATALOG } from '../../config/app.config';
import { STATIC_COSMETIC_COUNTS } from '../../config/static-cosmetic';
import { CHROME_MV3_QUOTAS } from '../../core/constants';
import { normalizeDomainInput } from '../../core/compiler/dnr-compiler';
import type { ExtensionSettings, QuotaUsage } from '../../core/types';
import { useExtensionState } from '../../hooks/useExtensionState';
import { AllowlistSection } from './sections/AllowlistSection';
import { CustomRulesSection } from './sections/CustomRulesSection';
import { DiagnosticsSection } from './sections/DiagnosticsSection';
import { FilterListsSection } from './sections/FilterListsSection';
import { GeneralSection } from './sections/GeneralSection';

type SettingsSection = 'general' | 'lists' | 'allowlist' | 'custom' | 'diagnostics';

const NAV_ITEMS: { id: SettingsSection; label: string }[] = [
  { id: 'general', label: 'General' },
  { id: 'lists', label: 'Filter Lists' },
  { id: 'allowlist', label: 'Allowlist' },
  { id: 'custom', label: 'Custom Rules' },
  { id: 'diagnostics', label: 'Diagnostics' },
];

export default function App() {
  const [history, setHistory] = useState<SettingsSection[]>(['general']);
  const section = history[history.length - 1] ?? 'general';
  const { settings, summary, mutateSettings } = useExtensionState();
  const appMeta = getAppMetadata();
  const isExtensionRuntime = Boolean(browser?.runtime?.id);

  // Lightweight fallback quota derived from static metadata without parsing raw lists on every render
  const fallbackQuota = useMemo<QuotaUsage>(() => {
    let staticCount = 0;
    let cosmeticCount = 0;
    if (settings.protectionEnabled) {
      for (const sub of SUBSCRIPTION_CATALOG) {
        const enabled = settings.enabledSubscriptions[sub.id] ?? sub.enabled;
        if (!enabled || settings.remoteOverrides[sub.id]) continue;
        staticCount += sub.staticRuleCount ?? 0;
        if (settings.cosmeticEnabled) {
          cosmeticCount += STATIC_COSMETIC_COUNTS[sub.id] ?? 0;
        }
      }
    }
    return {
      staticCount,
      staticLimit: CHROME_MV3_QUOTAS.STATIC_GUARANTEED_MINIMUM,
      dynamicCount: settings.protectionEnabled ? settings.allowlist.length * 2 : 0,
      dynamicLimit: CHROME_MV3_QUOTAS.DYNAMIC_MAX,
      sessionCount: 0,
      sessionLimit: CHROME_MV3_QUOTAS.SESSION_MAX,
      cosmeticCount,
      unsupportedCount: 0,
    };
  }, [settings]);

  const effectiveQuota = summary?.quota ?? fallbackQuota;
  const effectiveActiveRuleCount =
    summary?.totalActiveRules ??
    effectiveQuota.staticCount + effectiveQuota.dynamicCount;

  const navigateTo = useCallback((next: SettingsSection) => {
    setHistory((prev) => {
      if (prev[prev.length - 1] === next) return prev;
      return [...prev, next];
    });
  }, []);

  const handleBack = useCallback(() => {
    if (history.length > 1) {
      setHistory((prev) => prev.slice(0, -1));
      return;
    }
    if (!isExtensionRuntime) {
      if (window.history.length > 1) {
        window.history.back();
      } else {
        window.location.href = '/';
      }
      return;
    }
    window.close();
  }, [history.length, isExtensionRuntime]);

  const canGoBackInSections = history.length > 1;
  const backLabel = canGoBackInSections
    ? `Back to ${
        NAV_ITEMS.find((i) => i.id === history[history.length - 2])?.label ?? 'General'
      }`
    : isExtensionRuntime
      ? 'Close Settings'
      : 'Back';

  const currentSectionLabel =
    NAV_ITEMS.find((i) => i.id === section)?.label ?? 'General';

  const handleToggleProtection = useCallback(
    (checked: boolean) => {
      void mutateSettings((prev) => ({ ...prev, protectionEnabled: checked }));
    },
    [mutateSettings]
  );

  const handleToggleCosmetic = useCallback(
    (checked: boolean) => {
      void mutateSettings((prev) => ({ ...prev, cosmeticEnabled: checked }));
    },
    [mutateSettings]
  );

  const handleToggleScriptlets = useCallback(
    (checked: boolean) => {
      void mutateSettings((prev) => ({ ...prev, scriptletsEnabled: checked }));
    },
    [mutateSettings]
  );

  const handleToggleYouTubeAds = useCallback(
    (checked: boolean) => {
      void mutateSettings((prev) => ({ ...prev, youtubeAdsEnabled: checked }));
    },
    [mutateSettings]
  );

  const handleToggleBadgeCount = useCallback(
    (checked: boolean) => {
      void mutateSettings((prev) => ({ ...prev, showBadgeCount: checked }));
    },
    [mutateSettings]
  );

  const handleImportSettings = useCallback(
    async (imported: Partial<ExtensionSettings>) => {
      await mutateSettings((prev) => ({
        ...prev,
        protectionEnabled:
          typeof imported.protectionEnabled === 'boolean'
            ? imported.protectionEnabled
            : prev.protectionEnabled,
        cosmeticEnabled:
          typeof imported.cosmeticEnabled === 'boolean'
            ? imported.cosmeticEnabled
            : prev.cosmeticEnabled,
        scriptletsEnabled:
          typeof imported.scriptletsEnabled === 'boolean'
            ? imported.scriptletsEnabled
            : prev.scriptletsEnabled,
        youtubeAdsEnabled:
          typeof imported.youtubeAdsEnabled === 'boolean'
            ? imported.youtubeAdsEnabled
            : prev.youtubeAdsEnabled,
        showBadgeCount:
          typeof imported.showBadgeCount === 'boolean'
            ? imported.showBadgeCount
            : prev.showBadgeCount,
        allowlist: Array.isArray(imported.allowlist)
          ? Array.from(
              new Set(imported.allowlist.map(normalizeDomainInput).filter(Boolean))
            ).sort()
          : prev.allowlist,
        customRulesRaw:
          typeof imported.customRulesRaw === 'string'
            ? imported.customRulesRaw
            : prev.customRulesRaw,
        enabledSubscriptions:
          imported.enabledSubscriptions &&
          typeof imported.enabledSubscriptions === 'object'
            ? { ...prev.enabledSubscriptions, ...imported.enabledSubscriptions }
            : prev.enabledSubscriptions,
      }));
    },
    [mutateSettings]
  );

  const handleToggleSubscription = useCallback(
    (subId: string, enabled: boolean) => {
      void mutateSettings((prev) => ({
        ...prev,
        enabledSubscriptions: {
          ...prev.enabledSubscriptions,
          [subId]: enabled,
        },
      }));
    },
    [mutateSettings]
  );

  const handleSaveRemoteOverride = useCallback(
    async (subId: string, rawContent: string) => {
      await mutateSettings((prev) => ({
        ...prev,
        remoteOverrides: {
          ...prev.remoteOverrides,
          [subId]: {
            rawContent,
            lastUpdated: new Date().toISOString(),
          },
        },
      }));
    },
    [mutateSettings]
  );

  const handleResetRemoteOverride = useCallback(
    async (subId: string) => {
      await mutateSettings((prev) => {
        const nextOverrides = { ...prev.remoteOverrides };
        delete nextOverrides[subId];
        return {
          ...prev,
          remoteOverrides: nextOverrides,
        };
      });
    },
    [mutateSettings]
  );

  const handleAddCustomSubscription = useCallback(
    async (name: string, sourceUrl: string, rawContent: string) => {
      const id = `custom-${Date.now()}`;
      await mutateSettings((prev) => ({
        ...prev,
        customSubscriptions: [
          ...prev.customSubscriptions,
          {
            id,
            name,
            sourceUrl,
            enabled: true,
            lastUpdated: new Date().toISOString(),
            rawContent,
          },
        ],
      }));
    },
    [mutateSettings]
  );

  const handleUpdateCustomSubscription = useCallback(
    async (id: string, rawContent: string) => {
      await mutateSettings((prev) => ({
        ...prev,
        customSubscriptions: prev.customSubscriptions.map((item) =>
          item.id === id
            ? { ...item, rawContent, lastUpdated: new Date().toISOString() }
            : item
        ),
      }));
    },
    [mutateSettings]
  );

  const handleToggleCustomSubscription = useCallback(
    (id: string, enabled: boolean) => {
      void mutateSettings((prev) => ({
        ...prev,
        customSubscriptions: prev.customSubscriptions.map((item) =>
          item.id === id ? { ...item, enabled } : item
        ),
      }));
    },
    [mutateSettings]
  );

  const handleRemoveCustomSubscription = useCallback(
    (id: string) => {
      void mutateSettings((prev) => ({
        ...prev,
        customSubscriptions: prev.customSubscriptions.filter((item) => item.id !== id),
      }));
    },
    [mutateSettings]
  );

  const handleAddAllowlist = useCallback(
    (domain: string) => {
      void mutateSettings((prev) => {
        if (prev.allowlist.includes(domain)) return prev;
        return { ...prev, allowlist: [...prev.allowlist, domain].sort() };
      });
    },
    [mutateSettings]
  );

  const handleRemoveAllowlist = useCallback(
    (domain: string) => {
      void mutateSettings((prev) => ({
        ...prev,
        allowlist: prev.allowlist.filter((d) => d !== domain),
      }));
    },
    [mutateSettings]
  );

  const handleSaveCustomRules = useCallback(
    async (nextRaw: string) => {
      await mutateSettings((prev) => ({
        ...prev,
        customRulesRaw: nextRaw,
      }));
    },
    [mutateSettings]
  );

  return (
    <div className="min-h-screen flex flex-col md:flex-row">
      {/* Left Navigation Rail */}
      <aside className="w-full md:w-60 shrink-0 border-b md:border-b-0 md:border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-5 flex flex-col justify-between">
        <div>
          <div className="flex items-center gap-2.5 px-2 pb-4 border-b border-[var(--border-subtle)]">
            <IconBrandMark className="w-6 h-6 text-[var(--btn-primary)]" />
            <div className="min-w-0">
              <h1 className="text-[14px] font-semibold tracking-tight text-[var(--text-primary)] truncate">
                {appMeta.shortName}
              </h1>
              <p className="text-[11px] text-[var(--text-muted)] truncate">
                Settings &amp; Filter Rules
              </p>
            </div>
          </div>

          <nav
            className="mt-4 flex md:flex-col gap-1 overflow-x-auto pb-1 md:pb-0"
            aria-label="Settings sections"
          >
            {NAV_ITEMS.map((item) => {
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigateTo(item.id)}
                  className={`shrink-0 md:w-full text-left px-3 py-2 rounded-md text-[13px] font-medium cursor-pointer transition-colors ${
                    active
                      ? 'bg-[var(--accent-soft)] text-[var(--text-primary)] font-semibold'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="hidden md:block pt-4 border-t border-[var(--border-subtle)] px-2 text-[11px] text-[var(--text-muted)] space-y-1">
          <div>Version {appMeta.version}</div>
          <div>Local-only processing</div>
        </div>
      </aside>

      {/* Main Content Panel */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Utility & Back Bar */}
        <header className="h-12 px-6 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 text-xs">
            <button
              type="button"
              onClick={handleBack}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] font-medium cursor-pointer transition-colors"
            >
              <IconArrowLeft className="w-3.5 h-3.5" />
              <span>{backLabel}</span>
            </button>
            <span className="text-[var(--text-muted)]">/</span>
            <span className="font-medium text-[var(--text-primary)]">
              {currentSectionLabel}
            </span>
          </div>

          {!isExtensionRuntime && (
            <a
              href="/src/entrypoints/popup/index.html"
              className="cg-link text-xs font-medium hover:underline"
            >
              Popup preview
            </a>
          )}
        </header>

        <main className="flex-1 px-6 py-8 max-w-3xl w-full">
          {section === 'general' && (
            <GeneralSection
              appName={appMeta.shortName}
              settings={settings}
              activeRuleCount={effectiveActiveRuleCount}
              quota={effectiveQuota}
              onToggleProtection={handleToggleProtection}
              onToggleCosmetic={handleToggleCosmetic}
              onToggleScriptlets={handleToggleScriptlets}
              onToggleYouTubeAds={handleToggleYouTubeAds}
              onToggleBadgeCount={handleToggleBadgeCount}
              onImportSettings={handleImportSettings}
            />
          )}

          {section === 'lists' && (
            <FilterListsSection
              settings={settings}
              onToggleSubscription={handleToggleSubscription}
              onSaveRemoteOverride={handleSaveRemoteOverride}
              onResetRemoteOverride={handleResetRemoteOverride}
              onAddCustomSubscription={handleAddCustomSubscription}
              onUpdateCustomSubscription={handleUpdateCustomSubscription}
              onToggleCustomSubscription={handleToggleCustomSubscription}
              onRemoveCustomSubscription={handleRemoveCustomSubscription}
            />
          )}

          {section === 'allowlist' && (
            <AllowlistSection
              allowlist={settings.allowlist}
              onAddDomain={handleAddAllowlist}
              onRemoveDomain={handleRemoveAllowlist}
            />
          )}

          {section === 'custom' && (
            <CustomRulesSection
              savedRaw={settings.customRulesRaw}
              onSave={handleSaveCustomRules}
            />
          )}

          {section === 'diagnostics' && (
            <DiagnosticsSection
              quota={effectiveQuota}
              settings={settings}
              protectionEnabled={settings.protectionEnabled}
            />
          )}
        </main>
      </div>
    </div>
  );
}
