import { type ChangeEvent, useRef } from 'react';
import { Button } from '../../../components/Button';
import {
  IconArchive,
  IconCheckCircle,
  IconCookie,
  IconEyeOff,
  IconHash,
  IconPandaMascot,
  IconPlaySquare,
  IconShield,
  IconZap,
} from '../../../components/Icons';
import { SectionHeader } from '../../../components/SectionHeader';
import { SettingsRow } from '../../../components/SettingsRow';
import { StatusBanner } from '../../../components/StatusBanner';
import { Switch } from '../../../components/Switch';
import type { ExtensionSettings } from '../../../core/types';
import { useTemporaryMessage } from '../../../hooks/useTemporaryMessage';

// Set true when ready to expose JSON Backup & Restore in the Settings webpage
const SHOW_BACKUP_RESTORE = false;

interface GeneralSectionProps {
  appName: string;
  settings: ExtensionSettings;
  annoyancesEnabled: boolean;
  onToggleProtection: (checked: boolean) => void;
  onToggleCosmetic: (checked: boolean) => void;
  onToggleAnnoyances: (checked: boolean) => void;
  onToggleScriptlets: (checked: boolean) => void;
  onToggleYouTubeAds: (checked: boolean) => void;
  onToggleBadgeCount: (checked: boolean) => void;
  onImportSettings: (imported: unknown) => Promise<void>;
}

