import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { numtheory } from './calc.mjs';

const {
  toBigInt, isqrt, gcd, lcm, extendedGcd, modInverse, modPow, isPrime, nextPrime, primesUpTo,
  factorize, totient, divisors, formatFactorization, factorial, binomial, fibonacci,
} = numtheory;

const shape = (factors) => factors.map(([p, e]) => `${p}^${e}`).join(' ');

// Deterministic pseudo-random integers.
function* randoms(seed, max) {
  let state = seed;
  for (;;) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    yield 2 + Math.floor((state / 2 ** 32) * (max - 2));
  }
}

// --------------------------------------------------------------- conversion

test('toBigInt accepts BigInts, safe integers and integer strings', () => {
  assert.equal(toBigInt(5n), 5n);
  assert.equal(toBigInt(-7), -7n);
  assert.equal(toBigInt(' 42 '), 42n);
  assert.equal(toBigInt('123456789012345678901234567890'), 123456789012345678901234567890n);
  assert.equal(toBigInt('+9'), 9n);
});

test('toBigInt rejects other values', () => {
  assert.throws(() => toBigInt(1.5), RangeError);
  assert.throws(() => toBigInt(2 ** 60), /too large for a number/);
  assert.throws(() => toBigInt(NaN), RangeError);
  assert.throws(() => toBigInt('1.5'), RangeError);
  assert.throws(() => toBigInt('abc'), /must be an integer, got "abc"/);
  assert.throws(() => toBigInt(''), RangeError);
  for (const bad of [null, undefined, {}, [1], true]) assert.throws(() => toBigInt(bad), TypeError);
  assert.throws(() => toBigInt(1.5, 'depth'), /depth must be an integer/);
});

test('isqrt is the floor of the square root', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 15, 16, 17, 99, 100].map((n) => isqrt(n)), [0n, 1n, 1n, 1n, 2n, 3n, 4n, 4n, 9n, 10n]);
  assert.equal(isqrt(10n ** 40n), 10n ** 20n);
  assert.equal(isqrt(10n ** 40n - 1n), 10n ** 20n - 1n);
  assert.throws(() => isqrt(-1), RangeError);
});

// ------------------------------------------------------ gcd, lcm and friends

test('gcd and lcm', () => {
  assert.equal(gcd(48, 18), 6n);
  assert.equal(gcd(84, 126, 210), 42n);
  assert.equal(gcd(-12, 18), 6n);
  assert.equal(gcd(0, 5), 5n);
  assert.equal(gcd(0, 0), 0n);
  assert.equal(gcd(7), 7n);
  assert.equal(gcd('600851475143', 6857), 6857n);
  assert.equal(lcm(4, 6), 12n);
  assert.equal(lcm(4, 6, 10), 60n);
  assert.equal(lcm(0, 5), 0n);
  assert.equal(lcm(-4, 6), 12n);
  assert.equal(lcm(10n ** 20n, 10n ** 19n + 1n), 10n ** 20n * (10n ** 19n + 1n));
  assert.throws(() => gcd(), TypeError);
  assert.throws(() => lcm(), TypeError);
  assert.throws(() => gcd(1, 'x'), RangeError);
});

test('extendedGcd returns Bezout coefficients', () => {
  for (const [a, b] of [[240, 46], [46, 240], [17, 5], [0, 9], [9, 0], [-12, 18], [12, -18], [1000000007, 998244353]]) {
    const { g, x, y } = extendedGcd(a, b);
    assert.equal(BigInt(a) * x + BigInt(b) * y, g, `${a}, ${b}`);
    assert.equal(g, gcd(a, b));
    assert.ok(g >= 0n);
  }
});

test('modInverse', () => {
  assert.equal(modInverse(3, 11), 4n);
  assert.equal(modInverse(10, 17), 12n);
  assert.equal(modInverse(-3, 11), 7n);
  assert.equal(modInverse(5, 1), 0n);
  assert.throws(() => modInverse(2, 4), /has no inverse modulo/);
  assert.throws(() => modInverse(0, 7), RangeError);
  assert.throws(() => modInverse(3, 0), /modulus must be positive/);
  for (const a of [1, 2, 3, 100, 12345]) assert.equal((BigInt(a) * modInverse(a, 1000003)) % 1000003n, 1n);
});

test('modPow', () => {
  assert.equal(modPow(4, 13, 497), 445n);
  assert.equal(modPow(5, 0, 13), 1n);
  assert.equal(modPow(5, 3, 1), 0n);
  assert.equal(modPow(-2, 3, 7), 6n);
  assert.equal(modPow(2, -1, 7), 4n);
  assert.equal(modPow(2n, 10n ** 30n, 1000000007n), modPow(2n, 10n ** 30n % 1000000006n, 1000000007n)); // Fermat
  assert.throws(() => modPow(2, 3, 0), RangeError);
  assert.throws(() => modPow(2, -1, 4), /has no inverse/);
});

