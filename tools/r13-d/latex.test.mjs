import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parse, format, derivative, taylor, toLatex, CalcError } from "./calc.mjs";
import { toLatex as toLatexDirect } from "./latex.mjs";

// Checks a table of source => LaTeX pairs.
function table(cases, options) {
  for (const [src, expected] of Object.entries(cases)) {
    assert.equal(toLatex(src, options), expected, src);
  }
}

test("numbers, variables and plain sums", () => {
  table({
    "42": "42",
    "3.5": "3.5",
    "x": "x",
    "a+b-c": "a + b - c",
    "a - b + c - d": "a - b + c - d",
    "  1 +   2 ": "1 + 2",
  });
});

test("parentheses appear only where the tree needs them in sums", () => {
  table({
    "a-(b-c)": "a - \\left(b - c\\right)",
    "a+(b+c)": "a + \\left(b + c\\right)",
    "(a+b)-c": "a + b - c",
    "(a-b)+c": "a - b + c",
    "a-(b*c)": "a - b c",
    "a + (-b)": "a + \\left(-b\\right)",
  });
});

test("products are implicit unless the right factor starts with a digit", () => {
  table({
    "2*x": "2x",
    "x*y": "x y",
    "x*2": "x \\cdot 2",
    "2*3": "2 \\cdot 3",
    "2*3^2": "2 \\cdot 3^{2}",
    "x*y^2": "x y^{2}",
    "2*x^2": "2x^{2}",
    "2*x*y": "2x y",
    "a*b*c": "a b c",
    "2*sin(x)": "2\\sin\\left(x\\right)",
  });
});

test("parentheses in products", () => {
  table({
    "(a+b)*c": "\\left(a + b\\right) c",
    "a*(b+c)": "a \\left(b + c\\right)",
    "(a+b)*(c+d)": "\\left(a + b\\right) \\left(c + d\\right)",
    "a*(b*c)": "a \\left(b c\\right)",
    "(a*b)*c": "a b c",
    "a*-b": "a \\left(-b\\right)",
    "2*(x+1)": "2\\left(x + 1\\right)",
    "-a*b": "-a b",
  });
});

test("division becomes \\frac and never needs parentheses inside it", () => {
  table({
    "a/b": "\\frac{a}{b}",
    "1/(x+1)": "\\frac{1}{x + 1}",
    "(a+b)/(c-d)": "\\frac{a + b}{c - d}",
    "a/b/c": "\\frac{\\frac{a}{b}}{c}",
    "a/(b/c)": "\\frac{a}{\\frac{b}{c}}",
    "(a/b)*c": "\\frac{a}{b} c",
    "x*(1/2)": "x \\frac{1}{2}",
    "1/2*x": "\\frac{1}{2} x",
    "-(a/b)": "-\\frac{a}{b}",
    "x^2/2 + x^3/6": "\\frac{x^{2}}{2} + \\frac{x^{3}}{6}",
  });
});

test("powers use braces and are right-associative", () => {
  table({
    "x^2": "x^{2}",
    "2^3^2": "2^{3^{2}}",
    "(2^3)^2": "\\left(2^{3}\\right)^{2}",
    "x^(a+b)": "x^{a + b}",
    "x^-1": "x^{-1}",
    "2^-x": "2^{-x}",
    "(-x)^2": "\\left(-x\\right)^{2}",
    "(a+b)^2": "\\left(a + b\\right)^{2}",
    "(a/b)^2": "\\left(\\frac{a}{b}\\right)^{2}",
    "(a*b)^2": "\\left(a b\\right)^{2}",
    "x^y^z": "x^{y^{z}}",
  });
});

test("unary minus", () => {
  table({
    "-x": "-x",
    "-(a+b)": "-\\left(a + b\\right)",
    "--x": "-\\left(-x\\right)",
    "-x^2": "-x^{2}",
    "-(x^2)": "-x^{2}",
    "a - -b": "a - \\left(-b\\right)",
    "-2*3": "-2 \\cdot 3",
  });
});

test("sin, cos, ln, min and max", () => {
  table({
    "sin(x)": "\\sin\\left(x\\right)",
    "cos(2*x)": "\\cos\\left(2x\\right)",
    "ln(x+1)": "\\ln\\left(x + 1\\right)",
    "max(a, b, 3)": "\\max\\left(a, b, 3\\right)",
    "min(x, 1)": "\\min\\left(x, 1\\right)",
    "sin(x)^2": "\\sin\\left(x\\right)^{2}",
    "sin(cos(x))": "\\sin\\left(\\cos\\left(x\\right)\\right)",
  });
});

test("sqrt and exp use their own notation", () => {
  table({
    "sqrt(x+1)": "\\sqrt{x + 1}",
    "sqrt(sin(x))": "\\sqrt{\\sin\\left(x\\right)}",
    "sqrt(x)^2": "\\sqrt{x}^{2}",
    "exp(x)": "e^{x}",
    "exp(2*x)": "e^{2x}",
    "exp(x)^2": "\\left(e^{x}\\right)^{2}",
    "exp(-x^2)": "e^{-x^{2}}",
    "2*exp(x)": "2e^{x}",
  });
});

