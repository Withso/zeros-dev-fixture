import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { toBase, fromBase, convertBase, bases, Rational, CalcError } from "./calc.mjs";
import * as direct from "./bases.mjs";
import { createSession } from "./repl.mjs";

const REPL = fileURLToPath(new URL("./repl.mjs", import.meta.url));
const r = (n, d = 1n) => new Rational(BigInt(n), BigInt(d));
const exact = (text, base) => String(fromBase(text, base, { exact: true }));

test("the facade re-exports the bases module", () => {
  assert.equal(toBase, direct.toBase);
  assert.equal(bases.expansion, direct.expansion);
  assert.equal(convertBase, direct.convertBase);
});

test("toBase writes integers in bases 2 to 36", () => {
  assert.equal(toBase(255, 16), "ff");
  assert.equal(toBase(255, 2), "11111111");
  assert.equal(toBase(255, 8), "377");
  assert.equal(toBase(35, 36), "z");
  assert.equal(toBase(36, 36), "10");
  assert.equal(toBase(1234), "1234");
  assert.equal(toBase(0, 2), "0");
  assert.equal(toBase(-255, 16), "-ff");
  assert.equal(toBase(10n, 3), "101");
});

test("toBase is exact for integers beyond 2^53", () => {
  assert.equal(toBase(2n ** 100n, 16), "1" + "0".repeat(25));
  assert.equal(toBase(2n ** 100n, 2), "1" + "0".repeat(100));
  assert.equal(toBase(2n ** 100n, 36), "3ewfdnca0n6ld1ggvfgg");
  assert.equal(toBase(1e21, 10), "1000000000000000000000");
  assert.equal(toBase(2 ** 60, 2), "1" + "0".repeat(60));
});

test("fractions with a finite expansion end", () => {
  assert.equal(toBase(0.5, 2), "0.1");
  assert.equal(toBase(0.75, 2), "0.11");
  assert.equal(toBase(2.5, 2), "10.1");
  assert.equal(toBase(-0.5, 2), "-0.1");
  assert.equal(toBase(r(1, 8), 2), "0.001");
  assert.equal(toBase(r(1, 4), 10), "0.25");
  assert.equal(toBase(255.5, 16), "ff.8");
});

test("repeating expansions put the repeating block in parentheses", () => {
  assert.equal(toBase(r(1, 3)), "0.(3)");
  assert.equal(toBase(r(1, 6)), "0.1(6)");
  assert.equal(toBase(r(1, 7)), "0.(142857)");
  assert.equal(toBase(r(-1, 3), 3), "-0.1");
  assert.equal(toBase(r(1, 3), 2), "0.(01)");
  assert.equal(toBase(r(2, 3), 2), "0.(10)");
  assert.equal(toBase(r(1, 12)), "0.08(3)");
  assert.equal(toBase(r(22, 7)), "3.(142857)");
  assert.equal(toBase(0.1, 2), "0.0(0011)");
});

test("a Number is read as its shortest decimal, so 0.1 is 1/10", () => {
  assert.equal(toBase(0.1), "0.1");
  assert.equal(toBase(0.1 + 0.2), "0.30000000000000004");
  assert.equal(toBase(0.2, 5), "0.1");
});

test("long expansions are cut at maxDigits and marked with ...", () => {
  assert.equal(toBase(r(1, 1013), 10, { maxDigits: 8 }), "0.00098716...");
  assert.equal(toBase(r(1, 1013), 10, { maxDigits: 8 }).length, "0.00098716...".length);
  assert.equal(toBase(r(1, 3), 10, { maxDigits: 1 }), "0.(3)");
  assert.equal(toBase(r(1, 7), 10, { maxDigits: 3 }), "0.142...");
  assert.equal(toBase(r(1, 7), 10, { maxDigits: 6 }), "0.(142857)");
  assert.equal(toBase(r(1, 7), 10, { maxDigits: 0 }), "0....");
  assert.equal(toBase(r(1, 2), 10, { maxDigits: 1 }), "0.5");
});

test("prefix and group options", () => {
  assert.equal(toBase(255, 16, { prefix: true }), "0xff");
  assert.equal(toBase(5, 2, { prefix: true }), "0b101");
  assert.equal(toBase(8, 8, { prefix: true }), "0o10");
  assert.equal(toBase(-255, 16, { prefix: true }), "-0xff");
  assert.equal(toBase(255, 10, { prefix: true }), "255");
  assert.equal(toBase(255, 2, { group: 4 }), "1111_1111");
  assert.equal(toBase(1234567, 10, { group: 3 }), "1_234_567");
  assert.equal(toBase(123, 10, { group: 3 }), "123");
  assert.equal(toBase(1024.5, 2, { group: 4, prefix: true }), "0b100_0000_0000.1");
});

