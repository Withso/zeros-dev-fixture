export interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
}

export interface RunOptions {
  /** Local calendar day used by --overdue, as YYYY-MM-DD. Defaults to today. */
  today?: string;
}

export function ok(stdout: string): RunResult {
  return { code: 0, stdout, stderr: "" };
}

export function fail(stderr: string, code = 1): RunResult {
  return { code, stdout: "", stderr };
}
