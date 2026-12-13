import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { plot, parse, calculate, CalcError, EvaluationError, NumericError, ParseError } from './calc.mjs';

const REPL = fileURLToPath(new URL('./repl.mjs', import.meta.url));
const runRepl = (input) => {
  const r = spawnSync(process.execPath, [REPL], { input, encoding: 'utf8', timeout: 20_000 });
  assert.equal(r.error, undefined);
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
};

// The plot area as an array of equal-length strings (one per row), given the label gutter width.
const cellsOf = (text, { height, width, gutter }) =>
  text.split('\n').slice(0, height).map((line) => line.slice(gutter + 1).padEnd(width, ' '));

// Rows (top to bottom) holding `mark` in column c.
const marksInColumn = (cells, c, mark = '*') => cells.flatMap((row, r) => (row[c] === mark ? [r] : []));

// y range -1..1 labels '1' and '-1' give a gutter of 2.
const WITH_RANGE = (extra) => ({ width: 41, height: 11, yMin: -1, yMax: 1, ...extra });
const cellsFor = (text, options) => cellsOf(text, { height: options.height, width: options.width, gutter: 2 });

test('plot draws a rising line exactly', () => {
  assert.equal(
    plot('x', { from: 0, to: 4, width: 5, height: 5 }),
    ['4 |   *', '  |  *', '  | *', '  |*', '0 *----', '  0   4'].join('\n'),
  );
});

test('plot draws a falling line with the axes through zero', () => {
  assert.equal(
    plot('-x', { from: -2, to: 2, width: 5, height: 5 }),
    [' 2 * |', '    *|', '   --*--', '     |*', '-2   | *', '   -2  2'].join('\n'),
  );
});

test('plot output has height + 1 lines, rows no wider than the plot area, and no trailing spaces or newline', () => {
  const text = plot('sin(x)', { width: 40, height: 12 });
  const lines = text.split('\n');
  assert.equal(lines.length, 13);
  for (const line of lines) assert.equal(line, line.trimEnd());
  assert.ok(!text.endsWith('\n'));
  const gutter = Math.max(...lines.slice(0, 12).map((l) => l.search(/\S|$/) + 0)); // sanity: rows are not empty strings
  assert.ok(gutter >= 0);
  for (const line of lines.slice(0, 12)) assert.ok(line.length <= 40 + 8 + 1);
});

test('plot labels the x range and the y range with four significant digits', () => {
  const lines = plot('sin(x)', { from: -3.14159, to: 3.14159, width: 40, height: 11 }).split('\n');
  assert.match(lines[0], /^ 0\.9992 /);
  assert.match(lines[10], /^-0\.9992 /);
  assert.match(lines[11], /^\s+-3\.142\s+3\.142$/);
  const fixed = plot('x', { from: 0, to: 10, width: 20, height: 5, yMin: -5, yMax: 5 }).split('\n');
  assert.match(fixed[0], /^ 5 /);
  assert.match(fixed[4], /^-5 /);
  assert.match(fixed[5], /^\s+0\s+10$/);
});

test('plot pads a constant function into a range around it', () => {
  const options = { from: 0, to: 4, width: 5, height: 5, axes: false };
  const text = plot('3', options);
  const cells = cellsOf(text, { height: 5, width: 5, gutter: 1 });
  assert.deepEqual(cells[2].split(''), ['*', '*', '*', '*', '*']); // y = 3 sits in the middle of 2..4
  assert.ok(cells.filter((_, r) => r !== 2).every((row) => row.trim() === ''));
  assert.equal(text.split('\n')[0], '4'); // empty rows keep just their label
  assert.equal(text.split('\n')[4], '2');
  const zero = plot('0', { from: -2, to: 2, width: 5, height: 5 }).split('\n');
  assert.match(zero[0], /^ 1 /); // labels are right-aligned to the widest, '-1'
  assert.match(zero[4], /^-1 /);
  assert.equal(zero[2].slice(-5), '*****');
});

test('plot is symmetric for an even function', () => {
  const options = { from: -2, to: 2, width: 5, height: 5 };
  const cells = cellsOf(plot('x^2', options), { height: 5, width: 5, gutter: 1 });
  assert.deepEqual(marksInColumn(cells, 0), marksInColumn(cells, 4));
  assert.deepEqual(marksInColumn(cells, 1), marksInColumn(cells, 3));
  assert.deepEqual(marksInColumn(cells, 2), [4]); // the minimum, on the bottom row
  assert.ok(marksInColumn(cells, 0).includes(0)); // the maximum, on the top row (plus fill rows below it)
});

test('plot connects steep curves so adjacent columns always touch', () => {
  for (const src of ['x^9', 'x^3', '10*x', 'sin(8*x)', 'x / (1 + x^2)']) {
    const options = WITH_RANGE({ from: -1, to: 1, width: 40, yMin: -2, yMax: 2, height: 9 });
    const cells = cellsOf(plot(src, options), { height: 9, width: 40, gutter: 2 });
    for (let c = 1; c < 40; c++) {
      const before = marksInColumn(cells, c - 1);
      const after = marksInColumn(cells, c);
      if (before.length === 0 || after.length === 0) continue; // clipped
      const gap = Math.min(...before.flatMap((r) => after.map((s) => Math.abs(r - s))));
      assert.ok(gap <= 1, `${src}: columns ${c - 1} and ${c} are ${gap} rows apart`);
    }
  }
});

