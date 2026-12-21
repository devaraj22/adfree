# Chrome Web Store Submission Guide

## 1. Local Verification Before Packaging
1. Run unit tests: `npm test`
2. Run TypeScript check: `npm run typecheck`
3. Build extension & static DNR rulesets: `npm run build`
4. Load `.output/chrome-mv3` as an **Unpacked extension** in `chrome://extensions` (with Developer Mode enabled) and test:
   - Opening the AdFree toolbar popup on a standard website
   - Toggling site allowlist (`Pause on this site` / `Resume blocking on this site`)
   - Opening Settings (`Filter Lists`, `Allowlist`, `Custom Rules`, `Diagnostics`)
   - Verifying custom cosmetic rules hide target selectors on test pages

## 2. Create Store Archive
Run `npm run zip` to generate the upload-ready `.zip` archive in `.output/`.

## 3. Chrome Web Store Developer Dashboard Fields
- **Category**: Productivity or Privacy & Security
- **Single Purpose Description**:
  "Blocks unwanted advertisements and tracking requests locally using Chrome's Manifest V3 Declarative Net Request API and domain-scoped cosmetic CSS."
- **Permission Justifications**:
  - `declarativeNetRequest`: Required to enforce network blocking and allowlist rules natively in the browser without intercepting traffic in background JavaScript.
  - `storage`: Required to persist user preferences, enabled filter lists, allowlisted domains, and custom filter rules locally.
  - `alarms`: Required to schedule periodic local ruleset checks.
  - `activeTab`: Required to display the current tab's hostname in the extension popup when opened by the user so they can pause or resume blocking on that site.
  - Content script host match (`http://*/*`, `https://*/*`): Required to apply domain-scoped cosmetic element-hiding stylesheets locally on visited web pages.
- **Remote Code**: Select **No, I am not using Remote code**. All filter parsing and rule compilation runs locally.
- **Privacy Practices**: AdFree collects, stores, and transmits **zero** browsing history or user telemetry to external servers.

## 4. Required Store Media Assets
- **Extension Icons**: Included at `public/icon/{16,32,48,128}.png`
- **Screenshots**: Capture 2–4 clean `1280x800` PNG screenshots of the Popup, Filter Lists, Allowlist, and Custom Rules screens
- **Small Promotional Tile**: `440x280` PNG
- **Privacy Policy URL**: Host a simple static page (for example via GitHub Pages) stating that all filtering is local-first with zero data collection.
