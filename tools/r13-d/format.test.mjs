import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parse, calc, format } from "./calc.mjs";
import { format as formatDirect } from "./format.mjs";

const fmt = (src, options) => format(parse(src), options);

const CORPUS = [
  "42", "x", "-x", "--x", "1+2*3", "(1+2)*3", "1-2-3", "1-(2-3)", "1+(2+3)", "8/4/2", "8/(4/2)",
  "a*(b*c)", "(a*b)*c", "2^3^2", "(2^3)^2", "2^(3^2)", "-2^2", "(-2)^2", "-(2^2)", "2^-2", "2^-2^2",
  "2*-3", "1--2", "-2*3", "-(1+2)", "-(a*b)", "(a+b)^2", "2^(a*b)", "(a*b)^c", "max(1, 2)^2",
  "f(g(x), -y)", "max(1+2, 3*4, (5))", "k()", "x*(y+z)/2", "a-b+c-d", "a/b*c/d", "a-(b+c)*d^e^f",
  "f(x, y) = x*y + 1", "k() = 42", "g(a) = -(a+1)^2",
];

test("atoms: numbers, variables and calls", () => {
  assert.equal(fmt("42"), "42");
  assert.equal(fmt("x"), "x");
  assert.equal(fmt("max(1, 2)"), "max(1, 2)");
  assert.equal(fmt("f()"), "f()");
  assert.equal(fmt("  sqrt( 16 ) "), "sqrt(16)");
});

test("default style: spaces around + and -, none around * / ^", () => {
  assert.equal(fmt("1+2*3"), "1 + 2*3");
  assert.equal(fmt("a-b/c"), "a - b/c");
  assert.equal(fmt("a*x^2+b*x+c"), "a*x^2 + b*x + c");
});

test("compact style with spaces: false", () => {
  assert.equal(fmt("1 + 2 * 3", { spaces: false }), "1+2*3");
  assert.equal(fmt("max(1, 2) - f(a, b)", { spaces: false }), "max(1,2)-f(a,b)");
  assert.equal(fmt("f(x, y) = x - y", { spaces: false }), "f(x,y)=x-y");
  assert.equal(fmt("1 - -2", { spaces: false }), "1--2");
});

test("redundant parentheses are removed", () => {
  assert.equal(fmt("((1))+(2*3)"), "1 + 2*3");
  assert.equal(fmt("(((x)))"), "x");
  assert.equal(fmt("(a*b)+c"), "a*b + c");
  assert.equal(fmt("(a+b)+c"), "a + b + c");
  assert.equal(fmt("(a*b)*c"), "a*b*c");
  assert.equal(fmt("a*(b^2)"), "a*b^2");
  assert.equal(fmt("(a^b)*c"), "a^b*c");
});

test("parentheses are kept around lower-precedence operands", () => {
  assert.equal(fmt("(1+2)*3"), "(1 + 2)*3");
  assert.equal(fmt("2*(3+4)"), "2*(3 + 4)");
  assert.equal(fmt("(a-b)/c"), "(a - b)/c");
  assert.equal(fmt("a/(b+c)"), "a/(b + c)");
});

test("left associativity: no parentheses on the left, kept on the right", () => {
  assert.equal(fmt("(1-2)-3"), "1 - 2 - 3");
  assert.equal(fmt("1-(2-3)"), "1 - (2 - 3)");
  assert.equal(fmt("1+(2+3)"), "1 + (2 + 3)");
  assert.equal(fmt("(8/4)/2"), "8/4/2");
  assert.equal(fmt("8/(4/2)"), "8/(4/2)");
  assert.equal(fmt("a*(b*c)"), "a*(b*c)");
  assert.equal(fmt("a-(b+c)"), "a - (b + c)");
});

test("exponent is right-associative: parentheses only on the left", () => {
  assert.equal(fmt("2^3^2"), "2^3^2");
  assert.equal(fmt("2^(3^2)"), "2^3^2");
  assert.equal(fmt("(2^3)^2"), "(2^3)^2");
  assert.equal(fmt("2^3^4^5"), "2^3^4^5");
});

test("exponent operands that are not primaries or unary get parentheses", () => {
  assert.equal(fmt("(1+2)^2"), "(1 + 2)^2");
  assert.equal(fmt("2^(1+2)"), "2^(1 + 2)");
  assert.equal(fmt("(a*b)^2"), "(a*b)^2");
  assert.equal(fmt("2^(a*b)"), "2^(a*b)");
  assert.equal(fmt("2^(a/b)"), "2^(a/b)");
  assert.equal(fmt("max(1, 2)^f(3)"), "max(1, 2)^f(3)");
});

