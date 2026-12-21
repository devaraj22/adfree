import { FormEvent, useState } from 'react';
import { Switch } from '../../../components/Switch';
import { SUBSCRIPTION_CATALOG } from '../../../config/app.config';
import type { ExtensionSettings } from '../../../core/types';
import { fetchRemoteFilterList } from '../../../services/engine.service';

interface FilterListsSectionProps {
  settings: ExtensionSettings;
  onToggleAutoUpdateRemoteLists: (enabled: boolean) => void;
  onToggleSubscription: (subId: string, enabled: boolean) => void;
  onSaveRemoteOverride: (subId: string, rawContent: string) => Promise<void>;
  onResetRemoteOverride: (subId: string) => Promise<void>;
  onAddCustomSubscription: (name: string, url: string, rawContent: string) => Promise<void>;
  onUpdateCustomSubscription: (id: string, rawContent: string) => Promise<void>;
  onToggleCustomSubscription: (id: string, enabled: boolean) => void;
  onRemoveCustomSubscription: (id: string) => void;
}

export function FilterListsSection({
  settings,
  onToggleAutoUpdateRemoteLists,
  onToggleSubscription,
  onSaveRemoteOverride,
  onResetRemoteOverride,
  onAddCustomSubscription,
  onUpdateCustomSubscription,
  onToggleCustomSubscription,
  onRemoveCustomSubscription,
}: FilterListsSectionProps) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [newListName, setNewListName] = useState('');
  const [newListUrl, setNewListUrl] = useState('');
  const [statusMsg, setStatusMsg] = useState<{ text: string; isError: boolean } | null>(null);

  const handleRefreshBuiltIn = async (subId: string, sourceUrl: string, label: string) => {
    setBusyId(subId);
    setStatusMsg(null);
    try {
      const content = await fetchRemoteFilterList(sourceUrl);
      await onSaveRemoteOverride(subId, content);
      setStatusMsg({ text: `${label} updated from source.`, isError: false });
    } catch (err) {
      setStatusMsg({
        text: err instanceof Error ? err.message : `Failed to update ${label}.`,
        isError: true,
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleResetBuiltIn = async (subId: string, label: string) => {
    setBusyId(subId);
    setStatusMsg(null);
    try {
      await onResetRemoteOverride(subId);
      setStatusMsg({ text: `${label} reset to bundled static ruleset.`, isError: false });
    } catch (err) {
      setStatusMsg({
        text: err instanceof Error ? err.message : `Failed to reset ${label}.`,
        isError: true,
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleRefreshCustom = async (id: string, sourceUrl: string, label: string) => {
    setBusyId(id);
    setStatusMsg(null);
    try {
      const content = await fetchRemoteFilterList(sourceUrl);
      await onUpdateCustomSubscription(id, content);
      setStatusMsg({ text: `${label} updated from source.`, isError: false });
    } catch (err) {
      setStatusMsg({
        text: err instanceof Error ? err.message : `Failed to update ${label}.`,
        isError: true,
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleAddList = async (e: FormEvent) => {
    e.preventDefault();
    const trimmedUrl = newListUrl.trim();
    if (!trimmedUrl) return;

    setBusyId('add-custom');
    setStatusMsg(null);
    try {
      const content = await fetchRemoteFilterList(trimmedUrl);
      const fallbackName = new URL(trimmedUrl).hostname;
      await onAddCustomSubscription(
        newListName.trim() || fallbackName,
        trimmedUrl,
        content
      );
      setNewListName('');
      setNewListUrl('');
      setStatusMsg({ text: 'Custom filter list added and applied.', isError: false });
    } catch (err) {
      setStatusMsg({
        text: err instanceof Error ? err.message : 'Failed to fetch filter list.',
        isError: true,
      });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold text-[var(--text-primary)]">Filter Lists</h2>
        <p className="text-[13px] text-[var(--text-secondary)] mt-1">
          Bundled and custom Adblock Plus filter lists compiled locally into Manifest V3 rules.
        </p>
      </div>

      {statusMsg && (
        <div
          className={`px-3.5 py-2.5 rounded-md text-xs font-medium border border-[var(--border-subtle)] ${
            statusMsg.isError
              ? 'bg-[var(--status-danger-bg)] text-[var(--status-danger)]'
              : 'bg-[var(--status-ok-bg)] text-[var(--status-ok)]'
          }`}
        >
          {statusMsg.text}
        </div>
      )}

      <div className="cg-surface rounded-lg p-4 flex items-center justify-between gap-4">
        <div>
          <div className="text-[14px] font-medium text-[var(--text-primary)]">
            Auto-refresh remote filter lists
          </div>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            Bundled lists make zero network requests. When you update a built-in list or add a custom HTTPS subscription, AdFree refreshes it every 12 hours unless turned off.
          </p>
        </div>
        <Switch
          checked={settings.autoUpdateRemoteLists}
          onChange={onToggleAutoUpdateRemoteLists}
          label="Toggle automatic remote filter list refresh"
        />
      </div>

      <div className="cg-surface rounded-lg divide-y divide-[var(--border-subtle)]">
        {SUBSCRIPTION_CATALOG.map((sub) => {
          const enabled = settings.enabledSubscriptions[sub.id] ?? sub.enabled;
          const override = settings.remoteOverrides[sub.id];
          const updatedLabel = override
            ? `Remote override (${new Date(override.lastUpdated).toLocaleDateString()})`
            : `Bundled (${sub.version})`;

          return (
            <div key={sub.id} className="p-4 flex items-start justify-between gap-4">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[14px] font-medium text-[var(--text-primary)]">
                    {sub.name}
                  </span>
                  <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                    {override
                      ? 'Dynamic ruleset'
                      : sub.staticRuleCount
                        ? `${sub.staticRuleCount.toLocaleString()} static rules`
                        : sub.bucket === 'static'
                          ? 'Built-in ruleset'
                          : 'Dynamic ruleset'}
                  </span>
                </div>
                <p className="text-[13px] text-[var(--text-secondary)]">{sub.description}</p>
                <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-muted)]">
                  <span>License: {sub.license}</span>
                  <span>·</span>
                  <span>{updatedLabel}</span>
                  <span>·</span>
                  <button
                    type="button"
                    disabled={busyId !== null}
                    onClick={() => void handleRefreshBuiltIn(sub.id, sub.sourceUrl, sub.name)}
                    className="cg-link font-medium hover:underline cursor-pointer disabled:opacity-50"
                  >
                    {busyId === sub.id ? 'Updating...' : 'Check for updates'}
                  </button>
                  {override && (
                    <>
                      <span>·</span>
                      <button
                        type="button"
                        disabled={busyId !== null}
                        onClick={() => void handleResetBuiltIn(sub.id, sub.name)}
                        className="text-[var(--text-secondary)] font-medium hover:underline cursor-pointer disabled:opacity-50"
                      >
                        Reset to bundled
                      </button>
                    </>
                  )}
                </div>
              </div>

              <Switch
                checked={enabled}
                onChange={(val) => onToggleSubscription(sub.id, val)}
                label={`Toggle ${sub.name}`}
              />
            </div>
          );
        })}
      </div>

      {/* Custom Remote Subscriptions */}
      <div className="space-y-3">
        <h3 className="text-[14px] font-medium text-[var(--text-primary)]">
          Custom Subscriptions
        </h3>

        <form onSubmit={(e) => void handleAddList(e)} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
          <input
            type="text"
            value={newListName}
            onChange={(e) => setNewListName(e.target.value)}
            placeholder="List name (optional)"
            aria-label="Filter list name"
            className="cg-input sm:col-span-4 rounded-md px-3 py-2 text-[13px]"
          />
          <input
            type="url"
            required
            value={newListUrl}
            onChange={(e) => setNewListUrl(e.target.value)}
            placeholder="https://example.org/filters.txt"
            aria-label="HTTPS filter list URL"
            className="cg-input sm:col-span-6 rounded-md px-3 py-2 text-[13px] font-mono"
          />
          <button
            type="submit"
            disabled={busyId !== null}
            className="cg-btn-primary sm:col-span-2 px-3 py-2 rounded-md text-[13px] font-medium cursor-pointer disabled:opacity-50"
          >
            {busyId === 'add-custom' ? 'Adding...' : 'Add list'}
          </button>
        </form>

        {settings.customSubscriptions.length > 0 && (
          <div className="cg-surface rounded-lg divide-y divide-[var(--border-subtle)]">
            {settings.customSubscriptions.map((custom) => (
              <div key={custom.id} className="p-3.5 flex items-center justify-between gap-4">
                <div className="min-w-0 space-y-0.5">
                  <div className="text-[13px] font-medium text-[var(--text-primary)] truncate">
                    {custom.name}
                  </div>
                  <div className="text-xs font-mono text-[var(--text-muted)] truncate">
                    {custom.sourceUrl}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
                    <span>Updated {new Date(custom.lastUpdated).toLocaleDateString()}</span>
                    <span>·</span>
                    <button
                      type="button"
                      disabled={busyId !== null}
                      onClick={() =>
                        void handleRefreshCustom(custom.id, custom.sourceUrl, custom.name)
                      }
                      className="cg-link font-medium hover:underline cursor-pointer disabled:opacity-50"
                    >
                      {busyId === custom.id ? 'Updating...' : 'Check for updates'}
                    </button>
                  </div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <button
                    type="button"
                    onClick={() => onRemoveCustomSubscription(custom.id)}
                    className="text-xs font-medium text-[var(--status-danger)] hover:underline cursor-pointer"
                  >
                    Remove
                  </button>
                  <Switch
                    checked={custom.enabled}
                    onChange={(val) => onToggleCustomSubscription(custom.id, val)}
                    label={`Toggle ${custom.name}`}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
