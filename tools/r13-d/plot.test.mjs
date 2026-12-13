import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parse, calc, plot, CalcError } from "./calc.mjs";
import { plot as plotDirect } from "./plot.mjs";

// The plot area: every line but the last, without the y labels.
const cells = (text, width) =>
  text
    .split("\n")
    .slice(0, -1)
    .map((line) => line.slice(line.length - width));

const stars = (rows) => rows.flatMap((row, r) => [...row].flatMap((ch, c) => (ch === "*" ? [[r, c]] : [])));
const starRows = (rows) => rows[0].split("").map((_, c) => rows.findIndex((row) => row[c] === "*"));
const lines = (text) => text.split("\n");

test("a small plot, exactly", () => {
  assert.deepEqual(lines(plot("x", { from: 0, to: 4, width: 5, height: 5 })), [
    "4 |   *",
    "  |  * ",
    "  | *  ",
    "  |*   ",
    "0 *----",
    "  0   4",
  ]);
});

test("a parabola with both axes, exactly", () => {
  assert.deepEqual(lines(plot("x^2", { from: -2, to: 2, width: 9, height: 5 })), [
    "4 *   |   *",
    "      |    ",
    "   *  |  * ",
    "    * | *  ",
    "0 ---***---",
    "  -2      2",
  ]);
});

test("default size is 60 columns by 20 rows, with one star per column for y = x", () => {
  const text = plot("x");
  const rows = lines(text);
  assert.equal(rows.length, 21);
  assert.ok(rows.slice(0, 20).every((line) => line.length === 3 + 1 + 60)); // "-10" label, space, 60 cells
  assert.ok(rows[0].startsWith(" 10 "));
  assert.ok(rows[19].startsWith("-10 "));
  assert.equal(stars(cells(text, 60)).length, 60);
  assert.match(rows[20], /^\s+-10\s+10$/);
});

test("y = x on a square grid is an exact anti-diagonal", () => {
  const rows = cells(plot("x", { from: -5, to: 5, width: 11, height: 11 }), 11);
  assert.deepEqual(
    stars(rows),
    Array.from({ length: 11 }, (_, c) => [10 - c, c]).sort((a, b) => a[0] - b[0]),
  );
});

test("a constant function fills one row, centered in a padded range", () => {
  const text = plot("3", { from: 0, to: 10, width: 11, height: 5 });
  const rows = cells(text, 11);
  assert.deepEqual(stars(rows), Array.from({ length: 11 }, (_, c) => [2, c]));
  assert.ok(lines(text)[0].startsWith("4 "));
  assert.ok(lines(text)[4].startsWith("2 "));
});

test("even functions are mirror images; monotone functions only go one way", () => {
  for (const src of ["x^2", "cos(x)", "x^4 - x^2"]) {
    const rows = starRows(cells(plot(src, { from: -3, to: 3, width: 21, height: 15 }), 21));
    assert.deepEqual(rows, [...rows].reverse(), src);
  }
  for (const src of ["x", "x^3", "exp(x)", "2*x + 1", "ln(x + 4)"]) {
    const rows = starRows(cells(plot(src, { from: -3, to: 3, width: 21, height: 15 }), 21));
    assert.ok(rows.every((row, i) => i === 0 || row <= rows[i - 1]), src); // rising graph: rows go up
  }
});

test("axes are drawn where they fall inside the view, with a + where they cross", () => {
  const rows = cells(plot("5", { from: -1, to: 1, width: 5, height: 5, yMin: -10, yMax: 10 }), 5);
  assert.deepEqual(rows, ["  |  ", "*****", "--+--", "  |  ", "  |  "]);
  // Zero outside the x range: only the horizontal axis. Zero outside the y range: only the vertical one.
  const onlyHorizontal = cells(plot("x^2 - 1", { from: 1, to: 3, width: 5, height: 5 }), 5).join("");
  assert.ok(onlyHorizontal.includes("-") && !onlyHorizontal.includes("|") && !onlyHorizontal.includes("+"));
  const onlyVertical = cells(plot("x + 10", { from: -1, to: 1, width: 5, height: 5 }), 5).join("");
  assert.ok(onlyVertical.includes("|") && !onlyVertical.includes("-") && !onlyVertical.includes("+"));
  const neither = cells(plot("x", { from: 1, to: 2, width: 5, height: 5 }), 5).join("");
  assert.ok(!/[-|+]/.test(neither));
});

