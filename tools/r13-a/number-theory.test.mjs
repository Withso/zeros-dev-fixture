import test from 'node:test';
import assert from 'node:assert/strict';
import {
  Fraction, binomial, chineseRemainder, continuedFraction, convergents, divisors, eulerPhi, extendedGcd, factorial,
  factorize, factorString, fibonacci, fromContinuedFraction, gcd, isPrime, lcm, limitDenominator, modInverse, modPow,
  nextPrime, primesUpTo,
} from './calc.mjs';

const MERSENNE_61 = 2n ** 61n - 1n;
const pairs = (list) => list.map(([p, e]) => [Number(p), Number(e)]);

// ------------------------------------------------------------- gcd and lcm

test('gcd: pairs, many arguments, zeros and negatives', () => {
  assert.equal(gcd(12, 18), 6n);
  assert.equal(gcd(12, 18, 27), 3n);
  assert.equal(gcd(0, 5), 5n);
  assert.equal(gcd(5, 0), 5n);
  assert.equal(gcd(0, 0), 0n);
  assert.equal(gcd(-12, 18), 6n);
  assert.equal(gcd(-12, -18), 6n);
  assert.equal(gcd(7), 7n);
  assert.equal(gcd(17, 5), 1n);
});

test('gcd and lcm accept BigInts, safe numbers and digit strings', () => {
  assert.equal(gcd(2n ** 100n, 6n ** 50n), 2n ** 50n);
  assert.equal(gcd('12', 18, 24n), 6n);
  assert.equal(gcd(' 12 ', '+18'), 6n);
  assert.equal(lcm(4, '6', 10n), 60n);
  assert.equal(gcd('123456789012345678901234567890', '987654321098765432109876543210'), 9000000000900000000090n);
});

test('lcm: multiples, zeros and negatives', () => {
  assert.equal(lcm(4, 6), 12n);
  assert.equal(lcm(2, 3, 4), 12n);
  assert.equal(lcm(0, 5), 0n);
  assert.equal(lcm(-4, 6), 12n);
  assert.equal(lcm(7), 7n);
  assert.equal(lcm(21, 6), 42n);
});

test('integer arguments are validated', () => {
  assert.throws(() => gcd(), /at least one integer/);
  assert.throws(() => lcm(), RangeError);
  assert.throws(() => gcd(1.5, 3), /safe integer/);
  assert.throws(() => gcd(2 ** 60, 3), RangeError);
  assert.throws(() => gcd('abc', 3), TypeError);
  assert.throws(() => gcd(null, 3), TypeError);
  assert.throws(() => gcd('1.5', 3), TypeError);
});

test('extendedGcd: Bezout coefficients', () => {
  assert.deepEqual(extendedGcd(240, 46), { gcd: 2n, x: -9n, y: 47n });
  for (const [a, b] of [[240, 46], [17, 5], [0, 9], [9, 0], [-12, 18], [12, -18], [1071, 462], [3, 3]]) {
    const { gcd: g, x, y } = extendedGcd(a, b);
    assert.equal(BigInt(a) * x + BigInt(b) * y, g, `${a}, ${b}`);
    assert.equal(g, gcd(a, b));
  }
});

// -------------------------------------------------------------- modular

test('modPow: known values, huge exponents and the zero exponent', () => {
  assert.equal(modPow(4, 13, 497), 445n);
  assert.equal(modPow(2, 10, 1000), 24n);
  assert.equal(modPow(5, 0, 7), 1n);
  assert.equal(modPow(5, 0, 1), 0n);
  assert.equal(modPow(2, 100, 1000000007), 2n ** 100n % 1000000007n);
  assert.equal(modPow(-2, 3, 7), 6n); // (-8) mod 7
  assert.equal(modPow(3n, 10n ** 30n, MERSENNE_61), modPow(3n, 10n ** 30n % (MERSENNE_61 - 1n), MERSENNE_61)); // Fermat
});

test('modPow: negative exponents use the inverse; bad moduli are rejected', () => {
  assert.equal(modPow(2, -1, 7), 4n);
  assert.equal(modPow(3, -2, 11), modInverse(9, 11));
  assert.throws(() => modPow(2, -1, 4), /no inverse/);
  assert.throws(() => modPow(2, 3, 0), /modulus to be positive/);
  assert.throws(() => modPow(2, 3, -5), RangeError);
});

test('modInverse', () => {
  assert.equal(modInverse(3, 11), 4n);
  assert.equal(modInverse(10, 17), 12n);
  assert.equal(modInverse(-3, 11), 7n);
  assert.equal(modInverse(1, 1), 0n);
  for (const a of [1, 2, 3, 4, 5, 6]) assert.equal((BigInt(a) * modInverse(a, 7)) % 7n, 1n);
  assert.throws(() => modInverse(2, 4), /2 has no inverse modulo 4 \(gcd is 2\)/);
  assert.throws(() => modInverse(0, 5), RangeError);
  assert.throws(() => modInverse(3, 0), RangeError);
});