test("negative zero and tiny negatives", () => {
  assert.equal(toBase(-0), "0");
  assert.equal(toBase(0), "0");
  assert.equal(toBase(r(-1, 1000), 10), "-0.001");
  assert.equal(toBase(r(-1, 3), 10, { maxDigits: 0 }), "-0....");
});

test("fromBase reads integers, signs, prefixes, case and underscores", () => {
  assert.equal(fromBase("ff", 16), 255);
  assert.equal(fromBase("FF", 16), 255);
  assert.equal(fromBase("-0x1F", 16), -31);
  assert.equal(fromBase("+0b101", 2), 5);
  assert.equal(fromBase("0o17", 8), 15);
  assert.equal(fromBase("1111_1111", 2), 255);
  assert.equal(fromBase("z", 36), 35);
  assert.equal(fromBase("  42  "), 42);
  assert.equal(fromBase("007"), 7);
});

test("a prefix only counts in its own base", () => {
  assert.equal(fromBase("0b1", 16), 0xb1);
  assert.equal(fromBase("0b101", 2), 5);
  assert.equal(fromBase("0xff", 16), 255);
  assert.throws(() => fromBase("0xff", 10), /Invalid digit "x"/);
  assert.throws(() => fromBase("0b11", 8), /Invalid digit "b"/);
});

test("fromBase reads fractions and repeating blocks exactly", () => {
  assert.equal(fromBase("10.1", 2), 2.5);
  assert.equal(fromBase("ff.8", 16), 255.5);
  assert.equal(exact("0.(3)", 10), "1/3");
  assert.equal(exact("0.1(6)", 10), "1/6");
  assert.equal(exact("0.(142857)", 10), "1/7");
  assert.equal(exact("0.(01)", 2), "1/3");
  assert.equal(exact("0.0(0011)", 2), "1/10");
  assert.equal(exact("-0.(3)", 10), "-1/3");
  assert.equal(exact("0.(9)", 10), "1");
  assert.equal(exact("2.(0)", 10), "2");
  assert.equal(exact(".5", 10), "1/2");
  assert.equal(exact("5.", 10), "5");
});

test("fromBase returns a Rational with { exact: true } and a number otherwise", () => {
  assert.ok(fromBase("ff", 16, { exact: true }) instanceof Rational);
  assert.equal(typeof fromBase("ff", 16), "number");
  assert.equal(fromBase("0.(3)"), 1 / 3);
  assert.equal(String(fromBase("1" + "0".repeat(40), 2, { exact: true })), String(2n ** 40n));
});

test("round trips: toBase then fromBase gives back the exact value", () => {
  let state = 12345;
  const next = () => (state = (state * 1103515245 + 12345) % 2147483648);
  for (let i = 0; i < 300; i++) {
    const base = 2 + (next() % 35);
    const den = BigInt(1 + (next() % 500));
    const num = BigInt((next() % 20001) - 10000);
    const value = new Rational(num, den);
    const text = toBase(value, base, { maxDigits: 1000 });
    assert.ok(!text.includes("..."), text);
    assert.equal(String(fromBase(text, base, { exact: true })), String(value), `${value} in base ${base}: ${text}`);
  }
});

test("convertBase rewrites text between bases exactly", () => {
  assert.equal(convertBase("ff", 16, 2), "11111111");
  assert.equal(convertBase("11111111", 2, 16), "ff");
  assert.equal(convertBase("0.(1)", 2, 10), "1");
  assert.equal(convertBase("0.1", 3, 10), "0.(3)");
  assert.equal(convertBase("0.(3)", 10, 3), "0.1");
  assert.equal(convertBase("-zz", 36, 10), "-1295");
  assert.equal(convertBase("ff", 16, 2, { group: 4 }), "1111_1111");
});

test("a bad base is a CalcError", () => {
  for (const base of [1, 0, 37, -2, 2.5, NaN, "16"]) {
    assert.throws(() => toBase(5, base), (e) => e instanceof CalcError && /Base must be an integer from 2 to 36/.test(e.message), String(base));
    assert.throws(() => fromBase("5", base), CalcError, String(base));
  }
});

