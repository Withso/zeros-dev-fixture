import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { matrix, Rational } from "./calc.mjs";
import * as direct from "./matrix.mjs";

const {
  toMatrix, identity, transpose, add, subtract, scale, multiply, determinant, inverse, rref, rank,
  solveLinear, formatMatrix, formatVector, parseBrackets,
} = matrix;

const show = (rows) => formatMatrix(toMatrix(rows));
const r = (n, d = 1n) => new Rational(n, d);
const hilbert = (n) => Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => r(1n, BigInt(i + j + 1))));

test("toMatrix converts numbers, BigInts and Rationals into fresh Rationals", () => {
  const input = [[1, 0.5], [2n, r(1n, 3n)]];
  const m = toMatrix(input);
  assert.equal(formatMatrix(m), "[[1, 1/2], [2, 1/3]]");
  assert.ok(m.every((row) => row.every((v) => v instanceof Rational)));
  m[0][0] = "changed";
  assert.equal(input[0][0], 1);
  assert.equal(matrix, matrix);
  assert.equal(direct.determinant, determinant);
});

test("toMatrix rejects anything that is not a rectangular grid of numbers", () => {
  for (const bad of [[], [[]], [1, 2], [[1], [1, 2]], [[1, 2], 3], "abc", null, undefined, 5, {}]) {
    assert.throws(() => toMatrix(bad), TypeError, JSON.stringify(bad));
  }
  assert.throws(() => toMatrix([[NaN]]), RangeError);
  assert.throws(() => toMatrix([[Infinity]]), RangeError);
  assert.throws(() => toMatrix([["1"]]), TypeError);
});

test("identity", () => {
  assert.equal(formatMatrix(identity(3)), "[[1, 0, 0], [0, 1, 0], [0, 0, 1]]");
  assert.equal(formatMatrix(identity(1)), "[[1]]");
  for (const bad of [0, -1, 1.5, "2", undefined]) assert.throws(() => identity(bad), TypeError);
});

test("transpose", () => {
  assert.equal(show(transpose([[1, 2, 3], [4, 5, 6]])), "[[1, 4], [2, 5], [3, 6]]");
  assert.equal(show(transpose(transpose([[1, 2, 3], [4, 5, 6]]))), "[[1, 2, 3], [4, 5, 6]]");
  assert.equal(show(transpose([[7]])), "[[7]]");
  assert.equal(show(transpose([[1, 2]])), "[[1], [2]]");
});

test("add, subtract and scale", () => {
  assert.equal(show(add([[1, 2], [3, 4]], [[5, 6], [7, 8]])), "[[6, 8], [10, 12]]");
  assert.equal(show(subtract([[1, 2], [3, 4]], [[5, 6], [7, 8]])), "[[-4, -4], [-4, -4]]");
  assert.equal(show(scale([[1, 2], [3, 4]], r(1n, 2n))), "[[1/2, 1], [3/2, 2]]");
  assert.equal(show(scale([[1, 2]], -3)), "[[-3, -6]]");
  assert.throws(() => add([[1, 2], [3, 4]], [[1, 2, 3], [4, 5, 6]]), /Cannot add a 2x2 and a 2x3 matrix/);
  assert.throws(() => subtract([[1]], [[1, 2]]), RangeError);
});

test("multiply", () => {
  assert.equal(show(multiply([[1, 2], [3, 4]], [[0, 1], [1, 0]])), "[[2, 1], [4, 3]]");
  assert.equal(show(multiply([[1, 2, 3], [4, 5, 6]], [[7, 8], [9, 10], [11, 12]])), "[[58, 64], [139, 154]]");
  assert.equal(show(multiply([[1, 2, 3]], [[1], [2], [3]])), "[[14]]");
  assert.equal(show(multiply([[1, 2], [3, 4]], identity(2))), "[[1, 2], [3, 4]]");
  assert.equal(show(multiply([[r(1n, 2n), r(1n, 3n)]], [[6], [6]])), "[[5]]");
  assert.notEqual(show(multiply([[1, 2], [3, 4]], [[0, 1], [1, 0]])), show(multiply([[0, 1], [1, 0]], [[1, 2], [3, 4]])));
  assert.throws(() => multiply([[1, 2, 3], [4, 5, 6]], [[1, 2, 3], [4, 5, 6]]), /Cannot multiply a 2x3 and a 2x3 matrix/);
});