test('chineseRemainder: coprime and non-coprime moduli', () => {
  assert.deepEqual(chineseRemainder([[2, 3], [3, 5], [2, 7]]), { remainder: 23n, modulus: 105n });
  assert.deepEqual(chineseRemainder([[1, 4], [3, 6]]), { remainder: 9n, modulus: 12n });
  assert.deepEqual(chineseRemainder([[5, 7]]), { remainder: 5n, modulus: 7n });
  assert.deepEqual(chineseRemainder([[-1, 5], [3, 4]]), { remainder: 19n, modulus: 20n });
  assert.deepEqual(chineseRemainder([[0, 6], [0, 10]]), { remainder: 0n, modulus: 30n });
});

test('chineseRemainder: results satisfy every congruence; contradictions and bad input throw', () => {
  const congruences = [[3, 8], [5, 9], [1, 25], [7, 11]];
  const { remainder, modulus } = chineseRemainder(congruences);
  assert.equal(modulus, 8n * 9n * 25n * 11n);
  for (const [r, m] of congruences) assert.equal(remainder % BigInt(m), BigInt(r));
  assert.throws(() => chineseRemainder([[1, 4], [2, 6]]), /no common solution/);
  assert.throws(() => chineseRemainder([]), RangeError);
  assert.throws(() => chineseRemainder([[1, 0]]), /modulus to be positive/);
  assert.throws(() => chineseRemainder([[1, 2, 3]]), TypeError);
  assert.throws(() => chineseRemainder('12'), RangeError);
});

// ------------------------------------------------------------------ primes

test('isPrime: small numbers, edge cases and Carmichael numbers', () => {
  const primes = [2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47, 97, 7919];
  for (const p of primes) assert.ok(isPrime(p), String(p));
  for (const n of [-7, 0, 1, 4, 6, 9, 15, 21, 25, 49, 91, 100, 7917]) assert.ok(!isPrime(n), String(n));
  for (const carmichael of [561, 1105, 1729, 2465, 2821, 6601, 8911, 41041, 825265]) assert.ok(!isPrime(carmichael), String(carmichael));
  assert.ok(isPrime('97') && isPrime(97n));
});

test('isPrime: large primes and composites', () => {
  assert.ok(isPrime(MERSENNE_61));
  assert.ok(isPrime(2n ** 89n - 1n));
  assert.ok(isPrime(2n ** 127n - 1n));
  assert.ok(isPrime(1000000007n) && isPrime(998244353n));
  assert.ok(!isPrime(MERSENNE_61 + 2n)); // 2^61 + 1 is divisible by 3
  assert.ok(!isPrime(1000000007n * 998244353n));
  assert.ok(!isPrime(2n ** 67n - 1n)); // Cole's famous factorization
  assert.ok(!isPrime(3_215_031_751n)); // strong pseudoprime to bases 2, 3, 5 and 7
});

test('isPrime agrees with the sieve', () => {
  const sieve = new Set(primesUpTo(5000));
  for (let n = 0; n <= 5000; n++) assert.equal(isPrime(n), sieve.has(n), String(n));
});

test('nextPrime and primesUpTo', () => {
  assert.equal(nextPrime(100), 101n);
  assert.equal(nextPrime(97), 101n);
  assert.equal(nextPrime(2), 3n);
  assert.equal(nextPrime(0), 2n);
  assert.equal(nextPrime(-5), 2n);
  assert.equal(nextPrime(1000000000n), 1000000007n);
  assert.deepEqual(primesUpTo(30), [2, 3, 5, 7, 11, 13, 17, 19, 23, 29]);
  assert.deepEqual(primesUpTo(1), []);
  assert.deepEqual(primesUpTo(2), [2]);
  assert.equal(primesUpTo(1000).length, 168);
  assert.equal(primesUpTo(100000).length, 9592);
  assert.throws(() => primesUpTo(10_000_001), /at most 10000000/);
});

// ------------------------------------------------------------ factorization

test('factorize: small numbers', () => {
  assert.deepEqual(pairs(factorize(360)), [[2, 3], [3, 2], [5, 1]]);
  assert.deepEqual(pairs(factorize(97)), [[97, 1]]);
  assert.deepEqual(factorize(1), []);
  assert.deepEqual(pairs(factorize(2 ** 20 * 3 ** 5 * 7)), [[2, 20], [3, 5], [7, 1]]);
  assert.deepEqual(pairs(factorize('1000000')), [[2, 6], [5, 6]]);
  assert.throws(() => factorize(0), /positive integer/);
  assert.throws(() => factorize(-12), RangeError);
});

