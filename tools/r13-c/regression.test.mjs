import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { fit, Fit, RegressionError, parsePoints, covariance, correlation, correlationSquared, meanOf, Polynomial, Fraction } from './calc.mjs';

const DATA = [[1, 2], [2, 4], [3, 7], [4, 8]];
const str = (f) => f.toString();
const strs = (list) => list.map(String);

function randomPoints(count, seed) {
  let state = seed;
  const next = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
  const pick = () => Math.floor(next() * 21) - 10;
  return Array.from({ length: count }, (_, i) => [i + 1, pick()]);
}

// ------------------------------------------------------------------ line fits

test('fit finds the exact least-squares line', () => {
  const f = fit(DATA);
  assert.ok(f instanceof Fit);
  assert.equal(f.degree, 1);
  assert.deepEqual(strs(f.coefficients), ['0', '21/10']);
  assert.equal(str(f), 'y = (21/10)*x');
  assert.equal(f.polynomial.toString(), '(21/10)*x');
});

test('fit reports exact error sums and r^2', () => {
  const f = fit(DATA);
  assert.equal(f.sse.toString(), '7/10');
  assert.equal(f.sst.toString(), '91/4');
  assert.equal(f.rSquared.toString(), '63/65');
  assert.deepEqual(strs(f.residuals()), ['-1/10', '-1/5', '7/10', '-2/5']);
});

test('points on a line are recovered exactly with r^2 = 1', () => {
  const f = fit([[0, 1], [1, 3], [2, 5], [5, 11]]);
  assert.equal(str(f), 'y = 2*x + 1');
  assert.equal(f.sse.toString(), '0');
  assert.equal(f.rSquared.toString(), '1');
  assert.ok(f.residuals().every((r) => r.sign === 0));
});

test('predict is exact and accepts numbers, fractions and text', () => {
  const f = fit(DATA);
  assert.equal(f.predict(10).toString(), '21');
  assert.equal(f.predict('1/2').toString(), '21/20');
  assert.equal(f.predict(0.5).toString(), '21/20');
  assert.equal(f.predict(new Fraction(-1n)).toString(), '-21/10');
  assert.equal(f.predict(0n).toString(), '0');
});

test('input values may be numbers, decimals, fractions, BigInts or text', () => {
  const f = fit([['0.5', '1/2'], [1, 1], [3n, '3'], [new Fraction(2n), 2]]);
  assert.equal(str(f), 'y = x');
  assert.equal(f.rSquared.toString(), '1');
});

// -------------------------------------------------------------- other degrees

test('degree 0 fits the mean', () => {
  const f = fit([[1, 2], [2, 4], [3, 9]], 0);
  assert.equal(str(f), 'y = 5');
  assert.equal(f.rSquared.toString(), '0');
  assert.equal(f.sse.toString(), f.sst.toString());
});

test('a parabola through parabola data is exact', () => {
  const points = [-2, -1, 0, 1, 2, 3].map((x) => [x, x * x - 3 * x + 2]);
  const f = fit(points, 2);
  assert.equal(str(f), 'y = x^2 - 3*x + 2');
  assert.ok(f.polynomial.equals(Polynomial.parse('x^2 - 3*x + 2')));
  assert.equal(f.rSquared.toString(), '1');
});

test('as many distinct x values as coefficients interpolates exactly', () => {
  const points = [[0, 1], [1, 0], [2, 5], [3, -4]];
  const f = fit(points, 3);
  assert.equal(f.degree, 3);
  for (const [x, y] of points) assert.equal(f.predict(x).toString(), String(y));
  assert.equal(f.sse.toString(), '0');
  assert.equal(f.rSquared.toString(), '1');
});

test('a noisy parabola fit has the exact normal-equation solution', () => {
  const f = fit([[0, 1], [1, 0], [2, 1], [3, 5], [4, 10]], 2);
  assert.equal(str(f), 'y = (15/14)*x^2 - (139/70)*x + 33/35'); // cross-checked against the normal equations with Python fractions
});

test('constant data gives r^2 = 1 instead of dividing by zero', () => {
  const f = fit([[1, 5], [2, 5], [3, 5]]);
  assert.equal(str(f), 'y = 5');
  assert.equal(f.sst.toString(), '0');
  assert.equal(f.rSquared.toString(), '1');
});

