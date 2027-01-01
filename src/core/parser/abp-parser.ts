import {
  ABP_RESOURCE_TYPE_MAP,
  CHROME_MV3_QUOTAS,
  REDIRECT_STUB_MAP,
  UNSUPPORTED_ABP_OPTIONS,
} from '../constants';
import type {
  CosmeticFilterIR,
  DnrDomainType,
  DnrResourceType,
  NetworkFilterIR,
  ParseResult,
  UnsupportedFilterReport,
} from '../types';

const DNR_DOMAIN_RE = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const PROCEDURAL_CONTAINS_RE = /^(.*?):(?:-abp-contains|has-text)\((.+)\)$/i;
const UNSUPPORTED_COSMETIC_EXTENDED_RE =
  /:-abp-properties\(|:(?:xpath|upward|matches-css|matches-path|style|remove|remove-attr|remove-class|watch-attr|min-text-length|nth-ancestor)\(/i;

export function isValidDnrDomain(domain: string): boolean {
  return domain.length > 0 && domain.length <= 253 && DNR_DOMAIN_RE.test(domain);
}

function splitPatternAndOptions(working: string): { pattern: string; optionsStr: string } {
  const dollarIdx = working.lastIndexOf('$');
  if (dollarIdx === -1 || working.endsWith('/')) {
    return { pattern: working, optionsStr: '' };
  }

  const candidateOptions = working.slice(dollarIdx + 1);
  const firstToken =
    (candidateOptions.split(',')[0] ?? '')
      .split('=')[0]
      ?.trim()
      .replace(/^~/, '')
      .toLowerCase() ?? '';
  const knownOption =
    UNSUPPORTED_ABP_OPTIONS.has(firstToken) ||
    firstToken in ABP_RESOURCE_TYPE_MAP ||
    firstToken === 'domain' ||
    firstToken === 'match-case' ||
    firstToken === 'third-party' ||
    firstToken === '3p' ||
    firstToken === 'first-party' ||
    firstToken === '1p' ||
    firstToken === 'redirect' ||
    firstToken === 'redirect-rule' ||
    firstToken === 'removeparam' ||
    firstToken === 'important' ||
    firstToken === 'badfilter' ||
    firstToken === 'generichide' ||
    firstToken === 'all' ||
    firstToken === 'empty';

  if (!candidateOptions || (candidateOptions.includes('/') && !knownOption)) {
    return { pattern: working, optionsStr: '' };
  }
  if (!knownOption && /^\d+$/.test(firstToken)) {
    return { pattern: working, optionsStr: '' };
  }

  return {
    pattern: working.slice(0, dollarIdx),
    optionsStr: candidateOptions,
  };
}

function parseDomainList(
  domainPart: string,
  line: string,
  lineNumber: number,
  subscriptionId: string
): { domains: string[]; excludedDomains: string[] } | UnsupportedFilterReport {
  const domains: string[] = [];
  const excludedDomains: string[] = [];

  if (domainPart) {
    for (const token of domainPart.split(',')) {
      const domain = token.trim().toLowerCase();
      if (!domain) continue;
      const clean = domain.startsWith('~') ? domain.slice(1) : domain;
      if (!isValidDnrDomain(clean)) {
        return {
          raw: line,
          subscriptionId,
          lineNumber,
          reason: `Invalid domain token "${domain}" in cosmetic rule.`,
        };
      }
      if (domain.startsWith('~')) {
        excludedDomains.push(clean);
      } else {
        domains.push(clean);
      }
    }
  }

  return { domains, excludedDomains };
}

function parseCosmeticLine(
  line: string,
  lineNumber: number,
  subscriptionId: string,
  isException: boolean,
  sepIdx: number,
  sepLength: number,
  isProceduralSyntax: boolean
): CosmeticFilterIR | UnsupportedFilterReport {
  const domainPart = line.slice(0, sepIdx).trim();
  const selector = line.slice(sepIdx + sepLength).trim();

  if (!selector) {
    return {
      raw: line,
      subscriptionId,
      lineNumber,
      reason: 'Empty CSS selector in cosmetic rule.',
    };
  }

  const domParsed = parseDomainList(domainPart, line, lineNumber, subscriptionId);
  if ('reason' in domParsed) {
    return domParsed;
  }

  const containsMatch = selector.match(PROCEDURAL_CONTAINS_RE);
  if (containsMatch) {
    const baseSelector = (containsMatch[1] ?? '').trim() || '*';
    const rawText = (containsMatch[2] ?? '').trim().replace(/^["']|["']$/g, '');
    if (!rawText || (rawText.startsWith('/') && rawText.endsWith('/'))) {
      return {
        raw: line,
        subscriptionId,
        lineNumber,
        reason: 'Regex or empty text matchers in :-abp-contains / :has-text are skipped.',
      };
    }
    return {
      kind: 'cosmetic',
      raw: line,
      subscriptionId,
      isException,
      domains: domParsed.domains,
      excludedDomains: domParsed.excludedDomains,
      selector: baseSelector,
      containsText: rawText,
    };
  }

  if (UNSUPPORTED_COSMETIC_EXTENDED_RE.test(selector)) {
    return {
      raw: line,
      subscriptionId,
      lineNumber,
      reason: 'Extended ABP/uBO cosmetic operator (e.g. :-abp-properties / :style) is not supported.',
    };
  }

  if (isProceduralSyntax) {
    return {
      raw: line,
      subscriptionId,
      lineNumber,
      reason: 'Unsupported procedural cosmetic syntax (#?# / #$#).',
    };
  }

  return {
    kind: 'cosmetic',
    raw: line,
    subscriptionId,
    isException,
    domains: domParsed.domains,
    excludedDomains: domParsed.excludedDomains,
    selector,
  };
}

/**
 * Parses a single ABP filter line into NetworkFilterIR, CosmeticFilterIR,
 * UnsupportedFilterReport, or null for comments and blank lines.
 */
export function parseAbpLine(
  rawLine: string,
  lineNumber: number,
  subscriptionId: string
): NetworkFilterIR | CosmeticFilterIR | UnsupportedFilterReport | null {
  const line = rawLine.trim();

  if (!line || line.startsWith('!') || (line.startsWith('[') && line.endsWith(']'))) {
    return null;
  }

  if (line.includes('#$#') || line.includes('#@?#')) {
    return {
      raw: line,
      subscriptionId,
      lineNumber,
      reason: 'Snippet cosmetic filter (#$# / #@?#) is not supported.',
    };
  }

  const proceduralIdx = line.indexOf('#?#');
  if (proceduralIdx !== -1) {
    return parseCosmeticLine(
      line,
      lineNumber,
      subscriptionId,
      false,
      proceduralIdx,
      3,
      true
    );
  }

  const cosmeticExceptionIdx = line.indexOf('#@#');
  const cosmeticHideIdx = line.indexOf('##');
  if (cosmeticExceptionIdx !== -1 || cosmeticHideIdx !== -1) {
    const isException = cosmeticExceptionIdx !== -1;
    const sep = isException ? '#@#' : '##';
    const sepIdx = isException ? cosmeticExceptionIdx : cosmeticHideIdx;
    return parseCosmeticLine(
      line,
      lineNumber,
      subscriptionId,
      isException,
      sepIdx,
      sep.length,
      false
    );
  }

  let working = line;
  let isException = false;
  if (working.startsWith('@@')) {
    isException = true;
    working = working.slice(2);
  }

  const { pattern, optionsStr } = splitPatternAndOptions(working);

  if (pattern.startsWith('/') && pattern.endsWith('/') && pattern.length > 2) {
    return {
      raw: line,
      subscriptionId,
      lineNumber,
      reason: 'Regex URL patterns (/.../) require RE2 validation and are skipped.',
    };
  }

  if (/[^\x00-\x7F]/.test(pattern)) {
    return {
      raw: line,
      subscriptionId,
      lineNumber,
      reason: 'Non-ASCII characters in urlFilter are rejected by Chrome DNR.',
    };
  }

  if (pattern.length > CHROME_MV3_QUOTAS.URL_FILTER_MAX_BYTES) {
    return {
      raw: line,
      subscriptionId,
      lineNumber,
      reason: `urlFilter exceeds Chrome DNR ${CHROME_MV3_QUOTAS.URL_FILTER_MAX_BYTES}-byte limit.`,
    };
  }

  let matchCase = false;
  let isImportant = false;
  let isBadfilter = false;
  let isGenerichide = false;
  let domainType: DnrDomainType | undefined;
  let redirectExtensionPath: string | undefined;
  const removeParamSet = new Set<string>();
  const resourceTypeSet = new Set<DnrResourceType>();
  const excludedResourceTypeSet = new Set<DnrResourceType>();
  const initiatorDomainSet = new Set<string>();
  const excludedInitiatorDomainSet = new Set<string>();

  if (optionsStr) {
    for (const rawOpt of optionsStr.split(',')) {
      const opt = rawOpt.trim();
      if (!opt) continue;

      const eqIdx = opt.indexOf('=');
      const key = (eqIdx === -1 ? opt : opt.slice(0, eqIdx)).toLowerCase();
      const val = eqIdx === -1 ? '' : opt.slice(eqIdx + 1).trim();
      const negated = key.startsWith('~');
      const cleanKey = negated ? key.slice(1) : key;

      if (cleanKey === 'badfilter') {
        isBadfilter = true;
        continue;
      }

      if (cleanKey === 'generichide') {
        if (!isException || negated) {
          return {
            raw: line,
            subscriptionId,
            lineNumber,
            reason: '$generichide is only supported on exception rules (@@||domain^$generichide).',
          };
        }
        isGenerichide = true;
        continue;
      }

      if (UNSUPPORTED_ABP_OPTIONS.has(cleanKey)) {
        return {
          raw: line,
          subscriptionId,
          lineNumber,
          reason: `Unsupported ABP option "$${cleanKey}" cannot be faithfully mapped to Chrome DNR.`,
        };
      }

      if (cleanKey === 'match-case') {
        matchCase = !negated;
      } else if (cleanKey === 'important') {
        isImportant = true;
      } else if (cleanKey === 'all') {
        // Applies across all resource types (default in DNR when omitted)
      } else if (cleanKey === 'empty') {
        redirectExtensionPath = REDIRECT_STUB_MAP.empty;
      } else if (cleanKey === 'redirect' || cleanKey === 'redirect-rule') {
        const mappedStub = REDIRECT_STUB_MAP[val.toLowerCase()];
        if (!mappedStub) {
          return {
            raw: line,
            subscriptionId,
            lineNumber,
            reason: `No local redirect stub available for "$${cleanKey}=${val}".`,
          };
        }
        redirectExtensionPath = mappedStub;
      } else if (cleanKey === 'removeparam') {
        if (!val || (val.startsWith('/') && val.endsWith('/'))) {
          return {
            raw: line,
            subscriptionId,
            lineNumber,
            reason: 'Regex or empty $removeparam values require RE2/query regex and are skipped.',
          };
        }
        const cleanParam = val.split('=')[0]?.trim() ?? '';
        if (!cleanParam || /[^\x00-\x7F]/.test(cleanParam)) {
          return {
            raw: line,
            subscriptionId,
            lineNumber,
            reason: `Invalid query parameter "${val}" in $removeparam.`,
          };
        }
        removeParamSet.add(cleanParam);
      } else if (cleanKey === 'third-party' || cleanKey === '3p') {
        domainType = negated ? 'firstParty' : 'thirdParty';
      } else if (cleanKey === 'first-party' || cleanKey === '1p') {
        domainType = negated ? 'thirdParty' : 'firstParty';
      } else if (cleanKey === 'domain') {
        if (!val) {
          return {
            raw: line,
            subscriptionId,
            lineNumber,
            reason: 'Empty domain= option.',
          };
        }
        for (const dToken of val.split('|')) {
          const dom = dToken.trim().toLowerCase();
          if (!dom) continue;
          const cleanDom = dom.startsWith('~') ? dom.slice(1) : dom;
          if (!isValidDnrDomain(cleanDom)) {
            return {
              raw: line,
              subscriptionId,
              lineNumber,
              reason: `Invalid domain "${dom}" in $domain= option (Chrome DNR requires exact ASCII hostnames).`,
            };
          }
          if (dom.startsWith('~')) {
            excludedInitiatorDomainSet.add(cleanDom);
          } else {
            initiatorDomainSet.add(cleanDom);
          }
        }
      } else if (cleanKey in ABP_RESOURCE_TYPE_MAP) {
        const mapped = ABP_RESOURCE_TYPE_MAP[cleanKey];
        if (!mapped) continue;
        if (negated) {
          excludedResourceTypeSet.add(mapped);
        } else {
          resourceTypeSet.add(mapped);
        }
      } else {
        return {
          raw: line,
          subscriptionId,
          lineNumber,
          reason: `Unknown or unimplemented ABP option "$${opt}".`,
        };
      }
    }
  }

  if (isGenerichide) {
    const domains = new Set<string>(initiatorDomainSet);
    if (pattern) {
      const stripped = pattern
        .replace(/^\|\|/, '')
        .replace(/^https?:\/\//i, '')
        .replace(/[\^/]$/, '')
        .replace(/\/\*$/, '')
        .trim()
        .toLowerCase();
      if (!isValidDnrDomain(stripped)) {
        return {
          raw: line,
          subscriptionId,
          lineNumber,
          reason: `Unsupported path or wildcard in $generichide rule pattern "${pattern}".`,
        };
      }
      domains.add(stripped);
    }
    if (domains.size === 0) {
      return {
        raw: line,
        subscriptionId,
        lineNumber,
        reason: '$generichide rule requires a target domain.',
      };
    }
    return {
      kind: 'cosmetic',
      raw: line,
      subscriptionId,
      isException: true,
      isGenerichide: true,
      domains: Array.from(domains),
      excludedDomains: Array.from(excludedInitiatorDomainSet),
      selector: '*',
    };
  }

  if (
    !pattern &&
    initiatorDomainSet.size === 0 &&
    removeParamSet.size === 0
  ) {
    return {
      raw: line,
      subscriptionId,
      lineNumber,
      reason: 'Network filter has neither a URL pattern nor an initiator domain constraint.',
    };
  }

  return {
    kind: 'network',
    raw: line,
    subscriptionId,
    isException,
    isImportant,
    ...(isBadfilter ? { isBadfilter: true } : {}),
    pattern,
    matchCase,
    domainType,
    resourceTypes: Array.from(resourceTypeSet),
    excludedResourceTypes: Array.from(excludedResourceTypeSet),
    initiatorDomains: Array.from(initiatorDomainSet),
    excludedInitiatorDomains: Array.from(excludedInitiatorDomainSet),
    ...(removeParamSet.size > 0
      ? { removeParams: Array.from(removeParamSet) }
      : {}),
    ...(redirectExtensionPath ? { redirectExtensionPath } : {}),
  };
}

/** Parses a multi-line ABP filter list string into normalized IR records and diagnostics. */
export function parseFilterList(rawText: string, subscriptionId: string): ParseResult {
  const lines = rawText.split(/\r?\n/);
  const networkFilters: NetworkFilterIR[] = [];
  const cosmeticFilters: CosmeticFilterIR[] = [];
  const unsupported: UnsupportedFilterReport[] = [];
  let commentsCount = 0;

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx] ?? '';
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('!') || (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
      if (trimmed) commentsCount++;
      continue;
    }

    const parsed = parseAbpLine(line, idx + 1, subscriptionId);
    if (!parsed) continue;

    if ('reason' in parsed) {
      unsupported.push(parsed);
    } else if (parsed.kind === 'network') {
      networkFilters.push(parsed);
    } else {
      cosmeticFilters.push(parsed);
    }
  }

  return {
    networkFilters,
    cosmeticFilters,
    unsupported,
    commentsCount,
    totalLines: lines.length,
  };
}
