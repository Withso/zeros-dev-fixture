import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  tokenize,
  parse,
  evaluate,
  calculate,
  CalcError,
  TokenizeError,
  ParseError,
  EvaluationError,
  BUILTIN_FUNCTIONS,
} from './calc.mjs';

// AST helpers
const n = (value) => ({ type: 'num', value });
const v = (name) => ({ type: 'var', name });
const neg = (arg) => ({ type: 'unary', op: '-', arg });
const bin = (op, left, right) => ({ type: 'binary', op, left, right });

const types = (src) => tokenize(src).map((t) => t.type);
const values = (src) => tokenize(src).map((t) => t.value);

describe('tokenize', () => {
  test('tokenizes integers and operators', () => {
    assert.deepEqual(types('1+2'), ['number', 'op', 'number', 'eof']);
    assert.deepEqual(values('1+2'), [1, '+', 2, null]);
  });

  test('tokenizes every operator', () => {
    const ops = tokenize('+ - * / ^').filter((t) => t.type === 'op');
    assert.deepEqual(ops.map((t) => t.value), ['+', '-', '*', '/', '^']);
  });

  test('tokenizes decimals, leading dots, trailing dots and exponents', () => {
    assert.deepEqual(values('3.14 .5 2. 1e3 2.5E-2 4e+1').slice(0, -1), [3.14, 0.5, 2, 1000, 0.025, 40]);
  });

  test('skips spaces, tabs and newlines', () => {
    assert.deepEqual(values(' 1 \t+\n 2 ').slice(0, -1), [1, '+', 2]);
  });

  test('tokenizes identifiers with underscores and digits', () => {
    const tokens = tokenize('x _y rate_2 Abc9');
    assert.deepEqual(tokens.slice(0, -1).map((t) => [t.type, t.value]), [
      ['ident', 'x'],
      ['ident', '_y'],
      ['ident', 'rate_2'],
      ['ident', 'Abc9'],
    ]);
  });

  test('tokenizes parentheses', () => {
    assert.deepEqual(types('(1)'), ['lparen', 'number', 'rparen', 'eof']);
  });

  test('records the start position of each token', () => {
    assert.deepEqual(tokenize('12 + x').map((t) => t.pos), [0, 3, 5, 6]);
  });

  test('always ends with an eof token, even for empty input', () => {
    assert.deepEqual(tokenize(''), [{ type: 'eof', value: null, pos: 0 }]);
    assert.deepEqual(tokenize('   '), [{ type: 'eof', value: null, pos: 3 }]);
  });

  test('a number followed by letters becomes a number then an identifier', () => {
    assert.deepEqual(types('2e'), ['number', 'ident', 'eof']);
    assert.deepEqual(types('2x'), ['number', 'ident', 'eof']);
  });

  test('throws TokenizeError with a position for unexpected characters', () => {
    assert.throws(
      () => tokenize('1 + $'),
      (err) => err instanceof TokenizeError && err.pos === 4 && /unexpected character '\$'/.test(err.message),
    );
  });

  test('rejects other unsupported characters', () => {
    for (const src of ['1 % 2', '[1]', '1 ! 2', 'a.b', '{x}']) {
      assert.throws(() => tokenize(src), TokenizeError, src);
    }
  });

  test('throws TokenizeError for numbers that overflow', () => {
    assert.throws(() => tokenize('1e999'), TokenizeError);
  });

  test('throws TypeError for non-string input', () => {
    for (const bad of [undefined, null, 5, {}, ['1']]) {
      assert.throws(() => tokenize(bad), TypeError);
    }
  });

  test('error classes form a hierarchy rooted at CalcError', () => {
    const err = new TokenizeError('boom', 3);
    assert.ok(err instanceof CalcError);
    assert.ok(err instanceof Error);
    assert.equal(err.name, 'TokenizeError');
    assert.equal(err.message, 'boom at position 3');
    assert.ok(new ParseError('x') instanceof CalcError);
    assert.ok(new EvaluationError('x') instanceof CalcError);
  });
});

