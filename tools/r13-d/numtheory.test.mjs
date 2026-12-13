import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { numtheory, Rational, CalcError } from "./calc.mjs";
import * as direct from "./numtheory.mjs";
import { createSession } from "./repl.mjs";

const {
  isPrime, factorize, formatFactors, nextPrime, previousPrime, primesBetween, primesUpTo, totient, divisors,
  modPow, modInverse, extendedGcd, crt, toBigInt,
} = numtheory;
const REPL = fileURLToPath(new URL("./repl.mjs", import.meta.url));
const show = (n) => formatFactors(factorize(n));
const product = (factors) => factors.reduce((acc, { prime, exponent }) => acc * prime ** BigInt(exponent), 1n);
const rejects = (fn, pattern) => assert.throws(fn, (e) => e instanceof CalcError && pattern.test(e.message));

test("the facade exposes the numtheory module", () => {
  assert.equal(numtheory.isPrime, direct.isPrime);
  assert.equal(numtheory.factorize, direct.factorize);
});

test("isPrime on small numbers matches a plain sieve", () => {
  const sieve = new Uint8Array(20000).fill(1);
  sieve[0] = sieve[1] = 0;
  for (let i = 2; i * i < sieve.length; i++) if (sieve[i]) for (let j = i * i; j < sieve.length; j += i) sieve[j] = 0;
  for (let n = -5; n < sieve.length; n++) assert.equal(isPrime(n), n >= 0 && sieve[n] === 1, String(n));
});

test("isPrime recognizes big primes and composites", () => {
  assert.equal(isPrime(2n ** 31n - 1n), true);
  assert.equal(isPrime(2n ** 61n - 1n), true);
  assert.equal(isPrime(2n ** 89n - 1n), true);
  assert.equal(isPrime(2n ** 127n - 1n), true);
  assert.equal(isPrime(2n ** 67n - 1n), false);
  assert.equal(isPrime(1000000007), true);
  assert.equal(isPrime(1000000007n * 998244353n), false);
  assert.equal(isPrime(10n ** 18n + 9n), true);
});

test("isPrime is not fooled by Carmichael numbers or strong pseudoprimes", () => {
  for (const n of [561, 1105, 1729, 2465, 2821, 6601, 8911, 41041, 3215031751, 3825123056546413051n, 318665857834031151167461n, 3317044064679887385961981n]) {
    assert.equal(isPrime(n), false, String(n));
  }
});

test("isPrime is right around 73 * 73, the first composite with no factor up to 71", () => {
  assert.equal(isPrime(5041), false);
  assert.equal(isPrime(5039), true);
  assert.equal(isPrime(5323), true);
  assert.equal(isPrime(73 * 73), false);
  assert.equal(isPrime(73 * 79), false);
  assert.equal(isPrime(5333), true);
});

test("factorize gives primes with exponents in increasing order", () => {
  assert.deepEqual(factorize(360), [{ prime: 2n, exponent: 3 }, { prime: 3n, exponent: 2 }, { prime: 5n, exponent: 1 }]);
  assert.deepEqual(factorize(1), []);
  assert.deepEqual(factorize(97), [{ prime: 97n, exponent: 1 }]);
  assert.deepEqual(factorize(2n ** 64n), [{ prime: 2n, exponent: 64 }]);
  assert.equal(show(600851475143), "71 * 839 * 1471 * 6857");
  assert.equal(show(1), "1");
});

test("factorize handles large semiprimes and prime powers", () => {
  assert.equal(show(2n ** 67n - 1n), "193707721 * 761838257287");
  assert.equal(show(1000000007n * 998244353n), "998244353 * 1000000007");
  assert.equal(show(1000003n ** 2n), "1000003^2");
  assert.equal(show(1000003n ** 3n), "1000003^3");
  assert.equal(show(999999999989n * 1000000000039n), "999999999989 * 1000000000039");
  assert.equal(show(10n ** 18n + 9n), "1000000000000000009");
  assert.equal(show(2n ** 100n - 1n), "3 * 5^3 * 11 * 31 * 41 * 101 * 251 * 601 * 1801 * 4051 * 8101 * 268501");
});

