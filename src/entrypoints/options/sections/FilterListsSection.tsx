import { type FormEvent, useState } from 'react';
import { Button } from '../../../components/Button';
import { SectionHeader } from '../../../components/SectionHeader';
import { SettingsRow } from '../../../components/SettingsRow';
import { StatusBanner } from '../../../components/StatusBanner';
import { Switch } from '../../../components/Switch';
import { SUBSCRIPTION_CATALOG } from '../../../config/app.config';
import type { ExtensionSettings } from '../../../core/types';
import { useTemporaryMessage } from '../../../hooks/useTemporaryMessage';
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
  const { message, show, clear } = useTemporaryMessage(4500);

  const handleRefreshBuiltIn = async (subId: string, sourceUrl: string, label: string) => {
    setBusyId(subId);
    clear();
    try {
      const content = await fetchRemoteFilterList(sourceUrl);
      await onSaveRemoteOverride(subId, content);
      show(`${label} updated from source.`, 'ok');
    } catch (err) {
      show(
        err instanceof Error ? err.message : `Failed to update ${label}.`,
        'error',
        null
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleResetBuiltIn = async (subId: string, label: string) => {
    setBusyId(subId);
    clear();
    try {
      await onResetRemoteOverride(subId);
      show(`${label} reset to bundled snapshot.`, 'ok');
    } catch (err) {
      show(
        err instanceof Error ? err.message : `Failed to reset ${label}.`,
        'error',
        null
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleRefreshCustom = async (id: string, sourceUrl: string, label: string) => {
    setBusyId(id);
    clear();
    try {
      const content = await fetchRemoteFilterList(sourceUrl);
      await onUpdateCustomSubscription(id, content);
      show(`${label} updated from source.`, 'ok');
    } catch (err) {
      show(
        err instanceof Error ? err.message : `Failed to update ${label}.`,
        'error',
        null
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleAddList = async (e: FormEvent) => {
    e.preventDefault();
    const trimmedUrl = newListUrl.trim();
    if (!trimmedUrl) return;

    setBusyId('add-custom');
    clear();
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
      show('Custom filter list added.', 'ok');
    } catch (err) {
      show(
        err instanceof Error ? err.message : 'Failed to fetch filter list.',
        'error',
        null
      );
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-2">
      <SectionHeader
        title="Filter Lists"
        description="Built-in lists ship inside the extension and make zero network requests unless you check for updates."
      />

      {message && (
        <div className="pt-2">
          <StatusBanner tone={message.tone} message={message.text} />
        </div>
      )}

      <div className="divide-y divide-[var(--border-subtle)]">
        {SUBSCRIPTION_CATALOG.map((sub) => {
          const enabled = settings.enabledSubscriptions[sub.id] ?? sub.enabled;
          const override = settings.remoteOverrides[sub.id];
          const countLabel = override
            ? 'Remote override'
            : sub.staticRuleCount
              ? `${sub.staticRuleCount.toLocaleString()} rules`
              : 'Built-in';
          const updatedLabel = override
            ? `Updated ${new Date(override.lastUpdated).toLocaleDateString()}`
            : `Bundled ${sub.version}`;

          return (
            <SettingsRow
              key={sub.id}
              title={
                <span className="inline-flex flex-wrap items-baseline gap-2">
                  <span>{sub.name}</span>
                  <span className="text-[11.5px] font-normal text-[var(--text-muted)] tabular-nums">
                    {countLabel}
                  </span>
                </span>
              }
              description={sub.description}
              meta={
                <>
                  <span>{sub.license}</span>
                  <span aria-hidden="true">·</span>
                  <span>{updatedLabel}</span>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    disabled={busyId !== null}
                    onClick={() =>
                      void handleRefreshBuiltIn(sub.id, sub.sourceUrl, sub.name)
                    }
                    className="af-link font-medium cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    {busyId === sub.id ? 'Updating…' : 'Update'}
                  </button>
                  {override && (
                    <>
                      <span aria-hidden="true">·</span>
                      <button
                        type="button"
                        disabled={busyId !== null}
                        onClick={() => void handleResetBuiltIn(sub.id, sub.name)}
                        className="af-link font-medium cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                      >
                        Reset
                      </button>
                    </>
                  )}
                </>
              }
              control={
                <Switch
                  checked={enabled}
                  onChange={(val) => onToggleSubscription(sub.id, val)}
                  label={`Toggle ${sub.name}`}
                />
              }
            />
          );
        })}
      </div>

      {/* Custom Subscriptions & Remote Updates */}
      <section className="pt-6 mt-4 border-t border-[var(--border-subtle)] space-y-4">
        <SettingsRow
          title="Auto-refresh remote lists"
          description="Refreshes updated built-in or custom HTTPS lists every 12 hours."
          control={
            <Switch
              checked={settings.autoUpdateRemoteLists}
              onChange={onToggleAutoUpdateRemoteLists}
              label="Toggle automatic remote filter list refresh"
            />
          }
        />

        <div className="pt-4 border-t border-[var(--border-subtle)] space-y-3">
          <h3 className="text-[13.5px] font-semibold text-[var(--text-primary)]">
            Custom Subscriptions
          </h3>

        <form
          onSubmit={(e) => void handleAddList(e)}
          className="grid grid-cols-1 sm:grid-cols-12 gap-2"
        >
          <input
            type="text"
            value={newListName}
            onChange={(e) => setNewListName(e.target.value)}
            placeholder="Name (optional)"
            aria-label="Filter list name"
            className="af-input sm:col-span-4 rounded-[6px] px-3 py-1.5 text-[12.5px]"
          />
          <input
            type="url"
            required
            value={newListUrl}
            onChange={(e) => setNewListUrl(e.target.value)}
            placeholder="https://example.org/filters.txt"
            aria-label="HTTPS filter list URL"
            className="af-input sm:col-span-6 rounded-[6px] px-3 py-1.5 text-[12.5px] font-mono"
          />
          <Button
            type="submit"
            variant="primary"
            size="md"
            disabled={busyId !== null}
            className="sm:col-span-2"
          >
            {busyId === 'add-custom' ? 'Adding…' : 'Add list'}
          </Button>
        </form>

        {settings.customSubscriptions.length > 0 && (
          <div className="divide-y divide-[var(--border-subtle)]">
            {settings.customSubscriptions.map((custom) => (
              <SettingsRow
                key={custom.id}
                title={custom.name}
                meta={
                  <>
                    <span className="font-mono truncate max-w-[300px]">
                      {custom.sourceUrl}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      Updated {new Date(custom.lastUpdated).toLocaleDateString()}
                    </span>
                    <span aria-hidden="true">·</span>
                    <button
                      type="button"
                      disabled={busyId !== null}
                      onClick={() =>
                        void handleRefreshCustom(
                          custom.id,
                          custom.sourceUrl,
                          custom.name
                        )
                      }
                      className="af-link font-medium cursor-pointer disabled:opacity-45"
                    >
                      {busyId === custom.id ? 'Updating…' : 'Update'}
                    </button>
                  </>
                }
                control={
                  <>
                    <Button
                      variant="danger"
                      size="sm"
                      onClick={() => onRemoveCustomSubscription(custom.id)}
                    >
                      Remove
                    </Button>
                    <Switch
                      checked={custom.enabled}
                      onChange={(val) => onToggleCustomSubscription(custom.id, val)}
                      label={`Toggle ${custom.name}`}
                    />
                  </>
                }
              />
            ))}
          </div>
        )}
        </div>
      </section>
    </div>
  );
}