describe('parse', () => {
  test('parses a number', () => {
    assert.deepEqual(parse('42'), n(42));
  });

  test('parses a variable', () => {
    assert.deepEqual(parse('width'), v('width'));
  });

  test('parses a binary expression', () => {
    assert.deepEqual(parse('1 + 2'), bin('+', n(1), n(2)));
  });

  test('* and / bind tighter than + and -', () => {
    assert.deepEqual(parse('1 + 2 * 3'), bin('+', n(1), bin('*', n(2), n(3))));
    assert.deepEqual(parse('1 - 6 / 3'), bin('-', n(1), bin('/', n(6), n(3))));
  });

  test('subtraction is left-associative', () => {
    assert.deepEqual(parse('7 - 2 - 1'), bin('-', bin('-', n(7), n(2)), n(1)));
  });

  test('division is left-associative', () => {
    assert.deepEqual(parse('8 / 4 / 2'), bin('/', bin('/', n(8), n(4)), n(2)));
  });

  test('^ is right-associative', () => {
    assert.deepEqual(parse('2 ^ 3 ^ 2'), bin('^', n(2), bin('^', n(3), n(2))));
  });

  test('^ binds tighter than * and /', () => {
    assert.deepEqual(parse('2 * 3 ^ 2'), bin('*', n(2), bin('^', n(3), n(2))));
  });

  test('^ binds tighter than a unary minus on its left', () => {
    assert.deepEqual(parse('-2 ^ 2'), neg(bin('^', n(2), n(2))));
  });

  test('a unary minus is allowed in an exponent', () => {
    assert.deepEqual(parse('2 ^ -2'), bin('^', n(2), neg(n(2))));
  });

  test('parentheses override precedence', () => {
    assert.deepEqual(parse('(1 + 2) * 3'), bin('*', bin('+', n(1), n(2)), n(3)));
  });

  test('parentheses nest', () => {
    assert.deepEqual(parse('((4))'), n(4));
    assert.deepEqual(parse('(1 + (2 * (3 - x)))'), bin('+', n(1), bin('*', n(2), bin('-', n(3), v('x')))));
  });

  test('unary minus and plus can be chained', () => {
    assert.deepEqual(parse('--3'), neg(neg(n(3))));
    assert.deepEqual(parse('+3'), { type: 'unary', op: '+', arg: n(3) });
    assert.deepEqual(parse('1 - -2'), bin('-', n(1), neg(n(2))));
  });

  test('accepts a token array as well as a string', () => {
    assert.deepEqual(parse(tokenize('1 + x')), bin('+', n(1), v('x')));
  });

  test('throws ParseError for empty input', () => {
    assert.throws(() => parse(''), (err) => err instanceof ParseError && /end of input/.test(err.message));
  });

  test('throws ParseError for a dangling operator', () => {
    assert.throws(() => parse('1 +'), ParseError);
    assert.throws(() => parse('2 ^'), ParseError);
    assert.throws(() => parse('-'), ParseError);
  });

  test('throws ParseError for a leading binary operator', () => {
    assert.throws(() => parse('* 2'), ParseError);
    assert.throws(() => parse('^ 2'), ParseError);
  });

  test('throws ParseError for consecutive binary operators and reports the position', () => {
    assert.throws(
      () => parse('1 + * 2'),
      (err) => err instanceof ParseError && err.pos === 4 && /unexpected '\*'/.test(err.message),
    );
  });

  test('throws ParseError for a missing closing parenthesis', () => {
    assert.throws(
      () => parse('(1 + 2'),
      (err) => err instanceof ParseError && /expected '\)'/.test(err.message),
    );
  });

  test('throws ParseError for an unmatched closing parenthesis', () => {
    assert.throws(
      () => parse('1 + 2)'),
      (err) => err instanceof ParseError && err.pos === 5,
    );
  });

  test('throws ParseError for empty parentheses', () => {
    assert.throws(() => parse('()'), ParseError);
  });

  test('throws ParseError for adjacent operands (no implicit multiplication)', () => {
    assert.throws(() => parse('1 2'), ParseError);
    assert.throws(() => parse('2x'), ParseError);
    assert.throws(() => parse('(1)(2)'), ParseError);
  });

  test('throws ParseError for pathologically deep nesting', () => {
    assert.throws(() => parse('('.repeat(1000) + '1' + ')'.repeat(1000)), ParseError);
    assert.throws(() => parse('-'.repeat(1000) + '1'), ParseError);
  });

  test('reasonable nesting depth still parses', () => {
    assert.deepEqual(parse('('.repeat(100) + '1' + ')'.repeat(100)), n(1));
  });

  test('propagates TokenizeError from the tokenizer', () => {
    assert.throws(() => parse('1 + #'), TokenizeError);
  });

  test('throws TypeError for input that is neither a string nor a token array', () => {
    for (const bad of [undefined, null, 5, {}, [], [{ type: 'number', value: 1, pos: 0 }]]) {
      assert.throws(() => parse(bad), TypeError);
    }
  });
});