test('a single point fits a constant', () => {
  assert.equal(str(fit([[3, 1]], 0)), 'y = 1');
});

// ------------------------------------------------------------ least squares

test('residuals satisfy the normal equations on random data', () => {
  for (const [seed, degree] of [[1, 1], [2, 1], [3, 2], [4, 2], [5, 3]]) {
    const f = fit(randomPoints(9, seed), degree);
    const r = f.residuals();
    for (let k = 0; k <= degree; k++) {
      const dot = f.points.reduce((acc, [x], i) => acc.add(r[i].mul(x.pow(k))), new Fraction(0n));
      assert.equal(dot.toString(), '0', `seed ${seed} degree ${degree} moment ${k}`);
    }
    assert.equal(f.sse.toString(), r.reduce((a, v) => a.add(v.mul(v)), new Fraction(0n)).toString());
    assert.ok(f.rSquared.cmp(1) <= 0 && f.rSquared.cmp(0) >= 0);
  }
});

test('a higher degree never fits worse', () => {
  const points = randomPoints(8, 11);
  const errors = [0, 1, 2, 3].map((d) => fit(points, d).sse);
  for (let i = 1; i < errors.length; i++) assert.ok(errors[i].cmp(errors[i - 1]) <= 0);
});

// ------------------------------------------------------------- fit validation

test('fit needs enough distinct x values', () => {
  assert.throws(() => fit([[1, 1], [1, 2]]), { name: 'RegressionError', message: 'A degree 1 fit needs at least 2 distinct x values' });
  assert.throws(() => fit([[1, 1], [2, 2]], 2), /at least 3 distinct x values/);
  assert.throws(() => fit([[1, 1], [1, 1], [2, 5]], 2), RegressionError);
  assert.throws(() => fit([]), { name: 'RegressionError', message: 'At least one point is needed' });
});

test('fit validates its arguments', () => {
  assert.throws(() => fit(DATA, -1), RangeError);
  assert.throws(() => fit(DATA, 1.5), RangeError);
  assert.throws(() => fit(DATA, 21), /degree must be an integer from 0 to 20/);
  assert.throws(() => fit(DATA, '1'), RangeError);
  assert.throws(() => fit('1,2'), TypeError);
  assert.throws(() => fit([[1, 2, 3]]), /each point must be an \[x, y\] pair/);
  assert.throws(() => fit([5]), TypeError);
  assert.throws(() => fit([[1, 'abc']]), SyntaxError);
  assert.throws(() => fit([[1, NaN]]), RangeError);
  assert.throws(() => fit(Array.from({ length: 10001 }, (_, i) => [i, i])), /At most 10000 points/);
});

test('a Fit is immutable and serialises to JSON', () => {
  const f = fit(DATA);
  assert.ok(Object.isFrozen(f));
  assert.ok(Object.isFrozen(f.coefficients));
  assert.ok(Object.isFrozen(f.points));
  assert.deepEqual(JSON.parse(JSON.stringify(f)), {
    degree: 1,
    equation: 'y = (21/10)*x',
    coefficients: ['0', '21/10'],
    rSquared: '63/65',
  });
});

// ------------------------------------------------- covariance and correlation

test('meanOf and covariance are exact', () => {
  assert.equal(meanOf([1, 2, 4]).toString(), '7/3');
  assert.equal(meanOf(['1/2', '1/2']).toString(), '1/2');
  assert.equal(covariance([1, 2, 3], [2, 4, 6]).toString(), '4/3');
  assert.equal(covariance([1, 2, 3], [2, 4, 6], { sample: true }).toString(), '2');
  assert.equal(covariance([1, 2, 3], [1, 2, 3]).toString(), '2/3'); // the variance
  assert.throws(() => meanOf([]), RegressionError);
  assert.throws(() => covariance([1], [1], { sample: true }), /at least two points/);
  assert.throws(() => covariance([1, 2], [1]), { name: 'RegressionError', message: 'xs has 2 values but ys has 1' });
  assert.throws(() => covariance([], []), RegressionError);
  assert.throws(() => covariance('12', [1]), TypeError);
});

