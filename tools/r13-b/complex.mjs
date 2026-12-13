// Complex numbers: an immutable `Complex` with a real and an imaginary part
// (double precision), the usual arithmetic, polar form, powers and roots.
//
//   new Complex(3, 4)             3+4i
//   Complex.parse('3+4i')         also '2.5', '-i', '1e3-2.5i' ('j' works as well as 'i')
//   Complex.from(5)               a Complex, a number or a string
//   Complex.polar(r, theta)       r * (cos theta + i sin theta)
//   add sub mul div neg conj abs arg pow sqrt exp ln nthRoots equals
//   quadraticRoots(a, b, c)       both roots of a*x^2 + b*x + c, real or complex
//
// Errors: a TypeError for arguments of the wrong JavaScript type, a SyntaxError
// for text that is not a complex number, and a ComplexError (a CalcError) for a
// result that does not exist or is not finite: division by zero, ln(0), 0 to a
// negative power, overflow.

import { CalcError } from './lexer.mjs';

export class ComplexError extends CalcError {}

const NUMBER = String.raw`(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?`;
const IMAGINARY_ONLY = new RegExp(String.raw`^([+-]?)(${NUMBER})?[ij]$`);
const REAL_ONLY = new RegExp(String.raw`^([+-]?${NUMBER})$`);
const BOTH = new RegExp(String.raw`^([+-]?${NUMBER})([+-])(${NUMBER})?[ij]$`);

/** Throw unless `value` is a finite number; -0 becomes 0. */
function part(value, what) {
  if (typeof value !== 'number') throw new TypeError(`The ${what} part must be a number`);
  if (!Number.isFinite(value)) throw new ComplexError(`The ${what} part must be finite, got ${value}`);
  return value === 0 ? 0 : value;
}

export class Complex {
  constructor(re, im = 0) {
    this.re = part(re, 'real');
    this.im = part(im, 'imaginary');
    Object.freeze(this);
  }

  /** A Complex from a Complex, a number (real) or a string such as '3+4i'. */
  static from(value) {
    if (value instanceof Complex) return value;
    if (typeof value === 'number') return new Complex(value);
    if (typeof value === 'string') return Complex.parse(value);
    throw new TypeError('Cannot convert value to a Complex');
  }

  /** Parse '3+4i', '-2i', 'i', '1.5', '2-.5i', '1e3+1e-3i'. Spaces may surround + and -, and precede the i; 'j' may replace 'i'. */
  static parse(text) {
    if (typeof text !== 'string') throw new TypeError('text must be a string');
    // Spaces are allowed around a + or - and before the i, but not inside a number ('2 3' is an error).
    const s = text.trim().replace(/\s*([+-])\s*/g, '$1').replace(/\s+(?=[ij]$)/, '');
    let match;
    if ((match = REAL_ONLY.exec(s))) return new Complex(Number(match[1]));
    if ((match = IMAGINARY_ONLY.exec(s))) return new Complex(0, Number(`${match[1]}${match[2] ?? 1}`));
    if ((match = BOTH.exec(s))) return new Complex(Number(match[1]), Number(`${match[2]}${match[3] ?? 1}`));
    throw new SyntaxError(`Invalid complex number '${text}'`);
  }

  /** `r * (cos theta + i sin theta)`; `r` may be negative. */
  static polar(r, theta) {
    if (typeof r !== 'number' || typeof theta !== 'number') throw new TypeError('r and theta must be numbers');
    return new Complex(r * Math.cos(theta), r * Math.sin(theta));
  }

  isReal() {
    return this.im === 0;
  }

  add(other) {
    const w = Complex.from(other);
    return new Complex(this.re + w.re, this.im + w.im);
  }

  sub(other) {
    const w = Complex.from(other);
    return new Complex(this.re - w.re, this.im - w.im);
  }

  mul(other) {
    const w = Complex.from(other);
    return new Complex(this.re * w.re - this.im * w.im, this.re * w.im + this.im * w.re);
  }

  div(other) {
    const w = Complex.from(other);
    if (w.re === 0 && w.im === 0) throw new ComplexError('Division by zero');
    // Smith's algorithm: avoids overflow in |w|^2 for large components.
    if (Math.abs(w.re) >= Math.abs(w.im)) {
      const ratio = w.im / w.re;
      const denominator = w.re + w.im * ratio;
      return new Complex((this.re + this.im * ratio) / denominator, (this.im - this.re * ratio) / denominator);
    }
    const ratio = w.re / w.im;
    const denominator = w.re * ratio + w.im;
    return new Complex((this.re * ratio + this.im) / denominator, (this.im * ratio - this.re) / denominator);
  }

  neg() {
    return new Complex(-this.re, -this.im);
  }

  conj() {
    return new Complex(this.re, -this.im);
  }

  /** The modulus |z|. */
  abs() {
    return Math.hypot(this.re, this.im);
  }

  /** The argument in (-pi, pi]; `arg` of 0 is 0. */
  arg() {
    return Math.atan2(this.im, this.re);
  }

