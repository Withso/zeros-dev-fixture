import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { continued, Rational, CalcError } from "./calc.mjs";
import * as direct from "./continued.mjs";
import { createSession } from "./repl.mjs";

const {
  continuedFraction, fromContinuedFraction, convergents, bestApproximation, sqrtContinuedFraction, pell,
  eContinuedFraction, formatContinuedFraction, parseContinuedFraction,
} = continued;
const REPL = fileURLToPath(new URL("./repl.mjs", import.meta.url));
const r = (n, d = 1n) => new Rational(BigInt(n), BigInt(d));
const cf = (value, options) => formatContinuedFraction(continuedFraction(value, options));
const rejects = (fn, pattern) => assert.throws(fn, (e) => e instanceof CalcError && pattern.test(e.message));

test("the facade exports the continued module", () => {
  assert.equal(continued.pell, direct.pell);
});

test("continuedFraction of fractions", () => {
  assert.equal(cf(r(355, 113)), "[3; 7, 16]");
  assert.equal(cf(r(22, 7)), "[3; 7]");
  assert.equal(cf(r(415, 93)), "[4; 2, 6, 7]");
  assert.equal(cf(r(1, 3)), "[0; 3]");
  assert.equal(cf(r(5)), "[5]");
  assert.equal(cf(0), "[0]");
  assert.equal(cf(7n), "[7]");
  assert.equal(cf(r(13, 8)), "[1; 1, 1, 1, 2]");
  assert.ok(continuedFraction(r(355, 113)).every((t) => typeof t === "bigint"));
});

test("negative numbers have a negative first term and positive others", () => {
  assert.equal(cf(r(-7, 3)), "[-3; 1, 2]");
  assert.equal(cf(r(-1, 2)), "[-1; 2]");
  assert.equal(cf(-5), "[-5]");
  assert.equal(String(fromContinuedFraction(continuedFraction(r(-7, 3)))), "-7/3");
  assert.equal(cf(r(-355, 113)), "[-4; 1, 6, 16]");
});

test("a Number is read as its shortest decimal", () => {
  assert.equal(cf(0.1), "[0; 10]");
  assert.equal(cf(0.5), "[0; 2]");
  assert.equal(cf(3.14159), "[3; 7, 15, 1, 25, 1, 7, 4]");
  assert.equal(cf(2.5), "[2; 2]");
  assert.equal(cf(1e21), "[1000000000000000000000]");
});

test("the expansion is canonical: the last term is above 1", () => {
  for (const [n, d] of [[7, 3], [355, 113], [1, 1000], [999, 1000], [123456789, 987654321], [10, 4]]) {
    const terms = continuedFraction(r(n, d));
    assert.ok(terms.length === 1 || terms.at(-1) > 1n, `${n}/${d}`);
    assert.ok(terms.slice(1).every((t) => t >= 1n));
  }
});

test("maxTerms throws unless truncate is set", () => {
  assert.equal(continuedFraction(r(13, 8)).length, 5);
  rejects(() => continuedFraction(r(13, 8), { maxTerms: 4 }), /more than 4 terms/);
  assert.equal(cf(r(13, 8), { maxTerms: 5 }), "[1; 1, 1, 1, 2]");
  assert.equal(cf(r(13, 8), { maxTerms: 3, truncate: true }), "[1; 1, 1]");
  rejects(() => continuedFraction(1, { maxTerms: 0 }), /maxTerms/);
  rejects(() => continuedFraction(1, { maxTerms: 1.5 }), /maxTerms/);
});

test("fromContinuedFraction is the exact inverse", () => {
  assert.equal(String(fromContinuedFraction([3, 7, 16])), "355/113");
  assert.equal(String(fromContinuedFraction([0, 3])), "1/3");
  assert.equal(String(fromContinuedFraction([5])), "5");
  assert.equal(String(fromContinuedFraction([-3, 1, 2])), "-7/3");
  assert.equal(String(fromContinuedFraction([3n, 7n, 15n, 1n])), "355/113");
  assert.equal(String(fromContinuedFraction([1, 2, 2, 2, 2])), "41/29");
  assert.equal(String(fromContinuedFraction([1, 1, 1, 1, 1, 1, 1, 1, 1, 1])), "89/55");
});

