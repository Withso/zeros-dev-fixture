// ASCII plots of expressions.
//
//   plot('x', { from: 0, to: 4, width: 5, height: 5 })
//
//   4 |   *
//     |  *
//     | *
//     |*
//   0 *----
//     0   4
//
// One or more expressions in a single variable (default x) are sampled once per column, drawn
// with a different mark each, and connected vertically where the curve is steep. The axes are
// drawn through zero when zero is in range, and the corner labels give the y range and the x
// range. Points where an expression is undefined (sqrt of a negative, a pole) or outside the
// y range are left as gaps.

import { CalcError, EvaluationError, NumericError } from './errors.mjs';
import { parse } from './parser.mjs';
import { evaluate, BUILTIN_FUNCTIONS } from './evaluator.mjs';
import { unparse } from './printer.mjs';

const DEFAULT_MARKS = ['*', 'o', 'x', '#', '@'];
const MAX_SIZE = 500;

const fmt = (n) => String(Number(n.toPrecision(4)));

function checkFinite(value, name) {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new TypeError(`${name} must be a finite number`);
}

function checkSize(value, name) {
  if (!Number.isInteger(value) || value < 2 || value > MAX_SIZE) {
    throw new RangeError(`${name} must be an integer from 2 to ${MAX_SIZE}`);
  }
}

// Names an expression uses that nothing defines: a typo should be an error, not an empty plot.
function checkNames(node, variable, vars, functions) {
  switch (node.type) {
    case 'var':
      if (node.name !== variable && !Object.hasOwn(vars, node.name)) {
        throw new EvaluationError(`undefined variable '${node.name}'`);
      }
      return;
    case 'call':
      if (!functions.has(node.name) && !BUILTIN_FUNCTIONS.includes(node.name)) {
        throw new EvaluationError(`undefined function '${node.name}'`);
      }
      node.args.forEach((arg) => checkNames(arg, variable, vars, functions));
      return;
    case 'unary':
      checkNames(node.arg, variable, vars, functions);
      return;
    case 'binary':
      checkNames(node.left, variable, vars, functions);
      checkNames(node.right, variable, vars, functions);
      return;
    default:
  }
}

// plot(expressions, options): a string of lines. `expressions` is one expression or an array of
// them (strings or syntax trees). Options: { from = -10, to = 10, width = 60, height = 20,
// variable = 'x', vars = {}, functions = new Map(), yMin, yMax, axes = true, marks }.
export function plot(expressions, options = {}) {
  const {
    from = -10,
    to = 10,
    width = 60,
    height = 20,
    variable = 'x',
    vars = {},
    functions = new Map(),
    axes = true,
    marks = DEFAULT_MARKS,
  } = options;
  checkFinite(from, 'from');
  checkFinite(to, 'to');
  if (!(from < to)) throw new RangeError('from must be less than to');
  checkSize(width, 'width');
  checkSize(height, 'height');
  if (typeof variable !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(variable)) {
    throw new TypeError('variable must be an identifier name');
  }
  if (options.yMin !== undefined) checkFinite(options.yMin, 'yMin');
  if (options.yMax !== undefined) checkFinite(options.yMax, 'yMax');
  if (options.yMin !== undefined && options.yMax !== undefined && !(options.yMin < options.yMax)) {
    throw new RangeError('yMin must be less than yMax');
  }
  if (!Array.isArray(marks) || marks.length === 0 || marks.some((m) => typeof m !== 'string' || [...m].length !== 1)) {
    throw new TypeError('marks must be a non-empty array of single characters');
  }
  const list = Array.isArray(expressions) ? expressions : [expressions];
  if (list.length === 0) throw new TypeError('plot needs at least one expression');

  // Sample every expression at one x per column.
  const xs = Array.from({ length: width }, (_, c) => (c === width - 1 ? to : from + ((to - from) * c) / (width - 1)));
  const series = list.map((item) => {
    let tree = item;
    if (typeof item === 'string') tree = parse(item);
    else if (item === null || typeof item !== 'object') throw new TypeError('expression must be a string or a syntax tree');
    if (tree.type === 'def') throw new NumericError('cannot plot a function definition');
    checkNames(tree, variable, vars, functions);
    const scope = { ...vars };
    const ys = xs.map((x) => {
      scope[variable] = x;
      try {
        const y = evaluate(tree, scope, functions);
        return Number.isFinite(y) ? y : NaN;
      } catch (e) {
        if (e instanceof CalcError) return NaN; // undefined at this x
        throw e;
      }
    });
    return { label: typeof item === 'string' ? item.trim() : unparse(tree), ys };
  });

  // y range: given, or fitted to the samples.
  const finite = series.flatMap((s) => s.ys.filter(Number.isFinite));
  if (finite.length === 0) throw new NumericError(`nothing to plot: undefined for every ${variable} in [${fmt(from)}, ${fmt(to)}]`);
  let yBottom = options.yMin ?? Math.min(...finite);
  let yTop = options.yMax ?? Math.max(...finite);
  if (yBottom >= yTop) {
    if (options.yMin !== undefined) yTop = yBottom + 1;
    else if (options.yMax !== undefined) yBottom = yTop - 1;
    else {
      yBottom -= 1;
      yTop += 1;
    }
  }

  const grid = Array.from({ length: height }, () => Array(width).fill(' '));
  const rowOf = (y) => {
    if (!(y >= yBottom && y <= yTop)) return null;
    return Math.round(((yTop - y) / (yTop - yBottom)) * (height - 1));
  };

  if (axes) {
    const zeroRow = rowOf(0);
    const zeroCol = from <= 0 && to >= 0 ? Math.round(((0 - from) / (to - from)) * (width - 1)) : null;
    if (zeroRow !== null) grid[zeroRow].fill('-');
    if (zeroCol !== null) grid.forEach((row) => (row[zeroCol] = '|'));
    if (zeroRow !== null && zeroCol !== null) grid[zeroRow][zeroCol] = '+';
  }

  series.forEach((s, index) => {
    const mark = marks[index % marks.length];
    let previous = null;
    s.ys.forEach((y, c) => {
      const row = Number.isNaN(y) ? null : rowOf(y);
      if (row !== null) {
        if (previous !== null && Math.abs(row - previous) > 1) {
          // fill the rows between two samples, each half in the nearer column
          const [low, high] = previous < row ? [previous, row] : [row, previous];
          for (let k = low + 1; k < high; k++) {
            grid[k][Math.abs(k - previous) <= Math.abs(k - row) ? c - 1 : c] = mark;
          }
        }
        grid[row][c] = mark;
      }
      previous = row;
    });
  });

  const topLabel = fmt(yTop);
  const bottomLabel = fmt(yBottom);
  const gutter = Math.max(topLabel.length, bottomLabel.length);
  const lines = grid.map((row, r) => {
    const label = r === 0 ? topLabel : r === height - 1 ? bottomLabel : '';
    return `${label.padStart(gutter)} ${row.join('')}`.trimEnd();
  });
  const left = fmt(from);
  const right = fmt(to);
  lines.push(`${' '.repeat(gutter + 1)}${left}${' '.repeat(Math.max(1, width - left.length - right.length))}${right}`);
  if (series.length > 1) {
    lines.push(`${' '.repeat(gutter + 1)}${series.map((s, i) => `${marks[i % marks.length]} ${s.label}`).join('   ')}`);
  }
  return lines.join('\n');
}
