import test from 'node:test';
import assert from 'node:assert/strict';
import { CalcError, Calculator, BUILTIN_FUNCTIONS, tokenize, parse, parseStatement, evaluate, calc } from './calc.mjs';

const num = (value) => ({ type: 'num', value });
const v = (name) => ({ type: 'var', name });
const bin = (op, left, right) => ({ type: 'binary', op, left, right });
const neg = (arg) => ({ type: 'unary', op: '-', arg });
const kinds = (src) => tokenize(src).map((t) => `${t.type}:${t.value}`);

// ---------------------------------------------------------------- tokenizer

test('tokenize: empty and whitespace-only input yields just eof', () => {
  assert.deepEqual(kinds(''), ['eof:']);
  assert.deepEqual(kinds('  \t\n '), ['eof:']);
});

test('tokenize: integers and decimals', () => {
  assert.deepEqual(kinds('42 3.14'), ['number:42', 'number:3.14', 'eof:']);
});

test('tokenize: leading-dot and trailing-dot numbers', () => {
  assert.deepEqual(kinds('.5 5.'), ['number:0.5', 'number:5', 'eof:']);
});

test('tokenize: exponent notation', () => {
  assert.deepEqual(kinds('1e3 2.5E-2 4e+1'), ['number:1000', 'number:0.025', 'number:40', 'eof:']);
});

test('tokenize: "e" without digits is an identifier, not an exponent', () => {
  assert.deepEqual(kinds('2e'), ['number:2', 'ident:e', 'eof:']);
});

test('tokenize: all five operators', () => {
  assert.deepEqual(kinds('+ - * / ^'), ['op:+', 'op:-', 'op:*', 'op:/', 'op:^', 'eof:']);
});

test('tokenize: parentheses', () => {
  assert.deepEqual(kinds('()'), ['lparen:(', 'rparen:)', 'eof:']);
});

test('tokenize: identifiers with underscores and digits', () => {
  assert.deepEqual(kinds('x _y foo_2'), ['ident:x', 'ident:_y', 'ident:foo_2', 'eof:']);
});

test('tokenize: records token positions', () => {
  assert.deepEqual(
    tokenize(' 12 +x').map((t) => t.pos),
    [1, 4, 5, 6],
  );
});

test('tokenize: needs no whitespace between tokens', () => {
  assert.deepEqual(kinds('2*(x+1)'), [
    'number:2', 'op:*', 'lparen:(', 'ident:x', 'op:+', 'number:1', 'rparen:)', 'eof:',
  ]);
});

test('tokenize: unexpected character reports its position', () => {
  assert.throws(
    () => tokenize('1 + $'),
    (err) => err instanceof CalcError && err.pos === 4 && /Unexpected character "\$" at position 4/.test(err.message),
  );
});

test('tokenize: non-string input throws TypeError', () => {
  for (const bad of [undefined, null, 5, {}, ['1']]) {
    assert.throws(() => tokenize(bad), TypeError);
  }
});

// ------------------------------------------------------------------- parser

test('parse: number literal', () => {
  assert.deepEqual(parse('7'), num(7));
});

test('parse: variable', () => {
  assert.deepEqual(parse('width'), v('width'));
});

test('parse: simple binary expression', () => {
  assert.deepEqual(parse('1+2'), bin('+', num(1), num(2)));
});

test('parse: * binds tighter than +', () => {
  assert.deepEqual(parse('1+2*3'), bin('+', num(1), bin('*', num(2), num(3))));
});

test('parse: + and - are left-associative', () => {
  assert.deepEqual(parse('1-2-3'), bin('-', bin('-', num(1), num(2)), num(3)));
});

test('parse: * and / are left-associative', () => {
  assert.deepEqual(parse('8/4/2'), bin('/', bin('/', num(8), num(4)), num(2)));
});

test('parse: ^ is right-associative', () => {
  assert.deepEqual(parse('2^3^2'), bin('^', num(2), bin('^', num(3), num(2))));
});

test('parse: ^ binds tighter than *', () => {
  assert.deepEqual(parse('2*3^2'), bin('*', num(2), bin('^', num(3), num(2))));
});

test('parse: parentheses override precedence', () => {
  assert.deepEqual(parse('(1+2)*3'), bin('*', bin('+', num(1), num(2)), num(3)));
});

