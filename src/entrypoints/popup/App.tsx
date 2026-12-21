import { useCallback, useEffect, useState } from 'react';
import { browser } from 'wxt/browser';
import {
  IconArrowLeft,
  IconBrandMark,
  IconGlobe,
  IconSettings,
} from '../../components/Icons';
import { Switch } from '../../components/Switch';
import { getAppMetadata, SUBSCRIPTION_CATALOG } from '../../config/app.config';
import { normalizeDomainInput } from '../../core/compiler/dnr-compiler';
import { useExtensionState } from '../../hooks/useExtensionState';
import { findMatchingAllowlistEntry } from '../../services/cosmetic-runtime.service';

function extractHttpHostname(rawUrl?: string): string | null {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    const normalized = normalizeDomainInput(parsed.hostname);
    return normalized || null;
  } catch {
    return null;
  }
}

export default function App() {
  const { settings, summary, loaded, mutateSettings } = useExtensionState();
  const [currentDomain, setCurrentDomain] = useState<string | null>(null);
  const appMeta = getAppMetadata();
  const isExtensionRuntime = Boolean(browser?.runtime?.id);

  useEffect(() => {
    if (!browser?.tabs?.query) return;

    browser.tabs
      .query({ active: true, currentWindow: true })
      .then((tabs) => {
        setCurrentDomain(extractHttpHostname(tabs[0]?.url));
      })
      .catch(() => {
        setCurrentDomain(null);
      });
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

  const handleToggleProtection = useCallback(
    (checked: boolean) => {
      void mutateSettings((prev) => ({
        ...prev,
        protectionEnabled: checked,
      }));
    },
    [mutateSettings]
  );

  const handleToggleCosmetic = useCallback(
    (checked: boolean) => {
      void mutateSettings((prev) => ({
        ...prev,
        cosmeticEnabled: checked,
      }));
    },
    [mutateSettings]
  );

  const handleToggleYouTubeAds = useCallback(
    (checked: boolean) => {
      void mutateSettings((prev) => ({
        ...prev,
        youtubeAdsEnabled: checked,
      }));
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

  const handleOpenSettings = useCallback(() => {
    if (browser?.runtime?.openOptionsPage) {
      void browser.runtime.openOptionsPage();
      return;
    }
    window.location.href = '/src/entrypoints/options/index.html';
  }, []);

  const handleBackPreview = useCallback(() => {
    if (window.history.length > 1) {
      window.history.back();
      return;
    }
    window.location.href = '/';
  }, []);

  const siteStatusLabel = !settings.protectionEnabled
    ? 'Paused globally'
    : isSiteAllowlisted
      ? 'Paused on site'
      : 'Active';

  const popover = (
    <div
      className={`w-[360px] bg-[var(--bg-surface)] text-[13px] leading-snug ${
        isExtensionRuntime
          ? ''
          : 'rounded-lg border border-[var(--border-subtle)] shadow-sm overflow-hidden'
      }`}
    >
      {/* Top Bar */}
      <header className="px-4 py-3 border-b border-[var(--border-subtle)] flex items-center justify-between">
        <div className="flex items-center gap-2">
          <IconBrandMark className="w-5 h-5 text-[var(--btn-primary)]" />
          <span className="text-[14px] font-semibold tracking-tight text-[var(--text-primary)]">
            {appMeta.shortName}
          </span>
        </div>

        <button
          type="button"
          onClick={handleOpenSettings}
          title="Settings"
          aria-label="Open Settings"
          className="inline-flex items-center gap-1.5 px-2 py-1 rounded text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer transition-colors"
        >
          <IconSettings className="w-3.5 h-3.5" />
          <span>Settings</span>
        </button>
      </header>

      {/* Current Site Row */}
      <section className="px-4 py-3.5 border-b border-[var(--border-subtle)] space-y-2.5">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0 flex items-center gap-2">
            <IconGlobe className="w-4 h-4 shrink-0 text-[var(--text-muted)]" />
            <div className="min-w-0">
              <div className="font-medium text-[13px] text-[var(--text-primary)] truncate">
                {currentDomain ?? 'Browser page'}
              </div>
              {matchedAllowlistEntry && matchedAllowlistEntry !== currentDomain && (
                <div className="text-[11px] text-[var(--text-muted)]">
                  Allowlisted via {matchedAllowlistEntry}
                </div>
              )}
            </div>
          </div>

          <span
            className={`shrink-0 text-xs font-medium ${
              !settings.protectionEnabled || isSiteAllowlisted
                ? 'text-[var(--status-warn)]'
                : 'text-[var(--status-ok)]'
            }`}
          >
            {siteStatusLabel}
          </span>
        </div>

        {currentDomain ? (
          <button
            type="button"
            disabled={!loaded || !settings.protectionEnabled}
            onClick={handleToggleSiteAllowlist}
            className="cg-btn-secondary w-full py-1.5 px-3 rounded-md text-xs font-medium cursor-pointer transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isSiteAllowlisted
              ? 'Resume blocking on this site'
              : 'Pause on this site'}
          </button>
        ) : (
          <p className="text-xs text-[var(--text-muted)]">
            Blocking applies to standard http/https websites.
          </p>
        )}
      </section>

      {/* Feature Toggles */}
      <section className="divide-y divide-[var(--border-subtle)] border-b border-[var(--border-subtle)]">
        <div className="px-4 py-3 flex items-center justify-between gap-3">
          <div>
            <div className="font-medium text-[var(--text-primary)]">
              Network blocking
            </div>
            <div className="text-xs text-[var(--text-muted)]">
              Block ad and tracker requests
            </div>
          </div>
          <Switch
            checked={settings.protectionEnabled}
            onChange={handleToggleProtection}
            label="Toggle network blocking"
          />
        </div>

        <div className="px-4 py-3 flex items-center justify-between gap-3">
          <div>
            <div className="font-medium text-[var(--text-primary)]">
              Element hiding
            </div>
            <div className="text-xs text-[var(--text-muted)]">
              Collapse empty ad containers
            </div>
          </div>
          <Switch
            checked={settings.cosmeticEnabled}
            onChange={handleToggleCosmetic}
            disabled={!settings.protectionEnabled}
            label="Toggle element hiding"
          />
        </div>

        <div className="px-4 py-3 flex items-center justify-between gap-3">
          <div>
            <div className="font-medium text-[var(--text-primary)]">
              YouTube video ads
            </div>
            <div className="text-xs text-[var(--text-muted)]">
              Prune player ads &amp; auto-skip fallbacks
            </div>
          </div>
          <Switch
            checked={settings.youtubeAdsEnabled}
            onChange={handleToggleYouTubeAds}
            disabled={!settings.protectionEnabled}
            label="Toggle YouTube video ad blocking"
          />
        </div>
      </section>

      {summary?.lastError && (
        <div className="px-4 py-2 border-b border-[var(--border-subtle)] text-xs bg-[var(--status-warn-bg)] text-[var(--status-warn)]">
          {summary.lastError}
        </div>
      )}

      {/* Footer */}
      <footer className="px-4 py-2.5 bg-[var(--bg-subtle)] flex items-center justify-between text-xs text-[var(--text-secondary)] tabular-nums">
        <span>
          {activeRuleCount.toLocaleString()} rules · {enabledListCount}/{totalListCount} lists
        </span>
        <button
          type="button"
          onClick={handleOpenSettings}
          className="cg-link font-medium hover:underline cursor-pointer"
        >
          Manage rules
        </button>
      </footer>
    </div>
  );

  if (isExtensionRuntime) {
    return popover;
  }

  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-6 gap-3">
      <div className="w-[360px] flex items-center justify-between text-xs">
        <button
          type="button"
          onClick={handleBackPreview}
          className="inline-flex items-center gap-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)] font-medium cursor-pointer"
        >
          <IconArrowLeft className="w-3.5 h-3.5" />
          <span>Back</span>
        </button>
        <span className="text-[var(--text-muted)]">Popup Preview</span>
      </div>
      {popover}
    </div>
  );
}
