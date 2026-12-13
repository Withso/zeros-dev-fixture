// Number theory on arbitrary-size integers (BigInt).
//
//   gcd, lcm, extendedGcd, modPow, modInverse
//   isPrime, nextPrime, primesUpTo, factorize, totient, divisors
//   factorial, binomial, fibonacci, isqrt, formatFactorization
//
// Arguments may be BigInts, safe-integer numbers or integer strings ("12345678901234567890");
// results are BigInts. Wrong types throw TypeError; non-integers, out-of-range
// values and impossible requests (no modular inverse, too large to compute)
// throw RangeError.

const abs = (n) => (n < 0n ? -n : n);

export function toBigInt(value, name = 'value') {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number') {
    if (!Number.isInteger(value)) throw new RangeError(`${name} must be an integer`);
    if (!Number.isSafeInteger(value)) {
      throw new RangeError(`${name} is too large for a number; pass a BigInt or a string`);
    }
    return BigInt(value);
  }
  if (typeof value === 'string') {
    if (!/^\s*[+-]?\d+\s*$/.test(value)) throw new RangeError(`${name} must be an integer, got "${value}"`);
    return BigInt(value.trim());
  }
  throw new TypeError(`${name} must be a BigInt, an integer number or an integer string`);
}

// Floor of the square root of a non-negative integer.
export function isqrt(value) {
  const n = toBigInt(value, 'n');
  if (n < 0n) throw new RangeError('n must not be negative');
  if (n < 2n) return n;
  let x = 1n << BigInt((n.toString(2).length + 1) >> 1);
  for (;;) {
    const y = (x + n / x) >> 1n;
    if (y >= x) return x;
    x = y;
  }
}

// ------------------------------------------------------------ gcd and friends

function gcdPair(a, b) {
  a = abs(a);
  b = abs(b);
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}

export function gcd(...values) {
  if (values.length === 0) throw new TypeError('gcd needs at least one argument');
  return values.map((v) => toBigInt(v, 'argument')).reduce(gcdPair);
}

export function lcm(...values) {
  if (values.length === 0) throw new TypeError('lcm needs at least one argument');
  return values
    .map((v) => abs(toBigInt(v, 'argument')))
    .reduce((a, b) => (a === 0n || b === 0n ? 0n : (a / gcdPair(a, b)) * b));
}

// Returns { g, x, y } with a*x + b*y = g = gcd(a, b) >= 0.
export function extendedGcd(a, b) {
  let [r0, r1] = [toBigInt(a, 'a'), toBigInt(b, 'b')];
  let [x0, x1, y0, y1] = [1n, 0n, 0n, 1n];
  while (r1 !== 0n) {
    const q = r0 / r1;
    [r0, r1] = [r1, r0 - q * r1];
    [x0, x1] = [x1, x0 - q * x1];
    [y0, y1] = [y1, y0 - q * y1];
  }
  return r0 < 0n ? { g: -r0, x: -x0, y: -y0 } : { g: r0, x: x0, y: y0 };
}

export function modInverse(a, m) {
  const mod = toBigInt(m, 'modulus');
  if (mod < 1n) throw new RangeError('modulus must be positive');
  const { g, x } = extendedGcd(((toBigInt(a, 'a') % mod) + mod) % mod, mod);
  if (g !== 1n && mod !== 1n) throw new RangeError(`${a} has no inverse modulo ${m}`);
  return ((x % mod) + mod) % mod;
}

// base^exponent mod m; a negative exponent uses the modular inverse.
export function modPow(base, exponent, m) {
  const mod = toBigInt(m, 'modulus');
  if (mod < 1n) throw new RangeError('modulus must be positive');
  let e = toBigInt(exponent, 'exponent');
  let b = ((toBigInt(base, 'base') % mod) + mod) % mod;
  if (e < 0n) {
    b = modInverse(b, mod);
    e = -e;
  }
  let result = 1n % mod;
  while (e > 0n) {
    if (e & 1n) result = (result * b) % mod;
    b = (b * b) % mod;
    e >>= 1n;
  }
  return result;
}

// --------------------------------------------------------------------- primes

const WITNESSES = [2n, 3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n, 29n, 31n, 37n, 41n];

// Miller-Rabin with the first 13 primes as bases: exact for every n below
// 3.3 * 10^24, and a strong probable-prime test beyond that.
export function isPrime(value) {
  const n = toBigInt(value, 'n');
  if (n < 2n) return false;
  for (const p of WITNESSES) {
    if (n === p) return true;
    if (n % p === 0n) return false;
  }
  let d = n - 1n;
  let s = 0;
  while ((d & 1n) === 0n) {
    d >>= 1n;
    s++;
  }
  witness: for (const a of WITNESSES) {
    let x = modPow(a, d, n);
    if (x === 1n || x === n - 1n) continue;
    for (let i = 1; i < s; i++) {
      x = (x * x) % n;
      if (x === n - 1n) continue witness;
    }
    return false;
  }
  return true;
}

// The smallest prime strictly greater than n.
export function nextPrime(value) {
  let n = toBigInt(value, 'n');
  if (n < 2n) return 2n;
  n = n % 2n === 0n ? n + 1n : n + 2n;
  while (!isPrime(n)) n += 2n;
  return n;
}

const SIEVE_LIMIT = 10_000_000;

