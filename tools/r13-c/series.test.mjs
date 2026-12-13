import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  sumSeries,
  productSeries,
  closedFormSum,
  arithmeticSum,
  geometricSum,
  recurrenceTerms,
  nthTerm,
  characteristicPolynomial,
  Polynomial,
  Fraction,
  CalcSyntaxError,
  CalcEvalError,
} from './calc.mjs';

const strs = (list) => list.map(String);

// ---------------------------------------------------------------- sum / product

test('sumSeries adds an expression over an integer range', () => {
  assert.equal(sumSeries('k', 'k', 1, 100).toString(), '5050');
  assert.equal(sumSeries('k^2', 'k', 1, 10).toString(), '385');
  assert.equal(sumSeries('2^k', 'k', 0, 10).toString(), '2047');
  assert.equal(sumSeries('1/k', 'k', 1, 5).toString(), '137/60');
  assert.equal(sumSeries('1/(k*(k+1))', 'k', 1, 99).toString(), '99/100'); // telescopes to n/(n+1)
  assert.equal(sumSeries('k', 'k', -3, 3).toString(), '0');
  assert.equal(sumSeries('7', 'j', 1, 6).toString(), '42');
});

test('sumSeries accepts empty ranges, text bounds and extra variables', () => {
  assert.equal(sumSeries('k', 'k', 5, 1).toString(), '0');
  assert.equal(sumSeries('k', 'k', '1', '4').toString(), '10');
  assert.equal(sumSeries('k', 'k', 1n, 4n).toString(), '10');
  assert.equal(sumSeries('k*m + c', 'k', 1, 4, { vars: { m: 2, c: '1/2' } }).toString(), '22');
  assert.equal(sumSeries('sqrt(k^2)', 'k', 1, 3).toString(), '6'); // exact builtins work
});

test('productSeries multiplies, with 1 for an empty range', () => {
  assert.equal(productSeries('k', 'k', 1, 20).toString(), '2432902008176640000');
  assert.equal(productSeries('(k+1)/k', 'k', 1, 9).toString(), '10'); // telescopes to n + 1
  assert.equal(productSeries('k', 'k', 4, 3).toString(), '1');
  assert.equal(productSeries('k', 'k', 0, 5).toString(), '0');
  assert.equal(productSeries('2', 'k', 1, 10).toString(), '1024');
});

test('sum and product validate their arguments', () => {
  assert.throws(() => sumSeries(5, 'k', 1, 2), TypeError);
  assert.throws(() => sumSeries('k', '1k', 1, 2), TypeError);
  assert.throws(() => sumSeries('k', 'k', '1/2', 3), { name: 'RangeError', message: 'from must be an integer' });
  assert.throws(() => sumSeries('k', 'k', 1, 2.5), RangeError);
  assert.throws(() => sumSeries('k', 'k', 1, 5000), { name: 'RangeError', message: 'At most 2000 terms are supported' });
  assert.throws(() => sumSeries('k +', 'k', 1, 3), CalcSyntaxError);
  assert.throws(() => sumSeries('k + z', 'k', 1, 3), CalcEvalError);
  assert.throws(() => sumSeries('1/(k-2)', 'k', 1, 3), /Division by zero/);
  assert.throws(() => productSeries('10^100', 'k', 1, 2000), /too large for exact arithmetic/);
});

// -------------------------------------------------------------- closed forms

test('closedFormSum finds the classic formulas', () => {
  assert.equal(closedFormSum('k').toString('n'), '(1/2)*n^2 + (1/2)*n');
  assert.equal(closedFormSum('k^2').toString('n'), '(1/3)*n^3 + (1/2)*n^2 + (1/6)*n');
  assert.equal(closedFormSum('k^3').toString('n'), '(1/4)*n^4 + (1/2)*n^3 + (1/4)*n^2');
  assert.equal(closedFormSum('2*k + 1').toString('n'), 'n^2 + 2*n');
  assert.equal(closedFormSum('5').toString('n'), '5*n');
  assert.equal(closedFormSum('0').toString('n'), '0');
});

