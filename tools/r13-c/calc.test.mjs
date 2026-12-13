import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  tokenize,
  parse,
  evaluate,
  calculate,
  createCalculator,
  BUILTINS,
  CalcSyntaxError,
  CalcEvalError,
} from './calc.mjs';

const num = (value) => ({ type: 'num', value });
const v = (name) => ({ type: 'var', name });
const bin = (op, left, right) => ({ type: 'binary', op, left, right });
const neg = (operand) => ({ type: 'unary', op: '-', operand });
const shape = (src) => tokenize(src).map((t) => [t.type, t.value]);

// ---------------------------------------------------------------- tokenizer

test('tokenize: empty and whitespace-only input yield just eof', () => {
  assert.deepEqual(shape(''), [['eof', '']]);
  assert.deepEqual(shape('  \t\n '), [['eof', '']]);
});

test('tokenize: integers and decimals', () => {
  assert.deepEqual(shape('42 3.14 7.'), [
    ['number', 42], ['number', 3.14], ['number', 7], ['eof', ''],
  ]);
});

test('tokenize: leading-dot decimals', () => {
  assert.deepEqual(shape('.5'), [['number', 0.5], ['eof', '']]);
});

test('tokenize: exponent notation', () => {
  assert.deepEqual(shape('1e3 2.5E-2 4e+1'), [
    ['number', 1000], ['number', 0.025], ['number', 40], ['eof', ''],
  ]);
});

test('tokenize: identifiers', () => {
  assert.deepEqual(shape('x _y foo_bar2'), [
    ['ident', 'x'], ['ident', '_y'], ['ident', 'foo_bar2'], ['eof', ''],
  ]);
});

test('tokenize: every operator and both parentheses', () => {
  assert.deepEqual(shape('+-*/^()'), [
    ['op', '+'], ['op', '-'], ['op', '*'], ['op', '/'], ['op', '^'],
    ['lparen', '('], ['rparen', ')'], ['eof', ''],
  ]);
});

test('tokenize: a full expression without spaces', () => {
  assert.deepEqual(shape('2*(x+1)'), [
    ['number', 2], ['op', '*'], ['lparen', '('], ['ident', 'x'],
    ['op', '+'], ['number', 1], ['rparen', ')'], ['eof', ''],
  ]);
});

test('tokenize: records source positions', () => {
  assert.deepEqual(tokenize('ab + 12').map((t) => t.pos), [0, 3, 5, 7]);
});

test('tokenize: an identifier containing e is not an exponent', () => {
  assert.deepEqual(shape('2e'), [['number', 2], ['ident', 'e'], ['eof', '']]);
  assert.deepEqual(shape('e3'), [['ident', 'e3'], ['eof', '']]);
});

test('tokenize: unexpected characters report their position', () => {
  assert.throws(() => tokenize('1 + $'), (e) => {
    assert.ok(e instanceof CalcSyntaxError);
    assert.equal(e.pos, 4);
    assert.match(e.message, /Unexpected character "\$" at position 4/);
    return true;
  });
  assert.throws(() => tokenize('a % b'), CalcSyntaxError);
});

test('tokenize: a lone dot is an invalid number', () => {
  assert.throws(() => tokenize('1 + .'), CalcSyntaxError);
});

test('tokenize: non-string input throws TypeError', () => {
  for (const bad of [undefined, null, 5, {}, ['1']]) {
    assert.throws(() => tokenize(bad), TypeError);
  }
});

// ------------------------------------------------------------------- parser

test('parse: a single number', () => {
  assert.deepEqual(parse('5'), num(5));
});

test('parse: a single variable', () => {
  assert.deepEqual(parse('x'), v('x'));
});

test('parse: multiplication binds tighter than addition', () => {
  assert.deepEqual(parse('1+2*3'), bin('+', num(1), bin('*', num(2), num(3))));
});

test('parse: subtraction is left-associative', () => {
  assert.deepEqual(parse('8-3-2'), bin('-', bin('-', num(8), num(3)), num(2)));
});

test('parse: division is left-associative', () => {
  assert.deepEqual(parse('8/4/2'), bin('/', bin('/', num(8), num(4)), num(2)));
});