test('parse: nested and redundant parentheses', () => {
  assert.deepEqual(parse('((4))'), num(4));
  assert.deepEqual(parse('(1+(2*3))'), bin('+', num(1), bin('*', num(2), num(3))));
});

test('parse: unary minus', () => {
  assert.deepEqual(parse('-x'), neg(v('x')));
});

test('parse: stacked unary operators', () => {
  assert.deepEqual(parse('--3'), neg(neg(num(3))));
  assert.deepEqual(parse('-+3'), neg({ type: 'unary', op: '+', arg: num(3) }));
});

test('parse: unary minus binds looser than ^', () => {
  assert.deepEqual(parse('-2^2'), neg(bin('^', num(2), num(2))));
});

test('parse: unary minus allowed in exponent and after operators', () => {
  assert.deepEqual(parse('2^-1'), bin('^', num(2), neg(num(1))));
  assert.deepEqual(parse('3*-2'), bin('*', num(3), neg(num(2))));
});

test('parse: whitespace is irrelevant', () => {
  assert.deepEqual(parse('  1 +\t2 '), parse('1+2'));
});

// ---------------------------------------------------------------- evaluator

test('evaluate: arithmetic operators', () => {
  assert.equal(calc('7+3'), 10);
  assert.equal(calc('7-3'), 4);
  assert.equal(calc('7*3'), 21);
  assert.equal(calc('7/2'), 3.5);
  assert.equal(calc('2^10'), 1024);
});

test('evaluate: precedence and associativity', () => {
  assert.equal(calc('1+2*3'), 7);
  assert.equal(calc('(1+2)*3'), 9);
  assert.equal(calc('10-4-3'), 3);
  assert.equal(calc('100/10/5'), 2);
  assert.equal(calc('2^3^2'), 512);
});

test('evaluate: unary minus and plus', () => {
  assert.equal(calc('-5'), -5);
  assert.equal(calc('--5'), 5);
  assert.equal(calc('+5'), 5);
  assert.equal(calc('-2^2'), -4);
  assert.equal(calc('(-2)^2'), 4);
  assert.equal(calc('3--2'), 5);
});

test('evaluate: negative and fractional exponents', () => {
  assert.equal(calc('2^-1'), 0.5);
  assert.equal(calc('9^0.5'), 3);
});

test('evaluate: variables', () => {
  assert.equal(calc('x*2+y', { x: 4, y: 1 }), 9);
  assert.equal(calc('-x', { x: 3 }), -3);
  assert.equal(calc('r^2', { r: 5 }), 25);
});

test('evaluate: the same variable can appear many times', () => {
  assert.equal(calc('x*x - x', { x: 6 }), 30);
});

test('evaluate: works on a hand-built AST', () => {
  assert.equal(evaluate(bin('+', num(1), bin('*', v('a'), num(2))), { a: 5 }), 11);
});

test('evaluate: number formats', () => {
  assert.equal(calc('1e3 + .5'), 1000.5);
  assert.ok(Math.abs(calc('0.1 + 0.2 - 0.3')) < 1e-9);
});

test('evaluate: variables are not inherited from Object.prototype', () => {
  assert.throws(() => calc('toString'), /Undefined variable "toString"/);
  assert.throws(() => calc('constructor + 1'), CalcError);
});

test('evaluate: a long expression', () => {
  assert.equal(calc('(1 + 2) * (3 + 4) / 7 - 2^2 + -(-1)'), 0);
});

// ------------------------------------------------------------------- errors

test('error: undefined variable', () => {
  assert.throws(() => calc('x + 1'), (err) => err instanceof CalcError && /Undefined variable "x"/.test(err.message));
  assert.throws(() => calc('x + y', { x: 1 }), /Undefined variable "y"/);
});

test('error: non-number variable value', () => {
  assert.throws(() => calc('x', { x: '5' }), /Variable "x" is not a number/);
  assert.throws(() => calc('x', { x: NaN }), /Variable "x" is not a number/);
  assert.throws(() => calc('x', { x: null }), /Variable "x" is not a number/);
});

test('error: division by zero', () => {
  assert.throws(() => calc('1/0'), /Division by zero/);
  assert.throws(() => calc('1/(2-2)'), /Division by zero/);
  assert.throws(() => calc('x/y', { x: 0, y: 0 }), /Division by zero/);
});

