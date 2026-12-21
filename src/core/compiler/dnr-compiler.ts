import { CHROME_MV3_QUOTAS, RULE_PRIORITY } from '../constants';
import { isValidDnrDomain } from '../parser/abp-parser';
import type { DnrRule, NetworkFilterIR, PureDnrRule, RuleBucket } from '../types';

const PURE_DOMAIN_PATTERN_RE = /^\|\|([a-z0-9.-]+)\^$/i;

/** Computes deterministic DNR rule priority so exceptions and $important resolve cleanly. */
export function computePriority(filter: NetworkFilterIR): number {
  const isSpecific =
    filter.initiatorDomains.length > 0 ||
    filter.excludedInitiatorDomains.length > 0 ||
    filter.resourceTypes.length > 0;

  if (filter.isException) {
    return isSpecific ? RULE_PRIORITY.SPECIFIC_EXCEPTION : RULE_PRIORITY.GENERIC_EXCEPTION;
  }
  if (filter.isImportant) {
    return RULE_PRIORITY.IMPORTANT_BLOCK;
  }
  return isSpecific ? RULE_PRIORITY.SPECIFIC_BLOCK : RULE_PRIORITY.GENERIC_BLOCK;
}

/** Validates a compiled DNR rule against Chrome Manifest V3 constraints. */
export function validateDnrRule(rule: DnrRule): string | null {
  if (!Number.isInteger(rule.id) || rule.id < 1) {
    return 'Rule ID must be a positive integer >= 1.';
  }
  if (!Number.isInteger(rule.priority) || rule.priority < 1) {
    return 'Rule priority must be a positive integer >= 1.';
  }
  const c = rule.condition;
  const hasCondition = Boolean(
    c.urlFilter ||
      c.requestDomains?.length ||
      c.excludedRequestDomains?.length ||
      c.initiatorDomains?.length ||
      c.excludedInitiatorDomains?.length ||
      c.domainType ||
      c.resourceTypes?.length ||
      c.excludedResourceTypes?.length
  );
  if (!hasCondition) {
    return 'Rule condition cannot be empty.';
  }
  if (
    c.resourceTypes &&
    c.excludedResourceTypes &&
    c.resourceTypes.length > 0 &&
    c.excludedResourceTypes.length > 0
  ) {
    return 'Chrome DNR forbids specifying both resourceTypes and excludedResourceTypes.';
  }
  if (
    c.initiatorDomains &&
    c.excludedInitiatorDomains &&
    c.initiatorDomains.length > 0 &&
    c.excludedInitiatorDomains.length > 0
  ) {
    return 'Chrome DNR forbids specifying both initiatorDomains and excludedInitiatorDomains.';
  }
  if (c.urlFilter !== undefined) {
    if (!c.urlFilter || c.urlFilter === '*' || c.urlFilter === '||') {
      return 'urlFilter is too broad or empty.';
    }
    if (/[^\x20-\x7E]/.test(c.urlFilter)) {
      return 'urlFilter must contain printable ASCII characters only.';
    }
    if (c.urlFilter.indexOf('||', 2) !== -1) {
      return 'urlFilter cannot contain "||" after the leading anchor.';
    }
    if (c.urlFilter.length > CHROME_MV3_QUOTAS.URL_FILTER_MAX_BYTES) {
      return `urlFilter exceeds ${CHROME_MV3_QUOTAS.URL_FILTER_MAX_BYTES} bytes.`;
    }
  }
  if (rule.action.type === 'allowAllRequests') {
    const allowedFrameTypes = new Set(['main_frame', 'sub_frame']);
    if (
      !c.resourceTypes ||
      c.resourceTypes.length === 0 ||
      c.resourceTypes.some((t) => !allowedFrameTypes.has(t))
    ) {
      return 'allowAllRequests requires resourceTypes restricted to main_frame/sub_frame.';
    }
  }
  if (rule.action.type === 'redirect' && !rule.action.redirect) {
    return 'redirect action requires a redirect target or transform.';
  }
  return null;
}

