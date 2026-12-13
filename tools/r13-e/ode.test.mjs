import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { solveOde, parse, CalcError, EvaluationError, NumericError, ParseError } from './calc.mjs';

const REPL = fileURLToPath(new URL('./repl.mjs', import.meta.url));
const runRepl = (input, args = []) => {
  const r = spawnSync(process.execPath, [REPL, ...args], { input, encoding: 'utf8', timeout: 20_000 });
  assert.equal(r.error, undefined);
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
};

const last = (points) => points[points.length - 1];
const near = (a, b, tolerance) => assert.ok(Math.abs(a - b) <= tolerance, `${a} is not within ${tolerance} of ${b}`);

test('exponential growth y\' = y matches e^x', () => {
  const points = solveOde('y', { to: 1, y0: 1 });
  assert.equal(points[0].x, 0);
  assert.equal(points[0].y, 1);
  assert.equal(last(points).x, 1);
  near(last(points).y, Math.E, 5e-8);
  for (const { x, y } of points) near(y, Math.exp(x), 5e-8);
});

test('exponential decay and a non-zero start', () => {
  near(last(solveOde('-3*y', { from: 1, to: 2, y0: 5 })).y, 5 * Math.exp(-3), 1e-6);
  near(last(solveOde('-y', { to: 10, y0: 1 })).y, Math.exp(-10), 1e-7);
});

test('equations may depend on x', () => {
  near(last(solveOde('-2*x*y', { to: 2, y0: 1 })).y, Math.exp(-4), 1e-7);
  near(last(solveOde('x^2', { to: 3, y0: 0 })).y, 9, 1e-7); // y = x^3 / 3
  near(last(solveOde('cos(x)', { to: Math.PI / 2, y0: 0 })).y, 1, 1e-7);
  near(last(solveOde('x + y', { to: 1, y0: 1 })).y, 2 * Math.E - 2, 1e-6); // y = 2e^x - x - 1
});

test('logistic growth matches its closed form', () => {
  const { y } = last(solveOde('y * (1 - y)', { to: 10, y0: 0.1 }));
  near(y, 1 / (1 + 9 * Math.exp(-10)), 1e-7);
});

test('a system returns an array per point: the harmonic oscillator', () => {
  const points = solveOde(['y2', '-y1'], { to: 6, y0: [0, 1] });
  for (const { x, y } of points) {
    assert.ok(Array.isArray(y) && y.length === 2);
    near(y[0], Math.sin(x), 5e-7);
    near(y[1], Math.cos(x), 5e-7);
  }
  near(last(points).y[0], Math.sin(6), 5e-7);
});

test('a system conserves energy and handles three equations', () => {
  const { y } = last(solveOde(['y2', '-y1'], { to: 20, y0: [1, 0] }));
  near(y[0] ** 2 + y[1] ** 2, 1, 1e-6);
  const three = last(solveOde(['y2', 'y3', '-y2'], { to: 2, y0: [0, 1, 0] })); // y2 = cos(x) - ..., y1' = y2
  assert.equal(three.y.length, 3);
  assert.ok(three.y.every(Number.isFinite));
});

test('a single equation given as an array still returns arrays', () => {
  const points = solveOde(['y1'], { to: 1, y0: [1] });
  assert.ok(Array.isArray(last(points).y));
  near(last(points).y[0], Math.E, 5e-8);
  assert.equal(typeof last(solveOde('y', { to: 1, y0: 1 })).y, 'number');
});

test('integration can run backwards', () => {
  const points = solveOde('y', { from: 1, to: 0, y0: Math.E });
  assert.equal(last(points).x, 0);
  near(last(points).y, 1, 5e-8);
  assert.ok(points.every((p, i) => i === 0 || p.x < points[i - 1].x));
  const forward = solveOde('y', { to: 1, y0: 1 });
  assert.ok(forward.every((p, i) => i === 0 || p.x > forward[i - 1].x));
});

test('the adaptive method takes fewer steps at a looser tolerance and is more accurate at a tighter one', () => {
  const loose = solveOde('y', { to: 1, y0: 1, tolerance: 1e-4 });
  const tight = solveOde('y', { to: 1, y0: 1, tolerance: 1e-10 });
  assert.ok(loose.length < tight.length, `${loose.length} vs ${tight.length}`);
  const errorOf = (points) => Math.abs(last(points).y - Math.E);
  assert.ok(errorOf(tight) < errorOf(loose));
  assert.ok(errorOf(tight) < 1e-9);
});

test('fixed steps use classical RK4: the error shrinks about 16 times when the step is halved', () => {
  const error = (step) => Math.abs(last(solveOde('y', { to: 1, y0: 1, step })).y - Math.E);
  const ratio = error(0.1) / error(0.05);
  assert.ok(ratio > 12 && ratio < 20, `ratio ${ratio}`);
  assert.ok(error(0.01) < 1e-9);
});

