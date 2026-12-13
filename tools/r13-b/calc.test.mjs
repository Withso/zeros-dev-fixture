import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILTIN_FUNCTIONS,
  CalcError,
  Calculator,
  MAX_CALL_DEPTH,
  EvaluationError,
  MAX_DEPTH,
  ParseError,
  TokenizeError,
  calculate,
  evaluate,
  parse,
  tokenize,
} from './calc.mjs';

const num = (value) => ({ type: 'num', value });
const variable = (name) => ({ type: 'var', name });
const neg = (arg) => ({ type: 'unary', op: '-', arg });
const bin = (op, left, right) => ({ type: 'binary', op, left, right });

describe('tokenize', () => {
  test('empty and whitespace-only input give no tokens', () => {
    assert.deepEqual(tokenize(''), []);
    assert.deepEqual(tokenize('  \t\n '), []);
  });

  test('integers become number tokens with numeric values', () => {
    const [t] = tokenize('42');
    assert.equal(t.type, 'number');
    assert.equal(t.value, 42);
    assert.equal(t.text, '42');
  });

  test('decimal forms: 3.14, .5 and 5.', () => {
    assert.deepEqual(tokenize('3.14').map((t) => t.value), [3.14]);
    assert.deepEqual(tokenize('.5').map((t) => t.value), [0.5]);
    assert.deepEqual(tokenize('5.').map((t) => t.value), [5]);
  });

  test('exponent notation', () => {
    assert.deepEqual(tokenize('1e3').map((t) => t.value), [1000]);
    assert.deepEqual(tokenize('2.5E-2').map((t) => t.value), [0.025]);
    assert.deepEqual(tokenize('1e+2').map((t) => t.value), [100]);
  });

  test('an "e" without digits is not an exponent: "2e" is a number then an identifier', () => {
    const tokens = tokenize('2e');
    assert.deepEqual(tokens.map((t) => [t.type, t.value]), [
      ['number', 2],
      ['ident', 'e'],
    ]);
  });

  test('identifiers may contain letters, digits and underscores', () => {
    const tokens = tokenize('x _tmp var_2 Abc9');
    assert.deepEqual(tokens.map((t) => t.type), ['ident', 'ident', 'ident', 'ident']);
    assert.deepEqual(tokens.map((t) => t.value), ['x', '_tmp', 'var_2', 'Abc9']);
  });

  test('all five operators are op tokens', () => {
    const tokens = tokenize('+-*/^');
    assert.deepEqual(tokens.map((t) => t.type), ['op', 'op', 'op', 'op', 'op']);
    assert.deepEqual(tokens.map((t) => t.value), ['+', '-', '*', '/', '^']);
  });

  test('parentheses become lparen and rparen tokens', () => {
    assert.deepEqual(tokenize('()').map((t) => t.type), ['lparen', 'rparen']);
  });

  test('tokens record their start and end positions', () => {
    const tokens = tokenize('12 + foo');
    assert.deepEqual(tokens.map((t) => [t.pos, t.end]), [
      [0, 2],
      [3, 4],
      [5, 8],
    ]);
  });

  test('a full expression yields the expected token types', () => {
    const types = tokenize('-(x1 + 2.5) ^ y / 3').map((t) => t.type);
    assert.deepEqual(types, [
      'op', 'lparen', 'ident', 'op', 'number', 'rparen', 'op', 'ident', 'op', 'number',
    ]);
  });

  test('tabs and newlines count as whitespace', () => {
    assert.deepEqual(tokenize('1\t+\n2').map((t) => t.text), ['1', '+', '2']);
  });

  test('an unexpected character throws TokenizeError with its position', () => {
    assert.throws(
      () => tokenize('1 $ 2'),
      (err) => err instanceof TokenizeError && err.position === 2,
    );
    assert.throws(() => tokenize('3 # 4'), TokenizeError);
  });

  test('a lone "." is not a number', () => {
    assert.throws(() => tokenize('.'), TokenizeError);
  });

  test('a number literal that overflows to Infinity throws TokenizeError', () => {
    assert.throws(() => tokenize('1e999'), TokenizeError);
  });

  test('non-string input throws TypeError', () => {
    for (const bad of [undefined, null, 5, [], {}]) {
      assert.throws(() => tokenize(bad), TypeError);
    }
  });
});

