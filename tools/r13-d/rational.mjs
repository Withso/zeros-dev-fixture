// Exact rational numbers: a BigInt numerator and a positive BigInt denominator,
// always stored in lowest terms. Instances are immutable.

// Largest exponent magnitude accepted by Rational.parse (for "1e5" style text) and
// Rational#pow, so that a typo cannot ask for a number with millions of digits.
export const MAX_EXPONENT = 10_000;

const abs = (n) => (n < 0n ? -n : n);

function gcd(a, b) {
  a = abs(a);
  b = abs(b);
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}

// Integer square root (floor) of a non-negative BigInt, by Newton's method.
function isqrt(n) {
  if (n < 2n) return n;
  let x = 1n << BigInt((n.toString(2).length >> 1) + 1); // >= sqrt(n)
  for (;;) {
    const y = (x + n / x) >> 1n;
    if (y >= x) return x;
    x = y;
  }
}

const DECIMAL = /^([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/;

export class Rational {
  // `num` and `den` must be BigInts. A zero denominator throws RangeError.
  constructor(num, den = 1n) {
    if (typeof num !== "bigint" || typeof den !== "bigint") {
      throw new TypeError("Rational expects a BigInt numerator and denominator");
    }
    if (den === 0n) throw new RangeError("Division by zero");
    if (den < 0n) {
      num = -num;
      den = -den;
    }
    const g = gcd(num, den);
    this.num = num / g;
    this.den = den / g;
    Object.freeze(this);
  }

  // Converts a Rational, BigInt or finite Number. An integer-valued Number keeps its
  // exact value; any other Number is read as its shortest decimal form, so 0.1 is 1/10.
  static from(value) {
    if (value instanceof Rational) return value;
    if (typeof value === "bigint") return new Rational(value);
    if (typeof value === "number") {
      if (!Number.isFinite(value)) throw new RangeError("Cannot convert a non-finite number");
      return Number.isInteger(value) ? new Rational(BigInt(value)) : Rational.parse(String(value));
    }
    throw new TypeError("expected a Rational, BigInt or number");
  }

  // Parses decimal text such as "3.5", ".25", "7.", "-0.5", "1e3" or "2.5E-2".
  static parse(text) {
    if (typeof text !== "string") throw new TypeError("expected a string");
    const m = DECIMAL.exec(text.trim());
    const int = m?.[2] ?? "";
    const frac = m?.[3] ?? "";
    if (!m || int + frac === "") throw new SyntaxError(`Invalid decimal number "${text}"`);
    const exp = BigInt(m[4] ?? "0");
    if (abs(exp) > BigInt(MAX_EXPONENT)) throw new RangeError("Exponent too large");
    let num = BigInt(int + frac);
    if (m[1] === "-") num = -num;
    const scale = exp - BigInt(frac.length);
    return scale >= 0n ? new Rational(num * 10n ** scale) : new Rational(num, 10n ** -scale);
  }

  get sign() {
    return this.num < 0n ? -1 : this.num > 0n ? 1 : 0;
  }

  isInteger() {
    return this.den === 1n;
  }

  neg() {
    return new Rational(-this.num, this.den);
  }

  add(other) {
    const o = Rational.from(other);
    return new Rational(this.num * o.den + o.num * this.den, this.den * o.den);
  }

  sub(other) {
    return this.add(Rational.from(other).neg());
  }

  mul(other) {
    const o = Rational.from(other);
    return new Rational(this.num * o.num, this.den * o.den);
  }

  // Throws RangeError when dividing by zero.
  div(other) {
    const o = Rational.from(other);
    return new Rational(this.num * o.den, this.den * o.num);
  }

  // Integer power (a BigInt or an integer Rational). Negative exponents invert the
  // base. 0 to a negative power throws RangeError, as does |exponent| > MAX_EXPONENT.
  pow(exponent) {
    const e = exponent instanceof Rational ? exponent : Rational.from(exponent);
    if (!e.isInteger()) throw new RangeError("Exponent must be an integer");
    if (abs(e.num) > BigInt(MAX_EXPONENT)) throw new RangeError("Exponent too large");
    const n = abs(e.num);
    const powered = new Rational(this.num ** n, this.den ** n);
    return e.num < 0n ? new Rational(1n).div(powered) : powered;
  }

  // -1, 0 or 1 as this is less than, equal to or greater than `other`.
  compare(other) {
    const o = Rational.from(other);
    const diff = this.num * o.den - o.num * this.den;
    return diff < 0n ? -1 : diff > 0n ? 1 : 0;
  }

  equals(other) {
    return this.compare(other) === 0;
  }

  // The exact square root, or null when it is not rational. Negative values throw RangeError.
  sqrt() {
    if (this.num < 0n) throw new RangeError("Square root of a negative number");
    const n = isqrt(this.num);
    const d = isqrt(this.den);
    return n * n === this.num && d * d === this.den ? new Rational(n, d) : null;
  }

  // Nearest-ish double. Stays finite for fractions whose parts overflow a double.
  toNumber() {
    const n = Number(this.num);
    const d = Number(this.den);
    if (Number.isFinite(n) && Number.isFinite(d)) return n / d;
    const shift = BigInt(Math.max(abs(this.num).toString(2).length, this.den.toString(2).length) - 1000);
    const magnitude = Number(abs(this.num) >> shift) / Number(this.den >> shift);
    return this.num < 0n ? -magnitude : magnitude;
  }

  toString() {
    return this.den === 1n ? `${this.num}` : `${this.num}/${this.den}`;
  }
}