test("round trip on random fractions", () => {
  let state = 99;
  const next = () => (state = (state * 1103515245 + 12345) % 2147483648);
  for (let i = 0; i < 200; i++) {
    const value = r((next() % 200001) - 100000, 1 + (next() % 99999));
    assert.equal(String(fromContinuedFraction(continuedFraction(value))), String(value));
  }
  const big = new Rational(2n ** 200n + 1n, 3n ** 100n);
  assert.ok(fromContinuedFraction(continuedFraction(big)).equals(big));
});

test("fromContinuedFraction rejects bad terms", () => {
  rejects(() => fromContinuedFraction([]), /non-empty/);
  rejects(() => fromContinuedFraction([1, 0]), /Term 1 must be at least 1 but got 0/);
  rejects(() => fromContinuedFraction([1, 2, -1]), /Term 2 must be at least 1/);
  rejects(() => fromContinuedFraction([1.5]), /must be an integer/);
  rejects(() => fromContinuedFraction([1, r(1, 2)]), /must be an integer/);
  rejects(() => fromContinuedFraction("3"), /non-empty/);
  assert.equal(String(fromContinuedFraction([-2, 1])), "-1");
});

test("convergents", () => {
  assert.equal(convergents(r(355, 113)).join(" "), "3 22/7 355/113");
  assert.equal(convergents([1, 2, 2, 2]).join(" "), "1 3/2 7/5 17/12");
  assert.equal(convergents(Math.PI, { count: 5 }).join(" "), "3 22/7 333/106 355/113 103993/33102");
  assert.equal(convergents([1, 2, 2, 2], { count: 2 }).join(" "), "1 3/2");
  assert.equal(convergents(r(-7, 3)).join(" "), "-3 -2 -7/3");
  assert.ok(convergents(r(355, 113)).at(-1).equals(r(355, 113)));
  rejects(() => convergents([1, 2], { count: 0 }), /maxTerms/);
});

test("convergents alternate around the value and each is closer than the last", () => {
  const value = r(103993, 33102);
  const list = convergents(Math.PI, { count: 8 });
  list.forEach((c, i) => assert.equal(c.compare(Rational.from(Math.PI)) < 0, i % 2 === 0, String(c)));
  for (let i = 1; i < list.length; i++) {
    assert.ok(list[i].sub(Rational.from(Math.PI)).abs().compare(list[i - 1].sub(Rational.from(Math.PI)).abs()) < 0);
  }
  assert.ok(value.equals(list[4]));
});

test("bestApproximation picks the closest fraction under a denominator bound", () => {
  assert.equal(String(bestApproximation(Math.PI, 1000)), "355/113");
  assert.equal(String(bestApproximation(Math.PI, 10)), "22/7");
  assert.equal(String(bestApproximation(Math.PI, 7)), "22/7");
  assert.equal(String(bestApproximation(Math.PI, 6)), "19/6");
  assert.equal(String(bestApproximation(Math.PI, 1)), "3");
  assert.equal(String(bestApproximation(Math.PI, 1e6)), "3126535/995207");
  assert.equal(String(bestApproximation(-Math.PI, 100)), "-311/99");
  assert.equal(String(bestApproximation(0.3333, 10)), "1/3");
  assert.equal(String(bestApproximation(r(1, 3), 1)), "0");
  assert.equal(String(bestApproximation(r(5, 7), 100)), "5/7");
  assert.equal(String(bestApproximation(0.1 + 0.2, 100)), "3/10");
});

