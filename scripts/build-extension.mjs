import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { validateExtensionDir, validateExtensionZip } from './validate-extension.mjs';
import { sha256File } from './zip-utils.mjs';

function runNodeScript(scriptPath, args = []) {
  execFileSync(process.execPath, [scriptPath, ...args], {
    stdio: 'inherit',
    shell: false,
  });
}

function getGitSha() {
  if (process.env.GITHUB_SHA && /^[0-9a-f]{40}$/i.test(process.env.GITHUB_SHA)) {
    return process.env.GITHUB_SHA;
  }
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      shell: false,
    }).trim();
  } catch {
    return 'unknown';
  }
}

/**
 * Cleanly build, package, validate, checksum, and generate a release packet for Chrome MV3.
 * Uses process.execPath directly (shell: false) for safe cross-platform execution.
 */
export function buildProductionExtension({ rootDir = process.cwd() } = {}) {
  const pkg = JSON.parse(readFileSync(resolve(rootDir, 'package.json'), 'utf8'));
  const outputDir = resolve(rootDir, '.output');
  const chromeDir = resolve(outputDir, 'chrome-mv3');
  const zipFileName = `${pkg.name}-${pkg.version}-chrome.zip`;
  const zipPath = resolve(outputDir, zipFileName);
  const shaPath = `${zipPath}.sha256`;
  const releaseManifestPath = resolve(outputDir, 'cws-release-manifest.json');

  const tsxCli = resolve(rootDir, 'node_modules', 'tsx', 'dist', 'cli.mjs');
  const wxtCli = resolve(rootDir, 'node_modules', 'wxt', 'bin', 'wxt.mjs');
  const buildRulesetsScript = resolve(rootDir, 'scripts', 'build-rulesets.ts');

  if (!existsSync(tsxCli) || !existsSync(wxtCli)) {
    throw new Error('Dependencies not installed. Run "npm ci" before building.');
  }

  // Clean previous Chrome build dir so Chrome-generated _metadata/ never leaks into packaging
  if (existsSync(chromeDir)) {
    rmSync(chromeDir, { recursive: true, force: true });
  }
  if (existsSync(zipPath)) {
    rmSync(zipPath, { force: true });
  }
  mkdirSync(outputDir, { recursive: true });

  console.log('1/4 Compiling static DNR rulesets and cosmetic indices...');
  runNodeScript(tsxCli, [buildRulesetsScript]);

  console.log('2/4 Building production Chrome MV3 bundle...');
  runNodeScript(wxtCli, ['build']);

  console.log('3/4 Packaging production ZIP archive...');
  runNodeScript(wxtCli, ['zip']);

  if (!existsSync(zipPath)) {
    throw new Error(`Expected production ZIP was not generated: ${zipPath}`);
  }

  console.log('4/4 Validating unpacked build and production ZIP...');
  const dirResult = validateExtensionDir(chromeDir, {
    expectedVersion: pkg.version,
    checkRuntimeAssets: true,
    rootDir,
  });
  for (const w of dirResult.warnings) console.warn(`WARN [dir]: ${w}`);
  for (const e of dirResult.errors) console.error(`ERROR [dir]: ${e}`);

  const zipResult = validateExtensionZip(zipPath, {
    expectedVersion: pkg.version,
    checkRuntimeAssets: true,
    rootDir,
  });
  for (const w of zipResult.warnings) console.warn(`WARN [zip]: ${w}`);
  for (const e of zipResult.errors) console.error(`ERROR [zip]: ${e}`);

  if (!dirResult.ok || !zipResult.ok) {
    throw new Error('Extension validation failed. Refusing to finalize release artifacts.');
  }

  const sha256 = sha256File(zipPath);
  const zipSizeBytes = statSync(zipPath).size;
  writeFileSync(shaPath, `${sha256}  ${zipFileName}\n`, 'utf8');

  const releaseManifest = {
    schemaVersion: 1,
    packageName: pkg.name,
    extensionName: zipResult.manifest.name,
    version: zipResult.manifest.version,
    manifestVersion: zipResult.manifest.manifest_version,
    minimumChromeVersion: zipResult.manifest.minimum_chrome_version ?? null,
    zipFile: zipFileName,
    zipSizeBytes,
    sha256,
    entryCount: zipResult.entryCount,
    enabledStaticRules: zipResult.enabledStaticRules,
    rulesetCounts: zipResult.rulesetCounts,
    permissions: zipResult.manifest.permissions ?? [],
    hostPermissions: zipResult.manifest.host_permissions ?? [],
    gitSha: getGitSha(),
    builtAt: new Date().toISOString(),
    cwsChecklist: [
      'Confirm Chrome Web Store item ID matches the existing published extension (do not create a new item).',
      'Verify permission justifications in STORE_SUBMISSION.md still match manifest.json.',
      'Confirm Privacy Practices disclosures match PRIVACY.md (no remote executable code).',
      'Upload the versioned ZIP or approve the gated chrome-web-store GitHub Environment deployment.',
    ],
  };

  writeFileSync(releaseManifestPath, `${JSON.stringify(releaseManifest, null, 2)}\n`, 'utf8');

  console.log(`\nBuild succeeded!`);
  console.log(`  ZIP:      ${zipPath}`);
  console.log(`  Size:     ${(zipSizeBytes / (1024 * 1024)).toFixed(2)} MiB (${zipResult.entryCount} files)`);
  console.log(`  SHA-256:  ${sha256}`);
  console.log(`  Metadata: ${releaseManifestPath}`);

  return releaseManifest;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  buildProductionExtension();
}