test("markers are drawn over the axes", () => {
  const rows = cells(plot("0*x", { from: -1, to: 1, width: 5, height: 5 }), 5);
  assert.equal(rows[2], "*****");
  assert.equal(rows[0], "  |  ");
});

test("y labels mark the top, the bottom and the zero row; x labels sit underneath", () => {
  const text = plot("x^2", { from: -4, to: 4, width: 9, height: 5 });
  const rows = lines(text);
  assert.ok(rows[0].startsWith("16 "));
  assert.ok(rows[4].startsWith(" 0 "));
  assert.match(rows[5], /^ {3}-4 {6}4$/);
  // With zero in the middle of the range the axis row gets its own label.
  const mid = lines(plot("x", { from: -1, to: 1, width: 5, height: 5 }));
  assert.deepEqual(mid.map((l) => l.slice(0, 3)), [" 1 ", "   ", " 0 ", "   ", "-1 ", "   "]);
});

test("labels are rounded to four significant digits", () => {
  assert.ok(lines(plot("exp(x)", { from: 0, to: 10, width: 11, height: 5 }))[0].startsWith("22030 "));
  assert.match(lines(plot("x", { from: 0.1 + 0.2, to: 1, width: 5, height: 3 })).at(-1), /0\.3 +1$/);
  assert.ok(lines(plot("x", { from: -123456, to: 123456, width: 3, height: 2 })).at(-1).endsWith("-123500 123500"));
});

test("an explicit y range clips points outside it", () => {
  const text = plot("x^2", { from: -4, to: 4, width: 9, height: 5, yMin: 0, yMax: 4 });
  assert.equal(stars(cells(text, 9)).length, 5); // |x| <= 2
  assert.ok(lines(text)[0].startsWith("4 "));
  assert.ok(lines(text)[4].startsWith("0 "));
});

test("points where the expression is undefined are left blank", () => {
  const count = (src, from, to) => stars(cells(plot(src, { from, to, width: 5, height: 5 }), 5)).length;
  assert.equal(count("ln(x)", -2, 2), 2); // x = 1, 2
  assert.equal(count("sqrt(x)", -2, 2), 3); // x = 0, 1, 2
  assert.equal(count("1/x", -1, 1), 4); // x = 0 divides by zero
  assert.equal(count("x", -1, 1), 5);
});

test("nothing to plot is an error that says why", () => {
  assert.throws(() => plot("ln(0*x - 1)"), { name: "CalcError", message: /^Nothing to plot: ln of a non-positive number$/ });
  assert.throws(() => plot("y + x"), /Nothing to plot: Undefined variable "y"/);
  assert.throws(() => plot("1/0"), /Nothing to plot: Division by zero/);
  assert.throws(() => plot("exp(1000 + x)"), /Nothing to plot: the expression has no finite values/);
});

test("variables, functions, other variable names and ASTs", () => {
  const options = { from: 0, to: 4, width: 5, height: 5 };
  assert.equal(plot("a*x", { ...options, vars: { a: 2 } }), plot("2*x", options));
  const funcs = {};
  calc("g(u) = u*u", {}, funcs);
  assert.equal(plot("g(x)", { ...options, funcs }), plot("x*x", options));
  assert.equal(plot("t^2", { ...options, variable: "t" }), plot("x^2", options));
  assert.equal(plot(parse("x"), options), plot("x", options));
  assert.equal(plot(parse("0.10*x", { exact: true }), options), plot("0.1*x", options));
  const vars = { a: 1 };
  plot("a*x", { ...options, vars, funcs });
  assert.deepEqual(vars, { a: 1 });
  assert.deepEqual(Object.keys(funcs), ["g"]);
});

test("the smallest and the widest labels still produce a plot", () => {
  assert.deepEqual(lines(plot("x", { from: 0, to: 1, width: 2, height: 2 })), ["1 |*", "0 *-", "  0 1"]);
  assert.equal(lines(plot("x", { width: 1000, height: 500 })).length, 501);
});