test("bad arguments to toBase", () => {
  assert.throws(() => toBase(NaN), CalcError);
  assert.throws(() => toBase(Infinity, 2), /non-finite/);
  assert.throws(() => toBase("5"), TypeError);
  assert.throws(() => toBase(5, 10, { group: -1 }), /group/);
  assert.throws(() => toBase(5, 10, { group: 1.5 }), /group/);
  assert.throws(() => toBase(5, 10, { maxDigits: -1 }), /maxDigits/);
  assert.throws(() => toBase(5, 10, { maxDigits: 1e9 }), /maxDigits/);
});

test("fromBase rejects malformed text", () => {
  const cases = [
    ["", 10, /Invalid number/],
    [".", 10, /Invalid number/],
    ["0x", 16, /Invalid number/],
    ["g", 16, /Invalid digit "g" for base 16/],
    ["12", 2, /Invalid digit "2" for base 2/],
    ["1.2.3", 10, /Invalid number/],
    ["1__0", 10, /Misplaced "_"/],
    ["_1", 10, /Misplaced "_"/],
    ["1_", 10, /Misplaced "_"/],
    ["0.()", 10, /Empty repeating block/],
    ["1(2)", 10, /Invalid number/],
    ["0.(3", 10, /Invalid number/],
    ["1e5", 10, /Invalid digit "e"/],
    ["--1", 10, /Invalid number/],
    ["1 2", 10, /Invalid number/],
  ];
  for (const [text, base, pattern] of cases) {
    assert.throws(() => fromBase(text, base), (e) => e instanceof CalcError && pattern.test(e.message), JSON.stringify(text));
  }
  assert.throws(() => fromBase(255), TypeError);
});

test("REPL :base, :hex, :bin, :oct and :frombase in float mode", () => {
  const session = createSession();
  assert.deepEqual(session.handle(":base 2 10").out, ["1010"]);
  assert.deepEqual(session.handle(":base 36 35 + 1").out, ["10"]);
  assert.deepEqual(session.handle(":hex 255").out, ["0xff"]);
  assert.deepEqual(session.handle(":bin 5").out, ["0b101"]);
  assert.deepEqual(session.handle(":oct 64").out, ["0o100"]);
  assert.deepEqual(session.handle(":base 2 0.1").out, ["0.0(0011)"]);
  assert.deepEqual(session.handle(":frombase 16 ff").out, ["255"]);
  assert.deepEqual(session.handle(":frombase 2 0.(01)").out, ["0.333333333333"]);
  session.handle(":set n 2^10");
  assert.deepEqual(session.handle(":hex n - 1").out, ["0x3ff"]);
});

test("REPL base commands in exact mode keep fractions exact", () => {
  const session = createSession({ exact: true });
  assert.deepEqual(session.handle(":base 3 1/3").out, ["0.1"]);
  assert.deepEqual(session.handle(":base 10 1/3").out, ["0.(3)"]);
  assert.deepEqual(session.handle(":bin 1/3").out, ["0b0.(01)"]);
  assert.deepEqual(session.handle(":frombase 10 0.(3)").out, ["1/3"]);
  assert.deepEqual(session.handle(":frombase 2 0.(01)").out, ["1/3"]);
});

test("REPL base commands report errors and usage", () => {
  const session = createSession();
  assert.match(session.handle(":base 1 5").err[0], /^error: Base must be an integer from 2 to 36/);
  assert.match(session.handle(":base 99 5").err[0], /^error: Base must/);
  assert.match(session.handle(":base 2").err[0], /^error: usage: :base BASE EXPR/);
  assert.match(session.handle(":hex").err[0], /^error: usage: :hex EXPR/);
  assert.match(session.handle(":bin 1 +").err[0], /^error: /);
  assert.match(session.handle(":hex f(x) = x").err[0], /^error: /);
  assert.match(session.handle(":frombase 16 xyz").err[0], /^error: Invalid digit "x" for base 16/);
  assert.match(session.handle(":frombase 16").err[0], /^error: usage: :frombase BASE TEXT/);
  assert.deepEqual(session.handle(":hex 16").out, ["0x10"]);
});

test("the REPL script converts piped input", () => {
  const input = [":hex 48879", ":frombase 2 1111_1111", ":base 5 100", ":bin nope", ""].join("\n");
  const run = spawnSync(process.execPath, [REPL], { input, encoding: "utf8" });
  assert.equal(run.status, 0);
  assert.equal(run.stdout, "0xbeef\n255\n400\n");
  assert.match(run.stderr, /^error: /);
  assert.match(session_help(), /:frombase BASE TEXT/);
});

function session_help() {
  return createSession().handle(":help").out[0];
}
