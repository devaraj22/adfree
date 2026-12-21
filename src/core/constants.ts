import type { DnrResourceType } from './types';

/** Chrome Manifest V3 Declarative Net Request quota constants. */
export const CHROME_MV3_QUOTAS = {
  STATIC_GUARANTEED_MINIMUM: 30000,
  DYNAMIC_MAX: 30000,
  SESSION_MAX: 5000,
  URL_FILTER_MAX_BYTES: 2048,
  REQUEST_DOMAINS_BATCH_SIZE: 500,
} as const;

/** Deterministic priority hierarchy for DNR rule resolution. */
export const RULE_PRIORITY = {
  GENERIC_BLOCK: 1,
  SPECIFIC_BLOCK: 2,
  GENERIC_EXCEPTION: 10,
  SPECIFIC_EXCEPTION: 20,
  IMPORTANT_BLOCK: 50,
  USER_ALLOWLIST: 100,
} as const;

/** Mapping from ABP filter option tokens to Chrome DNR resource types. */
export const ABP_RESOURCE_TYPE_MAP: Record<string, DnrResourceType> = {
  script: 'script',
  image: 'image',
  stylesheet: 'stylesheet',
  css: 'stylesheet',
  object: 'object',
  xmlhttprequest: 'xmlhttprequest',
  xhr: 'xmlhttprequest',
  subdocument: 'sub_frame',
  frame: 'sub_frame',
  document: 'main_frame',
  doc: 'main_frame',
  ping: 'ping',
  beacon: 'ping',
  media: 'media',
  font: 'font',
  websocket: 'websocket',
  other: 'other',
};

/** Local MV3 web_accessible_resources stubs for safe $redirect handling. */
export const REDIRECT_STUB_MAP: Record<string, string> = {
  noopjs: '/redirects/noop.js',
  'noop.js': '/redirects/noop.js',
  'blank-js': '/redirects/noop.js',
  'abp-resource:blank-js': '/redirects/noop.js',
  'empty': '/redirects/noop.txt',
  nooptext: '/redirects/noop.txt',
  'noop.txt': '/redirects/noop.txt',
  'blank-text': '/redirects/noop.txt',
  'abp-resource:blank-text': '/redirects/noop.txt',
  noopcss: '/redirects/noop.css',
  'blank-css': '/redirects/noop.css',
  'abp-resource:blank-css': '/redirects/noop.css',
  noophtml: '/redirects/noop.html',
  'blank-html': '/redirects/noop.html',
  'abp-resource:blank-html': '/redirects/noop.html',
  '1x1.gif': '/redirects/1x1.gif',
  '1x1-transparent.gif': '/redirects/1x1.gif',
  'blank-gif': '/redirects/1x1.gif',
  'abp-resource:1x1-transparent-gif': '/redirects/1x1.gif',
  'noop.json': '/redirects/noop.json',
  noopjson: '/redirects/noop.json',
};

/** Options explicitly not supported in DNR (reported explicitly, never silently downgraded). */
export const UNSUPPORTED_ABP_OPTIONS = new Set([
  'rewrite',
  'csp',
  'webrtc',
  'popup',
  'generichide',
  'elemhide',
  'genericblock',
  'header',
]);

/** Common multi-label public suffixes for accurate first-party vs third-party detection. */
export const MULTIPART_ETLD_SUFFIXES = new Set([
  'co.uk',
  'org.uk',
  'gov.uk',
  'ac.uk',
  'com.au',
  'net.au',
  'org.au',
  'co.jp',
  'ne.jp',
  'or.jp',
  'com.br',
  'com.mx',
  'co.in',
  'org.in',
  'co.nz',
  'co.za',
  'com.sg',
  'com.hk',
  'com.tw',
  'com.tr',
]);
