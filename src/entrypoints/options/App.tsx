import { useCallback, useMemo, useState, type ReactNode } from 'react';
import {
  IconActivity,
  IconBrandMark,
  IconCheckCircle,
  IconCode,
  IconDocument,
  IconEyeOff,
  IconList,
  IconPandaMascot,
  IconShield,
} from '../../components/Icons';
import {
  getAppMetadata,
  SUBSCRIPTION_CATALOG,
} from '../../config/app.config';
import { STATIC_COSMETIC_COUNTS } from '../../config/static-cosmetic';
import { CHROME_MV3_QUOTAS } from '../../core/constants';
import type { QuotaUsage } from '../../core/types';
import { useExtensionState } from '../../hooks/useExtensionState';
import { sanitizeSettingsImport } from '../../services/storage.service';
import { AllowlistSection } from './sections/AllowlistSection';
import { BlockedElementsSection } from './sections/BlockedElementsSection';
import { CustomRulesSection } from './sections/CustomRulesSection';
import { DiagnosticsSection } from './sections/DiagnosticsSection';
import { FilterListsSection } from './sections/FilterListsSection';
import { GeneralSection } from './sections/GeneralSection';
import { PrivacyTermsSection } from './sections/PrivacyTermsSection';
import { ReportIssueSection } from './sections/ReportIssueSection';

// Set true when ready to expose the raw ABP Custom Rules editor in the Settings webpage
const SHOW_CUSTOM_RULES = false;

type SettingsSection =
  | 'general'
  | 'lists'
  | 'allowlist'
  | 'blocked'
  | 'custom'
  | 'diagnostics'
  | 'privacy'
  | 'report';

const NAV_ITEMS: { id: SettingsSection; label: string; icon: ReactNode }[] = [
  { id: 'general', label: 'Features', icon: <IconShield className="w-3.5 h-3.5" /> },
  { id: 'lists', label: 'Filter Lists', icon: <IconList className="w-3.5 h-3.5" /> },
  { id: 'allowlist', label: 'Allowlist', icon: <IconCheckCircle className="w-3.5 h-3.5" /> },
  { id: 'blocked', label: 'Blocked Elements', icon: <IconEyeOff className="w-3.5 h-3.5" /> },
  ...(SHOW_CUSTOM_RULES
    ? [{ id: 'custom' as const, label: 'Custom Rules', icon: <IconCode className="w-3.5 h-3.5" /> }]
    : []),
  { id: 'diagnostics', label: 'Diagnostics', icon: <IconActivity className="w-3.5 h-3.5" /> },
  { id: 'privacy', label: 'Privacy & Terms', icon: <IconDocument className="w-3.5 h-3.5" /> },
];

const ALL_SECTIONS: SettingsSection[] = [
  'general',
  'lists',
  'allowlist',
  'blocked',
  ...(SHOW_CUSTOM_RULES ? (['custom'] as const) : []),
  'diagnostics',
  'privacy',
  'report',
];

function parseInitialHash(): { section: SettingsSection; site: string } {
  if (typeof window === 'undefined') return { section: 'general', site: '' };
  const raw = window.location.hash.replace(/^#/, '');
  const [sectionPart, queryPart] = raw.split('?');
  const valid = ALL_SECTIONS.find((s) => s === sectionPart) ?? 'general';
  const params = new URLSearchParams(queryPart ?? '');
  return { section: valid, site: params.get('site') ?? '' };
}

export default function App() {
  const initial = useMemo(parseInitialHash, []);
  const [section, setSection] = useState<SettingsSection>(initial.section);
  const { settings, summary, mutateSettings } = useExtensionState();
  const appMeta = getAppMetadata();

  const selectSection = useCallback((next: SettingsSection) => {
    setSection(next);
    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', `#${next}`);
    }
  }, []);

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

  const wrapInCard = section !== 'general' && section !== 'privacy';

  return (
    <div className="relative min-h-screen af-page-bg text-[var(--text-primary)] px-4 sm:px-6 py-10">
      {/* Subtle panda background watermark on the right side */}
      <div aria-hidden="true" className="af-bg-watermark">
        <IconPandaMascot decorative className="w-full h-auto" />
      </div>

      <div className="relative z-10 max-w-[920px] mx-auto flex flex-col gap-7">
        {/* Header */}
        <header className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-accent)] flex items-center justify-center shrink-0 transition-transform duration-200 hover:scale-[1.04]">
              <IconBrandMark className="w-8 h-8 rounded-md" />
            </div>
            <div className="min-w-0">
              <h1 className="text-[20px] font-bold tracking-[-0.02em] text-[var(--text-primary)] truncate">
                {appMeta.shortName}
              </h1>
              <p className="text-[12.5px] text-[var(--text-secondary)]">
                Settings &amp; preferences
              </p>
            </div>
          </div>
        </header>

        {/* Pill Tab Navigation */}
        <nav
          className="af-nav-pill rounded-2xl sm:rounded-full p-1.5 flex flex-wrap items-center justify-center gap-1"
          aria-label="Settings sections"
        >
          {NAV_ITEMS.map((item) => {
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => selectSection(item.id)}
                className={`shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-[12.5px] font-medium cursor-pointer transition-all whitespace-nowrap ${
                  active
                    ? 'af-nav-tab-active'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Main Content */}
        <main
          key={section}
          className={`af-animate-enter ${wrapInCard ? 'af-card p-6 sm:p-7' : ''}`}
        >
          {section === 'general' && (
            <GeneralSection
              appName={appMeta.shortName}
              settings={settings}
              annoyancesEnabled={settings.enabledSubscriptions['annoyances-core'] ?? false}
              onToggleProtection={handleToggleProtection}
              onToggleCosmetic={handleToggleCosmetic}
              onToggleAnnoyances={(checked) => handleToggleSubscription('annoyances-core', checked)}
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

          {section === 'blocked' && (
            <BlockedElementsSection
              settings={settings}
              onSaveCustomRules={handleSaveCustomRules}
            />
          )}

          {SHOW_CUSTOM_RULES && section === 'custom' && (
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
              onOpenReport={() => selectSection('report')}
            />
          )}

          {section === 'privacy' && (
            <PrivacyTermsSection appName={appMeta.shortName} />
          )}

          {section === 'report' && (
            <ReportIssueSection
              appName={appMeta.shortName}
              version={appMeta.version}
              settings={settings}
              initialSite={initial.site}
            />
          )}
        </main>

        {/* In-Extension Footer (zero external GitHub redirects) */}
        <footer className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-[var(--border-subtle)] text-[12px] text-[var(--text-muted)]">
          <div>{appMeta.shortName} · Local-first protection</div>
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => selectSection('blocked')}
              className="af-link font-medium cursor-pointer"
            >
              Blocked Elements
            </button>
            <button
              type="button"
              onClick={() => selectSection('report')}
              className="af-link font-medium cursor-pointer"
            >
              Report an Issue
            </button>
            <button
              type="button"
              onClick={() => selectSection('privacy')}
              className="af-link font-medium cursor-pointer"
            >
              Privacy &amp; Terms
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
