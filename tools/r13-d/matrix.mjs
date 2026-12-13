// Exact matrix algebra over Rational numbers.
//
//   matrix.determinant([[1, 2], [3, 4]])            // Rational -2
//   matrix.formatMatrix(matrix.inverse([[1, 2], [3, 4]]))   // "[[-2, 1], [3/2, -1/2]]"
//   matrix.formatVector(matrix.solveLinear([[2, 1], [1, 3]], [5, 10]))   // "[1, 3]"
//
// Matrices are arrays of equal-length arrays whose entries are numbers, BigInts or
// Rationals; every result is a fresh array of Rationals and inputs are never modified.
// Arithmetic is exact, so there is no rounding and no tolerance in the zero tests.
// Mathematical failures (singular matrix, size mismatch) throw RangeError; input that
// is not a matrix at all throws TypeError.

import { Rational } from "./rational.mjs";

const ZERO = new Rational(0n);
const ONE = new Rational(1n);

// Validates and converts to a fresh matrix of Rationals.
export function toMatrix(rows) {
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new TypeError("expected a matrix: a non-empty list of equal-length lists");
  }
  const width = Array.isArray(rows[0]) ? rows[0].length : -1;
  if (width < 1 || rows.some((row) => !Array.isArray(row) || row.length !== width)) {
    throw new TypeError("expected a matrix: a non-empty list of equal-length lists");
  }
  return rows.map((row) => row.map((entry) => Rational.from(entry)));
}

const rowCount = (m) => m.length;
const colCount = (m) => m[0].length;
const copy = (m) => m.map((row) => [...row]);

export function identity(n) {
  if (!Number.isInteger(n) || n < 1) throw new TypeError("expected a positive integer size");
  return Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? ONE : ZERO)));
}

export function transpose(a) {
  const m = toMatrix(a);
  return m[0].map((_, j) => m.map((row) => row[j]));
}

function sameSize(a, b, what) {
  if (rowCount(a) !== rowCount(b) || colCount(a) !== colCount(b)) {
    throw new RangeError(`Cannot ${what} a ${rowCount(a)}x${colCount(a)} and a ${rowCount(b)}x${colCount(b)} matrix`);
  }
}

export function add(a, b) {
  const [x, y] = [toMatrix(a), toMatrix(b)];
  sameSize(x, y, "add");
  return x.map((row, i) => row.map((v, j) => v.add(y[i][j])));
}

export function subtract(a, b) {
  const [x, y] = [toMatrix(a), toMatrix(b)];
  sameSize(x, y, "subtract");
  return x.map((row, i) => row.map((v, j) => v.sub(y[i][j])));
}

export function scale(a, k) {
  const factor = Rational.from(k);
  return toMatrix(a).map((row) => row.map((v) => v.mul(factor)));
}

export function multiply(a, b) {
  const [x, y] = [toMatrix(a), toMatrix(b)];
  if (colCount(x) !== rowCount(y)) {
    throw new RangeError(`Cannot multiply a ${rowCount(x)}x${colCount(x)} and a ${rowCount(y)}x${colCount(y)} matrix`);
  }
  return x.map((row) =>
    y[0].map((_, j) => row.reduce((sum, v, k) => sum.add(v.mul(y[k][j])), ZERO)),
  );
}

// Gauss-Jordan elimination on a copy. Returns the reduced row echelon form, the pivot
// columns, and the sign of the row permutation (needed for determinants).
function reduce(m, columns = colCount(m)) {
  const a = copy(m);
  const pivots = [];
  let sign = 1;
  let r = 0;
  for (let c = 0; c < columns && r < rowCount(a); c++) {
    const p = a.findIndex((row, i) => i >= r && row[c].sign !== 0);
    if (p === -1) continue;
    if (p !== r) {
      [a[p], a[r]] = [a[r], a[p]];
      sign = -sign;
    }
    const pivot = a[r][c];
    a[r] = a[r].map((v) => v.div(pivot));
    for (let i = 0; i < rowCount(a); i++) {
      if (i !== r && a[i][c].sign !== 0) {
        const factor = a[i][c];
        a[i] = a[i].map((v, j) => v.sub(factor.mul(a[r][j])));
      }
    }
    pivots.push(c);
    r++;
  }
  return { matrix: a, pivots, sign };
}

function square(m, what) {
  if (rowCount(m) !== colCount(m)) {
    throw new RangeError(`The ${what} of a ${rowCount(m)}x${colCount(m)} matrix is not defined: it must be square`);
  }
}

