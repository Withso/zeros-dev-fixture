// Exact complex numbers: both parts are Rationals, so (1 + 2i)*(3 - i) is exactly 5 + 5i.
//
//   const z = Complex.parse("(1 + 2i)*(3 - i)")     5 + 5i
//   z.toString()               -> "5 + 5i"
//   z.add(w), z.sub(w), z.mul(w), z.div(w), z.pow(3), z.conj(), z.inverse()
//   Complex.parse("3 + 4i").norm()   -> Rational 25      (|z|^2, exact)
//   Complex.parse("3 + 4i").abs()    -> 5                (a number)
//   Complex.parse("3 + 4i").sqrt()   -> 2 + i            (exact, or a CalcError if irrational)
//
// Expressions use the calculator syntax with `i` as the imaginary unit and `2i` as shorthand
// for `(2*i)`. Numeric results (abs, arg, polar) are doubles; everything else stays exact.

import { Rational } from "./rational.mjs";
import { CalcError } from "./errors.mjs";
import { parse } from "./parser.mjs";

const ZERO = new Rational(0n);
const ONE = new Rational(1n);
export const MAX_POWER = 1000;

function part(value, what) {
  if (typeof value === "number" && !Number.isFinite(value)) throw new CalcError(`${what} must be finite`);
  if (!(value instanceof Rational) && typeof value !== "bigint" && typeof value !== "number") {
    throw new TypeError(`${what} must be a number, BigInt or Rational`);
  }
  return Rational.from(value);
}

export class Complex {
  constructor(re = 0, im = 0) {
    this.re = part(re, "real part");
    this.im = part(im, "imaginary part");
    Object.freeze(this);
  }

  static from(value) {
    return value instanceof Complex ? value : new Complex(value, 0);
  }

  // Evaluates an expression such as "(1 + 2i)*(3 - i)^2" or "sqrt(-4) + conj(z)"; `vars` maps
  // names to numbers, BigInts, Rationals or Complex values.
  static parse(source, vars = {}) {
    const text = typeof source === "string" ? shorthand(source) : source;
    const ast = typeof text === "string" ? parse(text, { exact: true }) : text;
    return evaluateComplex(ast, vars);
  }

  isZero() {
    return this.re.sign === 0 && this.im.sign === 0;
  }

  isReal() {
    return this.im.sign === 0;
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
    const o = Complex.from(other);
    return new Complex(this.re.sub(o.re), this.im.sub(o.im));
  }

  mul(other) {
    const o = Complex.from(other);
    return new Complex(this.re.mul(o.re).sub(this.im.mul(o.im)), this.re.mul(o.im).add(this.im.mul(o.re)));
  }

  // |z|^2 = re^2 + im^2, an exact Rational.
  norm() {
    return this.re.mul(this.re).add(this.im.mul(this.im));
  }

  inverse() {
    if (this.isZero()) throw new CalcError("Division by zero");
    const n = this.norm();
    return new Complex(this.re.div(n), this.im.neg().div(n));
  }

  div(other) {
    return this.mul(Complex.from(other).inverse());
  }

  // An integer power, by repeated squaring; a negative exponent inverts first.
  pow(n) {
    if (!Number.isInteger(n)) throw new CalcError(`Exponent must be a whole number but got ${n}`);
    if (Math.abs(n) > MAX_POWER) throw new CalcError(`Exponent ${n} is out of range (at most ${MAX_POWER})`);
    if (n === 0) return new Complex(1);
    let base = n < 0 ? this.inverse() : this;
    let result = new Complex(1);
    for (let k = Math.abs(n); k > 0; k >>= 1) {
      if (k & 1) result = result.mul(base);
      if (k > 1) base = base.mul(base);
    }
    return result;
  }

  // The modulus as a number.
  abs() {
    return Math.hypot(this.re.toNumber(), this.im.toNumber());
  }

  // The argument in (-pi, pi] as a number; the argument of 0 is 0.
  arg() {
    return Math.atan2(this.im.toNumber(), this.re.toNumber());
  }

  polar() {
    return { r: this.abs(), theta: this.arg() };
  }

  toNumbers() {
    return { re: this.re.toNumber(), im: this.im.toNumber() };
  }

