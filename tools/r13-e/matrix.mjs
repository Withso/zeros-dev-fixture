// Matrices as arrays of rows of numbers: [[1, 2], [3, 4]].
//
// Text syntax: "[1, 2; 3, 4]" - entries separated by commas, rows by semicolons. Each entry is
// a calculator expression, so "[1, 2*x; sqrt(4), min(1, 2)]" works with { vars: { x: 3 } }.
//
// Shape and singularity problems throw MatrixError (a CalcError); arguments of the wrong
// JavaScript type throw TypeError. A matrix counts as singular when a pivot is smaller than
// 1e-12 times the largest absolute entry.

import { parse } from './parser.mjs';
import { evaluate } from './evaluator.mjs';
import { MatrixError } from './errors.mjs';

const EPSILON = 1e-12;
const MAX_SIZE = 200;

// Checks that `m` is a non-empty rectangular array of finite numbers; returns [rows, cols].
function shape(m, name = 'matrix') {
  if (!Array.isArray(m) || !m.every(Array.isArray)) throw new TypeError(`${name} must be an array of rows`);
  for (const row of m) {
    for (const x of row) {
      if (typeof x !== 'number' || !Number.isFinite(x)) throw new TypeError(`${name} entries must be finite numbers`);
    }
  }
  if (m.length === 0 || m[0].length === 0) throw new MatrixError(`${name} must not be empty`);
  if (m.length > MAX_SIZE || m[0].length > MAX_SIZE) throw new MatrixError(`${name} is larger than ${MAX_SIZE} rows or columns`);
  if (m.some((row) => row.length !== m[0].length)) throw new MatrixError(`${name} rows must all have the same length`);
  return [m.length, m[0].length];
}

function square(m, name = 'matrix') {
  const [rows, cols] = shape(m, name);
  if (rows !== cols) throw new MatrixError(`${name} must be square, but it is ${rows}x${cols}`);
  return rows;
}

const copy = (m) => m.map((row) => row.slice());
const scaleOf = (m) => Math.max(...m.flat().map(Math.abs));

// Splits on `separator` outside parentheses.
export function splitTopLevel(text, separator) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '(') depth++;
    else if (c === ')') depth--;
    else if (c === separator && depth === 0) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(text.slice(start));
  return parts;
}

// "[1, 2; 3, 4]" -> [[1, 2], [3, 4]]. Options: { vars, functions } for the entry expressions.
export function parseMatrix(text, { vars = {}, functions = new Map() } = {}) {
  if (typeof text !== 'string') throw new TypeError('matrix text must be a string');
  const body = /^\s*\[([^\[\]]*)\]\s*$/.exec(text);
  if (!body) throw new MatrixError(`expected a matrix such as "[1, 2; 3, 4]", got "${text.trim()}"`);
  const rows = splitTopLevel(body[1], ';').map((row) =>
    splitTopLevel(row, ',').map((entry) => {
      if (entry.trim() === '') throw new MatrixError('empty matrix entry');
      const value = evaluate(parse(entry), vars, functions);
      if (typeof value !== 'number') throw new MatrixError(`matrix entry "${entry.trim()}" is not a number`);
      return value;
    }),
  );
  shape(rows);
  return rows;
}

// Text for a matrix. Default: right-aligned columns, one line per row. { inline: true } gives
// "[1, 2; 3, 4]". Entries are rounded to `precision` significant digits (default 12).
export function formatMatrix(m, { inline = false, precision = 12 } = {}) {
  shape(m);
  const cell = (x) => String(Number(x.toPrecision(precision)) + 0);
  const cells = m.map((row) => row.map(cell));
  if (inline) return `[${cells.map((row) => row.join(', ')).join('; ')}]`;
  const widths = cells[0].map((_, j) => Math.max(...cells.map((row) => row[j].length)));
  return cells.map((row) => `| ${row.map((c, j) => c.padStart(widths[j])).join('  ')} |`).join('\n');
}

export function identityMatrix(n) {
  if (!Number.isInteger(n)) throw new TypeError('size must be an integer');
  if (n < 1 || n > MAX_SIZE) throw new MatrixError(`size must be between 1 and ${MAX_SIZE}`);
  return Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)));
}

export function transpose(m) {
  const [rows, cols] = shape(m);
  return Array.from({ length: cols }, (_, j) => Array.from({ length: rows }, (_, i) => m[i][j]));
}

export function matrixAdd(a, b) {
  const [r, c] = shape(a, 'left matrix');
  const [r2, c2] = shape(b, 'right matrix');
  if (r !== r2 || c !== c2) throw new MatrixError(`cannot add a ${r}x${c} matrix and a ${r2}x${c2} matrix`);
  return a.map((row, i) => row.map((x, j) => x + b[i][j]));
}

