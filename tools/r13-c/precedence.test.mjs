import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, calculate } from './calc.mjs';

const num = (value) => ({ type: 'num', value });
const v = (name) => ({ type: 'var', name });
const bin = (op, left, right) => ({ type: 'binary', op, left, right });
const neg = (operand) => ({ type: 'unary', op: '-', operand });
const pos = (operand) => ({ type: 'unary', op: '+', operand });
const call = (name, ...args) => ({ type: 'call', name, args });

// ------------------------------------------------------ precedence between levels

test('precedence: * binds tighter than +', () => {
  assert.deepEqual(parse('2+3*4'), bin('+', num(2), bin('*', num(3), num(4))));
  assert.deepEqual(parse('2*3+4'), bin('+', bin('*', num(2), num(3)), num(4)));
  assert.equal(calculate('2+3*4'), 14);
  assert.equal(calculate('2*3+4'), 10);
});

test('precedence: / binds tighter than -', () => {
  assert.deepEqual(parse('10-6/2'), bin('-', num(10), bin('/', num(6), num(2))));
  assert.equal(calculate('10-6/2'), 7);
  assert.equal(calculate('6/2-10'), -7);
});

test('precedence: ^ binds tighter than *', () => {
  assert.deepEqual(parse('2*3^2'), bin('*', num(2), bin('^', num(3), num(2))));
  assert.deepEqual(parse('3^2*2'), bin('*', bin('^', num(3), num(2)), num(2)));
  assert.equal(calculate('2*3^2'), 18);
  assert.equal(calculate('3^2*2'), 18);
});

test('precedence: ^ binds tighter than /', () => {
  assert.deepEqual(parse('18/3^2'), bin('/', num(18), bin('^', num(3), num(2))));
  assert.equal(calculate('18/3^2'), 2);
  assert.equal(calculate('3^2/18'), 0.5);
});

// ------------------------------------------------------------ left associativity

test('associativity: + and - group to the left in the AST', () => {
  assert.deepEqual(parse('1+2+3'), bin('+', bin('+', num(1), num(2)), num(3)));
  assert.deepEqual(parse('1-2-3'), bin('-', bin('-', num(1), num(2)), num(3)));
});

test('associativity: a chain of subtractions is not grouped to the right', () => {
  assert.equal(calculate('10-3-2'), 5);
  assert.equal(calculate('10-(3-2)'), 9);
  assert.equal(calculate('20-5-5-5'), 5);
});

test('associativity: * and / group to the left in the AST', () => {
  assert.deepEqual(parse('2*3*4'), bin('*', bin('*', num(2), num(3)), num(4)));
  assert.deepEqual(parse('8/4/2'), bin('/', bin('/', num(8), num(4)), num(2)));
});

test('associativity: a chain of divisions is not grouped to the right', () => {
  assert.equal(calculate('100/10/5'), 2);
  assert.equal(calculate('100/(10/5)'), 50);
  assert.equal(calculate('64/2/2/2'), 8);
});

test('associativity: + and - mix strictly left to right', () => {
  assert.deepEqual(parse('1-2+3'), bin('+', bin('-', num(1), num(2)), num(3)));
  assert.equal(calculate('1-2+3'), 2);
  assert.equal(calculate('1+2-3'), 0);
});

test('associativity: * and / mix strictly left to right', () => {
  assert.deepEqual(parse('8/2*4'), bin('*', bin('/', num(8), num(2)), num(4)));
  assert.equal(calculate('8/2*4'), 16);
  assert.equal(calculate('8*2/4'), 4);
});

// ----------------------------------------------------------- right associativity

test('associativity: ^ groups to the right in the AST', () => {
  assert.deepEqual(parse('2^3^2'), bin('^', num(2), bin('^', num(3), num(2))));
  assert.deepEqual(parse('2^3^4^5'), bin('^', num(2), bin('^', num(3), bin('^', num(4), num(5)))));
});

