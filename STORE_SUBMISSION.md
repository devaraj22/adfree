# Chrome Web Store Submission & Compliance Guide

## 1. Local Verification Before Packaging

1. Run unit tests: `npm test`
2. Run TypeScript check: `npm run typecheck`
3. Build extension & static DNR rulesets: `npm run build`
4. Run live Chromium CDP E2E tests: `npm run test:e2e`
5. Load `.output/chrome-mv3` as an **Unpacked extension** in `chrome://extensions` (Developer Mode enabled) and manually verify:
   - Opening the AdFree toolbar popup on a standard website
   - Toggling site allowlist (`Pause on this site` / `Resume blocking on this site`)
   - Opening Settings (`General`, `Filter Lists`, `Allowlist`, `Custom Rules`, `Diagnostics`)
   - Confirming `Auto-refresh remote filter lists` works in Filter Lists
   - Confirming custom cosmetic rules hide target selectors and YouTube shield toggles cleanly

## 2. Create Store Archive

Run `npm run zip` to generate the upload-ready `.zip` archive in `.output/`.

## 3. Chrome Web Store Developer Dashboard Fields

- **Category**: Productivity or Privacy & Security
- **Homepage URL**: `https://github.com/devaraj22/adfree`
- **Support URL**: `https://github.com/devaraj22/adfree/issues`
- **Single Purpose Description**:
  "Blocks unwanted advertisements, trackers, and promotional page elements locally using Chrome's Manifest V3 Declarative Net Request API, domain-scoped cosmetic CSS, and local page protection scripts."
- **Permission Justifications** *(keep every justification strictly aligned with `manifest.json`)*:
  - `declarativeNetRequest`: Required to apply bundled static rulesets, dynamic allowlist rules, custom filter rules, query-parameter stripping, and local redirect stubs natively in Chrome without reading raw traffic in background JavaScript.
  - `storage`: Required to persist user preferences, enabled filter lists, allowlisted domains, custom filter rules, and optional user-downloaded filter lists locally in `chrome.storage.local`.
  - `alarms`: Required to schedule optional periodic (every 12 hours) HTTPS refreshes exclusively for built-in lists the user chose to override remotely or custom HTTPS filter-list subscriptions the user added. When using default bundled lists, no network requests are made. Users can disable auto-refresh in Settings → Filter Lists.
  - `activeTab`: Required to display the current tab's hostname in the extension popup when opened by the user so they can pause or resume blocking on that site, query tab-scoped `declarativeNetRequest.getMatchedRules` for local 7-day category counters (without requesting `declarativeNetRequestFeedback`), and run the on-demand Element Picker when clicked.
  - `scripting`: Required to register and unregister bundled local `MAIN`-world protection scripts (`scriptlets.js` and `youtube.js`) via `chrome.scripting.registerContentScripts` so user allowlist `excludeMatches` are enforced natively before `document_start`, and to inject the bundled local Element Picker (`picker.js`) only when the user clicks **Block element manually**.
  - `host_permissions` (`http://*/*`, `https://*/*`): Required for (1) `declarativeNetRequest` redirect stubs and `$removeparam` URL query transforms, (2) domain-scoped cosmetic element-hiding stylesheets injected on visited pages, (3) local `MAIN`-world protection scripts (`scriptlets.js` on HTTP/HTTPS and `youtube.js` on YouTube), and (4) optional user-initiated HTTPS filter-list downloads.
- **Remote Code**: Select **No, I am not using Remote code**. All executable logic is packaged inside the extension bundle. Optional filter lists are plain-text data parsed locally into declarative rules and validated CSS selectors.

## 4. Privacy Practices Tab (Accurate Disclosures)

- **Privacy Policy URL**: Host [PRIVACY.md](./PRIVACY.md) on HTTPS (for example via GitHub Pages) and paste the public HTTPS URL in the Developer Dashboard.
- **Data Usage Checkboxes**:
  - Do **not** declare data collection as "none" unless you confirm your exact release matches every disclosure:
    - AdFree collects **no** personally identifiable information, health, financial, authentication, personal communications, location, browsing history, or user activity for transmission to the developer or third parties.
    - Note in the disclosure text that when a user manually downloads a remote filter list update or adds a custom subscription, Chrome connects directly to that third-party HTTPS list host (exposing standard connection metadata like IP address, never browsing history or cookies).
    - Clicking **Report an issue** in the popup opens a new GitHub issue draft pre-filled only with the extension version and current tab hostname (no full URL, query string, or cookies) for the user to review before submitting.
- **Certifications**: Confirm all three Limited Use certifications (no selling/transferring outside approved use cases, no advertising/profiling use, no creditworthiness/lending use).

## 5. Enhanced Safe Browsing Warning & Trust Timeline

Newly published extensions from new developer accounts commonly display **"This extension is not trusted by Enhanced Safe Browsing"**.

- This reflects **developer account reputation and age**, not a malware finding or review rejection.
- There is **no** bypass, workaround, or manual shortcut to remove it immediately.
- To build trust naturally over the coming months:
  1. Complete **Developer Identity Verification** in the Chrome Web Store Developer Dashboard.
  2. Maintain strict policy compliance with zero deceptive behavior, accurate disclosures, and prompt bug fixes.
  3. Once eligible, keep high listing quality, clear screenshots, and transparent privacy docs to work toward the **Established Publisher** and **Featured** badges.

## 6. Future Monetization Disclosure Rules

If optional paid features or supporter licenses are added later:

- The Chrome Web Store has **no native payment/licensing system**; use an independent processor (e.g., Stripe, Lemon Squeezy, or Paddle).
- Disclose upfront in the store listing description which features are free vs. paid, and explicitly state that **you** (not Google) are the seller.
- Bundle **all** Pro executable code inside the extension package (no remote JS); remote license endpoints may only return entitlement data.

## 7. Required Store Media Assets

- **Extension Icons**: `public/icon/{16,32,48,128}.png` (and `store-assets/store-icon-128x128.png`)
- **Screenshots**: `store-assets/screenshot-{1..5}-*.png` (`1280x800` PNG — update screenshot #3 if you want to showcase the new Auto-refresh toggle)
- **Small Promotional Tile**: `store-assets/small-promo-tile-440x280.png`
- **Marquee Promotional Tile**: `store-assets/marquee-promo-tile-1400x560.png`
- **Privacy Policy URL**: HTTPS page hosting [PRIVACY.md](./PRIVACY.md)