describe('parse', () => {
  test('a number', () => {
    assert.deepEqual(parse('7'), num(7));
  });

  test('a variable', () => {
    assert.deepEqual(parse('speed'), variable('speed'));
  });

  test('* binds tighter than +', () => {
    assert.deepEqual(parse('1+2*3'), bin('+', num(1), bin('*', num(2), num(3))));
    assert.deepEqual(parse('1*2+3'), bin('+', bin('*', num(1), num(2)), num(3)));
  });

  test('- is left-associative', () => {
    assert.deepEqual(parse('1-2-3'), bin('-', bin('-', num(1), num(2)), num(3)));
  });

  test('/ is left-associative', () => {
    assert.deepEqual(parse('8/4/2'), bin('/', bin('/', num(8), num(4)), num(2)));
  });

  test('^ is right-associative', () => {
    assert.deepEqual(parse('2^3^2'), bin('^', num(2), bin('^', num(3), num(2))));
  });

  test('^ binds tighter than * and /', () => {
    assert.deepEqual(parse('2*3^2'), bin('*', num(2), bin('^', num(3), num(2))));
    assert.deepEqual(parse('3^2/2'), bin('/', bin('^', num(3), num(2)), num(2)));
  });

  test('unary minus', () => {
    assert.deepEqual(parse('-x'), neg(variable('x')));
    assert.deepEqual(parse('--x'), neg(neg(variable('x'))));
    assert.deepEqual(parse('1 - -2'), bin('-', num(1), neg(num(2))));
  });

  test('unary minus binds looser than ^: -2^2 is -(2^2)', () => {
    assert.deepEqual(parse('-2^2'), neg(bin('^', num(2), num(2))));
  });

  test('a negative exponent is allowed: 2^-1', () => {
    assert.deepEqual(parse('2^-1'), bin('^', num(2), neg(num(1))));
  });

  test('unary minus applies to a product operand: 2*-3', () => {
    assert.deepEqual(parse('2*-3'), bin('*', num(2), neg(num(3))));
  });

  test('parentheses override precedence', () => {
    assert.deepEqual(parse('(1+2)*3'), bin('*', bin('+', num(1), num(2)), num(3)));
    assert.deepEqual(parse('(2^3)^2'), bin('^', bin('^', num(2), num(3)), num(2)));
  });

  test('redundant and nested parentheses are fine', () => {
    assert.deepEqual(parse('((1))'), num(1));
    assert.deepEqual(parse('-(-(x))'), neg(neg(variable('x'))));
  });

  test('accepts a token array as well as a string', () => {
    assert.deepEqual(parse(tokenize('1+2')), parse('1+2'));
  });

  test('an empty expression throws ParseError', () => {
    assert.throws(() => parse(''), ParseError);
    assert.throws(() => parse('   '), ParseError);
  });

  test('a trailing operator throws ParseError at the end of the input', () => {
    assert.throws(
      () => parse('1+'),
      (err) => err instanceof ParseError && err.position === 2,
    );
    assert.throws(() => parse('2^'), ParseError);
  });

  test('a leading binary operator throws ParseError', () => {
    assert.throws(() => parse('*1'), ParseError);
    assert.throws(() => parse('/1'), ParseError);
    assert.throws(() => parse('^2'), ParseError);
  });

  test('unary plus is not supported', () => {
    assert.throws(() => parse('+1'), ParseError);
    assert.throws(() => parse('1 * +2'), ParseError);
  });

  test('two operators in a row throw ParseError', () => {
    assert.throws(() => parse('1 + * 2'), ParseError);
    assert.throws(() => parse('1 ** 2'), ParseError);
  });

  test('a missing closing parenthesis throws ParseError', () => {
    assert.throws(() => parse('(1+2'), ParseError);
    assert.throws(() => parse('((1)'), ParseError);
  });

  test('an unmatched closing parenthesis throws ParseError with its position', () => {
    assert.throws(
      () => parse('1+2)'),
      (err) => err instanceof ParseError && err.position === 3,
    );
  });

  test('empty parentheses throw ParseError', () => {
    assert.throws(() => parse('()'), ParseError);
    assert.throws(() => parse('1 + ()'), ParseError);
  });

  test('adjacent operands throw ParseError (no implicit multiplication)', () => {
    assert.throws(() => parse('1 2'), ParseError);
    assert.throws(() => parse('2x'), ParseError);
    assert.throws(() => parse('x y'), ParseError);
    assert.throws(() => parse('(1)(2)'), ParseError);
    assert.throws(() => parse('1.2.3'), ParseError);
  });

  test('tokenizer errors surface through parse', () => {
    assert.throws(() => parse('1 + $'), TokenizeError);
  });

  test('excessive nesting throws ParseError instead of overflowing the stack', () => {
    const deepParens = '('.repeat(MAX_DEPTH + 10) + '1' + ')'.repeat(MAX_DEPTH + 10);
    assert.throws(() => parse(deepParens), ParseError);
    assert.throws(() => parse('-'.repeat(MAX_DEPTH + 10) + '1'), ParseError);
    // Just under the limit still parses.
    const ok = '('.repeat(MAX_DEPTH - 10) + '1' + ')'.repeat(MAX_DEPTH - 10);
    assert.deepEqual(parse(ok), num(1));
  });

  test('wrong argument types throw TypeError', () => {
    for (const bad of [undefined, null, 5, {}]) {
      assert.throws(() => parse(bad), TypeError);
    }
  });
});