test('plot places the extremes of sin at the right columns', () => {
  const options = { from: 0, to: 2 * Math.PI, width: 61, height: 21, yMin: -1, yMax: 1 };
  const cells = cellsOf(plot('sin(x)', options), { height: 21, width: 61, gutter: 2 });
  assert.ok(marksInColumn(cells, 15).includes(0)); // x = pi/2, the maximum
  assert.ok(marksInColumn(cells, 45).includes(20)); // x = 3pi/2, the minimum
  assert.ok(marksInColumn(cells, 30).includes(10)); // x = pi, a zero crossing on the axis row
  assert.deepEqual(marksInColumn(cells, 0), [10]);
});

test('plot draws axes through zero with + at the crossing', () => {
  const options = WITH_RANGE({ from: -2, to: 2, width: 41, height: 11 });
  const cells = cellsFor(plot('3', { ...options, yMin: -4, yMax: 4 }), options); // far from the axes
  const axisRow = cells.findIndex((row) => row.includes('-'));
  assert.equal(axisRow, 5);
  assert.equal(cells[5][20], '+');
  for (let r = 0; r < 11; r++) if (r !== 5) assert.equal(cells[r][20] === '|' || cells[r][20] === '*', true);
  // every row except the axis row (+) and the row of y = 3, where marks replace the axis cell
  assert.equal(cells.filter((row) => row.includes('|')).length, 9);
});

test('plot leaves the axes out with axes: false or when zero is out of range', () => {
  const noAxes = plot('x^2', { from: -2, to: 2, width: 21, height: 9, axes: false });
  assert.ok(!/[|+-]/.test(noAxes.split('\n').slice(0, 9).map((l) => l.slice(2)).join('')));
  const offRight = plot('x', { from: 1, to: 5, width: 21, height: 9 }).split('\n').slice(0, 9).map((l) => l.slice(2)).join('');
  assert.ok(!offRight.includes('|') && !offRight.includes('+') && !offRight.includes('-'));
});

test('plot draws several expressions with different marks and a legend', () => {
  const text = plot(['x', '-x'], { from: -2, to: 2, width: 21, height: 9 });
  const lines = text.split('\n');
  assert.match(lines.at(-1), /^\s+\* x {3}o -x$/);
  const area = lines.slice(0, 9).join('\n');
  assert.ok(area.includes('*') && area.includes('o'));
  const custom = plot(['x', 'x^2'], { from: 0, to: 2, width: 9, height: 5, marks: ['A', 'B'] });
  assert.ok(custom.includes('A') && custom.includes('B') && custom.includes('A x   B x^2'));
});

test('plot cycles through the marks when there are more expressions than marks', () => {
  const six = plot(['x', 'x+1', 'x+2', 'x+3', 'x+4', 'x+5'], { from: 0, to: 1, width: 10, height: 12 });
  assert.ok(six.split('\n').at(-1).endsWith('* x+5'));
});

test('plot accepts syntax trees and labels them with the canonical text', () => {
  const text = plot([parse('x^2'), 'x'], { from: 0, to: 2, width: 9, height: 5 });
  assert.ok(text.split('\n').at(-1).endsWith('* x ^ 2   o x'));
  assert.equal(plot(parse('x'), { from: 0, to: 4, width: 5, height: 5 }), plot('x', { from: 0, to: 4, width: 5, height: 5 }));
});

test('plot leaves gaps where the expression is undefined', () => {
  const cells = cellsOf(plot('sqrt(x)', { from: -4, to: 4, width: 9, height: 5 }), { height: 5, width: 9, gutter: 1 });
  for (let c = 0; c <= 3; c++) assert.deepEqual(marksInColumn(cells, c), [], `column ${c} (x < 0)`);
  for (let c = 4; c <= 8; c++) assert.ok(marksInColumn(cells, c).length >= 1, `column ${c}`);
});

test('plot does not bridge a pole when the y range is fixed', () => {
  const options = { from: -2, to: 2, width: 41, height: 11, yMin: -5, yMax: 5 };
  const cells = cellsOf(plot('1 / x', options), { height: 11, width: 41, gutter: 2 });
  assert.deepEqual(marksInColumn(cells, 20), []); // x = 0 is undefined
  assert.deepEqual(marksInColumn(cells, 19), []); // x = -0.1 is off the scale
  assert.deepEqual(marksInColumn(cells, 21), []); // x = 0.1 is off the scale
  assert.ok(marksInColumn(cells, 0).length > 0 && marksInColumn(cells, 40).length > 0);
});