test('correlation is +-1 for lines and matches the fit otherwise', () => {
  assert.equal(correlation([1, 2, 3, 4], [3, 5, 7, 9]), 1);
  assert.equal(correlation([1, 2, 3, 4], [9, 7, 5, 3]), -1);
  const xs = DATA.map((p) => p[0]);
  const ys = DATA.map((p) => p[1]);
  assert.ok(Math.abs(correlation(xs, ys) - 0.9844951849708404) < 1e-12);
  assert.equal(correlationSquared(xs, ys).toString(), '63/65');
  assert.ok(correlationSquared(xs, ys).equals(fit(DATA).rSquared)); // r^2 of a line is the squared correlation
  assert.throws(() => correlation([1, 2, 3], [4, 4, 4]), /undefined when a series is constant/);
});

// -------------------------------------------------------------- parsePoints

test('parsePoints reads the supported layouts', () => {
  const show = (text) => parsePoints(text).map((p) => p.map(String));
  assert.deepEqual(show('1,2; 2,4; 3,7'), [['1', '2'], ['2', '4'], ['3', '7']]);
  assert.deepEqual(show('(1, 2) (2, 4)'), [['1', '2'], ['2', '4']]);
  assert.deepEqual(show('1 2\n3 4\n'), [['1', '2'], ['3', '4']]);
  assert.deepEqual(show('0.5, 1/3; -2e1, 4'), [['1/2', '1/3'], ['-20', '4']]);
  assert.equal(str(fit(parsePoints('0,1; 1,3; 2,5'))), 'y = 2*x + 1');
});

test('parsePoints rejects malformed text', () => {
  assert.throws(() => parsePoints(''), { name: 'SyntaxError', message: 'No points given' });
  assert.throws(() => parsePoints(' ; ; '), /No points given/);
  assert.throws(() => parsePoints('1,2; 3'), { name: 'SyntaxError', message: 'Invalid point "3" (expected "x, y")' });
  assert.throws(() => parsePoints('1,2,3'), /Invalid point/);
  assert.throws(() => parsePoints('a,b'), SyntaxError);
  assert.throws(() => parsePoints(12), TypeError);
});

// ----------------------------------------------------------------------- REPL

const REPL = fileURLToPath(new URL('./repl.mjs', import.meta.url));
const runRepl = (...input) => {
  const r = spawnSync(process.execPath, [REPL], { input: `${input.join('\n')}\n`, encoding: 'utf8', timeout: 10_000 });
  return { code: r.status, out: r.stdout.split('\n').filter(Boolean), err: r.stderr.split('\n').filter(Boolean) };
};

test('REPL :fit prints the equation, r^2 and optional predictions', () => {
  const { code, out, err } = runRepl(
    ':fit 1,2; 2,4; 3,7; 4,8',
    ':fit degree 2 1,1; 2,4; 3,9 at 10',
    ':fit 0,1; 1,3; 2,5 at 1/2',
    ':fit degree 0 1,2; 2,4; 3,9',
  );
  assert.equal(code, 0);
  assert.deepEqual(err, []);
  assert.deepEqual(out, [
    'y = (21/10)*x',
    'r^2 = 63/65 (0.969231)',
    'y = x^2',
    'r^2 = 1',
    'at 10: 100',
    'y = 2*x + 1',
    'r^2 = 1',
    'at 1/2: 2',
    'y = 5',
    'r^2 = 0',
  ]);
});

test('REPL :fit reports usage problems and math errors', () => {
  const { code, out, err } = runRepl(':fit', ':fit 1,1; 1,2', ':fit degree 9 1,1; 2,2', ':fit degree x 1,1', ':fit 1,2; 3', ':fit 1,2; 2,3 at abc');
  assert.equal(code, 0);
  assert.deepEqual(out, []);
  assert.equal(err.length, 6);
  assert.match(err[0], /usage: :fit/);
  assert.match(err[1], /at least 2 distinct x values/);
  assert.match(err[2], /at least 10 distinct x values/);
  assert.match(err[3], /degree must be an integer/);
  assert.match(err[4], /Invalid point "3"/);
  assert.match(err[5], /^error:/);
});
