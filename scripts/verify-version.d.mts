export interface VerifyVersionResult {
  ok: boolean;
  version: string | null;
  errors: string[];
  warnings: string[];
}
export function verifyReleaseVersion(params: {
  tag: string;
  packageVersion: string;
  manifestVersion: string;
  appConfigFallbackVersion?: string;
}): VerifyVersionResult;