// ------------------------------------------------------------------- primes

test('isPrime agrees with a sieve', () => {
  const primes = new Set(primesUpTo(5000));
  for (let n = -5; n <= 5000; n++) assert.equal(isPrime(n), primes.has(BigInt(n)), String(n));
});

test('isPrime rejects Carmichael numbers and strong pseudoprimes', () => {
  for (const n of [561, 1105, 1729, 2465, 41041, 825265, 2047, 3277, 4033, 3215031751n, 318665857834031151167461n]) {
    assert.equal(isPrime(n), false, String(n));
  }
});

test('isPrime handles very large numbers', () => {
  assert.equal(isPrime(2n ** 61n - 1n), true);
  assert.equal(isPrime(2n ** 89n - 1n), true);
  assert.equal(isPrime(2n ** 127n - 1n), true);
  assert.equal(isPrime(2n ** 67n - 1n), false); // 193707721 * 761838257287
  assert.equal(isPrime(2n ** 64n + 1n), false);
  assert.equal(isPrime(10n ** 18n + 3n), true);
  assert.equal(isPrime('1000000000000000000000000000057'), true);
});

test('nextPrime', () => {
  assert.equal(nextPrime(-5), 2n);
  assert.equal(nextPrime(0), 2n);
  assert.equal(nextPrime(2), 3n);
  assert.equal(nextPrime(14), 17n);
  assert.equal(nextPrime(17), 19n);
  assert.equal(nextPrime(10n ** 18n), 10n ** 18n + 3n);
});

test('primesUpTo and the prime counting function', () => {
  assert.deepEqual(primesUpTo(30), [2n, 3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n, 29n]);
  assert.deepEqual(primesUpTo(2), [2n]);
  assert.deepEqual(primesUpTo(1), []);
  assert.deepEqual(primesUpTo(-10), []);
  assert.equal(primesUpTo(10_000).length, 1229);
  assert.equal(primesUpTo(100_000).length, 9592);
  assert.throws(() => primesUpTo(10_000_001), /at most 10000000/);
});

// ------------------------------------------------------------ factorization

test('factorize small numbers', () => {
  assert.deepEqual(factorize(1), []);
  assert.equal(shape(factorize(2)), '2^1');
  assert.equal(shape(factorize(360)), '2^3 3^2 5^1');
  assert.equal(shape(factorize(97)), '97^1');
  assert.equal(shape(factorize(10n ** 12n)), '2^12 5^12');
  assert.equal(shape(factorize(1024)), '2^10');
});

test('factorize numbers with large prime factors', () => {
  assert.equal(shape(factorize(600851475143n)), '71^1 839^1 1471^1 6857^1');
  assert.equal(shape(factorize(2n ** 64n + 1n)), '274177^1 67280421310721^1');
  assert.equal(shape(factorize(1000003n * 1000033n)), '1000003^1 1000033^1');
  assert.equal(shape(factorize(2n ** 61n - 1n)), `${2n ** 61n - 1n}^1`);
  assert.equal(shape(factorize('1000000016000000063')), '1000000007^1 1000000009^1'); // (10^9+7)(10^9+9)
});

test('factorize handles squares and higher powers of large primes', () => {
  assert.equal(shape(factorize(10007n ** 2n)), '10007^2');
  assert.equal(shape(factorize(1000003n ** 3n)), '1000003^3');
  assert.equal(shape(factorize((10n ** 9n + 7n) ** 2n)), `${10n ** 9n + 7n}^2`);
  assert.equal(shape(factorize(12n * 1000003n ** 2n)), '2^2 3^1 1000003^2');
});

test('factorize: factors multiply back to n and are prime (random numbers)', () => {
  const source = randoms(99, 2 ** 40);
  for (let i = 0; i < 150; i++) {
    const n = BigInt(source.next().value);
    const factors = factorize(n);
    assert.equal(factors.reduce((product, [p, e]) => product * p ** BigInt(e), 1n), n, String(n));
    for (const [p] of factors) assert.ok(isPrime(p), `${p} (factor of ${n})`);
    assert.deepEqual(factors.map(([p]) => p), [...factors.map(([p]) => p)].sort((a, b) => (a < b ? -1 : 1)));
  }
});

test('factorize rejects bad input and gives up on very hard numbers', () => {
  assert.throws(() => factorize(0), /n must be at least 1/);
  assert.throws(() => factorize(-12), RangeError);
  assert.throws(() => factorize(2.5), RangeError);
  assert.throws(() => factorize(null), TypeError);
  assert.throws(() => factorize(2n ** 128n + 1n, { maxSteps: 2000 }), /too hard to factor/);
});

