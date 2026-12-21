import { validateDnrRule } from '../compiler/dnr-compiler';
import { CHROME_MV3_QUOTAS } from '../constants';
import type { DnrRule, RuleBucket } from '../types';

export interface RuleManagerSnapshot {
  staticRules: DnrRule[];
  dynamicRules: DnrRule[];
  sessionRules: DnrRule[];
}

export class AtomicRuleManager {
  private state: RuleManagerSnapshot = {
    staticRules: [],
    dynamicRules: [],
    sessionRules: [],
  };

  getSnapshot(): RuleManagerSnapshot {
    return {
      staticRules: [...this.state.staticRules],
      dynamicRules: [...this.state.dynamicRules],
      sessionRules: [...this.state.sessionRules],
    };
  }

  getAllActiveRules(): DnrRule[] {
    return [
      ...this.state.staticRules,
      ...this.state.dynamicRules,
      ...this.state.sessionRules,
    ];
  }

  /**
   * Atomically replaces rules in a target bucket.
   * If validation or quota checks fail, existing protection remains untouched.
   */
  applyBucketUpdate(
    bucket: RuleBucket,
    nextRules: DnrRule[],
    customQuotaOverride?: number
  ): { ok: boolean; error?: string } {
    const quota =
      customQuotaOverride ??
      (bucket === 'static'
        ? CHROME_MV3_QUOTAS.STATIC_GUARANTEED_MINIMUM
        : bucket === 'dynamic'
          ? CHROME_MV3_QUOTAS.DYNAMIC_MAX
          : CHROME_MV3_QUOTAS.SESSION_MAX);

    if (nextRules.length > quota) {
      return {
        ok: false,
        error: `Quota exceeded for ${bucket} bucket: ${nextRules.length} rules > limit of ${quota}. Previous rules preserved.`,
      };
    }

    for (const rule of nextRules) {
      const err = validateDnrRule(rule);
      if (err) {
        return {
          ok: false,
          error: `Validation failed on rule #${rule.id}: ${err}. Rollback triggered; previous rules preserved.`,
        };
      }
    }

    if (bucket === 'static') this.state.staticRules = [...nextRules];
    if (bucket === 'dynamic') this.state.dynamicRules = [...nextRules];
    if (bucket === 'session') this.state.sessionRules = [...nextRules];

    return { ok: true };
  }
}