test("determinant of small matrices", () => {
  assert.equal(String(determinant([[5]])), "5");
  assert.equal(String(determinant([[1, 2], [3, 4]])), "-2");
  assert.equal(String(determinant([[6, 1, 1], [4, -2, 5], [2, 8, 7]])), "-306");
  assert.equal(String(determinant([[r(1n, 2n), r(1n, 3n)], [r(1n, 4n), r(1n, 5n)]])), "1/60");
  assert.equal(String(determinant(identity(4))), "1");
  assert.equal(String(determinant([[2, 0, 0], [0, 3, 0], [0, 0, 4]])), "24");
  assert.equal(String(determinant([[1, 2, 3], [0, 4, 5], [0, 0, 6]])), "24");
});

test("determinant with row swaps, zero rows and singular matrices", () => {
  assert.equal(String(determinant([[0, 1], [1, 0]])), "-1");
  assert.equal(String(determinant([[0, 2, 1], [1, 0, 0], [0, 0, 3]])), "-6");
  assert.equal(String(determinant([[1, 2], [2, 4]])), "0");
  assert.equal(String(determinant([[0, 0], [0, 0]])), "0");
  assert.equal(String(determinant([[1, 2, 3], [4, 5, 6], [7, 8, 9]])), "0");
  assert.throws(() => determinant([[1, 2, 3], [4, 5, 6]]), /determinant of a 2x3 matrix is not defined/);
});

test("exact arithmetic: the Hilbert matrix and huge entries", () => {
  assert.equal(String(determinant(hilbert(5))), "1/266716800000");
  const big = 10n ** 30n;
  assert.equal(String(determinant([[big, 1n], [1n, big]])), "9".repeat(60));
});

test("inverse of small matrices", () => {
  assert.equal(show(inverse([[1, 2], [3, 4]])), "[[-2, 1], [3/2, -1/2]]");
  assert.equal(show(inverse([[2, 0], [0, 4]])), "[[1/2, 0], [0, 1/4]]");
  assert.equal(show(inverse([[7]])), "[[1/7]]");
  const a = [[2, 1, 1], [1, 3, 2], [1, 0, 0]];
  assert.equal(show(multiply(a, inverse(a))), show(identity(3)));
  assert.equal(show(inverse(inverse(a))), show(a));
  assert.equal(show(inverse([[0, 1], [1, 0]])), "[[0, 1], [1, 0]]"); // needs a row swap
});

test("the inverse of the 4x4 Hilbert matrix has the known integer entries", () => {
  assert.equal(
    formatMatrix(inverse(hilbert(4))),
    "[[16, -120, 240, -140], [-120, 1200, -2700, 1680], [240, -2700, 6480, -4200], [-140, 1680, -4200, 2800]]",
  );
});

test("inverse of a singular or non-square matrix is an error", () => {
  assert.throws(() => inverse([[1, 2], [2, 4]]), { name: "RangeError", message: "Matrix is singular" });
  assert.throws(() => inverse([[0, 0], [0, 0]]), /singular/);
  assert.throws(() => inverse([[1, 2, 3], [4, 5, 6]]), /inverse of a 2x3 matrix is not defined/);
});

test("rank", () => {
  assert.equal(rank([[1, 2], [2, 4]]), 1);
  assert.equal(rank(identity(4)), 4);
  assert.equal(rank([[0, 0], [0, 0]]), 0);
  assert.equal(rank([[1, 2, 3], [4, 5, 6], [7, 8, 9]]), 2);
  assert.equal(rank([[1, 2, 3], [4, 5, 6]]), 2);
  assert.equal(rank([[1, 2], [3, 4], [5, 6]]), 2);
  assert.equal(rank([[1, 2, 3, 4]]), 1);
});