test('closedFormSum agrees with direct summation', () => {
  for (const expr of ['k^2 - 3*k + 1', '(k+1)*(k+2)', 'k^4', '1/2*k^3 - 2']) {
    const formula = closedFormSum(expr);
    for (const n of [0, 1, 2, 7, 25]) {
      assert.equal(formula.evaluate(n).toString(), sumSeries(expr, 'k', 1, n).toString(), `${expr} at n = ${n}`);
    }
  }
});

test('closedFormSum supports other variable names and rejects non-polynomials', () => {
  assert.equal(closedFormSum('j^2', 'j').toString('n'), '(1/3)*n^3 + (1/2)*n^2 + (1/6)*n');
  assert.ok(closedFormSum('k') instanceof Polynomial);
  assert.throws(() => closedFormSum('sin(k)'), /not allowed in a polynomial/);
  assert.throws(() => closedFormSum('1/k'), /divided by a nonzero constant/);
  assert.throws(() => closedFormSum('k^25'), RangeError);
});

// ------------------------------------------------------ arithmetic / geometric

test('arithmeticSum uses n(2a + (n-1)d)/2', () => {
  assert.equal(arithmeticSum(1, 1, 100).toString(), '5050');
  assert.equal(arithmeticSum(1, 2, 10).toString(), '100');
  assert.equal(arithmeticSum('1/2', '1/3', 4).toString(), '4');
  assert.equal(arithmeticSum(5, 3, 0).toString(), '0');
  assert.equal(arithmeticSum(5, 3, 1).toString(), '5');
  assert.equal(arithmeticSum(10, -2, 6).toString(), '30');
  assert.throws(() => arithmeticSum(1, 1, -1), RangeError);
  assert.throws(() => arithmeticSum(1, 1, '1/2'), RangeError);
});

test('geometricSum sums convergent infinite series', () => {
  assert.equal(geometricSum(1, '1/2').toString(), '2');
  assert.equal(geometricSum(3, '-1/3').toString(), '9/4');
  assert.equal(geometricSum(1, '0.9').toString(), '10');
  assert.equal(geometricSum(5, 0).toString(), '5');
  assert.equal(geometricSum(0, 5).toString(), '0');
  assert.throws(() => geometricSum(1, 1), { name: 'RangeError', message: 'The series diverges (|ratio| must be less than 1)' });
  assert.throws(() => geometricSum(1, -2), RangeError);
});

// ----------------------------------------------------------------- recurrences

test('recurrenceTerms lists terms of a linear recurrence', () => {
  assert.deepEqual(strs(recurrenceTerms([0, 1], [1, 1], 10)), ['0', '1', '1', '2', '3', '5', '8', '13', '21', '34']);
  assert.deepEqual(strs(recurrenceTerms([2, 1], [1, 1], 7)), ['2', '1', '3', '4', '7', '11', '18']); // Lucas numbers
  assert.deepEqual(strs(recurrenceTerms([1], [2], 6)), ['1', '2', '4', '8', '16', '32']);
  assert.deepEqual(strs(recurrenceTerms([1, 1, 1], [1, 1, 1], 8)), ['1', '1', '1', '3', '5', '9', '17', '31']); // tribonacci
  assert.deepEqual(strs(recurrenceTerms([1], ['1/2'], 4)), ['1', '1/2', '1/4', '1/8']);
  assert.deepEqual(recurrenceTerms([5, 6], [1, 1], 1).map(String), ['5']);
  assert.deepEqual(recurrenceTerms([5, 6], [1, 1], 0), []);
});

test('recurrenceTerms validates its input', () => {
  assert.throws(() => recurrenceTerms([0, 1], [1], 5), { name: 'RangeError', message: 'Expected 1 initial values (one per coefficient), got 2' });
  assert.throws(() => recurrenceTerms([], [], 5), /at least one coefficient/);
  assert.throws(() => recurrenceTerms('01', [1, 1], 5), TypeError);
  assert.throws(() => recurrenceTerms([0, 1], [1, 1], -1), RangeError);
  assert.throws(() => recurrenceTerms([0, 1], [1, 1], 2001), /count must be an integer from 0 to 2000/);
  assert.throws(() => recurrenceTerms([0, 'x'], [1, 1], 5), SyntaxError);
});

