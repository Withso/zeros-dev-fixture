// Polynomials with exact rational coefficients.
//
//   const p = Polynomial.parse("(x - 1)*(x + 2)^2")     x^3 + 3*x^2 - 4
//   p.toString()                  -> "x^3 + 3*x^2 - 4"
//   p.mul(q), p.divmod(q), p.gcd(q), p.compose(q), p.derivative(), p.integral()
//   p.evaluate(3)                 -> Rational 32
//   p.rationalRoots()             -> [{ root: -2, multiplicity: 2 }, { root: 1, multiplicity: 1 }]
//   p.realRoots()                 -> [-2, 1]
//
// A Polynomial is immutable. `coefficients` run from the constant term up, as Rationals, with
// no trailing zeros, so the zero polynomial has none and degree -Infinity. Polynomial.parse
// reads calculator syntax in one variable: numbers, the variable, + - * and unary minus,
// division by a non-zero constant, and non-negative whole-number powers.

import { Rational } from "./rational.mjs";
import { CalcError } from "./errors.mjs";
import { parse } from "./parser.mjs";
import { divisors } from "./numtheory.mjs";

export const MAX_DEGREE = 2000;
const MAX_CANDIDATES = 200_000;
const ZERO = new Rational(0n);
const ONE = new Rational(1n);

const lcmBig = (a, b) => {
  let [x, y] = [a, b];
  while (y !== 0n) [x, y] = [y, x % y];
  return (a / x) * b;
};

function trim(list) {
  let end = list.length;
  while (end > 0 && list[end - 1].sign === 0) end--;
  return list.slice(0, end);
}

function toRational(value, what) {
  if (typeof value === "number" && !Number.isFinite(value)) throw new CalcError(`${what} must be finite`);
  if (!(value instanceof Rational) && typeof value !== "bigint" && typeof value !== "number") {
    throw new TypeError(`${what} must be a number, BigInt or Rational`);
  }
  return Rational.from(value);
}

export class Polynomial {
  // `coefficients` lists the constant term first; numbers, BigInts and Rationals are accepted.
  constructor(coefficients = []) {
    if (!Array.isArray(coefficients)) throw new TypeError("expected an array of coefficients");
    const list = trim(coefficients.map((c) => toRational(c, "coefficient")));
    if (list.length > MAX_DEGREE + 1) throw new CalcError(`Degree above ${MAX_DEGREE} is not supported`);
    this.coefficients = Object.freeze(list);
    Object.freeze(this);
  }

  // Reads an expression such as "(x - 1)*(x + 2)^2" (or a parsed AST) in one variable.
  static parse(source, variable = "x") {
    const ast = typeof source === "string" ? parse(source, { exact: true }) : source;
    return fromAst(ast, variable);
  }

  static constant(value) {
    return new Polynomial([value]);
  }

  // c * variable^k
  static monomial(k, c = 1) {
    if (!Number.isInteger(k) || k < 0) throw new CalcError(`Exponent must be a non-negative integer but got ${k}`);
    if (k > MAX_DEGREE) throw new CalcError(`Degree above ${MAX_DEGREE} is not supported`);
    return new Polynomial([...Array(k).fill(ZERO), c]);
  }

  get degree() {
    return this.coefficients.length === 0 ? -Infinity : this.coefficients.length - 1;
  }

  get leading() {
    return this.coefficients.at(-1) ?? ZERO;
  }

  isZero() {
    return this.coefficients.length === 0;
  }

  coefficient(k) {
    return this.coefficients[k] ?? ZERO;
  }

  equals(other) {
    return this.coefficients.length === other.coefficients.length && this.coefficients.every((c, i) => c.equals(other.coefficients[i]));
  }

  neg() {
    return new Polynomial(this.coefficients.map((c) => c.neg()));
  }

  add(other) {
    const n = Math.max(this.coefficients.length, other.coefficients.length);
    return new Polynomial(Array.from({ length: n }, (_, i) => this.coefficient(i).add(other.coefficient(i))));
  }

  sub(other) {
    return this.add(other.neg());
  }

