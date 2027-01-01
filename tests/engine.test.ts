import { describe, expect, it, vi } from 'vitest';
import {
  buildCosmeticIndex,
  compileCosmeticCss,
  formatCosmeticCss,
  isSafeCssSelector,
  resolveCosmeticSelectorsFromIndex,
  resolveProceduralRulesFromIndex,
} from '../src/core/compiler/cosmetic-compiler';
import {
  buildAllowlistDnrRules,
  compileNetworkFiltersToDnr,
  normalizeDomainInput,
  validateDnrRule,
} from '../src/core/compiler/dnr-compiler';
import { buildYouTubeDnrRules } from '../src/core/youtube-rules';
import {
  buildHiddenRuleLine,
  clearAllHiddenRules,
  groupHiddenEntriesByDomain,
  parseHiddenEntries,
  removeHiddenRuleLine,
  replaceHiddenRuleSelector,
} from '../src/core/custom-cosmetic';
import { evaluateNetworkRequest, getRootDomain } from '../src/core/evaluator/request-evaluator';
import { isValidDnrDomain, parseFilterList } from '../src/core/parser/abp-parser';
import { AtomicRuleManager } from '../src/core/rules/rule-manager';
import type { DnrRule } from '../src/core/types';
import {
  buildSmoothChartPath,
  classifyMatchedRule,
  createEmptyStatsStore,
  recordMatchedRules,
  summarizeStatsWindow,
  toLocalDateKey,
} from '../src/core/stats';
import {
  isAllowedRemoteSubscriptionUrl,
  validateRemoteSubscriptionUrl,
} from '../src/core/url-security';
import {
  compileFromSettings,
  fetchRemoteFilterList,
  findMatchingAllowlistEntry,
  resolveCosmeticCssFromCache,
} from '../src/services/engine.service';
import {
  createDefaultSettings,
  loadSettings,
  sanitizeSettingsImport,
  STORAGE_KEYS,
} from '../src/services/storage.service';
import { TEST_AD_LIST, TEST_PRIVACY_LIST } from './fixtures/sample-lists';

