import { browser } from 'wxt/browser';
import type { Subscription } from '../core/types';
import staticCountsJson from '../data/generated/static-counts.json';
import defaultsJson from './defaults.json';
import subscriptionsJson from './subscriptions.json';

export interface AppDefaults {
  protectionEnabled: boolean;
  cosmeticEnabled: boolean;
  scriptletsEnabled: boolean;
  youtubeAdsEnabled: boolean;
  showBadgeCount: boolean;
  autoUpdateRemoteLists: boolean;
  allowlist: string[];
  customRulesTemplate: string;
  syncIntervalMinutes: number;
  remoteFetchTimeoutMs: number;
  remoteMaxBytes: number;
}

export interface SubscriptionConfigItem {
  id: string;
  name: string;
  description: string;
  sourceUrl: string;
  license: string;
  enabledByDefault: boolean;
  bucket: 'static' | 'dynamic';
  dnrRulesetId?: string;
  outputRulesetPath?: string;
  localDataFile: string;
  maxStaticRules?: number;
  version: string;
}

export interface AppMetadata {
  name: string;
  shortName: string;
  version: string;
  description: string;
}

const staticRuleCounts = staticCountsJson as Record<string, number>;

export const APP_DEFAULTS: AppDefaults = defaultsJson;

export const APP_LINKS = {
  repo: 'https://github.com/devaraj22/adfree',
  privacy: 'https://github.com/devaraj22/adfree/blob/main/PRIVACY.md',
  support: 'https://github.com/devaraj22/adfree/issues',
  reportIssue: 'https://github.com/devaraj22/adfree/issues/new',
} as const;

export const FEEDBACK_CONFIG = {
  /**
   * Public HTTPS form endpoint for the in-extension "Send Report" button.
   * Examples:
   * - Formspree: "https://formspree.io/f/YOUR_FORM_ID"
   * - Web3Forms: "https://api.web3forms.com/submit" (also set web3formsAccessKey)
   * Leave empty to disable outbound sending until configured.
   */
  endpoint: '',
  /** Public Web3Forms access key (leave empty when using Formspree or a custom endpoint). */
  web3formsAccessKey: '',
} as const;

export const SUBSCRIPTION_CATALOG: Subscription[] = (
  subscriptionsJson as SubscriptionConfigItem[]
).map((item) => ({
  id: item.id,
  name: item.name,
  description: item.description,
  sourceUrl: item.sourceUrl,
  license: item.license,
  enabled: item.enabledByDefault,
  bucket: item.bucket,
  dnrRulesetId: item.dnrRulesetId,
  outputRulesetPath: item.outputRulesetPath,
  staticRuleCount: staticRuleCounts[item.id] ?? 0,
  version: item.version,
  lastUpdated: 'Bundled',
}));

export function getAppMetadata(): AppMetadata {
  try {
    if (browser?.runtime?.getManifest) {
      const manifest = browser.runtime.getManifest();
      return {
        name: manifest.short_name ?? manifest.name,
        shortName: manifest.short_name ?? manifest.name,
        version: manifest.version,
        description: manifest.description ?? '',
      };
    }
  } catch {
    // Fallback outside extension runtime
  }

  return {
    name: 'AdFree',
    shortName: 'AdFree',
    version: '1.0.2',
    description: 'Local-first network and cosmetic content blocker.',
  };
}
