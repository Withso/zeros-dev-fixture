// Exact interval arithmetic with rational endpoints, and rigorous enclosures of expressions.
//
//   new Interval(1, 2), Interval.parse('[1/2, 3]'), Interval.from(5)
//   a.add / sub / mul / div / pow / neg / abs / sqrt        results always contain every possible outcome
//   enclosure('x^2 - 2*x', { x: [0, 3] })                   an Interval guaranteed to contain f(x) for x in [0, 3]
//   refineRoot('x^2 - 2', 'x', [1, 2], { tolerance })       an Interval of width <= tolerance containing a root
//   isolateRoots('x^2 - 2', 'x', [-3, 3])                   intervals that may contain roots (all of them are found)

import { CalcError } from './errors.mjs';
import { Fraction } from './fraction.mjs';
import { parse } from './parser.mjs';
import { evaluate } from './evaluator.mjs';

const ZERO = new Fraction(0n);
const ONE = new Fraction(1n);
export const MAX_ISOLATE_CELLS = 200000;
const MAX_POWER = 1000;

function isqrt(n) {
  if (n < 2n) return n;
  let x = 1n << BigInt((n.toString(2).length + 1) >> 1);
  for (;;) {
    const y = (x + n / x) >> 1n;
    if (y >= x) return x;
    x = y;
  }
}

const minOf = (values) => values.reduce((a, b) => (b.compare(a) < 0 ? b : a));
const maxOf = (values) => values.reduce((a, b) => (b.compare(a) > 0 ? b : a));

export class Interval {
  constructor(lo, hi = lo) {
    this.lo = Fraction.from(lo);
    this.hi = Fraction.from(hi);
    if (this.lo.compare(this.hi) > 0) throw new RangeError(`Invalid interval: ${this.lo} is greater than ${this.hi}`);
    Object.freeze(this);
  }

  /** From an Interval, a number or Fraction (a point), or a [lo, hi] pair. */
  static from(value) {
    if (value instanceof Interval) return value;
    if (Array.isArray(value)) {
      if (value.length !== 2) throw new TypeError('Expected a [lo, hi] pair');
      return new Interval(value[0], value[1]);
    }
    if (typeof value === 'string' && value.trim().startsWith('[')) return Interval.parse(value);
    return new Interval(value, value);
  }

