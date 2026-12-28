export interface LintResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
  checkedFiles: number;
}
export function runLint(options?: { rootDir?: string }): LintResult;