test('nthTerm jumps straight to a term with matrix powers', () => {
  assert.equal(nthTerm([0, 1], [1, 1], 10), 55n);
  assert.equal(nthTerm([0, 1], [1, 1], 100), 354224848179261915075n);
  assert.equal(nthTerm([2, 1], [1, 1], 5), 11n);
  assert.equal(nthTerm([0, 1], [1, 1], 0), 0n);
  assert.equal(nthTerm([0, 1], [1, 1], 1), 1n);
  assert.equal(nthTerm([1], [3], 20), 3n ** 20n);
  assert.equal(nthTerm([1], [2], '10'), 1024n);
  assert.equal(nthTerm([0, 1], [2, -1], 7), 7n); // a(n) = 2a(n-1) - a(n-2) from 0, 1 is a(n) = n
  assert.equal(nthTerm([0, 1], [-1, 2], 7), 43n); // Jacobsthal-like: 0, 1, -1, 3, -5, 11, -21, 43
});

test('nthTerm matches recurrenceTerms on many recurrences', () => {
  const cases = [
    [[0, 1], [1, 1]],
    [[1, 1, 1], [1, 1, 1]],
    [[3, -1], [2, -3]],
    [[1, 2, 3, 4], [1, 0, -1, 2]],
    [[7], [-2]],
  ];
  for (const [initial, coefficients] of cases) {
    const list = recurrenceTerms(initial, coefficients, 40);
    for (const i of [0, 1, 3, 10, 39]) assert.equal(String(nthTerm(initial, coefficients, i)), String(list[i]), `${coefficients} index ${i}`);
  }
});

test('nthTerm handles large indexes and rejects bad input', () => {
  assert.equal(nthTerm([0, 1], [1, 1], 100000).toString().length, 20899);
  assert.throws(() => nthTerm([0, 1], [1000000007, 1], 100000), /Term is too large to compute/);
  assert.throws(() => nthTerm([0, 1], [1, 1], -1), RangeError);
  assert.throws(() => nthTerm([0, 1], ['1/2', 1], 5), /coefficients must be integers/);
  assert.throws(() => nthTerm(['1/2', 1], [1, 1], 5), /initial values must be integers/);
  assert.throws(() => nthTerm([0, 1], [1], 5), RangeError);
});

test('characteristicPolynomial builds x^k - c1 x^(k-1) - ... - ck', () => {
  assert.equal(characteristicPolynomial([1, 1]).toString(), 'x^2 - x - 1');
  assert.equal(characteristicPolynomial([3, -2]).toString(), 'x^2 - 3*x + 2');
  assert.equal(characteristicPolynomial([2]).toString(), 'x - 2');
  assert.deepEqual(characteristicPolynomial([3, -2]).rationalRoots().map(({ root }) => String(root)), ['1', '2']);
  assert.equal(characteristicPolynomial([1, 1]).rationalRoots().length, 0); // the golden ratio is irrational
  assert.throws(() => characteristicPolynomial([]), RangeError);
});

// ------------------------------------------------------------------ identities

test('sums are linear: sum(a*f + b*g) = a*sum(f) + b*sum(g)', () => {
  for (const [a, b] of [[2, 3], [-1, '1/2'], [0, 5]]) {
    const left = sumSeries(`${a}*k^2 + (${b})*(k+1)`, 'k', 1, 30);
    const right = sumSeries('k^2', 'k', 1, 30).mul(a).add(sumSeries('k+1', 'k', 1, 30).mul(b));
    assert.equal(left.toString(), right.toString());
  }
});