export function matrixMultiply(a, b) {
  const [r, k] = shape(a, 'left matrix');
  const [k2, c] = shape(b, 'right matrix');
  if (k !== k2) throw new MatrixError(`cannot multiply a ${r}x${k} matrix by a ${k2}x${c} matrix`);
  return Array.from({ length: r }, (_, i) =>
    Array.from({ length: c }, (_, j) => {
      let sum = 0;
      for (let t = 0; t < k; t++) sum += a[i][t] * b[t][j];
      return sum;
    }),
  );
}

// Exact determinant of an integer matrix by the Bareiss algorithm; null if it would overflow
// the safe integer range when converted back.
function bareiss(m) {
  const n = m.length;
  const a = m.map((row) => row.map(BigInt));
  let sign = 1n;
  let previous = 1n;
  for (let k = 0; k < n - 1; k++) {
    if (a[k][k] === 0n) {
      const swap = a.findIndex((row, i) => i > k && row[k] !== 0n);
      if (swap === -1) return 0;
      [a[k], a[swap]] = [a[swap], a[k]];
      sign = -sign;
    }
    for (let i = k + 1; i < n; i++) {
      for (let j = k + 1; j < n; j++) a[i][j] = (a[i][j] * a[k][k] - a[i][k] * a[k][j]) / previous;
    }
    previous = a[k][k];
  }
  const d = sign * a[n - 1][n - 1];
  return Math.abs(Number(d)) <= Number.MAX_SAFE_INTEGER ? Number(d) : null;
}

// Gaussian elimination with partial pivoting on a copy; returns { rows, sign, rank }.
function eliminate(m, columns = m[0].length) {
  const a = copy(m);
  const tolerance = EPSILON * scaleOf(m);
  let sign = 1;
  let rank = 0;
  for (let col = 0; col < columns && rank < a.length; col++) {
    let best = rank;
    for (let i = rank + 1; i < a.length; i++) if (Math.abs(a[i][col]) > Math.abs(a[best][col])) best = i;
    if (Math.abs(a[best][col]) <= tolerance) continue;
    if (best !== rank) {
      [a[best], a[rank]] = [a[rank], a[best]];
      sign = -sign;
    }
    for (let i = rank + 1; i < a.length; i++) {
      const factor = a[i][col] / a[rank][col];
      if (factor === 0) continue;
      for (let j = col; j < a[i].length; j++) a[i][j] -= factor * a[rank][j];
    }
    rank++;
  }
  return { rows: a, sign, rank };
}

export function determinant(m) {
  const n = square(m);
  if (n === 1) return m[0][0];
  if (m.flat().every(Number.isInteger)) {
    const exact = bareiss(m);
    if (exact !== null) return exact + 0;
  }
  const { rows, sign, rank } = eliminate(m);
  if (rank < n) return 0;
  let d = sign;
  for (let i = 0; i < n; i++) d *= rows[i][i];
  return d;
}

export function rank(m) {
  shape(m);
  return eliminate(m).rank;
}

// Solves the augmented system [A | B] by Gauss-Jordan elimination; returns the solution columns.
function solveSystem(a, b) {
  const n = a.length;
  const aug = a.map((row, i) => [...row, ...b[i]]);
  const tolerance = EPSILON * scaleOf(a);
  for (let col = 0; col < n; col++) {
    let best = col;
    for (let i = col + 1; i < n; i++) if (Math.abs(aug[i][col]) > Math.abs(aug[best][col])) best = i;
    if (Math.abs(aug[best][col]) <= tolerance) throw new MatrixError('matrix is singular');
    [aug[best], aug[col]] = [aug[col], aug[best]];
    const pivot = aug[col][col];
    aug[col] = aug[col].map((x) => x / pivot);
    for (let i = 0; i < n; i++) {
      if (i === col || aug[i][col] === 0) continue;
      const factor = aug[i][col];
      aug[i] = aug[i].map((x, j) => x - factor * aug[col][j]);
    }
  }
  return aug.map((row) => row.slice(n));
}

export function inverse(m) {
  const n = square(m);
  return solveSystem(m, identityMatrix(n));
}

// Solves A x = b. `b` is an array of numbers or a column matrix; returns an array of numbers.
export function solveLinear(a, b) {
  const n = square(a, 'coefficient matrix');
  if (!Array.isArray(b)) throw new TypeError('right-hand side must be an array');
  const column = b.every(Array.isArray) ? b : b.map((x) => [x]);
  const [rows, cols] = shape(column, 'right-hand side');
  if (cols !== 1) throw new MatrixError(`right-hand side must be a single column, but it is ${rows}x${cols}`);
  if (rows !== n) throw new MatrixError(`right-hand side has ${rows} entries but the matrix has ${n} rows`);
  return solveSystem(a, column).map((row) => row[0]);
}

