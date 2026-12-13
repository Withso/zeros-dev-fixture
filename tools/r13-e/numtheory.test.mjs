import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  gcd,
  lcm,
  factorial,
  binomial,
  fibonacci,
  modPow,
  modInverse,
  isPrime,
  nextPrime,
  primeFactors,
  eulerPhi,
  primesUpTo,
  CalcError,
  NumberTheoryError,
} from './calc.mjs';

const REPL = fileURLToPath(new URL('./repl.mjs', import.meta.url));
const runRepl = (input, args = []) => {
  const r = spawnSync(process.execPath, [REPL, ...args], { input, encoding: 'utf8', timeout: 20_000 });
  assert.equal(r.error, undefined);
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
};

const factorsText = (n) => primeFactors(n).map(({ prime, exponent }) => `${prime}^${exponent}`).join(' ');
const MAX_U64 = 2n ** 64n - 1n;

test('gcd of two or more integers, with signs and zero', () => {
  assert.equal(gcd(12, 18), 6n);
  assert.equal(gcd(12, 18, 30), 6n);
  assert.equal(gcd(17, 5), 1n);
  assert.equal(gcd(-12, 18), 6n);
  assert.equal(gcd(0, 5), 5n);
  assert.equal(gcd(0, 0), 0n);
  assert.equal(gcd(-7), 7n);
  assert.equal(gcd(2n ** 80n, 2n ** 70n * 3n), 2n ** 70n);
});

test('lcm of two or more integers', () => {
  assert.equal(lcm(4, 6), 12n);
  assert.equal(lcm(4, 6, 10), 60n);
  assert.equal(lcm(-4, 6), 12n);
  assert.equal(lcm(0, 5), 0n);
  assert.equal(lcm(7), 7n);
  assert.equal(lcm(-7), 7n);
  assert.equal(lcm(...Array.from({ length: 20 }, (_, i) => i + 1)), 232792560n);
  const a = 360;
  const b = 84;
  assert.equal(gcd(a, b) * lcm(a, b), BigInt(a * b));
});

test('factorial is exact for large arguments', () => {
  assert.equal(factorial(0), 1n);
  assert.equal(factorial(1), 1n);
  assert.equal(factorial(10), 3628800n);
  assert.equal(factorial(25), 15511210043330985984000000n);
  assert.equal(factorial(100).toString().length, 158);
  assert.equal(factorial(20n), 2432902008176640000n);
  assert.equal(factorial(20) * 21n, factorial(21));
});

test('binomial coefficients', () => {
  assert.equal(binomial(5, 2), 10n);
  assert.equal(binomial(52, 5), 2598960n);
  assert.equal(binomial(10, 0), 1n);
  assert.equal(binomial(10, 10), 1n);
  assert.equal(binomial(0, 0), 1n);
  assert.equal(binomial(5, 6), 0n);
  assert.equal(binomial(5, -1), 0n);
  assert.equal(binomial(100, 50), 100891344545564193334812497256n);
  assert.equal(binomial(20, 7), binomial(19, 6) + binomial(19, 7)); // Pascal's rule
});

test('fibonacci by fast doubling', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(fibonacci), [0n, 1n, 1n, 2n, 3n, 5n, 8n, 13n, 21n, 34n, 55n]);
  assert.equal(fibonacci(90), 2880067194370816120n);
  assert.equal(fibonacci(100), 354224848179261915075n);
  assert.equal(fibonacci(1000).toString().length, 209);
  assert.equal(fibonacci(50) + fibonacci(51), fibonacci(52));
});

test('modPow handles huge exponents and negative bases', () => {
  assert.equal(modPow(2, 10, 1000), 24n);
  assert.equal(modPow(2, 100, 1000000007), 976371285n);
  assert.equal(modPow(5, 0, 13), 1n);
  assert.equal(modPow(7, 3, 1), 0n);
  assert.equal(modPow(-2, 3, 5), 2n); // (-8) mod 5
  assert.equal(modPow(3, 10n ** 30n, 1000000007), modPow(3, 10n ** 30n % 1000000006n, 1000000007)); // Fermat
  assert.equal(modPow(4n, 13n, 497n), 445n);
});

