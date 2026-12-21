# Security Policy — AdFree

## Supported Versions

| Version | Supported |
| ------- | --------- |
| `1.0.x` | Yes       |

## Security Architecture

AdFree is designed around Chrome Manifest V3 security principles:

- **No remotely hosted executable code:** All JavaScript, CSS, fonts, static DNR rulesets, cosmetic indices, and redirect stubs are bundled locally inside the extension package.
- **Native Declarative Net Request:** Network blocking runs inside Chrome's native DNR engine without `webRequestBlocking` traffic inspection.
- **Strict sender validation:** The background service worker verifies `sender.id === browser.runtime.id` and derives target hostnames from `sender.url` / `sender.origin` before serving cosmetic rules.
- **SSRF & size guards on remote filter lists:** User-triggered filter-list fetches require public `https://` URLs (blocking non-HTTPS, embedded credentials, loopback, RFC1918 private, link-local, and `.local`/`.internal` targets), omit credentials and referrer headers, and enforce streaming byte limits.
- **Validated settings imports:** JSON backup imports reject non-objects, drop prototype-pollution keys (`__proto__`, `constructor`, `prototype`), restrict subscription IDs to the built-in catalog, normalize allowlist domains, and cap custom rules at 1 MB.
- **Dynamic web-accessible resource URLs:** Local redirect stubs (`redirects/*`) use `use_dynamic_url: true` and are scoped to `http://*/*` and `https://*/*`.
- **Safe cosmetic CSS:** Selectors containing `{`, `}`, or `</style` are rejected, styles are inserted via `textContent`, and selectors are chunked and filtered with `CSS.supports('selector(...)')`.

## Reporting a Vulnerability

Please **do not** disclose unpatched security vulnerabilities in a public GitHub issue.

1. Use **GitHub Private Vulnerability Reporting** on `https://github.com/devaraj22/adfree/security/advisories/new` (recommended — enable Private Vulnerability Reporting under the repository's **Settings → Security** tab).
2. Include the extension version, Chrome version, affected file/component, reproduction steps, and potential impact.
3. Expect an initial acknowledgment within 7 days and coordinated remediation before public disclosure.

## Known Trade-offs & Hardening Roadmap

- `host_permissions` (`http://*/*`, `https://*/*`) and `scripting` are currently required for DNR redirects/`$removeparam`, cosmetic CSS, local `MAIN`-world popup/YouTube scripts, and optional filter-list fetches.
- `scriptlets.js` runs in `MAIN` world on standard websites unless disabled in Settings → General (`Video & popup scriptlet protection`) or excluded via the Allowlist. Future releases will evaluate scoping or making generic `MAIN`-world patches opt-in.
- Dev-only build tooling (`npm audit`) may list advisories in upstream devDependencies (`wxt` / `vitest` transitive packages); none of those packages are bundled into the shipped Chrome extension runtime (`dependencies` are limited to `react`, `react-dom`, and bundled `@fontsource/*` fonts).
