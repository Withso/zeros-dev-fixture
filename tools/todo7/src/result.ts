export interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
}

export interface RunOptions {
  /** Local calendar day used by --overdue and stats, as YYYY-MM-DD. Defaults to today. */
  today?: string;
  /** Extra ids, tags, due dates, timestamps, and the store path. */
  verbose?: boolean;
}

export function ok(stdout: string): RunResult {
  return { code: 0, stdout, stderr: "" };
}

export function fail(stderr: string, code = 1): RunResult {
  return { code, stdout: "", stderr };
}
