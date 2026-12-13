// Exact complex numbers: a Complex has Fraction real and imaginary parts.
//
//   Complex.parse('3 + 4i')     new Complex(3, 4)
//   z.add / sub / mul / div / pow / conj / sqrt        exact (sqrt only when the root has rational parts)
//   z.abs2()                    |z|^2 as a Fraction;  z.abs() and z.arg() are floating point
//   quadraticRoots(a, b, c)     both roots of a*x^2 + b*x + c as Complexes, when the discriminant is a rational square
//   evaluateAt(polynomial, z)   a Polynomial evaluated at a complex point, exactly

import { Fraction } from './fraction.mjs';
import { Polynomial } from './polynomial.mjs';

export const MAX_COMPLEX_EXPONENT = 10000;
const ZERO = new Fraction(0n);
const ONE = new Fraction(1n);

function isqrt(n) {
  if (n < 2n) return n;
  let x = 1n << BigInt((n.toString(2).length + 1) >> 1);
  for (;;) {
    const y = (x + n / x) >> 1n;
    if (y >= x) return x;
    x = y;
  }
}

// The exact square root of a non-negative Fraction, or null if it is irrational.
function rationalSqrt(f) {
  const n = isqrt(f.numerator);
  const d = isqrt(f.denominator);
  return n * n === f.numerator && d * d === f.denominator ? new Fraction(n, d) : null;
}

const TERM = /([+-]?)(\d+\/\d+|\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?)?(i)?/y;

export class Complex {
  constructor(re = 0, im = 0) {
    this.re = Fraction.from(re);
    this.im = Fraction.from(im);
    Object.freeze(this);
  }

  static from(value) {
    if (value instanceof Complex) return value;
    if (typeof value === 'string') return Complex.parse(value);
    return new Complex(value, 0);
  }

  /** Parses "3+4i", "3 - 4i", "i", "-2.5i", "1/2 - 3/4i", "7". The imaginary unit is a lowercase i after the number. */
  static parse(text) {
    if (typeof text !== 'string') throw new TypeError('Expected a string');
    if (/[\w./]\s+[\w./]/.test(text.trim())) throw new SyntaxError(`Invalid complex number: ${JSON.stringify(text)}`);
    const src = text.replace(/\s+/g, '');
    if (src === '') throw new SyntaxError('Expected a complex number, got an empty string');
    let re = null;
    let im = null;
    let pos = 0;
    while (pos < src.length) {
      TERM.lastIndex = pos;
      const m = TERM.exec(src);
      if (m === null || m[0] === '' || (m[2] === undefined && m[3] === undefined)) {
        throw new SyntaxError(`Invalid complex number: ${JSON.stringify(text)}`);
      }
      if (pos > 0 && m[1] === '') throw new SyntaxError(`Invalid complex number: ${JSON.stringify(text)}`);
      const magnitude = m[2] === undefined ? ONE : Fraction.parse(m[2]);
      const value = m[1] === '-' ? magnitude.neg() : magnitude;
      if (m[3] === undefined) {
        if (re !== null) throw new SyntaxError(`Invalid complex number: ${JSON.stringify(text)} (two real parts)`);
        re = value;
      } else {
        if (im !== null) throw new SyntaxError(`Invalid complex number: ${JSON.stringify(text)} (two imaginary parts)`);
        im = value;
      }
      pos = TERM.lastIndex;
    }
    return new Complex(re ?? ZERO, im ?? ZERO);
  }

  static get I() {
    return new Complex(0, 1);
  }

  isZero() {
    return this.re.isZero() && this.im.isZero();
  }

  isReal() {
    return this.im.isZero();
  }

  equals(other) {
    const o = Complex.from(other);
    return this.re.equals(o.re) && this.im.equals(o.im);
  }

  neg() {
    return new Complex(this.re.neg(), this.im.neg());
  }

  conj() {
    return new Complex(this.re, this.im.neg());
  }

  add(other) {
    const o = Complex.from(other);
    return new Complex(this.re.add(o.re), this.im.add(o.im));
  }

