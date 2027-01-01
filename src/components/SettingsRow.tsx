import type { ReactNode } from 'react';

interface SettingsRowProps {
  title: ReactNode;
  description?: string;
  meta?: ReactNode;
  icon?: ReactNode;
  control: ReactNode;
  compact?: boolean;
  card?: boolean;
}

export function SettingsRow({
  title,
  description,
  meta,
  icon,
  control,
  compact = false,
  card = false,
}: SettingsRowProps) {
  return (
    <div
      className={`flex items-center justify-between gap-4 ${
        card
          ? 'af-card af-card-interactive px-5 py-4'
          : compact
            ? 'py-2.5'
            : 'py-3.5'
      }`}
    >
      <div className="flex items-center gap-3.5 min-w-0">
        {icon && <div className="shrink-0">{icon}</div>}
        <div className="min-w-0 space-y-0.5">
          <div
            className={`font-semibold text-[var(--text-primary)] ${
              compact
                ? 'text-[12.5px] leading-snug'
                : card
                  ? 'text-[14.5px] leading-snug'
                  : 'text-[13.5px] leading-snug'
            }`}
          >
            {title}
          </div>
          {description && (
            <p
              className={`text-[var(--text-secondary)] ${
                compact
                  ? 'text-[11.5px] leading-snug'
                  : card
                    ? 'text-[12.5px] leading-snug'
                    : 'text-[12.5px] leading-relaxed'
              }`}
            >
              {description}
            </p>
          )}
          {meta && (
            <div className="pt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] text-[var(--text-muted)]">
              {meta}
            </div>
          )}
        </div>
      </div>
      <div className="shrink-0 flex items-center gap-2">{control}</div>
    </div>
  );
}