test('modInverse and its failure', () => {
  assert.equal(modInverse(3, 11), 4n);
  assert.equal(modInverse(10, 17), 12n);
  assert.equal(modInverse(-3, 11), 7n);
  assert.equal(modInverse(1, 1), 0n);
  for (const a of [2n, 5n, 123456789n]) assert.equal((a * modInverse(a, 1000000007n)) % 1000000007n, 1n);
  assert.throws(() => modInverse(4, 8), (err) => err instanceof NumberTheoryError && err.message === '4 has no inverse modulo 8');
  assert.throws(() => modInverse(0, 7), /no inverse/);
});

test('isPrime on small numbers matches a sieve', () => {
  const sieve = new Set(primesUpTo(2000));
  for (let n = 0; n <= 2000; n++) assert.equal(isPrime(n), sieve.has(BigInt(n)), String(n));
});

test('isPrime on large primes, composites and pseudoprimes', () => {
  assert.equal(isPrime(2n ** 61n - 1n), true); // Mersenne prime
  assert.equal(isPrime(MAX_U64 - 58n), true); // the largest prime below 2^64
  assert.equal(isPrime(4294967291n * 4294967279n), false);
  assert.equal(isPrime(MAX_U64), false);
  for (const carmichael of [561, 1105, 1729, 2465, 6601, 8911, 41041, 825265]) assert.equal(isPrime(carmichael), false, String(carmichael));
  assert.equal(isPrime(3215031751n), false); // strong pseudoprime to bases 2, 3, 5 and 7
  assert.equal(isPrime(3825123056546413051n), false); // strong pseudoprime to the first nine prime bases
});

test('nextPrime', () => {
  assert.equal(nextPrime(-1), 2n);
  assert.equal(nextPrime(0), 2n);
  assert.equal(nextPrime(1), 2n);
  assert.equal(nextPrime(2), 3n);
  assert.equal(nextPrime(13), 17n);
  assert.equal(nextPrime(100), 101n);
  assert.equal(nextPrime(10n ** 18n), 1000000000000000003n);
  assert.throws(() => nextPrime(MAX_U64 - 58n), NumberTheoryError); // no prime between there and 2^64
  assert.throws(() => nextPrime(-2), NumberTheoryError);
});

test('primeFactors lists primes with exponents', () => {
  assert.deepEqual(primeFactors(360), [{ prime: 2n, exponent: 3 }, { prime: 3n, exponent: 2 }, { prime: 5n, exponent: 1 }]);
  assert.deepEqual(primeFactors(1), []);
  assert.deepEqual(primeFactors(97), [{ prime: 97n, exponent: 1 }]);
  assert.deepEqual(primeFactors(2 ** 40), [{ prime: 2n, exponent: 40 }]);
  assert.equal(factorsText(600851475143), '71^1 839^1 1471^1 6857^1');
  assert.equal(factorsText(2n ** 32n + 1n), '641^1 6700417^1');
  assert.equal(factorsText(1001), '7^1 11^1 13^1');
});

test('primeFactors multiplies back to its argument', () => {
  const samples = [2n, 12n, 999999999989n, 123456789012345n, 2n ** 63n, 3n ** 40n, 10n ** 18n + 9n, MAX_U64, 4294967291n * 4294967279n, 1000003n * 1000033n * 1000037n];
  for (const n of samples) {
    const product = primeFactors(n).reduce((acc, { prime, exponent }) => acc * prime ** BigInt(exponent), 1n);
    assert.equal(product, n, String(n));
    assert.ok(primeFactors(n).every(({ prime }) => isPrime(prime)), String(n));
  }
});

test('primeFactors of a semiprime of two 32-bit primes is fast and correct', () => {
  const started = Date.now();
  assert.equal(factorsText(4294967291n * 4294967279n), '4294967279^1 4294967291^1');
  assert.ok(Date.now() - started < 5000);
});

test('eulerPhi', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12].map(eulerPhi), [1n, 1n, 2n, 2n, 4n, 2n, 6n, 4n, 6n, 4n, 4n]);
  assert.equal(eulerPhi(97), 96n);
  assert.equal(eulerPhi(10n ** 12n), 4n * 10n ** 11n);
  for (const n of [30, 77, 210, 1001]) {
    let count = 0;
    for (let k = 1; k <= n; k++) if (gcd(k, n) === 1n) count++;
    assert.equal(eulerPhi(n), BigInt(count), String(n));
  }
});

