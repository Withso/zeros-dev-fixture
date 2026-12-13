import test from 'node:test';
import assert from 'node:assert/strict';
import { CalcError, calc, parse, parseStatement, prettify, unparse } from './calc.mjs';

const num = (value) => ({ type: 'num', value });
const v = (name) => ({ type: 'var', name });
const bin = (op, left, right) => ({ type: 'binary', op, left, right });
const un = (op, arg) => ({ type: 'unary', op, arg });
const call = (name, ...args) => ({ type: 'call', name, args });

// ------------------------------------------------------------- basics

test('format: numbers and variables print as written', () => {
  assert.equal(prettify('42'), '42');
  assert.equal(prettify('2.50'), '2.50');
  assert.equal(prettify('.5'), '.5');
  assert.equal(prettify('1e3'), '1e3');
  assert.equal(prettify('width_2'), 'width_2');
});

test('format: very long integer literals keep every digit', () => {
  assert.equal(prettify('123456789012345678901234567890+1'), '123456789012345678901234567890 + 1');
});

test('format: hand-built number nodes use their value; negatives are parenthesised', () => {
  assert.equal(unparse(num(3.5)), '3.5');
  assert.equal(unparse(num(-3)), '(-3)');
  assert.equal(unparse(bin('^', num(-2), num(2))), '(-2) ^ 2');
  assert.equal(unparse(bin('-', num(1), num(-2))), '1 - (-2)');
  assert.throws(() => unparse(num(NaN)), CalcError);
  assert.throws(() => unparse(num(Infinity)), CalcError);
});

test('format: spaces are normalised and the compact option removes them', () => {
  assert.equal(prettify('1+2*3'), '1 + 2 * 3');
  assert.equal(prettify('  1 +\t2   * 3 '), '1 + 2 * 3');
  assert.equal(prettify('1 + 2 * 3', { compact: true }), '1+2*3');
  assert.equal(prettify('max( 1 ,2 )', { compact: true }), 'max(1,2)');
  assert.equal(prettify('f(x, y) = x*y', { compact: true }), 'f(x,y)=x*y');
});

// -------------------------------------------------------- parentheses

test('format: redundant parentheses are dropped', () => {
  assert.equal(prettify('((4))'), '4');
  assert.equal(prettify('(1+2)+3'), '1 + 2 + 3');
  assert.equal(prettify('(2*3)+1'), '2 * 3 + 1');
  assert.equal(prettify('1-(2*3)'), '1 - 2 * 3');
  assert.equal(prettify('(2^3)*4'), '2 ^ 3 * 4');
});

test('format: necessary parentheses are kept', () => {
  assert.equal(prettify('(1+2)*3'), '(1 + 2) * 3');
  assert.equal(prettify('2*(3+4)'), '2 * (3 + 4)');
  assert.equal(prettify('(1+2)^2'), '(1 + 2) ^ 2');
  assert.equal(prettify('10/(2+3)'), '10 / (2 + 3)');
});

test('format: left-associative operators keep a parenthesised right operand', () => {
  assert.equal(prettify('1-(2-3)'), '1 - (2 - 3)');
  assert.equal(prettify('1-(2+3)'), '1 - (2 + 3)');
  assert.equal(prettify('8/(4/2)'), '8 / (4 / 2)');
  assert.equal(prettify('1+(2+3)'), '1 + (2 + 3)');
  assert.equal(prettify('(1-2)-3'), '1 - 2 - 3');
});

test('format: ^ is right-associative', () => {
  assert.equal(prettify('2^3^2'), '2 ^ 3 ^ 2');
  assert.equal(prettify('(2^3)^2'), '(2 ^ 3) ^ 2');
  assert.equal(prettify('2^(3^2)'), '2 ^ 3 ^ 2');
  assert.equal(prettify('2^(3*4)'), '2 ^ (3 * 4)');
});

test('format: unary minus and ^', () => {
  assert.equal(prettify('-2^2'), '-2 ^ 2');
  assert.equal(prettify('(-2)^2'), '(-2) ^ 2');
  assert.equal(prettify('-(2^2)'), '-2 ^ 2');
  assert.equal(prettify('2^-1'), '2 ^ -1');
  assert.equal(prettify('2^(-2^2)'), '2 ^ -2 ^ 2');
  assert.equal(prettify('2^(-(1+2))'), '2 ^ -(1 + 2)');
});

test('format: unary operators next to binary operators and each other', () => {
  assert.equal(prettify('3*-2'), '3 * -2');
  assert.equal(prettify('3--2'), '3 - -2');
  assert.equal(prettify('3+-2'), '3 + -2');
  assert.equal(prettify('--3'), '--3');
  assert.equal(prettify('-+3'), '-+3');
  assert.equal(prettify('-2*3'), '-2 * 3');
  assert.equal(prettify('(-2)*3'), '-2 * 3');
});

test('format: unary minus before a compound operand', () => {
  assert.equal(prettify('-(1+2)'), '-(1 + 2)');
  assert.equal(prettify('-(2*3)'), '-(2 * 3)');
  assert.equal(unparse(un('-', bin('*', num(2), num(3)))), '-(2 * 3)');
  assert.equal(unparse(bin('*', un('-', num(2)), num(3))), '-2 * 3');
});

// ------------------------------------------------- calls, definitions