describe('evaluate', () => {
  test('evaluates a number', () => {
    assert.equal(evaluate(n(5)), 5);
  });

  test('evaluates each binary operator', () => {
    assert.equal(evaluate(bin('+', n(2), n(3))), 5);
    assert.equal(evaluate(bin('-', n(2), n(3))), -1);
    assert.equal(evaluate(bin('*', n(2), n(3))), 6);
    assert.equal(evaluate(bin('/', n(10), n(4))), 2.5);
    assert.equal(evaluate(bin('^', n(2), n(10))), 1024);
  });

  test('evaluates unary minus and plus', () => {
    assert.equal(evaluate(neg(n(3))), -3);
    assert.equal(evaluate(neg(neg(n(3)))), 3);
    assert.equal(evaluate({ type: 'unary', op: '+', arg: n(3) }), 3);
  });

  test('looks up variables', () => {
    assert.equal(evaluate(bin('*', v('x'), v('y')), { x: 6, y: 7 }), 42);
  });

  test('throws EvaluationError for an undefined variable', () => {
    assert.throws(
      () => evaluate(v('missing'), { x: 1 }),
      (err) => err instanceof EvaluationError && /undefined variable 'missing'/.test(err.message),
    );
  });

  test('does not resolve variables through the prototype chain', () => {
    for (const name of ['toString', 'constructor', '__proto__', 'hasOwnProperty']) {
      assert.throws(() => evaluate(v(name), {}), EvaluationError, name);
    }
  });

  test('throws EvaluationError when a variable is not a number', () => {
    for (const bad of ['5', null, undefined, true, NaN, {}]) {
      assert.throws(() => evaluate(v('x'), { x: bad }), EvaluationError, String(bad));
    }
  });

  test('throws EvaluationError for division by zero', () => {
    assert.throws(() => evaluate(bin('/', n(1), n(0))), (err) => err instanceof EvaluationError && /division by zero/.test(err.message));
    assert.throws(() => evaluate(bin('/', n(1), bin('-', n(2), n(2)))), EvaluationError);
  });

  test('allows zero as a numerator', () => {
    assert.equal(evaluate(bin('/', n(0), n(5))), 0);
  });

  test('throws EvaluationError when a power has no real result', () => {
    assert.throws(() => evaluate(bin('^', neg(n(1)), n(0.5))), EvaluationError);
  });

  test('supports fractional and negative exponents', () => {
    assert.equal(evaluate(bin('^', n(4), n(0.5))), 2);
    assert.equal(evaluate(bin('^', n(2), neg(n(1)))), 0.5);
  });

  test('never returns negative zero', () => {
    assert.ok(Object.is(evaluate(neg(n(0))), 0));
    assert.ok(Object.is(evaluate(bin('*', n(0), neg(n(1)))), 0));
    assert.ok(Object.is(evaluate(bin('/', n(0), neg(n(1)))), 0));
  });

  test('throws TypeError for malformed AST nodes', () => {
    for (const bad of [undefined, null, {}, { type: 'nope' }, 'x', 5]) {
      assert.throws(() => evaluate(bad), TypeError);
    }
    assert.throws(() => evaluate({ type: 'binary', op: '%', left: n(1), right: n(2) }), TypeError);
  });

  test('throws TypeError when variables is not an object', () => {
    for (const bad of [null, 5, 'x']) {
      assert.throws(() => evaluate(n(1), bad), TypeError);
    }
  });
});