describe('evaluate', () => {
  test('numbers evaluate to themselves', () => {
    assert.equal(evaluate(num(3.5)), 3.5);
  });

  test('the four basic operations', () => {
    assert.equal(evaluate(parse('7 + 3')), 10);
    assert.equal(evaluate(parse('7 - 3')), 4);
    assert.equal(evaluate(parse('7 * 3')), 21);
    assert.equal(evaluate(parse('7 / 2')), 3.5);
  });

  test('exponentiation', () => {
    assert.equal(evaluate(parse('2 ^ 10')), 1024);
    assert.equal(evaluate(parse('9 ^ 0.5')), 3);
    assert.equal(evaluate(parse('5 ^ 0')), 1);
  });

  test('operator precedence', () => {
    assert.equal(evaluate(parse('2 + 3 * 4')), 14);
    assert.equal(evaluate(parse('2 * 3 ^ 2')), 18);
    assert.equal(evaluate(parse('10 - 4 / 2')), 8);
  });

  test('parentheses', () => {
    assert.equal(evaluate(parse('(2 + 3) * 4')), 20);
    assert.equal(evaluate(parse('2 * (3 + 4) * 5')), 70);
  });

  test('left-associativity of - and /', () => {
    assert.equal(evaluate(parse('10 - 3 - 2')), 5);
    assert.equal(evaluate(parse('100 / 10 / 2')), 5);
  });

  test('right-associativity of ^', () => {
    assert.equal(evaluate(parse('2 ^ 3 ^ 2')), 512);
    assert.equal(evaluate(parse('(2 ^ 3) ^ 2')), 64);
  });

  test('unary minus', () => {
    assert.equal(evaluate(parse('-3')), -3);
    assert.equal(evaluate(parse('--3')), 3);
    assert.equal(evaluate(parse('-(2 + 3)')), -5);
    assert.equal(evaluate(parse('4 - -2')), 6);
  });

  test('-2^2 is -4 but (-2)^2 is 4', () => {
    assert.equal(evaluate(parse('-2 ^ 2')), -4);
    assert.equal(evaluate(parse('(-2) ^ 2')), 4);
  });

  test('negative exponents', () => {
    assert.equal(evaluate(parse('2 ^ -1')), 0.5);
    assert.equal(evaluate(parse('2 ^ -2')), 0.25);
  });

  test('variables are looked up in vars', () => {
    assert.equal(evaluate(parse('x * 2'), { x: 21 }), 42);
    assert.equal(evaluate(parse('a + b * c'), { a: 1, b: 2, c: 3 }), 7);
  });

  test('the same variable can appear several times', () => {
    assert.equal(evaluate(parse('x * x - x'), { x: 5 }), 20);
  });

  test('negative and zero variable values work', () => {
    assert.equal(evaluate(parse('x ^ 2'), { x: -3 }), 9);
    assert.equal(evaluate(parse('x + 1'), { x: 0 }), 1);
  });

  test('an undefined variable throws EvaluationError naming it', () => {
    assert.throws(
      () => evaluate(parse('x + y'), { x: 1 }),
      (err) => err instanceof EvaluationError && /'y'/.test(err.message),
    );
    assert.throws(() => evaluate(parse('x')), EvaluationError);
  });

  test('inherited object properties are not variables', () => {
    assert.throws(() => evaluate(parse('constructor')), EvaluationError);
    assert.throws(() => evaluate(parse('toString')), EvaluationError);
    assert.throws(() => evaluate(parse('__proto__')), EvaluationError);
  });

  test('variable values must be finite numbers', () => {
    for (const bad of ['3', null, undefined, NaN, Infinity, 5n, {}]) {
      assert.throws(() => evaluate(parse('x'), { x: bad }), EvaluationError);
    }
  });

  test('division by zero throws EvaluationError', () => {
    assert.throws(() => evaluate(parse('1 / 0')), EvaluationError);
    assert.throws(() => evaluate(parse('0 / 0')), EvaluationError);
    assert.throws(() => evaluate(parse('1 / (2 - 2)')), EvaluationError);
    assert.throws(() => evaluate(parse('1 / x'), { x: 0 }), EvaluationError);
  });

  test('results that are not finite numbers throw EvaluationError', () => {
    assert.throws(() => evaluate(parse('0 ^ -1')), EvaluationError); // Infinity
    assert.throws(() => evaluate(parse('(-8) ^ 0.5')), EvaluationError); // NaN
    assert.throws(() => evaluate(parse('10 ^ 400')), EvaluationError); // overflow
    assert.throws(() => evaluate(parse('1e300 * 1e300')), EvaluationError);
  });

  test('negative zero is normalised to 0', () => {
    assert.equal(evaluate(parse('-0')), 0);
    assert.equal(evaluate(parse('0 * -1')), 0);
    assert.equal(evaluate(parse('-x'), { x: 0 }), 0);
  });

  test('invalid AST nodes throw EvaluationError', () => {
    assert.throws(() => evaluate({ type: 'mystery' }), EvaluationError);
    assert.throws(() => evaluate(bin('%', num(1), num(2))), EvaluationError);
    assert.throws(() => evaluate({ type: 'unary', op: '+', arg: num(1) }), EvaluationError);
    assert.throws(() => evaluate(null), EvaluationError);
    assert.throws(() => evaluate(undefined), EvaluationError);
  });

  test('vars must be an object', () => {
    for (const bad of [null, 5, 'x']) {
      assert.throws(() => evaluate(num(1), bad), TypeError);
    }
  });

  test('vars may be an object without a prototype', () => {
    const vars = Object.assign(Object.create(null), { x: 4 });
    assert.equal(evaluate(parse('x / 2'), vars), 2);
  });

  test('evaluation does not modify the AST or the variables', () => {
    const ast = parse('x * 2 + 1');
    const snapshot = JSON.stringify(ast);
    const vars = { x: 3 };
    evaluate(ast, vars);
    assert.equal(JSON.stringify(ast), snapshot);
    assert.deepEqual(vars, { x: 3 });
  });
});

