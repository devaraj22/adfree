type StatusTone = 'ok' | 'warn' | 'danger';

interface StatusIndicatorProps {
  tone: StatusTone;
  label: string;
}

const DOT_STYLES: Record<StatusTone, string> = {
  ok: 'bg-[var(--status-ok)]',
  warn: 'bg-[var(--status-warn)]',
  danger: 'bg-[var(--status-danger)]',
};

const TEXT_STYLES: Record<StatusTone, string> = {
  ok: 'text-[var(--status-ok)]',
  warn: 'text-[var(--status-warn)]',
  danger: 'text-[var(--status-danger)]',
};

export function StatusIndicator({ tone, label }: StatusIndicatorProps) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 text-[11.5px] font-medium whitespace-nowrap ${TEXT_STYLES[tone]}`}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full shrink-0 ${DOT_STYLES[tone]}`}
        aria-hidden="true"
      />
      <span>{label}</span>
    </span>
  );
}