  mul(other) {
    if (this.isZero() || other.isZero()) return new Polynomial();
    const size = this.degree + other.degree + 1;
    if (size > MAX_DEGREE + 1) throw new CalcError(`Degree above ${MAX_DEGREE} is not supported`);
    const out = Array(size).fill(ZERO);
    this.coefficients.forEach((a, i) => other.coefficients.forEach((b, j) => (out[i + j] = out[i + j].add(a.mul(b)))));
    return new Polynomial(out);
  }

  scale(factor) {
    const f = toRational(factor, "factor");
    return new Polynomial(this.coefficients.map((c) => c.mul(f)));
  }

  pow(n) {
    if (!Number.isInteger(n) || n < 0) throw new CalcError(`Exponent must be a non-negative integer but got ${n}`);
    if (n > 0 && this.degree * n > MAX_DEGREE) throw new CalcError(`Degree above ${MAX_DEGREE} is not supported`);
    let result = new Polynomial([1]);
    let base = this;
    for (let k = n; k > 0; k >>= 1) {
      if (k & 1) result = result.mul(base);
      if (k > 1) base = base.mul(base);
    }
    return result;
  }

  // Polynomial long division: this = quotient * divisor + remainder, deg(remainder) < deg(divisor).
  divmod(divisor) {
    if (divisor.isZero()) throw new CalcError("Division by zero");
    let remainder = this;
    const quotient = Array(Math.max(0, this.degree - divisor.degree + 1)).fill(ZERO);
    while (!remainder.isZero() && remainder.degree >= divisor.degree) {
      const shift = remainder.degree - divisor.degree;
      const factor = remainder.leading.div(divisor.leading);
      quotient[shift] = factor;
      remainder = remainder.sub(Polynomial.monomial(shift, factor).mul(divisor));
    }
    return { quotient: new Polynomial(quotient), remainder };
  }

  // The monic greatest common divisor (the zero polynomial when both are zero).
  gcd(other) {
    let [a, b] = [this, other];
    while (!b.isZero()) [a, b] = [b, a.divmod(b).remainder];
    return a.isZero() ? a : a.scale(ONE.div(a.leading));
  }

  // This polynomial with `other` substituted for the variable: this(other(x)).
  compose(other) {
    let result = new Polynomial();
    for (let i = this.coefficients.length - 1; i >= 0; i--) result = result.mul(other).add(Polynomial.constant(this.coefficients[i]));
    return result;
  }

  derivative() {
    return new Polynomial(this.coefficients.slice(1).map((c, i) => c.mul(new Rational(BigInt(i + 1)))));
  }

  // The antiderivative with constant term 0.
  integral() {
    return new Polynomial([ZERO, ...this.coefficients.map((c, i) => c.div(new Rational(BigInt(i + 1))))]);
  }

  // The value at x (a number, BigInt or Rational) as an exact Rational, by Horner's rule.
  evaluate(x) {
    const v = toRational(x, "x");
    let result = ZERO;
    for (let i = this.coefficients.length - 1; i >= 0; i--) result = result.mul(v).add(this.coefficients[i]);
    return result;
  }

  // The polynomial divided by gcd(p, p'): same distinct roots, each simple.
  squareFree() {
    if (this.degree < 1) return this;
    const g = this.gcd(this.derivative());
    return g.degree < 1 ? this : this.divmod(g).quotient;
  }

  // The rational roots with multiplicities, in increasing order, by the rational root theorem.
  rationalRoots() {
    if (this.isZero()) throw new CalcError("The zero polynomial has every number as a root");
    let p = this;
    const found = [];
    const low = p.coefficients.findIndex((c) => c.sign !== 0);
    if (low > 0) {
      found.push({ root: ZERO, multiplicity: low });
      p = new Polynomial(p.coefficients.slice(low));
    }
    if (p.degree < 1) return found;
    let scale = 1n;
    for (const c of p.coefficients) scale = lcmBig(scale, c.den);
    const whole = p.coefficients.map((c) => (c.num * scale) / c.den);
    const abs = (n) => (n < 0n ? -n : n);
    const tops = divisors(abs(whole[0]));
    const bottoms = divisors(abs(whole.at(-1)));
    if (tops.length * bottoms.length > MAX_CANDIDATES) {
      throw new CalcError("The coefficients have too many divisors to search for rational roots");
    }
    const seen = new Set();
    const candidates = [];
    for (const t of tops) {
      for (const b of bottoms) {
        for (const sign of [1n, -1n]) {
          const r = new Rational(sign * t, b);
          if (!seen.has(r.toString())) {
            seen.add(r.toString());
            candidates.push(r);
          }
        }
      }
    }
    for (const r of candidates) {
      let multiplicity = 0;
      const factor = new Polynomial([r.neg(), ONE]);
      while (p.degree >= 1 && p.evaluate(r).sign === 0) {
        p = p.divmod(factor).quotient;
        multiplicity++;
      }
      if (multiplicity > 0) found.push({ root: r, multiplicity });
    }
    return found.sort((a, b) => a.root.compare(b.root));
  }