test("bestApproximation breaks exact ties toward the convergent", () => {
  assert.equal(String(bestApproximation(0.5, 1)), "0");
  assert.equal(String(bestApproximation(1.5, 1)), "1");
  assert.equal(String(bestApproximation(2.5, 1)), "2");
  assert.equal(String(bestApproximation(0.25, 2)), "0");
  assert.equal(String(bestApproximation(-0.5, 1)), "-1");
});

test("bestApproximation really is the best (brute force check)", () => {
  const target = r(2718281828, 1000000000);
  for (const limit of [1, 2, 5, 12, 40, 100, 333]) {
    const best = bestApproximation(target, limit);
    assert.ok(best.den <= BigInt(limit));
    const error = best.sub(target).abs();
    for (let q = 1; q <= limit; q++) {
      const p = (target.num * BigInt(q)) / target.den; // floor candidate; also try p + 1
      for (const candidate of [new Rational(p, BigInt(q)), new Rational(p + 1n, BigInt(q))]) {
        assert.ok(error.compare(candidate.sub(target).abs()) <= 0, `limit ${limit}: ${candidate} beats ${best}`);
      }
    }
  }
});

test("bestApproximation rejects a bad bound", () => {
  rejects(() => bestApproximation(1.5, 0), /at least 1/);
  rejects(() => bestApproximation(1.5, -3), /at least 1/);
  rejects(() => bestApproximation(1.5, 2.5), /must be an integer/);
  assert.throws(() => bestApproximation("1", 5), TypeError);
  rejects(() => bestApproximation(NaN, 5), /non-finite/);
});

test("sqrtContinuedFraction gives the periodic expansion", () => {
  assert.deepEqual(sqrtContinuedFraction(2), { a0: 1n, period: [2n] });
  assert.deepEqual(sqrtContinuedFraction(3), { a0: 1n, period: [1n, 2n] });
  assert.deepEqual(sqrtContinuedFraction(14), { a0: 3n, period: [1n, 2n, 1n, 6n] });
  assert.deepEqual(sqrtContinuedFraction(9), { a0: 3n, period: [] });
  assert.deepEqual(sqrtContinuedFraction(1), { a0: 1n, period: [] });
  assert.equal(formatContinuedFraction(sqrtContinuedFraction(61)), "[7; (1, 4, 3, 1, 2, 2, 1, 3, 4, 1, 14)]");
  assert.equal(sqrtContinuedFraction(94).period.length, 16);
  for (const n of [2, 3, 5, 7, 13, 61, 97, 1000]) {
    const { a0, period } = sqrtContinuedFraction(n);
    assert.equal(period.at(-1), 2n * a0, String(n));
    assert.ok(period.slice(0, -1).join() === [...period.slice(0, -1)].reverse().join(), `palindrome ${n}`);
  }
  rejects(() => sqrtContinuedFraction(0), /positive integer/);
  rejects(() => sqrtContinuedFraction(-5), /positive integer/);
  rejects(() => sqrtContinuedFraction(2.5), /must be an integer/);
});

test("the convergents of sqrt(n) approach sqrt(n)", () => {
  const { a0, period } = sqrtContinuedFraction(2);
  const terms = [a0, ...Array(20).fill(period[0])];
  const last = convergents(terms).at(-1);
  assert.ok(Math.abs(last.toNumber() - Math.SQRT2) < 1e-15);
  assert.equal(convergents(terms).slice(0, 5).join(" "), "1 3/2 7/5 17/12 41/29");
});

test("pell solves x^2 - n*y^2 = 1 with the smallest solution", () => {
  assert.deepEqual(pell(2), { x: 3n, y: 2n });
  assert.deepEqual(pell(3), { x: 2n, y: 1n });
  assert.deepEqual(pell(5), { x: 9n, y: 4n });
  assert.deepEqual(pell(7), { x: 8n, y: 3n });
  assert.deepEqual(pell(13), { x: 649n, y: 180n });
  assert.deepEqual(pell(61), { x: 1766319049n, y: 226153980n });
  assert.equal(pell(991).x, 379516400906811930638014896080n);
  assert.equal(pell(991).y, 12055735790331359447442538767n);
});