  // The principal square root (real part >= 0). It is exact when |z| and both parts of the
  // root are rational; otherwise this throws.
  sqrt() {
    const modulus = this.norm().sqrt();
    const p = modulus?.add(this.re).div(new Rational(2n));
    const q = modulus?.sub(this.re).div(new Rational(2n));
    const x = p?.sqrt();
    const y = q?.sqrt();
    if (!modulus || !x || !y) throw new CalcError(`The square root of ${this} is not exact`);
    return new Complex(x, this.im.sign < 0 ? y.neg() : y);
  }

  // "3 + 4i", "-2i", "1/2 - 3/4*i", "0". Parses back with Complex.parse.
  toString() {
    const imaginary = (c) => {
      const magnitude = c.abs();
      if (magnitude.equals(ONE)) return "i";
      return magnitude.isInteger() ? `${magnitude}i` : `${magnitude}*i`;
    };
    if (this.im.sign === 0) return String(this.re);
    if (this.re.sign === 0) return (this.im.sign < 0 ? "-" : "") + imaginary(this.im);
    return `${this.re} ${this.im.sign < 0 ? "-" : "+"} ${imaginary(this.im)}`;
  }
}

export const I = new Complex(0, 1);

// "3i" and "2.5i" mean (3*i) and (2.5*i); a number glued to an `i` that starts no longer name.
function shorthand(source) {
  return source.replace(/(?<![A-Za-z0-9_.])((?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)i(?![A-Za-z0-9_])/g, "($1*i)");
}

function toComplex(value, name) {
  if (value instanceof Complex) return value;
  if (value instanceof Rational || typeof value === "bigint" || typeof value === "number") {
    if (typeof value === "number" && !Number.isFinite(value)) throw new CalcError(`Variable "${name}" must be finite`);
    return new Complex(value, 0);
  }
  throw new CalcError(`Variable "${name}" is not a number`);
}

function real(z, what) {
  if (!z.isReal()) throw new CalcError(`${what} must be real but got ${z}`);
  return z;
}

const FUNCTIONS = {
  re: (z) => new Complex(z.re),
  im: (z) => new Complex(z.im),
  conj: (z) => z.conj(),
  norm: (z) => new Complex(z.norm()),
  abs: (z) => {
    const m = z.norm().sqrt();
    if (!m) throw new CalcError(`abs(${z}) is irrational: use norm(z) for |z|^2, or the abs() method for a number`);
    return new Complex(m);
  },
  sqrt: (z) => z.sqrt(),
};

function evaluateComplex(node, vars) {
  switch (node.type) {
    case "num":
      return new Complex(Rational.parse(node.text ?? String(node.value)));
    case "var":
      if (node.name === "i") return I;
      if (!Object.hasOwn(vars, node.name)) throw new CalcError(`Unknown variable "${node.name}"`);
      return toComplex(vars[node.name], node.name);
    case "neg":
      return evaluateComplex(node.operand, vars).neg();
    case "bin": {
      const left = evaluateComplex(node.left, vars);
      const right = evaluateComplex(node.right, vars);
      switch (node.op) {
        case "+":
          return left.add(right);
        case "-":
          return left.sub(right);
        case "*":
          return left.mul(right);
        case "/":
          return left.div(right);
        case "^": {
          const n = real(right, "An exponent").re;
          if (!n.isInteger()) throw new CalcError(`Exponent must be a whole number but got ${n}`);
          if (n.num > BigInt(MAX_POWER) || n.num < -BigInt(MAX_POWER)) throw new CalcError(`Exponent ${n} is out of range (at most ${MAX_POWER})`);
          return left.pow(Number(n.num));
        }
      }
      throw new CalcError(`Unsupported operator "${node.op}"`);
    }
    case "call": {
      if (!Object.hasOwn(FUNCTIONS, node.name)) throw new CalcError(`Unknown function "${node.name}"`);
      if (node.args.length !== 1) throw new CalcError(`${node.name} expects 1 argument but got ${node.args.length}`);
      return FUNCTIONS[node.name](evaluateComplex(node.args[0], vars));
    }
    default:
      throw new CalcError("Expected an expression, not a definition");
  }
}
