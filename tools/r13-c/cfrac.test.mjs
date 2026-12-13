import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  continuedFraction,
  fromContinuedFraction,
  convergents,
  approximate,
  sqrtContinuedFraction,
  pell,
  formatContinuedFraction,
  formatPeriodic,
  parseContinuedFraction,
  Fraction,
} from './calc.mjs';

const cf = (v) => formatContinuedFraction(continuedFraction(v));
const strs = (list) => list.map(String);

function randomFractions(count, seed) {
  let state = seed;
  const next = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
  return Array.from({ length: count }, () => new Fraction(BigInt(Math.floor(next() * 2001) - 1000), BigInt(1 + Math.floor(next() * 500))));
}

// ------------------------------------------------------------------ expansion

test('continuedFraction expands rationals', () => {
  assert.equal(cf('415/93'), '[4; 2, 6, 7]');
  assert.equal(cf('649/200'), '[3; 4, 12, 4]');
  assert.equal(cf('3/1'), '[3]');
  assert.equal(cf(0), '[0]');
  assert.equal(cf('1/2'), '[0; 2]');
  assert.equal(cf('3.14159'), '[3; 7, 15, 1, 25, 1, 7, 4]');
  assert.deepEqual(continuedFraction(5), [5n]);
});

test('negative numbers use a floor first term', () => {
  assert.equal(cf('-7/3'), '[-3; 1, 2]');
  assert.equal(cf('-1/2'), '[-1; 2]');
  assert.equal(cf(-4), '[-4]');
  assert.equal(fromContinuedFraction(continuedFraction('-7/3')).toString(), '-7/3');
});

test('fromContinuedFraction rebuilds the fraction', () => {
  assert.equal(fromContinuedFraction([4, 2, 6, 7]).toString(), '415/93');
  assert.equal(fromContinuedFraction([0, 2]).toString(), '1/2');
  assert.equal(fromContinuedFraction([7]).toString(), '7');
  assert.equal(fromContinuedFraction([1n, 1n, 1n, 1n, 1n]).toString(), '8/5'); // golden ratio convergent
  assert.equal(fromContinuedFraction(['3', '7', 15]).toString(), '333/106');
});

test('expansion and rebuilding are inverse on random fractions', () => {
  for (const f of randomFractions(200, 5)) {
    const terms = continuedFraction(f);
    assert.ok(fromContinuedFraction(terms).equals(f), String(f));
    assert.ok(terms.slice(1).every((a) => a >= 1n));
    if (terms.length > 1) assert.ok(terms.at(-1) > 1n, 'canonical form ends in a term above 1');
  }
});

test('fromContinuedFraction validates its terms', () => {
  assert.throws(() => fromContinuedFraction([]), TypeError);
  assert.throws(() => fromContinuedFraction('1;2'), TypeError);
  assert.throws(() => fromContinuedFraction([1, 0]), { name: 'RangeError', message: 'terms after the first must be positive integers' });
  assert.throws(() => fromContinuedFraction([1, -2]), RangeError);
  assert.throws(() => fromContinuedFraction([1.5]), RangeError);
  assert.throws(() => fromContinuedFraction([1, {}]), TypeError);
});

// ----------------------------------------------------------------- convergents

test('convergents are exact and alternate around the value', () => {
  assert.deepEqual(strs(convergents('415/93')), ['4', '9/2', '58/13', '415/93']);
  assert.deepEqual(strs(convergents('3.14159265')).slice(0, 4), ['3', '22/7', '333/106', '355/113']);
  const target = new Fraction(355n, 113n).add(new Fraction(1n, 100000n));
  const cs = convergents(target);
  cs.slice(0, -1).forEach((c, i) => assert.equal(c.cmp(target) < 0, i % 2 === 0, `convergent ${i} on the wrong side`));
  assert.ok(cs.at(-1).equals(target));
});

test('consecutive convergents satisfy p*q\' - p\'*q = +-1', () => {
  for (const f of randomFractions(60, 9)) {
    const cs = convergents(f);
    for (let i = 1; i < cs.length; i++) {
      const det = cs[i].num * cs[i - 1].den - cs[i - 1].num * cs[i].den;
      assert.ok(det === 1n || det === -1n, `${f} at ${i}`);
    }
  }
});

// ------------------------------------------------------------------ approximate

test('approximate finds the best fraction under a denominator limit', () => {
  assert.equal(approximate('3.14159265', 1000).toString(), '355/113');
  assert.equal(approximate('3.14159265', 10).toString(), '22/7');
  assert.equal(approximate('3.14159265', 1).toString(), '3');
  assert.equal(approximate('0.333333', 10).toString(), '1/3');
  assert.equal(approximate('-3.14159265', 10).toString(), '-22/7');
  assert.equal(approximate('1/3', 10).toString(), '1/3'); // already within the limit
  assert.equal(approximate('0.6180339887', 100).toString(), '55/89');
});

