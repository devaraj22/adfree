import type { DnrRule } from './types';

const YOUTUBE_INITIATORS = ['youtube.com', 'youtube-nocookie.com', 'youtu.be'];

/**
 * Targeted, low-risk DNR rules for YouTube ad delivery and measurement endpoints.
 * Keeps playback (googlevideo.com/videoplayback), captions, thumbnails, and comments intact.
 */
export function buildYouTubeDnrRules(startingId = 85001): DnrRule[] {
  let id = startingId;
  const meta = (sourceFilter: string) => ({
    sourceFilter,
    subscriptionId: 'youtube-shield',
    bucket: 'dynamic' as const,
  });

  return [
    // Return a realistic ad_status.js stub setting window.google_ad_status = 1
    // so YouTube's DCLKSTAT probe sees a normal load (state 1) instead of tampered (state 2)
    {
      id: id++,
      priority: 10,
      action: {
        type: 'redirect',
        redirect: { extensionPath: '/redirects/ad_status.js' },
      },
      condition: {
        urlFilter: '||static.doubleclick.net/instream/ad_status.js',
        isUrlFilterCaseSensitive: false,
        resourceTypes: ['script'],
      },
      _meta: meta('||static.doubleclick.net/instream/ad_status.js$script,redirect=ad_status'),
    },
    {
      id: id++,
      priority: 15,
      action: { type: 'block' },
      condition: {
        urlFilter: '/pagead/',
        isUrlFilterCaseSensitive: false,
        requestDomains: ['youtube.com', 'youtube-nocookie.com'],
      },
      _meta: meta('||youtube.com/pagead/ (YouTube Ads)'),
    },
    {
      id: id++,
      priority: 15,
      action: { type: 'block' },
      condition: {
        urlFilter: '/api/stats/ads',
        isUrlFilterCaseSensitive: false,
        requestDomains: ['youtube.com', 'youtube-nocookie.com'],
      },
      _meta: meta('||youtube.com/api/stats/ads (YouTube Ads)'),
    },
    {
      id: id++,
      priority: 15,
      action: { type: 'block' },
      condition: {
        urlFilter: '/ptracking',
        isUrlFilterCaseSensitive: false,
        requestDomains: ['youtube.com', 'youtube-nocookie.com'],
      },
      _meta: meta('||youtube.com/ptracking (YouTube Ads)'),
    },
    {
      id: id++,
      priority: 15,
      action: { type: 'block' },
      condition: {
        urlFilter: '/get_midroll_info',
        isUrlFilterCaseSensitive: false,
        requestDomains: ['youtube.com', 'youtube-nocookie.com'],
      },
      _meta: meta('||youtube.com/get_midroll_info (YouTube Ads)'),
    },
    {
      id: id++,
      priority: 15,
      action: { type: 'block' },
      condition: {
        urlFilter: '/api/stats/qoe?*adcontext=',
        isUrlFilterCaseSensitive: false,
        requestDomains: ['youtube.com', 'youtube-nocookie.com'],
      },
      _meta: meta('||youtube.com/api/stats/qoe?*adcontext= (YouTube Ads)'),
    },
    {
      id: id++,
      priority: 15,
      action: { type: 'block' },
      condition: {
        initiatorDomains: YOUTUBE_INITIATORS,
        requestDomains: [
          'googleads.g.doubleclick.net',
          'pubads.g.doubleclick.net',
          'pagead2.googlesyndication.com',
          'tpc.googlesyndication.com',
          'adservice.google.com',
          '2mdn.net',
        ],
      },
      _meta: meta('YouTube third-party ad hosts'),
    },
  ];
}
