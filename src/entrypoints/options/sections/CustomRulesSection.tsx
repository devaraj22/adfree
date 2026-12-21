import { useEffect, useMemo, useState } from 'react';
import { APP_DEFAULTS } from '../../../config/app.config';
import { parseFilterList } from '../../../core/parser/abp-parser';

interface CustomRulesSectionProps {
  savedRaw: string;
  onSave: (nextRaw: string) => Promise<void>;
}

export function CustomRulesSection({ savedRaw, onSave }: CustomRulesSectionProps) {
  const [draft, setDraft] = useState(savedRaw);
  const [isEditing, setIsEditing] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!isEditing) {
      setDraft(savedRaw);
    }
  }, [savedRaw, isEditing]);

  const parsed = useMemo(() => parseFilterList(draft, 'custom'), [draft]);
  const isDirty = draft !== savedRaw;

  const handleSave = async () => {
    await onSave(draft);
    setIsEditing(false);
    setSaveMessage('Custom rules saved and applied.');
    setTimeout(() => setSaveMessage(null), 2500);
  };

  const handleReset = () => {
    setIsEditing(true);
    setDraft(APP_DEFAULTS.customRulesTemplate);
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-semibold text-[var(--text-primary)]">Custom Rules</h2>
        <p className="text-[13px] text-[var(--text-secondary)] mt-1">
          Write personal Adblock Plus syntax rules. Comments begin with{' '}
          <code className="font-mono">!</code> and exceptions begin with{' '}
          <code className="font-mono">@@</code>.
        </p>
      </div>

      <div className="cg-surface rounded-lg overflow-hidden">
        <textarea
          value={draft}
          onChange={(e) => {
            setIsEditing(true);
            setDraft(e.target.value);
          }}
          spellCheck={false}
          rows={12}
          aria-label="Custom filter rules"
          className="w-full p-4 bg-[var(--bg-surface)] text-[var(--text-primary)] font-mono text-xs leading-6 focus:outline-none resize-y"
        />
        <div className="px-4 py-3 border-t border-[var(--border-subtle)] bg-[var(--bg-subtle)] flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-[var(--text-secondary)] tabular-nums">
            {parsed.networkFilters.length} network · {parsed.cosmeticFilters.length} cosmetic
            {parsed.unsupported.length > 0 && (
              <span className="ml-2 text-[var(--status-warn)] font-medium">
                ({parsed.unsupported.length} unsupported)
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleReset}
              className="cg-btn-secondary px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer"
            >
              Clear to template
            </button>
            <button
              type="button"
              disabled={!isDirty}
              onClick={() => void handleSave()}
              className="cg-btn-primary px-3.5 py-1.5 rounded-md text-xs font-medium cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Save rules
            </button>
          </div>
        </div>
      </div>

      {saveMessage && (
        <div className="px-3.5 py-2.5 rounded-md text-xs font-medium bg-[var(--status-ok-bg)] text-[var(--status-ok)] border border-[var(--border-subtle)]">
          {saveMessage}
        </div>
      )}

      {parsed.unsupported.length > 0 && (
        <div className="cg-surface rounded-lg p-4 space-y-2">
          <div className="text-xs font-semibold text-[var(--status-warn)]">
            Unsupported lines (skipped safely)
          </div>
          <ul className="space-y-1.5 text-xs text-[var(--text-secondary)]">
            {parsed.unsupported.map((u, idx) => (
              <li key={idx} className="font-mono">
                Line {u.lineNumber}:{' '}
                <span className="text-[var(--text-primary)]">{u.raw}</span> — {u.reason}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