  /** Parses "[1/2, 3]" (or a single number such as "2.5", a point interval). */
  static parse(text) {
    if (typeof text !== 'string') throw new TypeError('Expected a string');
    const m = /^\s*\[\s*([^,\]]+?)\s*,\s*([^,\]]+?)\s*\]\s*$/.exec(text);
    if (m === null) return new Interval(Fraction.parse(text));
    return new Interval(Fraction.parse(m[1]), Fraction.parse(m[2]));
  }

  width() {
    return this.hi.sub(this.lo);
  }

  midpoint() {
    return this.lo.add(this.hi).div(new Fraction(2n));
  }

  isPoint() {
    return this.lo.equals(this.hi);
  }

  /** Whether a number (or Fraction) lies in the interval, endpoints included. */
  contains(value) {
    if (value instanceof Interval) return this.lo.compare(value.lo) <= 0 && value.hi.compare(this.hi) <= 0;
    const x = Fraction.from(value);
    return this.lo.compare(x) <= 0 && x.compare(this.hi) <= 0;
  }

  overlaps(other) {
    const o = Interval.from(other);
    return this.lo.compare(o.hi) <= 0 && o.lo.compare(this.hi) <= 0;
  }

  /** The common part, or null if the intervals are disjoint. */
  intersect(other) {
    const o = Interval.from(other);
    if (!this.overlaps(o)) return null;
    return new Interval(maxOf([this.lo, o.lo]), minOf([this.hi, o.hi]));
  }

  /** The smallest interval containing both. */
  hull(other) {
    const o = Interval.from(other);
    return new Interval(minOf([this.lo, o.lo]), maxOf([this.hi, o.hi]));
  }

  equals(other) {
    const o = Interval.from(other);
    return this.lo.equals(o.lo) && this.hi.equals(o.hi);
  }

  neg() {
    return new Interval(this.hi.neg(), this.lo.neg());
  }

  add(other) {
    const o = Interval.from(other);
    return new Interval(this.lo.add(o.lo), this.hi.add(o.hi));
  }

  sub(other) {
    const o = Interval.from(other);
    return new Interval(this.lo.sub(o.hi), this.hi.sub(o.lo));
  }

  mul(other) {
    const o = Interval.from(other);
    const products = [this.lo.mul(o.lo), this.lo.mul(o.hi), this.hi.mul(o.lo), this.hi.mul(o.hi)];
    return new Interval(minOf(products), maxOf(products));
  }

  /** 1 / this. Throws RangeError if the interval contains zero. */
  inverse() {
    if (this.contains(0)) throw new RangeError(`Division by an interval containing zero: ${this}`);
    return new Interval(this.hi.inverse(), this.lo.inverse());
  }

  div(other) {
    return this.mul(Interval.from(other).inverse());
  }

  /** An integer power (negative exponents need an interval that excludes zero). */
  pow(exponent) {
    if (!Number.isInteger(exponent)) throw new TypeError('Expected an integer exponent');
    if (Math.abs(exponent) > MAX_POWER) throw new RangeError(`Exponent ${exponent} is too large (limit ${MAX_POWER})`);
    if (exponent < 0) return this.pow(-exponent).inverse();
    if (exponent === 0) return new Interval(ONE);
    const lo = this.lo.pow(exponent);
    const hi = this.hi.pow(exponent);
    if (exponent % 2 === 1) return new Interval(lo, hi);
    if (this.lo.sign() >= 0) return new Interval(lo, hi);
    if (this.hi.sign() <= 0) return new Interval(hi, lo);
    return new Interval(ZERO, maxOf([lo, hi]));
  }

  abs() {
    if (this.lo.sign() >= 0) return this;
    if (this.hi.sign() <= 0) return this.neg();
    return new Interval(ZERO, maxOf([this.lo.neg(), this.hi]));
  }

  /**
   * An interval containing the square root of every value in this one (which must not be negative).
   * Endpoints are exact when the root is rational; otherwise they are decimals with `digits` digits, rounded outward.
   */
  sqrt(digits = 12) {
    if (this.lo.sign() < 0) throw new RangeError(`The square root of ${this} is not real: the interval has negative values`);
    if (!Number.isInteger(digits) || digits < 0 || digits > 1000) throw new RangeError('Expected digits to be an integer from 0 to 1000');
    const scale = 10n ** BigInt(digits);
    const exact = (f) => {
      const n = isqrt(f.numerator);
      const d = isqrt(f.denominator);
      return n * n === f.numerator && d * d === f.denominator ? new Fraction(n, d) : null;
    };
    const lower = (f) => exact(f) ?? new Fraction(isqrt((f.numerator * scale * scale) / f.denominator), scale);
    const upper = (f) => {
      const e = exact(f);
      if (e !== null) return e;
      const ceil = (f.numerator * scale * scale + f.denominator - 1n) / f.denominator;
      return new Fraction(isqrt(ceil) + 1n, scale);
    };
    return new Interval(lower(this.lo), upper(this.hi));
  }

  toString() {
    return `[${this.lo}, ${this.hi}]`;
  }
}

function enclose(node, vars) {
  switch (node?.type) {
    case 'num':
      return new Interval(Fraction.from(node.raw ?? node.value));
    case 'var': {
      if (!Object.hasOwn(vars, node.name)) throw new CalcError(`Undefined variable "${node.name}"`);
      return vars[node.name];
    }
    case 'unary': {
      const v = enclose(node.arg, vars);
      return node.op === '-' ? v.neg() : v;
    }
    case 'binary': {
      const left = enclose(node.left, vars);
      const right = enclose(node.right, vars);
      try {
        switch (node.op) {
          case '+': return left.add(right);
          case '-': return left.sub(right);
          case '*': return left.mul(right);
          case '/': return left.div(right);
          case '^': {
            if (!right.isPoint() || !right.lo.isInteger() || right.lo.numerator > BigInt(MAX_POWER) || right.lo.numerator < -BigInt(MAX_POWER)) {
              throw new CalcError(`The exponent must be a constant integer (at most ${MAX_POWER} in size) in an interval expression`);
            }
            return left.pow(Number(right.lo.numerator));
          }
        }
      } catch (error) {
        if (error instanceof RangeError) throw new CalcError(error.message);
        throw error;
      }
      throw new CalcError(`Unknown operator "${node.op}"`);
    }
    case 'call': {
      const args = node.args.map((a) => enclose(a, vars));
      switch (node.name) {
        case 'sqrt': {
          if (args.length !== 1) throw new CalcError('sqrt takes exactly one argument');
          try {
            return args[0].sqrt();
          } catch (error) {
            if (error instanceof RangeError) throw new CalcError(error.message);
            throw error;
          }
        }
        case 'min':
        case 'max': {
          if (args.length === 0) throw new CalcError(`${node.name} takes at least one argument`);
          const pick = node.name === 'min' ? minOf : maxOf;
          return new Interval(pick(args.map((a) => a.lo)), pick(args.map((a) => a.hi)));
        }
      }
      throw new CalcError(`Cannot take the interval of ${node.name}(...): only sqrt, min and max are supported`);
    }
  }
  throw new CalcError('Invalid expression tree');
}

