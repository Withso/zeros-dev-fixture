import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../rot13.js", import.meta.url));

function runCli(args, input) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cli, ...args]);
    const out = [];
    const err = [];
    let settled = false;

    const finish = (result) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    child.stdout.on("data", (chunk) => out.push(chunk));
    child.stderr.on("data", (chunk) => err.push(chunk));
    child.on("error", (error) => {
      if (!settled) {
        settled = true;
        reject(error);
      }
    });
    child.on("close", (code) => {
      finish({
        code,
        stdout: Buffer.concat(out).toString("utf8"),
        stderr: Buffer.concat(err).toString("utf8"),
      });
    });
    child.stdin.on("error", (error) => {
      if (error.code !== "EPIPE" && !settled) {
        settled = true;
        reject(error);
      }
    });

    if (input === undefined) child.stdin.end();
    else child.stdin.end(input);
  });
}

test("rot13 encodes text arguments joined by spaces", async () => {
  const result = await runCli(["Hello,", "World!"]);
  assert.equal(result.code, 0);
  assert.equal(result.stderr, "");
  assert.equal(result.stdout, "Uryyb, Jbeyq!\n");

  const dashed = await runCli(["--", "--shift"]);
  assert.equal(dashed.code, 0);
  assert.equal(dashed.stdout, "--fuvsg\n");
});

test("rot13 is its own inverse", async () => {
  const phrase = "Why did the chicken cross the road?";
  const once = await runCli([phrase]);
  assert.equal(once.code, 0);
  assert.equal(once.stderr, "");
  const twice = await runCli([], once.stdout);
  assert.equal(twice.code, 0);
  assert.equal(twice.stdout, `${phrase}\n`);
});

test("preserves case, digits, punctuation, and non-latin letters", async () => {
  const result = await runCli(["Hello, World! 123 — café"]);
  assert.equal(result.code, 0);
  assert.equal(result.stderr, "");
  assert.equal(result.stdout, "Uryyb, Jbeyq! 123 — pnsé\n");
});

test("caesar shift wraps around the alphabet", async () => {
  const forward = await runCli(["-s", "1", "Zebra 123!"]);
  assert.equal(forward.code, 0);
  assert.equal(forward.stderr, "");
  assert.equal(forward.stdout, "Afcsb 123!\n");

  const backward = await runCli(["--shift", "-1"], forward.stdout);
  assert.equal(backward.code, 0);
  assert.equal(backward.stdout, "Zebra 123!\n");

  const fullTurns = await runCli(["--shift", "27", "Zebra 123!"]);
  assert.equal(fullTurns.code, 0);
  assert.equal(fullTurns.stdout, "Afcsb 123!\n");
});

test("decode applies the inverse caesar shift", async () => {
  const plain = "Attack at dawn";
  const encoded = await runCli(["--shift", "5", plain]);
  assert.equal(encoded.code, 0);
  assert.equal(encoded.stdout, "Fyyfhp fy ifbs\n");

  const decoded = await runCli(["--decode", "--shift", "5"], encoded.stdout);
  assert.equal(decoded.code, 0);
  assert.equal(decoded.stderr, "");
  assert.equal(decoded.stdout, `${plain}\n`);
});

test("reads stdin without adding a newline", async () => {
  const result = await runCli([], "abz ABZ");
  assert.equal(result.code, 0);
  assert.equal(result.stderr, "");
  assert.equal(result.stdout, "nom NOM");
});

