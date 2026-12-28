export interface CwsOperationResult {
  ok: boolean;
  mode: string;
  dryRun?: boolean;
  published?: boolean;
  uploadState?: string;
  authConfigured?: boolean;
  validateOnly?: boolean;
}
export function redactSecrets(message: string, secrets?: string[]): string;
export function validateItemId(itemId: string): string;
export function executeCwsOperation(params: {
  mode?: string;
  zipPath?: string;
  expectedVersion?: string;
  expectedSha256?: string;
  deployPercentage?: number | string;
  targetCrxVersion?: string;
  newVersion?: string;
  rollbackReason?: string;
  validateOnly?: boolean;
  confirm?: boolean;
  env?: Record<string, string | undefined>;
  fetchImpl?: (url: string, init?: RequestInit) => Promise<Response>;
  sleepImpl?: (ms: number) => Promise<void>;
  log?: (...args: unknown[]) => void;
}): Promise<CwsOperationResult>;