test('error: non-finite results', () => {
  assert.throws(() => calc('(-8)^0.5'), /finite/);
  assert.throws(() => calc('10^1000'), /finite/);
  assert.throws(() => calc('0^-1'), /finite/);
});

test('error: empty expression', () => {
  assert.throws(() => parse(''), /Unexpected end of input/);
  assert.throws(() => parse('   '), /Unexpected end of input/);
});

test('error: missing operand', () => {
  assert.throws(() => parse('1+'), /Unexpected end of input/);
  assert.throws(() => parse('*2'), (err) => /Unexpected token "\*" at position 0/.test(err.message) && err.pos === 0);
  assert.throws(() => parse('2*/3'), /Unexpected token "\/" at position 2/);
  assert.throws(() => parse('2^'), /Unexpected end of input/);
});

test('error: unclosed parenthesis', () => {
  assert.throws(
    () => parse('(1+2'),
    (err) => err instanceof CalcError && err.pos === 0 && /Missing closing parenthesis for "\(" at position 0/.test(err.message),
  );
  assert.throws(() => parse('2*(3+(4)'), /Missing closing parenthesis for "\(" at position 2/);
});

test('error: stray closing parenthesis', () => {
  assert.throws(() => parse('1+2)'), /Unexpected token "\)" at position 3/);
  assert.throws(() => parse(')'), /Unexpected token "\)" at position 0/);
});

test('error: empty parentheses', () => {
  assert.throws(() => parse('()'), /Unexpected token "\)" at position 1/);
});

test('error: two operands in a row (no implicit multiplication)', () => {
  assert.throws(() => parse('1 2'), /Unexpected token "2" at position 2/);
  assert.throws(() => parse('2x'), /Unexpected token "x" at position 1/);
  assert.throws(() => parse('(1)(2)'), /Unexpected token "\(" at position 3/);
});

test('error: unexpected character propagates through parse and calc', () => {
  assert.throws(() => parse('1 # 2'), /Unexpected character "#" at position 2/);
  assert.throws(() => calc('3 % 2'), CalcError);
});

test('error: evaluate rejects bad arguments', () => {
  assert.throws(() => evaluate(num(1), null), TypeError);
  assert.throws(() => evaluate(num(1), 'x'), TypeError);
  assert.throws(() => evaluate({ type: 'bogus' }), /Invalid expression tree/);
  assert.throws(() => evaluate(undefined), /Invalid expression tree/);
  assert.throws(() => evaluate(bin('%', num(1), num(2))), /Unknown operator/);
});

test('error: parse and calc reject non-string input with TypeError', () => {
  assert.throws(() => parse(42), TypeError);
  assert.throws(() => calc(null), TypeError);
});

test('CalcError is an Error with a name', () => {
  const err = new CalcError('boom', 3);
  assert.ok(err instanceof Error);
  assert.equal(err.name, 'CalcError');
  assert.equal(err.pos, 3);
});

// =========================================================== functions

const call = (name, ...args) => ({ type: 'call', name, args });
const def = (name, params, body) => ({ type: 'define', name, params, body });
const approx = (actual, expected, eps = 1e-12) =>
  assert.ok(Math.abs(actual - expected) < eps, `${actual} is not within ${eps} of ${expected}`);

// ---- tokenizer additions

test('tokenize: comma and assignment tokens', () => {
  assert.deepEqual(kinds('f(x,y)=1'), [
    'ident:f', 'lparen:(', 'ident:x', 'comma:,', 'ident:y', 'rparen:)', 'assign:=', 'number:1', 'eof:',
  ]);
});

// ---- parsing calls

test('parse call: single argument', () => {
  assert.deepEqual(parse('sin(x)'), call('sin', v('x')));
});

test('parse call: no arguments', () => {
  assert.deepEqual(parse('f()'), call('f'));
});

test('parse call: several arguments with expressions', () => {
  assert.deepEqual(parse('max(1, 2+3, x)'), call('max', num(1), bin('+', num(2), num(3)), v('x')));
});

test('parse call: nested calls', () => {
  assert.deepEqual(parse('sqrt(max(a, 4))'), call('sqrt', call('max', v('a'), num(4))));
});

test('parse call: binds as a primary inside larger expressions', () => {
  assert.deepEqual(parse('2*sqrt(x)+1'), bin('+', bin('*', num(2), call('sqrt', v('x'))), num(1)));
  assert.deepEqual(parse('sin(x)^2'), bin('^', call('sin', v('x')), num(2)));
});

