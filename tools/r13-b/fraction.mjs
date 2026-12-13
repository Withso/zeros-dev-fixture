// Exact rational numbers: a Fraction is an immutable pair of BigInts
// `numerator / denominator`, always in lowest terms with a positive
// denominator, so two equal fractions always have identical fields.
//
// Errors: a TypeError for arguments of the wrong JavaScript type, a SyntaxError
// for text that is not a number, and a RangeError for division by zero,
// non-finite numbers, non-integer exponents and similar domain problems.

/** Largest decimal exponent `Fraction.parse` accepts (guards against `1e999999999`). */
const MAX_PARSE_EXPONENT = 10_000;

const abs = (n) => (n < 0n ? -n : n);

/** Number of bits in |n| (0 for 0). */
function bitLength(n) {
  return n === 0n ? 0 : abs(n).toString(2).length;
}

function gcd(a, b) {
  a = abs(a);
  b = abs(b);
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}

/** Integer square root (floor) of a non-negative BigInt. */
function isqrt(n) {
  if (n < 2n) return n;
  let x = 1n << BigInt(Math.ceil(bitLength(n) / 2)); // >= sqrt(n)
  for (;;) {
    const y = (x + n / x) >> 1n;
    if (y >= x) return x;
    x = y;
  }
}

const RATIONAL_RE = /^([+-]?\d+)\s*\/\s*([+-]?\d+)$/;
const DECIMAL_RE = /^([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/;

export class Fraction {
  /** `new Fraction(numerator, denominator = 1n)`; both must be BigInts. */
  constructor(numerator, denominator = 1n) {
    if (typeof numerator !== 'bigint' || typeof denominator !== 'bigint') {
      throw new TypeError('numerator and denominator must be BigInts');
    }
    if (denominator === 0n) throw new RangeError('Division by zero');
    if (denominator < 0n) {
      numerator = -numerator;
      denominator = -denominator;
    }
    const g = gcd(numerator, denominator);
    if (g > 1n) {
      numerator /= g;
      denominator /= g;
    }
    this.numerator = numerator;
    this.denominator = denominator;
    Object.freeze(this);
  }

  /**
   * Convert a Fraction, BigInt, finite Number or string. A Number is read as
   * the decimal it prints as, so `Fraction.from(0.1)` is 1/10 (not the
   * binary double's exact value).
   */
  static from(value) {
    if (value instanceof Fraction) return value;
    if (typeof value === 'bigint') return new Fraction(value);
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) throw new RangeError(`Cannot convert ${value} to a Fraction`);
      return Fraction.parse(String(value));
    }
    if (typeof value === 'string') return Fraction.parse(value);
    throw new TypeError('Cannot convert value to a Fraction');
  }

  /**
   * Parse "3/4", "-6/8", or a decimal such as "0.75", ".5", "5.", "1.5e-3".
   * Surrounding whitespace is ignored.
   */
  static parse(text) {
    if (typeof text !== 'string') throw new TypeError('text must be a string');
    const s = text.trim();
    const rational = RATIONAL_RE.exec(s);
    if (rational) return new Fraction(BigInt(rational[1]), BigInt(rational[2]));
    const m = DECIMAL_RE.exec(s);
    const integerPart = m?.[2] ?? '';
    const fractionPart = m?.[3] ?? '';
    if (m === null || integerPart.length + fractionPart.length === 0) {
      throw new SyntaxError(`Invalid number '${text}'`);
    }
    const exponent = Number(m[4] ?? 0);
    if (Math.abs(exponent) > MAX_PARSE_EXPONENT) {
      throw new RangeError(`Exponent in '${text}' is too large`);
    }
    let numerator = BigInt(integerPart + fractionPart);
    if (m[1] === '-') numerator = -numerator;
    const scale = fractionPart.length - exponent; // value = numerator / 10^scale
    return scale >= 0
      ? new Fraction(numerator, 10n ** BigInt(scale))
      : new Fraction(numerator * 10n ** BigInt(-scale));
  }

  add(other) {
    const b = Fraction.from(other);
    return new Fraction(
      this.numerator * b.denominator + b.numerator * this.denominator,
      this.denominator * b.denominator,
    );
  }

  sub(other) {
    return this.add(Fraction.from(other).neg());
  }

  mul(other) {
    const b = Fraction.from(other);
    return new Fraction(this.numerator * b.numerator, this.denominator * b.denominator);
  }

  div(other) {
    return this.mul(Fraction.from(other).reciprocal());
  }

  neg() {
    return new Fraction(-this.numerator, this.denominator);
  }

  abs() {
    return this.numerator < 0n ? this.neg() : this;
  }

  reciprocal() {
    if (this.numerator === 0n) throw new RangeError('Division by zero');
    return new Fraction(this.denominator, this.numerator);
  }

  /** Raise to an integer power (a BigInt, integer Number or integer Fraction). */
  pow(exponent) {
    const e = Fraction.from(exponent);
    if (e.denominator !== 1n) throw new RangeError('Exponent must be an integer');
    let n = e.numerator;
    if (this.numerator === 0n) {
      if (n < 0n) throw new RangeError('Division by zero');
      return n === 0n ? new Fraction(1n) : this;
    }
    if (this.denominator === 1n && abs(this.numerator) === 1n) {
      // 1 and -1 stay cheap whatever the exponent is.
      return this.numerator === -1n && n % 2n !== 0n ? this : new Fraction(1n);
    }
    let base = this;
    if (n < 0n) {
      base = this.reciprocal();
      n = -n;
    }
    return new Fraction(base.numerator ** n, base.denominator ** n);
  }

  /** Exact square root; a RangeError if negative or not a perfect square of a rational. */
  sqrt() {
    if (this.numerator < 0n) throw new RangeError('Square root of a negative number');
    const n = isqrt(this.numerator);
    const d = isqrt(this.denominator);
    if (n * n !== this.numerator || d * d !== this.denominator) {
      throw new RangeError(`${this} is not a perfect square`);
    }
    return new Fraction(n, d);
  }

  /** -1, 0 or 1 as this is less than, equal to or greater than `other`. */
  compare(other) {
    const b = Fraction.from(other);
    const left = this.numerator * b.denominator;
    const right = b.numerator * this.denominator;
    return left < right ? -1 : left > right ? 1 : 0;
  }

  equals(other) {
    return this.compare(other) === 0;
  }

  /** -1, 0 or 1 for negative, zero or positive. */
  sign() {
    return this.numerator < 0n ? -1 : this.numerator > 0n ? 1 : 0;
  }

  isInteger() {
    return this.denominator === 1n;
  }

  isZero() {
    return this.numerator === 0n;
  }

  /** The largest integer not greater than this fraction, as a Fraction. */
  floor() {
    let quotient = this.numerator / this.denominator; // BigInt division truncates toward zero
    if (this.numerator < 0n && quotient * this.denominator !== this.numerator) quotient -= 1n;
    return new Fraction(quotient);
  }

  /** The smallest integer not less than this fraction, as a Fraction. */
  ceil() {
    return this.neg().floor().neg();
  }

  /** The nearest integer, halves rounding up (like Math.round: -2.5 gives -2, 2.5 gives 3). */
  round() {
    return this.add(new Fraction(1n, 2n)).floor();
  }

  /** Size in bits of the larger of |numerator| and denominator. */
  bitLength() {
    return Math.max(bitLength(this.numerator), bitLength(this.denominator));
  }

  /** The nearest double, approximately (may be Infinity, or 0 on underflow). */
  toNumber() {
    const n = abs(this.numerator);
    if (n === 0n) return 0;
    // Divide with at least 64 significant bits, then scale back down.
    const shift = Math.max(0, bitLength(this.denominator) - bitLength(n) + 64);
    const quotient = (n << BigInt(shift)) / this.denominator;
    const half = shift >> 1;
    const magnitude = Number(quotient) * 2 ** -half * 2 ** -(shift - half);
    return this.numerator < 0n ? -magnitude : magnitude;
  }

  /** "3/4", or just "5" for an integer. */
  toString() {
    return this.denominator === 1n ? `${this.numerator}` : `${this.numerator}/${this.denominator}`;
  }
}