describe('calculate', () => {
  test('evaluates arithmetic with the right precedence', () => {
    assert.equal(calculate('1 + 2 * 3'), 7);
    assert.equal(calculate('(1 + 2) * 3'), 9);
    assert.equal(calculate('2 * 3 ^ 2'), 18);
    assert.equal(calculate('(2 + 3) * 4 ^ 2 / 8 - -1'), 11);
  });

  test('applies associativity rules', () => {
    assert.equal(calculate('7 - 2 - 1'), 4);
    assert.equal(calculate('100 / 10 / 5'), 2);
    assert.equal(calculate('2 ^ 3 ^ 2'), 512);
  });

  test('handles unary minus against exponentiation', () => {
    assert.equal(calculate('-2 ^ 2'), -4);
    assert.equal(calculate('(-2) ^ 2'), 4);
    assert.equal(calculate('2 ^ -1'), 0.5);
    assert.equal(calculate('--3'), 3);
    assert.equal(calculate('3 - -3'), 6);
  });

  test('substitutes variables', () => {
    assert.equal(calculate('x ^ 2 + y', { x: 3, y: 1 }), 10);
    assert.equal(calculate('-x', { x: 4 }), -4);
  });

  test('reads numbers in decimal and exponent form', () => {
    assert.equal(calculate('1.5 * 4'), 6);
    assert.equal(calculate('1e2 + .5'), 100.5);
  });

  test('surfaces tokenize, parse and evaluation errors', () => {
    assert.throws(() => calculate('1 $ 2'), TokenizeError);
    assert.throws(() => calculate('1 +'), ParseError);
    assert.throws(() => calculate('1 / 0'), EvaluationError);
    assert.throws(() => calculate('y + 1', {}), EvaluationError);
  });

  test('all library errors are CalcError instances', () => {
    for (const src of ['1 $ 2', '1 +', '1 / 0']) {
      assert.throws(() => calculate(src), CalcError, src);
    }
  });
});

// ---------------------------------------------------------------------------
// Functions: built-ins and user-defined
// ---------------------------------------------------------------------------

const call = (name, ...args) => ({ type: 'call', name, args });
const def = (name, params, body) => ({ type: 'def', name, params, body });

describe('tokenize (functions)', () => {
  test('tokenizes commas and equals signs', () => {
    assert.deepEqual(types('f(a, b) = a'), [
      'ident', 'lparen', 'ident', 'comma', 'ident', 'rparen', 'eq', 'ident', 'eof',
    ]);
    assert.deepEqual(tokenize('a,=').slice(1, 3).map((t) => [t.type, t.value, t.pos]), [
      ['comma', ',', 1],
      ['eq', '=', 2],
    ]);
  });
});

describe('parse (function calls)', () => {
  test('parses a call with one argument', () => {
    assert.deepEqual(parse('sin(x)'), call('sin', v('x')));
  });

  test('parses a call with several arguments', () => {
    assert.deepEqual(parse('max(1, x, 3)'), call('max', n(1), v('x'), n(3)));
  });

  test('parses a call with no arguments', () => {
    assert.deepEqual(parse('f()'), call('f'));
  });

  test('parses expressions and nested calls as arguments', () => {
    assert.deepEqual(
      parse('max(1 + 2, min(3, 4))'),
      call('max', bin('+', n(1), n(2)), call('min', n(3), n(4))),
    );
  });

  test('a call is a primary: it binds tighter than ^, * and unary minus', () => {
    assert.deepEqual(parse('2 * sqrt(4) ^ 2'), bin('*', n(2), bin('^', call('sqrt', n(4)), n(2))));
    assert.deepEqual(parse('-sin(x)'), neg(call('sin', v('x'))));
  });

  test('a name followed by parentheses is a call, otherwise a variable', () => {
    assert.deepEqual(parse('min + 1'), bin('+', v('min'), n(1)));
    assert.deepEqual(parse('min (1)'), call('min', n(1)));
  });

  test('throws ParseError for trailing, leading and doubled commas in a call', () => {
    for (const src of ['min(1,)', 'min(,1)', 'min(1,,2)']) {
      assert.throws(() => parse(src), ParseError, src);
    }
  });

  test('throws ParseError for an unclosed call', () => {
    assert.throws(
      () => parse('min(1, 2'),
      (err) => err instanceof ParseError && /expected '\)' but found end of input/.test(err.message),
    );
    assert.throws(() => parse('min(1 2)'), ParseError);
  });

  test('throws ParseError for commas outside a call', () => {
    assert.throws(() => parse('1, 2'), ParseError);
    assert.throws(() => parse('(1, 2)'), ParseError);
  });

  test('throws ParseError for deeply nested calls', () => {
    assert.throws(() => parse('f('.repeat(1000) + '1' + ')'.repeat(1000)), ParseError);
  });
});