test("factorize always multiplies back to its input", () => {
  let state = 987654321n;
  for (let i = 0; i < 150; i++) {
    state = (state * 6364136223846793005n + 1442695040888963407n) % 2n ** 64n;
    const n = (state >> BigInt(i % 40)) + 1n;
    const factors = factorize(n);
    assert.equal(product(factors), n, String(n));
    for (const { prime } of factors) assert.equal(isPrime(prime), true, `${prime} of ${n}`);
    assert.deepEqual(factors.map((f) => f.prime), [...factors.map((f) => f.prime)].sort((a, b) => (a < b ? -1 : 1)));
  }
});

test("nextPrime and previousPrime", () => {
  assert.equal(nextPrime(100), 101n);
  assert.equal(nextPrime(101), 103n);
  assert.equal(nextPrime(1), 2n);
  assert.equal(nextPrime(-50), 2n);
  assert.equal(nextPrime(2), 3n);
  assert.equal(nextPrime(10n ** 30n), 10n ** 30n + 57n);
  assert.equal(previousPrime(100), 97n);
  assert.equal(previousPrime(101), 97n);
  assert.equal(previousPrime(3), 2n);
  assert.equal(previousPrime(4), 3n);
  rejects(() => previousPrime(2), /no prime below 2/);
});

test("primesBetween and primesUpTo", () => {
  assert.deepEqual(primesBetween(10, 30), [11n, 13n, 17n, 19n, 23n, 29n]);
  assert.deepEqual(primesUpTo(20), [2n, 3n, 5n, 7n, 11n, 13n, 17n, 19n]);
  assert.deepEqual(primesBetween(11, 11), [11n]);
  assert.deepEqual(primesBetween(24, 28), []);
  assert.deepEqual(primesBetween(30, 10), []);
  assert.deepEqual(primesUpTo(1), []);
  assert.deepEqual(primesBetween(-10, 3), [2n, 3n]);
  assert.equal(primesUpTo(10 ** 6).length, 78498);
  assert.deepEqual(primesBetween(10n ** 12n - 100n, 10n ** 12n), [999999999937n, 999999999959n, 999999999961n, 999999999989n]);
});

test("primesBetween agrees with isPrime on a window", () => {
  const from = 123456n;
  const to = 124456n;
  const expected = [];
  for (let n = from; n <= to; n++) if (isPrime(n)) expected.push(n);
  assert.deepEqual(primesBetween(from, to), expected);
});

test("primesBetween limits its range", () => {
  rejects(() => primesUpTo(10n ** 13n), /above 1000000000000/);
  rejects(() => primesBetween(0, 10 ** 7 + 5), /wider than/);
  assert.equal(primesBetween(10n ** 12n - 10n ** 7n + 1n, 10n ** 12n).length > 0, true);
});

test("totient and divisors", () => {
  assert.equal(totient(1), 1n);
  assert.equal(totient(36), 12n);
  assert.equal(totient(97), 96n);
  assert.equal(totient(2n ** 10n), 512n);
  assert.equal(totient(1000000007n * 998244353n), 1000000006n * 998244352n);
  assert.deepEqual(divisors(12), [1n, 2n, 3n, 4n, 6n, 12n]);
  assert.deepEqual(divisors(1), [1n]);
  assert.deepEqual(divisors(97), [1n, 97n]);
  assert.equal(divisors(720720).length, 240);
  rejects(() => totient(0), /positive integer/);
  rejects(() => divisors(-4), /positive integer/);
});

test("totient counts the numbers coprime to n", () => {
  const gcd = (a, b) => (b === 0 ? a : gcd(b, a % b));
  for (let n = 1; n <= 200; n++) {
    let count = 0;
    for (let k = 1; k <= n; k++) if (gcd(n, k) === 1) count++;
    assert.equal(totient(n), BigInt(count), String(n));
  }
});

