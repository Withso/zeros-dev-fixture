// Exact rational numbers: an immutable Fraction with BigInt numerator and denominator.
//
// Fractions are always stored in lowest terms with a positive denominator, so two equal
// values have identical `num` and `den`. Operations that have no rational (or real)
// answer throw FractionError, a RangeError subclass.

export class FractionError extends RangeError {
  constructor(message) {
    super(message);
    this.name = 'FractionError';
  }
}

const MAX_EXPONENT = 10_000; // largest |exponent| (and decimal exponent) accepted
const MAX_BITS = 1_000_000; // largest size of an integer power's result, in bits

const abs = (n) => (n < 0n ? -n : n);
const bitLength = (n) => (n === 0n ? 1 : abs(n).toString(2).length);

function gcd(a, b) {
  a = abs(a);
  b = abs(b);
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}

// Floor of the k-th root of a non-negative BigInt.
function iroot(n, k) {
  if (n < 2n) return n;
  const power = BigInt(k);
  let lo = 0n;
  let hi = 1n << BigInt(Math.ceil(bitLength(n) / k));
  while (lo < hi) {
    const mid = (lo + hi + 1n) >> 1n;
    if (mid ** power <= n) lo = mid;
    else hi = mid - 1n;
  }
  return lo;
}

const RATIO = /^([+-]?\d+)\s*\/\s*(\d+)$/;
const DECIMAL = /^([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/;

function parseText(text) {
  const ratio = RATIO.exec(text);
  if (ratio) return new Fraction(BigInt(ratio[1]), BigInt(ratio[2]));
  const m = DECIMAL.exec(text);
  if (!m || (m[2] === '' && !m[3])) {
    throw new TypeError(`cannot convert ${JSON.stringify(text)} to a Fraction`);
  }
  const fractionDigits = m[3] ?? '';
  const exponent = Number(m[4] ?? 0) - fractionDigits.length;
  if (!(Math.abs(exponent) <= MAX_EXPONENT)) {
    throw new FractionError(`exponent in '${text}' is out of range`);
  }
  let num = BigInt(m[2] + fractionDigits);
  if (m[1] === '-') num = -num;
  return exponent >= 0 ? new Fraction(num * 10n ** BigInt(exponent)) : new Fraction(num, 10n ** BigInt(-exponent));
}

const paren = (f) => (f.den === 1n && f.num >= 0n ? `${f}` : `(${f})`);

export class Fraction {
  constructor(num, den = 1n) {
    if (typeof num !== 'bigint' || typeof den !== 'bigint') {
      throw new TypeError('Fraction needs a BigInt numerator and denominator');
    }
    if (den === 0n) throw new FractionError('denominator must not be zero');
    if (den < 0n) {
      num = -num;
      den = -den;
    }
    const divisor = gcd(num, den);
    this.num = num / divisor;
    this.den = den / divisor;
    Object.freeze(this);
  }

  // Converts a Fraction, BigInt, finite Number or string ('3/4', '-0.25', '1e3').
  // Numbers convert through their shortest decimal form, so 0.1 becomes 1/10.
  static from(value) {
    if (value instanceof Fraction) return value;
    if (typeof value === 'bigint') return new Fraction(value);
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) throw new TypeError(`cannot convert ${value} to a Fraction`);
      return parseText(String(value));
    }
    if (typeof value === 'string') return parseText(value.trim());
    throw new TypeError('cannot convert value to a Fraction');
  }

  get sign() {
    return this.num > 0n ? 1 : this.num < 0n ? -1 : 0;
  }

  isInteger() {
    return this.den === 1n;
  }

  neg() {
    return new Fraction(-this.num, this.den);
  }

  add(other) {
    const o = Fraction.from(other);
    return new Fraction(this.num * o.den + o.num * this.den, this.den * o.den);
  }

  sub(other) {
    const o = Fraction.from(other);
    return new Fraction(this.num * o.den - o.num * this.den, this.den * o.den);
  }

  mul(other) {
    const o = Fraction.from(other);
    return new Fraction(this.num * o.num, this.den * o.den);
  }

  div(other) {
    const o = Fraction.from(other);
    if (o.num === 0n) throw new FractionError('division by zero');
    return new Fraction(this.num * o.den, this.den * o.num);
  }

  // Integer exponents are exact. A fractional exponent p/q works only when the base has an
  // exact q-th root. 0 ^ 0 is 1, matching Math.pow.
  pow(exponent) {
    const e = Fraction.from(exponent);
    if (e.num === 0n) return new Fraction(1n);
    if (this.num === 0n) {
      if (e.num < 0n) throw new FractionError('zero to a negative power is undefined');
      return this;
    }
    if (e.den !== 1n) {
      if (this.num < 0n) {
        throw new FractionError(`${paren(this)} ^ ${paren(e)} is not a real number`);
      }
      if (e.den > BigInt(MAX_EXPONENT)) throw new FractionError('exponent too large');
      const q = Number(e.den);
      const rootNum = iroot(this.num, q);
      const rootDen = iroot(this.den, q);
      if (rootNum ** e.den !== this.num || rootDen ** e.den !== this.den) {
        throw new FractionError(`${paren(this)} ^ ${paren(e)} is not a rational number`);
      }
      return new Fraction(rootNum, rootDen).pow(new Fraction(e.num));
    }
    const k = abs(e.num);
    if (k > BigInt(MAX_EXPONENT)) throw new FractionError('exponent too large');
    if (Math.max(bitLength(this.num), bitLength(this.den)) * Number(k) > MAX_BITS) {
      throw new FractionError('result too large');
    }
    const result = new Fraction(this.num ** k, this.den ** k);
    return e.num > 0n ? result : new Fraction(1n).div(result);
  }

  sqrt() {
    if (this.num < 0n) throw new FractionError(`sqrt(${this}) is not a real number`);
    const rootNum = iroot(this.num, 2);
    const rootDen = iroot(this.den, 2);
    if (rootNum * rootNum !== this.num || rootDen * rootDen !== this.den) {
      throw new FractionError(`sqrt(${this}) is not a rational number`);
    }
    return new Fraction(rootNum, rootDen);
  }

  // Returns -1, 0 or 1.
  cmp(other) {
    const o = Fraction.from(other);
    const left = this.num * o.den;
    const right = o.num * this.den;
    return left < right ? -1 : left > right ? 1 : 0;
  }

  equals(other) {
    return this.cmp(other) === 0;
  }

  // Nearest double, accurate even when the numerator and denominator are far too big for one.
  toNumber() {
    let n = abs(this.num);
    let d = this.den;
    const extra = Math.max(bitLength(n), bitLength(d)) - 1000;
    if (extra > 0) {
      n >>= BigInt(extra);
      d >>= BigInt(extra);
    }
    const value = Number(n) / Number(d);
    return this.num < 0n && value !== 0 ? -value : value;
  }

  toString() {
    return this.den === 1n ? `${this.num}` : `${this.num}/${this.den}`;
  }
}