describe('calculate and error types', () => {
  test('calculate runs the whole pipeline', () => {
    assert.equal(calculate('1 + 2'), 3);
    assert.equal(calculate('(1 + 2) * 3 ^ 2 / 9'), 3);
    assert.equal(calculate('-x ^ 2 + y', { x: 3, y: 10 }), 1);
  });

  test('calculate handles floating-point input', () => {
    assert.ok(Math.abs(calculate('0.1 + 0.2') - 0.3) < 1e-12);
    assert.equal(calculate('1.5e2 / 3'), 50);
  });

  test('calculate surfaces each kind of error', () => {
    assert.throws(() => calculate('1 $ 2'), TokenizeError);
    assert.throws(() => calculate('1 +'), ParseError);
    assert.throws(() => calculate('1 / 0'), EvaluationError);
    assert.throws(() => calculate('x'), EvaluationError);
  });

  test('all error classes extend CalcError and Error and carry their own name', () => {
    const errors = [
      new TokenizeError('t', 1),
      new ParseError('p', 2),
      new EvaluationError('e'),
    ];
    for (const err of errors) {
      assert.ok(err instanceof CalcError);
      assert.ok(err instanceof Error);
    }
    assert.deepEqual(errors.map((e) => e.name), ['TokenizeError', 'ParseError', 'EvaluationError']);
    assert.equal(errors[0].position, 1);
    assert.equal(errors[2].position, undefined);
  });

  test('a realistic formula with several variables', () => {
    // Compound interest: p * (1 + r) ^ n
    const result = calculate('p * (1 + r) ^ n', { p: 1000, r: 0.05, n: 2 });
    assert.ok(Math.abs(result - 1102.5) < 1e-9);
  });
});