test("modPow", () => {
  assert.equal(modPow(4, 13, 497), 445n);
  assert.equal(modPow(2, 10, 1000), 24n);
  assert.equal(modPow(5, 0, 7), 1n);
  assert.equal(modPow(5, 0, 1), 0n);
  assert.equal(modPow(-2, 3, 7), 6n);
  assert.equal(modPow(2, -1, 7), 4n);
  assert.equal(modPow(3, -2, 7), 4n);
  assert.equal(modPow(2n, 10n ** 18n, 10n ** 9n + 7n), 719476260n);
  assert.equal(modPow(7, 12, 13), 1n); // Fermat
  rejects(() => modPow(2, 3, 0), /modulus must be positive/);
  rejects(() => modPow(2, -1, 4), /no inverse/);
});

test("extendedGcd, modInverse and Bezout", () => {
  assert.deepEqual(extendedGcd(240, 46), { gcd: 2n, x: -9n, y: 47n });
  assert.deepEqual(extendedGcd(0, 0), { gcd: 0n, x: 1n, y: 0n });
  for (const [a, b] of [[12, 18], [-12, 18], [12, -18], [17, 5], [0, 9], [9, 0], [10n ** 20n, 3n ** 30n]]) {
    const { gcd, x, y } = extendedGcd(a, b);
    assert.equal(BigInt(a) * x + BigInt(b) * y, gcd);
    assert.ok(gcd >= 0n);
  }
  assert.equal(modInverse(3, 11), 4n);
  assert.equal(modInverse(-3, 11), 7n);
  assert.equal(modInverse(10, 1), 0n);
  assert.equal((modInverse(123456789, 1000000007) * 123456789n) % 1000000007n, 1n);
  rejects(() => modInverse(2, 4), /2 has no inverse modulo 4 \(gcd is 2\)/);
  rejects(() => modInverse(2, 0), /modulus must be positive/);
});

test("crt solves congruences, also with shared factors", () => {
  assert.deepEqual(crt([2, 3, 2], [3, 5, 7]), { remainder: 23n, modulus: 105n });
  assert.deepEqual(crt([1, 3], [4, 6]), { remainder: 9n, modulus: 12n });
  assert.deepEqual(crt([5], [7]), { remainder: 5n, modulus: 7n });
  assert.deepEqual(crt([-1, -1], [5, 7]), { remainder: 34n, modulus: 35n });
  const { remainder, modulus } = crt([1, 2, 3, 4], [11, 13, 17, 19]);
  assert.equal(modulus, 11n * 13n * 17n * 19n);
  for (const [r, m] of [[1n, 11n], [2n, 13n], [3n, 17n], [4n, 19n]]) assert.equal(remainder % m, r);
  rejects(() => crt([1, 2], [4, 6]), /No solution/);
  rejects(() => crt([1], [1, 2]), /one modulus per remainder/);
  rejects(() => crt([], []), /at least one/);
  rejects(() => crt([1], [0]), /modulus must be positive/);
  assert.throws(() => crt(1, 2), TypeError);
});

test("inputs: numbers, BigInts and whole Rationals work; fractions and other types do not", () => {
  assert.equal(isPrime(7), true);
  assert.equal(isPrime(7n), true);
  assert.equal(isPrime(new Rational(14n, 2n)), true);
  assert.equal(isPrime(2 ** 53 + 2), false);
  assert.equal(toBigInt(1e21), 10n ** 21n);
  rejects(() => isPrime(7.5), /n must be an integer but got 7.5/);
  rejects(() => nextPrime(new Rational(1n, 2n)), /must be an integer but got 1\/2/);
  rejects(() => factorize(0), /positive integer but got 0/);
  rejects(() => factorize(-6), /positive integer but got -6/);
  assert.throws(() => isPrime("7"), TypeError);
  assert.throws(() => factorize(NaN), CalcError);
  assert.throws(() => modPow(1, 2, undefined), TypeError);
});

test("formatFactors", () => {
  assert.equal(formatFactors([]), "1");
  assert.equal(formatFactors([{ prime: 7n, exponent: 1 }]), "7");
  assert.equal(formatFactors([{ prime: 2n, exponent: 3 }, { prime: 5n, exponent: 1 }]), "2^3 * 5");
});

