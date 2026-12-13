import test from 'node:test';
import assert from 'node:assert/strict';
import { CalcError, parse, plot, sample, table } from './calc.mjs';

const lines = (text) => text.split('\n');
const gridOf = (text) => lines(text).slice(0, -1);
const count = (text, ch) => [...text].filter((c) => c === ch).length;

// ------------------------------------------------------------------ sample

test('sample: evenly spaced points including both ends', () => {
  assert.deepEqual(sample('x^2', { from: 0, to: 2, steps: 4 }), [
    { x: 0, y: 0 }, { x: 0.5, y: 0.25 }, { x: 1, y: 1 }, { x: 1.5, y: 2.25 }, { x: 2, y: 4 },
  ]);
});

test('sample: defaults to 100 steps and ends exactly at "to"', () => {
  const points = sample('x', { from: 0, to: 0.3 });
  assert.equal(points.length, 101);
  assert.equal(points.at(-1).x, 0.3);
});

test('sample: undefined points are null instead of errors', () => {
  assert.deepEqual(sample('1/x', { from: -1, to: 1, steps: 2 }), [
    { x: -1, y: -1 }, { x: 0, y: null }, { x: 1, y: 1 },
  ]);
  assert.deepEqual(sample('sqrt(x)', { from: -1, to: 1, steps: 2 }).map((p) => p.y), [null, 0, 1]);
  assert.deepEqual(sample('10^x', { from: 0, to: 1000, steps: 1 }).map((p) => p.y), [1, null]);
});

test('sample: other variable names, extra variables and AST input', () => {
  assert.deepEqual(sample('a*t', { variable: 't', vars: { a: 2 }, from: 0, to: 1, steps: 1 }), [
    { x: 0, y: 0 }, { x: 1, y: 2 },
  ]);
  assert.deepEqual(sample(parse('x+1'), { from: 0, to: 1, steps: 1 }).map((p) => p.y), [1, 2]);
});

test('sample: validates its options', () => {
  assert.throws(() => sample('x', { to: 1 }), /Expected "from" to be a finite number/);
  assert.throws(() => sample('x', { from: 0, to: Infinity }), /Expected "to" to be a finite number/);
  assert.throws(() => sample('x', { from: 1, to: 1 }), /"from" to be less than "to"/);
  assert.throws(() => sample('x', { from: 0, to: 1, steps: 0 }), /"steps" to be an integer/);
  assert.throws(() => sample('x', { from: 0, to: 1, steps: 1.5 }), CalcError);
  assert.throws(() => sample('x', { from: 0, to: 1, variable: '1x' }), /Invalid variable name/);
  assert.throws(() => sample('x', { from: 0, to: 1, vars: null }), TypeError);
  assert.throws(() => sample('x', null), TypeError);
  assert.throws(() => sample('x +', { from: 0, to: 1 }), /Unexpected end of input/);
});

// ------------------------------------------------------------------- table

test('table: aligned columns with a normalized header', () => {
  assert.equal(
    table('x^2', { from: 0, to: 2, steps: 2 }),
    ['x | x ^ 2', '--+------', '0 |     0', '1 |     1', '2 |     4'].join('\n'),
  );
  assert.equal(lines(table('x*x', { from: 0, to: 1, steps: 1 }))[0], 'x | x * x');
});

test('table: undefined points are labelled', () => {
  assert.equal(
    table('1/x', { from: -1, to: 1, steps: 2 }),
    [' x |     1 / x', '---+----------', '-1 |        -1', ' 0 | undefined', ' 1 |         1'].join('\n'),
  );
});

test('table: values are rounded for display', () => {
  const rows = lines(table('0.1+0.2', { from: 0, to: 1, steps: 1 }));
  assert.equal(rows[2], '0 |       0.3'); // padded to the header '0.1 + 0.2'
  assert.equal(lines(table('x/3', { from: 0, to: 1, steps: 1, digits: 3 }))[3], '1 | 0.333');
});

test('table: default is 10 steps; other variables, vars and AST input work', () => {
  assert.equal(lines(table('x', { from: 0, to: 1 })).length, 2 + 11);
  const t = lines(table('a*t', { variable: 't', vars: { a: 3 }, from: 0, to: 2, steps: 2 }));
  assert.deepEqual(t, ['t | a * t', '--+------', '0 |     0', '1 |     3', '2 |     6']);
  assert.equal(lines(table(parse('x+1'), { from: 0, to: 1, steps: 1 }))[0], 'x | x + 1');
});

test('table: validates digits and steps', () => {
  assert.throws(() => table('x', { from: 0, to: 1, digits: 0 }), /"digits" to be an integer/);
  assert.throws(() => table('x', { from: 0, to: 1, digits: 22 }), CalcError);
  assert.throws(() => table('x', { from: 0, to: 1, steps: 0 }), /"steps" to be an integer/);
});

// -------------------------------------------------------------------- plot

