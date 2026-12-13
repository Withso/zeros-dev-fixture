// Exact integer number theory on BigInt, plus continued fractions over Fraction.
//
// Integer arguments may be BigInts, safe-integer numbers or decimal strings;
// results are BigInts unless noted. A non-integer number or unsafe integer throws
// RangeError (pass a BigInt for large values), other non-integers throw TypeError.

import { Fraction } from './fraction.mjs';

const SMALL_PRIMES = [2n, 3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n, 29n, 31n, 37n];
const EXTRA_BASES = [41n, 43n, 47n, 53n];
const SIEVE_LIMIT = 10_000_000;
const MAX_FACTORIAL = 100_000;
const MAX_FIBONACCI = 1_000_000;

/** Reads a BigInt, a safe-integer number or a digit string as a BigInt (RangeError/TypeError otherwise). */
export function toBigInt(value, what = 'value') {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) {
      throw new RangeError(`Expected ${what} to be a safe integer (pass a BigInt for larger values), got ${value}`);
    }
    return BigInt(value);
  }
  if (typeof value === 'string' && /^\s*[+-]?\d+\s*$/.test(value)) return BigInt(value.trim());
  throw new TypeError(`Expected ${what} to be an integer (BigInt, safe integer or digit string)`);
}

const abs = (n) => (n < 0n ? -n : n);

// Floor division and modulus for a positive divisor (BigInt "/" truncates).
function floorDiv(a, b) {
  const q = a / b;
  return a % b !== 0n && a < 0n !== b < 0n ? q - 1n : q;
}
const mod = (a, m) => ((a % m) + m) % m;

function isqrt(n) {
  if (n < 2n) return n;
  let x = 1n << BigInt((n.toString(2).length + 1) >> 1);
  for (;;) {
    const y = (x + n / x) >> 1n;
    if (y >= x) return x;
    x = y;
  }
}

function gcdBig(a, b) {
  a = abs(a);
  b = abs(b);
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}

// ---------------------------------------------------------------- gcd, lcm

/** Greatest common divisor of one or more integers (always >= 0; gcd(0, 0) is 0). */
export function gcd(...values) {
  if (values.length === 0) throw new RangeError('Expected at least one integer');
  return values.map((v) => toBigInt(v)).reduce(gcdBig);
}

/** Least common multiple of one or more integers (0 if any is 0). */
export function lcm(...values) {
  if (values.length === 0) throw new RangeError('Expected at least one integer');
  return values
    .map((v) => toBigInt(v))
    .reduce((a, b) => (a === 0n || b === 0n ? 0n : abs(a / gcdBig(a, b) * b)));
}

/** { gcd, x, y } with a*x + b*y = gcd (the Bezout coefficients). */
export function extendedGcd(a, b) {
  let [oldR, r] = [toBigInt(a, '"a"'), toBigInt(b, '"b"')];
  let [oldS, s] = [1n, 0n];
  let [oldT, t] = [0n, 1n];
  while (r !== 0n) {
    const q = oldR / r;
    [oldR, r] = [r, oldR - q * r];
    [oldS, s] = [s, oldS - q * s];
    [oldT, t] = [t, oldT - q * t];
  }
  return oldR < 0n ? { gcd: -oldR, x: -oldS, y: -oldT } : { gcd: oldR, x: oldS, y: oldT };
}

// -------------------------------------------------------- modular arithmetic

/** The inverse of a modulo m (m > 0); throws RangeError if a and m are not coprime. */
export function modInverse(a, m) {
  const modulus = toBigInt(m, '"modulus"');
  if (modulus <= 0n) throw new RangeError('Expected the modulus to be positive');
  const { gcd: g, x } = extendedGcd(mod(toBigInt(a, '"a"'), modulus), modulus);
  if (g !== 1n) throw new RangeError(`${a} has no inverse modulo ${m} (gcd is ${g})`);
  return mod(x, modulus);
}

/** base^exponent mod modulus by repeated squaring; a negative exponent needs an invertible base. */
export function modPow(base, exponent, modulus) {
  const m = toBigInt(modulus, '"modulus"');
  if (m <= 0n) throw new RangeError('Expected the modulus to be positive');
  let e = toBigInt(exponent, '"exponent"');
  let b = mod(toBigInt(base, '"base"'), m);
  if (e < 0n) {
    b = modInverse(b, m);
    e = -e;
  }
  let result = 1n % m;
  while (e > 0n) {
    if (e & 1n) result = (result * b) % m;
    b = (b * b) % m;
    e >>= 1n;
  }
  return result;
}

/**
 * Solves x = r_i (mod m_i) for [[r1, m1], [r2, m2], ...]; the moduli need not be coprime.
 * Returns { remainder, modulus } with 0 <= remainder < modulus, or throws RangeError if
 * the congruences contradict each other.
 */