test('approximate uses semiconvergents when they are closer', () => {
  // 1/2 and 1 are the candidates for 0.6 with denominator at most 2; 3/5 needs 5.
  assert.equal(approximate('0.6', 2).toString(), '1/2');
  assert.equal(approximate('0.6', 4).toString(), '2/3');
  assert.equal(approximate('0.6', 5).toString(), '3/5');
  assert.equal(approximate('1.4142135623', 5).toString(), '7/5');
  assert.equal(approximate('0.7', 3).toString(), '2/3');
});

test('approximate matches a brute-force search on random inputs', () => {
  const brute = (f, limit) => {
    let best = null;
    for (let q = 1n; q <= limit; q++) {
      for (const p of [(f.num * q) / f.den - 1n, (f.num * q) / f.den, (f.num * q) / f.den + 1n]) {
        const c = new Fraction(p, q);
        const err = c.sub(f).abs();
        if (best === null || err.cmp(best.err) < 0) best = { c, err };
      }
    }
    return best.c;
  };
  for (const f of randomFractions(120, 21)) {
    for (const limit of [1n, 2n, 5n, 12n, 37n]) {
      assert.equal(approximate(f, limit).toString(), brute(f, limit).toString(), `${f} with limit ${limit}`);
    }
  }
});

test('approximate validates the limit', () => {
  assert.throws(() => approximate('1/3', 0), { name: 'RangeError', message: 'maxDenominator must be at least 1' });
  assert.throws(() => approximate('1/3', 1.5), RangeError);
  assert.throws(() => approximate('1/3', {}), TypeError);
  assert.throws(() => approximate('abc', 5), SyntaxError);
});

// ----------------------------------------------------------------------- sqrt

test('sqrtContinuedFraction finds the periodic expansion', () => {
  assert.equal(formatPeriodic(sqrtContinuedFraction(2)), '[1; (2)]');
  assert.equal(formatPeriodic(sqrtContinuedFraction(3)), '[1; (1, 2)]');
  assert.equal(formatPeriodic(sqrtContinuedFraction(23)), '[4; (1, 3, 1, 8)]');
  assert.equal(formatPeriodic(sqrtContinuedFraction(114)), '[10; (1, 2, 10, 2, 1, 20)]');
  assert.equal(formatPeriodic(sqrtContinuedFraction(49)), '[7]');
  assert.equal(formatPeriodic(sqrtContinuedFraction(0)), '[0]');
  assert.deepEqual(sqrtContinuedFraction(23), { first: 4n, period: [1n, 3n, 1n, 8n] });
});

test('square-root periods end with twice the first term and are palindromic', () => {
  for (let n = 2; n < 300; n++) {
    const { first, period } = sqrtContinuedFraction(n);
    if (period.length === 0) continue;
    assert.equal(period.at(-1), 2n * first, `sqrt(${n})`);
    const body = period.slice(0, -1);
    assert.deepEqual(body, [...body].reverse(), `sqrt(${n}) period is a palindrome`);
  }
});

test('square-root convergents approach sqrt(n)', () => {
  const { first, period } = sqrtContinuedFraction(2);
  const terms = [first, ...Array(5).fill(period[0])]; // [1; 2, 2, 2, 2, 2]
  const last = fromContinuedFraction(terms);
  assert.equal(last.toString(), '99/70');
  assert.ok(last.mul(last).sub(2).abs().cmp('1/4900') <= 0);
});

test('sqrtContinuedFraction handles big inputs and validates n', () => {
  const { first, period } = sqrtContinuedFraction(10n ** 20n + 1n);
  assert.equal(first, 10n ** 10n);
  assert.deepEqual(period, [20000000000n]);
  assert.throws(() => sqrtContinuedFraction(-1), RangeError);
  assert.throws(() => sqrtContinuedFraction(1.5), RangeError);
  assert.throws(() => sqrtContinuedFraction('x'), TypeError);
});

// ----------------------------------------------------------------------- pell

test('pell finds the fundamental solution', () => {
  assert.deepEqual(pell(2), { x: 3n, y: 2n });
  assert.deepEqual(pell(3), { x: 2n, y: 1n });
  assert.deepEqual(pell(13), { x: 649n, y: 180n });
  assert.deepEqual(pell(61), { x: 1766319049n, y: 226153980n });
  assert.deepEqual(pell(109), { x: 158070671986249n, y: 15140424455100n });
});