test('parse: exponentiation is right-associative', () => {
  assert.deepEqual(parse('2^3^2'), bin('^', num(2), bin('^', num(3), num(2))));
});

test('parse: exponentiation binds tighter than multiplication', () => {
  assert.deepEqual(parse('2*3^2'), bin('*', num(2), bin('^', num(3), num(2))));
});

test('parse: parentheses override precedence', () => {
  assert.deepEqual(parse('(1+2)*3'), bin('*', bin('+', num(1), num(2)), num(3)));
});

test('parse: redundant parentheses are transparent', () => {
  assert.deepEqual(parse('((7))'), num(7));
});

test('parse: unary minus', () => {
  assert.deepEqual(parse('-x'), neg(v('x')));
  assert.deepEqual(parse('--3'), neg(neg(num(3))));
});

test('parse: unary minus binds looser than ^ but tighter than *', () => {
  assert.deepEqual(parse('-2^2'), neg(bin('^', num(2), num(2))));
  assert.deepEqual(parse('-2*3'), bin('*', neg(num(2)), num(3)));
});

test('parse: unary minus is allowed in an exponent', () => {
  assert.deepEqual(parse('2^-1'), bin('^', num(2), neg(num(1))));
});

test('parse: unary plus is accepted', () => {
  assert.deepEqual(parse('+4'), { type: 'unary', op: '+', operand: num(4) });
});

test('parse: accepts a token array as well as a string', () => {
  assert.deepEqual(parse(tokenize('1+x')), bin('+', num(1), v('x')));
});

test('parse: rejects invalid input types', () => {
  assert.throws(() => parse(42), TypeError);
  assert.throws(() => parse([]), TypeError);
  assert.throws(() => parse([{ type: 'number', value: 1, pos: 0 }]), TypeError);
});

// ---------------------------------------------------------------- evaluator

test('evaluate: the four basic operators', () => {
  assert.equal(calculate('2+3'), 5);
  assert.equal(calculate('2-3'), -1);
  assert.equal(calculate('2*3'), 6);
  assert.equal(calculate('7/2'), 3.5);
});

test('evaluate: precedence and parentheses', () => {
  assert.equal(calculate('2+3*4'), 14);
  assert.equal(calculate('(2+3)*4'), 20);
  assert.equal(calculate('10-4-3'), 3);
  assert.equal(calculate('100/10/5'), 2);
});

test('evaluate: exponentiation, right-associativity and negative exponents', () => {
  assert.equal(calculate('2^10'), 1024);
  assert.equal(calculate('2^3^2'), 512);
  assert.equal(calculate('2^-1'), 0.5);
  assert.equal(calculate('4^0.5'), 2);
});

test('evaluate: unary minus semantics', () => {
  assert.equal(calculate('-2^2'), -4);
  assert.equal(calculate('(-2)^2'), 4);
  assert.equal(calculate('--5'), 5);
  assert.equal(calculate('3 - -2'), 5);
  assert.equal(calculate('+7'), 7);
});

test('evaluate: variables', () => {
  assert.equal(calculate('x', { x: 5 }), 5);
  assert.equal(calculate('x*x + y', { x: 3, y: 1 }), 10);
  assert.equal(calculate('-x', { x: 4 }), -4);
});

test('evaluate: the same AST can be evaluated with different variables', () => {
  const ast = parse('a*2+b');
  assert.equal(evaluate(ast, { a: 1, b: 1 }), 3);
  assert.equal(evaluate(ast, { a: 10, b: 0 }), 20);
});

test('evaluate: whitespace and number formats', () => {
  assert.equal(calculate('  1 +\t2 \n'), 3);
  assert.equal(calculate('1e2 + .5'), 100.5);
  assert.equal(calculate('1.5e1'), 15);
});

test('evaluate: negative zero is normalised to 0', () => {
  assert.ok(Object.is(calculate('-0'), 0));
  assert.ok(Object.is(calculate('0 * -1'), 0));
});

test('evaluate: floating-point results are plain IEEE doubles', () => {
  assert.equal(calculate('0.5 + 0.25'), 0.75);
  assert.ok(Math.abs(calculate('0.1 + 0.2') - 0.3) < 1e-12);
});

test('evaluate: deeply nested but legal expressions work', () => {
  assert.equal(calculate('('.repeat(100) + '1' + ')'.repeat(100)), 1);
});

