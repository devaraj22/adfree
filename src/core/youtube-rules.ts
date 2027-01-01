import type { DnrRule } from './types';

const YOUTUBE_DOMAINS = ['youtube.com', 'youtube-nocookie.com'];
const YOUTUBE_ALLOW_PRIORITY = 30; // Above static list blocks (1-20), below $important (50) and user allowlist (100)

/**
 * Non-breaking YouTube compatibility DNR rules.
 *
 * Explicitly allows YouTube player ad-attestation and telemetry endpoints that
 * bundled static lists (EasyList / EasyPrivacy) otherwise hard-block with
 * ERR_BLOCKED_BY_CLIENT, which triggers YouTube's "Ad blockers violate YouTube's
 * Terms of Service" playback lockout wall.
 */
export function buildYouTubeDnrRules(startingId = 85001): DnrRule[] {
  let id = startingId;
  const meta = (sourceFilter: string) => ({
    sourceFilter,
    subscriptionId: 'youtube-shield',
    bucket: 'dynamic' as const,
  });

  const allowYouTubePath = (urlFilter: string, label: string): DnrRule => ({
    id: id++,
    priority: YOUTUBE_ALLOW_PRIORITY,
    action: { type: 'allow' },
    condition: {
      urlFilter,
      isUrlFilterCaseSensitive: false,
      initiatorDomains: YOUTUBE_DOMAINS,
      requestDomains: YOUTUBE_DOMAINS,
    },
    _meta: meta(label),
  });

  return [
    // Keep Google's ad_status.js probe genuine so YouTube's DCLKSTAT check sees state 1
    {
      id: id++,
      priority: YOUTUBE_ALLOW_PRIORITY,
      action: { type: 'allow' },
      condition: {
        urlFilter: '||static.doubleclick.net/instream/ad_status.js',
        isUrlFilterCaseSensitive: false,
        initiatorDomains: YOUTUBE_DOMAINS,
        resourceTypes: ['script'],
      },
      _meta: meta('@@||static.doubleclick.net/instream/ad_status.js (YouTube compatibility)'),
    },
    allowYouTubePath('/api/stats/', '@@||youtube.com/api/stats/ (YouTube compatibility)'),
    allowYouTubePath('/ptracking', '@@||youtube.com/ptracking (YouTube compatibility)'),
    allowYouTubePath('/get_video', '@@||youtube.com/get_video (YouTube compatibility)'),
    allowYouTubePath('/pcs/activeview', '@@||youtube.com/pcs/activeview (YouTube compatibility)'),
    allowYouTubePath('/pagead/', '@@||youtube.com/pagead/ (YouTube compatibility)'),
    allowYouTubePath(
      '/youtubei/v1/player/ad_break',
      '@@||youtube.com/youtubei/v1/player/ad_break (YouTube compatibility)'
    ),
  ];
}