const call = (name, ...args) => ({ type: 'call', name, args });
const def = (name, params, body) => ({ type: 'def', name, params, body });

describe('tokenize: comma and equals', () => {
  test('"," is a comma token and "=" is an equals token', () => {
    assert.deepEqual(tokenize(',').map((t) => t.type), ['comma']);
    assert.deepEqual(tokenize('=').map((t) => t.type), ['equals']);
  });

  test('a definition tokenizes into the expected types', () => {
    const types = tokenize('f(x, y) = x*y').map((t) => t.type);
    assert.deepEqual(types, [
      'ident', 'lparen', 'ident', 'comma', 'ident', 'rparen', 'equals', 'ident', 'op', 'ident',
    ]);
  });
});

describe('parse: function calls', () => {
  test('a call with no arguments', () => {
    assert.deepEqual(parse('f()'), call('f'));
  });

  test('a call with one argument', () => {
    assert.deepEqual(parse('sin(x)'), call('sin', variable('x')));
  });

  test('a call with several arguments', () => {
    assert.deepEqual(parse('max(1, 2, 3)'), call('max', num(1), num(2), num(3)));
  });

  test('arguments are full expressions', () => {
    assert.deepEqual(
      parse('f(1+2, -x, g(3))'),
      call('f', bin('+', num(1), num(2)), neg(variable('x')), call('g', num(3))),
    );
  });

  test('calls nest', () => {
    assert.deepEqual(parse('max(min(1, 2), 3)'), call('max', call('min', num(1), num(2)), num(3)));
  });

  test('a call is a primary: precedence and ^ apply around it', () => {
    assert.deepEqual(parse('2*f(3)+1'), bin('+', bin('*', num(2), call('f', num(3))), num(1)));
    assert.deepEqual(parse('sqrt(4)^2'), bin('^', call('sqrt', num(4)), num(2)));
    assert.deepEqual(parse('-f(1)'), neg(call('f', num(1))));
  });

  test('whitespace is allowed between the name and the parenthesis', () => {
    assert.deepEqual(parse('f (1)'), call('f', num(1)));
  });

  test('a variable without parentheses is still a variable', () => {
    assert.deepEqual(parse('f + 1'), bin('+', variable('f'), num(1)));
  });

  test('malformed argument lists throw ParseError', () => {
    for (const bad of ['f(1,)', 'f(,1)', 'f(1,,2)', 'f(1 2)', 'f(1', 'f(', 'f(1))', 'f(+1)']) {
      assert.throws(() => parse(bad), ParseError, bad);
    }
  });

  test('a missing closing parenthesis in a call reports the end of the input', () => {
    assert.throws(
      () => parse('max(1, 2'),
      (err) => err instanceof ParseError && err.position === 8,
    );
  });

  test('calls count toward the nesting limit', () => {
    const deep = 'f('.repeat(MAX_DEPTH + 10) + '1' + ')'.repeat(MAX_DEPTH + 10);
    assert.throws(() => parse(deep), ParseError);
  });
});