/**
 * An Interval guaranteed to contain the value of the expression for every choice of the variables within their
 * intervals. Variables are numbers, Fractions, [lo, hi] pairs or Intervals. The result may be wider than the true
 * range when a variable appears more than once (x - x over [0, 1] gives [-1, 1]).
 */
export function enclosure(source, vars = {}) {
  if (vars === null || typeof vars !== 'object') throw new TypeError('Expected variables to be an object');
  const ast = typeof source === 'string' ? parse(source) : source;
  const intervals = {};
  for (const name of Object.keys(vars)) intervals[name] = Interval.from(vars[name]);
  return enclose(ast, intervals);
}

function checkOptions(variable, tolerance) {
  if (typeof variable !== 'string') throw new TypeError('Expected the variable name to be a string');
  const tol = Fraction.from(tolerance);
  if (tol.sign() <= 0) throw new RangeError('Expected a positive tolerance');
  return tol;
}

/**
 * Bisects until an interval of width <= tolerance (default 1e-9) remains that contains a root of the expression.
 * The interval must have opposite signs at its endpoints; for a continuous expression a root is then guaranteed
 * (the intermediate value theorem). The arithmetic is exact, so the guarantee is not subject to rounding.
 */
export function refineRoot(source, variable, bracket, { tolerance = '1/1000000000', vars = {} } = {}) {
  const tol = checkOptions(variable, tolerance);
  const ast = typeof source === 'string' ? parse(source) : source;
  const f = (x) => {
    const value = evaluate(ast, { ...vars, [variable]: x }, {}, { exact: true });
    return value.sign();
  };
  let { lo, hi } = Interval.from(bracket);
  let signLo = f(lo);
  const signHi = f(hi);
  if (signLo === 0) return new Interval(lo);
  if (signHi === 0) return new Interval(hi);
  if (signLo === signHi) throw new RangeError(`The expression has the same sign at both ends of ${new Interval(lo, hi)}: no root is guaranteed`);
  while (hi.sub(lo).compare(tol) > 0) {
    const mid = lo.add(hi).div(new Fraction(2n));
    const signMid = f(mid);
    if (signMid === 0) return new Interval(mid);
    if (signMid === signLo) {
      lo = mid;
      signLo = signMid;
    } else hi = mid;
  }
  return new Interval(lo, hi);
}

/**
 * Subdivides the interval and keeps the pieces whose enclosure contains zero, merging neighbours. Every real root
 * lies inside one of the returned intervals; an interval may contain no root when the enclosure is pessimistic.
 * `depth` is the number of halvings (default 20).
 */
export function isolateRoots(source, variable, range, { depth = 20, vars = {} } = {}) {
  checkOptions(variable, 1);
  if (!Number.isInteger(depth) || depth < 0 || depth > 60) throw new RangeError('Expected depth to be an integer from 0 to 60');
  const ast = typeof source === 'string' ? parse(source) : source;
  const base = {};
  for (const name of Object.keys(vars)) base[name] = Interval.from(vars[name]);
  const kept = [];
  let cells = 0;
  const visit = (cell, level) => {
    if (++cells > MAX_ISOLATE_CELLS) throw new RangeError('Too many subintervals: lower the depth');
    if (!enclose(ast, { ...base, [variable]: cell }).contains(0)) return;
    if (level === depth) {
      kept.push(cell);
      return;
    }
    const mid = cell.midpoint();
    visit(new Interval(cell.lo, mid), level + 1);
    visit(new Interval(mid, cell.hi), level + 1);
  };
  visit(Interval.from(range), 0);
  const merged = [];
  for (const cell of kept) {
    const last = merged[merged.length - 1];
    if (last !== undefined && last.hi.equals(cell.lo)) merged[merged.length - 1] = new Interval(last.lo, cell.hi);
    else merged.push(cell);
  }
  return merged;
}
