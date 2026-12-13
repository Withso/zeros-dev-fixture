// Number theory on exact integers. Every function accepts numbers (safe integers) or BigInts
// and returns BigInts, so results are never rounded: factorial(25) is 15511210043330985984000000n.
//
// Wrong JavaScript types and non-integers throw TypeError; values outside what a function
// supports (negative, too large for the algorithm, no inverse) throw NumberTheoryError, a CalcError.
//
// Primality and factoring work for n < 2^64: Miller-Rabin with the first twelve primes as
// witnesses is deterministic below 3.3e24, and Pollard's rho finds the factors.

import { NumberTheoryError } from './errors.mjs';

export const PRIME_LIMIT = 2n ** 64n; // isPrime / primeFactors / nextPrime accept n < PRIME_LIMIT
const FACTORIAL_LIMIT = 5000n;
const BINOMIAL_LIMIT = 10000n;
const FIBONACCI_LIMIT = 100000n;
const SIEVE_LIMIT = 1000000n;
const SMALL_PRIMES = [2n, 3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n, 29n, 31n, 37n];

function big(x, name = 'argument') {
  if (typeof x === 'bigint') return x;
  if (typeof x !== 'number') throw new TypeError(`${name} must be a number or a BigInt`);
  if (!Number.isInteger(x)) throw new TypeError(`${name} must be an integer`);
  if (!Number.isSafeInteger(x)) throw new NumberTheoryError(`${name} is too large for a number; pass a BigInt`);
  return BigInt(x);
}

function atLeast(x, min, name) {
  const n = big(x, name);
  if (n < min) throw new NumberTheoryError(`${name} must be at least ${min}, got ${n}`);
  return n;
}

function atMost(n, max, name) {
  if (n > max) throw new NumberTheoryError(`${name} must be at most ${max}, got ${n}`);
  return n;
}

const abs = (n) => (n < 0n ? -n : n);

function gcd2(a, b) {
  a = abs(a);
  b = abs(b);
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}

export function gcd(...values) {
  if (values.length === 0) throw new NumberTheoryError('gcd expects at least 1 argument');
  return abs(values.map((v, i) => big(v, `argument ${i + 1}`)).reduce(gcd2));
}

export function lcm(...values) {
  if (values.length === 0) throw new NumberTheoryError('lcm expects at least 1 argument');
  const result = values
    .map((v, i) => big(v, `argument ${i + 1}`))
    .reduce((a, b) => (a === 0n || b === 0n ? 0n : abs(a * b) / gcd2(a, b)));
  return abs(result);
}

export function factorial(n) {
  const limit = atMost(atLeast(n, 0n, 'n'), FACTORIAL_LIMIT, 'n');
  let result = 1n;
  for (let i = 2n; i <= limit; i++) result *= i;
  return result;
}

export function binomial(n, k) {
  const top = atMost(atLeast(n, 0n, 'n'), BINOMIAL_LIMIT, 'n');
  const choose = big(k, 'k');
  if (choose < 0n || choose > top) return 0n;
  const m = choose < top - choose ? choose : top - choose;
  let result = 1n;
  for (let i = 1n; i <= m; i++) result = (result * (top - m + i)) / i;
  return result;
}

// F(0) = 0, F(1) = 1, by fast doubling.
export function fibonacci(n) {
  const index = atMost(atLeast(n, 0n, 'n'), FIBONACCI_LIMIT, 'n');
  const pair = (k) => {
    if (k === 0n) return [0n, 1n];
    const [a, b] = pair(k >> 1n);
    const c = a * (2n * b - a);
    const d = a * a + b * b;
    return k & 1n ? [d, c + d] : [c, d];
  };
  return pair(index)[0];
}

export function modPow(base, exponent, modulus) {
  let b = big(base, 'base');
  let e = atLeast(exponent, 0n, 'exponent');
  const m = atLeast(modulus, 1n, 'modulus');
  b = ((b % m) + m) % m;
  let result = 1n % m;
  while (e > 0n) {
    if (e & 1n) result = (result * b) % m;
    b = (b * b) % m;
    e >>= 1n;
  }
  return result;
}

// The x in [0, modulus) with a * x = 1 (mod modulus).
export function modInverse(a, modulus) {
  const m = atLeast(modulus, 1n, 'modulus');
  const value = ((big(a, 'a') % m) + m) % m;
  let [r0, r1] = [m, value];
  let [t0, t1] = [0n, 1n];
  while (r1 !== 0n) {
    const q = r0 / r1;
    [r0, r1] = [r1, r0 - q * r1];
    [t0, t1] = [t1, t0 - q * t1];
  }
  if (r0 !== 1n) throw new NumberTheoryError(`${value} has no inverse modulo ${m}`);
  return ((t0 % m) + m) % m;
}

function primeArgument(n) {
  return atMost(atLeast(n, 0n, 'n'), PRIME_LIMIT - 1n, 'n');
}

function millerRabin(n) {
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
  witness: for (const a of SMALL_PRIMES) {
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

export function isPrime(n) {
  return millerRabin(primeArgument(n));
}

// The smallest prime greater than n (n >= -1); the result must stay below 2^64.
export function nextPrime(n) {
  let candidate = atLeast(n, -1n, 'n') + 1n;
  if (candidate <= 2n) return 2n;
  if ((candidate & 1n) === 0n) candidate++;
  for (; candidate < PRIME_LIMIT; candidate += 2n) {
    if (millerRabin(candidate)) return candidate;
  }
  throw new NumberTheoryError('the next prime is beyond 2^64');
}

// A non-trivial divisor of the odd composite n, by Pollard's rho.
function rho(n) {
  for (let c = 1n; ; c++) {
    let x = 2n;
    let y = 2n;
    let d = 1n;
    while (d === 1n) {
      x = (x * x + c) % n;
      y = (y * y + c) % n;
      y = (y * y + c) % n;
      d = gcd2(x - y, n);
    }
    if (d !== n) return d;
  }
}

function collectFactors(n, into) {
  if (n === 1n) return;
  if (millerRabin(n)) {
    into.push(n);
    return;
  }
  const d = rho(n);
  collectFactors(d, into);
  collectFactors(n / d, into);
}

// Prime factorization as [{ prime, exponent }] in increasing order of prime; 1 has none.
export function primeFactors(n) {
  let rest = atLeast(primeArgument(n), 1n, 'n');
  const found = [];
  for (let p = 2n; p < 1000n && p * p <= rest; p += p === 2n ? 1n : 2n) {
    while (rest % p === 0n) {
      found.push(p);
      rest /= p;
    }
  }
  collectFactors(rest, found);
  found.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const result = [];
  for (const p of found) {
    const last = result.at(-1);
    if (last && last.prime === p) last.exponent++;
    else result.push({ prime: p, exponent: 1 });
  }
  return result;
}

// Euler's totient: how many of 1..n are coprime to n.
export function eulerPhi(n) {
  const value = atLeast(primeArgument(n), 1n, 'n');
  return primeFactors(value).reduce((phi, { prime }) => (phi / prime) * (prime - 1n), value);
}

// Every prime <= n (n at most 1,000,000), by the sieve of Eratosthenes.
export function primesUpTo(n) {
  const limit = Number(atMost(atLeast(n, 0n, 'n'), SIEVE_LIMIT, 'n'));
  const composite = new Uint8Array(limit + 1);
  const primes = [];
  for (let i = 2; i <= limit; i++) {
    if (composite[i]) continue;
    primes.push(BigInt(i));
    for (let j = i * i; j <= limit; j += i) composite[j] = 1;
  }
  return primes;
}
