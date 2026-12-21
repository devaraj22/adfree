# AdFree

Local-first Manifest V3 ad and tracker blocker built with WXT, TypeScript, React, and Tailwind CSS.

## Project Structure

- `src/core/` — Pure ABP filter parser, Chrome MV3 DNR compiler, cosmetic CSS compiler, atomic rule/quota manager, and request evaluator.
- `src/platform/` — Typed `chrome.storage.local` wrapper, `chrome.declarativeNetRequest` adapter, and settings-to-DNR compiler pipeline.
- `src/entrypoints/background.ts` — Manifest V3 service worker syncing rulesets and dynamic rules.
- `src/entrypoints/content.ts` — Injects domain-scoped cosmetic element-hiding stylesheets.
- `src/entrypoints/popup/` — Compact toolbar popup for quick site allowlisting and toggles.
- `src/entrypoints/options/` — Settings page for filter lists, allowlist, custom rules, and diagnostics.
- `scripts/build-rulesets.ts` — Pre-compiles bundled static rules into `public/rulesets/easylist.json`.
- `tests/engine.test.ts` — Automated Vitest suite for parser, compiler, quotas, and cosmetic rules.

## Commands

```bash
npm install
npm test
npm run typecheck
npm run build
npm run zip
```

See [STORE_SUBMISSION.md](./STORE_SUBMISSION.md) for Chrome Web Store packaging and review guidelines.