test("unary minus", () => {
  assert.equal(fmt("-x"), "-x");
  assert.equal(fmt("--x"), "--x");
  assert.equal(fmt("-(1+2)"), "-(1 + 2)");
  assert.equal(fmt("-(a*b)"), "-(a*b)");
  assert.equal(fmt("-2*3"), "-2*3");
  assert.equal(fmt("2*-3"), "2*-3");
  assert.equal(fmt("1 - -2"), "1 - -2");
  assert.equal(fmt("1+-2"), "1 + -2");
});

test("unary minus and exponent: -2^2 is -(2^2), (-2)^2 needs its parentheses", () => {
  assert.equal(fmt("-2^2"), "-2^2");
  assert.equal(fmt("-(2^2)"), "-2^2");
  assert.equal(fmt("(-2)^2"), "(-2)^2");
  assert.equal(fmt("2^-2"), "2^-2");
  assert.equal(fmt("2^(-2)"), "2^-2");
  assert.equal(fmt("2^-2^2"), "2^-2^2");
  assert.equal(fmt("(-x)^y"), "(-x)^y");
});

test("call arguments and definition bodies never need outer parentheses", () => {
  assert.equal(fmt("max((1+2), (3))"), "max(1 + 2, 3)");
  assert.equal(fmt("f(g(x), -y)"), "f(g(x), -y)");
  assert.equal(fmt("sqrt((a+b)*(a-b))"), "sqrt((a + b)*(a - b))");
  assert.equal(fmt("f(x,y) = (x+y)"), "f(x, y) = x + y");
});

test("definitions", () => {
  assert.equal(fmt("f(x,y)=x*y"), "f(x, y) = x*y");
  assert.equal(fmt("k()=42"), "k() = 42");
  assert.equal(fmt("g(a) = -(a+1)^2"), "g(a) = -(a + 1)^2");
});

test("number literals are printed in canonical form", () => {
  assert.equal(fmt("1e3"), "1000");
  assert.equal(fmt(".5"), "0.5");
  assert.equal(fmt("7."), "7");
  assert.equal(fmt("007"), "7");
  assert.equal(fmt("1e21"), "1e+21");
  assert.equal(fmt("1e-7"), "1e-7");
  // Whatever is printed must lex back to the same value.
  for (const src of ["1e21", "1e-7", "123456.789", "2.5E-3"]) {
    assert.equal(parse(fmt(src)).value, parse(src).value, src);
  }
});

test("exact ASTs keep their literals as written", () => {
  assert.equal(format(parse("0.10 + 1e3", { exact: true })), "0.10 + 1e3");
  assert.equal(format(parse("123456789012345678901234567890", { exact: true })), "123456789012345678901234567890");
  assert.equal(format("0.10 + 1e3"), "0.1 + 1000");
});

test("hand-built ASTs: negative numbers print as unary minus and get parentheses where needed", () => {
  const num = (value) => ({ type: "num", value });
  assert.equal(format(num(-3)), "-3");
  assert.equal(format({ type: "bin", op: "^", left: num(-3), right: num(2) }), "(-3)^2");
  assert.equal(format({ type: "bin", op: "*", left: num(2), right: num(-3) }), "2*-3");
  assert.equal(format({ type: "bin", op: "-", left: num(1), right: num(-2) }), "1 - -2");
});

test("format accepts source text as well as an AST", () => {
  assert.equal(format("(1+2)*3"), "(1 + 2)*3");
  assert.equal(format("(1+2)*3", { spaces: false }), "(1+2)*3");
  assert.equal(format(parse("x")), "x");
  assert.equal(formatDirect, format);
});

test("invalid input throws TypeError, bad source throws CalcError", () => {
  for (const bad of [null, undefined, 42, {}, { type: "nope" }, { type: "neg" }, []]) {
    assert.throws(() => format(bad), TypeError, JSON.stringify(bad));
  }
  assert.throws(() => format({ type: "num", value: Infinity }), TypeError);
  assert.throws(() => format({ type: "num", value: NaN }), TypeError);
  assert.throws(
    () => format({ type: "bin", op: "%", left: { type: "num", value: 1 }, right: { type: "num", value: 2 } }),
    TypeError,
  );
  assert.throws(() => format("1 +"), { name: "CalcError" });
});