test("reads a UTF-8 file exactly", async () => {
  const dir = mkdtempSync(join(tmpdir(), "wu-rot13-"));
  try {
    const path = join(dir, "note.txt");
    writeFileSync(path, "Go left.\nThen right.", "utf8");
    const result = await runCli(["--file", path]);
    assert.equal(result.code, 0);
    assert.equal(result.stderr, "");
    assert.equal(result.stdout, "Tb yrsg.\nGura evtug.");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("lower prints rotated text in lowercase", async () => {
  const result = await runCli(["--lower", "Hello,", "World!"]);
  assert.equal(result.code, 0);
  assert.equal(result.stderr, "");
  assert.equal(result.stdout, "uryyb, jbeyq!\n");

  const short = await runCli(["-l", "Hello"]);
  assert.equal(short.code, 0);
  assert.equal(short.stdout, "uryyb\n");
});

test("lower applies after a caesar shift or decode", async () => {
  const encoded = await runCli(["-l", "--shift", "1", "Zebra", "É"]);
  assert.equal(encoded.code, 0);
  assert.equal(encoded.stderr, "");
  assert.equal(encoded.stdout, "afcsb é\n");

  const decoded = await runCli(["--decode", "--shift", "1", "--lower"], "Afcsb É");
  assert.equal(decoded.code, 0);
  assert.equal(decoded.stderr, "");
  assert.equal(decoded.stdout, "zebra é");
});

test("lower keeps stdin and file layout", async () => {
  const piped = await runCli(["-l"], "AbZ\n");
  assert.equal(piped.code, 0);
  assert.equal(piped.stderr, "");
  assert.equal(piped.stdout, "nom\n");

  const dir = mkdtempSync(join(tmpdir(), "wu-rot13-lower-"));
  try {
    const path = join(dir, "note.txt");
    writeFileSync(path, "Go Left.", "utf8");
    const result = await runCli(["--lower", "--file", path]);
    assert.equal(result.code, 0);
    assert.equal(result.stderr, "");
    assert.equal(result.stdout, "tb yrsg.");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("no-newline omits the trailing newline on text arguments", async () => {
  const result = await runCli(["--no-newline", "Hello,", "World!"]);
  assert.equal(result.code, 0);
  assert.equal(result.stderr, "");
  assert.equal(result.stdout, "Uryyb, Jbeyq!");

  const short = await runCli(["-n", "Hello"]);
  assert.equal(short.code, 0);
  assert.equal(short.stdout, "Uryyb");
});

test("no-newline still applies shift, decode, and lower", async () => {
  const encoded = await runCli(["-n", "--shift", "1", "--lower", "Zebra"]);
  assert.equal(encoded.code, 0);
  assert.equal(encoded.stderr, "");
  assert.equal(encoded.stdout, "afcsb");

  const decoded = await runCli(["--no-newline", "--decode", "--shift", "5", "Fyyfhp fy ifbs"]);
  assert.equal(decoded.code, 0);
  assert.equal(decoded.stdout, "Attack at dawn");
});

test("no-newline leaves stdin and file bytes unchanged", async () => {
  const piped = await runCli(["-n"], "AbZ\n");
  assert.equal(piped.code, 0);
  assert.equal(piped.stderr, "");
  assert.equal(piped.stdout, "NoM\n");

  const dir = mkdtempSync(join(tmpdir(), "wu-rot13-nonewline-"));
  try {
    const path = join(dir, "note.txt");
    writeFileSync(path, "Go left.", "utf8");
    const result = await runCli(["--no-newline", "--file", path]);
    assert.equal(result.code, 0);
    assert.equal(result.stderr, "");
    assert.equal(result.stdout, "Tb yrsg.");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("output writes rotated text arguments to a file", async () => {
  const dir = mkdtempSync(join(tmpdir(), "wu-rot13-output-"));
  try {
    const path = join(dir, "out.txt");
    const result = await runCli(["--output", path, "Hello,", "World!"]);
    assert.equal(result.code, 0);
    assert.equal(result.stderr, "");
    assert.equal(result.stdout, "");
    assert.equal(readFileSync(path, "utf8"), "Uryyb, Jbeyq!\n");

    const shortPath = join(dir, "short.txt");
    const short = await runCli(["-o", shortPath, "Hello"]);
    assert.equal(short.code, 0);
    assert.equal(short.stdout, "");
    assert.equal(readFileSync(shortPath, "utf8"), "Uryyb\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("output keeps shift, decode, lower, and no-newline", async () => {
  const dir = mkdtempSync(join(tmpdir(), "wu-rot13-output-flags-"));
  try {
    const encodedPath = join(dir, "encoded.txt");
    const encoded = await runCli(["-o", encodedPath, "-n", "--shift", "1", "--lower", "Zebra"]);
    assert.equal(encoded.code, 0);
    assert.equal(encoded.stderr, "");
    assert.equal(encoded.stdout, "");
    assert.equal(readFileSync(encodedPath, "utf8"), "afcsb");

    const decodedPath = join(dir, "decoded.txt");
    const decoded = await runCli([
      "--output",
      decodedPath,
      "--decode",
      "--shift",
      "5",
      "Fyyfhp fy ifbs",
    ]);
    assert.equal(decoded.code, 0);
    assert.equal(decoded.stdout, "");
    assert.equal(readFileSync(decodedPath, "utf8"), "Attack at dawn\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("output writes stdin exactly and rejects bad paths", async () => {
  const dir = mkdtempSync(join(tmpdir(), "wu-rot13-output-stdin-"));
  try {
    const path = join(dir, "piped.txt");
    const piped = await runCli(["--output", path], "AbZ\n");
    assert.equal(piped.code, 0);
    assert.equal(piped.stderr, "");
    assert.equal(piped.stdout, "");
    assert.equal(readFileSync(path, "utf8"), "NoM\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  const missing = await runCli(["--output"]);
  assert.equal(missing.code, 2);
  assert.equal(missing.stdout, "");
  assert.match(missing.stderr, /^rot13: output requires a path\n$/);

  const directory = await runCli(["-o", tmpdir(), "Hello"]);
  assert.equal(directory.code, 2);
  assert.equal(directory.stdout, "");
  assert.match(directory.stderr, /^rot13: not a file: /);
});

test("reports usage errors on stderr and exits 2", async () => {
  const badShift = await runCli(["--shift", "3.5", "hi"]);
  assert.equal(badShift.code, 2);
  assert.equal(badShift.stdout, "");
  assert.match(badShift.stderr, /^rot13: shift must be an integer\n$/);

  const unknown = await runCli(["--nope"]);
  assert.equal(unknown.code, 2);
  assert.equal(unknown.stdout, "");
  assert.match(unknown.stderr, /^rot13: unknown option: --nope\n$/);

  const missingFlag = await runCli(["-f"]);
  assert.equal(missingFlag.code, 2);
  assert.equal(missingFlag.stdout, "");
  assert.match(missingFlag.stderr, /^rot13: file requires a path\n$/);

  const absent = join(tmpdir(), `wu-rot13-missing-${process.pid}`);
  const missingFile = await runCli(["-f", absent]);
  assert.equal(missingFile.code, 2);
  assert.equal(missingFile.stdout, "");
  assert.match(missingFile.stderr, /^rot13: no such file: /);

  const directory = await runCli(["--file", tmpdir()]);
  assert.equal(directory.code, 2);
  assert.equal(directory.stdout, "");
  assert.match(directory.stderr, /^rot13: not a file: /);
});
