import { useCallback, useMemo, useState } from 'react';
import { IconBrandMark, IconExternalLink } from '../../components/Icons';
import {
  APP_LINKS,
  getAppMetadata,
  SUBSCRIPTION_CATALOG,
} from '../../config/app.config';
import { STATIC_COSMETIC_COUNTS } from '../../config/static-cosmetic';
import { CHROME_MV3_QUOTAS } from '../../core/constants';
import type { QuotaUsage } from '../../core/types';
import { useExtensionState } from '../../hooks/useExtensionState';
import { sanitizeSettingsImport } from '../../services/storage.service';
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

function readInitialSection(): SettingsSection {
  if (typeof window === 'undefined') return 'general';
  const rawHash = window.location.hash.replace(/^#/, '');
  const match = NAV_ITEMS.find((item) => item.id === rawHash);
  return match ? match.id : 'general';
}

export default function App() {
  const [section, setSection] = useState<SettingsSection>(readInitialSection);
  const { settings, summary, mutateSettings } = useExtensionState();
  const appMeta = getAppMetadata();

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

  const handleToggleAutoUpdateRemoteLists = useCallback(
    (checked: boolean) => {
      void mutateSettings((prev) => ({ ...prev, autoUpdateRemoteLists: checked }));
    },
    [mutateSettings]
  );

  const handleImportSettings = useCallback(
    async (imported: unknown) => {
      await mutateSettings((prev) => sanitizeSettingsImport(imported, prev));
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
    <div className="min-h-screen flex flex-col md:flex-row bg-[var(--bg-surface)]">
      {/* Left Navigation Sidebar */}
      <aside className="w-full md:w-[220px] shrink-0 border-b md:border-b-0 md:border-r border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-5 flex flex-col justify-between">
        <div>
          <div className="flex items-center gap-2.5 px-2 pb-5">
            <IconBrandMark className="w-5 h-5 rounded-[4px]" />
            <h1 className="text-[14px] font-semibold tracking-[-0.015em] text-[var(--text-primary)] truncate">
              {appMeta.shortName}
            </h1>
          </div>

          <nav
            className="flex md:flex-col gap-0.5 overflow-x-auto pb-1 md:pb-0"
            aria-label="Settings sections"
          >
            {NAV_ITEMS.map((item) => {
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => setSection(item.id)}
                  className={`shrink-0 md:w-full text-left px-2.5 py-1.5 rounded-[6px] text-[13px] cursor-pointer transition-colors ${
                    active
                      ? 'bg-[var(--bg-hover)] text-[var(--text-primary)] font-medium'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] font-normal'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="hidden md:flex flex-col gap-2 pt-4 mt-6 border-t border-[var(--border-subtle)] px-2 text-[11.5px] text-[var(--text-muted)]">
          <div className="flex items-center gap-3">
            <a
              href={APP_LINKS.privacy}
              target="_blank"
              rel="noreferrer noopener"
              className="af-link inline-flex items-center gap-1"
            >
              <span>Privacy</span>
              <IconExternalLink className="w-2.5 h-2.5" />
            </a>
            <a
              href={APP_LINKS.support}
              target="_blank"
              rel="noreferrer noopener"
              className="af-link inline-flex items-center gap-1"
            >
              <span>Support</span>
              <IconExternalLink className="w-2.5 h-2.5" />
            </a>
          </div>
          <div>v{appMeta.version} · Local-first</div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 min-w-0 px-6 py-8 md:px-12 md:py-10">
        <div className="max-w-[680px]">
          {section === 'general' && (
            <GeneralSection
              appName={appMeta.shortName}
              settings={settings}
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
              onToggleAutoUpdateRemoteLists={handleToggleAutoUpdateRemoteLists}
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
        </div>
      </main>
    </div>
  );
}