test('parse call: unary operators before the call and inside arguments', () => {
  assert.deepEqual(parse('-sin(x)'), neg(call('sin', v('x'))));
  assert.deepEqual(parse('max(-1, 2^2)'), call('max', neg(num(1)), bin('^', num(2), num(2))));
});

test('parse call: whitespace before the parenthesis still makes a call; bare name is a variable', () => {
  assert.deepEqual(parse('f (1)'), call('f', num(1)));
  assert.deepEqual(parse('f'), v('f'));
});

test('parse call: parenthesised expressions are valid arguments', () => {
  assert.deepEqual(parse('min((1+2)*3, 4)'), call('min', bin('*', bin('+', num(1), num(2)), num(3)), num(4)));
});

// ---- parsing definitions

test('parseStatement: plain expressions pass through to parse', () => {
  assert.deepEqual(parseStatement('1 + 2'), parse('1 + 2'));
});

test('parseStatement: definition with one parameter', () => {
  assert.deepEqual(parseStatement('f(x) = x*2'), def('f', ['x'], bin('*', v('x'), num(2))));
});

test('parseStatement: definition with several parameters', () => {
  assert.deepEqual(parseStatement('area(w, h) = w*h'), def('area', ['w', 'h'], bin('*', v('w'), v('h'))));
});

test('parseStatement: definition with no parameters', () => {
  assert.deepEqual(parseStatement('answer() = 42'), def('answer', [], num(42)));
});

test('parseStatement: body is a full expression and may call functions', () => {
  assert.deepEqual(
    parseStatement('g(x) = -f(x)^2 + 1'),
    def('g', ['x'], bin('+', neg(bin('^', call('f', v('x')), num(2))), num(1))),
  );
});

// ---- built-in functions

test('builtins: sin and cos', () => {
  assert.equal(calc('sin(0)'), 0);
  assert.equal(calc('cos(0)'), 1);
  assert.equal(calc('sin(x)', { x: Math.PI / 2 }), 1);
  assert.equal(calc('cos(x)', { x: Math.PI }), -1);
  approx(calc('sin(x)', { x: Math.PI }), 0);
});

test('builtins: sqrt', () => {
  assert.equal(calc('sqrt(16)'), 4);
  assert.equal(calc('sqrt(0)'), 0);
  approx(calc('sqrt(2)^2'), 2);
});

test('builtins: min and max with several arguments', () => {
  assert.equal(calc('min(3, 1, 2)'), 1);
  assert.equal(calc('max(3, 1, 2)'), 3);
  assert.equal(calc('max(-5, -2, -9)'), -2);
});

test('builtins: min and max with a single argument', () => {
  assert.equal(calc('min(7)'), 7);
  assert.equal(calc('max(7)'), 7);
});

test('builtins: min and max accept any number of arguments', () => {
  const args = Array.from({ length: 100 }, (_, i) => i).join(',');
  assert.equal(calc(`max(${args})`), 99);
  assert.equal(calc(`min(${args})`), 0);
});

test('builtins: nested calls and expressions as arguments', () => {
  assert.equal(calc('sqrt(max(3*3, 4*4))'), 4);
  assert.equal(calc('min(max(1, 5), max(2, 3))'), 3);
  assert.equal(calc('max(1, 2) + min(8, 9) * 2'), 18);
});

test('builtins: variables as arguments and unary minus', () => {
  assert.equal(calc('max(a, b, -a)', { a: 3, b: 1 }), 3);
  assert.equal(calc('-sqrt(x)', { x: 9 }), -3);
});

test('builtins: BUILTIN_FUNCTIONS lists them', () => {
  assert.deepEqual([...BUILTIN_FUNCTIONS].sort(), ['cos', 'max', 'min', 'sin', 'sqrt']);
});

// ---- user-defined functions

test('user functions: define then call', () => {
  const c = new Calculator();
  assert.equal(c.run('f(x) = x*2'), undefined);
  assert.equal(c.run('f(21)'), 42);
});

test('user functions: several parameters and zero parameters', () => {
  const c = new Calculator();
  c.run('area(w, h) = w*h');
  c.run('answer() = 42');
  assert.equal(c.run('area(3, 4)'), 12);
  assert.equal(c.run('answer() + 1'), 43);
});

