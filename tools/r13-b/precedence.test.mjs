import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { calculate, parse } from './calc.mjs';

const num = (value) => ({ type: 'num', value });
const variable = (name) => ({ type: 'var', name });
const neg = (arg) => ({ type: 'unary', op: '-', arg });
const bin = (op, left, right) => ({ type: 'binary', op, left, right });

describe('precedence: tighter operators group first', () => {
  test('* binds tighter than + (in both orders)', () => {
    assert.equal(calculate('2 + 3 * 4'), 14);
    assert.equal(calculate('2 * 3 + 4'), 10);
    assert.deepEqual(parse('2 + 3 * 4'), bin('+', num(2), bin('*', num(3), num(4))));
  });

  test('/ binds tighter than - (in both orders)', () => {
    assert.equal(calculate('10 - 6 / 3'), 8);
    assert.equal(calculate('6 / 3 - 10'), -8);
    assert.deepEqual(parse('10 - 6 / 3'), bin('-', num(10), bin('/', num(6), num(3))));
  });

  test('^ binds tighter than * (in both orders)', () => {
    assert.equal(calculate('2 * 3 ^ 2'), 18);
    assert.equal(calculate('2 ^ 3 * 2'), 16);
    assert.deepEqual(parse('2 * 3 ^ 2'), bin('*', num(2), bin('^', num(3), num(2))));
    assert.deepEqual(parse('2 ^ 3 * 2'), bin('*', bin('^', num(2), num(3)), num(2)));
  });

  test('^ binds tighter than /', () => {
    assert.equal(calculate('100 / 10 ^ 2'), 1);
    assert.equal(calculate('16 / 2 ^ 3'), 2);
  });

  test('unary minus binds looser than ^: -x^2 is -(x^2)', () => {
    assert.equal(calculate('-3 ^ 2'), -9);
    assert.equal(calculate('-2 ^ 3'), -8);
    assert.deepEqual(parse('-2 ^ 2'), neg(bin('^', num(2), num(2))));
  });

  test('unary minus binds tighter than * and /', () => {
    assert.equal(calculate('-2 * 3'), -6);
    assert.equal(calculate('-8 / 2'), -4);
    assert.deepEqual(parse('-2 * 3'), bin('*', neg(num(2)), num(3)));
  });

  test('unary minus binds tighter than + and -', () => {
    assert.equal(calculate('-1 + 2'), 1);
    assert.equal(calculate('2 - -1'), 3);
    assert.deepEqual(parse('-1 + 2'), bin('+', neg(num(1)), num(2)));
    assert.deepEqual(parse('2 - -1'), bin('-', num(2), neg(num(1))));
  });

  test('parentheses override every level', () => {
    assert.equal(calculate('(2 + 3) * 4'), 20);
    assert.equal(calculate('2 * (3 + 4)'), 14);
    assert.equal(calculate('(2 + 3) ^ 2'), 25);
    assert.equal(calculate('-(2 + 3) ^ 2'), -25);
    assert.equal(calculate('(-2) ^ 2'), 4);
  });

  test('all levels mixed: 1 + 2 * 3 ^ 2 - 4 / 2', () => {
    assert.equal(calculate('1 + 2 * 3 ^ 2 - 4 / 2'), 17);
    assert.deepEqual(
      parse('1 + 2 * 3 ^ 2 - 4 / 2'),
      bin(
        '-',
        bin('+', num(1), bin('*', num(2), bin('^', num(3), num(2)))),
        bin('/', num(4), num(2)),
      ),
    );
  });

  test('function calls are primaries and bind tighter than any operator', () => {
    assert.equal(calculate('2 * sqrt(16) ^ 2'), 32);
    assert.equal(calculate('-sqrt(9) ^ 2'), -9);
    assert.equal(calculate('max(1, 2) ^ 3'), 8);
    assert.equal(calculate('2 ^ max(1, 2)'), 4);
    assert.equal(calculate('1 + max(1, 2) * 3'), 7);
  });

  test('the same rules apply to variables', () => {
    const vars = { a: 1, b: 2, c: 3, d: 2 };
    assert.equal(calculate('a + b * c ^ d', vars), 19);
    assert.equal(calculate('(a + b) * c ^ d', vars), 27);
    assert.equal(calculate('-c ^ d', vars), -9);
    assert.deepEqual(parse('a + b * c'), bin('+', variable('a'), bin('*', variable('b'), variable('c'))));
  });
});