  // Yun's algorithm: [{ factor, multiplicity }] with factor square-free and monic-free of repeats,
  // and this = constant * the product of factor^multiplicity (the factors share no roots).
  squareFreeDecomposition() {
    if (this.degree < 1) return [];
    const g = this.gcd(this.derivative());
    let c = this.divmod(g).quotient;
    let d = this.derivative().divmod(g).quotient.sub(c.derivative());
    const parts = [];
    for (let i = 1; c.degree >= 1; i++) {
      const s = c.gcd(d);
      if (s.degree >= 1) parts.push({ factor: s, multiplicity: i });
      c = c.divmod(s).quotient;
      d = d.divmod(s).quotient.sub(c.derivative());
    }
    return parts;
  }

  // Every real root, in increasing order, as [{ value, exact, multiplicity }]. Rational roots
  // come first from the rational root theorem as exact Rationals; the rest are numbers found
  // by bisection (exact: false). A polynomial whose coefficients have too many divisors skips
  // the exact step, and its rational roots then arrive as numbers.
  roots() {
    if (this.isZero()) throw new CalcError("The zero polynomial has every number as a root");
    let rest = this;
    const found = [];
    let exactRoots = [];
    try {
      exactRoots = this.rationalRoots();
    } catch (e) {
      if (!(e instanceof CalcError)) throw e;
    }
    for (const { root, multiplicity } of exactRoots) {
      found.push({ value: root, exact: true, multiplicity });
      rest = rest.divmod(new Polynomial([root.neg(), ONE]).pow(multiplicity)).quotient;
    }
    for (const { factor, multiplicity } of rest.squareFreeDecomposition()) {
      for (const r of distinctRealRoots(factor)) found.push({ value: r.toNumber(), exact: false, multiplicity });
    }
    const num = (x) => (x.value instanceof Rational ? x.value.toNumber() : x.value);
    return found.sort((a, b) => num(a) - num(b));
  }

  // The distinct real roots in increasing order as numbers. Rational roots are exact (up to
  // the rounding of the double); others are bisected on exact fractions to about 15 digits.
  realRoots() {
    if (this.isZero()) throw new CalcError("The zero polynomial has every number as a root");
    return distinctRealRoots(this).map((r) => r.toNumber());
  }

  // Source text in calculator syntax, highest power first: "2*x^2 - x/3 + 1" is "2*x^2 - 1/3*x + 1".
  toString(variable = "x") {
    if (this.isZero()) return "0";
    let text = "";
    for (let k = this.degree; k >= 0; k--) {
      const c = this.coefficients[k];
      if (c.sign === 0) continue;
      const magnitude = c.abs();
      const power = k === 0 ? "" : k === 1 ? variable : `${variable}^${k}`;
      const body = k === 0 ? String(magnitude) : magnitude.equals(ONE) ? power : `${magnitude}*${power}`;
      text += text === "" ? (c.sign < 0 ? `-${body}` : body) : ` ${c.sign < 0 ? "-" : "+"} ${body}`;
    }
    return text;
  }
}

