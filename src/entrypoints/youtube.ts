const GUARD_KEY = Symbol.for('adfree_youtube_installed');
const STYLE_ID = 'adfree-youtube-css';
const YT_API_RE = /\/youtubei\/v1\/(?:player|next|browse|search)/i;

const AD_KEYS = [
  'adPlacements',
  'playerAds',
  'adSlots',
  'adBreakHeartbeatParams',
  'adBreaks',
  'adPlaybackContext',
] as const;

const AD_RENDERER_KEYS = new Set([
  'adSlotRenderer',
  'inFeedAdLayoutRenderer',
  'promotedSparklesWebRenderer',
  'promotedSparklesTextSearchRenderer',
  'promotedVideoRenderer',
  'displayAdRenderer',
  'bannerPromoRenderer',
  'videoMastheadAdV3Renderer',
  'brandVideoSingletonRenderer',
  'sparklesTextSearchAdRenderer',
  'searchPyvRenderer',
]);

const ARRAY_CONTAINER_KEYS = [
  'contents',
  'items',
  'onResponseReceivedEndpoints',
  'entries',
  'sections',
  'tabs',
  'continuationItems',
  'engagementPanels',
] as const;

const OBJECT_CONTAINER_KEYS = [
  'playerResponse',
  'overlay',
  'playerOverlays',
  'engagementPanel',
  'content',
  'twoColumnWatchNextResults',
  'twoColumnBrowseResultsRenderer',
  'secondaryResults',
  'richGridRenderer',
  'sectionListRenderer',
  'itemSectionRenderer',
  'singleColumnBrowseResultsRenderer',
  'tabRenderer',
  'appendContinuationItemsAction',
  'reloadContinuationItemsCommand',
  'results',
  'primaryResults',
] as const;

const SKIP_BUTTON_SELECTORS = [
  '.ytp-skip-ad-button',
  '.ytp-ad-skip-button',
  '.ytp-ad-skip-button-modern',
  '.ytp-ad-skip-button-slot button',
  '.videoAdUiSkipButton',
];

const YOUTUBE_AD_CSS = `
#masthead-ad,
#player-ads,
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
ytd-reel-video-renderer:has(ytd-ad-slot-renderer),
.ytp-ad-overlay-container,
.ytp-ad-message-container,
.ytp-ad-text-overlay {
  display: none !important;
}
`;

function hasYouTubeMarker(obj: Record<string, unknown>): boolean {
  for (const key of AD_KEYS) {
    if (key in obj) return true;
  }
  return 'playerResponse' in obj || 'responseContext' in obj;
}

function isAdRendererObject(value: unknown): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  for (const key of AD_RENDERER_KEYS) {
    if (key in record) return true;
  }
  const richItem = record.richItemRenderer;
  if (richItem && typeof richItem === 'object') {
    const content = (richItem as Record<string, unknown>).content;
    if (content && typeof content === 'object') {
      const contentRec = content as Record<string, unknown>;
      for (const key of AD_RENDERER_KEYS) {
        if (key in contentRec) return true;
      }
    }
  }
  return false;
}

function pruneYouTubeAds(root: unknown): unknown {
  if (!root || typeof root !== 'object') return root;
  const seen = new WeakSet<object>();

  const walk = (node: unknown, depth: number): void => {
    if (!node || typeof node !== 'object' || depth > 8) return;
    if (seen.has(node as object)) return;
    seen.add(node as object);

    if (Array.isArray(node)) {
      if (node.length > 500) return;
      for (let i = node.length - 1; i >= 0; i--) {
        if (isAdRendererObject(node[i])) {
          node.splice(i, 1);
        } else {
          walk(node[i], depth + 1);
        }
      }
      return;
    }

    const record = node as Record<string, unknown>;
    for (const key of AD_KEYS) {
      if (key in record) {
        delete record[key];
      }
    }

    for (const arrKey of ARRAY_CONTAINER_KEYS) {
      const val = record[arrKey];
      if (Array.isArray(val)) {
        walk(val, depth + 1);
      }
    }

    for (const objKey of OBJECT_CONTAINER_KEYS) {
      const val = record[objKey];
      if (val && typeof val === 'object') {
        walk(val, depth + 1);
      }
    }
  };

  walk(root, 0);
  return root;
}

function installGlobalPropertyPruner(propName: string): void {
  try {
    const win = window as unknown as Record<string, unknown>;
    let current = win[propName];
    if (current && typeof current === 'object') {
      pruneYouTubeAds(current);
    }

    Object.defineProperty(window, propName, {
      configurable: true,
      get() {
        return current;
      },
      set(value: unknown) {
        current = value && typeof value === 'object' ? pruneYouTubeAds(value) : value;
      },
    });
  } catch {
    // Ignore if page locked the property
  }
}

function installDataPruners(): void {
  const originalParse = JSON.parse;
  JSON.parse = function patchedJsonParse(
    text: string,
    reviver?: (this: unknown, key: string, value: unknown) => unknown
  ): unknown {
    const parsed = originalParse.call(this, text, reviver);
    if (
      parsed &&
      typeof parsed === 'object' &&
      !Array.isArray(parsed) &&
      hasYouTubeMarker(parsed as Record<string, unknown>)
    ) {
      pruneYouTubeAds(parsed);
    }
    return parsed;
  };

  if (typeof Response !== 'undefined' && typeof Response.prototype?.json === 'function') {
    const originalResponseJson = Response.prototype.json;
    Response.prototype.json = async function patchedResponseJson(this: Response): Promise<unknown> {
      const data = await originalResponseJson.call(this);
      if (data && typeof data === 'object') {
        const isYtApi = Boolean(this.url && YT_API_RE.test(this.url));
        if (isYtApi || (!this.url && hasYouTubeMarker(data as Record<string, unknown>))) {
          pruneYouTubeAds(data);
        }
      }
      return data;
    };
  }

  installGlobalPropertyPruner('ytInitialPlayerResponse');
  installGlobalPropertyPruner('ytInitialData');
}