test("pell solutions satisfy the equation and nothing smaller does", () => {
  for (let n = 2; n <= 150; n++) {
    if (Number.isInteger(Math.sqrt(n))) continue;
    const { x, y } = pell(n);
    assert.equal(x * x - BigInt(n) * y * y, 1n, `n = ${n}`);
    if (y < 2000n) {
      for (let yy = 1n; yy < y; yy++) {
        const t = BigInt(n) * yy * yy + 1n;
        const s = BigInt(Math.round(Math.sqrt(Number(t))));
        assert.notEqual(s * s, t, `n = ${n}, y = ${yy}`);
      }
    }
  }
  rejects(() => pell(4), /no solution in positive integers \(4 is a perfect square\)/);
  rejects(() => pell(1), /perfect square/);
  rejects(() => pell(0), /positive integer/);
});

test("eContinuedFraction", () => {
  assert.equal(formatContinuedFraction(eContinuedFraction(12)), "[2; 1, 2, 1, 1, 4, 1, 1, 6, 1, 1, 8]");
  assert.equal(formatContinuedFraction(eContinuedFraction(1)), "[2]");
  assert.equal(convergents(eContinuedFraction(10)).at(-1).toString(), "1457/536");
  assert.ok(Math.abs(convergents(eContinuedFraction(20)).at(-1).toNumber() - Math.E) < 1e-12);
  rejects(() => eContinuedFraction(0), /count/);
  rejects(() => eContinuedFraction(1001), /count/);
});

test("formatContinuedFraction and parseContinuedFraction", () => {
  assert.equal(formatContinuedFraction([3n, 7n, 15n, 1n]), "[3; 7, 15, 1]");
  assert.equal(formatContinuedFraction([5]), "[5]");
  assert.equal(formatContinuedFraction([-3, 1, 2]), "[-3; 1, 2]");
  assert.equal(formatContinuedFraction({ a0: 1n, period: [2n] }), "[1; (2)]");
  assert.equal(formatContinuedFraction({ a0: 3n, period: [] }), "[3]");
  rejects(() => formatContinuedFraction([]), /non-empty/);
  assert.deepEqual(parseContinuedFraction("[3; 7, 15, 1]"), [3n, 7n, 15n, 1n]);
  assert.deepEqual(parseContinuedFraction("[3, 7, 15, 1]"), [3n, 7n, 15n, 1n]);
  assert.deepEqual(parseContinuedFraction(" [ -2 ] "), [-2n]);
  assert.deepEqual(parseContinuedFraction(formatContinuedFraction(continuedFraction(r(355, 113)))), [3n, 7n, 16n]);
  rejects(() => parseContinuedFraction("[]"), /Invalid continued fraction/);
  rejects(() => parseContinuedFraction("3; 7"), /Invalid continued fraction/);
  rejects(() => parseContinuedFraction("[1; x]"), /Invalid term "x"/);
  rejects(() => parseContinuedFraction("[1; 0]"), /Term 1 must be at least 1/);
  rejects(() => parseContinuedFraction("[1.5]"), /Invalid term "1.5"/);
  assert.throws(() => parseContinuedFraction(5), TypeError);
});

test("bad values are rejected", () => {
  rejects(() => continuedFraction(NaN), /non-finite/);
  rejects(() => continuedFraction(Infinity), /non-finite/);
  assert.throws(() => continuedFraction("1"), TypeError);
  assert.throws(() => convergents(null), TypeError);
});