test('plot treats overflow as a gap and clips to a fixed y range', () => {
  const overflow = plot('x^1000', { from: 0, to: 1000, width: 5, height: 5 });
  const cells = cellsOf(overflow, { height: 5, width: 5, gutter: 2 });
  assert.equal(cells.join('').split('*').length - 1, 1); // only x = 0 is finite
  const clipped = cellsOf(plot('x', { from: 0, to: 10, width: 11, height: 6, yMin: 0, yMax: 5 }), { height: 6, width: 11, gutter: 1 });
  for (let c = 0; c <= 5; c++) assert.equal(marksInColumn(clipped, c).length, 1);
  for (let c = 6; c <= 10; c++) assert.deepEqual(marksInColumn(clipped, c), []);
});

test('plot takes the variable, constants and user-defined functions', () => {
  const byVar = plot('a * t', { variable: 't', vars: { a: 2 }, from: 0, to: 1, width: 5, height: 5 });
  assert.equal(byVar, plot('2 * x', { from: 0, to: 1, width: 5, height: 5 }));
  const functions = new Map();
  calculate('f(x) = x^2', {}, functions);
  assert.equal(plot('f(x)', { functions, from: -2, to: 2, width: 9, height: 5 }), plot('x^2', { from: -2, to: 2, width: 9, height: 5 }));
});

test('plot validates its options', () => {
  const base = { width: 5, height: 5 };
  assert.throws(() => plot('x', { ...base, from: 1, to: 1 }), RangeError);
  assert.throws(() => plot('x', { ...base, from: 2, to: 1 }), RangeError);
  assert.throws(() => plot('x', { ...base, from: NaN }), TypeError);
  assert.throws(() => plot('x', { ...base, to: Infinity }), TypeError);
  for (const bad of [1, 501, 2.5, '5', NaN]) {
    assert.throws(() => plot('x', { width: bad, height: 5 }), RangeError, `width ${bad}`);
    assert.throws(() => plot('x', { width: 5, height: bad }), RangeError, `height ${bad}`);
  }
  assert.throws(() => plot('x', { ...base, yMin: 1, yMax: 1 }), RangeError);
  assert.throws(() => plot('x', { ...base, yMin: NaN }), TypeError);
  assert.throws(() => plot('x', { ...base, variable: '1x' }), TypeError);
  for (const marks of [[], ['ab'], [1], 'x', ['']]) {
    assert.throws(() => plot('x', { ...base, marks }), TypeError, JSON.stringify(marks));
  }
  assert.throws(() => plot([], base), TypeError);
  for (const bad of [5, null, undefined]) assert.throws(() => plot(bad, base), TypeError);
});

test('plot reports undefined names, syntax errors and nothing to plot', () => {
  assert.throws(() => plot('y', { width: 5, height: 5 }), (err) => err instanceof EvaluationError && /undefined variable 'y'/.test(err.message));
  assert.throws(() => plot('foo(x)', { width: 5, height: 5 }), /undefined function 'foo'/);
  assert.throws(() => plot('1 +', { width: 5, height: 5 }), ParseError);
  assert.throws(() => plot('sqrt(x)', { from: -4, to: -1, width: 5, height: 5 }), (err) => err instanceof NumericError && /nothing to plot/.test(err.message));
  assert.throws(() => plot('f(x) = x', { width: 5, height: 5 }), NumericError);
  assert.ok(new NumericError('x') instanceof CalcError);
});

test('repl :plot draws with the default size and the given range', () => {
  const { stdout, stderr, code } = runRepl(':plot x from 0 to 4\n');
  assert.equal(stdout, `${plot('x', { from: 0, to: 4, width: 60, height: 16 })}\n`);
  assert.equal(stderr, '');
  assert.equal(code, 0);
});

test('repl :plot draws several expressions and uses assigned variables', () => {
  const { stdout } = runRepl('a = 2\n:plot a*x; x from 0 to 1\n');
  const expected = plot(['a*x', 'x'], { vars: { a: 2 }, from: 0, to: 1, width: 60, height: 16 });
  assert.equal(stdout, `a = 2\n${expected}\n`);
  assert.ok(stdout.includes('* a*x   o x'));
});

test('repl :plot reports usage and errors on stderr and keeps going, and :help lists it', () => {
  const { stdout, stderr, code } = runRepl(':plot\n:plot ;\n:plot y\n:plot sqrt(x) from -4 to -1\n:plot x from 4 to 0\n:plot 1 +\n1 + 1\n');
  assert.equal(stdout, '2\n');
  const lines = stderr.trim().split('\n');
  assert.deepEqual(lines.slice(0, 2), Array(2).fill('error: usage: :plot <expression> [; <expression> ...] [from <a> to <b>]'));
  assert.equal(lines[2], "error: undefined variable 'y'");
  assert.match(lines[3], /^error: nothing to plot/);
  assert.equal(lines[4], 'error: from must be less than to');
  assert.match(lines[5], /^error: unexpected end of input/);
  assert.equal(code, 0);
  assert.ok(runRepl(':help\n').stdout.includes(':plot EXPR'));
});