/** Strips internal metadata before passing rules to browser.declarativeNetRequest or writing static JSON. */
export function stripRuleMeta(rules: DnrRule[]): PureDnrRule[] {
  return rules.map(({ _meta: _removed, ...rest }) => rest);
}

function extractPureDomain(pattern: string): string | null {
  const match = pattern.match(PURE_DOMAIN_PATTERN_RE);
  if (!match) return null;
  const dom = (match[1] ?? '').toLowerCase();
  return isValidDnrDomain(dom) ? dom : null;
}

function resolveRedirectStubForResourceTypes(
  extensionPath: string,
  resourceTypes: DnrRule['condition']['resourceTypes']
): string {
  if (extensionPath !== '/redirects/noop.txt' || !resourceTypes || resourceTypes.length !== 1) {
    return extensionPath;
  }
  const sole = resourceTypes[0];
  if (sole === 'image') return '/redirects/1x1.gif';
  if (sole === 'script') return '/redirects/noop.js';
  if (sole === 'stylesheet') return '/redirects/noop.css';
  if (sole === 'sub_frame' || sole === 'main_frame') return '/redirects/noop.html';
  return extensionPath;
}

function computeFilterMatchKey(f: NetworkFilterIR): string {
  return JSON.stringify({
    isException: f.isException,
    pattern: f.pattern,
    matchCase: f.matchCase,
    domainType: f.domainType ?? null,
    resourceTypes: [...f.resourceTypes].sort(),
    excludedResourceTypes: [...f.excludedResourceTypes].sort(),
    initiatorDomains: [...f.initiatorDomains].sort(),
    excludedInitiatorDomains: [...f.excludedInitiatorDomains].sort(),
    removeParams: f.removeParams ? [...f.removeParams].sort() : null,
    redirectExtensionPath: f.redirectExtensionPath ?? null,
  });
}

/**
 * Compiles normalized NetworkFilterIR records into deduplicated, validated Chrome DNR rules.
 * Pure domain filters (||domain.com^) are compacted into requestDomains batches to preserve
 * Chrome MV3 rule quotas.
 */