test("each column has at most one star and the star count is the number of finite samples", () => {
  const width = 31;
  const [from, to] = [-3, 3];
  for (const src of ["x", "x^2", "sin(x)", "x*cos(x)", "1/x", "ln(x)", "sqrt(x)", "exp(x/5)", "x^3 - 3*x", "max(x, 0)", "min(x^2, 5)"]) {
    const rows = cells(plot(src, { from, to, width, height: 15 }), width);
    const perColumn = Array.from({ length: width }, (_, c) => rows.filter((row) => row[c] === "*").length);
    assert.ok(perColumn.every((n) => n <= 1), src);
    let finite = 0;
    for (let c = 0; c < width; c++) {
      try {
        if (Number.isFinite(calc(src, { x: from + (c * (to - from)) / (width - 1) }))) finite++;
      } catch (e) {
        if (!(e instanceof CalcError)) throw e;
      }
    }
    assert.equal(perColumn.reduce((a, b) => a + b, 0), finite, src);
  }
});

test("option validation", () => {
  const bad = [
    { variable: "1x" },
    { variable: 5 },
    { from: NaN },
    { from: "0" },
    { from: 1, to: 1 },
    { from: 2, to: 1 },
    { to: Infinity },
    { width: 1 },
    { width: 2.5 },
    { width: 1001 },
    { height: 1 },
    { height: 501 },
    { yMin: 0 },
    { yMax: 1 },
    { yMin: 1, yMax: 1 },
    { yMin: 2, yMax: 1 },
    { yMin: NaN, yMax: 1 },
  ];
  for (const options of bad) {
    assert.throws(() => plot("x", options), TypeError, JSON.stringify(options));
  }
  assert.throws(() => plot(null), TypeError);
  assert.throws(() => plot({ type: "nope" }), TypeError);
  assert.throws(() => plot("1 +"), CalcError);
  assert.throws(() => plot("f(x) = x"), /not a definition/);
  assert.equal(plot, plotDirect);
});

// ---- REPL :plot, driven through a child process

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

test("repl :plot draws a 60 by 20 graph", () => {
  const r = run([":plot x [0, 4] x"]);
  const rows = lines(r.stdout.trimEnd());
  assert.equal(rows.length, 21);
  assert.ok(rows[0].startsWith("4 |"));
  assert.match(rows[20], /^\s+0\s+4$/);
  assert.equal(stars(cells(r.stdout.trimEnd(), 60)).length, 60);
  assert.equal(r.stderr, "");
  assert.equal(r.status, 0);
});

test("repl :plot bounds are expressions and may use variables, pi and the exact-mode fractions", () => {
  const direct = run([":plot x [0, 4] x"]).stdout;
  const withVariable = run([":set k 2", ":plot x [0, k*2] x"]).stdout;
  assert.equal(withVariable, "k = 2\n" + direct);
  const sine = run([":plot x [-pi, pi] sin(x)"]).stdout;
  assert.match(lines(sine.trimEnd()).at(-1), /-3\.142 +3\.142$/);
  const exact = run([":set k 1/2", ":plot x [0, 1] k*x"], ["--exact"]);
  assert.equal(exact.stderr, "");
  assert.equal(stars(cells(lines(exact.stdout).slice(1).join("\n").trimEnd(), 60)).length, 60);
});

test("repl :plot uses user-defined functions", () => {
  const r = run(["sq(u) = u*u", ":plot x [-1, 1] sq(x)"]);
  assert.equal(r.stdout.split("\n")[0], "defined sq(u)");
  assert.ok(r.stdout.includes("*"));
  assert.equal(r.stderr, "");
});

test("repl :plot reports usage and plotting errors, and is listed in :help", () => {
  const r = run([":plot", ":plot x 1 x", ":plot x [1] x", ":plot x [0, 1]", ":plot x [0, 1] ln(0*x-1)", ":plot x [1, 0] x", "7"]);
  assert.equal(r.stdout, "7\n");
  const errs = r.stderr.trim().split("\n");
  assert.equal(errs.length, 6);
  assert.deepEqual(errs.slice(0, 4), Array(4).fill("error: usage: :plot NAME [A, B] EXPR"));
  assert.equal(errs[4], "error: Nothing to plot: ln of a non-positive number");
  assert.match(errs[5], /from < to/);
  assert.match(run([":help"]).stdout, /:plot NAME \[A, B\] EXPR/);
});
