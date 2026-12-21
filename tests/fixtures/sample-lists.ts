export const TEST_AD_LIST = `! Title: Test Ad Rules
||doubleclick.net^
||ads.tracking-network.io^$third-party
/advertisements/promo-$image,domain=news.example.com|~safe.example.com
||case-ads.example.com/BannerAd.js$match-case,script
@@||doubleclick.net/allowed-sdk.js$script
@@||trusted-doc.example.com^$document
##.sponsored-ad-slot
news.example.com##.sticky-footer-banner
news.example.com#@#.editorial-callout
||legacy-ads.example.com^$csp=script-src 'none'
news.example.com#?#div:-abp-contains(Sponsored)
||redirect-test.example.com^$rewrite=abp-resource:blank-js
||bad-domain.example.com^$domain=*.wildcard.com`;

export const TEST_PRIVACY_LIST = `! Title: Test Privacy Rules
||telemetry.tracker-corp.net^$xmlhttprequest,ping
||pixel.analytics-hub.org/collect$image,third-party
||pixel.analytics-hub.co.uk/collect$image,third-party
@@||telemetry.tracker-corp.net/healthcheck$xmlhttprequest`;
