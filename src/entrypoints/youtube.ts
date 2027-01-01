const GUARD_KEY = Symbol.for('adfree_youtube_installed');
const YT_API_RE = /\/youtubei\/v1\/(?:player|next|browse|search)/i;
const MAX_WALK_DEPTH = 16;
const MAX_WALK_ARRAY_LENGTH = 2000;

const AD_KEYS = [
  'adPlacements',
  'playerAds',
  'adSlots',
  'adBreakHeartbeatParams',
  'adBreaks',
  'adPlaybackContext',
] as const;

const PLAYER_CONTEXT_KEYS = [
  'videoDetails',
  'streamingData',
  'playabilityStatus',
  'contents',
  'onResponseReceivedEndpoints',
  'playerResponse',
  'responseContext',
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
  let hasAdKey = false;
  for (const key of AD_KEYS) {
    if (key in obj) {
      hasAdKey = true;
      break;
    }
  }
  if (!hasAdKey && !('playerResponse' in obj)) {
    return false;
  }
  // Require real player/browse context so synthetic probe objects (e.g. bare { adPlacements: [] }) stay untouched
  for (const ctxKey of PLAYER_CONTEXT_KEYS) {
    if (ctxKey in obj) return true;
  }
  return false;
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
    if (!node || typeof node !== 'object' || depth > MAX_WALK_DEPTH) return;
    if (seen.has(node as object)) return;
    seen.add(node as object);

    if (Array.isArray(node)) {
      if (node.length > MAX_WALK_ARRAY_LENGTH) return;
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

function setFunctionName(fn: object, name: string): void {
  try {
    Object.defineProperty(fn, 'name', { value: name, configurable: true });
  } catch {
    // Ignore if environment forbids redefining function name
  }
}

function installDataPruners(): void {
  const originalParse = JSON.parse;
  const wrappedParse = function (
    this: unknown,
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
  setFunctionName(wrappedParse, 'parse');
  JSON.parse = wrappedParse;

  if (typeof Response !== 'undefined' && typeof Response.prototype?.json === 'function') {
    const originalResponseJson = Response.prototype.json;
    const wrappedResponseJson = async function (this: Response): Promise<unknown> {
      const data = await originalResponseJson.call(this);
      // Only prune real /youtubei/v1/* responses; never alter synthetic (!this.url) probe objects
      if (data && typeof data === 'object' && this.url && YT_API_RE.test(this.url)) {
        pruneYouTubeAds(data);
      }
      return data;
    };
    setFunctionName(wrappedResponseJson, 'json');
    Response.prototype.json = wrappedResponseJson;
  }

  installGlobalPropertyPruner('ytInitialPlayerResponse');
  installGlobalPropertyPruner('ytInitialData');
}

function createStyleManager(): () => void {
  // Hold style reference in closure without an extension-named DOM ID attribute
  let styleEl: HTMLStyleElement | null = null;
  let headObserver: MutationObserver | null = null;

  const ensureAttached = (): boolean => {
    const root = document.head ?? document.documentElement;
    if (!root) return false;
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.textContent = YOUTUBE_AD_CSS;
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

function installPlaybackFallback(ensureStyleAttached: () => void): void {
  let savedPlayback: { video: HTMLVideoElement; muted: boolean; playbackRate: number } | null = null;
  let lastActionAt = 0;
  let activeAdTimer: number | null = null;
  let observedPlayer: Element | null = null;
  let playerObserver: MutationObserver | null = null;
  let mountObs: MutationObserver | null = null;

  const clearAdTimer = (): void => {
    if (activeAdTimer !== null) {
      window.clearInterval(activeAdTimer);
      activeAdTimer = null;
    }
  };

  const restorePlayback = (video: HTMLVideoElement | null): void => {
    if (!savedPlayback) return;
    const targetVideo = video ?? savedPlayback.video;
    if (document.contains(targetVideo)) {
      targetVideo.muted = savedPlayback.muted;
      targetVideo.playbackRate = savedPlayback.playbackRate;
    }
    savedPlayback = null;
  };

  const resetDetachedPlayer = (): void => {
    if (observedPlayer && !document.contains(observedPlayer)) {
      playerObserver?.disconnect();
      playerObserver = null;
      observedPlayer = null;
      clearAdTimer();
      savedPlayback = null;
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

  const evaluatePlayer = (): void => {
    resetDetachedPlayer();
    const player = document.getElementById('movie_player');
    if (player && player !== observedPlayer) {
      bindPlayerObserver();
      return;
    }
    if (!player) {
      clearAdTimer();
      ensureMountObserver();
      return;
    }

    const video =
      player.querySelector<HTMLVideoElement>('video.html5-main-video') ??
      player.querySelector<HTMLVideoElement>('video') ??
      null;

    checkShortsAd();

    const isAdShowing =
      player.classList.contains('ad-showing') ||
      player.classList.contains('ad-interrupting');

    if (!isAdShowing) {
      clearAdTimer();
      restorePlayback(video);
      return;
    }

    const now = Date.now();
    if (now - lastActionAt < 120) return;
    lastActionAt = now;

    if (video) {
      if (!savedPlayback || savedPlayback.video !== video) {
        savedPlayback = {
          video,
          muted: video.muted,
          playbackRate: video.playbackRate || 1,
        };
      }
      video.muted = true;
      try {
        if (video.readyState >= 1 && Number.isFinite(video.duration) && video.duration > 0.5) {
          const targetTime = Math.max(0, video.duration - 0.1);
          if (video.currentTime < targetTime) {
            video.currentTime = targetTime;
          }
        }
        video.playbackRate = 16;
      } catch {
        // Ignore media seek/rate errors on live or stitched streams
      }
    }

    // Intentionally avoid synthetic skip-button .click() (event.isTrusted === false is ignored and flagged by YouTube)
    if (activeAdTimer === null) {
      activeAdTimer = window.setInterval(evaluatePlayer, 250);
    }
  };

  const bindPlayerObserver = (): void => {
    resetDetachedPlayer();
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

  const onNavigate = (): void => {
    ensureStyleAttached();
    resetDetachedPlayer();
    bindPlayerObserver();
    ensureMountObserver();
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', onNavigate, { once: true });
  } else {
    onNavigate();
  }

  for (const evt of [
    'yt-navigate-start',
    'yt-navigate-finish',
    'yt-page-data-updated',
    'yt-player-updated',
    'popstate',
  ]) {
    window.addEventListener(evt, onNavigate);
  }
  // Catch dynamically replaced <video> elements even when YouTube skips SPA navigation events
  document.addEventListener('play', onNavigate, true);
  document.addEventListener('loadedmetadata', onNavigate, true);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) onNavigate();
  });
}

export default defineUnlistedScript(() => {
  const win = window as unknown as Record<symbol, boolean>;
  if (win[GUARD_KEY]) return;
  win[GUARD_KEY] = true;

  installDataPruners();
  const ensureStyleAttached = createStyleManager();
  installPlaybackFallback(ensureStyleAttached);
});
