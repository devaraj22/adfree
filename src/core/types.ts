/** Chrome Manifest V3 Declarative Net Request supported resource types. */
export type DnrResourceType =
  | 'main_frame'
  | 'sub_frame'
  | 'stylesheet'
  | 'script'
  | 'image'
  | 'font'
  | 'object'
  | 'xmlhttprequest'
  | 'ping'
  | 'media'
  | 'websocket'
  | 'other';

export type DnrActionType = 'block' | 'allow' | 'allowAllRequests' | 'redirect';
export type DnrDomainType = 'firstParty' | 'thirdParty';
export type RuleBucket = 'static' | 'dynamic' | 'session';

/** Chrome Manifest V3 Declarative Net Request rule schema. */
export interface DnrRule {
  id: number;
  priority: number;
  action: {
    type: DnrActionType;
    redirect?: {
      extensionPath?: string;
      transform?: {
        queryTransform?: {
          removeParams?: string[];
        };
      };
    };
  };
  condition: {
    urlFilter?: string;
    isUrlFilterCaseSensitive?: boolean;
    resourceTypes?: DnrResourceType[];
    excludedResourceTypes?: DnrResourceType[];
    domainType?: DnrDomainType;
    requestDomains?: string[];
    excludedRequestDomains?: string[];
    initiatorDomains?: string[];
    excludedInitiatorDomains?: string[];
  };
  /** Internal compiler metadata stripped before passing rules to browser.declarativeNetRequest. */
  _meta?: {
    sourceFilter: string;
    subscriptionId: string;
    bucket: RuleBucket;
  };
}

/** Pure Chrome DNR rule without internal metadata. */
export type PureDnrRule = Omit<DnrRule, '_meta'>;

/** Internal Filter Representation (IR) for network rules. */
export interface NetworkFilterIR {
  kind: 'network';
  raw: string;
  subscriptionId: string;
  isException: boolean;
  isImportant?: boolean;
  isBadfilter?: boolean;
  pattern: string;
  matchCase: boolean;
  domainType?: DnrDomainType;
  resourceTypes: DnrResourceType[];
  excludedResourceTypes: DnrResourceType[];
  initiatorDomains: string[];
  excludedInitiatorDomains: string[];
  removeParams?: string[];
  redirectExtensionPath?: string;
}

/** Internal Filter Representation (IR) for cosmetic element-hiding rules. */
export interface CosmeticFilterIR {
  kind: 'cosmetic';
  raw: string;
  subscriptionId: string;
  isException: boolean;
  isGenerichide?: boolean;
  domains: string[];
  excludedDomains: string[];
  selector: string;
  containsText?: string;
}

export interface ProceduralCosmeticRule {
  domains: string[];
  excludedDomains: string[];
  baseSelector: string;
  containsText: string;
}

/** Explicit diagnostic entry for unsupported or malformed ABP filter syntax. */
export interface UnsupportedFilterReport {
  raw: string;
  subscriptionId: string;
  lineNumber: number;
  reason: string;
}

export interface ParseResult {
  networkFilters: NetworkFilterIR[];
  cosmeticFilters: CosmeticFilterIR[];
  unsupported: UnsupportedFilterReport[];
  commentsCount: number;
  totalLines: number;
}

export interface Subscription {
  id: string;
  name: string;
  description: string;
  sourceUrl: string;
  license: string;
  enabled: boolean;
  bucket: RuleBucket;
  dnrRulesetId?: string;
  outputRulesetPath?: string;
  staticRuleCount?: number;
  version: string;
  lastUpdated: string;
}

export interface CustomSubscriptionEntry {
  id: string;
  name: string;
  sourceUrl: string;
  enabled: boolean;
  lastUpdated: string;
  rawContent: string;
}

export interface ExtensionSettings {
  protectionEnabled: boolean;
  cosmeticEnabled: boolean;
  scriptletsEnabled: boolean;
  youtubeAdsEnabled: boolean;
  showBadgeCount: boolean;
  autoUpdateRemoteLists: boolean;
  allowlist: string[];
  customRulesRaw: string;
  enabledSubscriptions: Record<string, boolean>;
  remoteOverrides: Record<string, { rawContent: string; lastUpdated: string }>;
  customSubscriptions: CustomSubscriptionEntry[];
  lastSyncedAt: string | null;
}

/** Pre-compiled cosmetic selector index for fast domain-scoped lookup. */
export interface CosmeticIndex {
  globalSelectors: string[];
  scopedRules: {
    domains: string[];
    excludedDomains: string[];
    selector: string;
  }[];
  /** Optional O(1) domain map for scoped rules with only positive domain lists. */
  scopedByDomain?: Record<string, string[]>;
  /** Domains exempted from generic cosmetic hiding via @@||domain^$generichide. */
  generichideDomains?: string[];
  proceduralRules: ProceduralCosmeticRule[];
  exceptions: {
    domains: string[];
    excludedDomains: string[];
    selector: string;
  }[];
}

export interface QuotaUsage {
  staticCount: number;
  staticLimit: number;
  dynamicCount: number;
  dynamicLimit: number;
  sessionCount: number;
  sessionLimit: number;
  cosmeticCount: number;
  unsupportedCount: number;
}

export interface CompiledSummary {
  totalActiveRules: number;
  enabledListCount: number;
  totalListCount: number;
  quota: QuotaUsage;
  lastError: string | null;
  syncedAt: string;
}

export interface EvaluationResult {
  action: 'block' | 'allow';
  matchedRule: DnrRule | null;
  evaluatedCount: number;
  reason: string;
}

export type StatsCategory = 'ads' | 'trackers' | 'youtube' | 'other';

export interface DailyStatsCounts {
  ads: number;
  trackers: number;
  youtube: number;
  other: number;
}

export interface LocalStatsStore {
  days: Record<string, DailyStatsCounts>;
  seenKeys: string[];
}
