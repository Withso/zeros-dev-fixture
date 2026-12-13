import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parse, calculate, plot, sample, CalcEvalError } from './calc.mjs';

const lines = (text) => text.split('\n');
const count = (text, ch) => [...text].filter((c) => c === ch).length;
const SMALL = { from: -2, to: 2, width: 5, height: 5 };

// ---------------------------------------------------------------------- sample

test('sample: evenly spaced points that end exactly on `to`', () => {
  const pts = sample('x^2', { from: 0, to: 4, points: 5 });
  assert.deepEqual(pts.map((p) => p.x), [0, 1, 2, 3, 4]);
  assert.deepEqual(pts.map((p) => p.y), [0, 1, 4, 9, 16]);
  assert.equal(sample('x', { from: 0, to: 0.3, points: 7 }).at(-1).x, 0.3);
  assert.equal(sample('x').length, 100);
});

test('sample: points where the expression has no value are undefined', () => {
  assert.deepEqual(sample('sqrt(x)', { from: -1, to: 1, points: 3 }), [
    { x: -1, y: undefined },
    { x: 0, y: 0 },
    { x: 1, y: 1 },
  ]);
  assert.equal(sample('1/x', { from: -1, to: 1, points: 3 })[1].y, undefined);
});

test('sample: other variables, variable names and user functions', () => {
  const functions = new Map();
  calculate('f(x) = x * 2', {}, functions);
  assert.deepEqual(sample('f(x) + c', { from: 0, to: 2, points: 3, vars: { c: 1 }, functions }).map((p) => p.y), [1, 3, 5]);
  assert.deepEqual(sample('t', { from: 0, to: 1, points: 2, variable: 't' }).map((p) => p.y), [0, 1]);
});

test('sample: rejects bad options and propagates real errors', () => {
  assert.throws(() => sample('x', { from: 1, to: 1 }), RangeError);
  assert.throws(() => sample('x', { from: 2, to: 1 }), RangeError);
  assert.throws(() => sample('x', { from: NaN }), TypeError);
  assert.throws(() => sample('x', { points: 1 }), RangeError);
  assert.throws(() => sample('x', { points: 2.5 }), RangeError);
  assert.throws(() => sample('x + nope'), /Undefined variable "nope"/);
});

// ------------------------------------------------------------------------ plot

test('plot: a small line plot, exactly', () => {
  assert.deepEqual(lines(plot('x', SMALL)), [
    ' 2   | *',
    '     |*',
    '   --*--',
    '    *|',
    '-2 * |',
    '   -2  2',
  ]);
});

test('plot: a function with gaps leaves those columns blank', () => {
  assert.deepEqual(lines(plot('sqrt(x)', { from: -4, to: 4, width: 9, height: 5 })), [
    '2     |   *',
    '      | **',
    '      |*',
    '      |',
    '0 ----*----',
    '  -4      4',
  ]);
});

test('plot: one grid row per `height`, plus the x-axis labels (and a legend for several series)', () => {
  assert.equal(lines(plot('sin(x)', { width: 30, height: 8 })).length, 8 + 1);
  assert.equal(lines(plot(['sin(x)', 'cos(x)'], { width: 30, height: 8 })).length, 8 + 2);
  assert.equal(lines(plot('sin(x)')).length, 15 + 1); // defaults: 60 x 15
});

test('plot: draws one marker per column for a function defined everywhere', () => {
  const text = plot('sin(x)', { from: -6, to: 6, width: 40, height: 9 });
  assert.equal(count(text, '*'), 40);
  assert.equal(count(plot('x^3', { from: -3, to: 3, width: 7, height: 7 }), '*'), 7);
});

test('plot: draws both axes when the range includes zero', () => {
  const text = plot('cos(x)', { from: -3, to: 3, width: 31, height: 9 }); // sin(0) = 0 would overwrite the crossing
  assert.equal(count(text, '+'), 1);
  assert.ok(lines(text).some((l) => /-{5,}/.test(l)), 'x axis');
  const grid = lines(text).slice(0, 9);
  const col = grid.find((l) => l.includes('+')).indexOf('+');
  assert.ok(grid.every((l) => '|+*'.includes(l[col])), 'y axis (or the curve crossing it) on every row');
  assert.equal(grid.filter((l) => l[col] === '|').length, 7);
});

test('plot: omits an axis whose zero is outside the range', () => {
  const text = plot('x', { from: 1, to: 5, width: 20, height: 5 });
  assert.ok(!/[|+-]/.test(text), text);
  const onlyYAxis = plot('x + 10', { from: -1, to: 1, width: 9, height: 5 });
  assert.ok(onlyYAxis.includes('|') && !onlyYAxis.includes('+'));
});

test('plot: axes: false removes them', () => {
  const text = plot('sin(x)', { from: -3, to: 3, width: 31, height: 9, axes: false });
  assert.ok(!text.includes('|') && !text.includes('+'));
  assert.ok(!lines(text).some((l) => /-{5,}/.test(l)));
});

test('plot: labels show the y range and the x range', () => {
  const rows = lines(plot('x^2', { from: -2, to: 2, width: 21, height: 5 })); // odd width samples x = 0
  assert.ok(rows[0].startsWith('4 '));
  assert.ok(rows[4].startsWith('0 '));
  assert.match(rows.at(-1), /^\s+-2\s+2$/);
  const precise = lines(plot('x/3', { from: 0, to: 10, width: 20, height: 4 }));
  assert.ok(precise[0].startsWith('3.333 '), precise[0]);
});