// ------------------------------------------------------------------- errors

test('error: empty input is a syntax error', () => {
  assert.throws(() => calculate(''), (e) => {
    assert.ok(e instanceof CalcSyntaxError);
    assert.match(e.message, /Unexpected end of input/);
    return true;
  });
});

test('error: a dangling operator is a syntax error', () => {
  assert.throws(() => calculate('1 +'), CalcSyntaxError);
  assert.throws(() => calculate('*2'), CalcSyntaxError);
  assert.throws(() => calculate('2 ^'), CalcSyntaxError);
});

test('error: adjacent operands are a syntax error', () => {
  assert.throws(() => calculate('1 2'), (e) => {
    assert.ok(e instanceof CalcSyntaxError);
    assert.equal(e.pos, 2);
    return true;
  });
  assert.throws(() => calculate('x y', { x: 1, y: 2 }), CalcSyntaxError);
});

test('error: missing closing parenthesis', () => {
  assert.throws(() => calculate('(1+2'), (e) => {
    assert.ok(e instanceof CalcSyntaxError);
    assert.match(e.message, /Expected "\)" but found end of input/);
    return true;
  });
});

test('error: unmatched closing parenthesis', () => {
  assert.throws(() => calculate('1+2)'), (e) => {
    assert.ok(e instanceof CalcSyntaxError);
    assert.equal(e.pos, 3);
    return true;
  });
});

test('error: empty parentheses', () => {
  assert.throws(() => calculate('()'), CalcSyntaxError);
  assert.throws(() => calculate('2*()'), CalcSyntaxError);
});

test('error: pathological nesting is rejected instead of overflowing the stack', () => {
  assert.throws(() => parse('('.repeat(5000) + '1' + ')'.repeat(5000)), /nested too deeply/);
  assert.throws(() => parse('-'.repeat(5000) + '1'), /nested too deeply/);
});

test('error: division by zero', () => {
  assert.throws(() => calculate('1/0'), CalcEvalError);
  assert.throws(() => calculate('x/(y-y)', { x: 1, y: 2 }), /Division by zero/);
});

test('error: undefined variable', () => {
  assert.throws(() => calculate('x + 1'), (e) => {
    assert.ok(e instanceof CalcEvalError);
    assert.match(e.message, /Undefined variable "x"/);
    return true;
  });
});

test('error: inherited object properties are not variables', () => {
  assert.throws(() => calculate('constructor'), CalcEvalError);
  assert.throws(() => calculate('toString'), CalcEvalError);
  assert.throws(() => calculate('__proto__'), CalcEvalError);
});

test('error: variables must be finite numbers', () => {
  for (const bad of ['5', null, undefined, NaN, Infinity, true, {}]) {
    assert.throws(() => calculate('x', { x: bad }), CalcEvalError, String(bad));
  }
});

test('error: non-finite results are rejected', () => {
  assert.throws(() => calculate('10^1000'), CalcEvalError);
  assert.throws(() => calculate('0^-1'), CalcEvalError);
  assert.throws(() => calculate('(-8)^0.5'), CalcEvalError);
  assert.throws(() => calculate('1e308*10'), CalcEvalError);
});

test('error: vars must be an object', () => {
  assert.throws(() => evaluate(parse('1'), null), TypeError);
  assert.throws(() => evaluate(parse('1'), 5), TypeError);
});

test('error: malformed AST nodes are rejected', () => {
  assert.throws(() => evaluate({ type: 'bogus' }), CalcEvalError);
  assert.throws(() => evaluate(null), CalcEvalError);
  assert.throws(() => evaluate(bin('%', num(1), num(2))), CalcEvalError);
});

test('error: syntax errors are not eval errors and vice versa', () => {
  assert.throws(() => calculate('1 +'), (e) => !(e instanceof CalcEvalError));
  assert.throws(() => calculate('1/0'), (e) => !(e instanceof CalcSyntaxError));
});

// ------------------------------------------------- functions: tokens & parser

const call = (name, ...args) => ({ type: 'call', name, args });
const def = (name, params, body) => ({ type: 'def', name, params, body });
const close = (a, b) => Math.abs(a - b) < 1e-12;

