// Exact matrices: every entry is a Fraction (see rational.mjs), so
// determinants, inverses and linear solves have no rounding error.
//
//   Matrix.from([[1, 2], [3, 4]])      entries: Fraction, BigInt, number or text such as "1/2"
//   Matrix.parse('[[1, 2], [3, 4]]')   also accepts '1 2; 3 4'
//   Matrix.identity(n), Matrix.zeros(rows, cols)
//   add, sub, mul (matrix or scalar), pow, transpose, trace, determinant,
//   rank, rref, inverse, solve, equals, toString, pretty, toArray
//
// Matrices are immutable. Shape mistakes (mismatched sizes, non-square input to
// determinant/inverse, singular matrices) throw RangeError.
import { Fraction } from './rational.mjs';

const ZERO = new Fraction(0n);
const ONE = new Fraction(1n);

export class Matrix {
  #cells; // Fraction[][]

  constructor(rows) {
    if (!Array.isArray(rows) || rows.some((r) => !Array.isArray(r))) {
      throw new TypeError('Matrix needs an array of row arrays');
    }
    if (rows.length === 0 || rows[0].length === 0) {
      throw new RangeError('Matrix must have at least one row and one column');
    }
    if (rows.some((r) => r.length !== rows[0].length)) {
      throw new RangeError('All matrix rows must have the same length');
    }
    this.#cells = rows.map((r) => r.map((cell) => Fraction.from(cell)));
    this.rows = rows.length;
    this.cols = rows[0].length;
    Object.freeze(this);
  }

  static from(rows) {
    return rows instanceof Matrix ? rows : new Matrix(rows);
  }