describe('parse (function definitions)', () => {
  test('parses a one-parameter definition', () => {
    assert.deepEqual(parse('f(x) = x*2'), def('f', ['x'], bin('*', v('x'), n(2))));
  });

  test('parses multi-parameter and zero-parameter definitions', () => {
    assert.deepEqual(parse('g(a, b) = a + b'), def('g', ['a', 'b'], bin('+', v('a'), v('b'))));
    assert.deepEqual(parse('k() = 7'), def('k', [], n(7)));
  });

  test('ignores whitespace around the parts of a definition', () => {
    assert.deepEqual(parse('  f( x ,y )=x+y '), def('f', ['x', 'y'], bin('+', v('x'), v('y'))));
  });

  test('the body can call other functions', () => {
    assert.deepEqual(parse('h(a) = sqrt(a) + f(a)'), def('h', ['a'], bin('+', call('sqrt', v('a')), call('f', v('a')))));
  });

  test('throws ParseError for duplicate parameters', () => {
    assert.throws(
      () => parse('f(x, x) = x'),
      (err) => err instanceof ParseError && /duplicate parameter 'x'/.test(err.message) && err.pos === 5,
    );
  });

  test('throws ParseError when a parameter is not an identifier', () => {
    assert.throws(
      () => parse('f(1) = 2'),
      (err) => err instanceof ParseError && /parameters must be plain identifiers/.test(err.message),
    );
    assert.throws(() => parse('f(x + 1) = 2'), ParseError);
    assert.throws(() => parse('f(x,) = 2'), ParseError);
  });

  test('throws ParseError for a missing body', () => {
    assert.throws(() => parse('f(x) ='), (err) => err instanceof ParseError && /end of input/.test(err.message));
  });

  test('throws ParseError for a stray equals sign', () => {
    for (const src of ['x = 2', '1 = 2', '1 + f(x) = 2', 'f(x) = g(y) = 2', '=']) {
      assert.throws(() => parse(src), ParseError, src);
    }
  });
});

describe('built-in functions', () => {
  test('sin and cos work in radians', () => {
    assert.equal(calculate('sin(0)'), 0);
    assert.equal(calculate('cos(0)'), 1);
    assert.equal(calculate('sin(pi / 2)', { pi: Math.PI }), 1);
    assert.equal(calculate('cos(pi)', { pi: Math.PI }), -1);
  });

  test('sqrt returns square roots', () => {
    assert.equal(calculate('sqrt(16)'), 4);
    assert.equal(calculate('sqrt(0)'), 0);
    assert.equal(calculate('sqrt(2.25)'), 1.5);
  });

  test('min and max accept one argument', () => {
    assert.equal(calculate('min(5)'), 5);
    assert.equal(calculate('max(-5)'), -5);
  });

  test('min and max accept any number of arguments', () => {
    assert.equal(calculate('min(4, 2, 9)'), 2);
    assert.equal(calculate('max(4, 2, 9)'), 9);
    assert.equal(calculate('max(1, 5, 3, 8, 2, 7)'), 8);
    const many = Array.from({ length: 500 }, (_, i) => i).join(', ');
    assert.equal(calculate(`min(${many})`), 0);
    assert.equal(calculate(`max(${many})`), 499);
  });

  test('arguments can be arbitrary expressions and variables', () => {
    assert.equal(calculate('max(x * 2, y ^ 2, -1)', { x: 3, y: 2 }), 6);
    assert.equal(calculate('min(1 + 1, 3 - 2)'), 1);
  });

  test('calls nest and combine with operators', () => {
    assert.equal(calculate('max(sqrt(16), min(10, 20)) - cos(0)'), 9);
    assert.equal(calculate('-sqrt(9) ^ 2'), -9);
    assert.equal(calculate('2 * sqrt(4) ^ 2'), 8);
  });

  test('sqrt of a negative number throws EvaluationError', () => {
    assert.throws(
      () => calculate('sqrt(-1)'),
      (err) => err instanceof EvaluationError && /not a real number/.test(err.message),
    );
  });

  test('a NaN result throws EvaluationError', () => {
    assert.throws(() => calculate('sin(x)', { x: Infinity }), EvaluationError);
  });

  test('wrong argument counts throw EvaluationError', () => {
    assert.throws(() => calculate('sin()'), (err) => err instanceof EvaluationError && /sin expects 1 argument but got 0/.test(err.message));
    assert.throws(() => calculate('cos(1, 2)'), /cos expects 1 argument but got 2/);
    assert.throws(() => calculate('sqrt(1, 2, 3)'), /sqrt expects 1 argument but got 3/);
    assert.throws(() => calculate('min()'), (err) => err instanceof EvaluationError && /min expects at least 1 argument but got 0/.test(err.message));
    assert.throws(() => calculate('max()'), EvaluationError);
  });

  test('errors inside arguments propagate', () => {
    assert.throws(() => calculate('sin(1 / 0)'), /division by zero/);
    assert.throws(() => calculate('max(1, missing)'), /undefined variable 'missing'/);
  });

  test('an unknown function throws EvaluationError', () => {
    assert.throws(
      () => calculate('foo(1)'),
      (err) => err instanceof EvaluationError && /undefined function 'foo'/.test(err.message),
    );
  });

  test('function names and variable names are separate namespaces', () => {
    assert.equal(calculate('max(min, 2)', { min: 5 }), 5);
    assert.throws(() => calculate('min'), /undefined variable 'min'/);
  });

  test('never returns negative zero', () => {
    assert.ok(Object.is(calculate('min(0, z)', { z: -0 }), 0));
    assert.ok(Object.is(calculate('sin(z)', { z: -0 }), 0));
  });

  test('BUILTIN_FUNCTIONS lists the built-in names', () => {
    assert.deepEqual([...BUILTIN_FUNCTIONS].sort(), ['cos', 'max', 'min', 'sin', 'sqrt']);
  });
});

