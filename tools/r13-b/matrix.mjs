// Exact matrix arithmetic: a Matrix is an immutable rectangular grid of
// Fractions, so every operation (including determinant, inverse and solving
// linear systems) is exact, with no rounding error.
//
//   new Matrix([[1, 2], [3, 4]])      entries: Fraction, BigInt, finite number
//   Matrix.parse('1 2; 3 4')            or string ("1/2", "0.25"); same text as toString()
//   Matrix.identity(n), Matrix.zeros(rows, cols)
//   add sub mul neg transpose pow trace determinant rank rref inverse solve
//
// Errors: a TypeError for arguments of the wrong JavaScript type, a RangeError
// for bad sizes, indexes and exponents, a SyntaxError for text that is not a
// matrix, and a MatrixError (a CalcError) for a mathematically impossible
// operation: mismatched dimensions, a non-square matrix where a square one is
// needed, or a singular matrix.

import { Fraction } from './fraction.mjs';
import { CalcError } from './lexer.mjs';

/** Largest number of rows or columns accepted. */
export const MAX_MATRIX_SIZE = 64;

export class MatrixError extends CalcError {
  constructor(message) {
    super(message);
    this.name = 'MatrixError';
  }
}

const ZERO = new Fraction(0n);
const ONE = new Fraction(1n);

function checkSize(value, what) {
  if (!Number.isInteger(value) || value < 1 || value > MAX_MATRIX_SIZE) {
    throw new RangeError(`${what} must be an integer from 1 to ${MAX_MATRIX_SIZE}`);
  }
}

function toFraction(value) {
  if (!(value instanceof Fraction) && !['bigint', 'number', 'string'].includes(typeof value)) {
    throw new TypeError('Matrix entries must be Fractions, BigInts, numbers or strings');
  }
  return Fraction.from(value);
}

export class Matrix {
  #data;

  /** @param {Array<Array<Fraction|bigint|number|string>>} rows a non-empty rectangular array of arrays */
  constructor(rows) {
    if (!Array.isArray(rows) || !rows.every(Array.isArray)) throw new TypeError('rows must be an array of arrays');
    checkSize(rows.length, 'The number of rows');
    checkSize(rows[0].length, 'The number of columns');
    if (rows.some((row) => row.length !== rows[0].length)) throw new RangeError('All rows must have the same length');
    this.#data = Object.freeze(rows.map((row) => Object.freeze(row.map(toFraction))));
    this.rows = rows.length;
    this.cols = rows[0].length;
    Object.freeze(this);
  }

  static identity(n) {
    checkSize(n, 'The size');
    return Matrix.#build(n, n, (i, j) => (i === j ? ONE : ZERO));
  }

  static zeros(rows, cols = rows) {
    checkSize(rows, 'The number of rows');
    checkSize(cols, 'The number of columns');
    return Matrix.#build(rows, cols, () => ZERO);
  }

  /** Parse "1 2; 3 4": rows are separated by `;` or newlines, entries by spaces or commas. */
  static parse(text) {
    if (typeof text !== 'string') throw new TypeError('text must be a string');
    const rows = text
      .split(/[;\n]/)
      .map((row) => row.trim())
      .filter((row) => row !== '')
      .map((row) => row.split(/[\s,]+/));
    if (rows.length === 0) throw new SyntaxError('Empty matrix');
    if (rows.some((row) => row.length !== rows[0].length)) throw new SyntaxError('All rows must have the same number of entries');
    return new Matrix(rows);
  }

