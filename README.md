# AdFree

Local-first Manifest V3 ad and tracker blocker built with WXT, TypeScript, React, and Tailwind CSS.

## Project Structure

- `src/core/` — Pure ABP filter parser, Chrome MV3 DNR compiler, cosmetic CSS compiler, atomic rule/quota manager, request evaluator, YouTube DNR rules, local 7-day stats aggregator, and remote URL security validator.
- `src/services/` — Typed `chrome.storage.local` wrapper (with import sanitization and local stats store), `chrome.declarativeNetRequest` adapter (with rollback), cosmetic runtime helpers, and settings-to-DNR compiler pipeline.
- `src/entrypoints/background.ts` — Manifest V3 service worker managing DNR rulesets, dynamic scriptlets, validated cosmetic/picker messaging, and optional 12-hour filter-list refreshes.
- `src/entrypoints/content.ts` — Injects domain-scoped cosmetic element-hiding stylesheets and innermost procedural text filters.
- `src/entrypoints/picker.ts` — On-demand visual Element Picker (Shadow DOM overlay injected via `activeTab` + `scripting`) for hiding page elements manually.
- `src/entrypoints/scriptlets.ts` — Local `MAIN`-world popup-guard and bait-flag scriptlet registered via `chrome.scripting` with native allowlist `excludeMatches`.
- `src/entrypoints/youtube.ts` — Dedicated local YouTube protection scriptlet (player/feed ad pruning, ad DOM CSS, and auto-skip with audio/speed restore).
- `src/entrypoints/popup/` — Toolbar popup with hero status, `Actions` / `Statistics` tabs (local-only 7-day counts via `activeTab` `getMatchedRules`), Element Picker, Diagnostics link, and privacy-safe issue reporting.
- `src/entrypoints/options/` — Settings page for General, Filter Lists, Allowlist, Custom Rules, and Diagnostics.
- `scripts/build-rulesets.ts` — Pre-compiles bundled static DNR rulesets (`public/rulesets/*_static.json`) and unbundled cosmetic indices (`public/cosmetic/*.json`).
- `scripts/sync-lists.ts` — Developer build-time snapshot downloader for bundled filter lists.
- `tests/engine.test.ts` — Vitest unit test suite covering parser, compiler, quotas, cosmetic rules, YouTube rules, URL security, and import sanitization.
- `tests/e2e/live-browser.mjs` — Zero-dependency live Chromium CDP end-to-end test suite.

## Commands

```bash
npm install
npm test
npm run typecheck
npm run build
npm run test:e2e
npm run build:safari
npm run zip
```

### Safari / iOS Packaging (requires macOS + Xcode)

`npm run build:safari` generates `.output/safari-mv3` with Chrome-only manifest fields omitted (`minimum_chrome_version`, `use_dynamic_url`). On a Mac with Xcode installed, convert it into an iOS/macOS Safari Web Extension project:

```bash
xcrun safari-web-extension-converter .output/safari-mv3
```

Note: Chrome for iOS does not support browser extensions; iOS support ships through Safari Web Extensions on the Apple App Store.

To refresh the bundled local filter-list snapshots at build time:

```bash
npm run rulesets:sync && npm run build
```

## Privacy, Security & Store Guidelines

- [Privacy Policy](./PRIVACY.md) — Transparent summary of local-only defaults, optional filter-list updates, and permissions.
- [Security Policy](./SECURITY.md) — MV3 security architecture and vulnerability disclosure process.
- [Chrome Web Store Submission Guide](./STORE_SUBMISSION.md) — Packaging checklist, accurate permission justifications, Enhanced Safe Browsing notes, and monetization rules.