describe('parse: function definitions', () => {
  test('f(x) = x*2', () => {
    assert.deepEqual(parse('f(x) = x*2'), def('f', ['x'], bin('*', variable('x'), num(2))));
  });

  test('several parameters', () => {
    assert.deepEqual(parse('area(w, h) = w * h'), def('area', ['w', 'h'], bin('*', variable('w'), variable('h'))));
  });

  test('no parameters', () => {
    assert.deepEqual(parse('answer() = 42'), def('answer', [], num(42)));
  });

  test('the body is a full expression and may call functions', () => {
    assert.deepEqual(
      parse('g(x) = sqrt(x) + -f(x)^2'),
      def('g', ['x'], bin('+', call('sqrt', variable('x')), neg(bin('^', call('f', variable('x')), num(2))))),
    );
  });

  test('extra whitespace is fine', () => {
    assert.deepEqual(parse('  f ( x , y )   =   x + y '), def('f', ['x', 'y'], bin('+', variable('x'), variable('y'))));
  });

  test('duplicate parameters throw ParseError', () => {
    assert.throws(() => parse('f(x, x) = 1'), ParseError);
  });

  test('invalid parameter lists throw ParseError', () => {
    for (const bad of ['f(1) = 2', 'f(x,) = 1', 'f(,x) = 1', 'f(x y) = 1', 'f(x+1) = 1', 'f(-x) = 1']) {
      assert.throws(() => parse(bad), ParseError, bad);
    }
  });

  test('a definition needs a body', () => {
    assert.throws(() => parse('f(x) ='), ParseError);
    assert.throws(() => parse('f(x) = '), ParseError);
  });

  test('"=" anywhere else is a ParseError: no assignment, no chained definitions', () => {
    for (const bad of ['x = 5', '= 1', '1 = 1', 'f(x) = y = 2', 'f(1) == 2', 'f(g(x)) = 1', '(f(x)) = 1']) {
      assert.throws(() => parse(bad), ParseError, bad);
    }
  });
});

describe('built-in functions', () => {
  test('sin and cos', () => {
    assert.equal(calculate('sin(0)'), 0);
    assert.equal(calculate('cos(0)'), 1);
    assert.equal(calculate('sin(1)'), Math.sin(1));
    assert.equal(calculate('cos(2.5)'), Math.cos(2.5));
  });

  test('sqrt', () => {
    assert.equal(calculate('sqrt(16)'), 4);
    assert.equal(calculate('sqrt(0)'), 0);
    assert.ok(Math.abs(calculate('sqrt(2)') - Math.SQRT2) < 1e-15);
  });

  test('sqrt of a negative number throws EvaluationError', () => {
    assert.throws(() => calculate('sqrt(-1)'), EvaluationError);
    assert.throws(() => calculate('sqrt(1 - 2)'), EvaluationError);
  });

  test('min and max with several arguments', () => {
    assert.equal(calculate('min(3, 1, 2)'), 1);
    assert.equal(calculate('max(3, 1, 2)'), 3);
    assert.equal(calculate('min(-1, -5, 0)'), -5);
    assert.equal(calculate('max(-1, -5, 0)'), 0);
  });

  test('min and max with one argument return it', () => {
    assert.equal(calculate('min(7)'), 7);
    assert.equal(calculate('max(-7)'), -7);
  });

  test('min and max accept many arguments', () => {
    const args = Array.from({ length: 50 }, (_, i) => (i * 7) % 31);
    assert.equal(calculate(`min(${args.join(', ')})`), Math.min(...args));
    assert.equal(calculate(`max(${args.join(', ')})`), Math.max(...args));
  });

  test('min and max with zero arguments throw EvaluationError', () => {
    assert.throws(() => calculate('min()'), EvaluationError);
    assert.throws(() => calculate('max()'), EvaluationError);
  });

  test('wrong argument counts for sin, cos and sqrt throw EvaluationError', () => {
    for (const bad of ['sin()', 'sin(1, 2)', 'cos()', 'cos(1, 2)', 'sqrt()', 'sqrt(1, 2)']) {
      assert.throws(() => calculate(bad), EvaluationError, bad);
    }
  });

  test('arguments are expressions and may use variables and other calls', () => {
    assert.equal(calculate('max(1 + 1, 2 * 3, 10 / 5)'), 6);
    assert.equal(calculate('max(min(1, 2), min(3, 4))'), 3);
    assert.equal(calculate('sqrt(x ^ 2 + y ^ 2)', { x: 3, y: 4 }), 5);
    assert.equal(calculate('max(a, b, c)', { a: 1, b: 9, c: 4 }), 9);
  });

  test('built-ins combine with operators and unary minus', () => {
    assert.equal(calculate('-sqrt(9) + 2 * max(1, 2)'), 1);
    assert.equal(calculate('sqrt(16) ^ 2'), 16);
    assert.ok(Math.abs(calculate('sin(x)^2 + cos(x)^2', { x: 1.3 }) - 1) < 1e-12);
  });

  test('results are normalised: min(0, -0) is 0, not -0', () => {
    assert.equal(calculate('min(0, -0)'), 0);
  });

  test('an unknown function throws EvaluationError naming it', () => {
    assert.throws(
      () => calculate('foo(1)'),
      (err) => err instanceof EvaluationError && /'foo'/.test(err.message),
    );
  });

  test('a function name used without parentheses is just an undefined variable', () => {
    assert.throws(() => calculate('sqrt + 1'), EvaluationError);
  });

  test('BUILTIN_FUNCTIONS lists the built-in functions', () => {
    assert.deepEqual(
      [...BUILTIN_FUNCTIONS].sort(),
      ['abs', 'acos', 'asin', 'atan', 'atan2', 'ceil', 'cos', 'exp', 'floor', 'hypot', 'ln', 'log10', 'log2', 'max', 'min', 'round', 'sign', 'sin', 'sqrt', 'tan'],
    );
  });
});

