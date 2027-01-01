import { type KeyboardEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { browser } from 'wxt/browser';
import { Button } from '../../components/Button';
import {
  IconActivity,
  IconBrandMark,
  IconCrosshair,
  IconFlag,
  IconPause,
  IconPlay,
  IconRefresh,
  IconSettings,
} from '../../components/Icons';
import { SettingsRow } from '../../components/SettingsRow';
import { StatsChart } from '../../components/StatsChart';
import { StatusBanner } from '../../components/StatusBanner';
import { Switch } from '../../components/Switch';
import {
  APP_LINKS,
  getAppMetadata,
  SUBSCRIPTION_CATALOG,
} from '../../config/app.config';
import { normalizeDomainInput } from '../../core/compiler/dnr-compiler';
import {
  createEmptyStatsStore,
  recordMatchedRules,
  summarizeStatsWindow,
} from '../../core/stats';
import type { LocalStatsStore, StatsCategory } from '../../core/types';
import { useExtensionState } from '../../hooks/useExtensionState';
import { findMatchingAllowlistEntry } from '../../services/cosmetic-runtime.service';
import {
  loadStats,
  resetStats,
  saveStats,
} from '../../services/storage.service';

type PopupTab = 'actions' | 'stats';
type CategoryFilter = StatsCategory | 'all';

const CATEGORY_LABELS: { id: StatsCategory; label: string }[] = [
  { id: 'ads', label: 'Ads' },
  { id: 'trackers', label: 'Trackers' },
  { id: 'youtube', label: 'YouTube' },
  { id: 'other', label: 'Other' },
];

function extractHttpHostname(rawUrl?: string): string | null {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return normalizeDomainInput(parsed.hostname) || null;
  } catch {
    return null;
  }
}

