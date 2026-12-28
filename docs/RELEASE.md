# Release, Deployment & Rollback Guide

This guide documents the GitHub Actions CI/CD pipeline for **AdFree — Ad & Tracker Blocker** (Manifest V3).

> [!IMPORTANT]
> **Extension ID & Safety Guarantee:** The pipeline never adds or modifies a `manifest.json` `"key"` field, never creates a new Chrome Web Store item, and **never publishes automatically without explicit opt-in configuration and GitHub Environment approval**.

---

## 1. Pipeline Overview

| Workflow | Trigger | Purpose | Permissions |
| --- | --- | --- | --- |
| [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) | Pushes & PRs to `main`, manual dispatch | Lint, security scan, typecheck, unit tests, clean MV3 build + ZIP validation, artifact upload, and Chromium CDP E2E tests against the **exact built ZIP**. | `contents: read` |
| [`.github/workflows/release.yml`](../.github/workflows/release.yml) | Tags `vX.Y.Z` / `vX.Y.Z.W`, manual dispatch | Verifies tag is reachable from `main` and matches `package.json` + `manifest.json`, runs full test/build/E2E suite, creates a GitHub Release with checksum & release notes, prepares CWS submission packet, and optionally runs the gated CWS API v2 deploy job. | Top-level `contents: read`; `github-release` job only `contents: write`; `chrome-web-store-deploy` job `{}` |

### Key Scripts (`scripts/`)

| Script | Responsibility |
| --- | --- |
| `scripts/lint.mjs` | Zero-dependency static check: JSON validity, MV3/XSS unsafe code patterns (`eval`, `new Function`, `innerHTML`, `outerHTML`, `document.write`, `dangerouslySetInnerHTML`, `debugger`, MV2 `tabs.executeScript`, remote `<script>` tags), secret regex scan, static subscription assets, and `app.config.ts` fallback version drift warning. |
| `scripts/validate-extension.mjs` | Validates unpacked `.output/chrome-mv3` and packaged `.zip`: MV3 schema, rejects MV2-only keys, verifies official MV3 permission allowlist (blocks `webRequestBlocking`), validates `host_permissions` match patterns, checks icon PNG IHDR dimensions, validates static DNR rulesets & 30,000 guaranteed-minimum enabled rule quota, verifies runtime scripts (`scriptlets.js`, `youtube.js`, `picker.js`, `cosmetic/*.json`), blocks `_metadata/`, `.env`, `.pem`, `.key`, `.crx`, `.map`, `node_modules/`, `.git/`, and `.ts/.tsx`. |
| `scripts/verify-version.mjs` | Ensures Git tag (`vX.Y.Z` / `vX.Y.Z.W`, no prerelease suffixes), `package.json`, and built `manifest.json` all share the exact same Chrome Web Store-compatible version. |
| `scripts/build-extension.mjs` | Cleans `.output/chrome-mv3` (so stale Chrome-generated `_metadata/` never leaks), runs `build-rulesets.ts`, `wxt build`, `wxt zip`, validates both directory & ZIP, writes `.sha256` checksum and `cws-release-manifest.json`. |
| `scripts/generate-release-notes.mjs` | Produces `.output/RELEASE_NOTES.md` with checksums, permissions, ruleset counts, and Chrome Web Store checklist. |
| `scripts/cws-publish.mjs` | Zero-dependency **Chrome Web Store API v2** client (`dry-run`, `upload-only`, `stage`, `publish`, `status`, `cancel`, `set-percentage`, `rollback`). |
| `scripts/zip-utils.mjs` | Pure Node.js SHA-256 and ZIP Central Directory reader/extractor (cross-platform on Windows, macOS, Linux). |

---

## 2. Local Pre-Release Commands

Run locally on Windows PowerShell, macOS, or Linux:

```bash
npm run lint
npm run typecheck
npm test
npm run build:ci
npm run verify:version -- --tag v1.0.2
npm run test:e2e
npm run cws:dry-run -- --zip .output/adfree-adblock-1.0.2-chrome.zip --expected-version 1.0.2
```

> [!NOTE]
> `npm run build:ci` produces:
> - `.output/adfree-adblock-<version>-chrome.zip`
> - `.output/adfree-adblock-<version>-chrome.zip.sha256`
> - `.output/cws-release-manifest.json`

---

## 3. Standard Release Process (Manual CWS Approval)

1. Bump `"version"` in `package.json` (and optionally the fallback string in `src/config/app.config.ts` so it stays aligned). Note: `wxt.config.ts` automatically populates `manifest.json` from `package.json`.
2. Update `STORE_SUBMISSION.md` and `PRIVACY.md` if permissions or disclosures changed.
3. Open a PR to `main` and confirm all **CI** checks (`validate-and-build` and `e2e`) pass.
4. Merge to `main`, pull `main`, and push an annotated version tag:
   ```bash
   git checkout main
   git pull origin main
   git tag -a v1.0.2 -m "Release v1.0.2"
   git push origin v1.0.2
   ```
