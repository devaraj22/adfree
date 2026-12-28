import tailwindcss from '@tailwindcss/vite';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'wxt';
import pkg from './package.json';

interface SubscriptionManifestRef {
  bucket: 'static' | 'dynamic';
  dnrRulesetId?: string;
  outputRulesetPath?: string;
  enabledByDefault: boolean;
}

const subscriptions = JSON.parse(
  readFileSync(resolve(process.cwd(), 'src', 'config', 'subscriptions.json'), 'utf8')
) as SubscriptionManifestRef[];

const ruleResources = subscriptions
  .filter((s) => s.bucket === 'static' && s.dnrRulesetId && s.outputRulesetPath)
  .map((s) => ({
    id: s.dnrRulesetId!,
    enabled: s.enabledByDefault,
    path: s.outputRulesetPath!,
  }));

export default defineConfig({
  srcDir: 'src',
  modules: ['@wxt-dev/module-react'],
  vite: (env) => ({
    plugins: [
      tailwindcss(),
      ...(env.command === 'serve'
        ? [
            {
              name: 'adfree-dev-index',
              configureServer(server: {
                middlewares: {
                  use: (
                    fn: (
                      req: { url?: string },
                      res: {
                        statusCode: number;
                        setHeader: (k: string, v: string) => void;
                        end: (body: string) => void;
                      },
                      next: () => void
                    ) => void
                  ) => void;
                };
              }) {
                server.middlewares.use((req, res, next) => {
                  if (req.url === '/options.html') {
                    res.statusCode = 302;
                    res.setHeader('Location', '/src/entrypoints/options/index.html');
                    res.end('');
                    return;
                  }
                  if (req.url === '/popup.html') {
                    res.statusCode = 302;
                    res.setHeader('Location', '/src/entrypoints/popup/index.html');
                    res.end('');
                    return;
                  }
                  if (req.url !== '/' && req.url !== '/index.html') {
                    next();
                    return;
                  }
                  res.statusCode = 200;
                  res.setHeader('Content-Type', 'text/html; charset=utf-8');
                  res.end(`<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>AdFree Extension Dev Server</title>
  <style>
    body { font-family: "IBM Plex Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background: #f8f8fa; color: #141417; margin: 0; padding: 56px 20px; -webkit-font-smoothing: antialiased; }
    .card { max-width: 560px; margin: 0 auto; background: #fff; border: 1px solid #e4e5e9; border-radius: 8px; padding: 28px; }
    h1 { font-size: 17px; font-weight: 600; letter-spacing: -0.01em; margin: 0 0 8px; }
    p { font-size: 13.5px; color: #52555e; line-height: 1.6; margin: 0 0 20px; }
    .links { display: flex; gap: 10px; flex-wrap: wrap; margin-bottom: 24px; }
    a { display: inline-block; padding: 8px 14px; border-radius: 6px; font-size: 13px; font-weight: 500; text-decoration: none; border: 1px solid #cfd2da; color: #141417; background: #fff; }
    a:hover { background: #eceef2; }
    a.primary { background: #18181b; border-color: #18181b; color: #fff; }
    a.primary:hover { background: #27272a; }
    ol { margin: 0; padding-left: 18px; font-size: 13px; color: #52555e; line-height: 1.7; }
    code { font-family: "IBM Plex Mono", ui-monospace, Menlo, Consolas, monospace; background: #f2f3f5; padding: 2px 5px; border-radius: 4px; font-size: 12px; color: #141417; }
  </style>
</head>
<body>
  <div class="card">
    <h1>AdFree — Chrome Extension Dev Server</h1>
    <p>This port serves hot-reload assets for the Chrome extension. Browser extensions run from Chrome&apos;s toolbar rather than a regular webpage URL.</p>
    <div class="links">
      <a class="primary" href="/src/entrypoints/options/index.html">Preview Settings UI</a>
      <a href="/src/entrypoints/popup/index.html">Preview Popup UI</a>
    </div>
    <ol>
      <li>Open <code>chrome://extensions</code> in Chrome and enable <strong>Developer mode</strong>.</li>
      <li>Click <strong>Load unpacked</strong> and select <code>D:\\rough\\adblock\\.output\\chrome-mv3-dev</code> (or <code>.output\\chrome-mv3</code>).</li>
      <li>Click the Extensions puzzle icon in Chrome&apos;s toolbar and pin <strong>AdFree</strong>.</li>
    </ol>
  </div>
</body>
</html>`);
                });
              },
            },
          ]
        : []),
    ],
  }),
  manifest: ({ browser }) => {
    const isSafari = browser === 'safari';
    return {
      name: 'AdFree — Ad & Tracker Blocker',
      short_name: 'AdFree',
      description: pkg.description,
      version: pkg.version,
      ...(isSafari ? {} : { minimum_chrome_version: '105' }),
      homepage_url: 'https://github.com/devaraj22/adfree',
      permissions: ['declarativeNetRequest', 'storage', 'alarms', 'activeTab', 'scripting'],
      host_permissions: ['http://*/*', 'https://*/*'],
      icons: {
        16: 'icon/16.png',
        32: 'icon/32.png',
        48: 'icon/48.png',
        128: 'icon/128.png',
      },
      action: {
        default_title: 'AdFree',
        default_icon: {
          16: 'icon/16.png',
          32: 'icon/32.png',
          48: 'icon/48.png',
        },
      },
      declarative_net_request: {
        rule_resources: ruleResources,
      },
      web_accessible_resources: [
        {
          resources: ['redirects/*'],
          matches: ['http://*/*', 'https://*/*'],
          ...(isSafari ? {} : { use_dynamic_url: true }),
        },
      ],
    };
  },
});
