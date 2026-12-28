import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * Generate release notes markdown with checksum and Chrome Web Store submission checklist.
 */
export function buildReleaseNotesMarkdown(releaseManifest, tag) {
  const permissions = (releaseManifest.permissions ?? []).map((p) => `\`${p}\``).join(', ') || 'None';
  const rulesetLines = Object.entries(releaseManifest.rulesetCounts ?? {})
    .map(
      ([id, info]) =>
        `- \`${id}\`: ${info.count.toLocaleString('en-US')} rules (${info.enabled ? 'enabled by default' : 'optional / disabled by default'})`
    )
    .join('\n');

  const checklistLines = (releaseManifest.cwsChecklist ?? [])
    .map((item) => `- [ ] ${item}`)
    .join('\n');

  return `## Release ${tag}

Verified Manifest V3 production package built and tested by GitHub Actions.

### Artifact Integrity
- **ZIP archive:** \`${releaseManifest.zipFile}\` (${(releaseManifest.zipSizeBytes / (1024 * 1024)).toFixed(2)} MiB, ${releaseManifest.entryCount} files)
- **SHA-256:** \`${releaseManifest.sha256}\`
- **Commit:** \`${releaseManifest.gitSha}\`
- **Manifest Version:** \`${releaseManifest.version}\` (MV${releaseManifest.manifestVersion}, min Chrome ${releaseManifest.minimumChromeVersion ?? 'default'})

Verify checksum locally:
\`\`\`bash
sha256sum -c ${releaseManifest.zipFile}.sha256
\`\`\`

### Permissions & Static Rulesets
- **Permissions:** ${permissions}
- **Enabled static DNR rules:** ${releaseManifest.enabledStaticRules.toLocaleString('en-US')} / 30,000 guaranteed minimum

${rulesetLines}

### Chrome Web Store Submission Checklist
${checklistLines}

See [STORE_SUBMISSION.md](https://github.com/devaraj22/adfree/blob/${tag}/STORE_SUBMISSION.md) and [docs/RELEASE.md](https://github.com/devaraj22/adfree/blob/${tag}/docs/RELEASE.md) for full submission and rollback instructions.
`;
}

function main() {
  const tag = process.env.RELEASE_TAG || process.argv[2];
  const manifestPath = resolve(process.cwd(), '.output', 'cws-release-manifest.json');
  const outPath = resolve(process.cwd(), '.output', 'RELEASE_NOTES.md');
  if (!tag) {
    throw new Error('RELEASE_TAG is required.');
  }
  const releaseManifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const markdown = buildReleaseNotesMarkdown(releaseManifest, tag);
  writeFileSync(outPath, markdown, 'utf8');
  console.log(`Generated release notes -> ${outPath}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main();
}