  static identity(n) {
    if (!Number.isInteger(n) || n < 1) throw new RangeError('size must be a positive integer');
    return new Matrix(Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? ONE : ZERO))));
  }

  static zeros(rows, cols = rows) {
    if (!Number.isInteger(rows) || rows < 1 || !Number.isInteger(cols) || cols < 1) {
      throw new RangeError('rows and cols must be positive integers');
    }
    return new Matrix(Array.from({ length: rows }, () => Array(cols).fill(ZERO)));
  }

  // "[[1, 2], [3, 4]]" or "1 2; 3 4" (entries may be decimals or fractions).
  static parse(text) {
    if (typeof text !== 'string') throw new TypeError('text must be a string');
    const t = text.trim();
    let rows;
    if (t.startsWith('[')) {
      const inner = t.replace(/^\[\s*/, '').replace(/\s*\]$/, '');
      if (!/^\[.*\]$/s.test(inner)) throw new SyntaxError(`Invalid matrix "${text}"`);
      rows = inner
        .slice(1, -1)
        .split(/\]\s*,\s*\[/)
        .map((r) => r.split(','));
    } else {
      rows = t.split(';').map((r) => r.trim().split(/[\s,]+/));
    }
    return new Matrix(rows.map((r) => r.map((cell) => cell.trim())));
  }

  get(i, j) {
    if (!Number.isInteger(i) || !Number.isInteger(j) || i < 0 || j < 0 || i >= this.rows || j >= this.cols) {
      throw new RangeError(`Index (${i}, ${j}) is outside a ${this.rows}x${this.cols} matrix`);
    }
    return this.#cells[i][j];
  }

  // A copy of the entries as arrays of Fractions.
  toArray() {
    return this.#cells.map((r) => [...r]);
  }

  get isSquare() {
    return this.rows === this.cols;
  }

  #requireSquare(what) {
    if (!this.isSquare) throw new RangeError(`${what} needs a square matrix, got ${this.rows}x${this.cols}`);
  }

  #sameShape(other, what) {
    const o = Matrix.from(other);
    if (o.rows !== this.rows || o.cols !== this.cols) {
      throw new RangeError(`Cannot ${what} a ${this.rows}x${this.cols} and a ${o.rows}x${o.cols} matrix`);
    }
    return o;
  }

  add(other) {
    const o = this.#sameShape(other, 'add');
    return new Matrix(this.#cells.map((r, i) => r.map((c, j) => c.add(o.#cells[i][j]))));
  }

  sub(other) {
    const o = this.#sameShape(other, 'subtract');
    return new Matrix(this.#cells.map((r, i) => r.map((c, j) => c.sub(o.#cells[i][j]))));
  }

  // Matrix product, or scaling when `other` is a scalar (number, BigInt, text, Fraction).
  mul(other) {
    if (!(other instanceof Matrix) && !Array.isArray(other)) {
      const k = Fraction.from(other);
      return new Matrix(this.#cells.map((r) => r.map((c) => c.mul(k))));
    }
    const o = Matrix.from(other);
    if (this.cols !== o.rows) {
      throw new RangeError(`Cannot multiply a ${this.rows}x${this.cols} matrix by a ${o.rows}x${o.cols} matrix`);
    }
    return new Matrix(
      this.#cells.map((r) =>
        Array.from({ length: o.cols }, (_, j) => r.reduce((sum, c, k) => sum.add(c.mul(o.#cells[k][j])), ZERO)),
      ),
    );
  }

  // Integer power by repeated squaring; a negative power uses the inverse.
  pow(n) {
    this.#requireSquare('pow');
    if (typeof n !== 'number' && typeof n !== 'bigint') throw new TypeError('exponent must be an integer');
    if (typeof n === 'number' && !Number.isInteger(n)) throw new TypeError('exponent must be an integer');
    let e = BigInt(n);
    let base = e < 0n ? this.inverse() : this;
    if (e < 0n) e = -e;
    let result = Matrix.identity(this.rows);
    while (e > 0n) {
      if (e & 1n) result = result.mul(base);
      e >>= 1n;
      if (e > 0n) base = base.mul(base);
    }
    return result;
  }

  transpose() {
    return new Matrix(Array.from({ length: this.cols }, (_, j) => this.#cells.map((r) => r[j])));
  }

  trace() {
    this.#requireSquare('trace');
    return this.#cells.reduce((sum, r, i) => sum.add(r[i]), ZERO);
  }

  // Gauss-Jordan elimination on a copy. Returns { cells, pivots, swaps } where
  // `cells` is the reduced row echelon form of the first `width` columns.
  #eliminate(cells, width) {
    const m = cells.map((r) => [...r]);
    const pivots = [];
    let swaps = 0;
    let row = 0;
    for (let col = 0; col < width && row < m.length; col++) {
      const p = m.findIndex((r, i) => i >= row && r[col].sign !== 0);
      if (p === -1) continue;
      if (p !== row) {
        [m[p], m[row]] = [m[row], m[p]];
        swaps++;
      }
      const pivot = m[row][col];
      m[row] = m[row].map((c) => c.div(pivot));
      for (let i = 0; i < m.length; i++) {
        if (i !== row && m[i][col].sign !== 0) {
          const factor = m[i][col];
          m[i] = m[i].map((c, j) => c.sub(factor.mul(m[row][j])));
        }
      }
      pivots.push(col);
      row++;
    }
    return { cells: m, pivots, swaps };
  }

  rref() {
    return new Matrix(this.#eliminate(this.#cells, this.cols).cells);
  }

  rank() {
    return this.#eliminate(this.#cells, this.cols).pivots.length;
  }

  determinant() {
    this.#requireSquare('determinant');
    // Plain elimination without normalising pivots, tracking the product.
    const m = this.#cells.map((r) => [...r]);
    let det = ONE;
    for (let col = 0; col < m.length; col++) {
      const p = m.findIndex((r, i) => i >= col && r[col].sign !== 0);
      if (p === -1) return ZERO;
      if (p !== col) {
        [m[p], m[col]] = [m[col], m[p]];
        det = det.neg();
      }
      det = det.mul(m[col][col]);
      for (let i = col + 1; i < m.length; i++) {
        const factor = m[i][col].div(m[col][col]);
        if (factor.sign !== 0) m[i] = m[i].map((c, j) => c.sub(factor.mul(m[col][j])));
      }
    }
    return det;
  }

  inverse() {
    this.#requireSquare('inverse');
    const n = this.rows;
    const augmented = this.#cells.map((r, i) => [...r, ...Array.from({ length: n }, (_, j) => (i === j ? ONE : ZERO))]);
    const { cells, pivots } = this.#eliminate(augmented, n);
    if (pivots.length < n) throw new RangeError('Matrix is singular');
    return new Matrix(cells.map((r) => r.slice(n)));
  }

  // Solves this * X = b for a square, non-singular matrix. `b` is a matrix with
  // the same number of rows, or an array of numbers (a column vector).
  solve(b) {
    this.#requireSquare('solve');
    const rhs = Array.isArray(b) && !b.some(Array.isArray) ? new Matrix(b.map((v) => [v])) : Matrix.from(b);
    if (rhs.rows !== this.rows) {
      throw new RangeError(`Right-hand side has ${rhs.rows} rows but the matrix has ${this.rows}`);
    }
    const n = this.rows;
    const augmented = this.#cells.map((r, i) => [...r, ...rhs.#cells[i]]);
    const { cells, pivots } = this.#eliminate(augmented, n);
    if (pivots.length < n) throw new RangeError('Matrix is singular');
    return new Matrix(cells.map((r) => r.slice(n)));
  }

  equals(other) {
    if (!(other instanceof Matrix) || other.rows !== this.rows || other.cols !== this.cols) return false;
    return this.#cells.every((r, i) => r.every((c, j) => c.equals(other.#cells[i][j])));
  }

  toString() {
    return `[${this.#cells.map((r) => `[${r.join(', ')}]`).join(', ')}]`;
  }

  toJSON() {
    return this.#cells.map((r) => r.map(String));
  }

  // Aligned multi-line form:  [ 1  2 ]
  //                           [ 3  4 ]
  pretty() {
    const text = this.#cells.map((r) => r.map(String));
    const widths = Array.from({ length: this.cols }, (_, j) => Math.max(...text.map((r) => r[j].length)));
    return text.map((r) => `[ ${r.map((c, j) => c.padStart(widths[j])).join('  ')} ]`).join('\n');
  }
}
