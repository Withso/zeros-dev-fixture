import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  toBase,
  fromBase,
  parseInteger,
  toUnsigned,
  toSigned,
  bitAnd,
  bitOr,
  bitXor,
  bitNot,
  shiftLeft,
  shiftRight,
  popcount,
  bitLength,
  BaseError,
  CalcError,
} from './calc.mjs';

const REPL = fileURLToPath(new URL('./repl.mjs', import.meta.url));
const runRepl = (input, args = []) => {
  const r = spawnSync(process.execPath, [REPL, ...args], { input, encoding: 'utf8', timeout: 20_000 });
  assert.equal(r.error, undefined);
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
};

test('toBase writes integers in bases 2 to 36', () => {
  assert.equal(toBase(255), '255');
  assert.equal(toBase(255, 2), '11111111');
  assert.equal(toBase(255, 8), '377');
  assert.equal(toBase(255, 16), 'ff');
  assert.equal(toBase(35, 36), 'z');
  assert.equal(toBase(0, 2), '0');
  assert.equal(toBase(-255, 16), '-ff');
  assert.equal(toBase(2n ** 100n, 16), '1' + '0'.repeat(25));
  assert.equal(toBase(123456789012345678901234567890n, 36), 'byw97um9s91dlz68tsi');
});

test('toBase options: prefix, uppercase, width and group', () => {
  assert.equal(toBase(255, 16, { prefix: true }), '0xff');
  assert.equal(toBase(5, 2, { prefix: true }), '0b101');
  assert.equal(toBase(8, 8, { prefix: true }), '0o10');
  assert.equal(toBase(-255, 16, { prefix: true }), '-0xff');
  assert.equal(toBase(48879, 16, { uppercase: true }), 'BEEF');
  assert.equal(toBase(5, 2, { width: 8 }), '00000101');
  assert.equal(toBase(300, 2, { width: 4 }), '100101100');
  assert.equal(toBase(1234567, 10, { group: 3 }), '1_234_567');
  assert.equal(toBase(255, 2, { group: 4 }), '1111_1111');
  assert.equal(toBase(-255, 2, { prefix: true, width: 12, group: 4 }), '-0b0000_1111_1111');
  assert.equal(toBase(0xdeadbeef, 16, { prefix: true, uppercase: true, group: 4 }), '0xDEAD_BEEF');
  assert.equal(toBase(100, 10, { group: 3 }), '100');
});

test('toBase validates its arguments', () => {
  assert.throws(() => toBase(10, 1), (err) => err instanceof BaseError && err instanceof CalcError && err.message === 'base must be between 2 and 36, got 1');
  assert.throws(() => toBase(10, 37), BaseError);
  assert.throws(() => toBase(10, 10, { prefix: true }), /no prefix for base 10/);
  assert.throws(() => toBase(10, 2.5), TypeError);
  assert.throws(() => toBase(2.5, 2), TypeError);
  assert.throws(() => toBase('10', 2), TypeError);
  assert.throws(() => toBase(10, 2, { width: -1 }), TypeError);
  assert.throws(() => toBase(10, 2, { group: 1.5 }), TypeError);
  assert.throws(() => toBase(2 ** 60, 2), /too large for a number; pass a BigInt/);
});

test('fromBase reads digits in either case, with signs, prefixes and separators', () => {
  assert.equal(fromBase('ff', 16), 255n);
  assert.equal(fromBase('FF', 16), 255n);
  assert.equal(fromBase('0xFF', 16), 255n);
  assert.equal(fromBase('0b1010', 2), 10n);
  assert.equal(fromBase('0o17', 8), 15n);
  assert.equal(fromBase('-1_0000', 2), -16n);
  assert.equal(fromBase('+7', 10), 7n);
  assert.equal(fromBase('  42  ', 10), 42n);
  assert.equal(fromBase('z', 36), 35n);
  assert.equal(fromBase('0x1', 36), 1189n); // 'x' is a digit in base 36, so 0x is not a prefix there
  assert.equal(fromBase('1' + '0'.repeat(25), 16), 2n ** 100n);
});

test('toBase and fromBase are inverses in every base', () => {
  for (const n of [0n, 1n, 35n, 255n, 65535n, 2n ** 64n - 1n, -(2n ** 70n) - 7n, 10n ** 40n]) {
    for (let base = 2; base <= 36; base++) assert.equal(fromBase(toBase(n, base), base), n, `${n} in base ${base}`);
  }
  assert.equal(fromBase(toBase(0xdeadbeef, 16, { prefix: true, group: 4 }), 16), 0xdeadbeefn);
});