test('tokenize: commas and equals signs', () => {
  assert.deepEqual(shape('f(x,y)=1'), [
    ['ident', 'f'], ['lparen', '('], ['ident', 'x'], ['comma', ','], ['ident', 'y'],
    ['rparen', ')'], ['eq', '='], ['number', 1], ['eof', ''],
  ]);
});

test('parse: a call with no arguments', () => {
  assert.deepEqual(parse('f()'), call('f'));
});

test('parse: a call with one and with several arguments', () => {
  assert.deepEqual(parse('sin(x)'), call('sin', v('x')));
  assert.deepEqual(parse('min(1, 2, x)'), call('min', num(1), num(2), v('x')));
});

test('parse: arguments are full expressions', () => {
  assert.deepEqual(parse('max(1+2, -x)'), call('max', bin('+', num(1), num(2)), neg(v('x'))));
});

test('parse: nested calls', () => {
  assert.deepEqual(parse('min(max(1,2), sqrt(4))'), call('min', call('max', num(1), num(2)), call('sqrt', num(4))));
});

test('parse: calls take part in operators like any primary', () => {
  assert.deepEqual(parse('2*sin(x)^2'), bin('*', num(2), bin('^', call('sin', v('x')), num(2))));
  assert.deepEqual(parse('-sin(x)'), neg(call('sin', v('x'))));
});

test('parse: an identifier followed by a space and parenthesis is still a call', () => {
  assert.deepEqual(parse('sin (x)'), call('sin', v('x')));
});

test('parse: function definitions', () => {
  assert.deepEqual(parse('f(x) = x*2'), def('f', ['x'], bin('*', v('x'), num(2))));
  assert.deepEqual(parse('add(a, b)=a+b'), def('add', ['a', 'b'], bin('+', v('a'), v('b'))));
  assert.deepEqual(parse('one() = 1'), def('one', [], num(1)));
});

test('parse: a definition body may call other functions', () => {
  assert.deepEqual(parse('g(x) = f(x) + 1'), def('g', ['x'], bin('+', call('f', v('x')), num(1))));
});

test('parse: syntax errors in calls', () => {
  assert.throws(() => parse('f(1,)'), CalcSyntaxError);
  assert.throws(() => parse('f(,1)'), CalcSyntaxError);
  assert.throws(() => parse('f(1 2)'), /Expected "," or "\)"/);
  assert.throws(() => parse('f(1'), /Expected "," or "\)" but found end of input/);
});

test('parse: syntax errors in definitions', () => {
  assert.throws(() => parse('f(x) ='), /Unexpected end of input/);
  assert.throws(() => parse('f(1) = 2'), /Expected a parameter name but found "1"/);
  assert.throws(() => parse('f(x,) = 1'), /Expected a parameter name/);
  assert.throws(() => parse('f(x y) = 1'), /Expected "," or "\)"/);
  assert.throws(() => parse('f(x, x) = 1'), /Duplicate parameter "x"/);
  assert.throws(() => parse('f(x) = y = 2'), /Unexpected "="/);
});

test('parse: an equals sign is only valid in a definition', () => {
  assert.throws(() => parse('x = 5'), /Unexpected "="/);
  assert.throws(() => parse('2 = 3'), /Unexpected "="/);
  assert.throws(() => parse('(f)(x) = 1'), CalcSyntaxError);
  assert.throws(() => parse('f(x) 2'), CalcSyntaxError);
});

test('parse: nested calls are depth-limited', () => {
  assert.throws(() => parse('sin('.repeat(5000) + '1' + ')'.repeat(5000)), /nested too deeply/);
});

// ----------------------------------------------------- built-in functions

test('builtins: sin and cos', () => {
  assert.equal(calculate('sin(0)'), 0);
  assert.equal(calculate('cos(0)'), 1);
  assert.ok(close(calculate('sin(3.141592653589793 / 2)'), 1));
  assert.ok(close(calculate('cos(3.141592653589793)'), -1));
});

test('builtins: sqrt', () => {
  assert.equal(calculate('sqrt(16)'), 4);
  assert.equal(calculate('sqrt(0)'), 0);
  assert.ok(close(calculate('sqrt(2)^2'), 2));
});

test('builtins: min and max with one argument', () => {
  assert.equal(calculate('min(5)'), 5);
  assert.equal(calculate('max(-5)'), -5);
});

