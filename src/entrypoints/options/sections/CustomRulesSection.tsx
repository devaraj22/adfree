import { useEffect, useMemo, useState } from 'react';
import { Button } from '../../../components/Button';
import { SectionHeader } from '../../../components/SectionHeader';
import { StatusBanner } from '../../../components/StatusBanner';
import { APP_DEFAULTS } from '../../../config/app.config';
import { parseFilterList } from '../../../core/parser/abp-parser';
import { useTemporaryMessage } from '../../../hooks/useTemporaryMessage';

interface CustomRulesSectionProps {
  savedRaw: string;
  onSave: (nextRaw: string) => Promise<void>;
}

export function CustomRulesSection({ savedRaw, onSave }: CustomRulesSectionProps) {
  const [draft, setDraft] = useState(savedRaw);
  const [isEditing, setIsEditing] = useState(false);
  const { message, show } = useTemporaryMessage(2500);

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
    show('Custom rules saved and applied.', 'ok');
  };

  const handleReset = () => {
    setIsEditing(true);
    setDraft(APP_DEFAULTS.customRulesTemplate);
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Custom Rules"
        description="Adblock Plus syntax. Comments start with ! and exceptions start with @@."
      />

      <div className="rounded-[8px] border border-[var(--border-strong)] overflow-hidden bg-[var(--bg-surface)]">
        <textarea
          value={draft}
          onChange={(e) => {
            setIsEditing(true);
            setDraft(e.target.value);
          }}
          spellCheck={false}
          rows={12}
          aria-label="Custom filter rules"
          className="w-full p-4 bg-transparent text-[var(--text-primary)] font-mono text-[12px] leading-6 focus-visible:outline-none resize-y"
        />
        <div className="px-4 py-2.5 border-t border-[var(--border-subtle)] bg-[var(--bg-canvas)] flex flex-wrap items-center justify-between gap-3">
          <div className="text-[12px] text-[var(--text-secondary)] tabular-nums">
            {parsed.networkFilters.length} network · {parsed.cosmeticFilters.length} cosmetic
            {parsed.unsupported.length > 0 && (
              <span className="ml-2 text-[var(--status-warn)] font-medium">
                ({parsed.unsupported.length} unsupported)
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={handleReset}>
              Reset template
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={!isDirty}
              onClick={() => void handleSave()}
            >
              Save rules
            </Button>
          </div>
        </div>
      </div>

      {message && <StatusBanner tone={message.tone} message={message.text} />}

      {parsed.unsupported.length > 0 && (
        <div
          role="status"
          className="pt-4 border-t border-[var(--border-subtle)] space-y-2"
        >
          <div className="text-[12px] font-semibold text-[var(--status-warn)]">
            Unsupported lines (skipped safely)
          </div>
          <ul className="space-y-1.5 text-[12px] text-[var(--text-secondary)]">
            {parsed.unsupported.map((u, idx) => (
              <li key={idx} className="font-mono break-all">
                Line {u.lineNumber}:{' '}
                <span className="text-[var(--text-primary)]">{u.raw}</span> —{' '}
                {u.reason}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