test('user functions: can call other user functions and builtins', () => {
  const c = new Calculator();
  c.run('sq(x) = x^2');
  c.run('hyp(a, b) = sqrt(sq(a) + sq(b))');
  assert.equal(c.run('hyp(3, 4)'), 5);
  assert.equal(c.run('sq(sq(2))'), 16);
});

test('user functions: arguments are evaluated in the caller scope', () => {
  const c = new Calculator({ x: 3 });
  c.run('f(x) = x*2');
  assert.equal(c.run('f(x+1)'), 8);
});

test('user functions: parameters shadow variables; other variables stay visible', () => {
  const c = new Calculator({ x: 100, k: 5 });
  c.run('f(x) = x + k');
  assert.equal(c.run('f(1)'), 6);
  assert.equal(c.run('x'), 100);
});

test('user functions: parameters do not leak out of the call', () => {
  const c = new Calculator();
  c.run('f(p) = p + 1');
  c.run('f(1)');
  assert.throws(() => c.run('p'), /Undefined variable "p"/);
});

test('user functions: redefinition replaces the old definition', () => {
  const c = new Calculator();
  c.run('f(x) = x + 1');
  assert.equal(c.run('f(1)'), 2);
  c.run('f(x) = x * 10');
  assert.equal(c.run('f(1)'), 10);
});

test('user functions: bodies are bound late, so definition order does not matter', () => {
  const c = new Calculator();
  c.run('outer(x) = inner(x) + 1');
  assert.throws(() => c.run('outer(1)'), /Undefined function "inner"/);
  c.run('inner(x) = x * 2');
  assert.equal(c.run('outer(5)'), 11);
});

test('user functions: parameters named like functions or the function itself', () => {
  const c = new Calculator();
  c.run('f(f) = f + 1');
  c.run('g(max) = max * 2');
  assert.equal(c.run('f(1)'), 2);
  assert.equal(c.run('g(4)'), 8);
  assert.equal(c.run('max(1, 2)'), 2);
});

test('user functions: Calculator instances do not share functions', () => {
  const a = new Calculator();
  const b = new Calculator();
  a.run('f(x) = x');
  assert.equal(a.run('f(1)'), 1);
  assert.throws(() => b.run('f(1)'), /Undefined function "f"/);
});

test('user functions: expressions run through Calculator use its variables', () => {
  const c = new Calculator({ rate: 0.5 });
  assert.equal(c.run('10 * rate'), 5);
});

test('user functions: evaluate and calc accept a functions table', () => {
  const funcs = { double: { params: ['x'], body: parse('x*2') } };
  assert.equal(calc('double(4) + 1', {}, funcs), 9);
  assert.equal(evaluate(parse('double(x)'), { x: 5 }, funcs), 10);
});

test('user functions: runaway recursion hits the call depth limit', () => {
  const c = new Calculator();
  c.run('f(x) = f(x)');
  assert.throws(() => c.run('f(1)'), (err) => err instanceof CalcError && /Maximum call depth/.test(err.message));
});

test('user functions: moderate nesting below the limit still works', () => {
  const c = new Calculator();
  c.run('inc(x) = x + 1');
  assert.equal(c.run(`${'inc('.repeat(50)}0${')'.repeat(50)}`), 50);
});

// ---- function errors

test('error: undefined function', () => {
  assert.throws(() => calc('foo(1)'), (err) => err instanceof CalcError && /Undefined function "foo"/.test(err.message));
});

test('error: variables and functions are separate namespaces', () => {
  assert.throws(() => calc('x(2)', { x: 3 }), /Undefined function "x"/);
  const c = new Calculator();
  c.run('f(x) = x');
  assert.throws(() => c.run('f + 1'), /Undefined variable "f"/);
});

test('error: wrong argument count for builtins', () => {
  assert.throws(() => calc('sin()'), /Function "sin" expects 1 argument but got 0/);
  assert.throws(() => calc('sqrt(1, 2)'), /Function "sqrt" expects 1 argument but got 2/);
  assert.throws(() => calc('cos(1, 2, 3)'), /Function "cos" expects 1 argument but got 3/);
});

test('error: min and max need at least one argument', () => {
  assert.throws(() => calc('min()'), /Function "min" expects at least 1 argument but got 0/);
  assert.throws(() => calc('max()'), /Function "max" expects at least 1 argument but got 0/);
});

