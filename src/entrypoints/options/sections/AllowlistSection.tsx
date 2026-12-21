import { FormEvent, useState } from 'react';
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
      <div>
        <h2 className="text-lg font-semibold text-[var(--text-primary)]">Allowlist</h2>
        <p className="text-[13px] text-[var(--text-secondary)] mt-1">
          Websites listed here bypass both network blocking and cosmetic element hiding.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-2">
        <div className="flex gap-2">
          <input
            type="text"
            value={domainInput}
            onChange={(e) => {
              setDomainInput(e.target.value);
              if (inputError) setInputError(null);
            }}
            placeholder="domain.com"
            aria-label="Website domain to allowlist"
            className="cg-input flex-1 rounded-md px-3 py-2 text-[13px] font-mono"
          />
          <button
            type="submit"
            className="cg-btn-primary px-4 py-2 rounded-md text-[13px] font-medium cursor-pointer transition-colors"
          >
            Add site
          </button>
        </div>
        {inputError && (
          <p className="text-xs text-[var(--status-danger)]">{inputError}</p>
        )}
      </form>

      {allowlist.length > 5 && (
        <input
          type="search"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Filter allowlisted domains..."
          aria-label="Filter allowlisted domains"
          className="cg-input w-full rounded-md px-3 py-1.5 text-xs"
        />
      )}

      <div className="cg-surface rounded-lg divide-y divide-[var(--border-subtle)]">
        {filtered.length === 0 ? (
          <div className="p-6 text-center text-[13px] text-[var(--text-muted)]">
            {allowlist.length === 0
              ? 'No websites are allowlisted.'
              : 'No matching domains found.'}
          </div>
        ) : (
          filtered.map((domain) => (
            <div
              key={domain}
              className="px-4 py-2.5 flex items-center justify-between gap-4 text-[13px]"
            >
              <span className="font-mono text-[var(--text-primary)]">{domain}</span>
              <button
                type="button"
                onClick={() => onRemoveDomain(domain)}
                className="text-xs font-medium text-[var(--status-danger)] hover:underline cursor-pointer"
              >
                Remove
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