// Reduced row echelon form: { matrix, pivots } where pivots are the pivot column indices.
export function rref(a) {
  const { matrix, pivots } = reduce(toMatrix(a));
  return { matrix, pivots };
}

export function rank(a) {
  return reduce(toMatrix(a)).pivots.length;
}

export function determinant(a) {
  const m = toMatrix(a);
  square(m, "determinant");
  // Forward elimination only: the determinant is the product of the pivots times the permutation sign.
  const rows = copy(m);
  let det = ONE;
  for (let c = 0; c < rowCount(rows); c++) {
    const p = rows.findIndex((row, i) => i >= c && row[c].sign !== 0);
    if (p === -1) return ZERO;
    if (p !== c) {
      [rows[p], rows[c]] = [rows[c], rows[p]];
      det = det.neg();
    }
    det = det.mul(rows[c][c]);
    for (let i = c + 1; i < rowCount(rows); i++) {
      const factor = rows[i][c].div(rows[c][c]);
      if (factor.sign !== 0) rows[i] = rows[i].map((v, j) => v.sub(factor.mul(rows[c][j])));
    }
  }
  return det;
}

export function inverse(a) {
  const m = toMatrix(a);
  square(m, "inverse");
  const n = rowCount(m);
  const augmented = m.map((row, i) => [...row, ...identity(n)[i]]);
  const { matrix, pivots } = reduce(augmented, n);
  if (pivots.length < n) throw new RangeError("Matrix is singular");
  return matrix.map((row) => row.slice(n));
}

// Solves A x = b for a square A. `b` is a list of n entries or an n x 1 matrix. Returns the
// solution as a list of Rationals; throws RangeError unless the solution is unique.
export function solveLinear(a, b) {
  const m = toMatrix(a);
  square(m, "solution");
  const n = rowCount(m);
  const column = Array.isArray(b) && b.length > 0 && Array.isArray(b[0]) ? toMatrix(b) : null;
  if (column !== null && colCount(column) !== 1) throw new RangeError("The right-hand side must be a single column");
  const rhs = column ? column.map((row) => row[0]) : Array.isArray(b) ? b.map((v) => Rational.from(v)) : null;
  if (rhs === null) throw new TypeError("expected the right-hand side to be a list or a column matrix");
  if (rhs.length !== n) throw new RangeError(`Expected ${n} right-hand side entries but got ${rhs.length}`);
  const { matrix, pivots } = reduce(m.map((row, i) => [...row, rhs[i]]));
  if (pivots.length !== n || pivots.some((p, i) => p !== i)) {
    throw new RangeError("The system has no unique solution");
  }
  return matrix.map((row) => row[n]);
}

export function formatVector(v) {
  return `[${v.map(String).join(", ")}]`;
}

export function formatMatrix(m) {
  return `[${m.map(formatVector).join(", ")}]`;
}

// Splits text such as "[[1, 2], [3, max(4, 5)]] [6, 7]" into its top-level bracketed
// lists, as nested arrays of entry strings. Entries may contain parentheses and commas
// inside them. Throws SyntaxError for malformed input; entries are not evaluated.
export function parseBrackets(text) {
  if (typeof text !== "string") throw new TypeError("expected a string");
  let i = 0;
  const skip = () => {
    while (i < text.length && /\s/.test(text[i])) i++;
  };

  function list() {
    i++; // "["
    const items = [];
    for (;;) {
      skip();
      if (text[i] === "[") {
        items.push(list());
      } else {
        const start = i;
        let depth = 0;
        while (i < text.length) {
          const c = text[i];
          if (c === "(") depth++;
          else if (c === ")") depth--;
          else if (c === "[") throw new SyntaxError(`Unexpected "[" at position ${i}`);
          else if (depth === 0 && (c === "," || c === "]")) break;
          i++;
        }
        if (i >= text.length) throw new SyntaxError('Missing "]"');
        const entry = text.slice(start, i).trim();
        if (entry === "") throw new SyntaxError(`Empty entry at position ${i}`);
        items.push(entry);
      }
      skip();
      if (text[i] === ",") {
        i++;
      } else if (text[i] === "]") {
        i++;
        return items;
      } else {
        throw new SyntaxError(i >= text.length ? 'Missing "]"' : `Expected "," or "]" at position ${i}`);
      }
    }
  }

  const groups = [];
  skip();
  while (i < text.length) {
    if (text[i] !== "[") throw new SyntaxError(`Expected "[" at position ${i}`);
    groups.push(list());
    skip();
  }
  if (groups.length === 0) throw new SyntaxError("Expected a matrix such as [[1, 2], [3, 4]]");
  return groups;
}