5. GitHub Actions automatically:
   - Verifies `v1.0.2` points to a commit reachable from `origin/main` and matches `package.json` & `manifest.json`.
   - Runs lint, typecheck, unit tests, clean build, MV3 validation, and live Chromium E2E tests.
   - Creates the GitHub Release `AdFree v1.0.2` with `.zip`, `.zip.sha256`, and `cws-release-manifest.json`.
   - Leaves Chrome Web Store untouched unless you explicitly opt in (Section 4).
6. To submit manually to the Chrome Web Store:
   - Download `adfree-adblock-1.0.2-chrome.zip` and `adfree-adblock-1.0.2-chrome.zip.sha256` from the GitHub Release.
   - Verify integrity: `sha256sum -c adfree-adblock-1.0.2-chrome.zip.sha256`.
   - Open your **existing** AdFree item in the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole) (do **not** create a new item).
   - Upload the ZIP, verify listing/privacy disclosures against `STORE_SUBMISSION.md`, and submit for review.

---

## 4. Chrome Web Store API v2 Investigation & Optional Automation

### Findings: API v2 vs Legacy v1.1

Google's **Chrome Web Store API v2** (`https://chromewebstore.googleapis.com/v2`) replaces legacy v1.1 endpoints (v1.1 is scheduled for shutdown on June 30, 2027). Key v2 endpoints used by `scripts/cws-publish.mjs`:

- **Upload:** `POST https://chromewebstore.googleapis.com/upload/v2/publishers/{publisherId}/items/{itemId}:upload`
- **Status / Poll:** `GET https://chromewebstore.googleapis.com/v2/publishers/{publisherId}/items/{itemId}:fetchStatus`
- **Publish / Stage:** `POST https://chromewebstore.googleapis.com/v2/publishers/{publisherId}/items/{itemId}:publish`
  - Supports `publishType`: `DEFAULT_PUBLISH` or `STAGED_PUBLISH`
  - Supports `deployInfos: [{ deployPercentage }]` for staged rollouts (`1..100`)
  - `skipReview` is hardcoded to `false` in this repo so store review is never bypassed
- **Cancel pending submission:** `POST .../items/{itemId}:cancelSubmission`
- **Increase rollout percentage:** `POST .../items/{itemId}:setPublishedDeployPercentage` (no re-review when eligible; requires >10,000 7-day active users)
- **Rollback:** `POST .../items/{itemId}:rollback` (supports `targetCrxVersion`, `newVersion`, `rollbackReason`, `validateOnly`)

> [!NOTE]
> The repo already has `publish-browser-extension@4.0.5` transitively installed via `wxt`. However, `scripts/cws-publish.mjs` speaks Chrome Web Store API v2 directly with zero extra dependencies, built-in SHA-256 verification, dry-run default, strict approval guards, and secret redaction.

### One-Time Setup for Optional Automated Upload

1. **Create a protected GitHub Environment:**
   - Repo **Settings → Environments → New environment → `chrome-web-store`**.
   - Enable **Required reviewers** and add yourself so every deployment pauses for manual approval.
   - Optionally restrict deployment branches/tags to `v*`.
2. **Gather Chrome Web Store identifiers:**
   - `CWS_PUBLISHER_ID`: Found in the Developer Dashboard under **Account**.
   - `CWS_ITEM_ID`: Your existing extension's 32-character ID from the store URL (`a-p` letters only).
3. **Configure Authentication (choose Option A or B):**
   - **Option A — Preferred (no long-lived secret):** Short-lived `CWS_ACCESS_TOKEN` minted via Google Cloud **Workload Identity Federation (OIDC)** using `google-github-actions/auth` (requires granting `id-token: write` only on the deploy job if you adopt it).
   - **Option B — OAuth 2.0 Refresh Token (standard):** Create an OAuth client in Google Cloud Console with the Chrome Web Store API enabled and scope `https://www.googleapis.com/auth/chromewebstore`, then store in **`chrome-web-store` Environment Secrets**:
     - `CWS_PUBLISHER_ID`
     - `CWS_ITEM_ID`
     - `CWS_CLIENT_ID`
     - `CWS_CLIENT_SECRET`
     - `CWS_REFRESH_TOKEN`
4. **Opt In Safely (GitHub Variables):**
   - Leave `CWS_AUTO_UPLOAD` unset/`false` for manual uploads only (default).
   - Set repository/environment variable `CWS_AUTO_UPLOAD = true` to run the gated `chrome-web-store-deploy` job on version tags.
   - Default mode even when enabled is **`upload-only`** (uploads draft package, stops before submitting for review).
   - Only if you want tag pushes to submit after approval, set `CWS_AUTO_PUBLISH_MODE` to `stage` (`STAGED_PUBLISH`) or `publish` (`DEFAULT_PUBLISH`).
