import type {
  CosmeticFilterIR,
  CosmeticIndex,
  ProceduralCosmeticRule,
} from '../types';

const CSS_SELECTOR_CHUNK_SIZE = 50;

function hostMatchesDomainList(hostname: string, domains: string[]): boolean {
  return domains.some((d) => hostname === d || hostname.endsWith(`.${d}`));
}

/** Ensures a cosmetic CSS selector cannot break out of a CSS rule block. */
export function isSafeCssSelector(selector: string): boolean {
  const trimmed = selector.trim();
  if (!trimmed) return false;
  if (/[{}]/.test(trimmed)) return false;
  if (/<\s*\/?\s*style/i.test(trimmed)) return false;
  if (/^[:.#\[a-zA-Z0-9*_-]/.test(trimmed) === false) return false;
  return true;
}

/** Builds a pre-compiled cosmetic index with an O(1) domain map for positive-only scoped rules. */
export function buildCosmeticIndex(cosmeticFilters: CosmeticFilterIR[]): CosmeticIndex {
  const globalSet = new Set<string>();
  const scopedRules: CosmeticIndex['scopedRules'] = [];
  const scopedByDomainSets = new Map<string, Set<string>>();
  const generichideSet = new Set<string>();
  const proceduralRules: ProceduralCosmeticRule[] = [];
  const exceptions: CosmeticIndex['exceptions'] = [];

  for (const f of cosmeticFilters) {
    if (f.isGenerichide) {
      if (f.excludedDomains.length === 0) {
        for (const d of f.domains) {
          generichideSet.add(d.toLowerCase());
        }
      }
      continue;
    }

    if (!isSafeCssSelector(f.selector)) continue;

    if (f.isException) {
      exceptions.push({
        domains: f.domains,
        excludedDomains: f.excludedDomains,
        selector: f.selector,
      });
      continue;
    }

    if (f.containsText) {
      proceduralRules.push({
        domains: f.domains,
        excludedDomains: f.excludedDomains,
        baseSelector: f.selector,
        containsText: f.containsText,
      });
      continue;
    }

    if (f.domains.length === 0 && f.excludedDomains.length === 0) {
      globalSet.add(f.selector);
    } else if (f.domains.length > 0 && f.excludedDomains.length === 0) {
      for (const domain of f.domains) {
        let bucket = scopedByDomainSets.get(domain);
        if (!bucket) {
          bucket = new Set<string>();
          scopedByDomainSets.set(domain, bucket);
        }
        bucket.add(f.selector);
      }
    } else {
      scopedRules.push({
        domains: f.domains,
        excludedDomains: f.excludedDomains,
        selector: f.selector,
      });
    }
  }

  const scopedByDomain: Record<string, string[]> = {};
  for (const [domain, set] of scopedByDomainSets.entries()) {
    scopedByDomain[domain] = Array.from(set);
  }
  const generichideDomains = Array.from(generichideSet).sort();

  return {
    globalSelectors: Array.from(globalSet),
    scopedRules,
    scopedByDomain,
    ...(generichideDomains.length > 0 ? { generichideDomains } : {}),
    proceduralRules,
    exceptions,
  };
}

/** Merges multiple pre-compiled CosmeticIndex objects without re-parsing raw text. */
export function mergeCosmeticIndices(indices: CosmeticIndex[]): CosmeticIndex {
  const globalSet = new Set<string>();
  const scopedRules: CosmeticIndex['scopedRules'] = [];
  const scopedByDomainSets = new Map<string, Set<string>>();
  const generichideSet = new Set<string>();
  const proceduralRules: ProceduralCosmeticRule[] = [];
  const exceptions: CosmeticIndex['exceptions'] = [];

  const addDomainSelector = (domain: string, selector: string): void => {
    let bucket = scopedByDomainSets.get(domain);
    if (!bucket) {
      bucket = new Set<string>();
      scopedByDomainSets.set(domain, bucket);
    }
    bucket.add(selector);
  };

  for (const idx of indices) {
    for (const s of idx.globalSelectors) globalSet.add(s);
    scopedRules.push(...idx.scopedRules);
    if (idx.scopedByDomain) {
      for (const [domain, selectors] of Object.entries(idx.scopedByDomain)) {
        for (const s of selectors) {
          addDomainSelector(domain, s);
        }
      }
    }
    if (idx.generichideDomains) {
      for (const d of idx.generichideDomains) {
        generichideSet.add(d.toLowerCase());
      }
    }
    proceduralRules.push(...idx.proceduralRules);
    exceptions.push(...idx.exceptions);
  }

  const scopedByDomain: Record<string, string[]> = {};
  for (const [domain, set] of scopedByDomainSets.entries()) {
    scopedByDomain[domain] = Array.from(set);
  }
  const generichideDomains = Array.from(generichideSet).sort();

  return {
    globalSelectors: Array.from(globalSet),
    scopedRules,
    scopedByDomain,
    ...(generichideDomains.length > 0 ? { generichideDomains } : {}),
    proceduralRules,
    exceptions,
  };
}

/** Counts total active selector/procedural entries in a CosmeticIndex. */
export function countCosmeticEntries(index: CosmeticIndex): number {
  let scopedCount = index.scopedRules.length;
  if (index.scopedByDomain) {
    for (const list of Object.values(index.scopedByDomain)) {
      scopedCount += list.length;
    }
  }
  return index.globalSelectors.length + scopedCount + index.proceduralRules.length;
}

function getDomainSuffixes(hostname: string): string[] {
  const parts = hostname.split('.').filter(Boolean);
  const suffixes: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    suffixes.push(parts.slice(i).join('.'));
  }
  return suffixes;
}

/** Resolves active CSS selectors for targetHostname from a pre-compiled CosmeticIndex. */
export function resolveCosmeticSelectorsFromIndex(
  index: CosmeticIndex,
  targetHostname: string
): string[] {
  const host = targetHostname.toLowerCase();
  const excludedSelectors = new Set<string>();

  for (const ex of index.exceptions) {
    const matchesDomain =
      ex.domains.length === 0 || hostMatchesDomainList(host, ex.domains);
    const isExcluded = hostMatchesDomainList(host, ex.excludedDomains);
    if (matchesDomain && !isExcluded) {
      excludedSelectors.add(ex.selector);
    }
  }

  const isGenericHidden = Boolean(
    index.generichideDomains?.length &&
      hostMatchesDomainList(host, index.generichideDomains)
  );

  const active = new Set<string>();
  if (!isGenericHidden) {
    for (const sel of index.globalSelectors) {
      if (!excludedSelectors.has(sel)) {
        active.add(sel);
      }
    }
  }

  if (index.scopedByDomain) {
    for (const suffix of getDomainSuffixes(host)) {
      const domainSelectors = index.scopedByDomain[suffix];
      if (!domainSelectors) continue;
      for (const sel of domainSelectors) {
        if (!excludedSelectors.has(sel)) {
          active.add(sel);
        }
      }
    }
  }

  for (const rule of index.scopedRules) {
    if (excludedSelectors.has(rule.selector)) continue;
    // Generic rules with only exclusions (e.g. ~example.com##.ad) are skipped under $generichide
    if (isGenericHidden && rule.domains.length === 0) continue;
    const matchesDomain =
      rule.domains.length === 0 || hostMatchesDomainList(host, rule.domains);
    const isExcluded = hostMatchesDomainList(host, rule.excludedDomains);
    if (matchesDomain && !isExcluded) {
      active.add(rule.selector);
    }
  }

  return Array.from(active);
}

/** Resolves procedural text-matching cosmetic rules active on targetHostname. */
export function resolveProceduralRulesFromIndex(
  index: CosmeticIndex,
  targetHostname: string
): ProceduralCosmeticRule[] {
  const host = targetHostname.toLowerCase();
  return index.proceduralRules.filter((rule) => {
    const matchesDomain =
      rule.domains.length === 0 || hostMatchesDomainList(host, rule.domains);
    const isExcluded = hostMatchesDomainList(host, rule.excludedDomains);
    return matchesDomain && !isExcluded;
  });
}

/**
 * Formats validated CSS selectors into chunked hiding rules so a single
 * unsupported selector never invalidates the entire stylesheet.
 */
export function formatCosmeticCss(selectors: string[]): string {
  const canCheckSupport =
    typeof CSS !== 'undefined' && typeof CSS.supports === 'function';

  const validSelectors = selectors.filter((sel) => {
    if (!isSafeCssSelector(sel)) return false;
    if (canCheckSupport) {
      try {
        return CSS.supports(`selector(${sel})`);
      } catch {
        return false;
      }
    }
    return true;
  });

  if (validSelectors.length === 0) {
    return '';
  }

  const chunks: string[] = [];
  for (let i = 0; i < validSelectors.length; i += CSS_SELECTOR_CHUNK_SIZE) {
    const slice = validSelectors.slice(i, i + CSS_SELECTOR_CHUNK_SIZE);
    chunks.push(`${slice.join(',\n')} {\n  display: none !important;\n}`);
  }
  return chunks.join('\n');
}

/** Convenience helper for direct compilation from CosmeticFilterIR[]. */
export function compileCosmeticCss(
  cosmeticFilters: CosmeticFilterIR[],
  targetHostname: string
): string {
  const index = buildCosmeticIndex(cosmeticFilters);
  const selectors = resolveCosmeticSelectorsFromIndex(index, targetHostname);
  return formatCosmeticCss(selectors);
}