test("REPL number theory commands in float mode", () => {
  const session = createSession();
  assert.deepEqual(session.handle(":factor 360").out, ["360 = 2^3 * 3^2 * 5"]);
  assert.deepEqual(session.handle(":factor 2^70").out, ["1180591620717411303424 = 2^70"]);
  assert.deepEqual(session.handle(":factor 1").out, ["1 = 1"]);
  assert.deepEqual(session.handle(":isprime 97").out, ["true"]);
  assert.deepEqual(session.handle(":isprime 2^31 - 1").out, ["true"]);
  assert.deepEqual(session.handle(":isprime 91").out, ["false"]);
  assert.deepEqual(session.handle(":nextprime 100").out, ["101"]);
  assert.deepEqual(session.handle(":prevprime 100").out, ["97"]);
  assert.deepEqual(session.handle(":totient 36").out, ["12"]);
  assert.deepEqual(session.handle(":divisors 12").out, ["1 2 3 4 6 12"]);
  assert.deepEqual(session.handle(":primes 30").out, ["2 3 5 7 11 13 17 19 23 29"]);
  assert.deepEqual(session.handle(":primes 10, 20").out, ["11 13 17 19"]);
  assert.deepEqual(session.handle(":modpow 4, 13, 497").out, ["445"]);
  assert.deepEqual(session.handle(":modinv 3, 11").out, ["4"]);
  session.handle(":set n 12");
  assert.deepEqual(session.handle(":totient n * 3").out, ["12"]);
  assert.deepEqual(session.handle(":modpow max(2, 3), n, 7*(1+1)").out, ["1"]);
  // doubles above 2^53 are not exact, so :isprime 2^61 - 1 needs --exact
  assert.deepEqual(session.handle(":isprime 2^61 - 1").out, ["false"]);
});

test("REPL number theory commands in exact mode", () => {
  const session = createSession({ exact: true });
  assert.deepEqual(session.handle(":factor 360").out, ["360 = 2^3 * 3^2 * 5"]);
  assert.deepEqual(session.handle(":factor 14/2").out, ["7 = 7"]);
  assert.deepEqual(session.handle(":primes 1, 10").out, ["2 3 5 7"]);
  assert.deepEqual(session.handle(":modinv 3, 11").out, ["4"]);
  assert.deepEqual(session.handle(":isprime 2^61 - 1").out, ["true"]);
});

test("REPL number theory commands report errors without ending the session", () => {
  const session = createSession();
  assert.match(session.handle(":factor 7/2").err[0], /^error: value must be an integer but got 3.5/);
  assert.match(session.handle(":factor 0").err[0], /^error: factorize expects a positive integer/);
  assert.match(session.handle(":modinv 2, 4").err[0], /^error: 2 has no inverse modulo 4/);
  assert.match(session.handle(":modpow 2, 3").err[0], /^error: usage: :modpow BASE, EXPONENT, MODULUS/);
  assert.match(session.handle(":primes").err[0], /^error: usage: :primes/);
  assert.match(session.handle(":primes 1,,2").err[0], /^error: usage: :primes/);
  assert.match(session.handle(":isprime").err[0], /^error: usage: :isprime EXPR/);
  assert.match(session.handle(":isprime 1, 2").err[0], /^error: usage: :isprime EXPR/);
  assert.match(session.handle(":factor f(x) = x").err[0], /^error: /);
  assert.match(session.handle(":prevprime 2").err[0], /^error: There is no prime below 2/);
  assert.match(session.handle(":primes 0, 20000000").err[0], /^error: The range is wider/);
  assert.deepEqual(session.handle(":isprime 7").out, ["true"]);
});

test("the REPL script factors piped input and :help lists the commands", () => {
  const input = [":factor 600851475143", ":isprime 2^61 - 1", ":modinv 2, 4", ""].join("\n");
  const run = spawnSync(process.execPath, [REPL, "--exact"], { input, encoding: "utf8" });
  assert.equal(run.status, 0);
  assert.equal(run.stdout, "600851475143 = 71 * 839 * 1471 * 6857\ntrue\n");
  assert.match(run.stderr, /^error: 2 has no inverse modulo 4/);
  const help = createSession().handle(":help").out[0];
  assert.match(help, /:factor N/);
  assert.match(help, /:modpow B, E, M/);
});
