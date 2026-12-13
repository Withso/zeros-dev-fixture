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

test("digits rotate decimal digits with the letter shift", async () => {
  const result = await runCli(["--digits", "Agent", "007!"]);
  assert.equal(result.code, 0);
  assert.equal(result.stderr, "");
  assert.equal(result.stdout, "Ntrag 330!\n");

  const short = await runCli(["-D", "09"]);
  assert.equal(short.code, 0);
  assert.equal(short.stdout, "32\n");
});

test("digits decode undoes a shift past one full turn", async () => {
  const encoded = await runCli(["--digits", "--shift", "27", "a0"]);
  assert.equal(encoded.code, 0);
  assert.equal(encoded.stderr, "");
  assert.equal(encoded.stdout, "b7\n");

  const decoded = await runCli(["--digits", "--decode", "--shift", "27"], encoded.stdout);
  assert.equal(decoded.code, 0);
  assert.equal(decoded.stdout, "a0\n");

  const mixed = await runCli(["-D", "--shift", "5", "--lower", "Code 19"]);
  assert.equal(mixed.code, 0);
  assert.equal(mixed.stdout, "htij 64\n");
});

test("digits keep stdin and file layout", async () => {
  const piped = await runCli(["--digits"], "AbZ 90\n");
  assert.equal(piped.code, 0);
  assert.equal(piped.stderr, "");
  assert.equal(piped.stdout, "NoM 23\n");

  const dir = mkdtempSync(join(tmpdir(), "wu-rot13-digits-"));
  try {
    const path = join(dir, "note.txt");
    writeFileSync(path, "Go 15.", "utf8");
    const result = await runCli(["-D", "--file", path]);
    assert.equal(result.code, 0);
    assert.equal(result.stderr, "");
    assert.equal(result.stdout, "Tb 48.");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("upper prints rotated text in uppercase", async () => {
  const result = await runCli(["--upper", "Hello,", "World!"]);
  assert.equal(result.code, 0);
  assert.equal(result.stderr, "");
  assert.equal(result.stdout, "URYYB, JBEYQ!\n");

  const short = await runCli(["-u", "Hello"]);
  assert.equal(short.code, 0);
  assert.equal(short.stdout, "URYYB\n");
});

test("upper applies after a shift, decode, and digit rotation", async () => {
  const encoded = await runCli(["-u", "--shift", "1", "Zebra", "é"]);
  assert.equal(encoded.code, 0);
  assert.equal(encoded.stderr, "");
  assert.equal(encoded.stdout, "AFCSB É\n");

  const decoded = await runCli(["--decode", "--shift", "1", "--upper"], "Afcsb é");
  assert.equal(decoded.code, 0);
  assert.equal(decoded.stdout, "ZEBRA É");

  const numerals = await runCli(["--upper", "--digits", "a9"]);
  assert.equal(numerals.code, 0);
  assert.equal(numerals.stdout, "N2\n");
});

test("upper keeps stdin and file layout and rejects --lower", async () => {
  const piped = await runCli(["-u"], "AbZ\n");
  assert.equal(piped.code, 0);
  assert.equal(piped.stderr, "");
  assert.equal(piped.stdout, "NOM\n");

  const dir = mkdtempSync(join(tmpdir(), "wu-rot13-upper-"));
  try {
    const path = join(dir, "note.txt");
    writeFileSync(path, "Go Left.", "utf8");
    const result = await runCli(["--upper", "--file", path]);
    assert.equal(result.code, 0);
    assert.equal(result.stderr, "");
    assert.equal(result.stdout, "TB YRSG.");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  const both = await runCli(["--lower", "--upper", "Hi"]);
  assert.equal(both.code, 2);
  assert.equal(both.stdout, "");
  assert.match(both.stderr, /^rot13: pass --lower or --upper, not both\n$/);
});

test("append adds to an output file instead of replacing it", async () => {
  const dir = mkdtempSync(join(tmpdir(), "wu-rot13-append-"));
  try {
    const path = join(dir, "out.txt");
    const first = await runCli(["-o", path, "Hello"]);
    assert.equal(first.code, 0);
    assert.equal(first.stderr, "");
    assert.equal(first.stdout, "");
    assert.equal(readFileSync(path, "utf8"), "Uryyb\n");

    const second = await runCli(["--append", "-o", path, "World"]);
    assert.equal(second.code, 0);
    assert.equal(second.stderr, "");
    assert.equal(second.stdout, "");
    assert.equal(readFileSync(path, "utf8"), "Uryyb\nJbeyq\n");

    const shortPath = join(dir, "short.txt");
    const created = await runCli(["-a", "-o", shortPath, "Hi"]);
    assert.equal(created.code, 0);
    assert.equal(created.stdout, "");
    assert.equal(readFileSync(shortPath, "utf8"), "Uv\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("append keeps shift, lower, and no-newline", async () => {
  const dir = mkdtempSync(join(tmpdir(), "wu-rot13-append-flags-"));
  try {
    const path = join(dir, "out.txt");
    const encoded = await runCli(["-a", "-o", path, "-n", "--shift", "1", "--lower", "Zebra"]);
    assert.equal(encoded.code, 0);
    assert.equal(encoded.stderr, "");
    assert.equal(encoded.stdout, "");
    assert.equal(readFileSync(path, "utf8"), "afcsb");

    const decoded = await runCli([
      "--append",
      "--output",
      path,
      "--no-newline",
      "--decode",
      "--shift",
      "1",
      "Afcsb",
    ]);
    assert.equal(decoded.code, 0);
    assert.equal(decoded.stdout, "");
    assert.equal(readFileSync(path, "utf8"), "afcsbZebra");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("append writes stdin exactly and rejects bad use", async () => {
  const dir = mkdtempSync(join(tmpdir(), "wu-rot13-append-stdin-"));
  try {
    const path = join(dir, "piped.txt");
    const piped = await runCli(["-a", "-o", path], "AbZ\n");
    assert.equal(piped.code, 0);
    assert.equal(piped.stderr, "");
    assert.equal(piped.stdout, "");
    assert.equal(readFileSync(path, "utf8"), "NoM\n");

    const again = await runCli(["--append", "--output", path], "x");
    assert.equal(again.code, 0);
    assert.equal(again.stdout, "");
    assert.equal(readFileSync(path, "utf8"), "NoM\nk");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  const missing = await runCli(["--append", "Hello"]);
  assert.equal(missing.code, 2);
  assert.equal(missing.stdout, "");
  assert.match(missing.stderr, /^rot13: append requires --output\n$/);

  const directory = await runCli(["-a", "-o", tmpdir(), "Hello"]);
  assert.equal(directory.code, 2);
  assert.equal(directory.stdout, "");
  assert.match(directory.stderr, /^rot13: not a file: /);
});

test("group separates letters into fixed-size groups", async () => {
  const result = await runCli(["--group", "5", "HelloWorld"]);
  assert.equal(result.code, 0);
  assert.equal(result.stderr, "");
  assert.equal(result.stdout, "Uryyb Jbeyq\n");

  const punctuated = await runCli(["-g", "5", "Hello, World!"]);
  assert.equal(punctuated.code, 0);
  assert.equal(punctuated.stdout, "Uryyb , Jbeyq !\n");
});

test("group runs after shift, upper, and digit rotation", async () => {
  const words = await runCli(["--group", "3", "--shift", "1", "--upper", "abc xyz"]);
  assert.equal(words.code, 0);
  assert.equal(words.stderr, "");
  assert.equal(words.stdout, "BCD YZA\n");

  const numerals = await runCli(["-g", "2", "--digits", "ab1c"]);
  assert.equal(numerals.code, 0);
  assert.equal(numerals.stdout, "no 4p\n");
});

test("group keeps stdin and file layout and rejects a bad size", async () => {
  const piped = await runCli(["-g", "2"], "AbZ\n");
  assert.equal(piped.code, 0);
  assert.equal(piped.stderr, "");
  assert.equal(piped.stdout, "No M\n");

  const dir = mkdtempSync(join(tmpdir(), "wu-rot13-group-"));
  try {
    const path = join(dir, "note.txt");
    writeFileSync(path, "Go left.", "utf8");
    const result = await runCli(["--group", "2", "--file", path]);
    assert.equal(result.code, 0);
    assert.equal(result.stderr, "");
    assert.equal(result.stdout, "Tb yr sg .");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  const missing = await runCli(["--group"]);
  assert.equal(missing.code, 2);
  assert.equal(missing.stdout, "");
  assert.match(missing.stderr, /^rot13: group requires a positive integer\n$/);

  const zero = await runCli(["-g", "0", "Hi"]);
  assert.equal(zero.code, 2);
  assert.equal(zero.stdout, "");
  assert.match(zero.stderr, /^rot13: group must be a positive integer\n$/);
});

test("reverse flips rotated text and keeps the trailing newline", async () => {
  const result = await runCli(["--reverse", "Hello,", "World!"]);
  assert.equal(result.code, 0);
  assert.equal(result.stderr, "");
  assert.equal(result.stdout, "!qyebJ ,byyrU\n");

  const short = await runCli(["-r", "-n", "Hi"]);
  assert.equal(short.code, 0);
  assert.equal(short.stdout, "vU");
});

test("reverse runs after shift and group and undoes itself", async () => {
  const grouped = await runCli(["--reverse", "--group", "5", "--shift", "1", "--upper", "abcxyz"]);
  assert.equal(grouped.code, 0);
  assert.equal(grouped.stderr, "");
  assert.equal(grouped.stdout, "A ZYDCB\n");

  const phrase = "Why?";
  const once = await runCli(["--reverse", phrase]);
  assert.equal(once.code, 0);
  assert.equal(once.stdout, "?luJ\n");
  const twice = await runCli(["-r"], once.stdout);
  assert.equal(twice.code, 0);
  assert.equal(twice.stdout, `${phrase}\n`);
});

test("reverse keeps stdin newlines and does not add one to a file", async () => {
  const piped = await runCli(["-r"], "AbZ\n");
  assert.equal(piped.code, 0);
  assert.equal(piped.stderr, "");
  assert.equal(piped.stdout, "MoN\n");

  const dir = mkdtempSync(join(tmpdir(), "wu-rot13-reverse-"));
  try {
    const path = join(dir, "note.txt");
    writeFileSync(path, "Go left.", "utf8");
    const result = await runCli(["--reverse", "--file", path]);
    assert.equal(result.code, 0);
    assert.equal(result.stderr, "");
    assert.equal(result.stdout, ".gsry bT");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("strip drops punctuation, spaces, and digits", async () => {
  const result = await runCli(["--strip", "Hello,", "World!", "123"]);
  assert.equal(result.code, 0);
  assert.equal(result.stderr, "");
  assert.equal(result.stdout, "UryybJbeyq\n");

  const short = await runCli(["-x", "Hi!"]);
  assert.equal(short.code, 0);
  assert.equal(short.stdout, "Uv\n");
});

test("strip runs before grouping and keeps rotated digits", async () => {
  const numerals = await runCli(["--strip", "--digits", "--shift", "1", "--upper", "a1!"]);
  assert.equal(numerals.code, 0);
  assert.equal(numerals.stderr, "");
  assert.equal(numerals.stdout, "B2\n");

  const grouped = await runCli(["-x", "--group", "3", "HelloWorld"]);
  assert.equal(grouped.code, 0);
  assert.equal(grouped.stdout, "Ury ybJ bey q\n");
});

test("strip leaves stdin and files without an added newline", async () => {
  const piped = await runCli(["-x"], "AbZ!\n");
  assert.equal(piped.code, 0);
  assert.equal(piped.stderr, "");
  assert.equal(piped.stdout, "NoM");

  const dir = mkdtempSync(join(tmpdir(), "wu-rot13-strip-"));
  try {
    const path = join(dir, "note.txt");
    writeFileSync(path, "Go left.", "utf8");
    const result = await runCli(["--strip", "--file", path]);
    assert.equal(result.code, 0);
    assert.equal(result.stderr, "");
    assert.equal(result.stdout, "Tbyrsg");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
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
