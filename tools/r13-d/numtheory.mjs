// Number theory on BigInt: primes, factoring and modular arithmetic.
//
//   isPrime(2n ** 61n - 1n)             -> true
//   factorize(360)                      -> [{ prime: 2n, exponent: 3 }, { prime: 3n, exponent: 2 }, { prime: 5n, exponent: 1 }]
//   nextPrime(100)                      -> 101n
//   primesBetween(10, 30)               -> [11n, 13n, 17n, 19n, 23n, 29n]
//   totient(36)                         -> 12n,   divisors(12) -> [1n, 2n, 3n, 4n, 6n, 12n]
//   modPow(4, 13, 497)                  -> 445n,  modInverse(3, 11) -> 4n
//   crt([2, 3, 2], [3, 5, 7])           -> { remainder: 23n, modulus: 105n }
//
// Every function takes a number, BigInt or Rational that is a whole number and returns
// BigInts, so there is no rounding at any size. Problems throw a CalcError.

import { Rational, gcd } from "./rational.mjs";
import { CalcError } from "./errors.mjs";

export const MAX_SIEVE_END = 10n ** 12n;
export const MAX_SIEVE_WIDTH = 10_000_000n;

// Converts a whole number (a number, BigInt or Rational) to a BigInt; anything else throws.
export function toBigInt(value, what = "value") {
  if (typeof value === "bigint") return value;
  if (value instanceof Rational) {
    if (value.den === 1n) return value.num;
    throw new CalcError(`${what} must be an integer but got ${value}`);
  }
  if (typeof value === "number") {
    if (Number.isInteger(value)) return BigInt(value);
    throw new CalcError(`${what} must be an integer but got ${value}`);
  }
  throw new TypeError(`${what} must be a number, BigInt or Rational`);
}

const big = toBigInt;
const abs = (n) => (n < 0n ? -n : n);
const mod = (a, m) => ((a % m) + m) % m;

export function isqrt(n) {
  if (n < 2n) return n;
  let x = 1n << BigInt((n.toString(2).length + 1) >> 1); // at least sqrt(n)
  for (;;) {
    const y = (x + n / x) >> 1n;
    if (y >= x) return x;
    x = y;
  }
}

// ---- modular arithmetic

// Greatest common divisor g of a and b with a*x + b*y = g, as { gcd, x, y } (gcd >= 0).
export function extendedGcd(a, b) {
  a = big(a, "a");
  b = big(b, "b");
  let [r0, r1, x0, x1, y0, y1] = [a, b, 1n, 0n, 0n, 1n];
  while (r1 !== 0n) {
    const q = r0 / r1;
    [r0, r1] = [r1, r0 - q * r1];
    [x0, x1] = [x1, x0 - q * x1];
    [y0, y1] = [y1, y0 - q * y1];
  }
  return r0 < 0n ? { gcd: -r0, x: -x0, y: -y0 } : { gcd: r0, x: x0, y: y0 };
}

// The x in [0, m) with a*x = 1 (mod m); throws when gcd(a, m) is not 1.
export function modInverse(a, m) {
  a = big(a, "a");
  m = big(m, "modulus");
  if (m < 1n) throw new CalcError(`modulus must be positive but got ${m}`);
  const { gcd: g, x } = extendedGcd(mod(a, m), m);
  if (g !== 1n && m !== 1n) throw new CalcError(`${a} has no inverse modulo ${m} (gcd is ${g})`);
  return mod(x, m);
}

// base^exponent mod m in [0, m), by repeated squaring. A negative exponent uses the inverse.
export function modPow(base, exponent, m) {
  base = big(base, "base");
  exponent = big(exponent, "exponent");
  m = big(m, "modulus");
  if (m < 1n) throw new CalcError(`modulus must be positive but got ${m}`);
  if (exponent < 0n) {
    base = modInverse(base, m);
    exponent = -exponent;
  }
  let result = 1n % m;
  base = mod(base, m);
  while (exponent > 0n) {
    if (exponent & 1n) result = (result * base) % m;
    base = (base * base) % m;
    exponent >>= 1n;
  }
  return result;
}

// Solves x = r_i (mod m_i) for all i. Returns { remainder, modulus } with modulus the lcm of
// the moduli; throws when the system has no solution. Moduli need not be coprime.
export function crt(remainders, moduli) {
  if (!Array.isArray(remainders) || !Array.isArray(moduli)) throw new TypeError("expected two arrays");
  if (remainders.length !== moduli.length) throw new CalcError("crt needs one modulus per remainder");
  if (remainders.length === 0) throw new CalcError("crt needs at least one congruence");
  let r = 0n;
  let m = 1n;
  remainders.forEach((value, i) => {
    const mi = big(moduli[i], "modulus");
    if (mi < 1n) throw new CalcError(`modulus must be positive but got ${mi}`);
    const ri = mod(big(value, "remainder"), mi);
    const { gcd: g, x } = extendedGcd(m, mi);
    if ((ri - r) % g !== 0n) throw new CalcError(`No solution: ${ri} mod ${mi} conflicts with ${r} mod ${m}`);
    const lcm = (m / g) * mi;
    r = mod(r + m * ((((ri - r) / g) * x) % (mi / g)), lcm);
    m = lcm;
  });
  return { remainder: r, modulus: m };
}

// ---- primes

const SMALL_PRIMES = [2n, 3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n, 29n, 31n, 37n, 41n, 43n, 47n, 53n, 59n, 61n, 67n, 71n];

// Strong probable-prime test to base a, for odd n > 2 with n - 1 = d * 2^s.
function strongProbablePrime(n, d, s, a) {
  let x = modPow(a, d, n);
  if (x === 1n || x === n - 1n) return true;
  for (let i = 1; i < s; i++) {
    x = (x * x) % n;
    if (x === n - 1n) return true;
  }
  return false;
}

