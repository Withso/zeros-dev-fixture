// Exact complex numbers (Gaussian rationals): a + b*i with Fraction parts.
//
//   Complex.parse('3 + 4i')       also '-i', '2*i', '1/2 - 3/4*i', '0.5+1.5i'
//   add, sub, mul, div, pow (integer exponent), conj, norm, equals, toString
//   calculateComplex('(1 + 2*i)*(3 - i)')   evaluates a calculator expression with `i`
//
// Everything is exact. sqrt works when the root is itself a Gaussian rational
// (sqrt(-4) = 2i, sqrt(3 + 4i) = 2 + i). Extra functions in complex mode: conj, re, im, norm.
// Results use calculator syntax, which `Complex.parse` reads back.
import { CalcEvalError, evaluateWith } from './evaluator.mjs';
import { parse } from './parser.mjs';
import { Fraction, bitLength } from './rational.mjs';
import { isqrt } from './numtheory.mjs';

const ZERO = new Fraction(0n);
const ONE = new Fraction(1n);
export const MAX_BITS = 100_000;

const TERM = /([+-]?)((?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?(?:\/\d+)?)?(\*?)(i)?/y;

export class Complex {
  constructor(re = 0, im = 0) {
    this.re = Fraction.from(re);
    this.im = Fraction.from(im);
    Object.freeze(this);
  }

  static I = new Complex(0, 1);

  // A Complex, Fraction, BigInt, finite number, or text such as "3+4i".
  static from(value) {
    if (value instanceof Complex) return value;
    if (typeof value === 'string') return Complex.parse(value);
    return new Complex(Fraction.from(value), ZERO);
  }

  static parse(text) {
    if (typeof text !== 'string') throw new TypeError('text must be a string');
    const s = text.replace(/\s+/g, '');
    if (s === '' || /[\d.]\s+[\d.]/.test(text)) throw new SyntaxError(`Invalid complex number "${text}"`);
    let re = ZERO;
    let im = ZERO;
    let p = 0;
    while (p < s.length) {
      TERM.lastIndex = p;
      const m = TERM.exec(s);
      const [whole, sign, number, star, imaginary] = m;
      const valid =
        whole !== '' &&
        (number !== undefined || imaginary !== undefined) &&
        (star === '' || (number !== undefined && imaginary !== undefined)) &&
        (p === 0 || sign !== '');
      if (!valid) throw new SyntaxError(`Invalid complex number "${text}"`);
      const magnitude = number === undefined ? ONE : Fraction.parse(number);
      const value = sign === '-' ? magnitude.neg() : magnitude;
      if (imaginary) im = im.add(value);
      else re = re.add(value);
      p += whole.length;
    }
    return new Complex(re, im);
  }

  get isReal() {
    return this.im.sign === 0;
  }

  neg() {
    return new Complex(this.re.neg(), this.im.neg());
  }

  conj() {
    return new Complex(this.re, this.im.neg());
  }

  // |z|^2 = re^2 + im^2, an exact Fraction.
  norm() {
    return this.re.mul(this.re).add(this.im.mul(this.im));
  }

  add(other) {
    const o = Complex.from(other);
    return new Complex(this.re.add(o.re), this.im.add(o.im));
  }

  sub(other) {
    const o = Complex.from(other);
    return new Complex(this.re.sub(o.re), this.im.sub(o.im));
  }

  mul(other) {
    const o = Complex.from(other);
    return new Complex(this.re.mul(o.re).sub(this.im.mul(o.im)), this.re.mul(o.im).add(this.im.mul(o.re)));
  }

  div(other) {
    const o = Complex.from(other);
    const n = o.norm();
    if (n.sign === 0) throw new RangeError('Division by zero');
    const t = this.mul(o.conj());
    return new Complex(t.re.div(n), t.im.div(n));
  }

  // Integer powers by repeated squaring (a negative exponent takes the reciprocal).
  pow(exponent) {
    const e0 = typeof exponent === 'number' ? (Number.isInteger(exponent) ? BigInt(exponent) : undefined) : exponent;
    if (typeof e0 !== 'bigint') throw new TypeError('exponent must be an integer');
    if (e0 === 0n) return new Complex(1);
    if (this.norm().sign === 0) {
      if (e0 < 0n) throw new RangeError('Division by zero');
      return this;
    }
    let base = e0 < 0n ? new Complex(1).div(this) : this;
    let e = e0 < 0n ? -e0 : e0;
    let result = new Complex(1);
    while (e > 0n) {
      if (e & 1n) result = result.mul(base);
      e >>= 1n;
      if (e > 0n) base = base.mul(base);
    }
    return result;
  }

  equals(other) {
    const o = Complex.from(other);
    return this.re.equals(o.re) && this.im.equals(o.im);
  }

  // Approximations (doubles): the modulus and the argument in (-pi, pi].
  abs() {
    return Math.hypot(this.re.toNumber(), this.im.toNumber());
  }

  arg() {
    return Math.atan2(this.im.toNumber(), this.re.toNumber());
  }

  toString() {
    const hasRe = this.re.sign !== 0;
    const hasIm = this.im.sign !== 0;
    if (!hasRe && !hasIm) return '0';
    let out = hasRe ? String(this.re) : '';
    if (hasIm) {
      const magnitude = this.im.abs();
      const body = magnitude.equals(1) ? 'i' : `${magnitude}*i`;
      out += !hasRe ? (this.im.sign < 0 ? '-' : '') + body : ` ${this.im.sign < 0 ? '-' : '+'} ${body}`;
    }
    return out;
  }

  toJSON() {
    return this.toString();
  }
}

// ------------------------------------------------------ evaluation in C

function checkSize(z) {
  for (const part of [z.re, z.im]) {
    if (bitLength(part.num) > MAX_BITS || bitLength(part.den) > MAX_BITS) {
      throw new CalcEvalError('Result is too large for exact arithmetic');
    }
  }
  return z;
}

// The exact square root of a non-negative Fraction, or null if it is irrational.
function rationalSqrt(f) {
  const top = isqrt(f.num);
  const bottom = isqrt(f.den);
  return top * top === f.num && bottom * bottom === f.den ? new Fraction(top, bottom) : null;
}

function complexSqrt(z) {
  const fail = () => {
    throw new CalcEvalError(`sqrt(${z}) is not a Gaussian rational`);
  };
  const { re: a, im: b } = z;
  if (b.sign === 0) {
    const r = rationalSqrt(a.abs()) ?? fail();
    return a.sign >= 0 ? new Complex(r, ZERO) : new Complex(ZERO, r);
  }
  const m = rationalSqrt(z.norm()) ?? fail();
  const p = rationalSqrt(m.add(a).div(2)) ?? fail();
  const q = rationalSqrt(m.sub(a).div(2)) ?? fail();
  return new Complex(p, b.sign > 0 ? q : q.neg());
}

const noOrder = () => {
  throw new CalcEvalError('Complex numbers are not ordered, so min and max do not apply');
};
const atZero = (name, value) => (z) => {
  if (!z.equals(0)) throw new CalcEvalError(`${name}(${z}) has no exact Gaussian rational value`);
  return new Complex(value);
};

export const complexArithmetic = {
  builtins: new Map([
    ['sin', [1, 1, atZero('sin', 0)]],
    ['cos', [1, 1, atZero('cos', 1)]],
    ['sqrt', [1, 1, complexSqrt]],
    ['min', [1, Infinity, noOrder]],
    ['max', [1, Infinity, noOrder]],
    ['conj', [1, 1, (z) => z.conj()]],
    ['re', [1, 1, (z) => new Complex(z.re)]],
    ['im', [1, 1, (z) => new Complex(z.im)]],
    ['norm', [1, 1, (z) => new Complex(z.norm())]],
  ]),
  literal: (node) => new Complex(Fraction.from(node.raw ?? String(node.value))),
  variable(name, v) {
    try {
      return Complex.from(v);
    } catch {
      throw new CalcEvalError(`Variable "${name}" is not a complex number`);
    }
  },
  neg: (z) => z.neg(),
  add: (l, r) => checkSize(l.add(r)),
  sub: (l, r) => checkSize(l.sub(r)),
  mul: (l, r) => checkSize(l.mul(r)),
  div(l, r) {
    if (r.norm().sign === 0) throw new CalcEvalError('Division by zero');
    return checkSize(l.div(r));
  },
  pow(l, r) {
    if (!r.isReal || !r.re.isInteger) {
      throw new CalcEvalError(`Exponent ${r} is not an integer (complex mode needs integer exponents)`);
    }
    if (l.norm().sign === 0 && r.re.sign < 0) throw new CalcEvalError('Division by zero');
    // Estimate the size of the result before computing it: each multiplication adds about
    // (bits of a part - 1) bits, and the modulus grows by bits(norm) / 2 bits per power.
    const exponent = Number(r.re.num < 0n ? -r.re.num : r.re.num);
    const partBits = Math.max(bitLength(l.re.num), bitLength(l.re.den), bitLength(l.im.num), bitLength(l.im.den));
    const norm = l.norm();
    const normBits = Math.max(bitLength(norm.num), bitLength(norm.den));
    if (exponent * Math.max(partBits - 1, (normBits - 1) / 2) > MAX_BITS) {
      throw new CalcEvalError('Result is too large for exact arithmetic');
    }
    return checkSize(l.pow(r.re.num));
  },
  finish: (result) => result,
};

// Evaluates an AST with complex arithmetic. `i` is the imaginary unit unless
// `vars` defines it; variable values may be Complex, Fraction, BigInt, number or text.
export function evaluateComplex(ast, vars = {}, functions = new Map()) {
  return evaluateWith(complexArithmetic, ast, { i: Complex.I, ...vars }, functions);
}

export function calculateComplex(source, vars = {}, functions = new Map()) {
  return evaluateComplex(parse(source, { raw: true }), vars, functions);
}
