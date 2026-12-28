import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.mjs']);

const UNSAFE_CODE_RULES = [
  {
    id: 'no-eval',
    pattern: /\beval\s*\(/,
    message: 'Disallowed eval() call (violates Manifest V3 CSP and CWS policy).',
  },
  {
    id: 'no-new-function',
    pattern: /\bnew\s+Function\s*\(/,
    message: 'Disallowed new Function() constructor (violates Manifest V3 CSP).',
  },
  {
    id: 'no-inner-html',
    pattern: /\.(innerHTML|outerHTML)\b/,
    message: 'Avoid innerHTML/outerHTML assignments to prevent DOM XSS.',
  },
  {
    id: 'no-document-write',
    pattern: /\bdocument\.write\s*\(/,
    message: 'Disallowed document.write() call.',
  },
  {
    id: 'no-dangerously-set-inner-html',
    pattern: /\bdangerouslySetInnerHTML\b/,
    message: 'Avoid dangerouslySetInnerHTML in extension UI.',
  },
  {
    id: 'no-debugger',
    pattern: /(?:^|[;{}])\s*debugger\s*(?:;|$)/,
    message: 'Remove leftover debugger statement.',
  },
  {
    id: 'no-mv2-execute-script',
    pattern: /\b(chrome|browser)\.tabs\.executeScript\b/,
    message: 'MV2 tabs.executeScript() is unsupported in Manifest V3; use scripting.executeScript().',
  },
  {
    id: 'no-remote-script-tag',
    pattern: /<script\b[^>]*\bsrc\s*=\s*["']https?:/i,
    message: 'Remote <script> tags violate Chrome Web Store MV3 remote-code policy.',
  },
];

const SECRET_RULES = [
  {
    id: 'google-oauth-client-secret',
    pattern: new RegExp('GOCSPX-' + '[A-Za-z0-9_-]{10,}'),
    message: 'Possible hardcoded Google OAuth client secret detected.',
  },
  {
    id: 'google-oauth-access-token',
    pattern: new RegExp('ya29\\.' + '[A-Za-z0-9._-]{20,}'),
    message: 'Possible hardcoded Google OAuth access token detected.',
  },
  {
    id: 'google-api-key',
    pattern: new RegExp('AIza' + '[0-9A-Za-z_-]{30,}'),
    message: 'Possible hardcoded Google API key detected.',
  },
  {
    id: 'github-classic-token',
    pattern: new RegExp('ghp_' + '[A-Za-z0-9]{20,}'),
    message: 'Possible hardcoded GitHub personal access token detected.',
  },
  {
    id: 'github-fine-grained-token',
    pattern: new RegExp('github_pat_' + '[A-Za-z0-9_]{20,}'),
    message: 'Possible hardcoded GitHub fine-grained token detected.',
  },
  {
    id: 'pem-private-key',
    pattern: new RegExp('-----BEGIN ' + '[A-Z ]*PRIVATE KEY-----'),
    message: 'Private key material detected in source tree.',
  },
];

function listFilesRecursive(dirPath) {
  if (!existsSync(dirPath)) return [];
  const results = [];
  for (const entry of readdirSync(dirPath, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === '.output') {
      continue;
    }
    const full = join(dirPath, entry.name);
    if (entry.isDirectory()) {
      results.push(...listFilesRecursive(full));
    } else if (entry.isFile()) {
      results.push(full);
    }
  }
  return results;
}

/**
 * Strip single-line comments, block comments, and regex/line-level noise where practical
 * while preserving line numbers. Used only for unsafe-code checks (secrets are scanned raw).
 * @param {string} source
 */
function stripCommentsPreservingLines(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, (match) => match.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:\\])\/\/.*$/gm, '$1');
}

/**
 * Run static security, MV3 hygiene, JSON validity, and subscription asset checks.
 * @param {{ rootDir?: string }} [options]
 */
export function runLint({ rootDir = process.cwd() } = {}) {
  const errors = [];
  const warnings = [];
  let checkedFiles = 0;

  // 1. Validate JSON files
  const jsonTargets = [
    resolve(rootDir, 'package.json'),
    ...listFilesRecursive(resolve(rootDir, 'src', 'config')).filter((f) => f.endsWith('.json')),
    ...listFilesRecursive(resolve(rootDir, 'src', 'data', 'generated')).filter((f) =>
      f.endsWith('.json')
    ),
    ...listFilesRecursive(resolve(rootDir, 'public', 'rulesets')).filter((f) =>
      f.endsWith('.json')
    ),
    ...listFilesRecursive(resolve(rootDir, 'public', 'cosmetic')).filter((f) =>
      f.endsWith('.json')
    ),
  ];

  for (const filePath of jsonTargets) {
    if (!existsSync(filePath)) continue;
    checkedFiles++;
    const rel = relative(rootDir, filePath).replace(/\\/g, '/');
    try {
      JSON.parse(readFileSync(filePath, 'utf8'));
    } catch (err) {
      errors.push(`[json] Invalid JSON in ${rel}: ${err instanceof Error ? err.message : err}`);
    }
  }

  // 2. Scan source and script files
  const codeTargets = [
    ...listFilesRecursive(resolve(rootDir, 'src')),
    ...listFilesRecursive(resolve(rootDir, 'scripts')),
    resolve(rootDir, 'wxt.config.ts'),
  ].filter((f) => existsSync(f) && statSync(f).isFile() && SOURCE_EXTENSIONS.has(extname(f)));

  for (const filePath of codeTargets) {
    checkedFiles++;
    const rel = relative(rootDir, filePath).replace(/\\/g, '/');
    const raw = readFileSync(filePath, 'utf8');
    const rawLines = raw.split(/\r?\n/);

    // Secret scan runs on raw text (including comments)
    for (let i = 0; i < rawLines.length; i++) {
      const line = rawLines[i] ?? '';
      for (const rule of SECRET_RULES) {
        if (rule.pattern.test(line)) {
          errors.push(`[${rule.id}] ${rel}:${i + 1} - ${rule.message}`);
        }
      }
    }

    // Unsafe code scan skips comments so documentation/rule explanations don't false-positive.
    // Skip scripts/lint.mjs itself where rule regexes live.
    if (rel === 'scripts/lint.mjs') continue;

    const strippedLines = stripCommentsPreservingLines(raw).split(/\r?\n/);
    for (let i = 0; i < strippedLines.length; i++) {
      const line = strippedLines[i] ?? '';
      for (const rule of UNSAFE_CODE_RULES) {
        if (rule.pattern.test(line)) {
          errors.push(`[${rule.id}] ${rel}:${i + 1} - ${rule.message}`);
        }
      }
    }
  }

  // 3. Verify static subscription catalog references exist on disk
  const subsPath = resolve(rootDir, 'src', 'config', 'subscriptions.json');
  if (existsSync(subsPath)) {
    try {
      const subs = JSON.parse(readFileSync(subsPath, 'utf8'));
      if (Array.isArray(subs)) {
        for (const sub of subs) {
          if (sub.bucket !== 'static') continue;
          if (!sub.dnrRulesetId || !sub.outputRulesetPath || !sub.localDataFile) {
            errors.push(
              `[subscriptions] Static subscription "${sub.id}" is missing dnrRulesetId, outputRulesetPath, or localDataFile.`
            );
            continue;
          }
          const localData = resolve(rootDir, sub.localDataFile);
          if (!existsSync(localData)) {
            errors.push(
              `[subscriptions] Missing source filter list "${sub.localDataFile}" for "${sub.id}".`
            );
          }
        }
      }
    } catch {
      // Already reported in JSON validation above
    }
  }

  // 4. Warn if app.config.ts fallback version diverges from package.json
  const pkgPath = resolve(rootDir, 'package.json');
  const appConfigPath = resolve(rootDir, 'src', 'config', 'app.config.ts');
  if (existsSync(pkgPath) && existsSync(appConfigPath)) {
    try {
      const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
      const appConfig = readFileSync(appConfigPath, 'utf8');
      const match = appConfig.match(/version:\s*['"](\d+(?:\.\d+){0,3})['"]/);
      if (match && match[1] !== pkg.version) {
        warnings.push(
          `[version-drift] src/config/app.config.ts fallback version (${match[1]}) differs from package.json (${pkg.version}).`
        );
      }
    } catch {
      // Non-fatal warning helper
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    checkedFiles,
  };
}

function main() {
  const result = runLint();
  console.log(`Lint checked ${result.checkedFiles} file(s).`);

  for (const w of result.warnings) {
    console.warn(`WARN: ${w}`);
  }
  for (const e of result.errors) {
    console.error(`ERROR: ${e}`);
  }

  if (!result.ok) {
    console.error(`Lint failed with ${result.errors.length} error(s).`);
    process.exit(1);
  }
  console.log('Lint passed with 0 errors.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main();
}