// Miller-Rabin with the first 13 prime bases (2 to 41), which is a proof below 3.3 * 10^24;
// larger numbers are also tested to 7 more bases, so a wrong "true" is not a realistic risk.
export function isPrime(value) {
  const n = big(value, "n");
  if (n < 2n) return false;
  for (const p of SMALL_PRIMES) {
    if (n === p) return true;
    if (n % p === 0n) return false;
  }
  if (n < 5329n) return true; // 73 * 73 is the first composite with no prime factor up to 71
  let d = n - 1n;
  let s = 0;
  while ((d & 1n) === 0n) {
    d >>= 1n;
    s++;
  }
  const bases = n < 3_317_044_064_679_887_385_961_981n ? SMALL_PRIMES.slice(0, 13) : SMALL_PRIMES;
  return bases.every((a) => strongProbablePrime(n, d, s, a));
}

function rho(n) {
  for (let c = 1n; ; c++) {
    let x = 2n;
    let y = 2n;
    let d = 1n;
    while (d === 1n) {
      x = (x * x + c) % n;
      y = (y * y + c) % n;
      y = (y * y + c) % n;
      d = gcd(abs(x - y), n);
    }
    if (d !== n) return d;
  }
}

function splitFactors(n, into) {
  if (n === 1n) return;
  if (isPrime(n)) {
    into.push(n);
    return;
  }
  const root = isqrt(n);
  if (root * root === n) {
    splitFactors(root, into);
    splitFactors(root, into);
    return;
  }
  const d = rho(n);
  splitFactors(d, into);
  splitFactors(n / d, into);
}

// The prime factorization of n >= 1 as [{ prime, exponent }] in increasing prime order
// (empty for 1). `prime` is a BigInt and `exponent` a number. Uses trial division for small
// factors and Pollard's rho for the rest, so 18-digit semiprimes are quick.
export function factorize(value) {
  let n = big(value, "n");
  if (n < 1n) throw new CalcError(`factorize expects a positive integer but got ${n}`);
  const primes = [];
  for (let p = 2n; p < 1000n && p * p <= n; p += p === 2n ? 1n : 2n) {
    while (n % p === 0n) {
      primes.push(p);
      n /= p;
    }
  }
  splitFactors(n, primes);
  primes.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const result = [];
  for (const p of primes) {
    if (result.length > 0 && result.at(-1).prime === p) result.at(-1).exponent++;
    else result.push({ prime: p, exponent: 1 });
  }
  return result;
}

// Writes a factorization as "2^3 * 3^2 * 5" ("1" for the empty one).
export function formatFactors(factors) {
  if (factors.length === 0) return "1";
  return factors.map(({ prime, exponent }) => (exponent > 1 ? `${prime}^${exponent}` : `${prime}`)).join(" * ");
}

// The smallest prime greater than n.
export function nextPrime(value) {
  let n = big(value, "n");
  if (n < 2n) return 2n;
  n = n % 2n === 0n ? n + 1n : n + 2n;
  while (!isPrime(n)) n += 2n;
  return n;
}

// The largest prime smaller than n; throws for n <= 2.
export function previousPrime(value) {
  let n = big(value, "n");
  if (n <= 2n) throw new CalcError(`There is no prime below ${n}`);
  if (n === 3n) return 2n;
  n = n % 2n === 0n ? n - 1n : n - 2n;
  while (!isPrime(n)) n -= 2n;
  return n;
}

// All primes p with from <= p <= to, by a segmented sieve. `to` may be up to 10^12 and the
// range at most 10^7 wide.
export function primesBetween(from, to) {
  let a = big(from, "from");
  const b = big(to, "to");
  if (a < 2n) a = 2n;
  if (b < a) return [];
  if (b > MAX_SIEVE_END) throw new CalcError(`The upper bound ${b} is above ${MAX_SIEVE_END}`);
  if (b - a >= MAX_SIEVE_WIDTH) throw new CalcError(`The range is wider than ${MAX_SIEVE_WIDTH}`);
  const lo = Number(a);
  const hi = Number(b);
  const limit = Math.floor(Math.sqrt(hi));
  const small = new Uint8Array(limit + 1);
  const composite = new Uint8Array(hi - lo + 1);
  for (let i = 2; i <= limit; i++) {
    if (small[i]) continue;
    for (let j = i * i; j <= limit; j += i) small[j] = 1;
    for (let j = Math.max(i * i, Math.ceil(lo / i) * i); j <= hi; j += i) composite[j - lo] = 1;
  }
  const primes = [];
  for (let i = 0; i <= hi - lo; i++) if (!composite[i]) primes.push(BigInt(lo + i));
  return primes;
}

// All primes up to and including n.
export function primesUpTo(n) {
  return primesBetween(2n, big(n, "n"));
}

// ---- arithmetic functions

// Euler's totient: how many of 1..n are coprime to n.
export function totient(value) {
  const n = big(value, "n");
  if (n < 1n) throw new CalcError(`totient expects a positive integer but got ${n}`);
  let result = n;
  for (const { prime } of factorize(n)) result = (result / prime) * (prime - 1n);
  return result;
}

// The positive divisors of n in increasing order.
export function divisors(value) {
  const n = big(value, "n");
  if (n < 1n) throw new CalcError(`divisors expects a positive integer but got ${n}`);
  let list = [1n];
  for (const { prime, exponent } of factorize(n)) {
    const next = [];
    for (const d of list) for (let e = 0, f = 1n; e <= exponent; e++, f *= prime) next.push(d * f);
    list = next;
  }
  return list.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}