test("round trip: parse(format(ast)) equals ast for a corpus of expressions", () => {
  for (const src of CORPUS) {
    const ast = parse(src);
    assert.deepEqual(parse(format(ast)), ast, src);
    assert.deepEqual(parse(format(ast, { spaces: false })), ast, `${src} (compact)`);
    assert.deepEqual(parse(format(parse(src, { exact: true })), { exact: true }), parse(src, { exact: true }), `${src} (exact)`);
  }
});

test("formatting is idempotent", () => {
  for (const src of CORPUS) {
    const once = fmt(src);
    assert.equal(format(once), once, src);
    const compact = fmt(src, { spaces: false });
    assert.equal(format(compact, { spaces: false }), compact, `${src} (compact)`);
  }
});

test("formatting preserves the value of an expression", () => {
  const vars = { x: 3, y: 4, z: 2, a: 5, b: 3, c: 2 };
  const sources = [
    "1+2*3", "(1+2)*3", "2^3^2", "(2^3)^2", "-2^2", "(-2)^2", "2^-2", "x*(y+z)", "x-(y-z)", "x/(y/z)",
    "max(x, y)^2 - min(y, z)", "-(x+y)*z", "((x))", "a-(b+c)*2^2^1", "(a*b)^c",
  ];
  for (const src of sources) {
    assert.equal(calc(fmt(src), vars), calc(src, vars), src);
    assert.equal(calc(fmt(src, { spaces: false }), vars), calc(src, vars), `${src} (compact)`);
  }
});

// A small seeded PRNG so the random test is reproducible.
function mulberry32(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomAst(rand, depth) {
  const pick = (n) => Math.floor(rand() * n);
  if (depth === 0 || rand() < 0.2) {
    return pick(3) === 0
      ? { type: "var", name: ["x", "y", "z"][pick(3)] }
      : { type: "num", value: [0, 1, 2, 3.5, 10, 0.25, 1e21, 1e-7][pick(8)] };
  }
  switch (pick(4)) {
    case 0:
      return { type: "neg", operand: randomAst(rand, depth - 1) };
    case 1:
      return {
        type: "call",
        name: ["max", "min", "f"][pick(3)],
        args: Array.from({ length: pick(3) + 1 }, () => randomAst(rand, depth - 1)),
      };
    default:
      return {
        type: "bin",
        op: ["+", "-", "*", "/", "^"][pick(5)],
        left: randomAst(rand, depth - 1),
        right: randomAst(rand, depth - 1),
      };
  }
}

test("round trip on 1000 random ASTs, in both styles", () => {
  const rand = mulberry32(20240607);
  for (let i = 0; i < 1000; i++) {
    const ast = randomAst(rand, 5);
    for (const options of [{ spaces: true }, { spaces: false }]) {
      const text = format(ast, options);
      assert.deepEqual(parse(text), ast, text);
    }
  }
});

// ---- REPL :fmt, driven through a child process

const REPL = fileURLToPath(new URL("./repl.mjs", import.meta.url));

function run(lines, args = []) {
  const r = spawnSync(process.execPath, [REPL, ...args], {
    input: lines.join("\n") + "\n",
    encoding: "utf8",
    timeout: 10_000,
  });
  assert.equal(r.error, undefined, "child process failed to run");
  return r;
}

test("repl :fmt prints expressions and definitions in normalized form", () => {
  const r = run([":fmt ((1+2))*(3)", ":fmt 2^(3^2)", ":fmt (2^3)^2", ":fmt f(x,y)=x*y", ":fmt   -(a*b)  "]);
  assert.equal(r.stdout, "(1 + 2)*3\n2^3^2\n(2^3)^2\nf(x, y) = x*y\n-(a*b)\n");
  assert.equal(r.stderr, "");
  assert.equal(r.status, 0);
});

test("repl :fmt does not evaluate, reports errors, and is listed in :help", () => {
  const r = run([":fmt 1/0 + unknown(x)", ":fmt", ":fmt 1 +", "2+2"]);
  assert.equal(r.stdout, "1/0 + unknown(x)\n4\n");
  const errs = r.stderr.trim().split("\n");
  assert.equal(errs[0], "error: usage: :fmt EXPR");
  assert.match(errs[1], /^error: Unexpected end of input/);
  assert.match(run([":help"]).stdout, /:fmt EXPR/);
  // In exact mode literals are kept as written.
  assert.equal(run([":fmt 0.10+1"], ["--exact"]).stdout, "0.10 + 1\n");
  assert.equal(run([":fmt 0.10+1"]).stdout, "0.1 + 1\n");
});