// All primes <= limit (sieve of Eratosthenes), limit at most 10,000,000.
export function primesUpTo(limit) {
  const n = Number(toBigInt(limit, 'limit'));
  if (n > SIEVE_LIMIT) throw new RangeError(`limit must be at most ${SIEVE_LIMIT}`);
  if (n < 2) return [];
  const composite = new Uint8Array(n + 1);
  const primes = [];
  for (let i = 2; i <= n; i++) {
    if (composite[i]) continue;
    primes.push(BigInt(i));
    for (let j = i * i; j <= n; j += i) composite[j] = 1;
  }
  return primes;
}

// ------------------------------------------------------------- factorization

const SMALL_PRIMES = primesUpTo(1000);
const DEFAULT_RHO_STEPS = 300_000;

// A non-trivial factor of the odd composite n (Pollard's rho); about sqrt(p)
// steps are needed to find a prime factor p.
function rho(n, maxSteps) {
  let steps = 0;
  for (let c = 1n; c < 50n; c++) {
    let x = 2n;
    let y = 2n;
    let d = 1n;
    while (d === 1n) {
      x = (x * x + c) % n;
      y = (y * y + c) % n;
      y = (y * y + c) % n;
      d = gcdPair(x - y, n);
      if (++steps > maxSteps) throw new RangeError(`${n} is too hard to factor`);
    }
    if (d !== n) return d;
  }
  throw new RangeError(`${n} is too hard to factor`);
}

// Prime factorization of n >= 1 as [[prime, exponent], ...] in ascending order.
// Small factors are found by trial division and the rest by Pollard's rho, which
// handles prime factors up to roughly 10^10 within the default `maxSteps` (300,000);
// beyond that it throws RangeError instead of running for minutes.
export function factorize(value, { maxSteps = DEFAULT_RHO_STEPS } = {}) {
  let n = toBigInt(value, 'n');
  if (n < 1n) throw new RangeError('n must be at least 1');
  const counts = new Map();
  const add = (p, e = 1) => counts.set(p, (counts.get(p) ?? 0) + e);

  for (const p of SMALL_PRIMES) {
    if (p * p > n) break;
    while (n % p === 0n) {
      add(p);
      n /= p;
    }
  }
  const split = (m) => {
    if (m === 1n) return;
    if (isPrime(m)) return add(m);
    const root = isqrt(m);
    if (root * root === m) {
      split(root);
      return split(root);
    }
    const d = rho(m, maxSteps);
    split(d);
    return split(m / d);
  };
  split(n);
  return [...counts].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

// Euler's totient: how many integers in 1..n are coprime to n.
export function totient(value) {
  return factorize(value).reduce((phi, [p]) => (phi / p) * (p - 1n), toBigInt(value, 'n'));
}

// All positive divisors of n, ascending.
export function divisors(value) {
  let result = [1n];
  for (const [p, e] of factorize(value)) {
    const next = [];
    let power = 1n;
    for (let i = 0; i <= e; i++) {
      for (const d of result) next.push(d * power);
      power *= p;
    }
    result = next;
  }
  return result.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

// "360 = 2^3 * 3^2 * 5", "97 is prime", "1 = 1".
export function formatFactorization(value) {
  const n = toBigInt(value, 'n');
  const factors = factorize(n);
  if (n === 1n) return '1 = 1';
  if (factors.length === 1 && factors[0][1] === 1) return `${n} is prime`;
  return `${n} = ${factors.map(([p, e]) => (e === 1 ? `${p}` : `${p}^${e}`)).join(' * ')}`;
}

// ------------------------------------------------------------- combinatorics

const MAX_FACTORIAL = 20_000;
const MAX_FIBONACCI = 1_000_000;

export function factorial(value) {
  const n = toBigInt(value, 'n');
  if (n < 0n) throw new RangeError('n must not be negative');
  if (n > BigInt(MAX_FACTORIAL)) throw new RangeError(`n must be at most ${MAX_FACTORIAL}`);
  let result = 1n;
  for (let i = 2n; i <= n; i++) result *= i;
  return result;
}

// n choose k (0 when k > n).
export function binomial(nValue, kValue) {
  const n = toBigInt(nValue, 'n');
  let k = toBigInt(kValue, 'k');
  if (n < 0n || k < 0n) throw new RangeError('n and k must not be negative');
  if (k > n) return 0n;
  if (k > n - k) k = n - k;
  if (k > BigInt(MAX_FACTORIAL)) throw new RangeError(`min(k, n - k) must be at most ${MAX_FACTORIAL}`);
  let result = 1n;
  for (let i = 1n; i <= k; i++) result = (result * (n - k + i)) / i;
  return result;
}

// The n-th Fibonacci number (fast doubling): F0 = 0, F1 = 1.
export function fibonacci(value) {
  const n = toBigInt(value, 'n');
  if (n < 0n) throw new RangeError('n must not be negative');
  if (n > BigInt(MAX_FIBONACCI)) throw new RangeError(`n must be at most ${MAX_FIBONACCI}`);
  const go = (k) => {
    if (k === 0n) return [0n, 1n];
    const [a, b] = go(k >> 1n);
    const c = a * (2n * b - a);
    const d = a * a + b * b;
    return k & 1n ? [d, c + d] : [c, d];
  };
  return go(n)[0];
}
