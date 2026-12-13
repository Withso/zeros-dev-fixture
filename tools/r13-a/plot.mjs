// Sampling, tables and ASCII plots of expressions.
//
//   (all accept vars: values of other variables, funcs: user-defined functions)
//   sample(src, { from, to, steps })          [{ x, y }] with y = null where undefined
//   table(src, { from, to, steps })           aligned text table
//   plot(src, { from, to, width, height })    ASCII graph with axes
//
// "Undefined" means the expression cannot be evaluated at that point (division by
// zero, sqrt of a negative number, an overflow, ...). Such points are left out of plots.

import { CalcError } from './errors.mjs';
import { prettify, unparse } from './format.mjs';
import { compile } from './solve.mjs';

const NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const MAX_SIZE = 1000;

function checkFinite(value, what) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new CalcError(`Expected ${what} to be a finite number`);
  }
  return value;
}

function checkInteger(value, what, min, max = Infinity) {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new CalcError(`Expected ${what} to be an integer from ${min} to ${max === Infinity ? 'infinity' : max}`);
  }
  return value;
}

function readRange(options) {
  if (options === null || typeof options !== 'object') {
    throw new TypeError('Expected options to be an object');
  }
  const { variable = 'x', vars = {}, funcs = {} } = options;
  if (typeof variable !== 'string' || !NAME_RE.test(variable)) {
    throw new CalcError(`Invalid variable name ${JSON.stringify(variable)}`);
  }
  if (vars === null || typeof vars !== 'object') throw new TypeError('Expected vars to be an object');
  if (funcs === null || typeof funcs !== 'object') throw new TypeError('Expected funcs to be an object');
  const from = checkFinite(options.from, '"from"');
  const to = checkFinite(options.to, '"to"');
  if (from >= to) throw new CalcError('Expected "from" to be less than "to"');
  return { variable, vars, funcs, from, to };
}

// Evaluates the expression at x; undefined points give null.
function evaluator(source, variable, vars, funcs) {
  const fn = compile(source, { funcs });
  return (x) => {
    const scope = Object.assign(Object.create(null), vars);
    scope[variable] = x;
    try {
      const y = fn(scope);
      return Number.isFinite(y) ? y : null;
    } catch (error) {
      if (error instanceof CalcError) return null;
      throw error;
    }
  };
}

/** Evaluates the expression at steps + 1 evenly spaced points from `from` to `to`. */
export function sample(source, options = {}) {
  const { variable, vars, funcs, from, to } = readRange(options);
  const steps = checkInteger(options.steps ?? 100, '"steps"', 1);
  const f = evaluator(source, variable, vars, funcs);
  return Array.from({ length: steps + 1 }, (_, i) => {
    const x = i === steps ? to : from + ((to - from) * i) / steps;
    return { x, y: f(x) };
  });
}

const fmt = (n, digits) => String(Number(n.toPrecision(digits)));

/** A right-aligned text table of x and the expression's value; undefined points show "undefined". */
export function table(source, options = {}) {
  const { variable } = readRange(options);
  const digits = checkInteger(options.digits ?? 6, '"digits"', 1, 21);
  const steps = checkInteger(options.steps ?? 10, '"steps"', 1);
  const label = typeof source === 'string' ? prettify(source) : unparse(source);
  const rows = sample(source, { ...options, steps }).map(({ x, y }) => [
    fmt(x, digits),
    y === null ? 'undefined' : fmt(y, digits),
  ]);
  const all = [[variable, label], ...rows];
  const widths = [0, 1].map((c) => Math.max(...all.map((row) => row[c].length)));
  const line = (row) => row.map((cell, c) => cell.padStart(widths[c])).join(' | ');
  return [line(all[0]), widths.map((w) => '-'.repeat(w)).join('-+-'), ...rows.map(line)].join('\n');
}

/**
 * Draws the graph on a width x height character grid: '*' for the curve,
 * '|' and '-' for the axes (only where 0 is inside the plotted range), then a
 * footer line with the x and y ranges. Trailing spaces are trimmed.
 */
export function plot(source, options = {}) {
  const { variable, vars, funcs, from, to } = readRange(options);
  const width = checkInteger(options.width ?? 60, '"width"', 2, MAX_SIZE);
  const height = checkInteger(options.height ?? 20, '"height"', 2, MAX_SIZE);
  const f = evaluator(source, variable, vars, funcs);

  const ys = Array.from({ length: width }, (_, i) => f(i === width - 1 ? to : from + ((to - from) * i) / (width - 1)));
  const finite = ys.filter((y) => y !== null);

  let yMin = options.yMin === undefined ? undefined : checkFinite(options.yMin, '"yMin"');
  let yMax = options.yMax === undefined ? undefined : checkFinite(options.yMax, '"yMax"');
  if (yMin === undefined || yMax === undefined) {
    if (finite.length === 0) throw new CalcError('No finite values to plot');
    yMin ??= Math.min(...finite);
    yMax ??= Math.max(...finite);
    if (yMin === yMax) {
      yMin -= 1;
      yMax += 1;
    }
  }
  if (yMin >= yMax) throw new CalcError('Expected "yMin" to be less than "yMax"');

  const grid = Array.from({ length: height }, () => Array(width).fill(' '));
  const rowOf = (y) => Math.round(((yMax - y) / (yMax - yMin)) * (height - 1));
  const colOf = (x) => Math.round(((x - from) / (to - from)) * (width - 1));

  if (yMin <= 0 && yMax >= 0) grid[rowOf(0)].fill('-');
  if (from <= 0 && to >= 0) {
    const col = colOf(0);
    grid.forEach((row, r) => {
      row[col] = grid[r][col] === '-' ? '+' : '|';
    });
  }
  ys.forEach((y, col) => {
    if (y !== null && y >= yMin && y <= yMax) grid[rowOf(y)][col] = '*';
  });

  const range = (a, b) => `${fmt(a, 4)} .. ${fmt(b, 4)}`;
  return [...grid.map((row) => row.join('').trimEnd()), `${variable}: ${range(from, to)}   y: ${range(yMin, yMax)}`].join('\n');
}