describe('associativity: equal-precedence operators', () => {
  test('- is left-associative: 10 - 3 - 2 is (10 - 3) - 2', () => {
    assert.equal(calculate('10 - 3 - 2'), 5);
    assert.deepEqual(parse('10 - 3 - 2'), bin('-', bin('-', num(10), num(3)), num(2)));
  });

  test('/ is left-associative: 64 / 8 / 2 is (64 / 8) / 2', () => {
    assert.equal(calculate('64 / 8 / 2'), 4);
    assert.equal(calculate('100 / 10 / 5'), 2);
    assert.deepEqual(parse('64 / 8 / 2'), bin('/', bin('/', num(64), num(8)), num(2)));
  });

  test('+ and - mix left to right: 1 - 2 + 3 is (1 - 2) + 3', () => {
    assert.equal(calculate('1 - 2 + 3'), 2);
    assert.equal(calculate('10 - 4 + 1 - 2'), 5);
    assert.deepEqual(parse('1 - 2 + 3'), bin('+', bin('-', num(1), num(2)), num(3)));
  });

  test('* and / mix left to right: 8 / 2 * 4 is (8 / 2) * 4', () => {
    assert.equal(calculate('8 / 2 * 4'), 16);
    assert.equal(calculate('12 / 3 * 2'), 8);
    assert.deepEqual(parse('8 / 2 * 4'), bin('*', bin('/', num(8), num(2)), num(4)));
  });

  test('^ is right-associative: 2 ^ 2 ^ 3 is 2 ^ (2 ^ 3)', () => {
    assert.equal(calculate('2 ^ 3 ^ 2'), 512);
    assert.equal(calculate('2 ^ 2 ^ 3'), 256);
    assert.deepEqual(parse('2 ^ 2 ^ 3'), bin('^', num(2), bin('^', num(2), num(3))));
  });

  test('a longer ^ chain nests to the right: 2 ^ 2 ^ 2 ^ 2 is 65536', () => {
    assert.equal(calculate('2 ^ 2 ^ 2 ^ 2'), 65536);
    assert.deepEqual(
      parse('2 ^ 2 ^ 2 ^ 2'),
      bin('^', num(2), bin('^', num(2), bin('^', num(2), num(2)))),
    );
  });

  test('a negative exponent is allowed and absorbs a following ^: 2 ^ -2 ^ 2 is 2 ^ -(2 ^ 2)', () => {
    assert.equal(calculate('2 ^ -2'), 0.25);
    assert.equal(calculate('2 ^ -2 ^ 2'), 0.0625);
    assert.deepEqual(parse('2 ^ -2 ^ 2'), bin('^', num(2), neg(bin('^', num(2), num(2)))));
  });

  test('repeated unary minus nests: ---2 is -2 and --2 ^ 2 is -(-(2 ^ 2))', () => {
    assert.equal(calculate('---2'), -2);
    assert.equal(calculate('--2 ^ 2'), 4);
    assert.deepEqual(parse('--2 ^ 2'), neg(neg(bin('^', num(2), num(2)))));
  });

  test('every expression parses to the same tree as its fully parenthesised form', () => {
    const pairs = [
      ['1 + 2 * 3', '1 + (2 * 3)'],
      ['1 - 2 - 3', '(1 - 2) - 3'],
      ['8 / 2 * 4', '(8 / 2) * 4'],
      ['2 ^ 3 ^ 2', '2 ^ (3 ^ 2)'],
      ['-2 ^ 2', '-(2 ^ 2)'],
      ['2 * 3 ^ 2 + 1', '(2 * (3 ^ 2)) + 1'],
      ['1 - 2 * 3 / 4 + 5', '((1 - ((2 * 3) / 4)) + 5)'],
      ['2 ^ -2 ^ 2', '2 ^ (-(2 ^ 2))'],
      ['-a * -b ^ c', '(-a) * (-(b ^ c))'],
    ];
    for (const [plain, explicit] of pairs) {
      assert.deepEqual(parse(plain), parse(explicit), `${plain}  vs  ${explicit}`);
    }
  });
});
