export interface ManifestValidationResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
  referencedFiles: Array<{ path: string; field: string }>;
  referencedGlobs: Array<{ pattern: string; field: string }>;
  iconExpectations: Array<{ path: string; size: number; field: string }>;
  staticRulesets: Array<{ id: string; enabled: boolean; path: string }>;
}
export interface DnrValidationResult {
  ok: boolean;
  ruleCount: number;
  errors: string[];
}
export interface ZipValidationResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
  manifest: Record<string, unknown> | null;
  rulesetCounts: Record<string, { count: number; enabled: boolean }>;
  enabledStaticRules?: number;
  sizeBytes: number;
  entryCount: number;
}
export function isValidChromeVersion(version: unknown): boolean;
export function isValidHostPattern(pattern: unknown): boolean;
export function validateManifestObject(
  manifest: unknown,
  options?: { expectedVersion?: string }
): ManifestValidationResult;
export function validateDnrRulesetBuffer(rawJson: Buffer, rulesetId: string): DnrValidationResult;
export function validateExtensionZip(
  zipPath: string,
  options?: {
    expectedVersion?: string;
    maxSizeBytes?: number;
    checkRuntimeAssets?: boolean;
    rootDir?: string;
  }
): ZipValidationResult;