test('primesUpTo', () => {
  assert.deepEqual(primesUpTo(30), [2n, 3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n, 29n]);
  assert.deepEqual(primesUpTo(2), [2n]);
  assert.deepEqual(primesUpTo(1), []);
  assert.deepEqual(primesUpTo(0), []);
  assert.equal(primesUpTo(100).length, 25);
  assert.equal(primesUpTo(1000000).length, 78498);
  assert.equal(primesUpTo(1000000).at(-1), 999983n);
});

test('arguments may be numbers or BigInts and results are always BigInts', () => {
  assert.equal(typeof gcd(4, 6), 'bigint');
  assert.equal(gcd(4n, 6n), gcd(4, 6));
  assert.equal(factorial(5n), factorial(5));
  assert.equal(typeof isPrime(7), 'boolean');
  assert.equal(typeof primeFactors(12)[0].prime, 'bigint');
  assert.equal(modPow(2n, 10n, 1000n), modPow(2, 10, 1000));
});

test('wrong types and non-integers throw TypeError', () => {
  for (const bad of ['5', null, undefined, 2.5, NaN, Infinity, {}, [5]]) {
    assert.throws(() => factorial(bad), TypeError, String(bad));
    assert.throws(() => gcd(bad, 4), TypeError, String(bad));
    assert.throws(() => isPrime(bad), TypeError, String(bad));
  }
});

test('out-of-range arguments throw NumberTheoryError, a CalcError', () => {
  assert.throws(() => factorial(-1), (err) => err instanceof NumberTheoryError && err instanceof CalcError && err.message === 'n must be at least 0, got -1');
  assert.throws(() => factorial(5001), /n must be at most 5000, got 5001/);
  assert.throws(() => binomial(10001, 2), /n must be at most 10000/);
  assert.throws(() => fibonacci(100001), /at most 100000/);
  assert.throws(() => primesUpTo(1000001), /at most 1000000/);
  assert.throws(() => modPow(2, -1, 7), /exponent must be at least 0/);
  assert.throws(() => modPow(2, 3, 0), /modulus must be at least 1/);
  assert.throws(() => isPrime(-5), NumberTheoryError);
  assert.throws(() => isPrime(2n ** 64n), /at most 18446744073709551615/);
  assert.throws(() => primeFactors(0), /n must be at least 1, got 0/);
  assert.throws(() => eulerPhi(0), NumberTheoryError);
  assert.throws(() => gcd(), /gcd expects at least 1 argument/);
  assert.throws(() => lcm(), /lcm expects at least 1 argument/);
  assert.throws(() => gcd(2 ** 60, 4), /too large for a number; pass a BigInt/);
});

test('repl :factor and :prime', () => {
  const { stdout, stderr, code } = runRepl(':factor 360\n:factor 1\n:factor 97\n:factor 2^32 + 1\n:factor 18446744073709551557\n:prime 97\n:prime 100\n');
  assert.equal(stdout, '2^3 * 3^2 * 5\n1\n97\n641 * 6700417\n18446744073709551557\n97 is prime\n100 is not prime\n');
  assert.equal(stderr, '');
  assert.equal(code, 0);
});

test('repl :gcd and :lcm take commas or spaces and variables', () => {
  const { stdout, stderr } = runRepl('n = 18\n:gcd 12, n, 30\n:gcd 12 18\n:lcm 4, 6\n:lcm 4 6 10\n:prime n + 1\n');
  assert.equal(stdout, 'n = 18\n6\n6\n12\n60\n19 is prime\n');
  assert.equal(stderr, '');
  assert.equal(runRepl('n = 91\n:prime n\n', ['--exact']).stdout, 'n = 91\n91 is not prime\n');
});

test('repl number-theory commands report errors on stderr and keep going', () => {
  const { stdout, stderr } = runRepl(':factor\n:gcd\n:factor 0\n:factor 2.5\n:factor foo\n:prime 18446744073709551616\n:lcm 1,\n1 + 1\n');
  assert.equal(stdout, '2\n');
  assert.deepEqual(stderr.trim().split('\n'), [
    'error: usage: :factor <integer>',
    'error: usage: :gcd <integer>, <integer>, ...',
    'error: n must be at least 1, got 0',
    "error: '2.5' is not an integer",
    "error: undefined variable 'foo'",
    'error: n must be at most 18446744073709551615, got 18446744073709551616',
    'error: unexpected end of input at position 0',
  ]);
});

test('repl :help mentions the number-theory commands', () => {
  const help = runRepl(':help\n').stdout;
  assert.ok(help.includes(':factor N'));
  assert.ok(help.includes(':gcd A, B'));
});