test('factorize: large numbers via Pollard rho', () => {
  assert.deepEqual(factorize(1000000007n * 998244353n), [[998244353n, 1n], [1000000007n, 1n]]);
  assert.deepEqual(factorize(MERSENNE_61 * (2n ** 31n - 1n)), [[2n ** 31n - 1n, 1n], [MERSENNE_61, 1n]]);
  assert.deepEqual(factorize(1000003n ** 2n), [[1000003n, 2n]]); // prime square
  assert.deepEqual(factorize(1000003n ** 3n * 2n), [[2n, 1n], [1000003n, 3n]]);
  assert.deepEqual(factorize(2n ** 67n - 1n), [[193707721n, 1n], [761838257287n, 1n]]);
});

test('factorize: products rebuild n and every factor is prime', () => {
  let seed = 99;
  const next = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed;
  };
  for (let i = 0; i < 60; i++) {
    const n = BigInt(2 + (next() % 1_000_000)) * BigInt(1 + (next() % 5000));
    const factors = factorize(n);
    assert.equal(factors.reduce((product, [p, e]) => product * p ** e, 1n), n, String(n));
    assert.ok(factors.every(([p]) => isPrime(p)));
    assert.deepEqual(factors, [...factors].sort((a, b) => (a[0] < b[0] ? -1 : 1)));
  }
});

test('factorString', () => {
  assert.equal(factorString(360), '2^3 * 3^2 * 5');
  assert.equal(factorString(97), '97');
  assert.equal(factorString(1), '1');
  assert.equal(factorString((2n ** 61n - 1n) * (2n ** 31n - 1n)), '2147483647 * 2305843009213693951');
});

test('divisors and eulerPhi', () => {
  assert.deepEqual(divisors(36), [1n, 2n, 3n, 4n, 6n, 9n, 12n, 18n, 36n]);
  assert.deepEqual(divisors(1), [1n]);
  assert.deepEqual(divisors(97), [1n, 97n]);
  assert.equal(divisors(720720).length, 240);
  assert.equal(eulerPhi(36), 12n);
  assert.equal(eulerPhi(1), 1n);
  assert.equal(eulerPhi(97), 96n);
  assert.equal(eulerPhi(10 ** 9), 400000000n);
  for (const n of [1, 12, 30, 97, 360, 1001]) {
    assert.equal(divisors(n).reduce((sum, d) => sum + eulerPhi(d), 0n), BigInt(n), `sum of phi(d) for d | ${n}`);
  }
});

// -------------------------------------------------------- counting functions

test('factorial, binomial and fibonacci', () => {
  assert.equal(factorial(0), 1n);
  assert.equal(factorial(5), 120n);
  assert.equal(factorial(20), 2432902008176640000n);
  assert.equal(factorial(25), 15511210043330985984000000n);
  assert.equal(binomial(5, 2), 10n);
  assert.equal(binomial(5, 0), 1n);
  assert.equal(binomial(5, 5), 1n);
  assert.equal(binomial(5, 6), 0n);
  assert.equal(binomial(52, 5), 2598960n);
  assert.equal(binomial(100, 50), 100891344545564193334812497256n);
  assert.equal(binomial(40, 12), binomial(40, 28));
  assert.equal([0, 1, 2, 10, 50].map((n) => fibonacci(n)).join(), '0,1,1,55,12586269025');
  assert.equal(fibonacci(90), 2880067194370816120n);
  assert.equal(fibonacci(100), 354224848179261915075n);
  assert.equal(fibonacci(1000).toString().length, 209);
});

test('counting functions satisfy their identities', () => {
  for (let n = 1; n < 30; n++) {
    assert.equal(fibonacci(n + 1), fibonacci(n) + fibonacci(n - 1));
    assert.equal(binomial(n, 2) * 2n, BigInt(n * (n - 1)));
    assert.equal(factorial(n), BigInt(n) * factorial(n - 1));
  }
  const n = 12;
  assert.equal(Array.from({ length: n + 1 }, (_, k) => binomial(n, k)).reduce((a, b) => a + b), 2n ** BigInt(n));
  assert.equal(fibonacci(59) * fibonacci(61) - fibonacci(60) * fibonacci(60), 1n); // Cassini: F(n-1) F(n+1) - F(n)^2 = (-1)^n
});

