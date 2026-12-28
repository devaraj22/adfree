# Privacy Policy — AdFree (Ad & Tracker Blocker)

**Effective Date:** December 21, 2026  
**Last Updated:** December 28, 2026  
**Extension:** AdFree — Ad & Tracker Blocker (Manifest V3)  
**Repository / Contact:** https://github.com/devaraj22/adfree/issues

---

## 1. Summary

AdFree is built to block unwanted advertisements and tracking requests **locally inside your browser**.

- **Zero browsing history collection:** AdFree does not record, store, or transmit the URLs you visit, search queries, page contents, or cookies.
- **Zero telemetry or analytics:** AdFree contains no analytics SDKs, crash-reporting beacons, advertising identifiers, or tracking pixels.
- **Zero data sales or sharing:** AdFree does not sell, rent, or transfer user data to third parties.
- **Zero network requests on default install:** All bundled filter lists, cosmetic selectors, fonts, and redirect stubs are packaged directly inside the extension.

---

## 2. Information Stored Locally on Your Device

AdFree uses `chrome.storage.local` to store only the preferences and filter data you configure:

- Feature toggles (network blocking, element hiding, YouTube video ad protection, scriptlet protection, badge count, and automatic remote filter-list refresh)
- Your personal allowlist of domains where blocking is paused
- Custom filter rules you write
- Enabled/disabled state of built-in filter lists
- Any remote filter-list updates or custom HTTPS subscriptions you explicitly download
- Compiled rule-count diagnostics and last-sync timestamps
- Anonymous daily blocked-request counters by category (`ads`, `trackers`, `youtube`, `other`) for the last 7 days, recorded locally when you open the popup on a page (no URLs, domains, or browsing history are stored)

This data stays strictly on your device inside Chrome's extension storage. You can export your settings as JSON, remove individual items, or delete all stored data by uninstalling the extension.

Note: AdFree does not currently use `chrome.storage.sync` and does not send your settings to any developer-controlled server.

---

## 3. External Network Requests

### Default Installation
Out of the box, AdFree makes **no external network requests**. Filtering uses bundled static rulesets packaged inside the extension (`EasyList`, `EasyPrivacy`, `Peter Lowe Ad & Tracking Servers`, and optionally `Fanboy Annoyance`).

### Optional User-Triggered Filter List Updates
If you click **Check for updates** on a built-in list or add a **Custom Subscription** in Settings → Filter Lists, AdFree makes a direct `HTTPS GET` request (with `credentials: 'omit'`, `cache: 'no-store'`, and `referrerPolicy: 'no-referrer'`) only to the filter-list URL:

- `https://easylist.to/easylist/easylist.txt`
- `https://easylist.to/easylist/easyprivacy.txt`
- `https://pgl.yoyo.org/adservers/serverlist.php?hostformat=adblockplus&showintro=0&mimetype=plaintext`
- `https://easylist-downloads.adblockplus.org/fanboy-annoyance.txt`
- Any public `https://` URL you manually enter in Custom Subscriptions

When your browser fetches a filter list from a third-party server, that server receives standard HTTP connection metadata (such as your IP address and User-Agent) governed by that server's own privacy policy. AdFree **never** includes your browsing history, current tab URL, cookies, or any unique user identifier in those requests.

Once you have downloaded a remote override or added an enabled custom subscription, AdFree refreshes it every 12 hours via `chrome.alarms`. You can disable automatic background refreshes at any time using **Auto-refresh remote filter lists** in Settings → Filter Lists, or reset any built-in list back to its bundled snapshot.

---

## 4. Permissions Explained

- **`declarativeNetRequest`**: Applies blocking, exception, redirect-stub, and query-parameter stripping rules natively inside Chrome without exposing raw network traffic to extension JavaScript.
- **`storage`**: Persists your settings, allowlist, custom rules, and downloaded filter lists locally.
- **`alarms`**: Schedules optional 12-hour refreshes only when you have remotely overridden a built-in list or added a custom subscription (and auto-refresh is enabled).
- **`activeTab`**: Reads the active tab's hostname when you open the popup so you can pause or resume blocking on that site, queries tab-scoped `declarativeNetRequest.getMatchedRules` for local 7-day blocked-request counts, and grants temporary access for the on-demand Element Picker when clicked.
- **`scripting`**: Registers local `MAIN`-world protection scripts (`scriptlets.js` and `youtube.js`) with native `excludeMatches` for your allowlisted domains, and injects the bundled local Element Picker (`picker.js`) when you click **Block element manually**.
- **`host_permissions` (`http://*/*`, `https://*/*`)**: Required for `declarativeNetRequest` redirect / `$removeparam` actions, domain-scoped cosmetic CSS injection, local protection scripts, and optional HTTPS filter-list downloads.

---

## 5. Chrome Web Store Limited Use Commitment

AdFree's use of information obtained from Chrome APIs adheres to the [Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/user-data-policy/), including the Limited Use requirements. Any data processed by AdFree (such as the current tab hostname or page DOM elements during cosmetic hiding) is processed solely in memory on your device to deliver ad and tracker blocking functionality and is never transferred externally, used for advertising, or used for profiling.

---

## 6. Monetization & Payments

The current version (`1.0.1`) of AdFree contains **no payment processing, no user accounts, no subscriptions, and no in-extension ads**. If optional paid features or supporter licenses are introduced in a future version, this Privacy Policy will be updated before release to disclose the third-party payment processor, what minimal license metadata is processed, and how billing data is handled.

---

## 7. Children's Privacy

AdFree does not knowingly collect personal information from anyone, including children under 13.

---

## 8. Changes to This Policy

Material changes to this policy (for example, adding optional cloud sync or paid licensing) will be documented in the repository history and reflected in the **Last Updated** date above before shipping the corresponding extension version.

---

## 9. Contact

For privacy questions, data-handling inquiries, or deletion assistance, please open an issue at:  
https://github.com/devaraj22/adfree/issues
