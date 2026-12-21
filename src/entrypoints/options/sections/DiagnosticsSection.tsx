import { useEffect, useMemo, useState } from 'react';
import { ABP_RESOURCE_TYPE_MAP } from '../../../core/constants';
import { evaluateNetworkRequest } from '../../../core/evaluator/request-evaluator';
import type {
  DnrResourceType,
  DnrRule,
  ExtensionSettings,
  QuotaUsage,
} from '../../../core/types';
import { readLiveDnrCounts } from '../../../services/dnr.service';
import {
  compileFromSettings,
  loadActiveStaticRules,
} from '../../../services/engine.service';

interface DiagnosticsSectionProps {
  quota: QuotaUsage;
  settings: ExtensionSettings;
  protectionEnabled: boolean;
}

const RESOURCE_TYPES = Array.from(new Set(Object.values(ABP_RESOURCE_TYPE_MAP)));

export function DiagnosticsSection({
  quota,
  settings,
  protectionEnabled,
}: DiagnosticsSectionProps) {
  const [diagUrl, setDiagUrl] = useState('');
  const [diagPage, setDiagPage] = useState('');
  const [diagType, setDiagType] = useState<DnrResourceType>('script');
  const [staticRules, setStaticRules] = useState<DnrRule[]>([]);
  const [loadingStatic, setLoadingStatic] = useState(true);
  const [liveBrowserCounts, setLiveBrowserCounts] = useState<{
    dynamicCount: number;
    sessionCount: number;
    enabledRulesetIds: string[];
  } | null>(null);

  const dynamicCompiled = useMemo(() => compileFromSettings(settings), [settings]);

  useEffect(() => {
    let active = true;
    setLoadingStatic(true);
    void loadActiveStaticRules(settings)
      .then((rules) => {
        if (active) setStaticRules(rules);
      })
      .finally(() => {
        if (active) setLoadingStatic(false);
      });
    return () => {
      active = false;
    };
  }, [
    settings.protectionEnabled,
    settings.enabledSubscriptions,
    settings.remoteOverrides,
  ]);

  useEffect(() => {
    void readLiveDnrCounts().then(setLiveBrowserCounts).catch(() => {});
  }, [dynamicCompiled.dynamicRules.length]);

  const allRules = useMemo(
    () => [...staticRules, ...dynamicCompiled.dynamicRules],
    [staticRules, dynamicCompiled.dynamicRules]
  );

  const diagResult = useMemo(() => {
    if (!diagUrl.trim() || !diagPage.trim()) return null;
    return evaluateNetworkRequest(
      { url: diagUrl.trim(), initiator: diagPage.trim(), resourceType: diagType },
      allRules,
      protectionEnabled
    );
  }, [diagUrl, diagPage, diagType, allRules, protectionEnabled]);

  const quotaRows = [
    {
      label: 'Static ruleset',
      used: quota.staticCount,
      max: quota.staticLimit,
    },
    {
      label: 'Dynamic rules',
      used: liveBrowserCounts?.dynamicCount ?? dynamicCompiled.quota.dynamicCount,
      max: quota.dynamicLimit,
    },
    {
      label: 'Session rules',
      used: liveBrowserCounts?.sessionCount ?? quota.sessionCount,
      max: quota.sessionLimit,
    },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold text-[var(--text-primary)]">Diagnostics</h2>
        <p className="text-[13px] text-[var(--text-secondary)] mt-1">
          Chrome Manifest V3 rule quota usage and local request rule matching check across
          static and dynamic rules.
        </p>
      </div>

      <div className="cg-surface rounded-lg p-4 space-y-4">
        <h3 className="text-[14px] font-medium text-[var(--text-primary)]">
          Manifest V3 Rule Quotas
        </h3>
        {quotaRows.map((q) => (
          <div key={q.label} className="space-y-1.5">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">{q.label}</span>
              <span className="font-mono tabular-nums text-[var(--text-primary)]">
                {q.used.toLocaleString()} / {q.max.toLocaleString()}
              </span>
            </div>
            <progress className="cg-meter" value={q.used} max={q.max} />
          </div>
        ))}

        {liveBrowserCounts && liveBrowserCounts.enabledRulesetIds.length > 0 && (
          <div className="pt-2 border-t border-[var(--border-subtle)] text-xs text-[var(--text-muted)]">
            Active browser rulesets:{' '}
            <span className="font-mono text-[var(--text-secondary)]">
              {liveBrowserCounts.enabledRulesetIds.join(', ')}
            </span>
          </div>
        )}
      </div>

      <div className="cg-surface rounded-lg p-4 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[14px] font-medium text-[var(--text-primary)]">
            Rule Match Check
          </h3>
          <span className="text-xs text-[var(--text-muted)] tabular-nums">
            {loadingStatic
              ? 'Loading static rules...'
              : `${allRules.length.toLocaleString()} rules indexed`}
          </span>
        </div>
        <div className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Request URL
            </label>
            <input
              type="url"
              value={diagUrl}
              onChange={(e) => setDiagUrl(e.target.value)}
              placeholder="https://cdn.adnetwork.example/script.js"
              className="cg-input w-full rounded-md px-3 py-1.5 text-xs font-mono"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Page URL (Initiator)
              </label>
              <input
                type="url"
                value={diagPage}
                onChange={(e) => setDiagPage(e.target.value)}
                placeholder="https://publisher.example/article"
                className="cg-input w-full rounded-md px-3 py-1.5 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Resource Type
              </label>
              <select
                value={diagType}
                onChange={(e) => setDiagType(e.target.value as DnrResourceType)}
                className="cg-input w-full rounded-md px-3 py-1.5 text-xs font-mono"
              >
                {RESOURCE_TYPES.map((rt) => (
                  <option key={rt} value={rt}>
                    {rt}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {diagResult ? (
          <div className="cg-subtle rounded-md p-3 text-xs space-y-1">
            <div className="flex items-center justify-between">
              <span className="font-medium text-[var(--text-secondary)]">Outcome</span>
              <span
                className={`font-semibold uppercase ${
                  diagResult.action === 'block'
                    ? 'text-[var(--status-danger)]'
                    : 'text-[var(--status-ok)]'
                }`}
              >
                {diagResult.action}
              </span>
            </div>
            <div className="text-[var(--text-primary)]">{diagResult.reason}</div>
            {diagResult.matchedRule?._meta && (
              <div className="font-mono text-[var(--text-muted)] pt-1">
                Matched filter: {diagResult.matchedRule._meta.sourceFilter}
              </div>
            )}
          </div>
        ) : (
          <p className="text-xs text-[var(--text-muted)]">
            Enter a request URL and page URL above to check which compiled rule applies.
          </p>
        )}
      </div>
    </div>
  );
}