test('fromBase rejects bad digits, bad separators and empty text', () => {
  assert.throws(() => fromBase('2', 2), (err) => err instanceof BaseError && err.message === "'2' is not a digit in base 2");
  assert.throws(() => fromBase('g', 16), /'g' is not a digit in base 16/);
  assert.throws(() => fromBase('1.5', 10), /'\.' is not a digit/);
  assert.throws(() => fromBase('1 0', 10), /' ' is not a digit/);
  assert.throws(() => fromBase('1__0', 2), /'_' may only separate digits/);
  assert.throws(() => fromBase('_1', 2), /'_' may only separate digits/);
  assert.throws(() => fromBase('1_', 2), /'_' may only separate digits/);
  assert.throws(() => fromBase('', 10), /no digits in ''/);
  assert.throws(() => fromBase('-', 10), /no digits/);
  assert.throws(() => fromBase('0x', 16), /no digits/);
  assert.throws(() => fromBase('1'.repeat(10001), 10), /more than 10000 characters/);
  assert.throws(() => fromBase(10, 10), TypeError);
  assert.throws(() => fromBase('10', 99), BaseError);
});

test('parseInteger detects 0x, 0b and 0o prefixes', () => {
  assert.equal(parseInteger('255'), 255n);
  assert.equal(parseInteger('0xff'), 255n);
  assert.equal(parseInteger('0XFF'), 255n);
  assert.equal(parseInteger('-0b1010'), -10n);
  assert.equal(parseInteger('0o777'), 511n);
  assert.equal(parseInteger('1_000_000'), 1000000n);
  assert.equal(parseInteger('0xdead_beef'), 0xdeadbeefn);
  assert.equal(parseInteger('007'), 7n);
  assert.equal(parseInteger('0'), 0n);
  assert.equal(parseInteger('0xffffffffffffffffffff'), 2n ** 80n - 1n);
});

test('parseInteger rejects malformed literals', () => {
  for (const bad of ['', 'abc', '0x', '0xg', '0b2', '0o8', '1.5', '12ab', '0x_1', '1e3']) {
    assert.throws(() => parseInteger(bad), BaseError, JSON.stringify(bad));
  }
  assert.throws(() => parseInteger(255), TypeError);
});

test('toUnsigned wraps into a fixed width and toSigned reads two\'s complement', () => {
  assert.equal(toUnsigned(-1, 8), 255n);
  assert.equal(toUnsigned(-128, 8), 128n);
  assert.equal(toUnsigned(256, 8), 0n);
  assert.equal(toUnsigned(5, 8), 5n);
  assert.equal(toUnsigned(-1, 64), 2n ** 64n - 1n);
  assert.equal(toSigned(255, 8), -1n);
  assert.equal(toSigned(128, 8), -128n);
  assert.equal(toSigned(127, 8), 127n);
  assert.equal(toSigned(2n ** 64n - 1n, 64), -1n);
  assert.equal(toSigned(1, 1), -1n);
  for (const n of [-128n, -1n, 0n, 1n, 127n]) assert.equal(toSigned(toUnsigned(n, 8), 8), n);
  assert.equal(toBase(toUnsigned(-2, 16), 16, { prefix: true }), '0xfffe');
});

test('width arguments are validated', () => {
  assert.throws(() => toUnsigned(1, 0), (err) => err instanceof BaseError && err.message === 'bits must be between 1 and 1024, got 0');
  assert.throws(() => toSigned(1, 1025), BaseError);
  assert.throws(() => toUnsigned(1, 8.5), TypeError);
  assert.throws(() => toUnsigned(1, '8'), TypeError);
  assert.doesNotThrow(() => toUnsigned(1, 1024));
});

test('bitAnd, bitOr and bitXor', () => {
  assert.equal(bitAnd(0b1100, 0b1010), 0b1000n);
  assert.equal(bitOr(0b1100, 0b1010), 0b1110n);
  assert.equal(bitXor(0b1100, 0b1010), 0b0110n);
  assert.equal(bitAnd(0xff, 0x0f), 0x0fn);
  assert.equal(bitXor(5, 5), 0n);
  assert.equal(bitOr(0, 0), 0n);
  assert.equal(bitAnd(-1, 255), 255n);
  assert.equal(bitOr(-256, 255), -1n);
  assert.equal(bitXor(2n ** 100n, 1), 2n ** 100n + 1n);
  assert.equal(bitAnd(2n ** 100n - 1n, 2n ** 64n - 1n), 2n ** 64n - 1n);
});

test('bitNot works on unlimited or fixed width', () => {
  assert.equal(bitNot(5), -6n);
  assert.equal(bitNot(-1), 0n);
  assert.equal(bitNot(0), -1n);
  assert.equal(bitNot(5, 8), 250n);
  assert.equal(bitNot(0, 8), 255n);
  assert.equal(bitNot(255, 8), 0n);
  assert.equal(bitNot(bitNot(1234, 32), 32), 1234n);
  assert.equal(bitNot(bitNot(1234)), 1234n);
  assert.equal(bitNot(0, 64), 2n ** 64n - 1n);
});

