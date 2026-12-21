const POPUNDER_URL_RE =
  /(?:^|\/\/|\.)(popads\.net|popcash\.net|propellerads\.com|exoclick\.com|exosrv\.com|doubleclick\.net|adnxs\.com|clickadu\.com|hilltopads\.net|juicyads\.com|plugrush\.com|trafficjunky\.net|trafficstars\.com|zeroredirect\.com|onclkds\.com|pubmatic\.com\/.*pop|onclickalgo\.com|adsterra\.com|effectivegatecpm\.com|highperformanceformat\.com)/i;

const GUARD_KEY = Symbol.for('adfree_scriptlets_installed');

function installPopupGuard(): void {
  const originalOpen = window.open;
  window.open = function guardedOpen(
    url?: string | URL,
    target?: string,
    features?: string
  ): Window | null {
    if (url) {
      const urlStr = typeof url === 'string' ? url : url.toString();
      if (POPUNDER_URL_RE.test(urlStr)) {
        return null;
      }
    }
    return originalOpen.call(this, url, target, features);
  };
}

function installAdBaitFlag(): void {
  try {
    Object.defineProperty(window, 'canRunAds', {
      configurable: true,
      get: () => true,
      set: () => {},
    });
  } catch {
    // Ignore if page already locked property
  }
}

export default defineUnlistedScript(() => {
  const win = window as unknown as Record<symbol, boolean>;
  if (win[GUARD_KEY]) return;
  win[GUARD_KEY] = true;

  installPopupGuard();
  installAdBaitFlag();
});