test('format: calls', () => {
  assert.equal(prettify('max(1,2+3,x)'), 'max(1, 2 + 3, x)');
  assert.equal(prettify('f()'), 'f()');
  assert.equal(prettify('sqrt( max(a,4) )'), 'sqrt(max(a, 4))');
  assert.equal(prettify('-sin(x)^2'), '-sin(x) ^ 2');
  assert.equal(prettify('(f(x))'), 'f(x)');
});

test('format: function definitions', () => {
  assert.equal(prettify('f(x,y)=x*y'), 'f(x, y) = x * y');
  assert.equal(prettify('answer()=42'), 'answer() = 42');
  assert.equal(prettify('g(x)=(x+1)*2'), 'g(x) = (x + 1) * 2');
  assert.equal(unparse(parseStatement('f(x) = x')), 'f(x) = x');
});

// ----------------------------------------------------- round trips

const SAMPLES = [
  '1', '1+2*3', '(1+2)*3', '10-4-3', '10-(4-3)', '100/10/5', '100/(10/5)', '2^3^2', '(2^3)^2',
  '-2^2', '(-2)^2', '2^-1', '2^-2^2', '3*-2', '3--2', '--3', '-+3', '-(1+2)', '-(2*3)*4',
  'max(1,2,3)', 'f()', 'sqrt(max(a,b)^2+1)', '-sin(x)^2', '2*(x+y)^2/(x-y)', '1e3+.5-5.',
  '((1+2)*(3-4))/(5^(6-7))', '2^(3*4)', '(1+2)^(3+4)', 'a-(b-(c-d))', 'a/(b/(c/d))',
];

test('format: parse(unparse(ast)) gives back the same tree', () => {
  for (const src of SAMPLES) {
    const ast = parse(src);
    assert.deepEqual(parse(unparse(ast)), ast, src);
    assert.deepEqual(parse(unparse(ast, { compact: true })), ast, `${src} (compact)`);
  }
});

test('format: printing never changes the value', () => {
  const vars = { x: 3, y: 2, a: 8, b: 4, c: 2, d: 1 };
  const funcs = { f: { params: [], body: parse('7') } };
  for (const src of SAMPLES) {
    assert.equal(calc(prettify(src), vars, funcs), calc(src, vars, funcs), src);
  }
});

test('format: prettify is idempotent', () => {
  for (const src of SAMPLES) {
    const once = prettify(src);
    assert.equal(prettify(once), once, src);
  }
});

test('format: printing never changes an exact value either', () => {
  const exact = { exact: true };
  for (const src of ['0.1+0.2*3', '(1/3+1/6)^-2', '-2^2/(1-3)', '123456789012345678901234567890/7-1e3']) {
    assert.equal(calc(prettify(src), {}, {}, exact).toString(), calc(src, {}, {}, exact).toString(), src);
  }
});

test('format: calls and definitions in compact form re-parse to the same tree', () => {
  for (const src of ['max(1, 2+3, x)', 'f()', 'g(a, b) = max(a, b) ^ 2 - 1', 'answer() = 42']) {
    const ast = parseStatement(src);
    assert.deepEqual(parseStatement(unparse(ast, { compact: true })), ast, src);
  }
});

test('format: random trees survive print and re-parse (spaced and compact)', () => {
  let seed = 12345;
  const rand = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const pick = (list) => list[Math.floor(rand() * list.length)];
  const gen = (depth) => {
    const r = rand();
    if (depth === 0 || r < 0.2) return rand() < 0.5 ? num(pick([0, 1, 2, 3.5, 10])) : v(pick(['x', 'y']));
    if (r < 0.4) return un(pick(['-', '+']), gen(depth - 1));
    if (r < 0.5) return call(pick(['f', 'max']), ...Array.from({ length: Math.floor(rand() * 4) }, () => gen(depth - 1)));
    return bin(pick(['+', '-', '*', '/', '^']), gen(depth - 1), gen(depth - 1));
  };
  for (let i = 0; i < 500; i++) {
    const ast = gen(4);
    const spaced = unparse(ast);
    assert.deepEqual(parse(spaced), ast, spaced);
    const compact = unparse(ast, { compact: true });
    assert.deepEqual(parse(compact), ast, compact);
  }
});

// -------------------------------------------------------------- errors

test('format: invalid trees and options are rejected', () => {
  assert.throws(() => unparse(undefined), /Invalid expression tree/);
  assert.throws(() => unparse({ type: 'bogus' }), /Invalid expression tree/);
  assert.throws(() => unparse(bin('%', num(1), num(2))), /Unknown operator "%"/);
  assert.throws(() => unparse(un('!', num(1))), /Unknown operator "!"/);
  assert.throws(() => unparse(v('not valid')), /Invalid variable name/);
  assert.throws(() => unparse(call('1f')), /Invalid function name/);
  assert.throws(() => unparse({ type: 'define', name: 'f', params: ['x y'], body: num(1) }), /Invalid parameter name/);
  assert.throws(() => unparse(num(1), null), TypeError);
  assert.throws(() => unparse(num(1), 'compact'), TypeError);
});

test('format: prettify reports the same errors as the parser', () => {
  assert.throws(() => prettify('1 +'), /Unexpected end of input/);
  assert.throws(() => prettify('3 $ 4'), /Unexpected character "\$" at position 2/);
  assert.throws(() => prettify('f(1) = 2'), /Invalid function definition/);
  assert.throws(() => prettify(5), TypeError);
});
