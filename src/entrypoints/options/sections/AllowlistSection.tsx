import { type FormEvent, useState } from 'react';
import { Button } from '../../../components/Button';
import { IconPandaMascot } from '../../../components/Icons';
import { SectionHeader } from '../../../components/SectionHeader';
import { normalizeDomainInput } from '../../../core/compiler/dnr-compiler';

interface AllowlistSectionProps {
  allowlist: string[];
  onAddDomain: (domain: string) => void;
  onRemoveDomain: (domain: string) => void;
}

export function AllowlistSection({
  allowlist,
  onAddDomain,
  onRemoveDomain,
}: AllowlistSectionProps) {
  const [domainInput, setDomainInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [inputError, setInputError] = useState<string | null>(null);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const normalized = normalizeDomainInput(domainInput);
    if (!normalized) {
      setInputError('Enter a valid hostname such as example.com (no wildcards or spaces).');
      return;
    }

    setInputError(null);
    onAddDomain(normalized);
    setDomainInput('');
  };

  const filtered = searchQuery.trim()
    ? allowlist.filter((d) => d.includes(searchQuery.trim().toLowerCase()))
    : allowlist;

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Allowlist"
        description="Sites added here bypass network blocking, element hiding, and scriptlets."
      />

      <form onSubmit={handleSubmit} className="space-y-2" noValidate>
        <div className="flex gap-2">
          <input
            type="text"
            value={domainInput}
            onChange={(e) => {
              setDomainInput(e.target.value);
              if (inputError) setInputError(null);
            }}
            placeholder="example.com"
            aria-label="Website domain to allowlist"
            aria-invalid={Boolean(inputError)}
            aria-describedby={inputError ? 'allowlist-error' : undefined}
            className="af-input flex-1 rounded-[6px] px-3 py-1.5 text-[13px] font-mono"
          />
          <Button type="submit" variant="primary" size="md">
            Add site
          </Button>
        </div>
        {inputError && (
          <p
            id="allowlist-error"
            role="alert"
            className="text-[12px] text-[var(--status-danger)]"
          >
            {inputError}
          </p>
        )}
      </form>

      {allowlist.length > 5 && (
        <input
          type="search"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Filter allowlisted domains…"
          aria-label="Filter allowlisted domains"
          className="af-input w-full rounded-[6px] px-3 py-1.5 text-[12.5px]"
        />
      )}

      {filtered.length === 0 ? (
        <div className="py-8 text-center border-t border-[var(--border-subtle)] space-y-2">
          {allowlist.length === 0 && (
            <IconPandaMascot className="w-20 h-auto mx-auto opacity-95" />
          )}
          <p className="text-[13px] text-[var(--text-muted)]">
            {allowlist.length === 0
              ? 'No websites are allowlisted.'
              : 'No matching domains found.'}
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-[var(--border-subtle)] border-t border-b border-[var(--border-subtle)]">
          {filtered.map((domain) => (
            <li
              key={domain}
              className="py-2.5 flex items-center justify-between gap-4 text-[13px]"
            >
              <span className="font-mono text-[var(--text-primary)] truncate">
                {domain}
              </span>
              <Button
                variant="danger"
                size="sm"
                onClick={() => onRemoveDomain(domain)}
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
