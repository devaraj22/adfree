import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isValidChromeVersion } from './validate-extension.mjs';

/**
 * Verify that a git release tag matches package.json and built manifest.json versions
 * and complies with Chrome Web Store versioning rules.
 * @param {{ tag: string, packageVersion: string, manifestVersion: string, appConfigFallbackVersion?: string }} params
 */
export function verifyReleaseVersion({
  tag,
  packageVersion,
  manifestVersion,
  appConfigFallbackVersion,
}) {
  const errors = [];
  const warnings = [];

  if (typeof tag !== 'string' || tag.trim().length === 0) {
    return {
      ok: false,
      version: null,
      errors: ['Release tag is required (expected format: vX.Y.Z or vX.Y.Z.W).'],
      warnings,
    };
  }

  const normalizedTag = tag.trim();
  const match = normalizedTag.match(/^v(\d+(?:\.\d+){0,3})$/);
  if (!match) {
    errors.push(
      `Release tag "${normalizedTag}" is invalid. Expected "v<major>.<minor>.<patch>" (e.g., v1.0.1) with no prerelease suffix for Chrome Web Store compatibility.`
    );
    return { ok: false, version: null, errors, warnings };
  }

  const tagVersion = match[1];
  if (!isValidChromeVersion(tagVersion)) {
    errors.push(
      `Tag version "${tagVersion}" is not a valid Chrome Web Store version (1-4 dot-separated integers 0..65535 without leading zeros).`
    );
  }

  if (packageVersion !== tagVersion) {
    errors.push(
      `Version mismatch: git tag "${normalizedTag}" (${tagVersion}) !== package.json version (${packageVersion}).`
    );
  }

  if (manifestVersion !== tagVersion) {
    errors.push(
      `Version mismatch: git tag "${normalizedTag}" (${tagVersion}) !== manifest.json version (${manifestVersion}).`
    );
  }

  if (packageVersion !== manifestVersion) {
    errors.push(
      `Version mismatch: package.json version (${packageVersion}) !== manifest.json version (${manifestVersion}).`
    );
  }

  if (appConfigFallbackVersion && appConfigFallbackVersion !== tagVersion) {
    warnings.push(
      `src/config/app.config.ts fallback version (${appConfigFallbackVersion}) differs from release version (${tagVersion}).`
    );
  }

  return {
    ok: errors.length === 0,
    version: tagVersion,
    errors,
    warnings,
  };
}

function parseCliArgs(argv) {
  const opts = {
    tag: process.env.RELEASE_TAG ?? '',
    pkg: resolve(process.cwd(), 'package.json'),
    manifest: resolve(process.cwd(), '.output', 'chrome-mv3', 'manifest.json'),
    appConfig: resolve(process.cwd(), 'src', 'config', 'app.config.ts'),
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--tag') opts.tag = argv[++i] ?? '';
    else if (arg === '--pkg') opts.pkg = resolve(argv[++i] ?? '');
    else if (arg === '--manifest') opts.manifest = resolve(argv[++i] ?? '');
    else if (arg === '--app-config') opts.appConfig = resolve(argv[++i] ?? '');
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return opts;
}

function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  const pkg = JSON.parse(readFileSync(opts.pkg, 'utf8'));
  const manifest = JSON.parse(readFileSync(opts.manifest, 'utf8'));

  let fallbackVersion;
  if (existsSync(opts.appConfig)) {
    const content = readFileSync(opts.appConfig, 'utf8');
    const match = content.match(/version:\s*['"](\d+(?:\.\d+){0,3})['"]/);
    fallbackVersion = match?.[1];
  }

  const result = verifyReleaseVersion({
    tag: opts.tag,
    packageVersion: pkg.version,
    manifestVersion: manifest.version,
    appConfigFallbackVersion: fallbackVersion,
  });

  for (const w of result.warnings) console.warn(`WARN: ${w}`);
  for (const e of result.errors) console.error(`ERROR: ${e}`);

  if (!result.ok) {
    process.exit(1);
  }
  console.log(`Version check PASSED: tag "${opts.tag}" matches package.json and manifest.json (${result.version}).`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main();
}