test('shifts multiply and floor-divide by powers of two', () => {
  assert.equal(shiftLeft(1, 10), 1024n);
  assert.equal(shiftLeft(3, 0), 3n);
  assert.equal(shiftLeft(1, 100), 2n ** 100n);
  assert.equal(shiftLeft(-3, 2), -12n);
  assert.equal(shiftRight(1024, 3), 128n);
  assert.equal(shiftRight(5, 1), 2n);
  assert.equal(shiftRight(-5, 1), -3n);
  assert.equal(shiftRight(-1, 50), -1n);
  assert.equal(shiftRight(2n ** 100n, 100), 1n);
  assert.throws(() => shiftLeft(1, -1), (err) => err instanceof BaseError && err.message === 'shift count must be between 0 and 100000, got -1');
  assert.throws(() => shiftLeft(1, 100001), BaseError);
  assert.throws(() => shiftRight(1, 1.5), TypeError);
});

test('popcount and bitLength', () => {
  assert.equal(popcount(0), 0n);
  assert.equal(popcount(255), 8n);
  assert.equal(popcount(0b101010), 3n);
  assert.equal(popcount(2n ** 100n - 1n), 100n);
  assert.equal(popcount(2n ** 100n), 1n);
  assert.equal(bitLength(0), 0n);
  assert.equal(bitLength(1), 1n);
  assert.equal(bitLength(255), 8n);
  assert.equal(bitLength(256), 9n);
  assert.equal(bitLength(2n ** 100n), 101n);
  assert.throws(() => popcount(-1), (err) => err instanceof BaseError && err.message === 'n must not be negative, got -1');
  assert.throws(() => bitLength(-8), BaseError);
});

test('bitwise identities hold', () => {
  for (const [a, b] of [[0b1011, 0b0110], [255, 1], [123456789n, 987654321n], [2n ** 70n + 5n, 2n ** 69n + 3n]]) {
    assert.equal(bitXor(a, b), bitAnd(bitOr(a, b), bitNot(bitAnd(a, b))));
    assert.equal(bitOr(a, b) + bitAnd(a, b), BigInt(a) + BigInt(b));
    assert.equal(bitNot(bitAnd(a, b)), bitOr(bitNot(a), bitNot(b))); // De Morgan
    assert.equal(popcount(bitXor(a, b)), popcount(a) + popcount(b) - 2n * popcount(bitAnd(a, b)));
  }
  assert.equal(shiftLeft(7, 4), 7n * 16n);
});

test('wrong argument types throw TypeError', () => {
  for (const bad of ['5', null, undefined, 2.5, NaN, {}]) {
    assert.throws(() => bitAnd(bad, 1), TypeError, String(bad));
    assert.throws(() => popcount(bad), TypeError, String(bad));
    assert.throws(() => toUnsigned(bad, 8), TypeError, String(bad));
  }
});

test('repl :hex, :bin, :oct and :dec convert between bases', () => {
  const { stdout, stderr, code } = runRepl(':hex 255\n:bin 10\n:oct 8\n:dec 0xff\n:dec -0b1010\n:hex 2^40\n:dec 1_000\n:hex 0b1111\n:hex -255\n:hex 18446744073709551616\n');
  assert.equal(stdout, '0xff\n0b1010\n0o10\n255\n-10\n0x10000000000\n1000\n0xf\n-0xff\n0x10000000000000000\n');
  assert.equal(stderr, '');
  assert.equal(code, 0);
});

test('repl base commands use variables, also in exact mode, and leave ans alone', () => {
  for (const args of [[], ['--exact']]) {
    const { stdout, stderr } = runRepl('k = 3\n2 + 2\n:bin k * 5\n:hex ans\nans\n', args);
    assert.equal(stdout, 'k = 3\n4\n0b1111\n0x4\n4\n');
    assert.equal(stderr, '');
  }
});

test('repl number-theory commands accept prefixed literals too', () => {
  const { stdout } = runRepl(':factor 0x168\n:gcd 0b1100, 0xa\n');
  assert.equal(stdout, '2^3 * 3^2 * 5\n2\n');
});

test('repl base commands report errors on stderr and keep going', () => {
  const { stdout, stderr } = runRepl(':hex\n:dec 0b2\n:hex 1.5\n:bin foo\n:oct 0x\n1 + 1\n');
  assert.equal(stdout, '2\n');
  assert.deepEqual(stderr.trim().split('\n'), [
    'error: usage: :hex <integer>',
    "error: '2' is not a digit in base 2",
    "error: '1.5' is not an integer",
    "error: undefined variable 'foo'",
    "error: no digits in '0x'",
  ]);
});

test('repl :help mentions the base commands', () => {
  const help = runRepl(':help\n').stdout;
  assert.ok(help.includes(':hex N | :bin N | :oct N | :dec N'));
});