test('plot: a diagonal line on a tiny grid', () => {
  assert.equal(
    plot('x', { from: -2, to: 2, width: 5, height: 5, yMin: -2, yMax: 2 }),
    ['  | *', '  |*', '--*--', ' *|', '* |', 'x: -2 .. 2   y: -2 .. 2'].join('\n'),
  );
});

test('plot: the y range is taken from the data, with both axes drawn', () => {
  assert.equal(
    plot('x^2', { from: -2, to: 2, width: 5, height: 5 }),
    ['* | *', '  |', '  |', ' *|*', '--*--', 'x: -2 .. 2   y: 0 .. 4'].join('\n'),
  );
});

test('plot: a constant function gets a padded range', () => {
  assert.equal(
    plot('5', { from: 0, to: 4, width: 5, height: 5 }),
    ['|', '|', '*****', '|', '|', 'x: 0 .. 4   y: 4 .. 6'].join('\n'),
  );
});

test('plot: shape of the output', () => {
  const text = plot('x^2', { from: -3, to: 3, width: 31, height: 12 });
  assert.equal(lines(text).length, 12 + 1);
  assert.ok(gridOf(text).every((row) => row.length <= 31 && row === row.trimEnd()));
  assert.equal(count(gridOf(text).join(''), '*'), 31);
  assert.match(lines(text).at(-1), /^x: -3 \.\. 3 {3}y: 0 \.\. 9$/);
});

test('plot: defaults to 60 x 20', () => {
  const text = plot('x', { from: 0, to: 1 });
  assert.equal(lines(text).length, 21);
  assert.equal(Math.max(...gridOf(text).map((row) => row.length)), 60);
});

test('plot: axes appear only where zero is inside the range', () => {
  const away = gridOf(plot('x + 10', { from: 1, to: 5, width: 9, height: 5 })).join('\n');
  assert.ok(!/[|+-]/.test(away));
  const xOnly = gridOf(plot('x', { from: 1, to: 5, width: 9, height: 5, yMin: -1, yMax: 5 })).join('\n');
  assert.ok(xOnly.includes('-') && !xOnly.includes('|'));
  const yOnly = gridOf(plot('x', { from: -2, to: 2, width: 9, height: 5, yMin: 3, yMax: 9 })).join('\n');
  assert.ok(yOnly.includes('|') && !yOnly.includes('-'));
});

test('plot: points outside an explicit y range are clipped', () => {
  const text = plot('x^2', { from: -2, to: 2, width: 5, height: 5, yMin: 0, yMax: 2 });
  assert.equal(count(gridOf(text).join(''), '*'), 3); // only y = 0, 1, 1 are inside [0, 2]
});

test('plot: undefined columns are skipped', () => {
  const text = plot('1/x', { from: -2, to: 2, width: 5, height: 5, yMin: -1, yMax: 1 });
  assert.equal(count(gridOf(text).join(''), '*'), 4); // x = -2, -1, 1, 2; x = 0 is undefined
  assert.ok(!gridOf(text).some((row) => row[2] === '*'));
});

test('plot: sin over one period has its extremes in the right columns', () => {
  const rows = gridOf(plot('sin(x)', { from: 0, to: 2 * Math.PI, width: 21, height: 9 }));
  assert.equal(rows[0][5], '*'); // x = pi/2, y = 1
  assert.equal(rows[8][15], '*'); // x = 3pi/2, y = -1
  assert.equal(count(rows.join(''), '*'), 21); // one mark per column
  assert.equal(rows[4][5], '-'); // the x axis runs through the middle row
});

test('plot: variables and AST input', () => {
  const text = plot('a*t', { variable: 't', vars: { a: 1 }, from: 0, to: 4, width: 5, height: 5 });
  assert.match(lines(text).at(-1), /^t: 0 \.\. 4 {3}y: 0 \.\. 4$/);
  assert.equal(plot(parse('x'), { from: 0, to: 1, width: 3, height: 3 }), plot('x', { from: 0, to: 1, width: 3, height: 3 }));
});

test('plot: nothing to draw is an error', () => {
  assert.throws(() => plot('sqrt(x)', { from: -5, to: -1 }), /No finite values to plot/);
  assert.throws(() => plot('1/(x-x)', { from: 0, to: 1 }), /No finite values to plot/);
  assert.equal(count(plot('sqrt(x)', { from: -5, to: -1, yMin: 0, yMax: 1 }), '*'), 0);
});

test('plot: validates its options', () => {
  assert.throws(() => plot('x', { from: 0, to: 1, width: 1 }), /"width" to be an integer from 2 to 1000/);
  assert.throws(() => plot('x', { from: 0, to: 1, height: 2.5 }), /"height"/);
  assert.throws(() => plot('x', { from: 0, to: 1, width: 1001 }), CalcError);
  assert.throws(() => plot('x', { from: 1, to: 0 }), /"from" to be less than "to"/);
  assert.throws(() => plot('x', { from: 0, to: 1, yMin: 2, yMax: 1 }), /"yMin" to be less than "yMax"/);
  assert.throws(() => plot('x', { from: 0, to: 1, yMin: NaN }), /"yMin" to be a finite number/);
  assert.throws(() => plot('x', null), TypeError);
});