  sub(other) {
    return this.add(Complex.from(other).neg());
  }

  mul(other) {
    const o = Complex.from(other);
    return new Complex(this.re.mul(o.re).sub(this.im.mul(o.im)), this.re.mul(o.im).add(this.im.mul(o.re)));
  }

  /** |z|^2 = re^2 + im^2, exact. */
  abs2() {
    return this.re.mul(this.re).add(this.im.mul(this.im));
  }

  inverse() {
    if (this.isZero()) throw new RangeError('Division by zero');
    const n = this.abs2();
    return new Complex(this.re.div(n), this.im.neg().div(n));
  }

  div(other) {
    return this.mul(Complex.from(other).inverse());
  }

  /** Integer power (negative exponents invert), by repeated squaring. */
  pow(exponent) {
    if (!Number.isInteger(exponent)) throw new TypeError('Expected an integer exponent');
    if (Math.abs(exponent) > MAX_COMPLEX_EXPONENT) {
      throw new RangeError(`Exponent ${exponent} is too large (limit ${MAX_COMPLEX_EXPONENT})`);
    }
    let base = exponent < 0 ? this.inverse() : this;
    let result = new Complex(1, 0);
    for (let n = Math.abs(exponent); n > 0; n = Math.floor(n / 2)) {
      if (n % 2 === 1) result = result.mul(base);
      if (n > 1) base = base.mul(base);
    }
    return result;
  }

  /** The principal square root (non-negative real part), when both of its parts are rational; otherwise RangeError. */
  sqrt() {
    const irrational = () => new RangeError(`The square root of ${this} does not have rational parts`);
    const modulus = rationalSqrt(this.abs2());
    if (modulus === null) throw irrational();
    const half = new Fraction(1n, 2n);
    const re = rationalSqrt(modulus.add(this.re).mul(half));
    const im = rationalSqrt(modulus.sub(this.re).mul(half));
    if (re === null || im === null) throw irrational();
    return new Complex(re, this.im.sign() < 0 ? im.neg() : im);
  }

  /** The modulus as a floating-point number. */
  abs() {
    return Math.hypot(this.re.toNumber(), this.im.toNumber());
  }

  /** The argument (angle) in radians, from -pi to pi, as a floating-point number. */
  arg() {
    return Math.atan2(this.im.toNumber(), this.re.toNumber());
  }

  toString() {
    const imagMagnitude = this.im.abs();
    const imagText = `${imagMagnitude.equals(ONE) ? '' : imagMagnitude}i`;
    if (this.im.isZero()) return String(this.re);
    if (this.re.isZero()) return `${this.im.sign() < 0 ? '-' : ''}${imagText}`;
    return `${this.re} ${this.im.sign() < 0 ? '-' : '+'} ${imagText}`;
  }
}

/** Both roots of a*x^2 + b*x + c as Complexes (a repeated root is listed twice). Needs a != 0 and a rational-square discriminant. */
export function quadraticRoots(a, b, c) {
  const fa = Fraction.from(a);
  const fb = Fraction.from(b);
  const fc = Fraction.from(c);
  if (fa.isZero()) throw new RangeError('The coefficient a must not be zero');
  const discriminant = fb.mul(fb).sub(fa.mul(fc).mul(4));
  const root = new Complex(discriminant, 0).sqrt();
  const twoA = fa.mul(2);
  const minusB = new Complex(fb.neg(), 0);
  return [minusB.sub(root).div(twoA), minusB.add(root).div(twoA)];
}

/** The exact value of a Polynomial at a complex point (Horner's rule). */
export function evaluateAt(polynomial, z) {
  if (!(polynomial instanceof Polynomial)) throw new TypeError('Expected a Polynomial');
  const point = Complex.from(z);
  let result = new Complex(0, 0);
  for (let i = polynomial.coefficients.length - 1; i >= 0; i--) {
    result = result.mul(point).add(polynomial.coefficients[i]);
  }
  return result;
}