function injectYouTubeStyles(): void {
  const attach = (): boolean => {
    const root = document.head ?? document.documentElement;
    if (!root) return false;
    if (document.getElementById(STYLE_ID)) return true;

    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = YOUTUBE_AD_CSS;
    root.appendChild(style);
    return true;
  };

  if (attach()) return;

  const rootObs = new MutationObserver(() => {
    if (attach()) {
      rootObs.disconnect();
    }
  });
  rootObs.observe(document, { childList: true });
}

function installPlaybackFallback(): void {
  let savedPlayback: { muted: boolean; playbackRate: number } | null = null;
  let lastActionAt = 0;
  let activeAdTimer: number | null = null;
  let observedPlayer: Element | null = null;
  let playerObserver: MutationObserver | null = null;

  const clearAdTimer = (): void => {
    if (activeAdTimer !== null) {
      window.clearInterval(activeAdTimer);
      activeAdTimer = null;
    }
  };

  const restorePlayback = (video: HTMLVideoElement | null): void => {
    if (!savedPlayback) return;
    if (video) {
      video.muted = savedPlayback.muted;
      video.playbackRate = savedPlayback.playbackRate;
    }
    savedPlayback = null;
  };

  const trySkipButtons = (): void => {
    for (const sel of SKIP_BUTTON_SELECTORS) {
      const btn = document.querySelector<HTMLElement>(sel);
      if (btn && !btn.hasAttribute('disabled')) {
        btn.click();
      }
    }
  };

  const checkShortsAd = (): void => {
    if (!window.location.pathname.startsWith('/shorts/')) return;
    const activeReel = document.querySelector('ytd-reel-video-renderer[is-active]');
    if (!activeReel || !activeReel.querySelector('ytd-ad-slot-renderer')) return;
    const nextBtn = document.querySelector<HTMLElement>('#navigation-button-down button');
    if (nextBtn) {
      nextBtn.click();
    }
  };

  const evaluatePlayer = (): void => {
    const player = document.getElementById('movie_player');
    const video =
      player?.querySelector<HTMLVideoElement>('video.html5-main-video') ??
      player?.querySelector<HTMLVideoElement>('video') ??
      null;

    checkShortsAd();

    const isAdShowing = Boolean(
      player &&
        (player.classList.contains('ad-showing') ||
          player.classList.contains('ad-interrupting'))
    );

    if (!isAdShowing) {
      clearAdTimer();
      restorePlayback(video);
      return;
    }

    const now = Date.now();
    if (now - lastActionAt < 120) return;
    lastActionAt = now;

    if (video) {
      if (!savedPlayback) {
        savedPlayback = {
          muted: video.muted,
          playbackRate: video.playbackRate || 1,
        };
      }
      video.muted = true;
      try {
        if (Number.isFinite(video.duration) && video.duration > 0) {
          const targetTime = Math.max(0, video.duration - 0.1);
          if (video.currentTime < targetTime) {
            video.currentTime = targetTime;
          }
        }
        video.playbackRate = 16;
      } catch {
        // Ignore media seek/rate errors on live streams or unready elements
      }
    }

    trySkipButtons();

    if (activeAdTimer === null) {
      activeAdTimer = window.setInterval(evaluatePlayer, 250);
    }
  };

  const bindPlayerObserver = (): void => {
    const player = document.getElementById('movie_player');
    if (player && player !== observedPlayer) {
      playerObserver?.disconnect();
      observedPlayer = player;
      playerObserver = new MutationObserver(evaluatePlayer);
      playerObserver.observe(player, {
        attributes: true,
        attributeFilter: ['class'],
        childList: true,
        subtree: true,
      });
    }
    evaluatePlayer();
  };

  // Observe document mount only until #movie_player attaches, then disconnect to save CPU
  let mountObs: MutationObserver | null = null;

  const ensureMountObserver = (): void => {
    if (observedPlayer && document.contains(observedPlayer)) {
      mountObs?.disconnect();
      mountObs = null;
      return;
    }
    if (mountObs || !document.documentElement) return;
    mountObs = new MutationObserver(() => {
      const player = document.getElementById('movie_player');
      if (player && player !== observedPlayer) {
        bindPlayerObserver();
        mountObs?.disconnect();
        mountObs = null;
      }
    });
    mountObs.observe(document.documentElement, { childList: true, subtree: true });
  };

  const onNavigate = (): void => {
    bindPlayerObserver();
    ensureMountObserver();
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', onNavigate, { once: true });
  } else {
    onNavigate();
  }

  window.addEventListener('yt-navigate-finish', onNavigate);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) onNavigate();
  });
}

export default defineUnlistedScript(() => {
  const win = window as unknown as Record<symbol, boolean>;
  if (win[GUARD_KEY]) return;
  win[GUARD_KEY] = true;

  installDataPruners();
  injectYouTubeStyles();
  installPlaybackFallback();
});