export function chineseRemainder(congruences) {
  if (!Array.isArray(congruences) || congruences.length === 0) {
    throw new RangeError('Expected a non-empty array of [remainder, modulus] pairs');
  }
  let remainder = 0n;
  let modulus = 1n;
  for (const pair of congruences) {
    if (!Array.isArray(pair) || pair.length !== 2) throw new TypeError('Expected [remainder, modulus] pairs');
    const m = toBigInt(pair[1], 'a modulus');
    if (m <= 0n) throw new RangeError('Expected every modulus to be positive');
    const r = mod(toBigInt(pair[0], 'a remainder'), m);
    const g = gcdBig(modulus, m);
    if ((r - remainder) % g !== 0n) throw new RangeError('The congruences have no common solution');
    const reduced = m / g;
    const step = reduced === 1n ? 0n : mod(((r - remainder) / g) * modInverse(modulus / g, reduced), reduced);
    remainder += modulus * step;
    modulus *= reduced;
    remainder = mod(remainder, modulus);
  }
  return { remainder, modulus };
}

// ------------------------------------------------------------------ primes

/**
 * Miller-Rabin primality test. Deterministic for every n below 3.3 * 10^24;
 * above that it uses 16 fixed bases, which no known composite passes.
 */
export function isPrime(value) {
  const n = toBigInt(value);
  if (n < 2n) return false;
  for (const p of SMALL_PRIMES) {
    if (n === p) return true;
    if (n % p === 0n) return false;
  }
  let d = n - 1n;
  let s = 0;
  while ((d & 1n) === 0n) {
    d >>= 1n;
    s++;
  }
  for (const a of [...SMALL_PRIMES, ...(n >= 3_317_044_064_679_887_385_961_981n ? EXTRA_BASES : [])]) {
    let x = modPow(a, d, n);
    if (x === 1n || x === n - 1n) continue;
    let witness = true;
    for (let r = 1; r < s; r++) {
      x = (x * x) % n;
      if (x === n - 1n) {
        witness = false;
        break;
      }
    }
    if (witness) return false;
  }
  return true;
}

/** The smallest prime strictly greater than n. */
export function nextPrime(value) {
  let n = toBigInt(value);
  if (n < 2n) return 2n;
  n += n % 2n === 0n ? 1n : 2n;
  while (!isPrime(n)) n += 2n;
  return n;
}

/** All primes up to and including n, as plain numbers (sieve of Eratosthenes; n <= 10,000,000). */
export function primesUpTo(value) {
  const limit = toBigInt(value, '"n"');
  if (limit > BigInt(SIEVE_LIMIT)) throw new RangeError(`Expected n to be at most ${SIEVE_LIMIT}`);
  const n = Number(limit);
  if (n < 2) return [];
  const composite = new Uint8Array(n + 1);
  const primes = [];
  for (let i = 2; i <= n; i++) {
    if (composite[i]) continue;
    primes.push(i);
    for (let j = i * i; j <= n; j += i) composite[j] = 1;
  }
  return primes;
}

function pollardRho(n) {
  if (n % 2n === 0n) return 2n;
  for (let c = 1n; ; c++) {
    let x = 2n;
    let y = 2n;
    let d = 1n;
    while (d === 1n) {
      x = (x * x + c) % n;
      y = (y * y + c) % n;
      y = (y * y + c) % n;
      d = gcdBig(x - y, n);
    }
    if (d !== n) return d;
  }
}