test('plot: several expressions get distinct markers and a legend', () => {
  const rows = lines(plot(['x', '-x'], SMALL));
  assert.equal(rows.at(-1), '* x   o -x');
  const grid = rows.slice(0, 5).join('\n');
  assert.equal(count(grid, '*'), 4); // the centre point is overwritten by the later series
  assert.equal(count(grid, 'o'), 5);
});

test('plot: between 1 and 6 expressions', () => {
  assert.throws(() => plot([], SMALL), RangeError);
  assert.throws(() => plot(['x', 'x', 'x', 'x', 'x', 'x', 'x'], SMALL), RangeError);
  const six = plot(['x', 'x+1', 'x+2', 'x+3', 'x+4', 'x+5'], SMALL);
  assert.equal(lines(six).at(-1), '* x   o x+1   x x+2   # x+3   @ x+4   % x+5');
});

test('plot: ymin and ymax fix the vertical range and clip points outside it', () => {
  const text = plot('x', { ...SMALL, ymin: -1, ymax: 1 });
  const rows = lines(text);
  assert.ok(rows[0].startsWith(' 1 '));
  assert.ok(rows[4].startsWith('-1 '));
  assert.equal(count(rows.slice(0, 5).join('\n'), '*'), 3);
});

test('plot: a constant function widens the range by one on each side', () => {
  const rows = lines(plot('3', { width: 5, height: 5 }));
  assert.ok(rows[0].startsWith('4 '));
  assert.ok(rows[4].startsWith('2 '));
  assert.equal(rows[2], '  *****');
});

test('plot: an expression with no values in the range is an error', () => {
  assert.throws(() => plot('sqrt(-1 - x^2)'), (e) => e instanceof CalcEvalError && /no values/.test(e.message));
  assert.throws(() => plot('1/(x-x)'), CalcEvalError);
});

test('plot: genuine errors in the expression are not hidden', () => {
  assert.throws(() => plot('x + nope'), /Undefined variable "nope"/);
  assert.throws(() => plot('x + c', { vars: { c: 'abc' } }), /not a finite number/);
});

test('plot: invalid options are rejected', () => {
  for (const bad of [{ width: 1 }, { width: 2.5 }, { height: 1 }, { height: '5' }, { from: 1, to: 1 }, { from: 3, to: -3 }, { ymin: 1, ymax: 1 }, { ymin: 2, ymax: 1 }]) {
    assert.throws(() => plot('x', { ...SMALL, ...bad }), RangeError, JSON.stringify(bad));
  }
  for (const bad of [{ from: NaN }, { to: Infinity }, { ymin: '1' }, { ymax: NaN }, { variable: '1x' }]) {
    assert.throws(() => plot('x', { ...SMALL, ...bad }), TypeError, JSON.stringify(bad));
  }
  assert.throws(() => plot(null), TypeError);
  assert.throws(() => plot('f(x) = x'), TypeError);
});

test('plot: accepts ASTs, and the legend formats them', () => {
  const rows = lines(plot([parse('x+1'), parse('2*x')], SMALL));
  assert.equal(rows.at(-1), '* x + 1   o 2 * x');
});

test('plot: other variables, variable names and user functions', () => {
  const t = lines(plot('a*t', { variable: 't', vars: { a: 2 }, from: 0, to: 4, width: 5, height: 5 }));
  assert.ok(t[0].startsWith('8 '));
  assert.ok(t[4].startsWith('0 '));
  const functions = new Map();
  calculate('f(x) = x * 2', {}, functions);
  assert.equal(plot('f(x)', { ...SMALL, functions }), plot('2*x', SMALL));
});

test('plot: output is deterministic and has no trailing whitespace', () => {
  const a = plot(['sin(x)', 'x/3'], { width: 40, height: 10 });
  assert.equal(a, plot(['sin(x)', 'x/3'], { width: 40, height: 10 }));
  assert.ok(lines(a).every((l) => l === l.trimEnd()));
});

// ----------------------------------------------------------------------- REPL

const REPL = fileURLToPath(new URL('./repl.mjs', import.meta.url));
const runRepl = (...input) => {
  const r = spawnSync(process.execPath, [REPL], { input: `${input.join('\n')}\n`, encoding: 'utf8', timeout: 10_000 });
  return { code: r.status, out: r.stdout.split('\n').filter(Boolean), err: r.stderr.split('\n').filter(Boolean) };
};

test('REPL :plot draws a plot using session variables', () => {
  const { code, out, err } = runRepl('k = 2', ':plot k*x from -2 to 2');
  assert.equal(code, 0);
  assert.deepEqual(err, []);
  assert.equal(out[0], 'k = 2');
  const rows = out.slice(1);
  assert.equal(rows.length, 15 + 1);
  assert.ok(rows[0].startsWith(' 4 ') && rows[0].endsWith('*'));
  assert.ok(rows[14].startsWith('-4 ') && rows[14].includes('*'));
  assert.match(rows.at(-1), /^\s+-2\s+2$/);
});

test('REPL :plot supports several expressions and reports errors', () => {
  const { code, out, err } = runRepl(':plot sin(x); cos(x) from -3 to 3', ':plot', ':plot sqrt(-1-x^2)', ':plot x from 0 to nope', ':plot x;');
  assert.equal(code, 0);
  assert.equal(out.at(-1), '* sin(x)   o cos(x)');
  assert.ok(out.some((l) => l.includes('o')) && out.some((l) => l.includes('*')));
  assert.equal(err.length, 4);
  assert.match(err[0], /usage: :plot/);
  assert.match(err[1], /no values/);
  assert.match(err[2], /Undefined variable "nope"/);
  assert.match(err[3], /Unexpected end of input/);
});
