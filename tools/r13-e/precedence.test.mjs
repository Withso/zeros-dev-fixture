import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, calculate } from './calc.mjs';

// AST helpers
const n = (value) => ({ type: 'num', value });
const v = (name) => ({ type: 'var', name });
const neg = (arg) => ({ type: 'unary', op: '-', arg });
const bin = (op, left, right) => ({ type: 'binary', op, left, right });
const call = (name, ...args) => ({ type: 'call', name, args });

test('* binds tighter than + on either side', () => {
  assert.deepEqual(parse('1 + 2 * 3'), bin('+', n(1), bin('*', n(2), n(3))));
  assert.deepEqual(parse('2 * 3 + 1'), bin('+', bin('*', n(2), n(3)), n(1)));
  assert.deepEqual(parse('1 * 2 + 3 * 4'), bin('+', bin('*', n(1), n(2)), bin('*', n(3), n(4))));
  assert.equal(calculate('1 + 2 * 3'), 7);
  assert.equal(calculate('2 * 3 + 1'), 7);
  assert.equal(calculate('1 * 2 + 3 * 4'), 14);
});

test('/ binds tighter than - on either side', () => {
  assert.deepEqual(parse('10 - 6 / 3'), bin('-', n(10), bin('/', n(6), n(3))));
  assert.equal(calculate('10 - 6 / 3'), 8);
  assert.equal(calculate('6 / 3 - 1'), 1);
});

test('^ binds tighter than * and /', () => {
  assert.deepEqual(parse('2 * 3 ^ 2'), bin('*', n(2), bin('^', n(3), n(2))));
  assert.deepEqual(parse('3 ^ 2 * 2'), bin('*', bin('^', n(3), n(2)), n(2)));
  assert.equal(calculate('2 * 3 ^ 2'), 18);
  assert.equal(calculate('3 ^ 2 * 2'), 18);
  assert.equal(calculate('16 / 2 ^ 3'), 2);
  assert.equal(calculate('2 ^ 3 / 4'), 2);
});

test('^ binds tighter than + and -', () => {
  assert.equal(calculate('1 + 2 ^ 3'), 9);
  assert.equal(calculate('2 ^ 3 - 1'), 7);
  assert.equal(calculate('10 - 2 ^ 3'), 2);
});

test('+ and - are left-associative', () => {
  assert.deepEqual(parse('10 - 3 + 2'), bin('+', bin('-', n(10), n(3)), n(2)));
  assert.equal(calculate('10 - 3 + 2'), 9);
  assert.equal(calculate('1 + 2 - 3'), 0);
});

test('a chain of subtractions groups from the left', () => {
  assert.deepEqual(parse('20 - 5 - 3 - 2'), bin('-', bin('-', bin('-', n(20), n(5)), n(3)), n(2)));
  assert.equal(calculate('20 - 5 - 3 - 2'), 10);
});

test('* and / share a level and are left-associative', () => {
  assert.deepEqual(parse('8 / 2 * 4'), bin('*', bin('/', n(8), n(2)), n(4)));
  assert.deepEqual(parse('2 * 8 / 4'), bin('/', bin('*', n(2), n(8)), n(4)));
  assert.equal(calculate('8 / 2 * 4'), 16);
  assert.equal(calculate('2 * 8 / 4'), 4);
});

test('a chain of divisions groups from the left', () => {
  assert.deepEqual(parse('64 / 4 / 4 / 2'), bin('/', bin('/', bin('/', n(64), n(4)), n(4)), n(2)));
  assert.equal(calculate('64 / 4 / 4 / 2'), 2);
});

test('^ is right-associative', () => {
  assert.deepEqual(parse('2 ^ 3 ^ 2'), bin('^', n(2), bin('^', n(3), n(2))));
  assert.equal(calculate('2 ^ 3 ^ 2'), 512);
  assert.notEqual(calculate('2 ^ 3 ^ 2'), calculate('(2 ^ 3) ^ 2'));
});

test('longer ^ chains nest to the right', () => {
  assert.deepEqual(parse('2 ^ 2 ^ 2 ^ 2'), bin('^', n(2), bin('^', n(2), bin('^', n(2), n(2)))));
  assert.equal(calculate('2 ^ 2 ^ 3'), 256);
  assert.equal(calculate('2 ^ 2 ^ 2 ^ 2'), 65536);
});

test('unary minus binds looser than ^ on its operand', () => {
  assert.deepEqual(parse('-2 ^ 2'), neg(bin('^', n(2), n(2))));
  assert.equal(calculate('-2 ^ 2'), -4);
  assert.equal(calculate('(-2) ^ 2'), 4);
  assert.equal(calculate('--2 ^ 2'), 4);
});