export function GeneralSection({
  appName,
  settings,
  annoyancesEnabled,
  onToggleProtection,
  onToggleCosmetic,
  onToggleAnnoyances,
  onToggleScriptlets,
  onToggleYouTubeAds,
  onToggleBadgeCount,
  onImportSettings,
}: GeneralSectionProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const { message, show } = useTemporaryMessage(3500);

  const handleExport = () => {
    const payload = {
      protectionEnabled: settings.protectionEnabled,
      cosmeticEnabled: settings.cosmeticEnabled,
      scriptletsEnabled: settings.scriptletsEnabled,
      youtubeAdsEnabled: settings.youtubeAdsEnabled,
      showBadgeCount: settings.showBadgeCount,
      autoUpdateRemoteLists: settings.autoUpdateRemoteLists,
      allowlist: settings.allowlist,
      customRulesRaw: settings.customRulesRaw,
      enabledSubscriptions: settings.enabledSubscriptions,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${appName.toLowerCase()}-settings.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleImport = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed: unknown = JSON.parse(text);
      await onImportSettings(parsed);
      show('Settings imported and applied.', 'ok');
    } catch (err) {
      const text =
        err instanceof Error && err.message && !err.message.includes('JSON')
          ? err.message
          : 'Could not import file. Ensure it is valid JSON.';
      show(text, 'error', 5000);
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="space-y-4">
      <div className="af-hero-banner px-6 py-5 sm:px-7 sm:py-6 flex flex-col sm:flex-row items-center gap-5 sm:gap-8">
        <IconPandaMascot className="w-[128px] sm:w-[152px] h-auto af-mascot-float" />
        <div className="space-y-2.5 text-center sm:text-left min-w-0 flex-1">
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-medium tracking-[0.04em] uppercase bg-[var(--accent-soft)] text-[var(--accent-ink)] border border-[var(--border-accent)]">
            Local-first protection
          </span>
          <h2 className="text-[22px] sm:text-[24px] font-bold tracking-[-0.025em] leading-[1.2] text-[var(--text-primary)]">
            Browse peacefully. Fewer ads.
          </h2>
          <p className="text-[13px] leading-relaxed text-[var(--text-secondary)] max-w-[460px]">
            {appName} blocks ads, trackers, and distracting overlays directly inside
            Chrome — no accounts, no telemetry, and gentle on your browser.
          </p>
          <div className="pt-1 flex flex-wrap items-center justify-center sm:justify-start gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11.5px] font-medium bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
              <IconCheckCircle className="w-3.5 h-3.5 text-[var(--status-ok)]" />
              Local-first
            </span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11.5px] font-medium bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
              <IconCheckCircle className="w-3.5 h-3.5 text-[var(--status-ok)]" />
              Fast &amp; lightweight
            </span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11.5px] font-medium bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
              <IconCheckCircle className="w-3.5 h-3.5 text-[var(--status-ok)]" />
              Privacy protected
            </span>
          </div>
        </div>
      </div>

      <SectionHeader
        title="Features"
        description={`Choose what ${appName} takes care of while you browse.`}
      />

      <div className="space-y-3 af-stagger">
        <SettingsRow
          card
          icon={
            <div className="w-10 h-10 rounded-xl af-badge-blue flex items-center justify-center">
              <IconShield className="w-5 h-5" />
            </div>
          }
          title="Network blocking"
          description="Blocks ads and trackers using Chrome's built-in engine."
          control={
            <Switch
              checked={settings.protectionEnabled}
              onChange={onToggleProtection}
              label="Toggle network ad and tracker blocking"
            />
          }
        />

        <SettingsRow
          card
          icon={
            <div className="w-10 h-10 rounded-xl af-badge-violet flex items-center justify-center">
              <IconEyeOff className="w-5 h-5" />
            </div>
          }
          title="Element hiding"
          description="Hides empty ad containers and leftover banners cleanly."
          control={
            <Switch
              checked={settings.cosmeticEnabled}
              onChange={onToggleCosmetic}
              disabled={!settings.protectionEnabled}
              label="Toggle cosmetic element hiding"
            />
          }
        />

        <SettingsRow
          card
          icon={
            <div className="w-10 h-10 rounded-xl af-badge-amber flex items-center justify-center">
              <IconCookie className="w-5 h-5" />
            </div>
          }
          title="Cookie banner & popup blocker"
          description="Hides cookie consent banners, newsletter modals, and promotional overlays."
          control={
            <Switch
              checked={annoyancesEnabled}
              onChange={onToggleAnnoyances}
              disabled={!settings.protectionEnabled}
              label="Toggle cookie banner and popup blocker"
            />
          }
        />

        <SettingsRow
          card
          icon={
            <div className="w-10 h-10 rounded-xl af-badge-rose flex items-center justify-center">
              <IconPlaySquare className="w-5 h-5" />
            </div>
          }
          title="YouTube ads"
          description="Hides feed, banner, and promoted ads without interrupting YouTube playback."
          control={
            <Switch
              checked={settings.youtubeAdsEnabled}
              onChange={onToggleYouTubeAds}
              disabled={!settings.protectionEnabled}
              label="Toggle YouTube video ad protection"
            />
          }
        />

        <SettingsRow
          card
          icon={
            <div className="w-10 h-10 rounded-xl af-badge-amber flex items-center justify-center">
              <IconZap className="w-5 h-5" />
            </div>
          }
          title="Popup & scriptlet guard"
          description="Blocks known ad pop-unders on standard web pages."
          control={
            <Switch
              checked={settings.scriptletsEnabled}
              onChange={onToggleScriptlets}
              disabled={!settings.protectionEnabled}
              label="Toggle video and popup scriptlet protection"
            />
          }
        />

        <SettingsRow
          card
          icon={
            <div className="w-10 h-10 rounded-xl af-badge-emerald flex items-center justify-center">
              <IconHash className="w-5 h-5" />
            </div>
          }
          title="Toolbar badge count"
          description="Shows blocked request count on the extension icon."
          control={
            <Switch
              checked={settings.showBadgeCount}
              onChange={onToggleBadgeCount}
              disabled={!settings.protectionEnabled}
              label="Toggle blocked count on toolbar icon"
            />
          }
        />

      {SHOW_BACKUP_RESTORE && (
        <SettingsRow
          card
          icon={
            <div className="w-10 h-10 rounded-xl af-badge-slate flex items-center justify-center">
              <IconArchive className="w-5 h-5" />
            </div>
          }
          title="Backup & Restore"
          description="Export or import your allowlist, list selections, and custom rules as JSON."
          control={
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                onChange={(e) => void handleImport(e)}
                className="hidden"
              />
              <Button
                variant="secondary"
                size="sm"
                onClick={() => fileInputRef.current?.click()}
              >
                Import
              </Button>
              <Button variant="secondary" size="sm" onClick={handleExport}>
                Export
              </Button>
            </>
          }
        />
      )}
      </div>

      {message && <StatusBanner tone={message.tone} message={message.text} />}
    </div>
  );
}