test('Faulhaber sums have the expected leading terms and values', () => {
  for (let p = 0; p <= 8; p++) {
    const formula = closedFormSum(`k^${p}`);
    assert.equal(formula.degree, p + 1);
    assert.equal(formula.leading.toString(), new Fraction(1n, BigInt(p + 1)).toString());
    assert.equal(formula.evaluate(10).toString(), sumSeries(`k^${p}`, 'k', 1, 10).toString());
  }
  assert.equal(closedFormSum('k^3').toString('n'), closedFormSum('k').pow(2).toString('n')); // sum of cubes = (sum)^2
});

test('finite geometric sums match the closed formula and approach the infinite sum', () => {
  const finite = sumSeries('(1/2)^k', 'k', 0, 30);
  assert.equal(finite.toString(), new Fraction(2n ** 31n - 1n, 2n ** 30n).toString());
  assert.ok(geometricSum(1, '1/2').sub(finite).cmp('1/1000000000') < 0);
  assert.equal(arithmeticSum(3, 4, 25).toString(), sumSeries('3 + 4*k', 'k', 0, 24).toString());
});

test('the characteristic polynomial annihilates its own recurrence', () => {
  // a(n) = 5a(n-1) - 6a(n-2) has roots 2 and 3, so every solution is A*2^n + B*3^n.
  const poly = characteristicPolynomial([5, -6]);
  assert.deepEqual(poly.rationalRoots().map(({ root }) => String(root)), ['2', '3']);
  const terms = recurrenceTerms([2, 5], [5, -6], 12); // 2^n + 3^n
  terms.forEach((t, n) => assert.equal(t.toString(), String(2 ** n + 3 ** n)));
  assert.equal(nthTerm([2, 5], [5, -6], 40), 2n ** 40n + 3n ** 40n);
});

// ----------------------------------------------------------------------- REPL

const REPL = fileURLToPath(new URL('./repl.mjs', import.meta.url));
const runRepl = (...input) => {
  const r = spawnSync(process.execPath, [REPL], { input: `${input.join('\n')}\n`, encoding: 'utf8', timeout: 10_000 });
  return { code: r.status, out: r.stdout.split('\n').filter(Boolean), err: r.stderr.split('\n').filter(Boolean) };
};

test('REPL :series runs every operation', () => {
  const { code, out, err } = runRepl(
    ':series sum k^2 for k from 1 to 10',
    ':series sum 1/(k*(k+1)) for k from 1 to 99',
    ':series product k for k from 1 to 20',
    ':series closed k^2',
    ':series closed 2*j+1 for j',
    ':series recur 0,1 by 1,1 first 10',
    ':series recur 0,1 by 1,1 term 100',
    ':series geom 1 1/2',
    ':series arith 1 2 10',
  );
  assert.equal(code, 0);
  assert.deepEqual(err, []);
  assert.deepEqual(out, [
    '385',
    '99/100',
    '2432902008176640000',
    'S(n) = (1/3)*n^3 + (1/2)*n^2 + (1/6)*n',
    'S(n) = n^2 + 2*n',
    '0, 1, 1, 2, 3, 5, 8, 13, 21, 34',
    '354224848179261915075',
    '2',
    '100',
  ]);
});

test('REPL :series reports usage problems and math errors', () => {
  const { code, out, err } = runRepl(':series', ':series foo', ':series sum k', ':series geom 1 2', ':series arith 1 2', ':series recur 0,1 by 1 term 3', ':series closed sin(k)', ':series sum k for k from 1 to 99999', ':series closed');
  assert.equal(code, 0);
  assert.deepEqual(out, []);
  assert.equal(err.length, 9);
  assert.match(err[0], /usage: :series <sum\|product/);
  assert.match(err[1], /unknown series operation "foo"/);
  assert.match(err[2], /usage: :series sum <expression> for <name> from <a> to <b>/);
  assert.match(err[3], /The series diverges/);
  assert.match(err[4], /usage: :series arith/);
  assert.match(err[5], /Expected 1 initial values/);
  assert.match(err[6], /not allowed in a polynomial/);
  assert.match(err[7], /At most 2000 terms/);
  assert.match(err[8], /usage: :series closed/);
});