export function compileNetworkFiltersToDnr(
  filters: NetworkFilterIR[],
  bucket: RuleBucket,
  startingId: number
): {
  rules: DnrRule[];
  duplicatesRemoved: number;
  validationErrors: { raw: string; error: string }[];
} {
  const rules: DnrRule[] = [];
  const seenSignatures = new Set<string>();
  const validationErrors: { raw: string; error: string }[] = [];
  let duplicatesRemoved = 0;
  let nextId = startingId;

  interface DomainBatch {
    actionType: 'block' | 'allow';
    priority: number;
    baseCondition: Omit<DnrRule['condition'], 'requestDomains'>;
    domains: Set<string>;
    subscriptionId: string;
    sampleRaw: string;
  }
  interface RemoveParamBatch {
    priority: number;
    condition: DnrRule['condition'];
    params: Set<string>;
    subscriptionId: string;
    sampleRaw: string;
  }
  const domainBatches = new Map<string, DomainBatch>();
  const removeParamBatches = new Map<string, RemoveParamBatch>();

  // Collect $badfilter keys so matching rules are disabled rather than silently left active
  const badfilterKeys = new Set<string>();
  for (const f of filters) {
    if (f.isBadfilter) {
      badfilterKeys.add(computeFilterMatchKey(f));
    }
  }

  for (const f of filters) {
    if (f.isBadfilter) continue;
    if (badfilterKeys.size > 0 && badfilterKeys.has(computeFilterMatchKey(f))) {
      duplicatesRemoved++;
      continue;
    }

    const condition: DnrRule['condition'] = {};

    if (f.domainType) {
      condition.domainType = f.domainType;
    }

    if (f.resourceTypes.length > 0) {
      condition.resourceTypes = [...f.resourceTypes].sort();
    } else if (f.excludedResourceTypes.length > 0) {
      condition.excludedResourceTypes = [...f.excludedResourceTypes].sort();
    }

    if (f.initiatorDomains.length > 0) {
      condition.initiatorDomains = [...f.initiatorDomains].sort();
    } else if (f.excludedInitiatorDomains.length > 0) {
      condition.excludedInitiatorDomains = [...f.excludedInitiatorDomains].sort();
    }

    const priority = computePriority(f);
    const hasRedirect = Boolean(f.redirectExtensionPath || f.removeParams?.length);

    // Batch pure domain rules (||domain.com^) into requestDomains arrays
    if (!f.matchCase && !hasRedirect && f.pattern) {
      const pureDomain = extractPureDomain(f.pattern);
      const isDocException =
        f.isException &&
        f.resourceTypes.includes('main_frame') &&
        f.resourceTypes.every((t) => t === 'main_frame' || t === 'sub_frame');

      if (pureDomain && !isDocException) {
        const actionType = f.isException ? 'allow' : 'block';
        const batchKey = JSON.stringify({
          actionType,
          priority,
          condition,
        });
        let batch = domainBatches.get(batchKey);
        if (!batch) {
          batch = {
            actionType,
            priority,
            baseCondition: condition,
            domains: new Set<string>(),
            subscriptionId: f.subscriptionId,
            sampleRaw: f.raw,
          };
          domainBatches.set(batchKey, batch);
        }
        if (batch.domains.has(pureDomain)) {
          duplicatesRemoved++;
        } else {
          batch.domains.add(pureDomain);
        }
        continue;
      }
    }

    const isCatchAllPattern =
      !f.pattern ||
      f.pattern === '*' ||
      f.pattern === '||' ||
      f.pattern === '||*' ||
      f.pattern === '|';

    if (!isCatchAllPattern) {
      condition.urlFilter = f.pattern;
      condition.isUrlFilterCaseSensitive = f.matchCase;
    }

    let action: DnrRule['action'];
    if (!f.isException && f.removeParams?.length) {
      if (!condition.resourceTypes && !condition.excludedResourceTypes) {
        condition.resourceTypes = ['main_frame', 'sub_frame', 'xmlhttprequest'];
      }
      // Batch $removeparam rules sharing identical condition & priority into one DNR redirect rule
      const batchKey = JSON.stringify({ priority, condition });
      let batch = removeParamBatches.get(batchKey);
      if (!batch) {
        batch = {
          priority,
          condition,
          params: new Set<string>(),
          subscriptionId: f.subscriptionId,
          sampleRaw: f.raw,
        };
        removeParamBatches.set(batchKey, batch);
      }
      for (const param of f.removeParams) {
        if (batch.params.has(param)) {
          duplicatesRemoved++;
        } else {
          batch.params.add(param);
        }
      }
      continue;
    } else if (!f.isException && f.redirectExtensionPath) {
      action = {
        type: 'redirect',
        redirect: {
          extensionPath: resolveRedirectStubForResourceTypes(
            f.redirectExtensionPath,
            condition.resourceTypes
          ),
        },
      };
    } else {
      const isDocumentException =
        f.isException &&
        f.resourceTypes.includes('main_frame') &&
        f.resourceTypes.every((t) => t === 'main_frame' || t === 'sub_frame');

      action = {
        type: isDocumentException
          ? 'allowAllRequests'
          : f.isException
            ? 'allow'
            : 'block',
      };
    }

    const signature = JSON.stringify({ action, priority, condition });
    if (seenSignatures.has(signature)) {
      duplicatesRemoved++;
      continue;
    }

    const candidate: DnrRule = {
      id: nextId,
      priority,
      action,
      condition,
      _meta: {
        sourceFilter: f.raw,
        subscriptionId: f.subscriptionId,
        bucket,
      },
    };

    const err = validateDnrRule(candidate);
    if (err) {
      validationErrors.push({ raw: f.raw, error: err });
      continue;
    }

    seenSignatures.add(signature);
    rules.push(candidate);
    nextId++;
  }

  // Emit compacted requestDomains batch rules
  const batchLimit = CHROME_MV3_QUOTAS.REQUEST_DOMAINS_BATCH_SIZE;
  for (const batch of domainBatches.values()) {
    const sorted = Array.from(batch.domains).sort();
    for (let i = 0; i < sorted.length; i += batchLimit) {
      const chunk = sorted.slice(i, i + batchLimit);
      const candidate: DnrRule = {
        id: nextId,
        priority: batch.priority,
        action: { type: batch.actionType },
        condition: {
          ...batch.baseCondition,
          requestDomains: chunk,
        },
        _meta: {
          sourceFilter:
            chunk.length === 1
              ? `||${chunk[0]}^`
              : `${batch.sampleRaw} (+${chunk.length - 1} domains)`,
          subscriptionId: batch.subscriptionId,
          bucket,
        },
      };

      const err = validateDnrRule(candidate);
      if (err) {
        validationErrors.push({ raw: batch.sampleRaw, error: err });
        continue;
      }

      rules.push(candidate);
      nextId++;
    }
  }

  // Emit compacted $removeparam redirect rules so multiple tracking params strip in a single pass
  for (const batch of removeParamBatches.values()) {
    const sortedParams = Array.from(batch.params).sort();
    const candidate: DnrRule = {
      id: nextId,
      priority: batch.priority,
      action: {
        type: 'redirect',
        redirect: {
          transform: {
            queryTransform: {
              removeParams: sortedParams,
            },
          },
        },
      },
      condition: batch.condition,
      _meta: {
        sourceFilter:
          sortedParams.length === 1
            ? batch.sampleRaw
            : `${batch.condition.urlFilter ?? '||*'}$removeparam=${sortedParams.join('|')} (${sortedParams.length} params)`,
        subscriptionId: batch.subscriptionId,
        bucket,
      },
    };

    const err = validateDnrRule(candidate);
    if (err) {
      validationErrors.push({ raw: batch.sampleRaw, error: err });
      continue;
    }

    rules.push(candidate);
    nextId++;
  }

  return { rules, duplicatesRemoved, validationErrors };
}