/** Prime factorization as ascending [prime, exponent] pairs of BigInts; 1 has none. */
export function factorize(value) {
  let n = toBigInt(value, '"n"');
  if (n < 1n) throw new RangeError('Expected a positive integer to factorize');
  const exponents = new Map();
  const add = (p) => exponents.set(p, (exponents.get(p) ?? 0n) + 1n);

  for (let p = 2n; p < 1000n && p * p <= n; p += p === 2n ? 1n : 2n) {
    while (n % p === 0n) {
      add(p);
      n /= p;
    }
  }
  const pending = n > 1n ? [n] : [];
  while (pending.length > 0) {
    const m = pending.pop();
    if (m === 1n) continue;
    if (isPrime(m)) {
      add(m);
      continue;
    }
    const root = isqrt(m);
    if (root * root === m) {
      pending.push(root, root);
      continue;
    }
    const d = pollardRho(m);
    pending.push(d, m / d);
  }
  return [...exponents.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
}

/** "2^3 * 3^2 * 5" for 360; "1" for 1. */
export function factorString(value) {
  const factors = factorize(value);
  if (factors.length === 0) return '1';
  return factors.map(([p, e]) => (e === 1n ? `${p}` : `${p}^${e}`)).join(' * ');
}

/** All positive divisors of n, ascending. */
export function divisors(value) {
  let result = [1n];
  for (const [p, e] of factorize(value)) {
    const next = [];
    for (let k = 0n, power = 1n; k <= e; k++, power *= p) next.push(...result.map((d) => d * power));
    result = next;
  }
  return result.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** Euler's totient: how many of 1..n are coprime to n. */
export function eulerPhi(value) {
  let result = toBigInt(value, '"n"');
  for (const [p] of factorize(result)) result -= result / p;
  return result;
}

// ---------------------------------------------------- counting sequences

/** n! (n <= 100,000). */
export function factorial(value) {
  const n = toBigInt(value, '"n"');
  if (n < 0n) throw new RangeError('Expected n to be non-negative');
  if (n > BigInt(MAX_FACTORIAL)) throw new RangeError(`Expected n to be at most ${MAX_FACTORIAL}`);
  let result = 1n;
  for (let i = 2n; i <= n; i++) result *= i;
  return result;
}

/** The binomial coefficient "n choose k" (0 when k > n). */
export function binomial(nValue, kValue) {
  const n = toBigInt(nValue, '"n"');
  let k = toBigInt(kValue, '"k"');
  if (n < 0n || k < 0n) throw new RangeError('Expected n and k to be non-negative');
  if (k > n) return 0n;
  if (k > n - k) k = n - k;
  let result = 1n;
  for (let i = 1n; i <= k; i++) result = (result * (n - k + i)) / i;
  return result;
}

/** The n-th Fibonacci number (F0 = 0, F1 = 1), by fast doubling; n <= 1,000,000. */
export function fibonacci(value) {
  const n = toBigInt(value, '"n"');
  if (n < 0n) throw new RangeError('Expected n to be non-negative');
  if (n > BigInt(MAX_FIBONACCI)) throw new RangeError(`Expected n to be at most ${MAX_FIBONACCI}`);
  let [a, b] = [0n, 1n]; // F(k), F(k+1)
  for (const bit of n.toString(2)) {
    const c = a * (2n * b - a); // F(2k)
    const d = a * a + b * b; // F(2k+1)
    [a, b] = bit === '1' ? [d, c + d] : [c, d];
  }
  return a;
}

// -------------------------------------------------- continued fractions

/** The continued fraction [a0; a1, a2, ...] of a rational, as BigInts (a0 is the floor, the rest are positive). */
export function continuedFraction(value) {
  const x = Fraction.from(value);
  let [n, d] = [x.numerator, x.denominator];
  const terms = [];
  while (d !== 0n) {
    const a = floorDiv(n, d);
    terms.push(a);
    [n, d] = [d, n - a * d];
  }
  return terms;
}

/** The rational [a0; a1, ...] for integer terms (every term after the first must be positive). */
export function fromContinuedFraction(terms) {
  if (!Array.isArray(terms) || terms.length === 0) throw new RangeError('Expected a non-empty array of terms');
  const list = terms.map((t) => toBigInt(t, 'a term'));
  if (list.slice(1).some((t) => t <= 0n)) throw new RangeError('Continued fraction terms after the first must be positive');
  let value = new Fraction(list.at(-1));
  for (let i = list.length - 2; i >= 0; i--) value = new Fraction(list[i]).add(value.inverse());
  return value;
}

/** The successive approximations of a rational: [a0], [a0; a1], ... as Fractions. */
export function convergents(value) {
  const terms = continuedFraction(value);
  return terms.map((_, i) => fromContinuedFraction(terms.slice(0, i + 1)));
}

/** The closest fraction to x whose denominator is at most maxDenominator. */
export function limitDenominator(value, maxDenominator) {
  const x = Fraction.from(value);
  const max = toBigInt(maxDenominator, '"maxDenominator"');
  if (max < 1n) throw new RangeError('Expected maxDenominator to be at least 1');
  if (x.denominator <= max) return x;
  const negative = x.numerator < 0n;
  let [n, d] = [abs(x.numerator), x.denominator];
  let [p0, q0, p1, q1] = [0n, 1n, 1n, 0n];
  for (;;) {
    const a = n / d;
    const q2 = q0 + a * q1;
    if (q2 > max) break;
    [p0, q0, p1, q1] = [p1, q1, p0 + a * p1, q2];
    [n, d] = [d, n - a * d];
  }
  const k = (max - q0) / q1;
  const bound1 = new Fraction(p0 + k * p1, q0 + k * q1);
  const bound2 = new Fraction(p1, q1);
  const target = x.abs();
  const best = bound2.sub(target).abs().compare(bound1.sub(target).abs()) <= 0 ? bound2 : bound1;
  return negative ? best.neg() : best;
}