test("user-defined functions and multi-letter names", () => {
  table({
    "f(x)": "f\\left(x\\right)",
    "g(a, b)": "g\\left(a, b\\right)",
    "area(r)": "\\mathrm{area}\\left(r\\right)",
    "k()": "k\\left(\\right)",
    "foo": "\\mathrm{foo}",
    "x_1": "x_{1}",
    "a_ij": "a_{ij}",
    "my_var": "\\mathrm{my\\_var}",
    "x1": "\\mathrm{x1}",
  });
});

test("Greek names become Greek letters", () => {
  table({
    "pi": "\\pi",
    "alpha*beta": "\\alpha \\beta",
    "2*pi*r": "2\\pi r",
    "theta + lambda": "\\theta + \\lambda",
    "Gamma/Omega": "\\frac{\\Gamma}{\\Omega}",
    "sin(theta)": "\\sin\\left(\\theta\\right)",
    "pie": "\\mathrm{pie}",
  });
});

test("scientific notation and number tidying", () => {
  assert.equal(toLatex("1e3 + 1e21 + 1e-7"), "1000 + 1 \\times 10^{21} + 1 \\times 10^{-7}");
  assert.equal(toLatex(parse("1e3 + 2.5E-3 + 1e+2", { exact: true })), "1 \\times 10^{3} + 2.5 \\times 10^{-3} + 1 \\times 10^{2}");
  assert.equal(toLatex(parse(".5 + 7.", { exact: true })), "0.5 + 7");
  assert.equal(toLatex("0.10"), "0.1");
  assert.equal(toLatex(parse("0.10", { exact: true })), "0.10");
  assert.equal(toLatex(parse("123456789012345678901234567890", { exact: true })), "123456789012345678901234567890");
});

test("hand-built ASTs with negative numbers", () => {
  const num = (value) => ({ type: "num", value });
  assert.equal(toLatex(num(-3)), "-3");
  assert.equal(toLatex({ type: "bin", op: "^", left: num(-3), right: num(2) }), "\\left(-3\\right)^{2}");
  assert.equal(toLatex({ type: "bin", op: "-", left: num(1), right: num(-2) }), "1 - \\left(-2\\right)");
  assert.equal(toLatex({ type: "bin", op: "*", left: num(2), right: num(-3) }), "2\\left(-3\\right)");
});

test("definitions", () => {
  table({
    "f(x) = x^2": "f\\left(x\\right) = x^{2}",
    "area(r) = pi*r^2": "\\mathrm{area}\\left(r\\right) = \\pi r^{2}",
    "k() = 42": "k\\left(\\right) = 42",
    "g(a, b) = a/b": "g\\left(a, b\\right) = \\frac{a}{b}",
  });
});

test("wrapping in math delimiters", () => {
  assert.equal(toLatex("x+1", { wrap: "inline" }), "$x + 1$");
  assert.equal(toLatex("x+1", { wrap: "display" }), "\\[ x + 1 \\]");
  assert.equal(toLatex("x+1", { wrap: undefined }), "x + 1");
  for (const bad of ["block", "", null, 1, true]) {
    assert.throws(() => toLatex("x", { wrap: bad }), TypeError, String(bad));
  }
});

test("classic formulas", () => {
  table({
    "(-b + sqrt(b^2 - 4*a*c))/(2*a)": "\\frac{-b + \\sqrt{b^{2} - 4a c}}{2a}",
    "1/(1+x^2)": "\\frac{1}{1 + x^{2}}",
    "a*x^2 + b*x + c": "a x^{2} + b x + c",
    "1/sqrt(2*pi) * exp(-x^2/2)": "\\frac{1}{\\sqrt{2\\pi}} e^{\\frac{-x^{2}}{2}}",
    "x^3 - x": "x^{3} - x",
    "(1 + 1/n)^n": "\\left(1 + \\frac{1}{n}\\right)^{n}",
  });
});

test("works on the output of format, derivative and taylor", () => {
  assert.equal(toLatex(derivative("x^2*sin(x)")), "2x \\sin\\left(x\\right) + x^{2} \\cos\\left(x\\right)");
  assert.equal(toLatex(derivative("1/x")), "\\frac{-1}{x^{2}}");
  assert.equal(toLatex(taylor("sin(x)", { order: 5 })), "x - \\frac{x^{3}}{6} + \\frac{x^{5}}{120}");
  assert.equal(toLatex(taylor("exp(x)", { order: 3 })), "1 + x + \\frac{x^{2}}{2} + \\frac{x^{3}}{6}");
  assert.equal(toLatex(taylor("1/x", { point: 2, order: 2 })), "\\frac{1}{2} - \\frac{x - 2}{4} + \\frac{\\left(x - 2\\right)^{2}}{8}");
});