test('pell solutions satisfy the equation and are minimal', () => {
  for (let n = 2; n <= 120; n++) {
    if (Number.isInteger(Math.sqrt(n))) continue;
    const { x, y } = pell(n);
    assert.equal(x * x - BigInt(n) * y * y, 1n, `n = ${n}`);
  }
  for (const n of [2, 3, 5, 6, 7, 8, 10, 11, 12, 14, 15]) {
    const { y } = pell(n);
    for (let t = 1n; t < y; t++) {
      const x2 = 1n + BigInt(n) * t * t;
      const x = BigInt(Math.round(Math.sqrt(Number(x2))));
      assert.notEqual(x * x, x2, `n = ${n} has a smaller solution y = ${t}`);
    }
  }
});

test('pell handles very large solutions and rejects squares', () => {
  const { x, y } = pell(991);
  assert.equal(x.toString().length, 30);
  assert.equal(x * x - 991n * y * y, 1n);
  assert.throws(() => pell(4), { name: 'RangeError', message: 'n must be a positive non-square integer' });
  assert.throws(() => pell(1), RangeError);
  assert.throws(() => pell(0), RangeError);
  assert.throws(() => pell(-5), RangeError);
});

// ------------------------------------------------------------------- formatting

test('format and parse round-trip', () => {
  assert.equal(formatContinuedFraction([4n, 2n, 6n, 7n]), '[4; 2, 6, 7]');
  assert.equal(formatContinuedFraction([9]), '[9]');
  assert.equal(formatContinuedFraction([-3, 1, 2]), '[-3; 1, 2]');
  assert.deepEqual(parseContinuedFraction('[4; 2, 6, 7]'), [4n, 2n, 6n, 7n]);
  assert.deepEqual(parseContinuedFraction('[4, 2, 6, 7]'), [4n, 2n, 6n, 7n]);
  assert.deepEqual(parseContinuedFraction(' 3; 7, 15 '), [3n, 7n, 15n]);
  assert.deepEqual(parseContinuedFraction('[-2]'), [-2n]);
  for (const f of randomFractions(30, 3)) {
    assert.deepEqual(parseContinuedFraction(cf(f)), continuedFraction(f));
  }
});

test('parseContinuedFraction rejects malformed text', () => {
  for (const bad of ['', '[]', '[1;]', '[a]', '[1.5; 2]', '[1; 2,, 3]', 'x']) {
    assert.throws(() => parseContinuedFraction(bad), SyntaxError, `should reject "${bad}"`);
  }
  assert.throws(() => parseContinuedFraction('[1; 0]'), RangeError);
  assert.throws(() => parseContinuedFraction(5), TypeError);
});

// ----------------------------------------------------------------------- REPL

const REPL = fileURLToPath(new URL('./repl.mjs', import.meta.url));
const runRepl = (...input) => {
  const r = spawnSync(process.execPath, [REPL], { input: `${input.join('\n')}\n`, encoding: 'utf8', timeout: 10_000 });
  return { code: r.status, out: r.stdout.split('\n').filter(Boolean), err: r.stderr.split('\n').filter(Boolean) };
};

test('REPL :cf runs every operation', () => {
  const { code, out, err } = runRepl(
    ':cf expand 415/93',
    ':cf expand -7/3',
    ':cf convergents 415/93',
    ':cf value [4; 2, 6, 7]',
    ':cf sqrt 23',
    ':cf approx 3.14159265 max 1000',
    ':cf pell 61',
  );
  assert.equal(code, 0);
  assert.deepEqual(err, []);
  assert.deepEqual(out, ['[4; 2, 6, 7]', '[-3; 1, 2]', '4, 9/2, 58/13, 415/93', '415/93', '[4; (1, 3, 1, 8)]', '355/113', 'x = 1766319049, y = 226153980']);
});

test('REPL :cf reports usage problems and math errors', () => {
  const { code, out, err } = runRepl(':cf', ':cf foo 1', ':cf expand', ':cf approx 1/3', ':cf pell 4', ':cf value [1; 0]', ':cf value abc', ':cf approx 1/3 max 0');
  assert.equal(code, 0);
  assert.deepEqual(out, []);
  assert.equal(err.length, 8);
  assert.match(err[0], /usage: :cf <expand\|convergents/);
  assert.match(err[1], /unknown continued fraction operation "foo"/);
  assert.match(err[2], /usage: :cf expand <argument>/);
  assert.match(err[3], /usage: :cf approx <number> max <denominator>/);
  assert.match(err[4], /positive non-square/);
  assert.match(err[5], /terms after the first must be positive/);
  assert.match(err[6], /Invalid continued fraction "abc"/);
  assert.match(err[7], /maxDenominator must be at least 1/);
});
