import test from 'node:test';
import assert from 'node:assert/strict';
import { calc } from './calc.mjs';
import { parse } from './parser.mjs';

const num = (value) => ({ type: 'num', value });
const bin = (op, left, right) => ({ type: 'binary', op, left, right });
const neg = (arg) => ({ type: 'unary', op: '-', arg });

// ----------------------------------------------------------- precedence

test('precedence: * binds tighter than + on either side', () => {
  assert.deepEqual(parse('1+2*3'), bin('+', num(1), bin('*', num(2), num(3))));
  assert.deepEqual(parse('2*3+1'), bin('+', bin('*', num(2), num(3)), num(1)));
  assert.equal(calc('1+2*3'), 7);
  assert.equal(calc('2*3+1'), 7);
});

test('precedence: / binds tighter than -', () => {
  assert.deepEqual(parse('10-6/3'), bin('-', num(10), bin('/', num(6), num(3))));
  assert.equal(calc('10-6/3'), 8);
});

test('precedence: ^ binds tighter than * and /', () => {
  assert.deepEqual(parse('2*3^2'), bin('*', num(2), bin('^', num(3), num(2))));
  assert.equal(calc('2*3^2'), 18);
  assert.equal(calc('16/2^2'), 4);
  assert.equal(calc('3^2*2'), 18);
});

test('precedence: unary minus binds looser than ^', () => {
  assert.deepEqual(parse('-2^2'), neg(bin('^', num(2), num(2))));
  assert.equal(calc('-2^2'), -4);
  assert.equal(calc('--2^2'), 4);
  assert.equal(calc('(-2)^2'), 4);
});

test('precedence: unary minus binds tighter than * and /', () => {
  assert.deepEqual(parse('-2*3'), bin('*', neg(num(2)), num(3)));
  assert.equal(calc('-2*3'), -6);
  assert.equal(calc('-8/2'), -4);
});

test('precedence: unary operators are allowed after binary operators', () => {
  assert.equal(calc('3*-2'), -6);
  assert.equal(calc('3--2'), 5);
  assert.equal(calc('3+-2'), 1);
  assert.equal(calc('3-+2'), 1);
});

test('precedence: unary minus, ^ and * together', () => {
  assert.deepEqual(parse('-2^2*3'), bin('*', neg(bin('^', num(2), num(2))), num(3)));
  assert.equal(calc('-2^2*3'), -12);
});

test('precedence: a long mixed expression', () => {
  assert.equal(calc('1 + 2 * 3 ^ 2 - 8 / 4 / 2'), 18);
  assert.equal(calc('2 + 3 * 4 - 6 / 2 ^ 1'), 11);
});

test('precedence: parentheses override every level', () => {
  assert.equal(calc('(1+2)*3'), 9);
  assert.equal(calc('2*(3+4)'), 14);
  assert.equal(calc('(2+3)^2'), 25);
  assert.equal(calc('-(2+3)'), -5);
  assert.equal(calc('(10-4)-3'), 3);
  assert.equal(calc('10-(4-3)'), 9);
});

// -------------------------------------------------------- associativity

test('associativity: + is left-associative', () => {
  assert.deepEqual(parse('1+2+3'), bin('+', bin('+', num(1), num(2)), num(3)));
});

test('associativity: - is left-associative', () => {
  assert.deepEqual(parse('10-4-3'), bin('-', bin('-', num(10), num(4)), num(3)));
  assert.equal(calc('10-4-3'), 3);
  assert.equal(calc('10-(4-3)'), 9);
});

test('associativity: + and - mix strictly left to right', () => {
  assert.equal(calc('10-4+3'), 9);
  assert.equal(calc('1-2+3-4'), -2);
  assert.deepEqual(parse('1-2+3'), bin('+', bin('-', num(1), num(2)), num(3)));
});

test('associativity: * is left-associative', () => {
  assert.deepEqual(parse('2*3*4'), bin('*', bin('*', num(2), num(3)), num(4)));
  assert.equal(calc('2*3*4'), 24);
});

test('associativity: / is left-associative', () => {
  assert.deepEqual(parse('100/10/5'), bin('/', bin('/', num(100), num(10)), num(5)));
  assert.equal(calc('100/10/5'), 2);
  assert.equal(calc('100/(10/5)'), 50);
});

test('associativity: * and / mix strictly left to right', () => {
  assert.equal(calc('8/4*2'), 4);
  assert.equal(calc('2*8/4'), 4);
  assert.deepEqual(parse('8/4*2'), bin('*', bin('/', num(8), num(4)), num(2)));
});

test('associativity: ^ is right-associative', () => {
  assert.deepEqual(parse('2^3^2'), bin('^', num(2), bin('^', num(3), num(2))));
  assert.equal(calc('2^3^2'), 512);
  assert.equal(calc('(2^3)^2'), 64);
});

test('associativity: a chain of three ^ nests to the right', () => {
  assert.deepEqual(parse('2^2^3^1'), bin('^', num(2), bin('^', num(2), bin('^', num(3), num(1)))));
  assert.equal(calc('2^2^3'), 256);
  assert.equal(calc('2^1^5'), 2);
});

test('associativity: a unary operator in an exponent covers the rest of the power chain', () => {
  assert.deepEqual(parse('2^-2^2'), bin('^', num(2), neg(bin('^', num(2), num(2)))));
  assert.equal(calc('2^-2^2'), 0.0625);
});

test('associativity: stacked unary operators nest to the right', () => {
  assert.deepEqual(parse('--3'), neg(neg(num(3))));
  assert.equal(calc('---3'), -3);
  assert.equal(calc('-+-3'), 3);
});

test('associativity: operators of equal precedence ignore whitespace', () => {
  assert.equal(calc('  10 -   4 -3  '), 3);
  assert.equal(calc('100 /10/ 5'), 2);
  assert.equal(calc('2 ^3 ^ 2'), 512);
});