test("rref and pivot columns", () => {
  const a = rref([[1, 2, 3], [4, 5, 6]]);
  assert.equal(formatMatrix(a.matrix), "[[1, 0, -1], [0, 1, 2]]");
  assert.deepEqual(a.pivots, [0, 1]);
  const b = rref([[2, 4, 6], [1, 2, 3]]);
  assert.equal(formatMatrix(b.matrix), "[[1, 2, 3], [0, 0, 0]]");
  assert.deepEqual(b.pivots, [0]);
  const c = rref([[0, 1], [0, 2]]);
  assert.equal(formatMatrix(c.matrix), "[[0, 1], [0, 0]]");
  assert.deepEqual(c.pivots, [1]);
  assert.deepEqual(rref([[0, 0], [0, 0]]).pivots, []);
});

test("solveLinear finds the unique solution", () => {
  assert.equal(formatVector(solveLinear([[2, 1], [1, 3]], [5, 10])), "[1, 3]");
  assert.equal(formatVector(solveLinear([[2, 1], [1, 3]], [[5], [10]])), "[1, 3]");
  assert.equal(formatVector(solveLinear([[2, 1, -1], [-3, -1, 2], [-2, 1, 2]], [8, -11, -3])), "[2, 3, -1]");
  assert.equal(formatVector(solveLinear([[0, 1], [1, 0]], [4, 7])), "[7, 4]");
  assert.equal(formatVector(solveLinear([[4]], [2])), "[1/2]");
});

test("solveLinear with fractions satisfies A x = b exactly", () => {
  const a = [[r(1n, 2n), r(1n, 3n)], [r(1n, 4n), r(1n, 5n)]];
  const x = solveLinear(a, [1, 1]);
  assert.equal(formatVector(x), "[-8, 15]");
  assert.equal(show(multiply(a, x.map((v) => [v]))), "[[1], [1]]");
});

test("solveLinear reports systems without a unique solution and bad shapes", () => {
  assert.throws(() => solveLinear([[1, 2], [2, 4]], [3, 6]), /no unique solution/); // infinitely many
  assert.throws(() => solveLinear([[1, 2], [2, 4]], [3, 7]), /no unique solution/); // inconsistent
  assert.throws(() => solveLinear([[1, 2], [3, 4]], [1, 2, 3]), /Expected 2 right-hand side entries but got 3/);
  assert.throws(() => solveLinear([[1, 2, 3], [4, 5, 6]], [1, 2]), /solution of a 2x3 matrix is not defined/);
  assert.throws(() => solveLinear([[1, 2], [3, 4]], [[1, 2], [3, 4]]), /single column/);
  assert.throws(() => solveLinear([[1, 2], [3, 4]], 5), TypeError);
  assert.throws(() => solveLinear([[1, 2], [3, 4]], "ab"), TypeError);
});

test("plain numbers with decimals convert through their decimal form", () => {
  assert.equal(formatMatrix(toMatrix([[0.5, 0.1]])), "[[1/2, 1/10]]");
});

test("formatMatrix and formatVector", () => {
  assert.equal(formatMatrix(toMatrix([[-0.5, 3], [0, r(1n, 3n)]])), "[[-1/2, 3], [0, 1/3]]");
  assert.equal(formatVector([r(1n), r(-1n, 3n)]), "[1, -1/3]");
  assert.equal(formatVector([]), "[]");
});

test("parseBrackets splits bracketed lists into entry strings", () => {
  assert.deepEqual(parseBrackets("[[1, 2], [3, 4]]"), [[["1", "2"], ["3", "4"]]]);
  assert.deepEqual(parseBrackets("[1,2,3]"), [["1", "2", "3"]]);
  assert.deepEqual(parseBrackets("  [[1, 2], [3, 4]]   [5, 6]  "), [[["1", "2"], ["3", "4"]], ["5", "6"]]);
  assert.deepEqual(parseBrackets("[[1/2, -3], [max(4, 5), (1 + 2)*k]]"), [[["1/2", "-3"], ["max(4, 5)", "(1 + 2)*k"]]]);
  assert.deepEqual(parseBrackets("[\n 1 ,\n 2 ]"), [["1", "2"]]);
  assert.deepEqual(parseBrackets("[[1]][[2]]"), [[["1"]], [["2"]]]);
  assert.deepEqual(parseBrackets("[1 2]"), [["1 2"]]); // entries are only split, not validated
});