export default function App() {
  const { settings, summary, loaded, mutateSettings } = useExtensionState();
  const [activeTab, setActiveTab] = useState<PopupTab>('actions');
  const [currentTabId, setCurrentTabId] = useState<number | null>(null);
  const [currentDomain, setCurrentDomain] = useState<string | null>(null);
  const [statsStore, setStatsStore] = useState<LocalStatsStore>(createEmptyStatsStore);
  const [statsFilter, setStatsFilter] = useState<CategoryFilter>('all');
  const [actionError, setActionError] = useState<string | null>(null);

  const appMeta = getAppMetadata();
  const isExtensionRuntime = Boolean(browser?.runtime?.id);

  useEffect(() => {
    let active = true;

    void loadStats()
      .then(async (existing) => {
        if (!active) return;
        let nextStore = existing;

        if (browser?.tabs?.query) {
          try {
            const tabs = await browser.tabs.query({
              active: true,
              currentWindow: true,
            });
            const tab = tabs[0];
            if (!active) return;

            const host = extractHttpHostname(tab?.url);
            const tabId = typeof tab?.id === 'number' ? tab.id : null;
            setCurrentDomain(host);
            setCurrentTabId(tabId);

            // Uses activeTab (no declarativeNetRequestFeedback warning needed on CWS)
            if (
              tabId !== null &&
              host &&
              browser?.declarativeNetRequest?.getMatchedRules
            ) {
              try {
                const matched = await browser.declarativeNetRequest.getMatchedRules({
                  tabId,
                });
                const records = (matched.rulesMatchedInfo ?? []).map((item) => ({
                  ruleId: item.rule.ruleId,
                  rulesetId: item.rule.rulesetId,
                  tabId: item.tabId,
                  timeStamp: item.timeStamp,
                }));
                if (records.length > 0) {
                  const merged = recordMatchedRules(existing, records);
                  if (merged.added > 0) {
                    nextStore = merged.store;
                    await saveStats(nextStore);
                  }
                }
              } catch {
                // Gracefully ignore when activeTab gesture or 20/10min quota is unavailable
              }
            }
          } catch {
            if (active) {
              setCurrentDomain(null);
              setCurrentTabId(null);
            }
          }
        }

        if (active) setStatsStore(nextStore);
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, []);

  const matchedAllowlistEntry = findMatchingAllowlistEntry(
    settings.allowlist,
    currentDomain
  );
  const isSiteAllowlisted = Boolean(matchedAllowlistEntry);

  const fallbackEnabledCount = SUBSCRIPTION_CATALOG.filter(
    (s) => settings.enabledSubscriptions[s.id] ?? s.enabled
  ).length;

  const fallbackStaticRuleCount = settings.protectionEnabled
    ? SUBSCRIPTION_CATALOG.reduce((sum, s) => {
        const enabled = settings.enabledSubscriptions[s.id] ?? s.enabled;
        const overridden = Boolean(settings.remoteOverrides[s.id]);
        return enabled && !overridden ? sum + (s.staticRuleCount ?? 0) : sum;
      }, 0)
    : 0;

  const activeRuleCount =
    summary?.totalActiveRules ?? (loaded ? fallbackStaticRuleCount : 0);
  const enabledListCount = summary?.enabledListCount ?? fallbackEnabledCount;
  const totalListCount =
    summary?.totalListCount ??
    SUBSCRIPTION_CATALOG.length + settings.customSubscriptions.length;

  const statsSummary = useMemo(
    () => summarizeStatsWindow(statsStore, statsFilter),
    [statsStore, statsFilter]
  );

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

  const handleToggleYouTubeAds = useCallback(
    (checked: boolean) => {
      void mutateSettings((prev) => ({ ...prev, youtubeAdsEnabled: checked }));
    },
    [mutateSettings]
  );

  const handleToggleSiteAllowlist = useCallback(() => {
    if (!currentDomain) return;
    void mutateSettings((prev) => {
      const existingMatch = findMatchingAllowlistEntry(
        prev.allowlist,
        currentDomain
      );
      const nextAllowlist = existingMatch
        ? prev.allowlist.filter((entry) => entry !== existingMatch)
        : [...prev.allowlist, currentDomain].sort();
      return { ...prev, allowlist: nextAllowlist };
    });
  }, [currentDomain, mutateSettings]);

  const handleReloadTab = useCallback(() => {
    if (currentTabId === null || !browser?.tabs?.reload) return;
    void browser.tabs.reload(currentTabId).catch(() => {});
  }, [currentTabId]);

  const handleOpenSettings = useCallback((hash?: string) => {
    if (!hash && browser?.runtime?.openOptionsPage) {
      void browser.runtime.openOptionsPage();
      return;
    }
    const target = `/options.html${hash ? `#${hash}` : ''}`;
    if (browser?.runtime?.getURL && browser?.tabs?.create) {
      void browser.tabs.create({
        url: browser.runtime.getURL(target as Parameters<typeof browser.runtime.getURL>[0]),
      });
      return;
    }
    window.location.href = `/src/entrypoints/options/index.html${hash ? `#${hash}` : ''}`;
  }, []);

  const handleStartPicker = useCallback(async () => {
    if (currentTabId === null || !browser?.scripting?.executeScript) {
      setActionError('Open a standard webpage to hide elements manually.');
      return;
    }
    setActionError(null);
    try {
      await browser.scripting.executeScript({
        target: { tabId: currentTabId },
        files: ['/picker.js'],
      });
      window.close();
    } catch {
      setActionError('Cannot run the element picker on this page.');
    }
  }, [currentTabId]);

  const handleReportIssue = useCallback(() => {
    const params = new URLSearchParams({
      title: currentDomain
        ? `Site issue: ${currentDomain}`
        : `AdFree v${appMeta.version} issue`,
      body: [
        `AdFree version: ${appMeta.version}`,
        currentDomain ? `Site hostname: ${currentDomain}` : 'Site hostname: (not specified)',
        '',
        'Describe what happened (ads shown or page broken):',
      ].join('\n'),
    });
    const url = `${APP_LINKS.reportIssue}?${params.toString()}`;
    if (browser?.tabs?.create) {
      void browser.tabs.create({ url });
      return;
    }
    window.open(url, '_blank', 'noreferrer,noopener');
  }, [appMeta.version, currentDomain]);

  const handleResetStats = useCallback(() => {
    void resetStats().then(setStatsStore).catch(() => {});
  }, []);

  const handleTabKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      setActiveTab((prev) => (prev === 'actions' ? 'stats' : 'actions'));
    }
  };

  const heroTitle = !settings.protectionEnabled
    ? 'Protection is paused'
    : isSiteAllowlisted
      ? 'Paused on this site'
      : 'Protected';

  const heroSubtitle = !settings.protectionEnabled
    ? 'for all websites'
    : currentDomain
      ? isSiteAllowlisted && matchedAllowlistEntry && matchedAllowlistEntry !== currentDomain
        ? `allowlisted via ${matchedAllowlistEntry}`
        : 'for this website'
      : 'Standard web pages only';

  const heroTone =
    !settings.protectionEnabled || isSiteAllowlisted
      ? 'text-[var(--status-warn)]'
      : 'text-[var(--status-ok)]';

  const heroDotTone =
    !settings.protectionEnabled || isSiteAllowlisted
      ? 'bg-[var(--status-warn)]'
      : 'bg-[var(--status-ok)]';

  const content = (
    <div
      className={`w-[340px] bg-[var(--bg-surface)] text-[var(--text-primary)] ${
        isExtensionRuntime
          ? ''
          : 'rounded-lg border border-[var(--border-subtle)] overflow-hidden'
      }`}
    >
      {/* Top Bar */}
      <header className="px-4 h-11 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <IconBrandMark className="w-[18px] h-[18px] rounded-[4px]" />
          <span className="text-[13.5px] font-semibold tracking-[-0.015em] truncate">
            {appMeta.shortName}
          </span>
        </div>

        <div className="flex items-center gap-0.5">
          {currentDomain && currentTabId !== null && (
            <button
              type="button"
              onClick={handleReloadTab}
              title="Reload current tab"
              aria-label="Reload current tab"
              className="inline-flex h-7 w-7 items-center justify-center rounded-[6px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer transition-colors"
            >
              <IconRefresh className="w-[15px] h-[15px]" />
            </button>
          )}
          <button
            type="button"
            onClick={() => handleToggleProtection(!settings.protectionEnabled)}
            title={
              settings.protectionEnabled
                ? 'Pause protection globally'
                : 'Resume protection globally'
            }
            aria-label={
              settings.protectionEnabled
                ? 'Pause protection globally'
                : 'Resume protection globally'
            }
            className="inline-flex h-7 w-7 items-center justify-center rounded-[6px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer transition-colors"
          >
            {settings.protectionEnabled ? (
              <IconPause className="w-[15px] h-[15px]" />
            ) : (
              <IconPlay className="w-[15px] h-[15px]" />
            )}
          </button>
          <button
            type="button"
            onClick={() => handleOpenSettings()}
            title="Settings"
            aria-label="Open Settings"
            className="inline-flex h-7 w-7 items-center justify-center rounded-[6px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer transition-colors"
          >
            <IconSettings className="w-[15px] h-[15px]" />
          </button>
        </div>
      </header>

      {/* Hero Status */}
      <section className="px-4 py-3 text-center space-y-2">
        <div className="space-y-0.5">
          {currentDomain && (
            <div className="text-[12px] font-medium text-[var(--text-secondary)] truncate">
              {currentDomain}
            </div>
          )}
          <div className="inline-flex items-center justify-center gap-1.5">
            <span
              className={`h-2 w-2 rounded-full shrink-0 ${heroDotTone}`}
              aria-hidden="true"
            />
            <h1 className={`text-[15.5px] font-semibold tracking-[-0.015em] ${heroTone}`}>
              {heroTitle}
            </h1>
          </div>
          <p className="text-[11.5px] text-[var(--text-muted)]">{heroSubtitle}</p>
        </div>

        {(!settings.protectionEnabled || currentDomain) && (
          <div className="flex justify-center">
            {!settings.protectionEnabled ? (
              <Button
                variant="primary"
                size="sm"
                disabled={!loaded}
                onClick={() => handleToggleProtection(true)}
              >
                Resume protection
              </Button>
            ) : (
              <Button
                variant={isSiteAllowlisted ? 'primary' : 'secondary'}
                size="sm"
                disabled={!loaded}
                onClick={handleToggleSiteAllowlist}
              >
                {isSiteAllowlisted ? 'Resume on this site' : 'Pause on this site'}
              </Button>
            )}
          </div>
        )}
      </section>

      {/* Segmented Tabs */}
      <div className="px-4 pb-2.5">
        <div
          role="tablist"
          aria-label="Popup views"
          onKeyDown={handleTabKeyDown}
          className="grid grid-cols-2 gap-1 p-0.5 rounded-[7px] bg-[var(--bg-subtle)] border border-[var(--border-subtle)]"
        >
          {(
            [
              { id: 'actions', label: 'Actions' },
              { id: 'stats', label: 'Statistics' },
            ] as const
          ).map((tab) => {
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                id={`tab-${tab.id}`}
                aria-selected={selected}
                aria-controls={`panel-${tab.id}`}
                onClick={() => setActiveTab(tab.id)}
                className={`py-1.5 rounded-[5px] text-[12px] font-medium cursor-pointer transition-colors ${
                  selected
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[0_1px_2px_rgba(0,0,0,0.06)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Tab Panels */}
      {activeTab === 'actions' ? (
        <div
          id="panel-actions"
          role="tabpanel"
          aria-labelledby="tab-actions"
          className="border-t border-[var(--border-subtle)]"
        >
          <section className="px-4 divide-y divide-[var(--border-subtle)]">
            <SettingsRow
              compact
              title="Network blocking"
              description="Ads and trackers"
              control={
                <Switch
                  checked={settings.protectionEnabled}
                  onChange={handleToggleProtection}
                  label="Toggle network blocking"
                />
              }
            />

            <SettingsRow
              compact
              title="Element hiding"
              description="Empty ad slots"
              control={
                <Switch
                  checked={settings.cosmeticEnabled}
                  onChange={handleToggleCosmetic}
                  disabled={!settings.protectionEnabled}
                  label="Toggle element hiding"
                />
              }
            />

            <SettingsRow
              compact
              title="YouTube ads"
              description="Feed & banner ads (safe)"
              control={
                <Switch
                  checked={settings.youtubeAdsEnabled}
                  onChange={handleToggleYouTubeAds}
                  disabled={!settings.protectionEnabled}
                  label="Toggle YouTube video ad blocking"
                />
              }
            />
          </section>

          <section className="border-t border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)]">
            <button
              type="button"
              disabled={!currentDomain || currentTabId === null}
              onClick={() => void handleStartPicker()}
              className="w-full px-4 py-2 flex items-center gap-2.5 text-left text-[12.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <IconCrosshair className="w-[14px] h-[14px] shrink-0 text-[var(--text-secondary)]" />
              <span>Block element manually</span>
            </button>

            <button
              type="button"
              onClick={() => handleOpenSettings('diagnostics')}
              className="w-full px-4 py-2 flex items-center gap-2.5 text-left text-[12.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer transition-colors"
            >
              <IconActivity className="w-[14px] h-[14px] shrink-0 text-[var(--text-secondary)]" />
              <span>Open Diagnostics</span>
            </button>

            <button
              type="button"
              onClick={handleReportIssue}
              className="w-full px-4 py-2 flex items-center gap-2.5 text-left text-[12.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer transition-colors"
            >
              <IconFlag className="w-[14px] h-[14px] shrink-0 text-[var(--text-secondary)]" />
              <span>Report an issue</span>
            </button>
          </section>
        </div>
      ) : (
        <div
          id="panel-stats"
          role="tabpanel"
          aria-labelledby="tab-stats"
          className="px-4 py-2.5 border-t border-[var(--border-subtle)] space-y-2"
        >
          <div className="flex items-center justify-between gap-2">
            <select
              aria-label="Filter statistics by category"
              value={statsFilter}
              onChange={(e) => setStatsFilter(e.target.value as CategoryFilter)}
              className="af-input rounded-[5px] px-2 py-1 text-[11.5px] font-medium"
            >
              <option value="all">All categories</option>
              <option value="ads">Ads</option>
              <option value="trackers">Trackers</option>
              <option value="youtube">YouTube</option>
              <option value="other">Other</option>
            </select>

            <div className="flex items-center gap-2 text-[11.5px] text-[var(--text-muted)]">
              <span>Last 7 days</span>
              {statsSummary.grandTotal > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={handleResetStats}
                    className="af-link font-medium cursor-pointer"
                  >
                    Reset
                  </button>
                </>
              )}
            </div>
          </div>

          <StatsChart points={statsSummary.points} />

          <div className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]">
            {CATEGORY_LABELS.map((cat) => (
              <div
                key={cat.id}
                className="py-1 flex items-center justify-between text-[12.5px]"
              >
                <span className="text-[var(--text-secondary)]">{cat.label}</span>
                <span className="font-mono font-medium tabular-nums text-[var(--text-primary)]">
                  {statsSummary.totals[cat.id].toLocaleString()}
                </span>
              </div>
            ))}
          </div>

          <p className="text-[10.5px] leading-snug text-[var(--text-muted)]">
            Recorded locally when you open AdFree on a page. No browsing history is stored or sent.
          </p>
        </div>
      )}

      {(actionError || summary?.lastError) && (
        <div className="px-4 pb-3 pt-1">
          <StatusBanner
            tone="error"
            compact
            message={actionError ?? summary?.lastError ?? ''}
          />
        </div>
      )}

      {/* Footer */}
      <footer className="px-4 py-2 border-t border-[var(--border-subtle)] bg-[var(--bg-canvas)] flex items-center justify-between text-[11px] text-[var(--text-muted)] tabular-nums">
        <span>
          {activeRuleCount.toLocaleString()} rules · {enabledListCount}/{totalListCount} lists
        </span>
        <a
          href={APP_LINKS.privacy}
          target="_blank"
          rel="noreferrer noopener"
          className="af-link font-medium"
        >
          Privacy
        </a>
      </footer>
    </div>
  );

  if (isExtensionRuntime) {
    return content;
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-6 bg-[var(--bg-canvas)]">
      {content}
    </div>
  );
}
