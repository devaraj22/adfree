import { type ChangeEvent, useRef } from 'react';
import { Button } from '../../../components/Button';
import { SectionHeader } from '../../../components/SectionHeader';
import { SettingsRow } from '../../../components/SettingsRow';
import { StatusBanner } from '../../../components/StatusBanner';
import { Switch } from '../../../components/Switch';
import type { ExtensionSettings } from '../../../core/types';
import { useTemporaryMessage } from '../../../hooks/useTemporaryMessage';

interface GeneralSectionProps {
  appName: string;
  settings: ExtensionSettings;
  onToggleProtection: (checked: boolean) => void;
  onToggleCosmetic: (checked: boolean) => void;
  onToggleScriptlets: (checked: boolean) => void;
  onToggleYouTubeAds: (checked: boolean) => void;
  onToggleBadgeCount: (checked: boolean) => void;
  onImportSettings: (imported: unknown) => Promise<void>;
}

export function GeneralSection({
  appName,
  settings,
  onToggleProtection,
  onToggleCosmetic,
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
    <div className="space-y-2">
      <SectionHeader
        title="General"
        description={`Control how ${appName} filters ads, trackers, and page elements locally.`}
      />

      <div className="divide-y divide-[var(--border-subtle)]">
        <SettingsRow
          title="Network blocking"
          description="Block ads and trackers using Chrome's built-in engine."
          control={
            <Switch
              checked={settings.protectionEnabled}
              onChange={onToggleProtection}
              label="Toggle network ad and tracker blocking"
            />
          }
        />

        <SettingsRow
          title="Element hiding"
          description="Hide empty ad containers and leftover banners."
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
          title="YouTube ads"
          description="Hide feed, banner, and promoted ads without interrupting YouTube playback."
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
          title="Popup & scriptlet guard"
          description="Block known ad pop-unders on standard web pages."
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
          title="Toolbar badge count"
          description="Show blocked request count on the extension icon."
          control={
            <Switch
              checked={settings.showBadgeCount}
              onChange={onToggleBadgeCount}
              disabled={!settings.protectionEnabled}
              label="Toggle blocked count on toolbar icon"
            />
          }
        />
      </div>

      {/* Backup & Restore */}
      <section className="pt-4 mt-4 border-t border-[var(--border-subtle)] space-y-3">
        <SettingsRow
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

        {message && <StatusBanner tone={message.tone} message={message.text} />}
      </section>
    </div>
  );
}