describe('user-defined functions (Calculator)', () => {
  test('define and call: f(x) = x*2', () => {
    const calc = new Calculator();
    assert.equal(calc.run('f(x) = x*2'), undefined);
    assert.equal(calc.run('f(21)'), 42);
  });

  test('several parameters and no parameters', () => {
    const calc = new Calculator();
    calc.run('area(w, h) = w * h');
    calc.run('answer() = 42');
    assert.equal(calc.run('area(3, 4)'), 12);
    assert.equal(calc.run('answer()'), 42);
  });

  test('calls can be used inside larger expressions', () => {
    const calc = new Calculator();
    calc.run('sq(x) = x ^ 2');
    assert.equal(calc.run('sq(2) + sq(3) * 2'), 22);
    assert.equal(calc.run('-sq(3)'), -9);
    assert.equal(calc.run('sq(sq(2))'), 16);
  });

  test('bodies can use built-in functions', () => {
    const calc = new Calculator();
    calc.run('hyp(a, b) = sqrt(a^2 + b^2)');
    calc.run('clamp(x, lo, hi) = max(lo, min(x, hi))');
    assert.equal(calc.run('hyp(3, 4)'), 5);
    assert.equal(calc.run('clamp(15, 0, 10)'), 10);
    assert.equal(calc.run('clamp(-5, 0, 10)'), 0);
    assert.equal(calc.run('clamp(5, 0, 10)'), 5);
  });

  test('a body sees the calculator variables', () => {
    const calc = new Calculator({ k: 3 });
    calc.run('scale(x) = x * k');
    assert.equal(calc.run('scale(5)'), 15);
    calc.vars.k = 10;
    assert.equal(calc.run('scale(5)'), 50);
  });

  test('a parameter shadows a variable of the same name', () => {
    const calc = new Calculator({ x: 100 });
    calc.run('f(x) = x + 1');
    assert.equal(calc.run('f(1)'), 2);
    assert.equal(calc.run('x'), 100);
  });

  test('parameters are not visible outside the function', () => {
    const calc = new Calculator();
    calc.run('f(x) = x + 1');
    calc.run('f(1)');
    assert.throws(() => calc.run('x'), EvaluationError);
  });

  test('arguments are evaluated in the caller scope, not the callee scope', () => {
    const calc = new Calculator({ a: 1, b: 10 });
    calc.run('sub(a, b) = a - b');
    // sub(b, a) binds a=10, b=1 -> 9; a and b in the arguments are the globals.
    assert.equal(calc.run('sub(b, a)'), 9);
  });

  test('a user function can call another, including one defined later', () => {
    const calc = new Calculator();
    calc.run('f(x) = g(x) + 1');
    assert.throws(() => calc.run('f(1)'), EvaluationError); // g is not defined yet
    calc.run('g(x) = x * 2');
    assert.equal(calc.run('f(5)'), 11);
  });

  test('nested calls keep their scopes apart', () => {
    const calc = new Calculator();
    calc.run('inc(x) = x + 1');
    calc.run('twice(x) = inc(inc(x * 2))');
    assert.equal(calc.run('twice(3)'), 8);
  });

  test('redefining a function replaces it', () => {
    const calc = new Calculator();
    calc.run('f(x) = x + 1');
    assert.equal(calc.run('f(1)'), 2);
    calc.run('f(x, y) = x * y');
    assert.equal(calc.run('f(3, 4)'), 12);
    assert.throws(() => calc.run('f(1)'), EvaluationError);
  });

  test('a function and a variable may share a name', () => {
    const calc = new Calculator({ f: 5 });
    calc.run('f(x) = x * 2');
    assert.equal(calc.run('f + f(3)'), 11);
  });

  test('built-in functions cannot be redefined', () => {
    const calc = new Calculator();
    for (const name of BUILTIN_FUNCTIONS) {
      assert.throws(() => calc.run(`${name}(x) = x`), EvaluationError, name);
    }
    assert.equal(calc.run('max(1, 2)'), 2);
  });

  test('wrong argument counts throw EvaluationError', () => {
    const calc = new Calculator();
    calc.run('f(x, y) = x + y');
    assert.throws(() => calc.run('f(1)'), EvaluationError);
    assert.throws(() => calc.run('f(1, 2, 3)'), EvaluationError);
    assert.throws(() => calc.run('f()'), EvaluationError);
  });

  test('calling an undefined function throws EvaluationError', () => {
    const calc = new Calculator();
    assert.throws(() => calc.run('nope(1)'), EvaluationError);
  });

  test('errors inside a body propagate', () => {
    const calc = new Calculator();
    calc.run('inv(x) = 1 / x');
    calc.run('bad(x) = x + missing');
    assert.throws(() => calc.run('inv(0)'), EvaluationError);
    assert.throws(() => calc.run('bad(1)'), EvaluationError);
    assert.equal(calc.run('inv(4)'), 0.25);
  });

  test('infinite recursion throws EvaluationError instead of overflowing the stack', () => {
    const calc = new Calculator();
    calc.run('f(x) = f(x) + 1');
    assert.throws(
      () => calc.run('f(1)'),
      (err) => err instanceof EvaluationError && err.message.includes(String(MAX_CALL_DEPTH)),
    );
    calc.run('ping(x) = pong(x)');
    calc.run('pong(x) = ping(x)');
    assert.throws(() => calc.run('ping(1)'), EvaluationError);
  });

  test('chains of calls shorter than the call depth limit still work', () => {
    const calc = new Calculator();
    calc.run('inc(x) = x + 1');
    let expr = '0';
    for (let i = 0; i < MAX_CALL_DEPTH - 5; i++) expr = `inc(${expr})`;
    assert.equal(calc.run(expr), MAX_CALL_DEPTH - 5);
  });

  test('a failed definition does not register a function', () => {
    const calc = new Calculator();
    assert.throws(() => calc.run('f(x, x) = 1'), ParseError);
    assert.throws(() => calc.run('f(1)'), EvaluationError);
    assert.equal(calc.functions.size, 0);
  });

  test('plain expressions and variables work through run', () => {
    const calc = new Calculator({ x: 2 });
    assert.equal(calc.run('x ^ 3 + 1'), 9);
  });

  test('the constructor copies vars and validates its argument', () => {
    const vars = { x: 1 };
    const calc = new Calculator(vars);
    calc.vars.x = 5;
    assert.equal(vars.x, 1);
    for (const bad of [null, 5, 'x']) {
      assert.throws(() => new Calculator(bad), TypeError);
    }
  });

  test('evaluate and calculate reject definitions', () => {
    assert.throws(() => evaluate(parse('f(x) = x')), EvaluationError);
    assert.throws(() => calculate('f(x) = x'), EvaluationError);
  });

  test('evaluate and calculate take user functions as a Map', () => {
    const functions = new Map([['double', { params: ['x'], body: parse('x * 2') }]]);
    assert.equal(evaluate(parse('double(4) + 1'), {}, functions), 9);
    assert.equal(calculate('double(double(1))', {}, functions), 4);
  });

  test('the functions argument must be a Map', () => {
    for (const bad of [null, {}, [], 'f']) {
      assert.throws(() => evaluate(num(1), {}, bad), TypeError);
    }
  });
});
