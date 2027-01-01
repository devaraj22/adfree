type BannerTone = 'ok' | 'error' | 'neutral';

interface StatusBannerProps {
  tone: BannerTone;
  message: string;
  compact?: boolean;
}

const TONE_CLASSES: Record<BannerTone, string> = {
  ok: 'bg-[var(--status-ok-bg)] text-[var(--status-ok)]',
  error: 'bg-[var(--status-danger-bg)] text-[var(--status-danger)]',
  neutral: 'bg-[var(--bg-subtle)] text-[var(--text-primary)]',
};

export function StatusBanner({ tone, message, compact = false }: StatusBannerProps) {
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      aria-live={tone === 'error' ? 'assertive' : 'polite'}
      className={`af-animate-enter-fast rounded-[6px] font-medium border border-[var(--border-subtle)] ${
        compact ? 'px-3 py-1.5 text-[11.5px]' : 'px-3.5 py-2 text-[12.5px]'
      } ${TONE_CLASSES[tone]}`}
    >
      {message}
    </div>
  );
}