5. **Manual Trigger (safest test first):**
   - Open **Actions → Release → Run workflow**, choose `tag` (e.g., `v1.0.2`), `cws_mode: dry-run` (keep `dry_run: true`).
   - Once dry-run succeeds, switch `dry_run: false` and `cws_mode: upload-only`, then approve the `chrome-web-store` environment gate.

---

## 5. Rollback Instructions

### Scenario A: Bad submission is still pending review (not live yet)

1. **Dashboard:** Open Developer Dashboard → your extension → **Cancel submission** (or **Revert** draft).
2. **API v2 CLI:**
   ```bash
   CWS_CONFIRM_UPLOAD=true node scripts/cws-publish.mjs --mode cancel
   ```
   (Provide `CWS_PUBLISHER_ID`, `CWS_ITEM_ID`, and auth env vars via your shell session or GitHub secret manager — never pass tokens as CLI flags.)

### Scenario B: Bad release is live in Chrome Web Store (fast rollback via API v2)

Chrome Web Store requires the rolled-back package to carry a **higher version number** than the currently published version (effectively rolling forward the known-good package):

1. First run a **dry-run validation** against the API v2 `:rollback` endpoint:
   ```bash
   CWS_CONFIRM_UPLOAD=true node scripts/cws-publish.mjs \
     --mode rollback \
     --target-crx-version 1.0.0 \
     --new-version 1.0.2 \
     --rollback-reason "Critical regression in v1.0.1 popup rendering" \
     --validate-only
   ```
2. After confirming validation passes, re-run **without** `--validate-only` to trigger the rollback to all users.
3. Also update the GitHub repo so `main` and `package.json` reflect the rollback (`git revert` the offending commit(s), bump version to `1.0.2`, push tag `v1.0.2`).

### Scenario C: Manual rollback from archived GitHub Release ZIP

If you prefer not to use the `:rollback` endpoint (or want to patch on top of an older release):

1. Download the previous known-good release ZIP from **GitHub Releases** (and verify its `.sha256`).
2. Or create a revert branch from the known-good tag:
   ```bash
   git checkout main
   git revert <bad-commit-sha>
   # Bump package.json version above the broken live version (e.g. 1.0.1 -> 1.0.2)
   npm run lint && npm run typecheck && npm test && npm run build:ci
   git commit -am "Revert v1.0.1 regression; prepare v1.0.2"
   git push origin main
   git tag -a v1.0.2 -m "Rollback release v1.0.2 (restores v1.0.0 behavior)"
   git push origin v1.0.2
   ```
3. Upload the verified `1.0.2` ZIP to the **existing** Chrome Web Store item (never delete the item or change its ID).

### Scenario D: Bad GitHub Release (never published to CWS)

1. Mark the GitHub Release as **Pre-release** or delete the release in GitHub UI with a clear note explaining why it was superseded.
2. Delete the bad tag only if no downstream consumers rely on it; otherwise leave it documented as yanked and cut a new patch version (`v1.0.x`).

### Staged Rollout Best Practice

For risky releases, publish with `deploy_percentage: 10` (10% of users) and monitor issues before increasing via the Developer Dashboard or:
```bash
CWS_CONFIRM_UPLOAD=true node scripts/cws-publish.mjs --mode set-percentage --deploy-percentage 50
```
*(API `:setPublishedDeployPercentage` without re-review applies when eligible — currently >10,000 7-day active users.)*

---

## 6. Security Checklist & Supply-Chain Hardening

- **No committed secrets:** `.gitignore` ignores `.env`, `.env.*`, `*.pem`, `*.key`, `*.crx`, and `scripts/lint.mjs` scans source/scripts for common secret patterns.
- **Least-privilege tokens:** Workflows default to `permissions: contents: read` and `persist-credentials: false` on checkout. Only `github-release` gets `contents: write`; `chrome-web-store-deploy` gets `{}`.
- **No script injection:** Workflow steps pass `${{ inputs.* }}`, `${{ github.ref_name }}`, and `${{ secrets.* }}` via `env:` instead of inline shell interpolation.
- **Tested artifacts only:** `e2e`, `github-release`, and `chrome-web-store-deploy` download and SHA-256-verify the exact ZIP produced by `build-and-verify` — nothing is rebuilt after testing.
- **Recommended hardening:** Enable GitHub **Branch Protection** on `main` (require `validate-and-build` and `e2e` status checks), enable **Tag Protection Rules** for `v*`, and consider pinning GitHub Actions (`@v7`, `@v8`, `@v3`) to full commit SHAs managed by Dependabot (`package-ecosystem: github-actions`).
