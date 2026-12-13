// Exact rational numbers: a BigInt numerator over a positive BigInt denominator,
// always stored in lowest terms. Instances are immutable.

const MAX_DECIMAL_EXPONENT = 10_000;
const DECIMAL_RE = /^([+-])?(\d+\.?\d*|\.\d+)(?:[eE]([+-]?\d+))?$/;

const abs = (n) => (n < 0n ? -n : n);

function gcd(a, b) {
  a = abs(a);
  b = abs(b);
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}

// Number of bits needed to represent |n| (1 for zero).
export const bitLength = (n) => abs(n).toString(2).length;

export class Fraction {
  constructor(num, den = 1n) {
    if (typeof num !== 'bigint' || typeof den !== 'bigint') {
      throw new TypeError('Fraction needs a BigInt numerator and denominator');
    }
    if (den === 0n) {
      throw new RangeError('Denominator must not be zero');
    }
    if (den < 0n) {
      num = -num;
      den = -den;
    }
    const g = gcd(num, den);
    this.num = num / g;
    this.den = den / g;
    Object.freeze(this);
  }

  // Accepts a Fraction, a BigInt, a finite number, or text such as "3/4",
  // "-1.5", "2e3" or "1.5/3". Non-integer numbers are read through their
  // shortest decimal representation, so 0.1 becomes 1/10 rather than the
  // binary value of the double.
  static from(value) {
    if (value instanceof Fraction) return value;
    if (typeof value === 'bigint') return new Fraction(value);
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) throw new RangeError('Cannot convert a non-finite number to a fraction');
      return Number.isInteger(value) ? new Fraction(BigInt(value)) : Fraction.parse(String(value));
    }
    if (typeof value === 'string') return Fraction.parse(value);
    throw new TypeError('Cannot convert value to a fraction');
  }

  static parse(text) {
    if (typeof text !== 'string') throw new TypeError('text must be a string');
    const parts = text.trim().split('/');
    if (parts.length > 2) throw new SyntaxError(`Invalid fraction "${text}"`);
    const [top, bottom] = parts.map((p) => Fraction.#parseDecimal(p.trim(), text));
    return bottom === undefined ? top : top.div(bottom);
  }

  static #parseDecimal(part, whole) {
    const m = DECIMAL_RE.exec(part);
    if (!m) throw new SyntaxError(`Invalid fraction "${whole}"`);
    const [, sign, digits, exponent] = m;
    const [int, frac = ''] = digits.split('.');
    const scale = Number(exponent ?? 0) - frac.length;
    if (Math.abs(scale) > MAX_DECIMAL_EXPONENT) {
      throw new RangeError(`Exponent in "${whole}" is too large`);
    }
    let num = BigInt(int + frac);
    let den = 1n;
    if (scale >= 0) num *= 10n ** BigInt(scale);
    else den = 10n ** BigInt(-scale);
    return new Fraction(sign === '-' ? -num : num, den);
  }

  get isInteger() {
    return this.den === 1n;
  }

  get sign() {
    return this.num < 0n ? -1 : this.num > 0n ? 1 : 0;
  }

  neg() {
    return new Fraction(-this.num, this.den);
  }

  abs() {
    return new Fraction(abs(this.num), this.den);
  }

  add(other) {
    const o = Fraction.from(other);
    return new Fraction(this.num * o.den + o.num * this.den, this.den * o.den);
  }

  sub(other) {
    return this.add(Fraction.from(other).neg());
  }

  mul(other) {
    const o = Fraction.from(other);
    return new Fraction(this.num * o.num, this.den * o.den);
  }

  div(other) {
    const o = Fraction.from(other);
    if (o.num === 0n) throw new RangeError('Division by zero');
    return new Fraction(this.num * o.den, this.den * o.num);
  }

  // Integer exponents only (a negative exponent takes the reciprocal).
  pow(exponent) {
    if (typeof exponent === 'number' && !Number.isInteger(exponent)) {
      throw new TypeError('exponent must be an integer');
    }
    const e = typeof exponent === 'number' ? BigInt(exponent) : exponent;
    if (typeof e !== 'bigint') throw new TypeError('exponent must be an integer');
    if (e === 0n) return new Fraction(1n);
    if (this.num === 0n) {
      if (e < 0n) throw new RangeError('Division by zero');
      return this;
    }
    if (this.den === 1n && abs(this.num) === 1n) {
      // 1 and -1 stay cheap however large the exponent is.
      return this.num === 1n || e % 2n === 0n ? new Fraction(1n) : this;
    }
    const n = e < 0n ? -e : e;
    const top = this.num ** n;
    const bottom = this.den ** n;
    return e < 0n ? new Fraction(bottom, top) : new Fraction(top, bottom);
  }

  cmp(other) {
    const o = Fraction.from(other);
    const left = this.num * o.den;
    const right = o.num * this.den;
    return left < right ? -1 : left > right ? 1 : 0;
  }

  equals(other) {
    return this.cmp(other) === 0;
  }

  // The nearest double (approximate; huge values scale down first).
  toNumber() {
    const n = Number(this.num);
    const d = Number(this.den);
    if (Number.isFinite(n) && Number.isFinite(d)) return n / d;
    const shift = BigInt(Math.max(bitLength(this.num), bitLength(this.den)) - 1000);
    return Number(this.num >> shift) / Number(this.den >> shift);
  }

  toString() {
    return this.den === 1n ? `${this.num}` : `${this.num}/${this.den}`;
  }

  toJSON() {
    return this.toString();
  }
}