test("parseBrackets rejects malformed input", () => {
  const bad = {
    "": /Expected a matrix/,
    "   ": /Expected a matrix/,
    "[1, 2": /Missing "\]"/,
    "[[1, 2]": /Missing "\]"/,
    "[1, [2]": /Missing "\]"/,
    "[(1, 2]": /Missing "\]"/,
    "[]": /Empty entry/,
    "[1,]": /Empty entry/,
    "[,1]": /Empty entry/,
    "1, 2": /Expected "\["/,
    "[1, 2]]": /Expected "\["/,
    "[1[2]]": /Unexpected "\["/,
    "[[1] [2]]": /Expected "," or "\]"/,
  };
  for (const [text, pattern] of Object.entries(bad)) {
    assert.throws(() => parseBrackets(text), (e) => e instanceof SyntaxError && pattern.test(e.message), JSON.stringify(text));
  }
  assert.throws(() => parseBrackets(null), TypeError);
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

test("algebraic identities hold exactly on 300 random integer matrices", () => {
  const rand = mulberry32(12345);
  const randomMatrix = (n) => Array.from({ length: n }, () => Array.from({ length: n }, () => Math.floor(rand() * 9) - 4));
  for (let i = 0; i < 300; i++) {
    const n = 2 + Math.floor(rand() * 3);
    const [a, b] = [randomMatrix(n), randomMatrix(n)];
    const detA = determinant(a);
    assert.ok(determinant(multiply(a, b)).equals(detA.mul(determinant(b))), "det(AB) = det(A) det(B)");
    assert.ok(determinant(transpose(a)).equals(detA), "det(A^T) = det(A)");
    assert.equal(show(transpose(add(a, b))), show(add(transpose(a), transpose(b))));
    assert.equal(show(transpose(multiply(a, b))), show(multiply(transpose(b), transpose(a))));
    assert.ok(determinant(scale(a, 3)).equals(detA.mul(r(3n).pow(n))), "det(kA) = k^n det(A)");
    assert.equal(rank(a) === n, detA.sign !== 0);
    if (detA.sign !== 0) {
      assert.equal(show(multiply(a, inverse(a))), show(identity(n)));
      assert.equal(show(inverse(inverse(a))), show(a));
      const rhs = Array.from({ length: n }, () => Math.floor(rand() * 19) - 9);
      const x = solveLinear(a, rhs);
      assert.equal(show(multiply(a, x.map((v) => [v]))), show(rhs.map((v) => [v])));
    } else {
      assert.throws(() => inverse(a), /singular/);
    }
  }
});

test("inputs are never modified and results are independent copies", () => {
  const a = [[2, 1], [1, 3]];
  const b = [[1, 0], [0, 1]];
  const rhs = [5, 10];
  const before = structuredClone([a, b, rhs]);
  for (const f of [() => add(a, b), () => subtract(a, b), () => scale(a, 2), () => multiply(a, b), () => transpose(a),
    () => inverse(a), () => rref(a), () => rank(a), () => determinant(a), () => solveLinear(a, rhs)]) {
    f();
  }
  assert.deepEqual([a, b, rhs], before);
  const t = transpose(a);
  t[0][0] = "changed";
  assert.equal(show(transpose(a)), "[[2, 1], [1, 3]]");
  const i1 = identity(2);
  i1[0][0] = "changed";
  assert.equal(formatMatrix(identity(2)), "[[1, 0], [0, 1]]");
});

// ---- REPL matrix commands, driven through a child process

const REPL = fileURLToPath(new URL("./repl.mjs", import.meta.url));

function run(input, args = []) {
  const result = spawnSync(process.execPath, [REPL, ...args], {
    input: input.join("\n") + "\n",
    encoding: "utf8",
    timeout: 10_000,
  });
  assert.equal(result.error, undefined, "child process failed to run");
  return result;
}

test("repl :det, :inv, :rank, :transpose and :rref", () => {
  const out = run([
    ":det [[1, 2], [3, 4]]",
    ":inv [[1, 2], [3, 4]]",
    ":rank [[1, 2, 3], [4, 5, 6], [7, 8, 9]]",
    ":transpose [[1, 2, 3], [4, 5, 6]]",
    ":rref [[1, 2, 3], [4, 5, 6]]",
    ":det [[6, 1, 1], [4, -2, 5], [2, 8, 7]]",
  ]);
  assert.equal(
    out.stdout,
    "-2\n[[-2, 1], [3/2, -1/2]]\n2\n[[1, 4], [2, 5], [3, 6]]\n[[1, 0, -1], [0, 1, 2]]\n-306\n",
  );
  assert.equal(out.stderr, "");
  assert.equal(out.status, 0);
});

test("repl :add, :sub, :mul and :linsolve", () => {
  const out = run([
    ":add [[1, 2], [3, 4]] [[5, 6], [7, 8]]",
    ":sub [[1, 2], [3, 4]] [[5, 6], [7, 8]]",
    ":mul [[1, 2], [3, 4]] [[0, 1], [1, 0]]",
    ":linsolve [[2, 1], [1, 3]] [5, 10]",
    ":linsolve [[2, 1], [1, 3]] [[5], [10]]",
  ]);
  assert.equal(out.stdout, "[[6, 8], [10, 12]]\n[[-4, -4], [-4, -4]]\n[[2, 1], [4, 3]]\n[1, 3]\n[1, 3]\n");
  assert.equal(out.stderr, "");
});

test("repl matrix entries are expressions evaluated exactly, with variables and functions", () => {
  const out = run([
    ":det [[1/2, 1/3], [1/4, 1/5]]",
    ":set k 2",
    ":det [[k, 0], [0, sqrt(4)]]",
    "f(x) = x^2",
    ":mul [[f(3), 1], [0, 1]] [[1], [k*2]]",
    ":inv [[1+1, 0], [0, 2^2]]",
    ":linsolve [[1/2, 1/3], [1/4, 1/5]] [1, 1]",
  ]);
  assert.equal(out.stdout, "1/60\nk = 2\n4\ndefined f(x)\n[[13], [4]]\n[[1/2, 0], [0, 1/4]]\n[-8, 15]\n");
  assert.equal(out.stderr, "");
  const exact = run([":set k 1/3", ":inv [[k, 0], [0, 1]]"], ["--exact"]);
  assert.equal(exact.stdout, "k = 1/3\n[[3, 0], [0, 1]]\n");
});

test("repl matrix commands report usage and errors, and are listed in :help", () => {
  const out = run([
    ":det",
    ":det [[1]] [[2]]",
    ":mul [[1]]",
    ":inv [[1, 2], [2, 4]]",
    ":mul [[1, 2, 3]] [[1, 2, 3]]",
    ":det [[1, 2], [3]]",
    ":det [1, 2]",
    ":det [[1, 2",
    ":det [[sin(1)]]",
    ":det [[y]]",
    ":linsolve [[1, 2], [2, 4]] [3, 7]",
    ":det [[f(x) = x]]",
    ":funcs",
    "7",
  ]);
  assert.equal(out.stdout, "(no user-defined functions)\n7\n"); // the rejected definition was not registered
  const errs = out.stderr.trim().split("\n");
  assert.equal(errs.length, 12);
  assert.equal(errs[0], "error: usage: :det MATRIX");
  assert.equal(errs[1], "error: usage: :det MATRIX");
  assert.equal(errs[2], "error: usage: :mul MATRIX MATRIX");
  assert.equal(errs[3], "error: Matrix is singular");
  assert.match(errs[4], /Cannot multiply a 1x3 and a 1x3 matrix/);
  assert.match(errs[5], /expected a matrix/);
  assert.match(errs[6], /expected a matrix/);
  assert.match(errs[7], /Missing "\]"/);
  assert.match(errs[8], /sin is not available in exact mode/);
  assert.match(errs[9], /Undefined variable "y"/);
  assert.match(errs[10], /no unique solution/);
  assert.match(errs[11], /matrix entries must be expressions/);
  const help = run([":help"]).stdout;
  assert.match(help, /:det M/);
  assert.match(help, /:linsolve M V/);
  assert.match(help, /:mul M N/);
});