test('builtins: min and max with many arguments', () => {
  assert.equal(calculate('min(3, 1, 2)'), 1);
  assert.equal(calculate('max(3, 1, 2)'), 3);
  assert.equal(calculate('max(1,2,3,4,5,6,7,8,9,10)'), 10);
  assert.equal(calculate('min(4, -9, 0, 7.5, -2)'), -9);
});

test('builtins: arguments can be expressions, variables and calls', () => {
  assert.equal(calculate('max(1+1, x*3, min(10, 20))', { x: 4 }), 12);
  assert.equal(calculate('sqrt(x^2 + y^2)', { x: 3, y: 4 }), 5);
  assert.equal(calculate('min(sqrt(16), sqrt(9))'), 3);
});

test('builtins: calls combine with operators', () => {
  assert.equal(calculate('2 * max(1, 5) - 1'), 9);
  assert.equal(calculate('-sqrt(9)'), -3);
  assert.equal(calculate('sqrt(4)^3'), 8);
});

test('builtins: argument count is checked', () => {
  assert.throws(() => calculate('sin()'), /Function "sin" expects 1 argument but got 0/);
  assert.throws(() => calculate('cos(1, 2)'), /expects 1 argument but got 2/);
  assert.throws(() => calculate('sqrt()'), CalcEvalError);
  assert.throws(() => calculate('min()'), /expects at least 1 argument but got 0/);
  assert.throws(() => calculate('max()'), CalcEvalError);
});

test('builtins: sqrt of a negative number is an eval error', () => {
  assert.throws(() => calculate('sqrt(-1)'), CalcEvalError);
});

test('builtins: errors inside arguments propagate', () => {
  assert.throws(() => calculate('sin(1/0)'), /Division by zero/);
  assert.throws(() => calculate('max(1, nope)'), /Undefined variable "nope"/);
});

test('builtins: unknown functions are eval errors', () => {
  assert.throws(() => calculate('tan(1)'), (e) => {
    assert.ok(e instanceof CalcEvalError);
    assert.match(e.message, /Undefined function "tan"/);
    return true;
  });
});

test('builtins: a variable is not callable and a function is not a variable', () => {
  assert.throws(() => calculate('x(2)', { x: 3 }), /Undefined function "x"/);
  assert.throws(() => calculate('sin'), /Undefined variable "sin"/);
});

test('builtins: the registry lists exactly the supported functions', () => {
  assert.deepEqual([...BUILTINS.keys()].sort(), ['cos', 'max', 'min', 'sin', 'sqrt']);
});

// ------------------------------------------------- user-defined functions

test('user functions: a definition evaluates to undefined and registers the function', () => {
  const functions = new Map();
  assert.equal(calculate('f(x) = x*2', {}, functions), undefined);
  assert.deepEqual([...functions.keys()], ['f']);
  assert.deepEqual(functions.get('f').params, ['x']);
});

test('user functions: define then call', () => {
  const calc = createCalculator();
  calc.run('f(x) = x*2');
  assert.equal(calc.run('f(4)'), 8);
  assert.equal(calc.run('f(f(3)) + 1'), 13);
});

test('user functions: several parameters and no parameters', () => {
  const calc = createCalculator();
  calc.run('hyp(a, b) = sqrt(a^2 + b^2)');
  calc.run('answer() = 42');
  assert.equal(calc.run('hyp(3, 4)'), 5);
  assert.equal(calc.run('answer()'), 42);
  assert.equal(calc.run('answer() + hyp(6, 8)'), 52);
});

test('user functions: bodies can use built-ins and other user functions', () => {
  const calc = createCalculator();
  calc.run('sq(x) = x*x');
  calc.run('clamp(x, lo, hi) = max(lo, min(x, hi))');
  calc.run('norm(x, y) = sqrt(sq(x) + sq(y))');
  assert.equal(calc.run('clamp(15, 0, 10)'), 10);
  assert.equal(calc.run('clamp(-3, 0, 10)'), 0);
  assert.equal(calc.run('norm(3, 4)'), 5);
});

test('user functions: bodies can read global variables', () => {
  const calc = createCalculator({ rate: 3 });
  calc.run('scale(x) = x * rate');
  assert.equal(calc.run('scale(5)'), 15);
  calc.vars.rate = 10;
  assert.equal(calc.run('scale(5)'), 50);
});