test('unary minus binds tighter than * and /', () => {
  assert.deepEqual(parse('-2 * 3'), bin('*', neg(n(2)), n(3)));
  assert.deepEqual(parse('-6 / 3'), bin('/', neg(n(6)), n(3)));
  assert.equal(calculate('-2 * 3'), -6);
  assert.equal(calculate('-2 * -3'), 6);
  assert.equal(calculate('-6 / 3'), -2);
  assert.equal(calculate('6 / -3'), -2);
});

test('the exponent of ^ may carry its own sign', () => {
  assert.deepEqual(parse('2 ^ -2'), bin('^', n(2), neg(n(2))));
  assert.deepEqual(parse('2 ^ -2 ^ 2'), bin('^', n(2), neg(bin('^', n(2), n(2)))));
  assert.equal(calculate('2 ^ -2'), 0.25);
  assert.equal(calculate('2 ^ -2 ^ 2'), 0.0625);
  assert.equal(calculate('2 ^ +2'), 4);
});

test('unary minus sits between ^ and * when all three meet', () => {
  assert.deepEqual(parse('-3 ^ 2 * 2'), bin('*', neg(bin('^', n(3), n(2))), n(2)));
  assert.deepEqual(parse('2 * -3 ^ 2'), bin('*', n(2), neg(bin('^', n(3), n(2)))));
  assert.equal(calculate('-3 ^ 2 * 2'), -18);
  assert.equal(calculate('2 * -3 ^ 2'), -18);
});

test('unary signs work as operands of binary + and -', () => {
  assert.deepEqual(parse('5 - -2'), bin('-', n(5), neg(n(2))));
  assert.equal(calculate('5 - -2'), 7);
  assert.equal(calculate('5 + -2'), 3);
  assert.equal(calculate('5 - +2'), 3);
  assert.equal(calculate('5 * -2'), -10);
});

test('parentheses override every precedence level', () => {
  assert.equal(calculate('(1 + 2) * 3'), 9);
  assert.equal(calculate('2 * (3 + 4)'), 14);
  assert.equal(calculate('(2 + 3) ^ 2'), 25);
  assert.equal(calculate('2 ^ (1 + 2)'), 8);
  assert.equal(calculate('-(1 + 2)'), -3);
  assert.equal(calculate('(10 - 3) - 2'), 5);
  assert.equal(calculate('10 - (3 - 2)'), 9);
  assert.equal(calculate('100 / (10 / 5)'), 50);
  assert.equal(calculate('100 / 10 / 5'), 2);
});

test('parentheses change the grouping of a ^ chain', () => {
  assert.deepEqual(parse('(2 ^ 3) ^ 2'), bin('^', bin('^', n(2), n(3)), n(2)));
  assert.deepEqual(parse('2 ^ (3 ^ 2)'), parse('2 ^ 3 ^ 2'));
  assert.equal(calculate('(2 ^ 3) ^ 2'), 64);
});

test('a mixed expression honours every rule at once', () => {
  assert.deepEqual(
    parse('2 + 3 * 4 ^ 2 / 8 - 1'),
    bin('-', bin('+', n(2), bin('/', bin('*', n(3), bin('^', n(4), n(2))), n(8))), n(1)),
  );
  assert.equal(calculate('2 + 3 * 4 ^ 2 / 8 - 1'), 7);
  assert.equal(calculate('x + y * z ^ 2', { x: 1, y: 2, z: 3 }), 19);
  assert.equal(calculate('-x ^ 2 + y * z', { x: 1, y: 2, z: 3 }), 5);
  assert.deepEqual(parse('x + y * z'), bin('+', v('x'), bin('*', v('y'), v('z'))));
});

test('function calls bind tighter than every operator', () => {
  assert.deepEqual(parse('-min(2, 3) ^ 2'), neg(bin('^', call('min', n(2), n(3)), n(2))));
  assert.deepEqual(parse('2 * max(1, 2) + 1'), bin('+', bin('*', n(2), call('max', n(1), n(2))), n(1)));
  assert.equal(calculate('2 * max(1, 2) ^ 2'), 8);
  assert.equal(calculate('-min(2, 3) ^ 2'), -4);
  assert.equal(calculate('sqrt(16) ^ 2'), 16);
  assert.equal(calculate('2 ^ sqrt(4)'), 4);
});

test('each call argument is a full expression and commas separate them', () => {
  assert.deepEqual(
    parse('max(1 + 2 * 3, 2 ^ 3 ^ 2 / 256)'),
    call('max', bin('+', n(1), bin('*', n(2), n(3))), bin('/', bin('^', n(2), bin('^', n(3), n(2))), n(256))),
  );
  assert.equal(calculate('max(1 + 2 * 3, 2 ^ 3 ^ 2 / 256)'), 7);
  assert.equal(calculate('min(10 - 3 - 2, 2 * 3)'), 5);
  assert.equal(calculate('max(-2 ^ 2, 1)'), 1);
  assert.equal(calculate('max((-2) ^ 2, 1)'), 4);
});
