import { SectionHeader } from '../../../components/SectionHeader';

interface PrivacyTermsSectionProps {
  appName: string;
}

interface PolicyCardProps {
  title: string;
  children: React.ReactNode;
}

function PolicyCard({ title, children }: PolicyCardProps) {
  return (
    <section className="af-card p-5 space-y-2.5">
      <h3 className="text-[14.5px] font-semibold text-[var(--text-primary)]">
        {title}
      </h3>
      <div className="text-[13px] leading-relaxed text-[var(--text-secondary)] space-y-2">
        {children}
      </div>
    </section>
  );
}

export function PrivacyTermsSection({ appName }: PrivacyTermsSectionProps) {
  return (
    <div className="space-y-4">
      <SectionHeader
        title="Privacy & Terms"
        description={`Built-in policy for ${appName}. Stored locally inside the extension — no external redirects required.`}
      />

      <PolicyCard title="1. Privacy Promise (Local-First)">
        <p>
          {appName} blocks unwanted ads and trackers strictly inside your browser.
          We do <strong>not</strong> collect browsing history, URLs, search queries,
          cookies, page contents, or personal identifiers.
        </p>
        <ul className="list-disc pl-5 space-y-1">
          <li>Zero analytics SDKs, crash beacons, or advertising identifiers.</li>
          <li>Zero user accounts, tracking pixels, or data sales.</li>
          <li>Zero network requests on a default installation.</li>
        </ul>
      </PolicyCard>

      <PolicyCard title="2. Data Stored on Your Device">
        <p>
          Only your own settings stay inside Chrome&apos;s local extension storage
          (<code className="font-mono text-[12px] text-[var(--text-primary)]">chrome.storage.local</code>):
        </p>
        <ul className="list-disc pl-5 space-y-1">
          <li>Feature toggles, allowlisted domains, and custom filter rules.</li>
          <li>Built-in filter-list selections and any remote lists you explicitly download.</li>
          <li>
            Anonymous 7-day daily blocked-request counts by category (no URLs or
            domains are recorded).
          </li>
        </ul>
        <p>
          Remove all local data anytime by uninstalling {appName}.
        </p>
      </PolicyCard>

      <PolicyCard title="3. Optional Network Requests">
        <p>
          Default bundled lists work completely offline. Network requests happen
          only if you manually click <strong>Check for updates</strong> or add a
          custom HTTPS filter-list URL in <strong>Filter Lists</strong>. Those
          fetches omit credentials and referrer headers, and never send your
          browsing history or cookies. You can disable scheduled 12-hour refreshes
          anytime in Filter Lists. If you manually click{' '}
          <strong>Send Report</strong> in Report an Issue, only the diagnostic
          preview shown on that screen (plus any optional note/email you type) is
          submitted over HTTPS.
        </p>
      </PolicyCard>

      <PolicyCard title="4. Permissions Explained">
        <ul className="list-disc pl-5 space-y-1">
          <li>
            <strong>declarativeNetRequest:</strong> Applies blocking, exception,
            and URL-cleaning rules natively in Chrome without reading raw traffic.
          </li>
          <li>
            <strong>storage &amp; alarms:</strong> Saves preferences locally and
            runs optional 12-hour refreshes for user-added remote lists.
          </li>
          <li>
            <strong>activeTab:</strong> Shows the current site in the popup,
            reads tab-scoped blocked counts, and powers the manual Element Picker.
          </li>
          <li>
            <strong>scripting &amp; host permissions:</strong> Applies cosmetic
            element hiding, local popup guards on standard sites, and the on-demand
            Element Picker.
          </li>
        </ul>
      </PolicyCard>

      <PolicyCard title="5. Terms of Use">
        <ul className="list-disc pl-5 space-y-1">
          <li>
            {appName} is provided <strong>&ldquo;as is&rdquo;</strong> without
            warranty of uninterrupted ad blocking. Some websites (including video
            platforms) may change layouts or restrict playback; pause filtering on
            any site via the popup or Allowlist.
          </li>
          <li>
            You are responsible for any custom filter rules or third-party HTTPS
            filter lists you choose to add.
          </li>
          <li>
            All executable code is bundled locally in compliance with Chrome Web
            Store Manifest V3 and Limited Use policies.
          </li>
        </ul>
      </PolicyCard>
    </div>
  );
}
