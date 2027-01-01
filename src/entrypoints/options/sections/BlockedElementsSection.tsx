import { type FormEvent, useMemo, useState } from 'react';
import { Button } from '../../../components/Button';
import { IconPandaMascot } from '../../../components/Icons';
import { SectionHeader } from '../../../components/SectionHeader';
import { StatusBanner } from '../../../components/StatusBanner';
import {
  buildHiddenRuleLine,
  clearAllHiddenRules,
  groupHiddenEntriesByDomain,
  parseHiddenEntries,
  removeHiddenRuleLine,
  replaceHiddenRuleSelector,
} from '../../../core/custom-cosmetic';
import type { ExtensionSettings } from '../../../core/types';
import { useTemporaryMessage } from '../../../hooks/useTemporaryMessage';
import { findMatchingAllowlistEntry } from '../../../services/cosmetic-runtime.service';

interface BlockedElementsSectionProps {
  settings: ExtensionSettings;
  onSaveCustomRules: (nextRaw: string) => Promise<void>;
}

export function BlockedElementsSection({
  settings,
  onSaveCustomRules,
}: BlockedElementsSectionProps) {
  const [search, setSearch] = useState('');
  const [domainInput, setDomainInput] = useState('');
  const [selectorInput, setSelectorInput] = useState('');
  const [editingLine, setEditingLine] = useState<number | null>(null);
  const [editingValue, setEditingValue] = useState('');
  const { message, show } = useTemporaryMessage(3500);

  const entries = useMemo(
    () => parseHiddenEntries(settings.customRulesRaw),
    [settings.customRulesRaw]
  );

  const groupedEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = q
      ? entries.filter(
          (entry) =>
            entry.domainLabel.toLowerCase().includes(q) ||
            entry.selector.toLowerCase().includes(q)
        )
      : entries;
    return groupHiddenEntriesByDomain(filtered);
  }, [entries, search]);

  const handleRemove = async (lineIndex: number, raw: string) => {
    if (editingLine === lineIndex) {
      setEditingLine(null);
      setEditingValue('');
    }
    await onSaveCustomRules(removeHiddenRuleLine(settings.customRulesRaw, lineIndex));
    show(`Unhidden: ${raw}`, 'ok');
  };

  const handleClearAll = async () => {
    setEditingLine(null);
    setEditingValue('');
    await onSaveCustomRules(clearAllHiddenRules(settings.customRulesRaw));
    show('Removed all manually hidden elements.', 'ok');
  };

  const handleStartEdit = (lineIndex: number, selector: string) => {
    setEditingLine(lineIndex);
    setEditingValue(selector);
  };

  const handleSaveEdit = async (lineIndex: number) => {
    const res = replaceHiddenRuleSelector(
      settings.customRulesRaw,
      lineIndex,
      editingValue
    );
    if (!res.ok) {
      show(res.error, 'error', 5000);
      return;
    }
    await onSaveCustomRules(res.nextRaw);
    setEditingLine(null);
    setEditingValue('');
    show('Selector updated.', 'ok');
  };

  const handleAdd = async (e: FormEvent) => {
    e.preventDefault();
    const built = buildHiddenRuleLine(domainInput, selectorInput);
    if (!built.ok) {
      show(built.error, 'error', 5000);
      return;
    }

    const existing = settings.customRulesRaw.split(/\r?\n/).map((l) => l.trim());
    if (existing.includes(built.ruleLine)) {
      show('That hidden element rule already exists.', 'neutral');
      return;
    }

    const sep =
      settings.customRulesRaw.length === 0 || settings.customRulesRaw.endsWith('\n')
        ? ''
        : '\n';
    await onSaveCustomRules(`${settings.customRulesRaw}${sep}${built.ruleLine}\n`);
    setDomainInput('');
    setSelectorInput('');
    show(`Added hidden element rule: ${built.ruleLine}`, 'ok');
  };

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Blocked Elements"
        description="Grouped by website. Search, edit selectors, add new rules, or unhide any element you picked."
        action={
          entries.length > 0 ? (
            <Button variant="danger" size="sm" onClick={() => void handleClearAll()}>
              Clear all
            </Button>
          ) : undefined
        }
      />

      {(!settings.protectionEnabled || !settings.cosmeticEnabled) && (
        <StatusBanner
          tone="neutral"
          message={
            !settings.protectionEnabled
              ? 'Network blocking is paused — hidden elements will reappear until protection is resumed.'
              : 'Element hiding is currently turned off in Features — turn it on to apply these rules.'
          }
        />
      )}

      {/* Manual Add Form */}
      <form
        onSubmit={(e) => void handleAdd(e)}
        className="grid grid-cols-1 sm:grid-cols-[180px_1fr_auto] gap-2.5"
      >
        <input
          type="text"
          value={domainInput}
          onChange={(e) => setDomainInput(e.target.value)}
          placeholder="Site (optional, e.g. site.com)"
          aria-label="Website hostname for hidden element"
          className="af-input rounded-[10px] px-3 py-2 text-[13px]"
        />
        <input
          type="text"
          value={selectorInput}
          onChange={(e) => setSelectorInput(e.target.value)}
          placeholder="CSS selector (e.g. .sidebar-promo)"
          aria-label="CSS selector to hide"
          className="af-input rounded-[10px] px-3 py-2 text-[13px] font-mono"
        />
        <Button type="submit" variant="primary" size="md">
          Hide
        </Button>
      </form>

      {message && <StatusBanner tone={message.tone} message={message.text} />}

      {/* Search */}
      {entries.length > 0 && (
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={`Search ${entries.length} hidden element${entries.length === 1 ? '' : 's'} across ${groupedEntries.length} group${groupedEntries.length === 1 ? '' : 's'}…`}
          aria-label="Search hidden elements"
          className="af-input w-full rounded-[10px] px-3.5 py-2 text-[13px]"
        />
      )}

      {/* Grouped Domain Cards */}
      {entries.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-subtle)] px-5 py-8 text-center space-y-2">
          <IconPandaMascot className="w-24 h-auto mx-auto opacity-95" />
          <p className="text-[13.5px] font-medium text-[var(--text-primary)]">
            No hidden elements yet
          </p>
          <p className="text-[12.5px] text-[var(--text-secondary)]">
            Open the AdFree popup on any website and click{' '}
            <strong>Block element manually</strong> (use <strong>↑ / ↓</strong> to select
            parent or child containers), or add a CSS selector above.
          </p>
        </div>
      ) : groupedEntries.length === 0 ? (
        <p className="text-[13px] text-[var(--text-muted)] py-4 text-center">
          No hidden elements match &ldquo;{search}&rdquo;.
        </p>
      ) : (
        <div className="space-y-3">
          {groupedEntries.map((group) => {
            const allowlistedBy =
              group.domainKey !== '*'
                ? findMatchingAllowlistEntry(settings.allowlist, group.domainKey)
                : null;
            return (
              <section
                key={group.domainKey}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden"
              >
                <div className="px-4 py-2.5 bg-[var(--bg-subtle)] border-b border-[var(--border-subtle)] flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 min-w-0 flex-wrap">
                    <span className="text-[13px] font-semibold text-[var(--text-primary)] truncate">
                      {group.domainLabel}
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-mono bg-[var(--accent-soft)] text-[var(--accent-ink)] border border-[var(--border-accent)]">
                      {group.items.length}
                    </span>
                    {allowlistedBy && (
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-[var(--status-warn-bg)] text-[var(--status-warn)] border border-[var(--border-subtle)]">
                        Paused via Allowlist
                      </span>
                    )}
                  </div>
                </div>

                <ul className="divide-y divide-[var(--border-subtle)] m-0 p-0 list-none">
                  {group.items.map((entry) => {
                    const isEditing = editingLine === entry.lineIndex;
                    return (
                      <li
                        key={`${entry.lineIndex}-${entry.raw}`}
                        className="px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-[var(--accent-tint)] transition-colors"
                      >
                        <div className="min-w-0 flex-1">
                          {isEditing ? (
                            <div className="flex items-center gap-2">
                              <input
                                type="text"
                                value={editingValue}
                                onChange={(e) => setEditingValue(e.target.value)}
                                aria-label="Edit CSS selector"
                                className="af-input flex-1 min-w-0 rounded-lg px-2.5 py-1 text-[12.5px] font-mono"
                              />
                              <Button
                                variant="primary"
                                size="sm"
                                onClick={() => void handleSaveEdit(entry.lineIndex)}
                              >
                                Save
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => {
                                  setEditingLine(null);
                                  setEditingValue('');
                                }}
                              >
                                Cancel
                              </Button>
                            </div>
                          ) : (
                            <div className="flex items-center gap-2 min-w-0">
                              <code className="font-mono text-[12.5px] text-[var(--text-primary)] truncate">
                                {entry.selector}
                              </code>
                              {entry.kind === 'procedural' && (
                                <span className="shrink-0 px-2 py-0.5 rounded-full text-[10.5px] font-medium bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
                                  text rule
                                </span>
                              )}
                            </div>
                          )}
                        </div>

                        {!isEditing && (
                          <div className="shrink-0 flex items-center gap-1">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleStartEdit(entry.lineIndex, entry.selector)}
                            >
                              Edit
                            </Button>
                            <Button
                              variant="danger"
                              size="sm"
                              onClick={() => void handleRemove(entry.lineIndex, entry.raw)}
                            >
                              Unhide
                            </Button>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
