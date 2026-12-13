import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { run } from "../src/cli.ts";

let dir: string;
let out: string[];
let err: string[];

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "r8-semver-sort-"));
  out = [];
  err = [];
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const sort = (args: string[], input = "") =>
  run(["sort", ...args], { input, out: (line) => out.push(line), err: (line) => err.push(line) });

test("sorts prerelease identifiers ahead of the release", async () => {
  const input = [
    "1.0.0",
    "1.0.0-rc.1",
    "1.0.0-beta.11",
    "1.0.0-beta.2",
    "1.0.0-beta",
    "1.0.0-alpha.beta",
    "1.0.0-alpha.1",
    "1.0.0-alpha",
    "1.0.0-alpha+zzz",
  ].join("\n");
  assert.equal(await sort([], input), 0);
  assert.deepEqual(out, [
    "1.0.0-alpha",
    "1.0.0-alpha+zzz",
    "1.0.0-alpha.1",
    "1.0.0-alpha.beta",
    "1.0.0-beta",
    "1.0.0-beta.2",
    "1.0.0-beta.11",
    "1.0.0-rc.1",
    "1.0.0",
  ]);
});

test("build metadata breaks ties in ASCII order and never outranks precedence", async () => {
  const input = [
    "1.0.0+9",
    "1.0.0+10",
    "1.0.0+build.1",
    "1.0.0+build",
    "1.0.0",
    "1.0.0-10",
    "1.0.0-9",
    "1.0.0-alpha+zzz",
    "2.0.0+0",
    "v1.0.0+aaa",
  ].join("\n");
  assert.equal(await sort(["--reverse"], `\n${input}\n`), 0);
  assert.deepEqual(out, [
    "2.0.0+0",
    "1.0.0+build.1",
    "1.0.0+build",
    "v1.0.0+aaa",
    "1.0.0+9",
    "1.0.0+10",
    "1.0.0",
    "1.0.0-alpha+zzz",
    "1.0.0-10",
    "1.0.0-9",
  ]);
});

test("--unique drops versions with the same precedence and build", async () => {
  const input = ["1.2.3", "v1.2.3", "1.2.3", "1.2.3+build", "1.2.3+build", "1.2.4"].join("\n");
  assert.equal(await sort(["--unique"], input), 0);
  assert.deepEqual(out, ["1.2.3", "1.2.3+build", "1.2.4"]);

  out = [];
  assert.equal(await sort(["--unique", "--reverse"], input), 0);
  assert.deepEqual(out, ["1.2.4", "1.2.3+build", "1.2.3"]);
});

test("reads a file and ignores blank lines", async () => {
  const file = join(dir, "versions.txt");
  await writeFile(file, "2.0.0\r\n\r\n1.0.0 \r\n  v1.1.0\r\n");
  assert.equal(await sort([file]), 0);
  assert.deepEqual(out, ["1.0.0", "v1.1.0", "2.0.0"]);
  assert.deepEqual(err, []);
});

test("an invalid version or missing file fails before printing", async () => {
  assert.equal(await sort([], "1.0.0\nnope\n2.0.0\n"), 2);
  assert.match(err[0], /invalid semver: nope/);
  assert.deepEqual(out, []);

  err = [];
  assert.equal(await sort([join(dir, "missing.txt")]), 2);
  assert.match(err[0], /cannot read/);

  err = [];
  assert.equal(await sort(["--nope"]), 2);
  assert.match(err[0], /unknown option --nope/);

  err = [];
  assert.equal(await sort(["a.txt", "b.txt"]), 2);
  assert.match(err[0], /expected at most one file/);
});

test("reads stdin when the file is omitted or is -", async () => {
  const cli = join(import.meta.dirname, "../src/cli.ts");
  const result = await runCli(cli, ["sort", "--unique", "-"], "1.0.0+b\n1.0.0+a\n1.0.0+a\n1.0.0-rc.1\n");
  assert.equal(result.code, 0);
  assert.equal(result.stderr, "");
  assert.equal(result.stdout, ["1.0.0-rc.1", "1.0.0+a", "1.0.0+b"].join("\n") + "\n");
});

function runCli(cli: string, args: string[], input: string): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cli, ...args], { stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("error", reject);
    child.on("close", (code) => resolve({ code: code ?? 1, stdout, stderr }));
    child.stdin.end(input);
  });
}
