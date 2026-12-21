import { browser } from 'wxt/browser';
import type { CosmeticIndex } from '../core/types';
import staticCosmeticCountsJson from '../data/generated/static-cosmetic-counts.json';

export const STATIC_COSMETIC_COUNTS = staticCosmeticCountsJson as Record<string, number>;

const cosmeticCache = new Map<string, CosmeticIndex | null>();

function getExtensionAssetUrl(relativePath: string): string {
  const clean = `/${relativePath.replace(/^\/+/, '')}`;
  try {
    if (browser?.runtime?.getURL) {
      return browser.runtime.getURL(clean as Parameters<typeof browser.runtime.getURL>[0]);
    }
  } catch {
    // Fallback outside extension runtime (e.g. Vite preview / tests)
  }
  return clean;
}

/** Lazily loads a subscription's pre-compiled cosmetic index from packaged JSON (never bundled in JS). */
export async function loadStaticCosmeticForSub(
  subId: string
): Promise<CosmeticIndex | null> {
  if (cosmeticCache.has(subId)) {
    return cosmeticCache.get(subId) ?? null;
  }

  try {
    const url = getExtensionAssetUrl(`cosmetic/${subId}.json`);
    const res = await fetch(url);
    if (!res.ok) {
      cosmeticCache.set(subId, null);
      return null;
    }
    const parsed = (await res.json()) as CosmeticIndex;
    cosmeticCache.set(subId, parsed);
    return parsed;
  } catch {
    cosmeticCache.set(subId, null);
    return null;
  }
}

export function clearStaticCosmeticCache(): void {
  cosmeticCache.clear();
}
