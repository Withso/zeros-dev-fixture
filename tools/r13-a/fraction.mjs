// Exact rational numbers: an immutable Fraction with BigInt numerator and
// denominator, always stored in lowest terms with a positive denominator.

/** Largest exponent (for `^` and for `e` notation) accepted by the exact mode. */
export const MAX_EXACT_EXPONENT = 10000;

const DECIMAL_RE = /^([+-]?)(\d+(?:\.\d*)?|\.\d+)(?:[eE]([+-]?\d+))?$/;
const RATIO_RE = /^([+-]?\d+)\s*\/\s*(\d+)$/;

function gcd(a, b) {
  if (a < 0n) a = -a;
  if (b < 0n) b = -b;
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}

function bitLength(n) {
  return (n < 0n ? -n : n).toString(2).length;
}

export class Fraction {
  constructor(numerator, denominator = 1n) {
    if (typeof numerator !== 'bigint' || typeof denominator !== 'bigint') {
      throw new TypeError('Fraction needs a BigInt numerator and denominator');
    }
    if (denominator === 0n) throw new RangeError('Denominator cannot be zero');
    if (denominator < 0n) {
      numerator = -numerator;
      denominator = -denominator;
    }
    const g = gcd(numerator, denominator);
    this.numerator = numerator / g;
    this.denominator = denominator / g;
    Object.freeze(this);
  }

  /** Converts a Fraction, BigInt, finite number (via its shortest decimal form) or string. */
  static from(value) {
    if (value instanceof Fraction) return value;
    if (typeof value === 'bigint') return new Fraction(value);
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) throw new RangeError('Cannot convert a non-finite number to a Fraction');
      return Fraction.parse(String(value));
    }
    if (typeof value === 'string') return Fraction.parse(value);
    throw new TypeError('Cannot convert this value to a Fraction');
  }

  /** Parses "3/4", "-0.5", ".25", "1e3" or "2.5e-2" exactly. */
  static parse(text) {
    if (typeof text !== 'string') throw new TypeError('Expected a string');
    const trimmed = text.trim();
    const ratio = RATIO_RE.exec(trimmed);
    if (ratio) return new Fraction(BigInt(ratio[1]), BigInt(ratio[2]));
    const m = DECIMAL_RE.exec(trimmed);
    if (!m) throw new SyntaxError(`Invalid number: ${JSON.stringify(text)}`);
    const [, sign, mantissa, exponentText] = m;
    const exponent = exponentText === undefined ? 0 : Number(exponentText);
    if (Math.abs(exponent) > MAX_EXACT_EXPONENT) {
      throw new RangeError(`Exponent ${exponent} is too large (limit ${MAX_EXACT_EXPONENT})`);
    }
    const [intPart, fracPart = ''] = mantissa.split('.');
    let numerator = BigInt((intPart || '0') + fracPart);
    if (sign === '-') numerator = -numerator;
    const scale = fracPart.length - exponent; // value = numerator / 10^scale
    return scale > 0
      ? new Fraction(numerator, 10n ** BigInt(scale))
      : new Fraction(numerator * 10n ** BigInt(-scale));
  }

  add(other) {
    const o = Fraction.from(other);
    return new Fraction(this.numerator * o.denominator + o.numerator * this.denominator, this.denominator * o.denominator);
  }

  sub(other) {
    return this.add(Fraction.from(other).neg());
  }

  mul(other) {
    const o = Fraction.from(other);
    return new Fraction(this.numerator * o.numerator, this.denominator * o.denominator);
  }

  div(other) {
    return this.mul(Fraction.from(other).inverse());
  }

  neg() {
    return new Fraction(-this.numerator, this.denominator);
  }

  abs() {
    return this.numerator < 0n ? this.neg() : this;
  }

  inverse() {
    if (this.numerator === 0n) throw new RangeError('Division by zero');
    return new Fraction(this.denominator, this.numerator);
  }

  /** Raises to an integer power (number or BigInt); negative exponents invert. */
  pow(exponent) {
    let e;
    if (typeof exponent === 'bigint') e = exponent;
    else if (Number.isInteger(exponent)) e = BigInt(exponent);
    else throw new TypeError('Expected an integer exponent');
    if (e < 0n) return this.inverse().pow(-e);
    return new Fraction(this.numerator ** e, this.denominator ** e);
  }

  /** Returns -1, 0 or 1. */
  compare(other) {
    const o = Fraction.from(other);
    const diff = this.numerator * o.denominator - o.numerator * this.denominator;
    return diff < 0n ? -1 : diff > 0n ? 1 : 0;
  }

  equals(other) {
    return this.compare(other) === 0;
  }

  sign() {
    return this.numerator > 0n ? 1 : this.numerator < 0n ? -1 : 0;
  }

  isZero() {
    return this.numerator === 0n;
  }

  isInteger() {
    return this.denominator === 1n;
  }

  /** Nearest-ish double. Very large or small values are scaled first so they don't overflow. */
  toNumber() {
    let n = this.numerator;
    let d = this.denominator;
    const excess = Math.max(bitLength(n), bitLength(d)) - 1000;
    if (excess > 0) {
      n >>= BigInt(excess);
      d >>= BigInt(excess);
      if (d === 0n) return n < 0n ? -Infinity : Infinity;
    }
    return Number(n) / Number(d);
  }

  toString() {
    return this.denominator === 1n ? `${this.numerator}` : `${this.numerator}/${this.denominator}`;
  }
}
