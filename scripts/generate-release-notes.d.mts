export interface ReleaseManifestSummary {
  zipFile: string;
  zipSizeBytes: number;
  sha256: string;
  gitSha: string;
  version: string;
  manifestVersion: number;
  minimumChromeVersion: string | null;
  entryCount: number;
  enabledStaticRules: number;
  permissions: string[];
  rulesetCounts: Record<string, { count: number; enabled: boolean }>;
  cwsChecklist: string[];
}
export function buildReleaseNotesMarkdown(
  releaseManifest: ReleaseManifestSummary,
  tag: string
): string;