test('user functions: parameters shadow global variables', () => {
  const calc = createCalculator({ x: 100 });
  calc.run('f(x) = x + 1');
  assert.equal(calc.run('f(1)'), 2);
  assert.equal(calc.run('x'), 100);
});

test('user functions: parameters are not visible outside the call', () => {
  const calc = createCalculator();
  calc.run('f(x) = x');
  calc.run('f(5)');
  assert.throws(() => calc.run('x'), /Undefined variable "x"/);
});

test('user functions: functions may be defined in any order (late binding)', () => {
  const calc = createCalculator();
  calc.run('outer(x) = inner(x) + 1');
  assert.throws(() => calc.run('outer(1)'), /Undefined function "inner"/);
  calc.run('inner(x) = x * 10');
  assert.equal(calc.run('outer(2)'), 21);
});

test('user functions: redefinition replaces the old function', () => {
  const calc = createCalculator();
  calc.run('f(x) = x + 1');
  assert.equal(calc.run('f(1)'), 2);
  calc.run('f(x) = x + 100');
  assert.equal(calc.run('f(1)'), 101);
});

test('user functions: the argument count must match', () => {
  const calc = createCalculator();
  calc.run('f(x, y) = x + y');
  assert.throws(() => calc.run('f(1)'), /Function "f" expects 2 arguments but got 1/);
  assert.throws(() => calc.run('f(1, 2, 3)'), CalcEvalError);
  calc.run('g(x) = x');
  assert.throws(() => calc.run('g()'), /expects 1 argument but got 0/);
});

test('user functions: built-ins cannot be redefined', () => {
  for (const name of ['sin', 'cos', 'sqrt', 'min', 'max']) {
    assert.throws(() => calculate(`${name}(x) = x`), /Cannot redefine built-in function/, name);
  }
});

test('user functions: runaway recursion is stopped', () => {
  const calc = createCalculator();
  calc.run('loop(x) = loop(x + 1)');
  assert.throws(() => calc.run('loop(0)'), /Maximum call depth exceeded/);
  calc.run('f(x) = g(x)');
  calc.run('g(x) = f(x)');
  assert.throws(() => calc.run('f(1)'), CalcEvalError);
  assert.equal(calc.run('1 + 1'), 2); // still usable afterwards
});

test('user functions: errors inside a body surface at the call', () => {
  const calc = createCalculator();
  calc.run('inv(x) = 1 / x');
  assert.throws(() => calc.run('inv(0)'), /Division by zero/);
  assert.equal(calc.run('inv(4)'), 0.25);
});

test('user functions: a function and a variable may share a name', () => {
  const calc = createCalculator({ f: 7 });
  calc.run('f(x) = x * 2');
  assert.equal(calc.run('f + f(1)'), 9);
});

test('user functions: odd names like __proto__ and constructor are safe', () => {
  const calc = createCalculator();
  calc.run('__proto__(x) = x + 1');
  calc.run('constructor(x) = x + 2');
  assert.equal(calc.run('__proto__(1)'), 2);
  assert.equal(calc.run('constructor(1)'), 3);
  assert.throws(() => calc.run('toString(1)'), /Undefined function "toString"/);
});

test('user functions: separate calculators do not share definitions', () => {
  const a = createCalculator();
  const b = createCalculator();
  a.run('f(x) = x');
  assert.equal(a.run('f(1)'), 1);
  assert.throws(() => b.run('f(1)'), CalcEvalError);
});

test('user functions: createCalculator copies its initial variables', () => {
  const initial = { x: 1 };
  const calc = createCalculator(initial);
  calc.vars.x = 2;
  assert.equal(initial.x, 1);
});

test('user functions: evaluate validates the functions argument', () => {
  assert.throws(() => evaluate(parse('1'), {}, {}), TypeError);
  assert.throws(() => evaluate(parse('1'), {}, null), TypeError);
});

test('user functions: expressions still work exactly as before', () => {
  const calc = createCalculator({ x: 2 });
  assert.equal(calc.run('2^3^2 + -x'), 510);
  assert.equal(calc.run('(1+2)*3'), 9);
});