  static #build(rows, cols, entry) {
    return new Matrix(Array.from({ length: rows }, (_, i) => Array.from({ length: cols }, (_, j) => entry(i, j))));
  }

  get isSquare() {
    return this.rows === this.cols;
  }

  /** The entry in row `i`, column `j` (both 0-based). */
  get(i, j) {
    if (!Number.isInteger(i) || !Number.isInteger(j) || i < 0 || j < 0 || i >= this.rows || j >= this.cols) {
      throw new RangeError(`Index (${i}, ${j}) is outside a ${this.rows}x${this.cols} matrix`);
    }
    return this.#data[i][j];
  }

  /** A fresh array of arrays of Fractions. */
  toArray() {
    return this.#data.map((row) => [...row]);
  }

  /** A fresh array of arrays of (approximate) numbers. */
  toNumbers() {
    return this.#data.map((row) => row.map((entry) => entry.toNumber()));
  }

  toString() {
    return this.#data.map((row) => row.join(' ')).join('; ');
  }

  equals(other) {
    return (
      other instanceof Matrix &&
      this.rows === other.rows &&
      this.cols === other.cols &&
      this.#data.every((row, i) => row.every((entry, j) => entry.equals(other.#data[i][j])))
    );
  }

  #map(fn) {
    return Matrix.#build(this.rows, this.cols, (i, j) => fn(this.#data[i][j], i, j));
  }

  #sameShape(other, op) {
    if (!(other instanceof Matrix)) throw new TypeError('other must be a Matrix');
    if (other.rows !== this.rows || other.cols !== this.cols) {
      throw new MatrixError(`Cannot ${op} a ${this.rows}x${this.cols} and a ${other.rows}x${other.cols} matrix`);
    }
  }

  #needSquare(what) {
    if (!this.isSquare) throw new MatrixError(`The ${what} needs a square matrix, got ${this.rows}x${this.cols}`);
  }

  add(other) {
    this.#sameShape(other, 'add');
    return this.#map((entry, i, j) => entry.add(other.#data[i][j]));
  }

  sub(other) {
    this.#sameShape(other, 'subtract');
    return this.#map((entry, i, j) => entry.sub(other.#data[i][j]));
  }

  neg() {
    return this.#map((entry) => entry.neg());
  }

  /** Matrix product with a Matrix, or every entry times a scalar (Fraction, BigInt, number or string). */
  mul(other) {
    if (!(other instanceof Matrix)) {
      const scalar = toFraction(other);
      return this.#map((entry) => entry.mul(scalar));
    }
    if (this.cols !== other.rows) {
      throw new MatrixError(`Cannot multiply a ${this.rows}x${this.cols} and a ${other.rows}x${other.cols} matrix`);
    }
    return Matrix.#build(this.rows, other.cols, (i, j) => {
      let sum = ZERO;
      for (let k = 0; k < this.cols; k++) sum = sum.add(this.#data[i][k].mul(other.#data[k][j]));
      return sum;
    });
  }

  transpose() {
    return Matrix.#build(this.cols, this.rows, (i, j) => this.#data[j][i]);
  }

  /** Integer power by repeated squaring; `pow(0)` is the identity and a negative exponent uses the inverse. */
  pow(exponent) {
    if (!Number.isSafeInteger(exponent)) throw new RangeError('The exponent must be an integer');
    this.#needSquare('power');
    let base = exponent < 0 ? this.inverse() : this;
    let result = Matrix.identity(this.rows);
    for (let n = Math.abs(exponent); n > 0; n = Math.floor(n / 2)) {
      if (n % 2 === 1) result = result.mul(base);
      if (n > 1) base = base.mul(base);
    }
    return result;
  }

  trace() {
    this.#needSquare('trace');
    return this.#data.reduce((sum, row, i) => sum.add(row[i]), ZERO);
  }

  /**
   * Gauss-Jordan elimination on a copy. Returns the reduced rows, the pivot
   * column of each non-zero row, and the determinant sign/scale accumulated
   * from row swaps and scalings (the determinant, when every column has a pivot).
   */
  #eliminate(limitCols = this.cols) {
    const a = this.toArray();
    const pivots = [];
    let factor = ONE; // product of the pivots, times -1 per row swap
    let row = 0;
    for (let col = 0; col < limitCols && row < this.rows; col++) {
      const found = a.findIndex((r, i) => i >= row && !r[col].isZero());
      if (found === -1) continue;
      if (found !== row) {
        [a[row], a[found]] = [a[found], a[row]];
        factor = factor.neg();
      }
      const pivot = a[row][col];
      factor = factor.mul(pivot);
      a[row] = a[row].map((entry) => entry.div(pivot));
      for (let i = 0; i < this.rows; i++) {
        if (i === row || a[i][col].isZero()) continue;
        const scale = a[i][col];
        a[i] = a[i].map((entry, j) => entry.sub(scale.mul(a[row][j])));
      }
      pivots.push(col);
      row++;
    }
    return { rows: a, pivots, factor };
  }

  determinant() {
    this.#needSquare('determinant');
    const { pivots, factor } = this.#eliminate();
    return pivots.length === this.rows ? factor : ZERO;
  }

  rank() {
    return this.#eliminate().pivots.length;
  }

  /** The reduced row echelon form. */
  rref() {
    return new Matrix(this.#eliminate().rows);
  }

  inverse() {
    this.#needSquare('inverse');
    const n = this.rows;
    const augmented = new Matrix(this.#data.map((row, i) => [...row, ...Array.from({ length: n }, (_, j) => (i === j ? ONE : ZERO))]));
    const { rows, pivots } = augmented.#eliminate(n);
    if (pivots.length < n) throw new MatrixError('The matrix is singular, so it has no inverse');
    return new Matrix(rows.map((row) => row.slice(n)));
  }

  /**
   * Solve `this * x = b` for x. `b` is an array of entries (a column vector) or
   * a Matrix with the same number of rows; the result is a Matrix of the same
   * shape as `b`.
   */
  solve(b) {
    this.#needSquare('solve');
    if (!(b instanceof Matrix) && !Array.isArray(b)) throw new TypeError('b must be an array or a Matrix');
    const rhs = b instanceof Matrix ? b : new Matrix(b.map((entry) => [entry]));
    if (rhs.rows !== this.rows) throw new MatrixError(`Cannot solve a ${this.rows}x${this.cols} system with ${rhs.rows} right-hand-side rows`);
    const augmented = new Matrix(this.#data.map((row, i) => [...row, ...rhs.#data[i]]));
    const { rows, pivots } = augmented.#eliminate(this.cols);
    if (pivots.length < this.cols) throw new MatrixError('The matrix is singular, so the system has no unique solution');
    return new Matrix(rows.map((row) => row.slice(this.cols)));
  }
}
