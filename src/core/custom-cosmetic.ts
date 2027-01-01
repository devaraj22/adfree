import { isSafeCssSelector } from './compiler/cosmetic-compiler';
import { normalizeDomainInput } from './compiler/dnr-compiler';

export interface ParsedHiddenEntry {
  lineIndex: number;
  raw: string;
  domainLabel: string;
  domainKey: string;
  selector: string;
  kind: 'css' | 'procedural';
}

export function isCosmeticRuleLine(trimmed: string): boolean {
  if (!trimmed || trimmed.startsWith('!') || trimmed.startsWith('[')) return false;
  return trimmed.includes('##') || trimmed.includes('#?#');
}

export function parseHiddenEntries(rawText: string): ParsedHiddenEntry[] {
  const lines = rawText.split(/\r?\n/);
  const entries: ParsedHiddenEntry[] = [];

  for (let i = 0; i < lines.length; i++) {
    const trimmed = (lines[i] ?? '').trim();
    if (!isCosmeticRuleLine(trimmed)) continue;
    if (trimmed.includes('#@#')) continue;

    const procIdx = trimmed.indexOf('#?#');
    const cssIdx = trimmed.indexOf('##');
    const isProc = procIdx !== -1 && (cssIdx === -1 || procIdx < cssIdx);
    const sepIdx = isProc ? procIdx : cssIdx;
    const sepLen = isProc ? 3 : 2;
    const domainPart = trimmed.slice(0, sepIdx).trim();
    const selector = trimmed.slice(sepIdx + sepLen).trim();
    if (!selector) continue;

    const domainKey = domainPart ? domainPart.toLowerCase() : '*';
    entries.push({
      lineIndex: i,
      raw: trimmed,
      domainLabel: domainPart || 'All sites',
      domainKey,
      selector,
      kind: isProc ? 'procedural' : 'css',
    });
  }

  return entries;
}

export function groupHiddenEntriesByDomain(
  entries: ParsedHiddenEntry[]
): { domainKey: string; domainLabel: string; items: ParsedHiddenEntry[] }[] {
  const map = new Map<
    string,
    { domainKey: string; domainLabel: string; items: ParsedHiddenEntry[] }
  >();

  for (const entry of entries) {
    let group = map.get(entry.domainKey);
    if (!group) {
      group = {
        domainKey: entry.domainKey,
        domainLabel: entry.domainLabel,
        items: [],
      };
      map.set(entry.domainKey, group);
    }
    group.items.push(entry);
  }

  return Array.from(map.values()).sort((a, b) => {
    if (a.domainKey === '*') return 1;
    if (b.domainKey === '*') return -1;
    return a.domainLabel.localeCompare(b.domainLabel);
  });
}

export function replaceHiddenRuleSelector(
  rawText: string,
  lineIndex: number,
  nextSelector: string
): { ok: true; nextRaw: string } | { ok: false; error: string } {
  const cleanSelector = nextSelector.trim();
  if (!cleanSelector || !isSafeCssSelector(cleanSelector) || /[\r\n]/.test(cleanSelector)) {
    return { ok: false, error: 'Enter a valid CSS selector (e.g. .banner-ad or #promo-box).' };
  }

  const lines = rawText.split(/\r?\n/);
  const target = (lines[lineIndex] ?? '').trim();
  if (!isCosmeticRuleLine(target) || target.includes('#@#')) {
    return { ok: false, error: 'Target rule could not be found.' };
  }

  const procIdx = target.indexOf('#?#');
  const cssIdx = target.indexOf('##');
  const isProc = procIdx !== -1 && (cssIdx === -1 || procIdx < cssIdx);
  const sep = isProc ? '#?#' : '##';
  const sepIdx = isProc ? procIdx : cssIdx;
  const domainPart = target.slice(0, sepIdx).trim();
  const nextLine = `${domainPart}${sep}${cleanSelector}`;

  lines[lineIndex] = nextLine;
  return { ok: true, nextRaw: lines.join('\n') };
}

export function removeHiddenRuleLine(rawText: string, lineIndex: number): string {
  const lines = rawText.split(/\r?\n/);
  return lines
    .filter((_, idx) => idx !== lineIndex)
    .join('\n')
    .replace(/\n{3,}/g, '\n\n');
}

export function clearAllHiddenRules(rawText: string): string {
  const lines = rawText.split(/\r?\n/);
  return lines
    .filter((line) => {
      const trimmed = line.trim();
      return !isCosmeticRuleLine(trimmed) || trimmed.includes('#@#');
    })
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trimEnd();
}

export function buildHiddenRuleLine(
  rawDomain: string,
  rawSelector: string
): { ok: true; ruleLine: string } | { ok: false; error: string } {
  const trimmedDomain = rawDomain.trim();
  const cleanDomain = trimmedDomain ? normalizeDomainInput(trimmedDomain) : '';
  if (trimmedDomain && !cleanDomain) {
    return {
      ok: false,
      error: 'Enter a valid hostname (e.g. example.com) or leave blank for all sites.',
    };
  }
  const cleanSelector = rawSelector.trim();
  if (!cleanSelector || !isSafeCssSelector(cleanSelector) || /[\r\n]/.test(cleanSelector)) {
    return { ok: false, error: 'Enter a valid CSS selector (e.g. .banner-ad or #promo-box).' };
  }
  return { ok: true, ruleLine: `${cleanDomain}##${cleanSelector}` };
}
