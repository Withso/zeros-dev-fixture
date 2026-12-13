// Exact matrices: an immutable Matrix whose entries are Fractions, so determinants,
// inverses and linear solves never lose precision.
//
//   new Matrix([[1, 2], [3, 4]])      entries: Fraction, BigInt, finite number or string
//   Matrix.parse('1 1/2; 3 4')        rows split by ";" or newlines, cells by spaces or commas
//   Matrix.identity(3), Matrix.zeros(2, 3)
//
// Indices are zero-based. Shape mismatches and singular matrices throw RangeError;
// wrong argument types throw TypeError.

import { Fraction } from './fraction.mjs';

const ZERO = new Fraction(0n);
const ONE = new Fraction(1n);

// Gauss-Jordan elimination on a copy of `data` (Fraction[][]); only the first
// `limit` columns are searched for pivots (the rest ride along, as in [A | b]).
function reduce(data, limit = data[0].length) {
  const rows = data.map((row) => [...row]);
  const pivots = [];
  let top = 0;
  for (let col = 0; col < limit && top < rows.length; col++) {
    const found = rows.findIndex((row, i) => i >= top && !row[col].isZero());
    if (found === -1) continue;
    [rows[top], rows[found]] = [rows[found], rows[top]];
    const pivot = rows[top][col];
    rows[top] = rows[top].map((x) => x.div(pivot));
    for (let i = 0; i < rows.length; i++) {
      if (i === top || rows[i][col].isZero()) continue;
      const factor = rows[i][col];
      rows[i] = rows[i].map((x, j) => x.sub(factor.mul(rows[top][j])));
    }
    pivots.push(col);
    top++;
  }
  return { rows, pivots };
}

export class Matrix {
  constructor(rows) {
    if (!Array.isArray(rows) || rows.some((row) => !Array.isArray(row))) {
      throw new TypeError('Expected an array of rows, each an array of entries');
    }
    if (rows.length === 0 || rows[0].length === 0 || rows.some((row) => row.length !== rows[0].length)) {
      throw new RangeError('Expected a non-empty rectangular array of rows');
    }
    this.rows = rows.length;
    this.cols = rows[0].length;
    this.data = Object.freeze(rows.map((row) => Object.freeze(row.map((x) => Fraction.from(x)))));
    Object.freeze(this);
  }

