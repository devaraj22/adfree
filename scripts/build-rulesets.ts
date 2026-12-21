import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import {
  buildCosmeticIndex,
  countCosmeticEntries,
} from '../src/core/compiler/cosmetic-compiler';
import {
  compileNetworkFiltersToDnr,
  stripRuleMeta,
} from '../src/core/compiler/dnr-compiler';
import { CHROME_MV3_QUOTAS } from '../src/core/constants';
import { parseFilterList } from '../src/core/parser/abp-parser';
import type { DnrRule } from '../src/core/types';

interface BuildCatalogItem {
  id: string;
  bucket: 'static' | 'dynamic';
  dnrRulesetId?: string;
  outputRulesetPath?: string;
  localDataFile: string;
  maxStaticRules?: number;
}

function selectWithinBudget(rules: DnrRule[], maxRules: number): DnrRule[] {
  if (rules.length <= maxRules) return rules;

  const scoreRule = (r: DnrRule): number => {
    if (r.action.type === 'allow' || r.action.type === 'allowAllRequests') return 4;
    if (r.action.type === 'redirect') return 3;
    if (r.condition.requestDomains && r.condition.requestDomains.length > 1) return 2;
    return 1;
  };

  return [...rules]
    .sort((a, b) => {
      const sa = scoreRule(a);
      const sb = scoreRule(b);
      if (sb !== sa) return sb - sa;
      if (b.priority !== a.priority) return b.priority - a.priority;
      return a.id - b.id;
    })
    .slice(0, maxRules)
    .map((rule, idx) => ({ ...rule, id: idx + 1 }));
}

const catalogPath = resolve(process.cwd(), 'src', 'config', 'subscriptions.json');
const catalog = JSON.parse(readFileSync(catalogPath, 'utf8')) as BuildCatalogItem[];

const trackingParamsFile = resolve(
  process.cwd(),
  'src',
  'data',
  'rulesets',
  'tracking-params.txt'
);
const trackingParamsRaw = existsSync(trackingParamsFile)
  ? readFileSync(trackingParamsFile, 'utf8')
  : '';

const staticRuleCounts: Record<string, number> = {};
const staticCosmeticCounts: Record<string, number> = {};
const cosmeticOutDir = resolve(process.cwd(), 'public', 'cosmetic');
mkdirSync(cosmeticOutDir, { recursive: true });

for (const item of catalog) {
  if (item.bucket !== 'static') continue;
  if (!item.dnrRulesetId || !item.outputRulesetPath) {
    console.error(
      `Static subscription "${item.id}" is missing dnrRulesetId or outputRulesetPath.`
    );
    process.exit(1);
  }

  const dataPath = resolve(process.cwd(), item.localDataFile);
  if (!existsSync(dataPath)) {
    console.warn(`Missing ${item.localDataFile}, skipping.`);
    continue;
  }

  let rawText = readFileSync(dataPath, 'utf8');
  if (item.id === 'privacy-core' && trackingParamsRaw) {
    rawText = `${rawText}\n${trackingParamsRaw}`;
  }

  const parsed = parseFilterList(rawText, item.id);
  const compiled = compileNetworkFiltersToDnr(parsed.networkFilters, 'static', 1);

  if (compiled.validationErrors.length > 0) {
    console.warn(
      `Skipped ${compiled.validationErrors.length} invalid rules in ${item.id}.`
    );
  }

  const budget = Math.min(
    item.maxStaticRules ?? CHROME_MV3_QUOTAS.STATIC_GUARANTEED_MINIMUM,
    CHROME_MV3_QUOTAS.STATIC_GUARANTEED_MINIMUM
  );
  const budgetedRules = selectWithinBudget(compiled.rules, budget);
  const pureRules = stripRuleMeta(budgetedRules);

  const outFile = resolve(process.cwd(), 'public', item.outputRulesetPath);
  mkdirSync(dirname(outFile), { recursive: true });
  writeFileSync(outFile, `${JSON.stringify(pureRules)}\n`, 'utf8');

  const cosmeticIndex = buildCosmeticIndex(parsed.cosmeticFilters);
  const cosmeticFile = resolve(cosmeticOutDir, `${item.id}.json`);
  writeFileSync(cosmeticFile, `${JSON.stringify(cosmeticIndex)}\n`, 'utf8');

  staticRuleCounts[item.id] = pureRules.length;
  staticCosmeticCounts[item.id] = countCosmeticEntries(cosmeticIndex);

  console.log(
    `Built ${pureRules.length} static rules & ${staticCosmeticCounts[item.id]} cosmetic entries for "${item.id}" (${compiled.duplicatesRemoved} duplicates/badfilters removed) -> ${item.outputRulesetPath}`
  );
}

// Clean up legacy bundled cosmetic JSON so it is never compiled into UI/background chunks
const legacyCosmeticJson = resolve(
  process.cwd(),
  'src',
  'data',
  'generated',
  'static-cosmetic.json'
);
if (existsSync(legacyCosmeticJson)) {
  rmSync(legacyCosmeticJson, { force: true });
}

const countsOut = resolve(
  process.cwd(),
  'src',
  'data',
  'generated',
  'static-counts.json'
);
const cosmeticCountsOut = resolve(
  process.cwd(),
  'src',
  'data',
  'generated',
  'static-cosmetic-counts.json'
);
mkdirSync(dirname(countsOut), { recursive: true });
writeFileSync(countsOut, `${JSON.stringify(staticRuleCounts)}\n`, 'utf8');
writeFileSync(cosmeticCountsOut, `${JSON.stringify(staticCosmeticCounts)}\n`, 'utf8');
console.log(`Built unbundled cosmetic indices -> ${cosmeticOutDir}`);