test('fixed steps divide the interval evenly and end exactly at `to`', () => {
  const points = solveOde('y', { to: 1, y0: 1, step: 0.3 }); // ceil(1 / 0.3) = 4 steps of 0.25
  assert.deepEqual(points.map((p) => p.x), [0, 0.25, 0.5, 0.75, 1]);
  assert.equal(solveOde('y', { to: 1, y0: 1, step: 5 }).length, 2);
  assert.equal(solveOde('y', { from: 2, to: 0, y0: 1, step: 0.5 }).length, 5);
});

test('samples returns evenly spaced points that hit `to` exactly', () => {
  const points = solveOde('y', { to: 1, y0: 1, samples: 4 });
  assert.deepEqual(points.map((p) => p.x), [0, 0.25, 0.5, 0.75, 1]);
  for (const { x, y } of points) near(y, Math.exp(x), 5e-8);
  assert.equal(solveOde('y', { to: 1, y0: 1, samples: 1 }).length, 2);
  assert.equal(solveOde('y', { to: 10, y0: 1, samples: 100 }).length, 101);
});

test('an empty interval gives just the starting point', () => {
  assert.deepEqual(solveOde('y', { from: 3, to: 3, y0: 2 }), [{ x: 3, y: 2 }]);
  assert.deepEqual(solveOde(['y1', 'y2'], { from: 3, to: 3, y0: [1, 2] }), [{ x: 3, y: [1, 2] }]);
});

test('constants, user-defined functions, other names and a different variable', () => {
  near(last(solveOde('-k * y', { to: 1, y0: 3, vars: { k: 2 } })).y, 3 * Math.exp(-2), 1e-7);
  const functions = new Map();
  functions.set('rate', { params: ['u'], body: parse('2 * u') });
  near(last(solveOde('rate(y)', { to: 1, y0: 1, functions })).y, Math.exp(2), 1e-6);
  near(last(solveOde('p', { to: 1, y0: 1, names: ['p'] })).y, Math.E, 5e-8);
  near(last(solveOde('t', { to: 2, y0: 0, variable: 't' })).y, 2, 1e-7); // y' = t
  near(last(solveOde(['v', '-u'], { to: 1, y0: [0, 1], names: ['u', 'v'] })).y[0], Math.sin(1), 1e-7);
});

test('equations may be syntax trees', () => {
  near(last(solveOde(parse('y'), { to: 1, y0: 1 })).y, Math.E, 5e-8);
  near(last(solveOde([parse('y2'), 'y1 * -1'], { to: 1, y0: [0, 1] })).y[0], Math.sin(1), 1e-7);
});

test('solveOde does not modify its inputs', () => {
  const y0 = [0, 1];
  const vars = { k: 1 };
  const snapshot = JSON.stringify({ y0, vars });
  const points = solveOde(['y2', '-k * y1'], { to: 1, y0, vars });
  assert.equal(JSON.stringify({ y0, vars }), snapshot);
  points[0].y[0] = 99;
  assert.deepEqual(solveOde(['y2', '-k * y1'], { to: 1, y0, vars })[0].y, [0, 1]);
});

test('a solution that blows up throws NumericError', () => {
  assert.throws(() => solveOde('y^2', { to: 2, y0: 1 }), (err) => err instanceof NumericError && err instanceof CalcError);
  assert.throws(() => solveOde('2^y', { to: 5, y0: 1 }), NumericError); // blows up near x = 0.72
});

test('too many steps throws NumericError', () => {
  assert.throws(() => solveOde('y', { to: 1, y0: 1, maxSteps: 3 }), (err) => err instanceof NumericError && err.message === 'more than 3 steps were needed');
  assert.throws(() => solveOde('y', { to: 1000, y0: 1, step: 1e-3, maxSteps: 10 }), /more than 10 steps/);
  assert.doesNotThrow(() => solveOde('y', { to: 1, y0: 1, step: 0.1, maxSteps: 10 }));
});

test('evaluation errors and function definitions are reported', () => {
  assert.throws(() => solveOde('1 / y', { to: 1, y0: 0 }), EvaluationError);
  assert.throws(() => solveOde('z', { to: 1, y0: 1 }), EvaluationError);
  assert.throws(() => solveOde('y +', { to: 1, y0: 1 }), ParseError);
  assert.throws(() => solveOde('f(y) = y', { to: 1, y0: 1 }), NumericError);
  assert.throws(() => solveOde('sqrt(y)', { to: 3, y0: -1 }), EvaluationError); // sqrt(-1) is not a real number
  near(last(solveOde('sqrt(y)', { to: 2, y0: 1 })).y, 4, 1e-6); // y = (x / 2 + 1)^2
});

