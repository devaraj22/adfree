const GUARD_KEY = Symbol.for('adfree_youtube_installed');

// Safe feed, masthead, search, and sidebar cosmetic hiding only.
// Intentionally avoids touching JSON.parse, Response.prototype.json,
// ytInitialPlayerResponse, ytInitialData, #movie_player, playbackRate,
// or internal .ytp-ad-* player DOM so YouTube playback is never blocked by
// anti-adblock enforcement walls.
const YOUTUBE_FEED_AD_CSS = `
#masthead-ad,
ytd-ad-slot-renderer,
ytd-in-feed-ad-layout-renderer,
ytd-banner-promo-renderer,
ytd-statement-banner-renderer,
ytd-promoted-sparkles-web-renderer,
ytd-promoted-sparkles-text-search-renderer,
ytd-promoted-video-renderer,
ytd-display-ad-renderer,
ytd-compact-promoted-video-renderer,
ytd-video-masthead-ad-v3-renderer,
ytd-primetime-promo-renderer,
ytd-companion-slot-renderer,
ytd-action-companion-ad-renderer,
ytd-player-legacy-desktop-watch-ads-renderer,
ytd-search-pyv-renderer,
ytd-reel-video-renderer:has(ytd-ad-slot-renderer) {
  display: none !important;
}
`;

function createStyleManager(): () => void {
  // Hold style reference in closure without an extension-named DOM ID attribute
  let styleEl: HTMLStyleElement | null = null;
  let headObserver: MutationObserver | null = null;

  const ensureAttached = (): boolean => {
    const root = document.head ?? document.documentElement;
    if (!root) return false;
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.textContent = YOUTUBE_FEED_AD_CSS;
    }
    if (!styleEl.isConnected) {
      root.appendChild(styleEl);
    }
    if (document.head && !headObserver) {
      headObserver = new MutationObserver(() => {
        if (styleEl && !styleEl.isConnected) {
          ensureAttached();
        }
      });
      headObserver.observe(document.head, { childList: true });
    }
    return true;
  };

  if (!ensureAttached()) {
    const rootObs = new MutationObserver(() => {
      if (ensureAttached()) {
        rootObs.disconnect();
      }
    });
    rootObs.observe(document, { childList: true });
  }

  return () => {
    ensureAttached();
  };
}

export default defineUnlistedScript(() => {
  const win = window as unknown as Record<symbol, boolean>;
  if (win[GUARD_KEY]) return;
  win[GUARD_KEY] = true;

  const ensureStyleAttached = createStyleManager();

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', ensureStyleAttached, { once: true });
  }

  for (const evt of ['yt-navigate-finish', 'yt-page-data-updated', 'popstate']) {
    window.addEventListener(evt, ensureStyleAttached);
  }
});