/** Normalizes a user-supplied URL or hostname into a clean lowercase domain token. */
export function normalizeDomainInput(raw: string): string {
  const host =
    raw
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/^www\./, '')
      .split('/')[0] ?? '';
  const clean = (host.split(':')[0] ?? '').replace(/\.+$/, '');
  return isValidDnrDomain(clean) ? clean : '';
}

/**
 * Compiles user-allowlisted domains into high-priority dynamic rules.
 * Emits both an allowAllRequests rule (document + subframes) and an initiatorDomains
 * allow rule so subresources initiated by the allowlisted site always pass.
 */
export function buildAllowlistDnrRules(domains: string[], startingId = 90001): DnrRule[] {
  const unique = Array.from(new Set(domains.map(normalizeDomainInput).filter(Boolean)));
  const rules: DnrRule[] = [];
  let nextId = startingId;

  for (const domain of unique) {
    rules.push({
      id: nextId++,
      priority: RULE_PRIORITY.USER_ALLOWLIST,
      action: { type: 'allowAllRequests' },
      condition: {
        requestDomains: [domain],
        resourceTypes: ['main_frame', 'sub_frame'],
      },
      _meta: {
        sourceFilter: `@@||${domain}^$document (Site Allowlist)`,
        subscriptionId: 'allowlist',
        bucket: 'dynamic',
      },
    });

    rules.push({
      id: nextId++,
      priority: RULE_PRIORITY.USER_ALLOWLIST,
      action: { type: 'allow' },
      condition: {
        initiatorDomains: [domain],
      },
      _meta: {
        sourceFilter: `@@||*^$domain=${domain} (Site Allowlist)`,
        subscriptionId: 'allowlist',
        bucket: 'dynamic',
      },
    });
  }

  return rules;
}