  static identity(n) {
    if (!Number.isInteger(n) || n < 1) throw new RangeError('Expected a positive integer size');
    return new Matrix(Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? ONE : ZERO))));
  }

  static zeros(rows, cols) {
    if (!Number.isInteger(rows) || rows < 1 || !Number.isInteger(cols) || cols < 1) {
      throw new RangeError('Expected positive integer dimensions');
    }
    return new Matrix(Array.from({ length: rows }, () => Array(cols).fill(ZERO)));
  }

  /** Parses "1 2; 3 4" (or newline-separated rows); entries may be fractions or decimals. */
  static parse(text) {
    if (typeof text !== 'string') throw new TypeError('Expected a string');
    const rows = text
      .split(/[;\n]/)
      .map((row) => row.trim())
      .filter((row) => row !== '')
      .map((row) => row.split(/[\s,]+/).filter((cell) => cell !== '').map((cell) => Fraction.parse(cell)));
    return new Matrix(rows);
  }

  get(i, j) {
    if (!Number.isInteger(i) || !Number.isInteger(j) || i < 0 || j < 0 || i >= this.rows || j >= this.cols) {
      throw new RangeError(`Index (${i}, ${j}) is outside a ${this.rows}x${this.cols} matrix`);
    }
    return this.data[i][j];
  }

  get isSquare() {
    return this.rows === this.cols;
  }

  /** A fresh array of rows of Fractions. */
  toArray() {
    return this.data.map((row) => [...row]);
  }

  /** Rows of plain numbers (rounded to the nearest double). */
  toNumbers() {
    return this.data.map((row) => row.map((x) => x.toNumber()));
  }

  equals(other) {
    return (
      other instanceof Matrix &&
      this.rows === other.rows &&
      this.cols === other.cols &&
      this.data.every((row, i) => row.every((x, j) => x.equals(other.data[i][j])))
    );
  }

  #sameShape(other, what) {
    if (!(other instanceof Matrix)) throw new TypeError('Expected a Matrix');
    if (this.rows !== other.rows || this.cols !== other.cols) {
      throw new RangeError(`Cannot ${what} a ${this.rows}x${this.cols} and a ${other.rows}x${other.cols} matrix`);
    }
  }

  #requireSquare(what) {
    if (!this.isSquare) throw new RangeError(`The ${what} needs a square matrix, got ${this.rows}x${this.cols}`);
  }

  add(other) {
    this.#sameShape(other, 'add');
    return new Matrix(this.data.map((row, i) => row.map((x, j) => x.add(other.data[i][j]))));
  }

  sub(other) {
    this.#sameShape(other, 'subtract');
    return new Matrix(this.data.map((row, i) => row.map((x, j) => x.sub(other.data[i][j]))));
  }

  /** Multiplies every entry by a scalar (Fraction, BigInt, number or string). */
  scale(k) {
    const factor = Fraction.from(k);
    return new Matrix(this.data.map((row) => row.map((x) => x.mul(factor))));
  }

  neg() {
    return this.scale(-1);
  }

  /** Matrix product. */
  mul(other) {
    if (!(other instanceof Matrix)) throw new TypeError('Expected a Matrix');
    if (this.cols !== other.rows) {
      throw new RangeError(`Cannot multiply a ${this.rows}x${this.cols} by a ${other.rows}x${other.cols} matrix`);
    }
    return new Matrix(
      this.data.map((row) =>
        Array.from({ length: other.cols }, (_, j) => row.reduce((sum, x, k) => sum.add(x.mul(other.data[k][j])), ZERO)),
      ),
    );
  }

  transpose() {
    return new Matrix(Array.from({ length: this.cols }, (_, j) => this.data.map((row) => row[j])));
  }

  trace() {
    this.#requireSquare('trace');
    return this.data.reduce((sum, row, i) => sum.add(row[i]), ZERO);
  }

  det() {
    this.#requireSquare('determinant');
    const rows = this.toArray();
    let result = ONE;
    for (let col = 0; col < this.rows; col++) {
      const found = rows.findIndex((row, i) => i >= col && !row[col].isZero());
      if (found === -1) return ZERO;
      if (found !== col) {
        [rows[col], rows[found]] = [rows[found], rows[col]];
        result = result.neg();
      }
      result = result.mul(rows[col][col]);
      for (let i = col + 1; i < this.rows; i++) {
        const factor = rows[i][col].div(rows[col][col]);
        rows[i] = rows[i].map((x, j) => x.sub(factor.mul(rows[col][j])));
      }
    }
    return result;
  }

  /** Reduced row echelon form, plus the pivot column of each nonzero row. */
  rref() {
    const { rows, pivots } = reduce(this.data);
    return { matrix: new Matrix(rows), pivots };
  }

  rank() {
    return reduce(this.data).pivots.length;
  }

  inverse() {
    this.#requireSquare('inverse');
    const n = this.rows;
    const augmented = this.data.map((row, i) => [...row, ...Matrix.identity(n).data[i]]);
    const { rows, pivots } = reduce(augmented, n);
    if (pivots.length < n) throw new RangeError('The matrix is singular');
    return new Matrix(rows.map((row) => row.slice(n)));
  }

  /** Integer power; negative powers invert first. */
  pow(n) {
    this.#requireSquare('power');
    if (!Number.isInteger(n)) throw new TypeError('Expected an integer exponent');
    if (n < 0) return this.inverse().pow(-n);
    let result = Matrix.identity(this.rows);
    let base = this;
    for (let e = n; e > 0; e = Math.floor(e / 2)) {
      if (e % 2 === 1) result = result.mul(base);
      if (e > 1) base = base.mul(base);
    }
    return result;
  }

  /** Basis of the null space: an array of column Matrices x with this * x = 0 (empty when only x = 0). */
  nullspace() {
    const { rows, pivots } = reduce(this.data);
    const basis = [];
    for (let free = 0; free < this.cols; free++) {
      if (pivots.includes(free)) continue;
      const vector = Array(this.cols).fill(ZERO);
      vector[free] = ONE;
      pivots.forEach((pivotCol, i) => {
        vector[pivotCol] = rows[i][free].neg();
      });
      basis.push(new Matrix(vector.map((x) => [x])));
    }
    return basis;
  }

  /** Solves this * X = b for a square, invertible matrix; b is a Matrix with the same number of rows or an array (one column). */
  solve(b) {
    this.#requireSquare('solve');
    const rhs = Array.isArray(b) ? new Matrix(b.map((x) => [x])) : b;
    if (!(rhs instanceof Matrix)) throw new TypeError('Expected a Matrix or an array');
    if (rhs.rows !== this.rows) {
      throw new RangeError(`The right-hand side has ${rhs.rows} rows but the matrix has ${this.rows}`);
    }
    const augmented = this.data.map((row, i) => [...row, ...rhs.data[i]]);
    const { rows, pivots } = reduce(augmented, this.cols);
    if (pivots.length < this.cols) throw new RangeError('The matrix is singular');
    return new Matrix(rows.map((row) => row.slice(this.cols)));
  }

  /** "1 2; 3 4": parses back with Matrix.parse. */
  toString() {
    return this.data.map((row) => row.join(' ')).join('; ');
  }

  /** A bracketed, column-aligned grid, one row per line. */
  pretty() {
    const cells = this.data.map((row) => row.map(String));
    const widths = Array.from({ length: this.cols }, (_, j) => Math.max(...cells.map((row) => row[j].length)));
    return cells.map((row) => `[ ${row.map((cell, j) => cell.padStart(widths[j])).join('  ')} ]`).join('\n');
  }
}