describe('user-defined functions', () => {
  test('a definition registers the function and returns undefined', () => {
    const functions = new Map();
    assert.equal(calculate('f(x) = x*2', {}, functions), undefined);
    assert.ok(functions.has('f'));
    assert.deepEqual(functions.get('f').params, ['x']);
  });

  test('a defined function can be called', () => {
    const functions = new Map();
    calculate('f(x) = x*2', {}, functions);
    assert.equal(calculate('f(21)', {}, functions), 42);
    assert.equal(calculate('f(f(3)) + 1', {}, functions), 13);
  });

  test('functions can take several parameters', () => {
    const functions = new Map();
    calculate('g(a, b, c) = a * b + c', {}, functions);
    assert.equal(calculate('g(3, 4, 1)', {}, functions), 13);
  });

  test('functions can take no parameters', () => {
    const functions = new Map();
    calculate('k() = 7', {}, functions);
    assert.equal(calculate('k() + 1', {}, functions), 8);
  });

  test('bodies can use built-in functions', () => {
    const functions = new Map();
    calculate('hyp(a, b) = sqrt(a^2 + b^2)', {}, functions);
    assert.equal(calculate('hyp(3, 4)', {}, functions), 5);
  });

  test('functions can call other user functions', () => {
    const functions = new Map();
    calculate('double(x) = x * 2', {}, functions);
    calculate('inc(x) = double(x) + 1', {}, functions);
    assert.equal(calculate('inc(5)', {}, functions), 11);
  });

  test('functions are resolved at call time, so definition order does not matter', () => {
    const functions = new Map();
    calculate('outer(x) = inner(x) + 1', {}, functions);
    assert.throws(() => calculate('outer(1)', {}, functions), /undefined function 'inner'/);
    calculate('inner(x) = x * 10', {}, functions);
    assert.equal(calculate('outer(2)', {}, functions), 21);
  });

  test('redefining a user function replaces it', () => {
    const functions = new Map();
    calculate('f(x) = x + 1', {}, functions);
    calculate('f(x) = x + 100', {}, functions);
    assert.equal(calculate('f(1)', {}, functions), 101);
  });

  test('parameters shadow global variables without changing them', () => {
    const functions = new Map();
    const vars = { x: 100 };
    calculate('f(x) = x + 1', vars, functions);
    assert.equal(calculate('f(1)', vars, functions), 2);
    assert.equal(calculate('x', vars, functions), 100);
    assert.deepEqual(vars, { x: 100 });
  });

  test('bodies can read global variables supplied at call time', () => {
    const functions = new Map();
    calculate('scale(x) = x * k', {}, functions);
    assert.equal(calculate('scale(2)', { k: 3 }, functions), 6);
    assert.throws(() => calculate('scale(2)', {}, functions), /undefined variable 'k'/);
  });

  test('wrong argument counts throw EvaluationError', () => {
    const functions = new Map();
    calculate('f(x) = x', {}, functions);
    calculate('k() = 1', {}, functions);
    assert.throws(() => calculate('f()', {}, functions), (err) => err instanceof EvaluationError && /f expects 1 argument but got 0/.test(err.message));
    assert.throws(() => calculate('f(1, 2)', {}, functions), /f expects 1 argument but got 2/);
    assert.throws(() => calculate('k(1)', {}, functions), /k expects 0 arguments but got 1/);
  });

  test('built-in functions cannot be redefined', () => {
    const functions = new Map();
    for (const src of ['sin(x) = x', 'min(a, b) = a', 'sqrt(x) = 0']) {
      assert.throws(
        () => calculate(src, {}, functions),
        (err) => err instanceof EvaluationError && /cannot redefine built-in function/.test(err.message),
        src,
      );
    }
    assert.equal(functions.size, 0);
  });

  test('unbounded recursion throws EvaluationError instead of overflowing the stack', () => {
    const functions = new Map();
    calculate('f(x) = f(x) + 1', {}, functions);
    assert.throws(() => calculate('f(1)', {}, functions), (err) => err instanceof EvaluationError && /maximum call depth/.test(err.message));
  });

  test('mutual recursion is also caught', () => {
    const functions = new Map();
    calculate('a(x) = b(x)', {}, functions);
    calculate('b(x) = a(x)', {}, functions);
    assert.throws(() => calculate('a(1)', {}, functions), /maximum call depth/);
  });

  test('definitions do not leak between calls that do not share a Map', () => {
    calculate('lonely(x) = x', {});
    assert.throws(() => calculate('lonely(1)', {}), /undefined function 'lonely'/);
  });

  test('a call evaluates its arguments in the caller scope', () => {
    const functions = new Map();
    calculate('f(x) = x * 2', {}, functions);
    assert.equal(calculate('f(x + 1)', { x: 4 }, functions), 10);
  });

  test('errors inside a function body propagate', () => {
    const functions = new Map();
    calculate('inv(x) = 1 / x', {}, functions);
    assert.throws(() => calculate('inv(0)', {}, functions), /division by zero/);
  });

  test('evaluate handles a definition node directly', () => {
    const functions = new Map();
    assert.equal(evaluate(def('f', ['x'], bin('*', v('x'), n(3))), {}, functions), undefined);
    assert.equal(evaluate(call('f', n(4)), {}, functions), 12);
  });

  test('evaluate throws TypeError when functions is not a Map', () => {
    for (const bad of [null, {}, [], 'f']) {
      assert.throws(() => evaluate(n(1), {}, bad), TypeError);
    }
  });

  test('a definition nested inside an expression node is rejected', () => {
    assert.throws(() => evaluate(bin('+', n(1), def('f', [], n(1)))), TypeError);
  });

  test('all function errors are CalcError instances', () => {
    for (const src of ['foo(1)', 'sin()', 'sqrt(-4)', 'min(', 'f(1) = 2']) {
      assert.throws(() => calculate(src), CalcError, src);
    }
  });
});