test("the result depends only on the tree, not on how the source was written", () => {
  for (const src of ["((a+b))*(c)", "a - (b - c)", "x^(2)", "-(x^2)", "(a/b)/c", "2*x*y/(z+1)", "sqrt((x))+exp((y))"]) {
    assert.equal(toLatex(parse(format(parse(src)))), toLatex(src), src);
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
      ? { type: "var", name: ["x", "y", "alpha", "my_var", "x_1", "pi"][pick(6)] }
      : { type: "num", value: [0, 1, 2, 3.5, 10, 0.25, 1e21, 1e-7][pick(8)] };
  }
  switch (pick(5)) {
    case 0:
      return { type: "neg", operand: randomAst(rand, depth - 1) };
    case 1: {
      const name = ["sin", "cos", "ln", "sqrt", "exp", "f", "max", "min"][pick(8)];
      const count = ["max", "min", "f"].includes(name) ? pick(3) + 1 : 1;
      return { type: "call", name, args: Array.from({ length: count }, () => randomAst(rand, depth - 1)) };
    }
    default:
      return {
        type: "bin",
        op: ["+", "-", "*", "/", "^"][pick(5)],
        left: randomAst(rand, depth - 1),
        right: randomAst(rand, depth - 1),
      };
  }
}

test("1000 random ASTs give well-formed LaTeX: balanced delimiters and no raw operators", () => {
  const rand = mulberry32(20240607);
  for (let i = 0; i < 1000; i++) {
    const latex = toLatex(randomAst(rand, 5));
    let depth = 0;
    for (const ch of latex.replaceAll("\\{", "").replaceAll("\\}", "")) {
      if (ch === "{") depth++;
      if (ch === "}") depth--;
      assert.ok(depth >= 0, latex);
    }
    assert.equal(depth, 0, latex);
    assert.equal(latex.split("\\left(").length, latex.split("\\right)").length, latex);
    assert.ok(!/[*/]/.test(latex), latex);
    assert.ok(!/\^(?!\{)/.test(latex), latex);
    assert.ok(!/undefined|NaN|Infinity/.test(latex), latex);
  }
});

test("the AST is not modified and the output is deterministic", () => {
  const ast = parse("(a+b)^2/sqrt(c) - exp(-x)");
  const before = structuredClone(ast);
  const once = toLatex(ast);
  assert.equal(toLatex(ast), once);
  assert.deepEqual(ast, before);
  assert.equal(toLatex(once.length ? "(a+b)^2/sqrt(c) - exp(-x)" : ""), once);
});

test("invalid input", () => {
  for (const bad of [null, undefined, 42, {}, { type: "nope" }, [], { type: "bin", op: "%", left: { type: "num", value: 1 }, right: { type: "num", value: 2 } }]) {
    assert.throws(() => toLatex(bad), TypeError, JSON.stringify(bad));
  }
  assert.throws(() => toLatex({ type: "num", value: Infinity }), TypeError);
  assert.throws(() => toLatex({ type: "num", value: NaN }), TypeError);
  assert.throws(() => toLatex("1 +"), CalcError);
  assert.equal(toLatex, toLatexDirect);
});

// ---- REPL :latex, driven through a child process

const REPL = fileURLToPath(new URL("./repl.mjs", import.meta.url));

function run(input, args = []) {
  const r = spawnSync(process.execPath, [REPL, ...args], {
    input: input.join("\n") + "\n",
    encoding: "utf8",
    timeout: 10_000,
  });
  assert.equal(r.error, undefined, "child process failed to run");
  return r;
}

test("repl :latex prints LaTeX without evaluating", () => {
  const r = run([":latex (-b + sqrt(b^2 - 4*a*c))/(2*a)", ":latex f(x) = x^2/2", ":latex 1/0", ":latex pi*r^2", ":latex   exp(-x)  "]);
  assert.equal(
    r.stdout,
    "\\frac{-b + \\sqrt{b^{2} - 4a c}}{2a}\nf\\left(x\\right) = \\frac{x^{2}}{2}\n\\frac{1}{0}\n\\pi r^{2}\ne^{-x}\n",
  );
  assert.equal(r.stderr, "");
  assert.equal(r.status, 0);
});

test("repl :latex keeps literals as written in exact mode, reports errors and is listed in :help", () => {
  assert.equal(run([":latex 0.10 + 1e3"]).stdout, "0.1 + 1000\n");
  assert.equal(run([":latex 0.10 + 1e3"], ["--exact"]).stdout, "0.10 + 1 \\times 10^{3}\n");
  const r = run([":latex", ":latex 1 +", ":latex 2*x", ":latex x y"]);
  assert.equal(r.stdout, "2x\n");
  const errs = r.stderr.trim().split("\n");
  assert.equal(errs.length, 3);
  assert.equal(errs[0], "error: usage: :latex EXPR");
  assert.match(errs[1], /Unexpected end of input/);
  assert.match(errs[2], /Unexpected "y"/);
  assert.match(run([":help"]).stdout, /:latex EXPR/);
});