test('totient and divisors', () => {
  assert.equal(totient(1), 1n);
  assert.equal(totient(36), 12n);
  assert.equal(totient(97), 96n);
  assert.equal(totient(10n ** 12n), 4n * 10n ** 11n);
  assert.deepEqual(divisors(36), [1n, 2n, 3n, 4n, 6n, 9n, 12n, 18n, 36n]);
  assert.deepEqual(divisors(1), [1n]);
  assert.deepEqual(divisors(97), [1n, 97n]);
  assert.equal(divisors(720720).length, 240);
  for (const d of divisors(5040)) assert.equal(5040n % d, 0n);
  const sum = (list) => list.reduce((a, b) => a + b, 0n);
  assert.equal(sum(divisors(28)), 56n); // 28 is a perfect number
});

test('formatFactorization', () => {
  assert.equal(formatFactorization(360), '360 = 2^3 * 3^2 * 5');
  assert.equal(formatFactorization(97), '97 is prime');
  assert.equal(formatFactorization(1), '1 = 1');
  assert.equal(formatFactorization('600851475143'), '600851475143 = 71 * 839 * 1471 * 6857');
  assert.throws(() => formatFactorization(0), RangeError);
});

// ------------------------------------------------------------ combinatorics

test('factorial', () => {
  assert.equal(factorial(0), 1n);
  assert.equal(factorial(1), 1n);
  assert.equal(factorial(5), 120n);
  assert.equal(factorial(20), 2432902008176640000n);
  assert.equal(factorial(25), 15511210043330985984000000n);
  assert.equal(factorial(1000).toString().length, 2568);
  assert.throws(() => factorial(-1), RangeError);
  assert.throws(() => factorial(20_001), /at most 20000/);
});

test('binomial', () => {
  assert.equal(binomial(52, 5), 2598960n);
  assert.equal(binomial(10, 0), 1n);
  assert.equal(binomial(10, 10), 1n);
  assert.equal(binomial(5, 7), 0n);
  assert.equal(binomial(100, 50), 100891344545564193334812497256n);
  for (const [n, k] of [[20, 7], [33, 16], [60, 1]]) assert.equal(binomial(n, k), binomial(n, n - k));
  assert.equal(binomial(10, 3), binomial(9, 2) + binomial(9, 3)); // Pascal's rule
  assert.throws(() => binomial(-1, 0), RangeError);
  assert.throws(() => binomial(5, -1), RangeError);
});

test('fibonacci', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 10].map((n) => fibonacci(n)), [0n, 1n, 1n, 2n, 3n, 5n, 55n]);
  assert.equal(fibonacci(100), 354224848179261915075n);
  assert.equal(fibonacci(1000).toString().length, 209);
  assert.equal(fibonacci(90) + fibonacci(91), fibonacci(92));
  assert.equal(gcd(fibonacci(60), fibonacci(45)), fibonacci(15)); // gcd(F(m), F(n)) = F(gcd(m, n))
  assert.throws(() => fibonacci(-1), RangeError);
  assert.throws(() => fibonacci(1_000_001), /at most 1000000/);
});

// ----------------------------------------------------------------------- REPL

const REPL = fileURLToPath(new URL('./repl.mjs', import.meta.url));
const runRepl = (...input) => {
  const r = spawnSync(process.execPath, [REPL], { input: `${input.join('\n')}\n`, encoding: 'utf8', timeout: 20_000 });
  return { code: r.status, out: r.stdout.split('\n').filter(Boolean), err: r.stderr.split('\n').filter(Boolean) };
};

test('REPL :factor, :gcd and :lcm', () => {
  const { code, out, err } = runRepl(
    ':factor 360', ':factor 97', ':factor 1', ':factor 600851475143', ':factor 18446744073709551617',
    ':gcd 48 18', ':gcd 84 126 210', ':lcm 4 6 10', ':gcd 600851475143 6857', ':history',
  );
  assert.equal(code, 0);
  assert.deepEqual(err, []);
  assert.deepEqual(out, [
    '360 = 2^3 * 3^2 * 5', '97 is prime', '1 = 1', '600851475143 = 71 * 839 * 1471 * 6857',
    '18446744073709551617 = 274177 * 67280421310721', '6', '42', '60', '6857', '(no history)',
  ]);
});

test('REPL :factor, :gcd and :lcm report errors', () => {
  const { code, out, err } = runRepl(':factor', ':factor 0', ':factor 3.5', ':factor 1 2', ':gcd 5', ':lcm a b', ':gcd');
  assert.equal(code, 0);
  assert.deepEqual(out, []);
  assert.equal(err.length, 7);
  assert.match(err[0], /usage: :factor <integer>/);
  assert.match(err[1], /n must be at least 1/);
  assert.match(err[2], /must be an integer, got "3.5"/);
  assert.match(err[3], /usage: :factor <integer>/);
  assert.match(err[4], /usage: :gcd <integer> <integer> \.\.\./);
  assert.match(err[5], /argument must be an integer, got "a"/);
  assert.match(err[6], /usage: :gcd/);
});