test('invalid options throw TypeError or RangeError', () => {
  assert.throws(() => solveOde('y', { y0: 1 }), /to is required/);
  assert.throws(() => solveOde('y', { to: 1 }), /y0 is required/);
  assert.throws(() => solveOde('y', { to: 'a', y0: 1 }), TypeError);
  assert.throws(() => solveOde('y', { to: 1, y0: NaN }), TypeError);
  assert.throws(() => solveOde('y', { to: 1, y0: [1] }), /y0 must be a number for a single equation/);
  assert.throws(() => solveOde(['y1', 'y2'], { to: 1, y0: 1 }), /y0 must be an array/);
  assert.throws(() => solveOde(['y1', 'y2'], { to: 1, y0: [1] }), /y0 has 1 values but there are 2 equations/);
  assert.throws(() => solveOde([], { to: 1, y0: [] }), TypeError);
  assert.throws(() => solveOde('y', { to: 1, y0: 1, tolerance: 0 }), RangeError);
  assert.throws(() => solveOde('y', { to: 1, y0: 1, step: -1 }), RangeError);
  assert.throws(() => solveOde('y', { to: 1, y0: 1, samples: 0 }), RangeError);
  assert.throws(() => solveOde('y', { to: 1, y0: 1, samples: 2.5 }), RangeError);
  assert.throws(() => solveOde('y', { to: 1, y0: 1, step: 0.1, samples: 5 }), /step and samples cannot be used together/);
  assert.throws(() => solveOde('y', { to: 1, y0: 1, maxSteps: 0 }), RangeError);
  assert.throws(() => solveOde('y', { to: 1, y0: 1, names: ['x'] }), /different names/);
  assert.throws(() => solveOde('y', { to: 1, y0: 1, names: ['1a'] }), TypeError);
  assert.throws(() => solveOde(['a', 'b'], { to: 1, y0: [1, 2], names: ['p', 'p'] }), /different names/);
  assert.throws(() => solveOde(5, { to: 1, y0: 1 }), TypeError);
  assert.throws(() => solveOde('y', null), TypeError);
});

test('repl :ode prints sampled points of a single equation', () => {
  const { stdout, stderr, code } = runRepl(':ode y from 0 to 1 with y = 1\n:ode y from 0 to 1 with y = 1 samples 2\n');
  assert.equal(
    stdout,
    'x = 0: y = 1\nx = 0.2: y = 1.2214028\nx = 0.4: y = 1.4918247\nx = 0.6: y = 1.8221188\nx = 0.8: y = 2.2255409\nx = 1: y = 2.7182818\n' +
      'x = 0: y = 1\nx = 0.5: y = 1.6487213\nx = 1: y = 2.7182818\n',
  );
  assert.equal(stderr, '');
  assert.equal(code, 0);
});

test('repl :ode solves systems, uses assigned variables and runs backwards', () => {
  const { stdout, stderr } = runRepl(
    ':ode y2; -y1 from 0 to 3 with y1 = 0, y2 = 1 samples 3\nk = 2\n:ode -k*y from 0 to 1 with y = 3 samples 1\n:ode y from 1 to 0 with y = 2.718281828 samples 1\n',
  );
  assert.equal(
    stdout,
    'x = 0: y1 = 0, y2 = 1\nx = 1: y1 = 0.84147098, y2 = 0.5403023\nx = 2: y1 = 0.90929742, y2 = -0.41614684\nx = 3: y1 = 0.14112001, y2 = -0.98999249\n' +
      'k = 2\nx = 0: y = 3\nx = 1: y = 0.40600585\nx = 1: y = 2.7182818\nx = 0: y = 1\n',
  );
  assert.equal(stderr, '');
  assert.equal(runRepl('k = 2\n:ode -k*y from 0 to 1 with y = 3 samples 1\n', ['--exact']).stdout, 'k = 2\nx = 0: y = 3\nx = 1: y = 0.40600585\n');
});

test('repl :ode reports errors on stderr and keeps going', () => {
  const { stdout, stderr } = runRepl(
    ':ode\n:ode y\n:ode y from 0 to 1 with y = 1, z = 2\n:ode y from 0 to 1 with 1\n:ode y^2 from 0 to 2 with y = 1\n:ode y from 0 to 1 with y = 1 samples 0\n:ode 1/y from 0 to 1 with y = 0\n:ode y from 0 to 1 with x = 1\n1 + 1\n',
  );
  assert.equal(stdout, '2\n');
  const lines = stderr.trim().split('\n');
  assert.equal(lines.length, 8);
  assert.match(lines[0], /^error: usage: :ode <expression>/);
  assert.match(lines[1], /^error: expected "<expression> \[; <expression> \.\.\.\] from <a> to <b> with/);
  assert.equal(lines[2], 'error: 1 equation but 2 initial values');
  assert.equal(lines[3], 'error: expected "<name> = <value>", got "1"');
  assert.match(lines[4], /^error: derivative is not finite at x = 1\.0/);
  assert.equal(lines[5], 'error: samples must be a positive integer');
  assert.equal(lines[6], 'error: division by zero');
  assert.equal(lines[7], 'error: the unknowns and the independent variable need different names');
});

test('repl :help mentions :ode', () => {
  assert.ok(runRepl(':help\n').stdout.includes(':ode EXPR'));
});