test("REPL :cf, :convergents and :approx", () => {
  const session = createSession();
  assert.deepEqual(session.handle(":cf 355/113").out, ["[3; 7, 16]"]);
  assert.deepEqual(session.handle(":cf 22/7").out, ["[3; 7]"]);
  assert.deepEqual(session.handle(":cf pi, 6").out, ["[3; 7, 15, 1, 292, 1]"]);
  assert.deepEqual(session.handle(":cf -7/3").out, ["[-3; 1, 2]"]);
  assert.deepEqual(session.handle(":convergents 355/113").out, ["3 22/7 355/113"]);
  assert.deepEqual(session.handle(":convergents pi, 5").out, ["3 22/7 333/106 355/113 103993/33102"]);
  assert.deepEqual(session.handle(":approx pi, 1000").out, ["355/113 (error 2.66764189301e-7)"]);
  assert.deepEqual(session.handle(":approx 1/3, 10").out, ["1/3 (exact)"]);
  assert.deepEqual(session.handle(":approx 0.3333, 10").out, ["1/3 (error 0.0000333333333333)"]);
});

test("REPL :cfsqrt and :pell", () => {
  const session = createSession();
  assert.deepEqual(session.handle(":cfsqrt 14").out, ["[3; (1, 2, 1, 6)]"]);
  assert.deepEqual(session.handle(":cfsqrt 9").out, ["[3]"]);
  assert.deepEqual(session.handle(":pell 61").out, ["x = 1766319049, y = 226153980"]);
  assert.deepEqual(session.handle(":pell 2").out, ["x = 3, y = 2"]);
  session.handle(":set n 13");
  assert.deepEqual(session.handle(":pell n").out, ["x = 649, y = 180"]);
  assert.deepEqual(session.handle(":cfsqrt n * 2").out, ["[5; (10)]"]);
});

test("REPL continued fraction commands in exact mode", () => {
  const session = createSession({ exact: true });
  assert.deepEqual(session.handle(":cf 355/113").out, ["[3; 7, 16]"]);
  assert.deepEqual(session.handle(":cf 1/3 + 1/6").out, ["[0; 2]"]);
  assert.deepEqual(session.handle(":approx 10/7, 3").out, ["3/2 (error 0.0714285714286)"]);
  assert.deepEqual(session.handle(":convergents 415/93").out, ["4 9/2 58/13 415/93"]);
});

test("REPL continued fraction commands report errors and usage", () => {
  const session = createSession();
  assert.match(session.handle(":cf").err[0], /^error: usage: :cf EXPR or EXPR, N/);
  assert.match(session.handle(":cf 1, 2, 3").err[0], /^error: usage: :cf/);
  assert.match(session.handle(":approx 1").err[0], /^error: usage: :approx EXPR, MAXDENOMINATOR/);
  assert.match(session.handle(":approx 1.5, 0").err[0], /^error: maxDenominator must be at least 1/);
  assert.match(session.handle(":cf 1/0").err[0], /^error: Division by zero/);
  assert.match(session.handle(":cf pi, 0").err[0], /^error: maxTerms must be a positive integer/);
  assert.match(session.handle(":pell 4").err[0], /^error: x\^2 - 4\*y\^2 = 1 has no solution/);
  assert.match(session.handle(":cfsqrt 0").err[0], /^error: n must be a positive integer/);
  assert.match(session.handle(":pell").err[0], /^error: usage: :pell N/);
  assert.deepEqual(session.handle(":pell 3").out, ["x = 2, y = 1"]);
});

test("the REPL script prints continued fractions and :help lists the commands", () => {
  const input = [":cf 415/93", ":pell 13", ":approx pi, 100", ":pell 9", ""].join("\n");
  const run = spawnSync(process.execPath, [REPL], { input, encoding: "utf8" });
  assert.equal(run.status, 0);
  assert.equal(run.stdout, "[4; 2, 6, 7]\nx = 649, y = 180\n311/99 (error 0.000178512175652)\n");
  assert.match(run.stderr, /^error: x\^2 - 9\*y\^2 = 1 has no solution/);
  const help = createSession().handle(":help").out[0];
  assert.match(help, /:cf EXPR/);
  assert.match(help, /:pell N/);
});