describe('module layout', () => {
  test('calc.mjs re-exports the public API of the lexer, parser, evaluator and errors modules', async () => {
    const [calc, lexer, parser, evaluator, errors, fraction, printer, calculus, latexModule, numeric, plotModule, units, matrixModule, numtheory, basesModule, polynomialModule, regressionModule, odeModule, taylorModule] = await Promise.all([
      import('./calc.mjs'),
      import('./lexer.mjs'),
      import('./parser.mjs'),
      import('./evaluator.mjs'),
      import('./errors.mjs'),
      import('./fraction.mjs'),
      import('./printer.mjs'),
      import('./calculus.mjs'),
      import('./latex.mjs'),
      import('./numeric.mjs'),
      import('./plot.mjs'),
      import('./units.mjs'),
      import('./matrix.mjs'),
      import('./numtheory.mjs'),
      import('./bases.mjs'),
      import('./polynomial.mjs'),
      import('./regression.mjs'),
      import('./ode.mjs'),
      import('./taylor.mjs'),
    ]);
    assert.deepEqual(Object.keys(calc).sort(), [
      'BUILTIN_FUNCTIONS', 'BaseError', 'CalcError', 'DifferentiationError', 'EvaluationError', 'Fraction', 'FractionError',
      'MatrixError', 'NumberTheoryError', 'NumericError', 'ParseError', 'PolynomialError', 'RegressionError', 'TokenizeError',
      'UnitError', 'binomial', 'bitAnd', 'bitLength', 'bitNot', 'bitOr', 'bitXor', 'calculate', 'compatible', 'convert',
      'convertQuantity', 'correlation', 'covariance', 'derivative', 'determinant', 'differentiate', 'dimensions', 'eulerPhi',
      'evaluate', 'factorial', 'fibonacci', 'findRoot', 'findRoots', 'format', 'formatMatrix', 'fromBase', 'gcd',
      'identityMatrix', 'integrate', 'inverse', 'isPrime', 'latex', 'lcm', 'linearRegression', 'matrixAdd', 'matrixMultiply',
      'modInverse', 'modPow', 'nextPrime', 'parse', 'parseInteger', 'parseMatrix', 'parseUnit', 'plot', 'polyAdd',
      'polyDerivative', 'polyDivide', 'polyEvaluate', 'polyFit', 'polyIntegral', 'polyMultiply', 'polyRoots', 'polySubtract',
      'polyToString', 'popcount', 'primeFactors', 'primesUpTo', 'rSquared', 'rank', 'shiftLeft', 'shiftRight', 'simplify',
      'solveLinear', 'solveOde', 'taylor', 'toBase', 'toLatex', 'toPolynomial', 'toSigned', 'toUnsigned', 'tokenize', 'transpose', 'unitCatalog',
      'unparse',
    ]);
    assert.equal(calc.tokenize, lexer.tokenize);
    assert.equal(calc.parse, parser.parse);
    assert.equal(calc.evaluate, evaluator.evaluate);
    assert.equal(calc.BUILTIN_FUNCTIONS, evaluator.BUILTIN_FUNCTIONS);
    for (const name of ['CalcError', 'TokenizeError', 'ParseError', 'EvaluationError']) {
      assert.equal(calc[name], errors[name]);
    }
    assert.equal(calc.Fraction, fraction.Fraction);
    assert.equal(calc.FractionError, fraction.FractionError);
    assert.equal(calc.unparse, printer.unparse);
    assert.equal(calc.simplify, calculus.simplify);
    assert.equal(calc.toLatex, latexModule.toLatex);
    assert.equal(calc.integrate, numeric.integrate);
    assert.equal(calc.findRoot, numeric.findRoot);
    assert.equal(calc.findRoots, numeric.findRoots);
    assert.equal(calc.plot, plotModule.plot);
    assert.equal(calc.convert, units.convert);
    assert.equal(calc.convertQuantity, units.convertQuantity);
    assert.equal(calc.parseUnit, units.parseUnit);
    assert.equal(calc.dimensions, units.dimensions);
    assert.equal(calc.compatible, units.compatible);
    assert.equal(calc.unitCatalog, units.unitCatalog);
    assert.equal(calc.UnitError, errors.UnitError);
    assert.equal(calc.MatrixError, errors.MatrixError);
    assert.equal(calc.NumberTheoryError, errors.NumberTheoryError);
    assert.equal(calc.BaseError, errors.BaseError);
    assert.equal(calc.PolynomialError, errors.PolynomialError);
    assert.equal(calc.RegressionError, errors.RegressionError);
    assert.equal(calc.solveOde, odeModule.solveOde);
    assert.equal(calc.taylor, taylorModule.taylor);
    for (const name of ['covariance', 'correlation', 'linearRegression', 'polyFit', 'rSquared']) {
      assert.equal(calc[name], regressionModule[name], name);
    }
    for (const name of ['toPolynomial', 'polyToString', 'polyEvaluate', 'polyAdd', 'polySubtract', 'polyMultiply', 'polyDivide', 'polyDerivative', 'polyIntegral', 'polyRoots']) {
      assert.equal(calc[name], polynomialModule[name], name);
    }
    for (const name of ['toBase', 'fromBase', 'parseInteger', 'toUnsigned', 'toSigned', 'bitAnd', 'bitOr', 'bitXor', 'bitNot', 'shiftLeft', 'shiftRight', 'popcount', 'bitLength']) {
      assert.equal(calc[name], basesModule[name], name);
    }
    for (const name of ['gcd', 'lcm', 'factorial', 'binomial', 'fibonacci', 'modPow', 'modInverse', 'isPrime', 'nextPrime', 'primeFactors', 'eulerPhi', 'primesUpTo']) {
      assert.equal(calc[name], numtheory[name], name);
    }
    for (const name of ['parseMatrix', 'formatMatrix', 'identityMatrix', 'transpose', 'matrixAdd', 'matrixMultiply', 'determinant', 'inverse', 'solveLinear', 'rank']) {
      assert.equal(calc[name], matrixModule[name], name);
    }
    assert.equal(calc.NumericError, errors.NumericError);
    assert.equal(calc.differentiate, calculus.differentiate);
    assert.equal(calc.DifferentiationError, errors.DifferentiationError);
  });
});
