import { browser, type Browser } from 'wxt/browser';
import { stripRuleMeta } from '../core/compiler/dnr-compiler';
import { CHROME_MV3_QUOTAS } from '../core/constants';
import type { DnrRule } from '../core/types';

export interface DnrApplyParams {
  enableStaticRulesetIds: string[];
  disableStaticRulesetIds: string[];
  dynamicRules: DnrRule[];
}

export interface DnrApplySummary {
  dynamicApplied: number;
  dynamicRemoved: number;
  enabledRulesetIds: string[];
}

let dnrMutex: Promise<void> = Promise.resolve();

function withDnrLock<T>(task: () => Promise<T>): Promise<T> {
  const run = dnrMutex.then(task, task);
  dnrMutex = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

export function applyExtensionRulesAtomically(
  params: DnrApplyParams
): Promise<DnrApplySummary> {
  return withDnrLock(async () => {
    if (!browser?.declarativeNetRequest) {
      return {
        dynamicApplied: params.dynamicRules.length,
        dynamicRemoved: 0,
        enabledRulesetIds: params.enableStaticRulesetIds,
      };
    }

    const dnr = browser.declarativeNetRequest;
    const maxDynamic =
      dnr.MAX_NUMBER_OF_DYNAMIC_RULES ??
      dnr.MAX_NUMBER_OF_DYNAMIC_AND_SESSION_RULES ??
      CHROME_MV3_QUOTAS.DYNAMIC_MAX;

    if (params.dynamicRules.length > maxDynamic) {
      throw new Error(
        `Dynamic rule limit exceeded (${params.dynamicRules.length} > ${maxDynamic}).`
      );
    }

    const [existingDynamic, prevEnabledRulesets] = await Promise.all([
      dnr.getDynamicRules(),
      dnr.getEnabledRulesets(),
    ]);
    const removeRuleIds = existingDynamic.map((rule) => rule.id);
    const cleanAddRules = stripRuleMeta(
      params.dynamicRules
    ) as Browser.declarativeNetRequest.Rule[];

    const staticChanged =
      params.enableStaticRulesetIds.length > 0 ||
      params.disableStaticRulesetIds.length > 0;

    if (staticChanged) {
      await dnr.updateEnabledRulesets({
        enableRulesetIds: params.enableStaticRulesetIds,
        disableRulesetIds: params.disableStaticRulesetIds,
      });
    }

    try {
      await dnr.updateDynamicRules({
        removeRuleIds,
        addRules: cleanAddRules,
      });
    } catch (err) {
      if (staticChanged) {
        const prevSet = new Set(prevEnabledRulesets);
        const revertDisable = params.enableStaticRulesetIds.filter((id) => !prevSet.has(id));
        const revertEnable = params.disableStaticRulesetIds.filter((id) => prevSet.has(id));
        await dnr
          .updateEnabledRulesets({
            enableRulesetIds: revertEnable,
            disableRulesetIds: revertDisable,
          })
          .catch(() => {});
      }
      throw err;
    }

    const enabledRulesetIds = await dnr.getEnabledRulesets();

    return {
      dynamicApplied: cleanAddRules.length,
      dynamicRemoved: removeRuleIds.length,
      enabledRulesetIds,
    };
  });
}

export async function readLiveDnrCounts(): Promise<{
  dynamicCount: number;
  sessionCount: number;
  enabledRulesetIds: string[];
}> {
  if (!browser?.declarativeNetRequest) {
    return { dynamicCount: 0, sessionCount: 0, enabledRulesetIds: [] };
  }

  const dnr = browser.declarativeNetRequest;
  const [dynamicRules, sessionRules, enabledRulesets] = await Promise.all([
    dnr.getDynamicRules(),
    dnr.getSessionRules(),
    dnr.getEnabledRulesets(),
  ]);

  return {
    dynamicCount: dynamicRules.length,
    sessionCount: sessionRules.length,
    enabledRulesetIds: enabledRulesets,
  };
}
