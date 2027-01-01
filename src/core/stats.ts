import type {
  DailyStatsCounts,
  LocalStatsStore,
  StatsCategory,
} from './types';

export const STATS_RETENTION_DAYS = 7;
const MAX_SEEN_KEYS = 400;

export const STATS_CATEGORIES: readonly StatsCategory[] = [
  'ads',
  'trackers',
  'youtube',
  'other',
] as const;

export interface MatchedRuleRecord {
  ruleId: number;
  rulesetId: string;
  tabId: number;
  timeStamp: number;
}

export function createEmptyDailyCounts(): DailyStatsCounts {
  return { ads: 0, trackers: 0, youtube: 0, other: 0 };
}

export function createEmptyStatsStore(): LocalStatsStore {
  return { days: {}, seenKeys: [] };
}

export function toLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Classifies a matched DNR rule strictly from its ruleset ID and rule ID range.
 * Compatibility allow rules (YouTube safe-mode IDs 85001-90000) and site allowlist
 * rules (dynamic IDs >= 90001) return null so they are never counted as blocked.
 */
export function classifyMatchedRule(
  rulesetId: string,
  ruleId: number
): StatsCategory | null {
  if (rulesetId === 'ads_core_static') return 'ads';
  if (rulesetId === 'privacy_core_static' || rulesetId === 'peter_lowe_static') {
    return 'trackers';
  }
  if (rulesetId === 'annoyances_core_static') return 'other';
  if (rulesetId === '_dynamic' || rulesetId === '_session') {
    if (ruleId >= 85001) return null; // YouTube compatibility & site allowlist exception rules
    return 'other';
  }
  return 'other';
}

export function getRecentDateKeys(
  daysCount: number = STATS_RETENTION_DAYS,
  now: Date = new Date()
): string[] {
  const keys: string[] = [];
  for (let i = daysCount - 1; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(now.getDate() - i);
    keys.push(toLocalDateKey(d));
  }
  return keys;
}

export function formatShortWeekday(dateKey: string): string {
  const parts = dateKey.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return dateKey;
  const dt = new Date(parts[0]!, parts[1]! - 1, parts[2]!);
  return dt.toLocaleDateString('en-US', { weekday: 'short' });
}

/**
 * Merges newly observed DNR rule matches into the local 7-day rolling stats store
 * without storing any browsing URLs, domains, or cookies.
 */
export function recordMatchedRules(
  store: LocalStatsStore,
  matches: MatchedRuleRecord[],
  now: Date = new Date()
): { store: LocalStatsStore; added: number } {
  const allowedKeys = new Set(getRecentDateKeys(STATS_RETENTION_DAYS, now));
  const nextDays: Record<string, DailyStatsCounts> = {};
  for (const [k, v] of Object.entries(store.days)) {
    if (allowedKeys.has(k)) {
      nextDays[k] = { ...v };
    }
  }

  const seenSet = new Set(store.seenKeys);
  const nextSeen = [...store.seenKeys];
  let added = 0;

  for (const match of matches) {
    const category = classifyMatchedRule(match.rulesetId, match.ruleId);
    if (!category) continue;

    const bucketTs = Math.floor(match.timeStamp);
    const dedupeKey = `${match.tabId}:${match.rulesetId}:${match.ruleId}:${bucketTs}`;
    if (seenSet.has(dedupeKey)) continue;

    const matchDate = new Date(match.timeStamp);
    const dateKey = Number.isFinite(matchDate.getTime())
      ? toLocalDateKey(matchDate)
      : toLocalDateKey(now);
    if (!allowedKeys.has(dateKey)) continue;

    const bucket = nextDays[dateKey] ?? createEmptyDailyCounts();
    bucket[category] += 1;
    nextDays[dateKey] = bucket;

    seenSet.add(dedupeKey);
    nextSeen.push(dedupeKey);
    added++;
  }

  const trimmedSeen =
    nextSeen.length > MAX_SEEN_KEYS
      ? nextSeen.slice(nextSeen.length - MAX_SEEN_KEYS)
      : nextSeen;

  return {
    store: { days: nextDays, seenKeys: trimmedSeen },
    added,
  };
}

export function summarizeStatsWindow(
  store: LocalStatsStore,
  filter: StatsCategory | 'all',
  now: Date = new Date()
): {
  points: { dateKey: string; label: string; value: number }[];
  totals: DailyStatsCounts;
  grandTotal: number;
} {
  const keys = getRecentDateKeys(STATS_RETENTION_DAYS, now);
  const totals = createEmptyDailyCounts();

  const points = keys.map((dateKey) => {
    const bucket = store.days[dateKey] ?? createEmptyDailyCounts();
    totals.ads += bucket.ads;
    totals.trackers += bucket.trackers;
    totals.youtube += bucket.youtube;
    totals.other += bucket.other;

    const value =
      filter === 'all'
        ? bucket.ads + bucket.trackers + bucket.youtube + bucket.other
        : bucket[filter];

    return {
      dateKey,
      label: formatShortWeekday(dateKey),
      value,
    };
  });

  const grandTotal =
    filter === 'all'
      ? totals.ads + totals.trackers + totals.youtube + totals.other
      : totals[filter];

  return { points, totals, grandTotal };
}

/** Builds smooth SVG line and closed area paths for non-negative numeric series. */
export function buildSmoothChartPath(
  values: number[],
  width: number,
  height: number,
  padTop = 10,
  padBottom = 4
): { linePath: string; areaPath: string; maxVal: number; peakIndex: number } {
  const count = values.length;
  if (count === 0) {
    return { linePath: '', areaPath: '', maxVal: 0, peakIndex: -1 };
  }

  const maxVal = Math.max(0, ...values);
  let peakIndex = -1;
  if (maxVal > 0) {
    peakIndex = values.findIndex((v) => v === maxVal);
  }

  const innerH = Math.max(1, height - padTop - padBottom);
  const baseline = height - padBottom;
  const stepX = count > 1 ? width / (count - 1) : width;

  const coords = values.map((v, i) => ({
    x: Number((i * stepX).toFixed(2)),
    y: Number(
      (maxVal > 0 ? baseline - (v / maxVal) * innerH : baseline).toFixed(2)
    ),
  }));

  if (coords.length === 1) {
    const p = coords[0]!;
    return {
      linePath: `M ${p.x} ${p.y}`,
      areaPath: `M ${p.x} ${baseline} L ${p.x} ${p.y} Z`,
      maxVal,
      peakIndex,
    };
  }

  let linePath = `M ${coords[0]!.x} ${coords[0]!.y}`;
  for (let i = 0; i < coords.length - 1; i++) {
    const p0 = coords[Math.max(0, i - 1)]!;
    const p1 = coords[i]!;
    const p2 = coords[i + 1]!;
    const p3 = coords[Math.min(coords.length - 1, i + 2)]!;

    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = Math.min(baseline, Math.max(padTop, p1.y + (p2.y - p0.y) / 6));
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = Math.min(baseline, Math.max(padTop, p2.y - (p3.y - p1.y) / 6));

    linePath += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${p2.x} ${p2.y}`;
  }

  const last = coords[coords.length - 1]!;
  const areaPath = `${linePath} L ${last.x} ${baseline} L ${coords[0]!.x} ${baseline} Z`;

  return { linePath, areaPath, maxVal, peakIndex };
}
