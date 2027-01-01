import { useMemo, useState } from 'react';
import { Button } from '../../../components/Button';
import { SectionHeader } from '../../../components/SectionHeader';
import { StatusBanner } from '../../../components/StatusBanner';
import { FEEDBACK_CONFIG, SUBSCRIPTION_CATALOG } from '../../../config/app.config';
import type { ExtensionSettings } from '../../../core/types';
import { useTemporaryMessage } from '../../../hooks/useTemporaryMessage';

interface ReportIssueSectionProps {
  appName: string;
  version: string;
  settings: ExtensionSettings;
  initialSite?: string;
}

const CATEGORIES = [
  'Ads still showing',
  'Website broken or blocked',
  'Element picker issue',
  'Other feedback',
] as const;

function getConfiguredEndpoint(): string | null {
  const raw = FEEDBACK_CONFIG.endpoint.trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function ReportIssueSection({
  appName,
  version,
  settings,
  initialSite = '',
}: ReportIssueSectionProps) {
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>(CATEGORIES[0]);
  const [site, setSite] = useState(initialSite);
  const [replyEmail, setReplyEmail] = useState('');
  const [details, setDetails] = useState('');
  const [honeypot, setHoneypot] = useState('');
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const [sending, setSending] = useState(false);
  const { message, show } = useTemporaryMessage(4500);

  const endpointUrl = useMemo(getConfiguredEndpoint, []);
  const isWeb3Forms = Boolean(
    endpointUrl && endpointUrl.includes('web3forms.com') && FEEDBACK_CONFIG.web3formsAccessKey.trim()
  );
  const canSend = Boolean(endpointUrl) && (!endpointUrl?.includes('web3forms.com') || isWeb3Forms);

  const enabledLists = useMemo(
    () =>
      SUBSCRIPTION_CATALOG.filter(
        (s) => settings.enabledSubscriptions[s.id] ?? s.enabled
      ).map((s) => s.id),
    [settings.enabledSubscriptions]
  );

  const reportText = useMemo(
    () =>
      [
        `${appName} Issue Report`,
        `Version: ${version}`,
        `Category: ${category}`,
        `Site: ${site.trim() || '(not specified)'}`,
        ...(replyEmail.trim() ? [`Reply email: ${replyEmail.trim()}`] : []),
        `Network blocking: ${settings.protectionEnabled ? 'on' : 'off'}`,
        `Element hiding: ${settings.cosmeticEnabled ? 'on' : 'off'}`,
        `YouTube safe mode: ${settings.youtubeAdsEnabled ? 'on' : 'off'}`,
        `Active lists: ${enabledLists.join(', ') || 'none'}`,
        `Allowlist count: ${settings.allowlist.length}`,
        '',
        'Details:',
        details.trim() || '(no additional notes)',
      ].join('\n'),
    [appName, version, category, site, replyEmail, details, settings, enabledLists]
  );

  const handleSend = async () => {
    if (!canSend || !endpointUrl) {
      show(
        'Direct sending is not configured yet. Set FEEDBACK_CONFIG.endpoint in src/config/app.config.ts.',
        'neutral',
        5500
      );
      return;
    }

    if (!details.trim() && !site.trim()) {
      show('Add a website hostname or short description before sending.', 'error', 4500);
      return;
    }

    if (honeypot.trim().length > 0) {
      // Silently ignore bot submissions filling the hidden honeypot field
      return;
    }

    const now = Date.now();
    if (now < cooldownUntil) {
      const waitSec = Math.ceil((cooldownUntil - now) / 1000);
      show(`Please wait ${waitSec}s before sending another report.`, 'neutral', 3500);
      return;
    }

    const emailTrimmed = replyEmail.trim();
    if (emailTrimmed && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailTrimmed)) {
      show('Enter a valid reply email address or leave it blank.', 'error', 4500);
      return;
    }

    setSending(true);
    try {
      const payload = isWeb3Forms
        ? {
            access_key: FEEDBACK_CONFIG.web3formsAccessKey.trim(),
            subject: `${appName} feedback: ${category}`,
            from_name: appName,
            ...(emailTrimmed ? { email: emailTrimmed } : {}),
            message: reportText,
          }
        : {
            category,
            site: site.trim() || '(not specified)',
            ...(emailTrimmed ? { email: emailTrimmed } : {}),
            version,
            activeLists: enabledLists.join(', '),
            message: reportText,
          };

      const res = await fetch(endpointUrl, {
        method: 'POST',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        signal: AbortSignal.timeout(15000),
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }

      setDetails('');
      setReplyEmail('');
      setCooldownUntil(Date.now() + 30_000);
      show('Report sent! Thank you for helping improve AdFree.', 'ok', 5000);
    } catch {
      show(
        'Could not send report right now. Check your connection or use Copy report / Download .txt.',
        'error',
        5500
      );
    } finally {
      setSending(false);
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(reportText);
      show('Diagnostic report copied to clipboard.', 'ok');
    } catch {
      show('Clipboard unavailable. Use Download .txt instead.', 'error', 4500);
    }
  };

  const handleDownload = () => {
    const blob = new Blob([`${reportText}\n`], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${appName.toLowerCase()}-issue-report.txt`;
    link.click();
    URL.revokeObjectURL(url);
    show('Report saved locally as a text file.', 'ok');
  };

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Report an Issue"
        description="Send feedback or a broken-site report directly without leaving the extension — no browsing history is ever attached."
      />

      {!canSend && (
        <StatusBanner
          tone="neutral"
          message="Direct delivery awaits your Formspree or Web3Forms endpoint in src/config/app.config.ts (FEEDBACK_CONFIG). Copy report and Download .txt work right now."
        />
      )}

      <div className="space-y-3">
        <div className="flex flex-wrap gap-2">
          {CATEGORIES.map((item) => {
            const active = category === item;
            return (
              <button
                key={item}
                type="button"
                onClick={() => setCategory(item)}
                className={`px-3 py-1.5 rounded-full text-[12.5px] font-medium cursor-pointer transition-all border ${
                  active
                    ? 'af-nav-tab-active border-transparent'
                    : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-accent)] hover:text-[var(--text-primary)]'
                }`}
              >
                {item}
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <input
            type="text"
            maxLength={253}
            value={site}
            onChange={(e) => setSite(e.target.value)}
            placeholder="Website hostname (optional, e.g. example.com)"
            aria-label="Website hostname"
            className="af-input w-full rounded-[10px] px-3.5 py-2 text-[13px]"
          />
          <input
            type="email"
            maxLength={254}
            value={replyEmail}
            onChange={(e) => setReplyEmail(e.target.value)}
            placeholder="Your email for a reply (optional)"
            aria-label="Reply email address"
            className="af-input w-full rounded-[10px] px-3.5 py-2 text-[13px]"
          />
        </div>

        <textarea
          rows={4}
          maxLength={4000}
          value={details}
          onChange={(e) => setDetails(e.target.value)}
          placeholder="Describe what happened (e.g. which ad appeared or what stopped working)…"
          aria-label="Issue details"
          className="af-input w-full rounded-[10px] px-3.5 py-2.5 text-[13px] resize-y"
        />

        {/* Hidden anti-spam honeypot field */}
        <input
          type="text"
          name="company_website"
          tabIndex={-1}
          autoComplete="off"
          aria-hidden="true"
          value={honeypot}
          onChange={(e) => setHoneypot(e.target.value)}
          className="hidden"
        />
      </div>

      <div className="space-y-2">
        <div className="text-[12px] font-semibold text-[var(--text-secondary)]">
          What Will Be Sent
        </div>
        <pre className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-4 text-[12px] font-mono text-[var(--text-primary)] whitespace-pre-wrap break-words m-0">
          {reportText}
        </pre>
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <Button
          variant="primary"
          size="md"
          disabled={!canSend || sending}
          onClick={() => void handleSend()}
        >
          {sending ? 'Sending…' : 'Send Report'}
        </Button>
        <Button variant="secondary" size="md" onClick={() => void handleCopy()}>
          Copy report
        </Button>
        <Button variant="secondary" size="md" onClick={handleDownload}>
          Download .txt
        </Button>
      </div>

      {message && <StatusBanner tone={message.tone} message={message.text} />}
    </div>
  );
}