test('counting functions validate their arguments', () => {
  assert.throws(() => factorial(-1), /non-negative/);
  assert.throws(() => factorial(100001), /at most 100000/);
  assert.throws(() => binomial(-1, 2), RangeError);
  assert.throws(() => binomial(5, -1), RangeError);
  assert.throws(() => binomial(5, 1.5), RangeError);
  assert.throws(() => fibonacci(-1), RangeError);
  assert.throws(() => fibonacci(1_000_001), /at most 1000000/);
});

// -------------------------------------------------------- continued fractions

test('continuedFraction: classic examples, integers and negatives', () => {
  assert.deepEqual(continuedFraction(new Fraction(415n, 93n)), [4n, 2n, 6n, 7n]);
  assert.deepEqual(continuedFraction(7), [7n]);
  assert.deepEqual(continuedFraction(0), [0n]);
  assert.deepEqual(continuedFraction(new Fraction(-7n, 3n)), [-3n, 1n, 2n]);
  assert.deepEqual(continuedFraction('3.245'), [3n, 4n, 12n, 4n]);
  assert.deepEqual(continuedFraction(new Fraction(1n, 3n)), [0n, 3n]);
});

test('fromContinuedFraction inverts continuedFraction exactly', () => {
  assert.equal(fromContinuedFraction([4, 2, 6, 7]).toString(), '415/93');
  assert.equal(fromContinuedFraction([3]).toString(), '3');
  assert.equal(fromContinuedFraction([-3, 1, 2]).toString(), '-7/3');
  assert.equal(fromContinuedFraction([1, 1, 1, 1, 1]).toString(), '8/5');
  for (const text of ['0.1', '-2.75', '355/113', '1234567/89', '-1/7', '22/7', '5']) {
    const x = Fraction.parse(text);
    assert.ok(fromContinuedFraction(continuedFraction(x)).equals(x), text);
  }
});

test('fromContinuedFraction validates its terms', () => {
  assert.throws(() => fromContinuedFraction([]), RangeError);
  assert.throws(() => fromContinuedFraction('1 2'), RangeError);
  assert.throws(() => fromContinuedFraction([1, 0]), /must be positive/);
  assert.throws(() => fromContinuedFraction([1, -2]), RangeError);
  assert.throws(() => fromContinuedFraction([1, 1.5]), RangeError);
});

test('convergents approach the value, alternating around it', () => {
  const phi = Fraction.parse('1.6180339887');
  assert.deepEqual(convergents(phi).slice(0, 7).map(String), ['1', '2', '3/2', '5/3', '8/5', '13/8', '21/13']);
  assert.equal(convergents(new Fraction(415n, 93n)).map(String).join(), '4,9/2,58/13,415/93');
  const x = Fraction.parse('3.14159265358979');
  const list = convergents(x);
  assert.ok(list.at(-1).equals(x));
  list.slice(0, -1).forEach((c, i) => assert.equal(c.compare(x), i % 2 === 0 ? -1 : 1));
  for (const c of list.slice(0, -1)) assert.ok(c.sub(x).abs().compare(Fraction.parse('0.5')) < 0);
});

test('limitDenominator finds the best rational approximation', () => {
  assert.equal(limitDenominator(Math.PI, 10).toString(), '22/7');
  assert.equal(limitDenominator(Math.PI, 100).toString(), '311/99');
  assert.equal(limitDenominator(Math.PI, 1000).toString(), '355/113');
  assert.equal(limitDenominator(Math.PI, 100000).toString(), '312689/99532');
  assert.equal(limitDenominator(-Math.PI, 1000).toString(), '-355/113');
  assert.equal(limitDenominator('0.75', 100).toString(), '3/4'); // already small enough
  assert.equal(limitDenominator(new Fraction(1n, 3n), 1).toString(), '0');
  assert.equal(limitDenominator(new Fraction(2n, 3n), 1).toString(), '1');
  assert.equal(limitDenominator(Math.SQRT2, 70).toString(), '99/70');
  assert.equal(limitDenominator(Math.SQRT2, 50).toString(), '41/29'); // 99/70 is too big; 58/41 is slightly worse
  assert.throws(() => limitDenominator(0.5, 0), /at least 1/);
});

test('limitDenominator never does worse than any smaller-denominator fraction', () => {
  const x = Fraction.parse('0.6180339887');
  for (const max of [2, 5, 13, 40]) {
    const best = limitDenominator(x, max);
    assert.ok(best.denominator <= BigInt(max));
    const error = best.sub(x).abs();
    for (let d = 1n; d <= BigInt(max); d++) {
      const n = (x.numerator * d) / x.denominator; // floor candidate
      for (const candidate of [new Fraction(n, d), new Fraction(n + 1n, d)]) {
        assert.ok(error.compare(candidate.sub(x).abs()) <= 0, `${max}: ${best} vs ${candidate}`);
      }
    }
  }
});
