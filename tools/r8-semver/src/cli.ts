import { findViolations, formatViolation } from "./check.ts";

const USAGE = `Usage: r8-semver check <dir> <range>

Report package.json dependency declarations under <dir> that violate <range>.
Scans nested package.json files, skipping node_modules and .git.
Checks dependencies, devDependencies, optionalDependencies, and peerDependencies.

A declaration violates the range when a version it accepts falls outside
the range. Git, file, link, and tag specs are violations too.

Exit status is 0 when nothing violates, 1 when something does, and 2
when the arguments, the range, or a package.json cannot be read.`;

export interface RunOptions {
  out?: (line: string) => void;
  err?: (line: string) => void;
}

export async function run(argv: string[], opts: RunOptions = {}): Promise<number> {
  const out = opts.out ?? console.log;
  const err = opts.err ?? console.error;
  const [command, ...args] = argv;

  if (command === undefined || command === "help" || command === "--help" || command === "-h") {
    out(USAGE);
    return 0;
  }
  if (command !== "check") {
    err(`Unknown command: ${command}\n\n${USAGE}`);
    return 2;
  }
  if (args.length !== 2) {
    err(`check: expected <dir> <range>\n\n${USAGE}`);
    return 2;
  }

  const [dir, range] = args;
  try {
    const violations = await findViolations(dir, range);
    if (violations.length === 0) {
      out(`No dependencies violate ${range}.`);
      return 0;
    }
    for (const violation of violations) out(formatViolation(violation, range));
    return 1;
  } catch (error) {
    err(error instanceof Error ? error.message : String(error));
    return 2;
  }
}

if (import.meta.main) {
  process.exitCode = await run(process.argv.slice(2), {});
}
