import type { ReactNode } from 'react';

interface SectionHeaderProps {
  title: string;
  description: string;
  action?: ReactNode;
}

export function SectionHeader({ title, description, action }: SectionHeaderProps) {
  return (
    <div className="flex items-start justify-between gap-4 pb-5 border-b border-[var(--border-subtle)]">
      <div className="space-y-1 min-w-0">
        <h2 className="text-[18px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
          {title}
        </h2>
        <p className="text-[13px] text-[var(--text-secondary)] leading-relaxed">
          {description}
        </p>
      </div>
      {action && <div className="shrink-0 pt-0.5">{action}</div>}
    </div>
  );
}
