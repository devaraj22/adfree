import {
  formatCosmeticCss,
  resolveCosmeticSelectorsFromIndex,
  resolveProceduralRulesFromIndex,
} from '../core/compiler/cosmetic-compiler';
import { normalizeDomainInput } from '../core/compiler/dnr-compiler';
import type {
  CosmeticIndex,
  ExtensionSettings,
  ProceduralCosmeticRule,
} from '../core/types';

export function findMatchingAllowlistEntry(
  allowlist: string[],
  hostname: string | null
): string | null {
  if (!hostname) return null;
  const cleanHost = normalizeDomainInput(hostname);
  if (!cleanHost) return null;

  for (const rawEntry of allowlist) {
    const entry = normalizeDomainInput(rawEntry);
    if (!entry) continue;
    if (cleanHost === entry || cleanHost.endsWith(`.${entry}`)) {
      return rawEntry;
    }
  }
  return null;
}

export function resolveCosmeticCssFromCache(
  cosmeticIndex: CosmeticIndex | null,
  settings: ExtensionSettings,
  hostname: string
): string {
  if (!cosmeticIndex || !settings.protectionEnabled || !settings.cosmeticEnabled) {
    return '';
  }

  if (findMatchingAllowlistEntry(settings.allowlist, hostname)) {
    return '';
  }

  const selectors = resolveCosmeticSelectorsFromIndex(cosmeticIndex, hostname);
  return formatCosmeticCss(selectors);
}

export function resolveProceduralRulesForHost(
  cosmeticIndex: CosmeticIndex | null,
  settings: ExtensionSettings,
  hostname: string
): ProceduralCosmeticRule[] {
  if (!cosmeticIndex || !settings.protectionEnabled || !settings.cosmeticEnabled) {
    return [];
  }

  if (findMatchingAllowlistEntry(settings.allowlist, hostname)) {
    return [];
  }

  return resolveProceduralRulesFromIndex(cosmeticIndex, hostname);
}