  exp() {
    return Complex.polar(Math.exp(this.re), this.im);
  }

  /** The principal natural logarithm. */
  ln() {
    if (this.re === 0 && this.im === 0) throw new ComplexError('ln(0) is undefined');
    return new Complex(Math.log(this.abs()), this.arg());
  }

  /** The principal square root (real part >= 0). */
  sqrt() {
    if (this.im === 0) return this.re >= 0 ? new Complex(Math.sqrt(this.re)) : new Complex(0, Math.sqrt(-this.re));
    return Complex.polar(Math.sqrt(this.abs()), this.arg() / 2);
  }

  /**
   * z to a power: an integer (exact repeated multiplication, negative allowed),
   * or any real or complex exponent through `exp(w * ln z)` (principal value).
   * 0^0 is 1; 0 to a power whose real part is not positive is a ComplexError.
   */
  pow(exponent) {
    const w = Complex.from(exponent);
    if (w.isReal() && Number.isInteger(w.re)) return this.#integerPower(w.re);
    if (this.re === 0 && this.im === 0) {
      if (w.re > 0) return new Complex(0);
      throw new ComplexError('0 to a power whose real part is not positive is undefined');
    }
    return w.mul(this.ln()).exp();
  }

  #integerPower(n) {
    if (n === 0) return new Complex(1);
    if (this.re === 0 && this.im === 0 && n < 0) throw new ComplexError('0 to a negative power is undefined');
    let result = new Complex(1);
    let base = this;
    for (let k = Math.abs(n); k > 0; k = Math.floor(k / 2)) {
      if (k % 2 === 1) result = result.mul(base);
      if (k > 1) base = base.mul(base);
    }
    return n < 0 ? new Complex(1).div(result) : result;
  }

  /** All n complex n-th roots, starting with the principal one, counter-clockwise. */
  nthRoots(n) {
    if (!Number.isInteger(n) || n < 1) throw new RangeError('n must be a positive integer');
    const radius = this.abs() ** (1 / n);
    const angle = this.arg();
    return Array.from({ length: n }, (_, k) => Complex.polar(radius, (angle + 2 * Math.PI * k) / n));
  }

  /** Equal parts, or (with a tolerance) parts within `tolerance` of each other. */
  equals(other, tolerance = 0) {
    if (!(other instanceof Complex)) return false;
    return Math.abs(this.re - other.re) <= tolerance && Math.abs(this.im - other.im) <= tolerance;
  }

  /** '3+4i', '-2i', 'i', '1.5'; the shortest text that `Complex.parse` reads back exactly. */
  toString() {
    return this.#format((x) => String(x));
  }

  /**
   * Like `toString` with at most `digits` (default 12) significant digits, and
   * a part that is only rounding noise next to the other one (smaller than
   * |z| * 10^-digits) shown as 0: exp(i*pi).format() is '-1', not '-1+1.22e-16i'.
   */
  format(digits = 12) {
    if (!Number.isInteger(digits) || digits < 1 || digits > 21) throw new RangeError('digits must be an integer from 1 to 21');
    const noise = this.abs() * 10 ** -digits;
    const clean = (x) => (Math.abs(x) < noise ? 0 : x);
    return new Complex(clean(this.re), clean(this.im)).#format((x) => String(Number(x.toPrecision(digits))));
  }

  #format(text) {
    const imaginary = (x) => (Math.abs(x) === 1 ? '' : text(Math.abs(x)));
    if (this.im === 0) return text(this.re);
    const sign = this.im < 0 ? '-' : '+';
    if (this.re === 0) return `${this.im < 0 ? '-' : ''}${imaginary(this.im)}i`;
    return `${text(this.re)}${sign}${imaginary(this.im)}i`;
  }
}

/**
 * The two roots of `a*x^2 + b*x + c = 0` for real coefficients, as
 * `[root1, root2]`: two real roots in descending order, or a conjugate pair with
 * the positive imaginary part first. A double root is listed twice. `a` must
 * not be 0.
 */
export function quadraticRoots(a, b, c) {
  for (const value of [a, b, c]) {
    if (typeof value !== 'number') throw new TypeError('a, b and c must be numbers');
    if (!Number.isFinite(value)) throw new ComplexError('a, b and c must be finite');
  }
  if (a === 0) throw new ComplexError('a must not be 0 (the equation is not quadratic)');
  const discriminant = b * b - 4 * a * c;
  if (discriminant >= 0) {
    // Avoid cancellation: compute the larger-magnitude root first, get the other from the product c/a.
    const q = -0.5 * (b + (b < 0 ? -1 : 1) * Math.sqrt(discriminant));
    const roots = q === 0 ? [0, 0] : [q / a, c / q];
    roots.sort((x, y) => y - x);
    return roots.map((r) => new Complex(r));
  }
  const re = -b / (2 * a);
  const im = Math.sqrt(-discriminant) / (2 * Math.abs(a));
  return [new Complex(re, im), new Complex(re, -im)];
}
