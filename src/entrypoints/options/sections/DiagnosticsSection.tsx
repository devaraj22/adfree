import { useEffect, useMemo, useState } from 'react';
import { IconExternalLink } from '../../../components/Icons';
import { SectionHeader } from '../../../components/SectionHeader';
import { APP_LINKS } from '../../../config/app.config';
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

  // Recompile only when rule-affecting fields change (ignores badge/auto-refresh/timestamp toggles)
  const ruleKey = useMemo(
    () =>
      JSON.stringify({
        protectionEnabled: settings.protectionEnabled,
        youtubeAdsEnabled: settings.youtubeAdsEnabled,
        allowlist: settings.allowlist,
        customRulesRaw: settings.customRulesRaw,
        enabledSubscriptions: settings.enabledSubscriptions,
        remoteOverrides: Object.keys(settings.remoteOverrides).map(
          (k) => `${k}:${settings.remoteOverrides[k]?.lastUpdated ?? ''}`
        ),
        customSubscriptions: settings.customSubscriptions.map(
          (c) => `${c.id}:${c.enabled}:${c.lastUpdated}`
        ),
      }),
    [
      settings.protectionEnabled,
      settings.youtubeAdsEnabled,
      settings.allowlist,
      settings.customRulesRaw,
      settings.enabledSubscriptions,
      settings.remoteOverrides,
      settings.customSubscriptions,
    ]
  );

  const dynamicCompiled = useMemo(() => compileFromSettings(settings), [ruleKey]);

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
    let active = true;
    void readLiveDnrCounts()
      .then((counts) => {
        if (active) setLiveBrowserCounts(counts);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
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
      label: 'Static rules',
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
      <SectionHeader
        title="Diagnostics"
        description="Manifest V3 rule quotas and local request matching check."
        action={
          <a
            href={APP_LINKS.reportIssue}
            target="_blank"
            rel="noreferrer noopener"
            className="af-link inline-flex items-center gap-1 text-[12px] font-medium whitespace-nowrap"
          >
            <span>Report broken site</span>
            <IconExternalLink className="w-3 h-3" />
          </a>
        }
      />

      {/* Quotas */}
      <section className="space-y-4">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="text-[13.5px] font-semibold text-[var(--text-primary)]">
            Rule Quotas
          </h3>
          <span className="text-[11.5px] text-[var(--text-muted)]">
            Up to 500 domains are compacted per rule
          </span>
        </div>

        <div className="space-y-3.5">
          {quotaRows.map((q) => (
            <div key={q.label} className="space-y-1.5">
              <div className="flex justify-between text-[12.5px]">
                <span className="text-[var(--text-secondary)]">{q.label}</span>
                <span className="font-mono tabular-nums text-[var(--text-primary)]">
                  {q.used.toLocaleString()} / {q.max.toLocaleString()}
                </span>
              </div>
              <progress
                className="af-meter"
                aria-label={`${q.label} usage`}
                value={q.used}
                max={q.max}
              />
            </div>
          ))}
        </div>

        {liveBrowserCounts && liveBrowserCounts.enabledRulesetIds.length > 0 && (
          <p className="text-[11.5px] text-[var(--text-muted)]">
            Enabled rulesets:{' '}
            <span className="font-mono text-[var(--text-secondary)]">
              {liveBrowserCounts.enabledRulesetIds.join(', ')}
            </span>
          </p>
        )}
      </section>

      {/* Rule Match Check */}
      <section className="pt-6 border-t border-[var(--border-subtle)] space-y-4">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="text-[13.5px] font-semibold text-[var(--text-primary)]">
            Rule Match Check
          </h3>
          <span className="text-[11.5px] text-[var(--text-muted)] tabular-nums">
            {loadingStatic
              ? 'Loading static rules…'
              : `${allRules.length.toLocaleString()} rules indexed`}
          </span>
        </div>

        <div className="space-y-3">
          <div>
            <label
              htmlFor="diag-request-url"
              className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1"
            >
              Request URL
            </label>
            <input
              id="diag-request-url"
              type="url"
              value={diagUrl}
              onChange={(e) => setDiagUrl(e.target.value)}
              placeholder="https://cdn.adnetwork.example/script.js"
              className="af-input w-full rounded-[6px] px-3 py-1.5 text-[12.5px] font-mono"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label
                htmlFor="diag-page-url"
                className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1"
              >
                Page URL (Initiator)
              </label>
              <input
                id="diag-page-url"
                type="url"
                value={diagPage}
                onChange={(e) => setDiagPage(e.target.value)}
                placeholder="https://publisher.example/article"
                className="af-input w-full rounded-[6px] px-3 py-1.5 text-[12.5px] font-mono"
              />
            </div>

            <div>
              <label
                htmlFor="diag-resource-type"
                className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1"
              >
                Resource Type
              </label>
              <select
                id="diag-resource-type"
                value={diagType}
                onChange={(e) => setDiagType(e.target.value as DnrResourceType)}
                className="af-input w-full rounded-[6px] px-3 py-1.5 text-[12.5px] font-mono"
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
          <div
            role="status"
            aria-live="polite"
            className="rounded-[6px] bg-[var(--bg-subtle)] px-3.5 py-2.5 text-[12.5px] space-y-1"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-[var(--text-secondary)]">Outcome</span>
              <span
                className={`font-semibold uppercase text-[11.5px] tracking-wide ${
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
              <div className="font-mono text-[11.5px] text-[var(--text-muted)] pt-0.5 break-all">
                Matched: {diagResult.matchedRule._meta.sourceFilter}
              </div>
            )}
          </div>
        ) : (
          <p className="text-[12px] text-[var(--text-muted)]">
            Enter a request URL and page URL to check which rule applies.
          </p>
        )}
      </section>
    </div>
  );
}