function fromAst(node, variable) {
  switch (node.type) {
    case "num":
      return Polynomial.constant(Rational.parse(node.text ?? String(node.value)));
    case "var":
      if (node.name !== variable) throw new CalcError(`Expected a polynomial in ${variable} but found "${node.name}"`);
      return Polynomial.monomial(1);
    case "neg":
      return fromAst(node.operand, variable).neg();
    case "bin": {
      const left = fromAst(node.left, variable);
      const right = fromAst(node.right, variable);
      switch (node.op) {
        case "+":
          return left.add(right);
        case "-":
          return left.sub(right);
        case "*":
          return left.mul(right);
        case "/":
          if (right.degree > 0) throw new CalcError("Cannot divide by an expression containing the variable");
          if (right.isZero()) throw new CalcError("Division by zero");
          return left.scale(ONE.div(right.coefficient(0)));
        case "^": {
          const n = right.degree <= 0 ? right.coefficient(0) : null;
          if (n === null || !n.isInteger() || n.sign < 0) throw new CalcError("Exponents must be non-negative whole numbers");
          if (n.num > BigInt(MAX_DEGREE)) throw new CalcError(`Degree above ${MAX_DEGREE} is not supported`);
          return left.pow(Number(n.num));
        }
      }
      throw new CalcError(`Unsupported operator "${node.op}"`);
    }
    case "call":
      throw new CalcError(`Not a polynomial: the call to "${node.name}" is not allowed`);
    default:
      throw new CalcError("Expected an expression, not a definition");
  }
}

// ---- real root isolation: the roots of p' separate the roots of p

// Whole-number coefficients (the polynomial times the lcm of its denominators); the roots do not change.
function integerCoefficients(p) {
  let scale = 1n;
  for (const c of p.coefficients) scale = lcmBig(scale, c.den);
  return p.coefficients.map((c) => (c.num * scale) / c.den);
}

// The sign of p(a / b) for b > 0 without any division: the sign of sum(c_i * a^i * b^(n-i)).
function signAt(ints, a, b) {
  const n = ints.length - 1;
  let acc = ints[n];
  let power = 1n;
  for (let i = n - 1; i >= 0; i--) {
    power *= b;
    acc = acc * a + ints[i] * power;
  }
  return acc < 0n ? -1 : acc > 0n ? 1 : 0;
}

// Bisects the sign change of p between lo and hi on integers over a shared power-of-two-times
// denominator. `bits` is how many bits of relative accuracy to reach.
function bisect(ints, lo, hi, bits) {
  let d = lcmBig(lo.den, hi.den);
  let a = lo.num * (d / lo.den);
  let b = hi.num * (d / hi.den);
  const slo = signAt(ints, a, d);
  for (let i = 0; i < 400; i++) {
    const m = a + b;
    d *= 2n;
    a *= 2n;
    b *= 2n;
    const s = signAt(ints, m, d);
    if (s === 0) return new Rational(m, d);
    if (s === slo) a = m;
    else b = m;
    // stop once the bracket is about 2^-bits of the root's size
    if ((b - a) << BigInt(bits) <= (m < 0n ? -m : m)) break;
  }
  return new Rational(a + b, 2n * d);
}

const FINAL_BITS = 80;

// Sorted distinct real roots of a non-zero polynomial, as Rationals (exact or very close).
// The roots of the derivative separate the roots; two roots closer together than about
// 2^-80 of their size can be missed.
function distinctRealRoots(poly, bits = FINAL_BITS) {
  const low = poly.coefficients.findIndex((c) => c.sign !== 0);
  const roots = low > 0 ? [ZERO] : [];
  let p = new Polynomial(poly.coefficients.slice(low)).squareFree();
  if (p.degree < 1) return roots;
  if (p.degree === 1) return [...roots, p.coefficient(0).neg().div(p.coefficient(1))].sort((a, b) => a.compare(b));
  const critical = distinctRealRoots(p.derivative(), bits);
  // Cauchy's bound: every root has |x| < 1 + max |a_i / a_n|
  let largest = ZERO;
  for (const c of p.coefficients.slice(0, -1)) {
    const ratio = c.div(p.leading).abs();
    if (ratio.compare(largest) > 0) largest = ratio;
  }
  const bound = largest.add(ONE);
  const ints = integerCoefficients(p);
  const points = [bound.neg(), ...critical, bound];
  const signs = points.map((x) => signAt(ints, x.num, x.den));
  for (let i = 0; i < points.length; i++) {
    if (signs[i] === 0) roots.push(points[i]);
    else if (i + 1 < points.length && signs[i + 1] !== 0 && signs[i] !== signs[i + 1]) {
      roots.push(bisect(ints, points[i], points[i + 1], bits));
    }
  }
  return roots.sort((a, b) => a.compare(b));
}
