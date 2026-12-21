import { MULTIPART_ETLD_SUFFIXES } from '../constants';
import type { DnrResourceType, DnrRule, EvaluationResult } from '../types';

const regexCache = new Map<string, RegExp>();

export function getRootDomain(hostname: string): string {
  const parts = hostname.toLowerCase().split('.').filter(Boolean);
  if (parts.length <= 2) return parts.join('.');

  const lastTwo = parts.slice(-2).join('.');
  if (MULTIPART_ETLD_SUFFIXES.has(lastTwo) && parts.length >= 3) {
    return parts.slice(-3).join('.');
  }
  return lastTwo;
}

export function domainMatches(hostname: string, targetDomain: string): boolean {
  const h = hostname.toLowerCase();
  const t = targetDomain.toLowerCase();
  return h === t || h.endsWith(`.${t}`);
}

export function compileUrlFilterToRegex(urlFilter: string, caseSensitive: boolean): RegExp {
  const cacheKey = `${caseSensitive ? '1' : '0'}:${urlFilter}`;
  const cached = regexCache.get(cacheKey);
  if (cached) return cached;

  let pattern = urlFilter;
  let prefix = '';
  let suffix = '';

  if (pattern.startsWith('||')) {
    prefix = '^[a-zA-Z][a-zA-Z0-9+.-]*:\\/\\/(?:[^/?#]+\\.)?';
    pattern = pattern.slice(2);
  } else if (pattern.startsWith('|')) {
    prefix = '^';
    pattern = pattern.slice(1);
  }

  if (pattern.endsWith('|')) {
    suffix = '$';
    pattern = pattern.slice(0, -1);
  }

  let escaped = pattern.replace(/[.+?{}()[\]\\$|]/g, '\\$&');
  escaped = escaped.replace(/\*/g, '.*');
  escaped = escaped.replace(/\^/g, '(?:[^a-zA-Z0-9_.%-]|$)');

  const compiled = new RegExp(prefix + escaped + suffix, caseSensitive ? '' : 'i');
  if (regexCache.size > 5000) {
    regexCache.clear();
  }
  regexCache.set(cacheKey, compiled);
  return compiled;
}

/**
 * Evaluates a network request against active Chrome DNR rules using MV3 priority semantics.
 */
export function evaluateNetworkRequest(
  request: { url: string; initiator: string; resourceType: DnrResourceType },
  rules: DnrRule[],
  protectionEnabled: boolean
): EvaluationResult {
  if (!protectionEnabled) {
    return {
      action: 'allow',
      matchedRule: null,
      evaluatedCount: 0,
      reason: 'Global protection is paused.',
    };
  }

  let reqHost = '';
  let initHost = '';
  try {
    reqHost = new URL(request.url).hostname.toLowerCase();
    initHost = new URL(request.initiator).hostname.toLowerCase();
  } catch {
    return {
      action: 'allow',
      matchedRule: null,
      evaluatedCount: 0,
      reason: 'Invalid request or initiator URL.',
    };
  }

  const isThirdParty = getRootDomain(reqHost) !== getRootDomain(initHost);

  const sortedRules = [...rules].sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    if (a.action.type !== b.action.type) {
      return a.action.type === 'allow' || a.action.type === 'allowAllRequests' ? -1 : 1;
    }
    return a.id - b.id;
  });

  let evaluatedCount = 0;

  for (const rule of sortedRules) {
    evaluatedCount++;
    const cond = rule.condition;

    if (cond.resourceTypes && !cond.resourceTypes.includes(request.resourceType)) {
      continue;
    }
    if (cond.excludedResourceTypes && cond.excludedResourceTypes.includes(request.resourceType)) {
      continue;
    }

    if (cond.domainType === 'thirdParty' && !isThirdParty) continue;
    if (cond.domainType === 'firstParty' && isThirdParty) continue;

    if (cond.requestDomains && cond.requestDomains.length > 0) {
      if (!cond.requestDomains.some((d) => domainMatches(reqHost, d))) continue;
    }
    if (cond.excludedRequestDomains && cond.excludedRequestDomains.length > 0) {
      if (cond.excludedRequestDomains.some((d) => domainMatches(reqHost, d))) continue;
    }

    if (cond.initiatorDomains && cond.initiatorDomains.length > 0) {
      if (!cond.initiatorDomains.some((d) => domainMatches(initHost, d))) continue;
    }
    if (cond.excludedInitiatorDomains && cond.excludedInitiatorDomains.length > 0) {
      if (cond.excludedInitiatorDomains.some((d) => domainMatches(initHost, d))) continue;
    }

    if (cond.urlFilter) {
      const regex = compileUrlFilterToRegex(
        cond.urlFilter,
        Boolean(cond.isUrlFilterCaseSensitive)
      );
      if (!regex.test(request.url)) continue;
    }

    const isRedirectStub = Boolean(rule.action.redirect?.extensionPath);
    const isParamStrip = Boolean(rule.action.redirect?.transform?.queryTransform);
    const action =
      rule.action.type === 'block' || isRedirectStub ? 'block' : 'allow';

    const reason = isParamStrip
      ? `Tracking parameters stripped by rule #${rule.id} (priority ${rule.priority})`
      : isRedirectStub
        ? `Neutralized via local redirect stub by rule #${rule.id} (priority ${rule.priority})`
        : action === 'block'
          ? `Blocked by rule #${rule.id} (priority ${rule.priority})`
          : `Allowed by exception rule #${rule.id} (priority ${rule.priority})`;

    return {
      action,
      matchedRule: rule,
      evaluatedCount,
      reason,
    };
  }

  return {
    action: 'allow',
    matchedRule: null,
    evaluatedCount,
    reason: 'No matching rules — allowed by default.',
  };
}
