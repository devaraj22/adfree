import { ChangeEvent, useRef, useState } from 'react';
import { Switch } from '../../../components/Switch';
import type { ExtensionSettings, QuotaUsage } from '../../../core/types';

interface GeneralSectionProps {
  appName: string;
  settings: ExtensionSettings;
  activeRuleCount: number;
  quota: QuotaUsage;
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
  activeRuleCount,
  quota,
  onToggleProtection,
  onToggleCosmetic,
  onToggleScriptlets,
  onToggleYouTubeAds,
  onToggleBadgeCount,
  onImportSettings,
}: GeneralSectionProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [transferMessage, setTransferMessage] = useState<string | null>(null);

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
      setTransferMessage('Settings imported and applied.');
    } catch (err) {
      setTransferMessage(
        err instanceof Error && err.message && !err.message.includes('JSON')
          ? err.message
          : 'Could not import file. Ensure it is valid JSON.'
      );
    } finally {
      e.target.value = '';
      setTimeout(() => setTransferMessage(null), 3000);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold text-[var(--text-primary)]">General</h2>
        <p className="text-[13px] text-[var(--text-secondary)] mt-1">
          Configure how {appName} filters network requests, scripts, and page elements across websites.
        </p>
      </div>

      <div className="cg-surface rounded-lg divide-y divide-[var(--border-subtle)]">
        <div className="p-4 flex items-center justify-between gap-4">
          <div>
            <div className="text-[14px] font-medium text-[var(--text-primary)]">
              Network ad and tracker blocking
            </div>
            <p className="text-[13px] text-[var(--text-secondary)] mt-0.5">
              Enforces static and dynamic rules natively via Chrome Declarative Net Request.
            </p>
          </div>
          <Switch
            checked={settings.protectionEnabled}
            onChange={onToggleProtection}
            label="Toggle network ad and tracker blocking"
          />
        </div>

        <div className="p-4 flex items-center justify-between gap-4">
          <div>
            <div className="text-[14px] font-medium text-[var(--text-primary)]">
              Cosmetic element hiding
            </div>
            <p className="text-[13px] text-[var(--text-secondary)] mt-0.5">
              Applies domain-scoped stylesheets and text filters to collapse leftover ad slots.
            </p>
          </div>
          <Switch
            checked={settings.cosmeticEnabled}
            onChange={onToggleCosmetic}
            disabled={!settings.protectionEnabled}
            label="Toggle cosmetic element hiding"
          />
        </div>

        <div className="p-4 flex items-center justify-between gap-4">
          <div>
            <div className="text-[14px] font-medium text-[var(--text-primary)]">
              YouTube video ad protection
            </div>
            <p className="text-[13px] text-[var(--text-secondary)] mt-0.5">
              Blocks YouTube ad endpoints, prunes player &amp; feed ad data, hides ad slots, and auto-skips video ads with audio/speed restore.
            </p>
          </div>
          <Switch
            checked={settings.youtubeAdsEnabled}
            onChange={onToggleYouTubeAds}
            disabled={!settings.protectionEnabled}
            label="Toggle YouTube video ad protection"
          />
        </div>

        <div className="p-4 flex items-center justify-between gap-4">
          <div>
            <div className="text-[14px] font-medium text-[var(--text-primary)]">
              Video &amp; popup scriptlet protection
            </div>
            <p className="text-[13px] text-[var(--text-secondary)] mt-0.5">
              Blocks known ad pop-under redirects and sets basic anti-adblock bait flags locally.
            </p>
          </div>
          <Switch
            checked={settings.scriptletsEnabled}
            onChange={onToggleScriptlets}
            disabled={!settings.protectionEnabled}
            label="Toggle video and popup scriptlet protection"
          />
        </div>

        <div className="p-4 flex items-center justify-between gap-4">
          <div>
            <div className="text-[14px] font-medium text-[var(--text-primary)]">
              Show blocked count on toolbar icon
            </div>
            <p className="text-[13px] text-[var(--text-secondary)] mt-0.5">
              Displays the native per-tab blocked request count on the extension badge.
            </p>
          </div>
          <Switch
            checked={settings.showBadgeCount}
            onChange={onToggleBadgeCount}
            disabled={!settings.protectionEnabled}
            label="Toggle blocked count on toolbar icon"
          />
        </div>
      </div>

      <div className="cg-surface rounded-lg p-4 grid grid-cols-1 sm:grid-cols-3 gap-4 text-[13px]">
        <div>
          <div className="text-xs text-[var(--text-muted)]">Active DNR rules</div>
          <div className="mt-1 text-base font-semibold tabular-nums text-[var(--text-primary)]">
            {activeRuleCount.toLocaleString()}
          </div>
        </div>
        <div>
          <div className="text-xs text-[var(--text-muted)]">Cosmetic selectors</div>
          <div className="mt-1 text-base font-semibold tabular-nums text-[var(--text-primary)]">
            {quota.cosmeticCount.toLocaleString()}
          </div>
        </div>
        <div>
          <div className="text-xs text-[var(--text-muted)]">Allowlisted sites</div>
          <div className="mt-1 text-base font-semibold tabular-nums text-[var(--text-primary)]">
            {settings.allowlist.length.toLocaleString()}
          </div>
        </div>
      </div>

      <div className="cg-surface rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-[14px] font-medium text-[var(--text-primary)]">
            Backup &amp; Restore
          </div>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            Export or import your allowlist, filter selections, and custom rules.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            onChange={(e) => void handleImport(e)}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="cg-btn-secondary px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer"
          >
            Import JSON
          </button>
          <button
            type="button"
            onClick={handleExport}
            className="cg-btn-secondary px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer"
          >
            Export JSON
          </button>
        </div>
      </div>

      {transferMessage && (
        <div className="px-3.5 py-2 rounded-md text-xs font-medium bg-[var(--bg-subtle)] text-[var(--text-primary)] border border-[var(--border-subtle)]">
          {transferMessage}
        </div>
      )}
    </div>
  );
}