test('associativity: ^ chains evaluate right to left', () => {
  assert.equal(calculate('2^3^2'), 512);
  assert.equal(calculate('(2^3)^2'), 64);
  assert.equal(calculate('2^2^3'), 256);
});

// ----------------------------------------------------------------- unary operators

test('unary: minus binds looser than ^', () => {
  assert.deepEqual(parse('-2^2'), neg(bin('^', num(2), num(2))));
  assert.equal(calculate('-2^2'), -4);
  assert.equal(calculate('(-2)^2'), 4);
});

test('unary: minus binds tighter than * and /', () => {
  assert.deepEqual(parse('-2*3'), bin('*', neg(num(2)), num(3)));
  assert.deepEqual(parse('-8/4'), bin('/', neg(num(8)), num(4)));
  assert.equal(calculate('-2*3'), -6);
  assert.equal(calculate('-2^2*3'), -12);
});

test('unary: a sign is allowed in an exponent and applies to the whole power chain', () => {
  assert.deepEqual(parse('2^-2'), bin('^', num(2), neg(num(2))));
  assert.equal(calculate('2^-2'), 0.25);
  assert.equal(calculate('2^-2^2'), 0.0625); // 2 ^ (-(2 ^ 2))
});

test('unary: signs stack and mix with binary operators', () => {
  assert.deepEqual(parse('--2'), neg(neg(num(2))));
  assert.deepEqual(parse('-+2'), neg(pos(num(2))));
  assert.equal(calculate('3--2'), 5);
  assert.equal(calculate('3-+2'), 1);
  assert.equal(calculate('--2^2'), 4);
  assert.equal(calculate('+2^2'), 4);
});

// ------------------------------------------------------------------ grouping & more

test('grouping: parentheses override every precedence level', () => {
  assert.equal(calculate('(2+3)*4'), 20);
  assert.equal(calculate('2*(3+4)'), 14);
  assert.equal(calculate('(2*3)^2'), 36);
  assert.equal(calculate('-(2+3)'), -5);
  assert.equal(calculate('(10-4)/(1+2)'), 2);
  assert.deepEqual(parse('(1+2)*3'), bin('*', bin('+', num(1), num(2)), num(3)));
});

test('function calls are primaries, so they bind tighter than every operator', () => {
  assert.deepEqual(parse('2*max(1,2)^2'), bin('*', num(2), bin('^', call('max', num(1), num(2)), num(2))));
  assert.deepEqual(parse('-sqrt(16)^2'), neg(bin('^', call('sqrt', num(16)), num(2))));
  assert.equal(calculate('2*max(1,2)^2'), 8);
  assert.equal(calculate('-sqrt(16)^2'), -16);
  assert.equal(calculate('2^max(1,2)'), 4);
  assert.equal(calculate('max(1,2)+min(3,4)*2'), 8);
});

test('variables follow the same precedence as numbers', () => {
  const vars = { a: 1, b: 2, c: 3, d: 2 };
  assert.deepEqual(
    parse('a+b*c^d'),
    bin('+', v('a'), bin('*', v('b'), bin('^', v('c'), v('d')))),
  );
  assert.equal(calculate('a+b*c^d', vars), 19);
  assert.equal(calculate('(a+b)*c^d', vars), 27);
  assert.equal(calculate('-c^d', vars), -9);
  assert.equal(calculate('a-b-c', vars), -4);
  assert.equal(calculate('c^d^a', vars), 9);
});

test('all levels combined in one expression', () => {
  assert.deepEqual(
    parse('1 + 2 * 3 ^ 2 - -4 / 2'),
    bin(
      '-',
      bin('+', num(1), bin('*', num(2), bin('^', num(3), num(2)))),
      bin('/', neg(num(4)), num(2)),
    ),
  );
  assert.equal(calculate('1 + 2 * 3 ^ 2 - -4 / 2'), 21);
  assert.equal(calculate('((1 + 2) * 3) ^ 2 - 4 / (2 - -2)'), 80);
});