describe('AdFree Core Engine & Bug Fix Verification', () => {
  const parsedAds = parseFilterList(TEST_AD_LIST, 'ads-test');
  const parsedPrivacy = parseFilterList(TEST_PRIVACY_LIST, 'privacy-test');
  const compiled = compileNetworkFiltersToDnr(
    [...parsedAds.networkFilters, ...parsedPrivacy.networkFilters],
    'static',
    1
  );

  it('blocks matching network requests via requestDomains and explicit urlFilter case-sensitivity', () => {
    const domainRes = evaluateNetworkRequest(
      {
        url: 'https://ad.doubleclick.net/pixel.js',
        initiator: 'https://news.example.com',
        resourceType: 'script',
      },
      compiled.rules,
      true
    );
    expect(domainRes.action).toBe('block');
    expect(domainRes.matchedRule?.condition.requestDomains).toContain('doubleclick.net');

    const pathRes = evaluateNetworkRequest(
      {
        url: 'https://cdn.site.org/advertisements/promo-hero.png',
        initiator: 'https://news.example.com',
        resourceType: 'image',
      },
      compiled.rules,
      true
    );
    expect(pathRes.action).toBe('block');
    expect(pathRes.matchedRule?.condition.isUrlFilterCaseSensitive).toBe(false);
  });

  it('allows exception rules (@@) and compiles $document to allowAllRequests', () => {
    const sdkRes = evaluateNetworkRequest(
      {
        url: 'https://doubleclick.net/allowed-sdk.js',
        initiator: 'https://news.example.com',
        resourceType: 'script',
      },
      compiled.rules,
      true
    );
    expect(sdkRes.action).toBe('allow');
    expect(sdkRes.matchedRule?.action.type).toBe('allow');

    const docRule = compiled.rules.find((r) =>
      r.condition.urlFilter?.includes('trusted-doc.example.com')
    );
    expect(docRule?.action.type).toBe('allowAllRequests');
    expect(docRule?.condition.resourceTypes).toEqual(['main_frame']);
  });

  it('isolates allowlisted domains with both allowAllRequests and initiatorDomains', () => {
    const allowRules = buildAllowlistDnrRules(['trusted-site.org'], 90001);
    expect(allowRules).toHaveLength(2);
    expect(allowRules[0]?.action.type).toBe('allowAllRequests');
    expect(allowRules[1]?.action.type).toBe('allow');

    const rules = [...compiled.rules, ...allowRules];

    const allowedSub = evaluateNetworkRequest(
      {
        url: 'https://ad.doubleclick.net/pixel.js',
        initiator: 'https://trusted-site.org/page',
        resourceType: 'script',
      },
      rules,
      true
    );
    const allowedDoc = evaluateNetworkRequest(
      {
        url: 'https://trusted-site.org/home',
        initiator: 'https://trusted-site.org/home',
        resourceType: 'main_frame',
      },
      rules,
      true
    );
    const blockedOther = evaluateNetworkRequest(
      {
        url: 'https://ad.doubleclick.net/pixel.js',
        initiator: 'https://other-site.org/page',
        resourceType: 'script',
      },
      rules,
      true
    );

    expect(allowedSub.action).toBe('allow');
    expect(allowedDoc.action).toBe('allow');
    expect(blockedOther.action).toBe('block');
  });

  it('enforces $third-party across standard and multi-part eTLDs (.co.uk)', () => {
    expect(getRootDomain('ads.bbc.co.uk')).toBe('bbc.co.uk');
    expect(getRootDomain('pixel.analytics-hub.co.uk')).toBe('analytics-hub.co.uk');

    const firstPartyUk = evaluateNetworkRequest(
      {
        url: 'https://pixel.analytics-hub.co.uk/collect',
        initiator: 'https://www.analytics-hub.co.uk/home',
        resourceType: 'image',
      },
      compiled.rules,
      true
    );
    const thirdPartyUk = evaluateNetworkRequest(
      {
        url: 'https://pixel.analytics-hub.co.uk/collect',
        initiator: 'https://www.bbc.co.uk/news',
        resourceType: 'image',
      },
      compiled.rules,
      true
    );

    expect(firstPartyUk.action).toBe('allow');
    expect(thirdPartyUk.action).toBe('block');
  });

  it('enforces $match-case exact casing', () => {
    const exact = evaluateNetworkRequest(
      {
        url: 'https://case-ads.example.com/BannerAd.js',
        initiator: 'https://news.example.com',
        resourceType: 'script',
      },
      compiled.rules,
      true
    );
    const lower = evaluateNetworkRequest(
      {
        url: 'https://case-ads.example.com/bannerad.js',
        initiator: 'https://news.example.com',
        resourceType: 'script',
      },
      compiled.rules,
      true
    );

    expect(exact.action).toBe('block');
    expect(lower.action).toBe('allow');
  });

  it('reports unsupported syntax and invalid DNR domain wildcards explicitly', () => {
    expect(parsedAds.unsupported).toHaveLength(3);
    expect(isValidDnrDomain('*.wildcard.com')).toBe(false);
    expect(isValidDnrDomain('news.example.com')).toBe(true);
    expect(normalizeDomainInput('https://www.Example.COM/path')).toBe('example.com');
    expect(normalizeDomainInput('*.bad.com')).toBe('');
  });

  it('deduplicates identical filters before consuming DNR quota', () => {
    const parsedDup = parseFilterList(
      '||dup-ad.com^\n||dup-ad.com^\n||dup-ad.com^',
      'test'
    );
    const compiledDup = compileNetworkFiltersToDnr(
      parsedDup.networkFilters,
      'dynamic',
      1
    );
    expect(compiledDup.rules).toHaveLength(1);
    expect(compiledDup.duplicatesRemoved).toBe(2);
  });

  it('rolls back invalid updates and rejects quota overflows', () => {
    const mgr = new AtomicRuleManager();
    expect(mgr.applyBucketUpdate('dynamic', compiled.rules).ok).toBe(true);

    const badRule: DnrRule = {
      id: -5,
      priority: 1,
      action: { type: 'block' },
      condition: { urlFilter: '||bad.com^' },
    };
    const failed = mgr.applyBucketUpdate('dynamic', [badRule]);
    expect(failed.ok).toBe(false);
    expect(mgr.getSnapshot().dynamicRules).toHaveLength(compiled.rules.length);

    const overflow = mgr.applyBucketUpdate('dynamic', compiled.rules, 2);
    expect(overflow.ok).toBe(false);
    expect(mgr.getSnapshot().dynamicRules).toHaveLength(compiled.rules.length);
  });

  it('builds pre-compiled cosmetic index and respects exceptions & unsafe selectors', () => {
    const css = compileCosmeticCss(
      [
        ...parsedAds.cosmeticFilters,
        {
          kind: 'cosmetic',
          raw: '##.editorial-callout',
          subscriptionId: 'test',
          isException: false,
          domains: [],
          excludedDomains: [],
          selector: '.editorial-callout',
        },
      ],
      'news.example.com'
    );

    expect(css).toContain('.sticky-footer-banner');
    expect(css).toContain('.sponsored-ad-slot');
    expect(css).not.toContain('.editorial-callout');
    expect(isSafeCssSelector('.ad-banner')).toBe(true);
    expect(isSafeCssSelector('.x { color: red }')).toBe(false);
    expect(isSafeCssSelector('</style><script>')).toBe(false);

    const settings = createDefaultSettings();
    const index = buildCosmeticIndex(parsedAds.cosmeticFilters);
    const resolved = resolveCosmeticCssFromCache(index, settings, 'news.example.com');
    expect(resolved).toContain('.sticky-footer-banner');

    const allowlisted = resolveCosmeticCssFromCache(
      index,
      { ...settings, allowlist: ['example.com'] },
      'news.example.com'
    );
    expect(allowlisted).toBe('');
  });

  it('resolves matching allowlist entries across subdomains', () => {
    expect(findMatchingAllowlistEntry(['example.com'], 'sub.example.com')).toBe('example.com');
    expect(findMatchingAllowlistEntry(['example.com'], 'notexample.com')).toBeNull();
  });

  it('compiles settings from declarative catalog with pre-compiled static rulesets', () => {
    const settings = createDefaultSettings();
    const state = compileFromSettings(settings);

    expect(state.enableStaticRulesetIds).toContain('ads_core_static');
    expect(state.enableStaticRulesetIds).toContain('privacy_core_static');
    expect(state.enableStaticRulesetIds).toContain('peter_lowe_static');
    expect(state.staticRuleCount).toBeGreaterThan(10000);
    expect(state.summary.totalActiveRules).toBeGreaterThan(10000);
    expect(state.validationErrors).toHaveLength(0);
    expect(state.unsupported).toHaveLength(0);
  });

  it('batches pure domain filters into requestDomains rules and supports $removeparam, $redirect, $important, and :-abp-contains', () => {
    const list = [
      '||ad1.example.net^$third-party',
      '||ad2.example.net^$third-party',
      '||*$removeparam=fbclid',
      '||sdk.example.net/ad.js$script,redirect=noopjs',
      '||critical-ad.example.net^$important',
      'news.example.com#?#div:-abp-contains(Sponsored)',
    ].join('\n');

    const parsed = parseFilterList(list, 'upgrade-test');
    const out = compileNetworkFiltersToDnr(parsed.networkFilters, 'dynamic', 1);

    const batched = out.rules.find(
      (r) => r.condition.requestDomains?.includes('ad1.example.net')
    );
    expect(batched?.condition.requestDomains).toEqual([
      'ad1.example.net',
      'ad2.example.net',
    ]);

    const removeParamRule = out.rules.find(
      (r) => r.action.redirect?.transform?.queryTransform?.removeParams
    );
    expect(removeParamRule?.action.type).toBe('redirect');
    expect(removeParamRule?.action.redirect?.transform?.queryTransform?.removeParams).toEqual([
      'fbclid',
    ]);
    expect(removeParamRule?.condition.urlFilter).toBeUndefined();

    const redirectStubRule = out.rules.find(
      (r) => r.action.redirect?.extensionPath === '/redirects/noop.js'
    );
    expect(redirectStubRule?.action.type).toBe('redirect');

    const importantRule = out.rules.find(
      (r) => r.condition.requestDomains?.includes('critical-ad.example.net')
    );
    expect(importantRule?.priority).toBe(50);

    const cosmeticIdx = buildCosmeticIndex(parsed.cosmeticFilters);
    const procedural = resolveProceduralRulesFromIndex(cosmeticIdx, 'news.example.com');
    expect(procedural).toHaveLength(1);
    expect(procedural[0]?.baseSelector).toBe('div');
    expect(procedural[0]?.containsText).toBe('Sponsored');
  });

  it('cancels matching rules with $badfilter, batches $removeparam, fixes image nooptext MIME, and rejects extended cosmetic syntax', () => {
    const list = [
      '||blocked-by-badfilter.example.com/ad.js$script',
      '||blocked-by-badfilter.example.com/ad.js$script,badfilter',
      '@@||ekitan.com/transit/js/ticket-analytics.js$~third-party',
      '@@||ekitan.com/transit/js/ticket-analytics.js$badfilter,~third-party',
      '||*$removeparam=utm_source',
      '||*$removeparam=fbclid',
      '||*$removeparam=gclid',
      '||pixel.example.net/track$image,redirect=nooptext',
      '||shop.example.com/price?amt=$100',
      'example.com##:-abp-properties(base64)',
      'example.com##body[style="opacity: 0;"]:style(opacity: 1 !important;)',
    ].join('\n');

    const parsed = parseFilterList(list, 'fixes-test');
    expect(parsed.cosmeticFilters).toHaveLength(0);
    expect(parsed.unsupported).toHaveLength(2);

    const out = compileNetworkFiltersToDnr(parsed.networkFilters, 'dynamic', 1);
    expect(
      out.rules.some((r) => r.condition.urlFilter?.includes('blocked-by-badfilter'))
    ).toBe(false);
    expect(out.rules.some((r) => r.condition.urlFilter?.includes('ekitan.com'))).toBe(false);

    const removeParamRules = out.rules.filter(
      (r) => r.action.redirect?.transform?.queryTransform?.removeParams
    );
    expect(removeParamRules).toHaveLength(1);
    expect(removeParamRules[0]?.action.redirect?.transform?.queryTransform?.removeParams).toEqual([
      'fbclid',
      'gclid',
      'utm_source',
    ]);

    const imageRedirect = out.rules.find((r) =>
      r.condition.urlFilter?.includes('pixel.example.net')
    );
    expect(imageRedirect?.action.redirect?.extensionPath).toBe('/redirects/1x1.gif');

    const dollarPrice = out.rules.find((r) =>
      r.condition.urlFilter?.includes('amt=$100')
    );
    expect(dollarPrice?.action.type).toBe('block');

    // Pipe characters in the middle of urlFilter must be matched literally, not as regex alternation
    const pipeRule: DnrRule = {
      id: 99,
      priority: 1,
      action: { type: 'block' },
      condition: { urlFilter: '/addyn|*|adtech;', isUrlFilterCaseSensitive: false },
    };
    const unrelated = evaluateNetworkRequest(
      {
        url: 'https://trusted-clean-site.example/app.js',
        initiator: 'https://publisher.example/article',
        resourceType: 'script',
      },
      [pipeRule],
      true
    );
    const matching = evaluateNetworkRequest(
      {
        url: 'https://ad.example/addyn|x|adtech;foo',
        initiator: 'https://publisher.example/article',
        resourceType: 'script',
      },
      [pipeRule],
      true
    );
    expect(unrelated.action).toBe('allow');
    expect(matching.action).toBe('block');
  });

  it('builds safe YouTube compatibility DNR allow rules that override static blocks without breaking playback', () => {
    const ytRules = buildYouTubeDnrRules(85001);
    expect(ytRules.length).toBeGreaterThanOrEqual(6);
    for (const rule of ytRules) {
      expect(validateDnrRule(rule)).toBeNull();
      expect(rule.action.type).toBe('allow');
      expect(rule.priority).toBe(30);
    }

    const adStatusRule = ytRules.find((r) =>
      r.condition.urlFilter?.includes('instream/ad_status.js')
    );
    expect(adStatusRule?.action.type).toBe('allow');

    const staticBlock: DnrRule = {
      id: 1,
      priority: 1,
      action: { type: 'block' },
      condition: { urlFilter: '||youtube.com/pagead/', isUrlFilterCaseSensitive: false },
    };

    const playbackCheck = evaluateNetworkRequest(
      {
        url: 'https://rr1---sn-abc.googlevideo.com/videoplayback?id=123',
        initiator: 'https://www.youtube.com/watch?v=test',
        resourceType: 'media',
      },
      [staticBlock, ...ytRules],
      true
    );
    expect(playbackCheck.action).toBe('allow');

    const pageadCheck = evaluateNetworkRequest(
      {
        url: 'https://www.youtube.com/pagead/adview?ai=abc',
        initiator: 'https://www.youtube.com/watch?v=test',
        resourceType: 'xmlhttprequest',
      },
      [staticBlock, ...ytRules],
      true
    );
    expect(pageadCheck.action).toBe('allow');

    const enabledState = compileFromSettings(createDefaultSettings());
    expect(
      enabledState.dynamicRules.some((r) => r._meta?.subscriptionId === 'youtube-shield')
    ).toBe(true);

    const disabledState = compileFromSettings({
      ...createDefaultSettings(),
      youtubeAdsEnabled: false,
    });
    expect(
      disabledState.dynamicRules.some((r) => r._meta?.subscriptionId === 'youtube-shield')
    ).toBe(false);
  });

  it('parses and enforces @@||domain^$generichide while preserving domain-specific cosmetic rules', () => {
    const parsed = parseFilterList(
      [
        '@@||www.youtube.com^$generichide',
        '@@||music.youtube.com^$generichide',
        '##.global-bait-ad',
        '~other.example##.negated-generic-ad',
        'www.youtube.com##ytd-ad-slot-renderer',
        'www.youtube.com#$#abort()',
        '||bad.example^$generichide',
      ].join('\n'),
      'generichide-test'
    );

    // Blocking (non-exception) $generichide and snippet rules stay unsupported
    expect(parsed.unsupported).toHaveLength(2);

    const index = buildCosmeticIndex(parsed.cosmeticFilters);
    expect(index.generichideDomains).toEqual(['music.youtube.com', 'www.youtube.com']);

    const ytSelectors = resolveCosmeticSelectorsFromIndex(index, 'www.youtube.com');
    expect(ytSelectors).toEqual(['ytd-ad-slot-renderer']);
    expect(ytSelectors).not.toContain('.global-bait-ad');
    expect(ytSelectors).not.toContain('.negated-generic-ad');

    const otherSelectors = resolveCosmeticSelectorsFromIndex(index, 'news.example.com');
    expect(otherSelectors).toContain('.global-bait-ad');
    expect(otherSelectors).toContain('.negated-generic-ad');
    expect(otherSelectors).not.toContain('ytd-ad-slot-renderer');
  });

  it('indexes positive scoped cosmetic rules in scopedByDomain and chunks CSS output', () => {
    const parsed = parseFilterList(
      [
        'example.com##.ad-box',
        'news.example.com##.sticky-ad',
        'example.com#@#.ad-box',
      ].join('\n'),
      'cosmetic-map-test'
    );
    const index = buildCosmeticIndex(parsed.cosmeticFilters);
    expect(index.scopedRules).toHaveLength(0);
    expect(index.scopedByDomain?.['example.com']).toEqual(['.ad-box']);
    expect(index.scopedByDomain?.['news.example.com']).toEqual(['.sticky-ad']);
    expect(resolveCosmeticSelectorsFromIndex(index, 'news.example.com')).toEqual([
      '.sticky-ad',
    ]);

    const manySelectors = Array.from({ length: 120 }, (_, i) => `.ad-slot-${i}`);
    const css = formatCosmeticCss(manySelectors);
    expect(css.match(/display: none !important;/g)).toHaveLength(3);
  });

  it('validates remote subscription URLs against non-HTTPS, credentials, and private/loopback hosts', () => {
    expect(isAllowedRemoteSubscriptionUrl('https://easylist.to/easylist/easylist.txt')).toBe(true);
    expect(isAllowedRemoteSubscriptionUrl('https://pgl.yoyo.org/adservers/serverlist.php')).toBe(true);

    expect(isAllowedRemoteSubscriptionUrl('http://easylist.to/easylist/easylist.txt')).toBe(false);
    expect(isAllowedRemoteSubscriptionUrl('https://user:pass@easylist.to/list.txt')).toBe(false);
    expect(isAllowedRemoteSubscriptionUrl('https://localhost/list.txt')).toBe(false);
    expect(isAllowedRemoteSubscriptionUrl('https://sub.localhost/list.txt')).toBe(false);
    expect(isAllowedRemoteSubscriptionUrl('https://printer.local/list.txt')).toBe(false);
    expect(isAllowedRemoteSubscriptionUrl('https://service.internal/list.txt')).toBe(false);
    expect(isAllowedRemoteSubscriptionUrl('https://127.0.0.1/list.txt')).toBe(false);
    expect(isAllowedRemoteSubscriptionUrl('https://169.254.169.254/latest/meta-data')).toBe(false);
    expect(isAllowedRemoteSubscriptionUrl('https://10.0.0.5/list.txt')).toBe(false);
    expect(isAllowedRemoteSubscriptionUrl('https://172.16.1.10/list.txt')).toBe(false);
    expect(isAllowedRemoteSubscriptionUrl('https://192.168.1.1/list.txt')).toBe(false);
    expect(isAllowedRemoteSubscriptionUrl('https://[::1]/list.txt')).toBe(false);
    expect(isAllowedRemoteSubscriptionUrl('https://[::ffff:127.0.0.1]/list.txt')).toBe(false);
    expect(() => validateRemoteSubscriptionUrl('http://example.org/a.txt')).toThrow(/HTTPS/i);
  });

  it('sanitizes untrusted JSON settings imports and enforces limits', () => {
    const base = createDefaultSettings();
    expect(base.autoUpdateRemoteLists).toBe(true);

    expect(() => sanitizeSettingsImport(['bad'], base)).toThrow(/JSON object/i);
    expect(() => sanitizeSettingsImport(null, base)).toThrow(/JSON object/i);
    expect(() =>
      sanitizeSettingsImport({ customRulesRaw: 'a'.repeat(1024 * 1024 + 1) }, base)
    ).toThrow(/1 MB/i);

    const payload = JSON.parse(
      '{"protectionEnabled":false,"autoUpdateRemoteLists":false,"allowlist":["https://www.Example.COM/page","*.bad.com",123],"enabledSubscriptions":{"ads-core":false,"unknown-id":true,"__proto__":{"polluted":true},"privacy-core":"yes"}}'
    ) as unknown;

    const sanitized = sanitizeSettingsImport(payload, base);
    expect(sanitized.protectionEnabled).toBe(false);
    expect(sanitized.autoUpdateRemoteLists).toBe(false);
    expect(sanitized.allowlist).toEqual(['example.com']);
    expect(sanitized.enabledSubscriptions['ads-core']).toBe(false);
    expect(sanitized.enabledSubscriptions['privacy-core']).toBe(true);
    expect('unknown-id' in sanitized.enabledSubscriptions).toBe(false);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('fetches remote filter lists without credentials/referrer and blocks oversized streams', async () => {
    const validBody = '||ads.example.org^\n';
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(validBody, {
        status: 200,
        headers: { 'content-type': 'text/plain' },
      })
    );

    try {
      const content = await fetchRemoteFilterList('https://easylist.to/test.txt');
      expect(content).toBe(validBody);
      expect(fetchSpy).toHaveBeenCalledWith(
        'https://easylist.to/test.txt',
        expect.objectContaining({
          credentials: 'omit',
          cache: 'no-store',
          referrerPolicy: 'no-referrer',
        })
      );

      fetchSpy.mockResolvedValueOnce(
        new Response('small', {
          status: 200,
          headers: { 'content-length': String(999 * 1024 * 1024) },
        })
      );
      await expect(fetchRemoteFilterList('https://easylist.to/huge.txt')).rejects.toThrow(
        /maximum supported size/i
      );

      const oversizedStream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array(7 * 1024 * 1024));
          controller.close();
        },
      });
      fetchSpy.mockResolvedValueOnce(new Response(oversizedStream, { status: 200 }));
      await expect(fetchRemoteFilterList('https://easylist.to/stream-huge.txt')).rejects.toThrow(
        /maximum supported size/i
      );
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('classifies matched DNR rules, deduplicates local stats, prunes old days, and builds valid SVG paths', () => {
    expect(classifyMatchedRule('ads_core_static', 10)).toBe('ads');
    expect(classifyMatchedRule('privacy_core_static', 12)).toBe('trackers');
    expect(classifyMatchedRule('peter_lowe_static', 1)).toBe('trackers');
    expect(classifyMatchedRule('annoyances_core_static', 5)).toBe('other');
    expect(classifyMatchedRule('_dynamic', 85002)).toBeNull(); // YouTube compatibility allow rules excluded
    expect(classifyMatchedRule('_dynamic', 50010)).toBe('other');
    expect(classifyMatchedRule('_dynamic', 90001)).toBeNull(); // Allowlist rule excluded

    const now = new Date('2026-12-22T12:00:00');
    const oldDay = new Date('2026-12-01T12:00:00');
    const ts = now.getTime();

    const first = recordMatchedRules(
      createEmptyStatsStore(),
      [
        { ruleId: 10, rulesetId: 'ads_core_static', tabId: 1, timeStamp: ts },
        { ruleId: 10, rulesetId: 'ads_core_static', tabId: 1, timeStamp: ts }, // duplicate
        { ruleId: 85002, rulesetId: '_dynamic', tabId: 1, timeStamp: ts + 50 }, // YouTube allow ignored
        { ruleId: 90001, rulesetId: '_dynamic', tabId: 1, timeStamp: ts + 60 }, // allowlist ignored
        { ruleId: 1, rulesetId: 'privacy_core_static', tabId: 1, timeStamp: oldDay.getTime() }, // out of 7-day window
      ],
      now
    );

    expect(first.added).toBe(1);
    expect(first.store.days[toLocalDateKey(oldDay)]).toBeUndefined();

    const summaryAll = summarizeStatsWindow(first.store, 'all', now);
    expect(summaryAll.points).toHaveLength(7);
    expect(summaryAll.totals).toEqual({ ads: 1, trackers: 0, youtube: 0, other: 0 });
    expect(summaryAll.grandTotal).toBe(1);

    const summaryAds = summarizeStatsWindow(first.store, 'ads', now);
    expect(summaryAds.grandTotal).toBe(1);

    const zeroChart = buildSmoothChartPath([0, 0, 0, 0, 0, 0, 0], 280, 104);
    expect(zeroChart.maxVal).toBe(0);
    expect(zeroChart.peakIndex).toBe(-1);
    expect(zeroChart.linePath).not.toContain('NaN');

    const activeChart = buildSmoothChartPath([0, 2, 5, 3, 1, 0, 4], 280, 104);
    expect(activeChart.maxVal).toBe(5);
    expect(activeChart.peakIndex).toBe(2);
    expect(activeChart.areaPath).toContain('Z');
  });

  it('migrates legacy v1.0.0 settings from cleargate_settings_v1 into adfree_settings_v1', async () => {
    const store = new Map<string, string>();
    store.set(
      'cleargate_settings_v1',
      JSON.stringify({
        allowlist: ['https://www.KeepMe.com/path'],
        customRulesRaw: 'keepme.com##.promo\n',
        youtubeAdsEnabled: false,
      })
    );

    const prevLocalStorage = (globalThis as { localStorage?: Storage }).localStorage;
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
        removeItem: (k: string) => {
          store.delete(k);
        },
      },
    });

    try {
      const migrated = await loadSettings();
      expect(migrated.allowlist).toEqual(['keepme.com']);
      expect(migrated.customRulesRaw).toBe('keepme.com##.promo\n');
      expect(migrated.youtubeAdsEnabled).toBe(false);
      expect(store.has(STORAGE_KEYS.SETTINGS)).toBe(true);
      expect(store.has('cleargate_settings_v1')).toBe(true);
    } finally {
      if (prevLocalStorage === undefined) {
        delete (globalThis as { localStorage?: Storage }).localStorage;
      } else {
        Object.defineProperty(globalThis, 'localStorage', {
          configurable: true,
          value: prevLocalStorage,
        });
      }
    }
  });

  it('parses, groups, edits, adds, removes, and clears custom hidden element rules without touching network rules', () => {
    const raw = [
      '! comment',
      '||ads.example.net^',
      'news.com##.banner-a',
      'blog.org##.promo-box',
      'news.com#?#div:-abp-contains(Sponsored)',
      'news.com#@#.keep-exception',
      '##.global-junk',
    ].join('\n');

    const entries = parseHiddenEntries(raw);
    expect(entries).toHaveLength(4);
    expect(entries.map((e) => e.domainLabel)).toEqual([
      'news.com',
      'blog.org',
      'news.com',
      'All sites',
    ]);

    const grouped = groupHiddenEntriesByDomain(entries);
    expect(grouped.map((g) => `${g.domainLabel}:${g.items.length}`)).toEqual([
      'blog.org:1',
      'news.com:2',
      'All sites:1',
    ]);

    const edited = replaceHiddenRuleSelector(raw, 2, '.banner-b');
    expect(edited.ok).toBe(true);
    if (edited.ok) {
      expect(edited.nextRaw).toContain('news.com##.banner-b');
      expect(edited.nextRaw).toContain('||ads.example.net^');
    }
    expect(replaceHiddenRuleSelector(raw, 2, '.bad { color: red }').ok).toBe(false);

    const removed = removeHiddenRuleLine(raw, 3);
    expect(removed).not.toContain('blog.org##.promo-box');
    expect(removed).toContain('news.com##.banner-a');

    const cleared = clearAllHiddenRules(raw);
    expect(cleared).toContain('||ads.example.net^');
    expect(cleared).toContain('news.com#@#.keep-exception');
    expect(cleared).not.toContain('news.com##.banner-a');
    expect(cleared).not.toContain('##.global-junk');

    expect(buildHiddenRuleLine('https://www.Example.COM/page', '.ad-card')).toEqual({
      ok: true,
      ruleLine: 'example.com##.ad-card',
    });
    expect(buildHiddenRuleLine('*.bad.com', '.ad-card').ok).toBe(false);
    expect(buildHiddenRuleLine('site.com', '</style><script>').ok).toBe(false);
  });
});