test('error: wrong argument count for user functions', () => {
  const c = new Calculator();
  c.run('f(x, y) = x + y');
  c.run('g() = 1');
  assert.throws(() => c.run('f(1)'), /Function "f" expects 2 arguments but got 1/);
  assert.throws(() => c.run('f(1, 2, 3)'), /Function "f" expects 2 arguments but got 3/);
  assert.throws(() => c.run('g(1)'), /Function "g" expects 0 arguments but got 1/);
});

test('error: non-finite builtin results', () => {
  assert.throws(() => calc('sqrt(-1)'), /does not produce a finite number/);
  assert.throws(() => calc('sqrt(x)', { x: -4 }), CalcError);
});

test('error: errors inside a user function body propagate', () => {
  const c = new Calculator();
  c.run('inv(x) = 1/x');
  assert.throws(() => c.run('inv(0)'), /Division by zero/);
  c.run('bad(x) = y + x');
  assert.throws(() => c.run('bad(1)'), /Undefined variable "y"/);
});

test('error: malformed call syntax', () => {
  assert.throws(() => parse('max(1,)'), /Unexpected token "\)" at position 6/);
  assert.throws(() => parse('max(,1)'), /Unexpected token "," at position 4/);
  assert.throws(() => parse('max(1 2)'), /Unexpected token "2" at position 6/);
  assert.throws(() => parse('1,2'), /Unexpected token "," at position 1/);
});

test('error: unclosed call', () => {
  assert.throws(
    () => parse('max(1,2'),
    (err) => err instanceof CalcError && err.pos === 3 && /Missing closing parenthesis for "\(" at position 3/.test(err.message),
  );
  assert.throws(() => parse('max('), /Unexpected end of input/);
  assert.throws(() => parse('f(g(1)'), /Missing closing parenthesis for "\(" at position 1/);
});

test('error: "=" is only valid in a definition', () => {
  assert.throws(() => parse('1 = 2'), /Unexpected token "=" at position 2/);
  assert.throws(() => calc('x = 2', { x: 1 }), CalcError);
});

test('error: invalid definitions', () => {
  for (const bad of ['1 = 2', 'f(1) = 2', 'f(x,) = x', 'f x = 2', 'x = 5', '= 3', 'f(x)(y) = 1', 'f(x) + 1 = 2']) {
    assert.throws(
      () => parseStatement(bad),
      (err) => err instanceof CalcError && /Invalid function definition/.test(err.message),
      bad,
    );
  }
  assert.throws(() => parseStatement('x = 5'), (err) => err.pos === 2);
});

test('error: invalid definition bodies', () => {
  assert.throws(() => parseStatement('f(x) = '), /Unexpected end of input/);
  assert.throws(() => parseStatement('f(x) = y = 2'), /Unexpected token "=" at position 9/);
  assert.throws(() => parseStatement('f(x) = (1'), /Missing closing parenthesis/);
});

test('error: duplicate parameters', () => {
  const c = new Calculator();
  assert.throws(() => c.run('f(x, x) = x'), /Duplicate parameter "x" in function "f"/);
});

test('error: built-in functions cannot be redefined', () => {
  const c = new Calculator();
  for (const name of BUILTIN_FUNCTIONS) {
    assert.throws(() => c.run(`${name}(x) = x`), new RegExp(`Cannot redefine built-in function "${name}"`));
  }
  assert.equal(c.run('sqrt(9)'), 3);
});

test('error: Calculator#define validates its arguments', () => {
  const c = new Calculator();
  assert.throws(() => c.define('1bad', [], num(1)), /Invalid function name/);
  assert.throws(() => c.define('f', ['x', 3], num(1)), /Invalid parameter list/);
  assert.throws(() => c.define('f', 'x', num(1)), /Invalid parameter list/);
  assert.throws(() => new Calculator(null), TypeError);
});

test('error: a definition cannot be evaluated as an expression', () => {
  assert.throws(() => evaluate(parseStatement('f(x) = x')), /Cannot evaluate a function definition/);
});

test('error: evaluate rejects a non-object functions table', () => {
  assert.throws(() => evaluate(num(1), {}, null), TypeError);
  assert.throws(() => evaluate(num(1), {}, 'f'), TypeError);
});

test('error: functions are not inherited from Object.prototype', () => {
  assert.throws(() => calc('toString(1)'), /Undefined function "toString"/);
  assert.throws(() => calc('constructor(1)'), /Undefined function "constructor"/);
});
