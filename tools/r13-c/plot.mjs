// ASCII plotting of expressions.
//
//   sample(expr, options)  [{ x, y }] points; y is undefined where the
//                          expression has no value (division by zero, ...)
//   plot(expr | [exprs], options)  a multi-line string
//
// Options: from (-10), to (10), width (60 columns), height (15 rows), ymin and
// ymax (default: the range of the data), axes (true), plus the usual `variable`,
// `vars` and `functions`. Up to six expressions can share one plot; each gets
// its own marker and a legend line is added.
import { CalcEvalError } from './evaluator.mjs';
import { format } from './printer.mjs';
import { isDomainError, prepare } from './numeric.mjs';

export const MARKERS = ['*', 'o', 'x', '#', '@', '%'];

function requireFinite(value, name) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new TypeError(`${name} must be a finite number`);
  }
}

function requireSize(value, name, min) {
  if (!Number.isInteger(value) || value < min) {
    throw new RangeError(`${name} must be an integer of at least ${min}`);
  }
}

// `points` evenly spaced samples of the expression over [from, to].
export function sample(input, options = {}) {
  const { from = -10, to = 10, points = 100 } = options;
  requireFinite(from, 'from');
  requireFinite(to, 'to');
  if (from >= to) throw new RangeError('from must be less than to');
  requireSize(points, 'points', 2);
  const { f } = prepare(input, options);
  return Array.from({ length: points }, (_, i) => {
    const x = i === points - 1 ? to : from + ((to - from) * i) / (points - 1);
    try {
      return { x, y: f(x) };
    } catch (e) {
      if (isDomainError(e)) return { x, y: undefined };
      throw e;
    }
  });
}

const label = (n) => String(Number(n.toPrecision(4)));

export function plot(input, options = {}) {
  const { from = -10, to = 10, width = 60, height = 15, axes = true } = options;
  requireFinite(from, 'from');
  requireFinite(to, 'to');
  if (from >= to) throw new RangeError('from must be less than to');
  requireSize(width, 'width', 2);
  requireSize(height, 'height', 2);
  const exprs = Array.isArray(input) ? input : [input];
  if (exprs.length < 1 || exprs.length > MARKERS.length) {
    throw new RangeError(`plot takes between 1 and ${MARKERS.length} expressions`);
  }
  for (const key of ['ymin', 'ymax']) {
    if (options[key] !== undefined) requireFinite(options[key], key);
  }

  const series = exprs.map((e) => sample(e, { ...options, from, to, points: width }));
  const values = series.flatMap((s) => s.map((p) => p.y).filter((y) => y !== undefined));
  if (values.length === 0) throw new CalcEvalError('Expression has no values in the plotted range');
  let ymin = options.ymin ?? Math.min(...values);
  let ymax = options.ymax ?? Math.max(...values);
  if (ymin === ymax && options.ymin === undefined && options.ymax === undefined) {
    ymin -= 1;
    ymax += 1;
  }
  if (ymin >= ymax) throw new RangeError('ymin must be less than ymax');

  const rowOf = (y) => Math.round(((ymax - y) / (ymax - ymin)) * (height - 1));
  const colOf = (x) => Math.round(((x - from) / (to - from)) * (width - 1));
  const grid = Array.from({ length: height }, () => Array(width).fill(' '));

  if (axes) {
    const xAxisRow = ymin <= 0 && ymax >= 0 ? rowOf(0) : undefined;
    const yAxisCol = from <= 0 && to >= 0 ? colOf(0) : undefined;
    if (xAxisRow !== undefined) grid[xAxisRow].fill('-');
    if (yAxisCol !== undefined) grid.forEach((row) => (row[yAxisCol] = '|'));
    if (xAxisRow !== undefined && yAxisCol !== undefined) grid[xAxisRow][yAxisCol] = '+';
  }
  series.forEach((points, s) => {
    points.forEach(({ y }, col) => {
      if (y !== undefined && y >= ymin && y <= ymax) grid[rowOf(y)][col] = MARKERS[s];
    });
  });

  const top = label(ymax);
  const bottom = label(ymin);
  const margin = Math.max(top.length, bottom.length);
  const lines = grid.map((row, i) => {
    const tag = i === 0 ? top : i === height - 1 ? bottom : '';
    return `${tag.padStart(margin)} ${row.join('')}`.trimEnd();
  });
  const left = label(from);
  const right = label(to);
  const gap = Math.max(1, width - left.length - right.length);
  lines.push(`${' '.repeat(margin + 1)}${left}${' '.repeat(gap)}${right}`);
  if (exprs.length > 1) {
    lines.push(
      exprs.map((e, i) => `${MARKERS[i]} ${typeof e === 'string' ? e.trim() : format(e)}`).join('   '),
    );
  }
  return lines.join('\n');
}
