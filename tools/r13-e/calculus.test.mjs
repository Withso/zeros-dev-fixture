import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  simplify,
  differentiate,
  derivative,
  unparse,
  parse,
  evaluate,
  calculate,
  Fraction,
  CalcError,
  DifferentiationError,
  ParseError,
} from './calc.mjs';

const REPL = fileURLToPath(new URL('./repl.mjs', import.meta.url));
const runRepl = (input) => {
  const r = spawnSync(process.execPath, [REPL], { input, encoding: 'utf8', timeout: 10_000 });
  assert.equal(r.error, undefined);
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
};

const simp = (src) => unparse(simplify(parse(src)));
const check = (fn, cases) => {
  for (const [input, expected] of cases) {
    assert.equal(fn(input), expected, `${JSON.stringify(input)}`);
  }
};

// Expressions that are smooth near x = 0.7 and x = 1.5 (with y = 2), used for the numeric checks.
const SMOOTH = [
  'x^2', 'x^3 - 2*x', '3*x^2+2*x+1', 'x*sin(x)', 'sin(x)/x', '1/x', 'x/(x+1)', 'sqrt(x)', 'sqrt(x^2+1)',
  'sin(x^2)', 'cos(2*x)*x', '(x+1)^3', '(3*x)^2', 'x^2/(x+1)', 'sin(cos(x))', 'x^0.5', 'x^-2', '2*x/(1+x^2)',
  '-x^3+x', '(x-1)*(x+2)', 'sqrt(x)*cos(x)', 'x*x*x', '5', 'y*x^2', 'sin(y)*x', 'x/y', 'y/x', '(x^2)^3',
];

// Central-difference estimate of d/dx at `at`.
const numericDerivative = (tree, at, vars) => {
  const h = 1e-6;
  const f = (x) => evaluate(tree, { ...vars, x });
  return (f(at + h) - f(at - h)) / (2 * h);
};

test('simplify applies the algebraic identities for 0 and 1', () => {
  check(simp, [
    ['x + 0', 'x'], ['0 + x', 'x'], ['x - 0', 'x'], ['0 - x', '-x'],
    ['x * 1', 'x'], ['1 * x', 'x'], ['x * 0', '0'], ['0 * x', '0'],
    ['x / 1', 'x'], ['0 / x', '0'], ['x ^ 1', 'x'], ['x ^ 0', '1'], ['1 ^ x', '1'],
    ['--x', 'x'], ['+x', 'x'],
  ]);
});

test('simplify folds constants exactly', () => {
  check(simp, [
    ['1 + 2 * 3', '7'],
    ['0.1 + 0.2', '0.3'],
    ['1/3 + 1/6', '0.5'],
    ['2 ^ 10', '1024'],
    ['6 / 4', '1.5'],
    ['10 - 4 - 3', '3'],
    ['2 * (3 + 4)', '14'],
    ['1 - 3', '-2'],
    ['0.5 * 4', '2'],
    ['2 ^ -2', '0.25'],
    ['4 ^ 0.5', '2'],
  ]);
});

test('simplify keeps repeating and non-terminating fractions as ratios of integers', () => {
  check(simp, [['1 / 3', '1 / 3'], ['2 / 6', '1 / 3'], ['-1 / 3', '-(1 / 3)'], ['1/3 + 1/3', '2 / 3']]);
});

test('simplify leaves expressions that cannot be folded', () => {
  check(simp, [
    ['1 / 0', '1 / 0'],
    ['2 ^ 0.5', '2 ^ 0.5'],
    ['sin(0)', 'sin(0)'],
    ['x + y', 'x + y'],
    ['sqrt(2) * x', 'sqrt(2) * x'],
    ['(-8) ^ (1/3)', '(-8) ^ (1 / 3)'],
  ]);
});

test('simplify moves constants left and merges them', () => {
  check(simp, [
    ['x * 2', '2 * x'],
    ['3 * (2 * x)', '6 * x'],
    ['(x * 3) * 2', '6 * x'],
    ['2 * 3 * x', '6 * x'],
    ['x * (2 * 3)', '6 * x'],
    ['-1 * x', '-x'],
    ['x * -1', '-x'],
    ['3 * -x', '-3 * x'],
    ['(2 * x) / 2', 'x'],
    ['(6 * x) / 4', '1.5 * x'],
  ]);
});

test('simplify cleans up signs', () => {
  check(simp, [
    ['x + -y', 'x - y'],
    ['x - -y', 'x + y'],
    ['x + -2', 'x - 2'],
    ['-(-(x + 1))', 'x + 1'],
    ['-(-3)', '3'],
    ['x * -(-y)', 'x * y'],
  ]);
});

test('simplify is idempotent and preserves the value', () => {
  const vars = { x: 3, y: 2 };
  for (const src of SMOOTH.concat(['1 + (2 + (3 + x))', 'x - (y - x)', '2 * (x + 0) * 1', '(x + 1) ^ 2 * 0 + y'])) {
    const once = simplify(parse(src));
    assert.deepEqual(simplify(once), once, src);
    assert.ok(Math.abs(evaluate(once, vars) - calculate(src, vars)) < 1e-9, src);
  }
});

test('simplify keeps every digit of big integers', () => {
  // number literals need exact parsing to keep digits beyond a double's precision
  const exactSimp = (src) => unparse(simplify(parse(src, { exact: true })));
  assert.equal(exactSimp('99999999999999999999 * 2'), '199999999999999999998');
  assert.equal(exactSimp('12345678901234567890 + 1'), '12345678901234567891');
  assert.equal(simp('2 ^ 70'), (2n ** 70n).toString());
});

test('simplify rejects malformed trees and definitions', () => {
  for (const bad of [undefined, null, {}, { type: 'nope' }, parse('f(x) = x')]) {
    assert.throws(() => simplify(bad), TypeError);
  }
  assert.throws(() => simplify({ type: 'binary', op: '%', left: parse('1'), right: parse('2') }), TypeError);
});

test('derivatives of constants and variables', () => {
  check((s) => derivative(s), [['5', '0'], ['x', '1'], ['y', '0'], ['-x', '-1'], ['2 + 3', '0']]);
  assert.equal(derivative('x * y', 'y'), 'x');
});

test('power rule', () => {
  check((s) => derivative(s), [
    ['x^2', '2 * x'],
    ['x^3', '3 * x ^ 2'],
    ['x^1', '1'],
    ['x^0', '0'],
    ['x^-1', '-x ^ -2'],
    ['x^0.5', '0.5 * x ^ -0.5'],
    ['(x+1)^2', '2 * (x + 1)'],
    ['(3*x)^2', '18 * x'],
    ['5^2', '0'],
  ]);
});

test('sums, differences, negation and scalar multiples', () => {
  check((s) => derivative(s), [
    ['3*x^2 + 2*x + 1', '6 * x + 2'],
    ['x - y', '1'],
    ['5*x', '5'],
    ['x/2', '0.5'],
    ['2*x^3 - x^2/2', '6 * x ^ 2 - x'],
    ['-(x^2)', '-2 * x'],
  ]);
});

test('product rule', () => {
  check((s) => derivative(s), [
    ['x * sin(x)', 'sin(x) + x * cos(x)'],
    ['x^2 * sin(x)', '2 * x * sin(x) + x ^ 2 * cos(x)'],
    ['x * x', 'x + x'],
    ['cos(x) * 3', '-3 * sin(x)'],
  ]);
});

test('quotient rule', () => {
  check((s) => derivative(s), [
    ['sin(x) / x', '(cos(x) * x - sin(x)) / x ^ 2'],
    ['x^2 / (x+1)', '(2 * x * (x + 1) - x ^ 2) / (x + 1) ^ 2'],
    ['1 / x', '-(1 / x ^ 2)'],
    ['x / y', '1 / y'],
    ['y / x', '-(y / x ^ 2)'],
  ]);
});

test('chain rule through sin, cos and sqrt', () => {
  check((s) => derivative(s), [
    ['sin(x)', 'cos(x)'],
    ['cos(x)', '-sin(x)'],
    ['sin(2*x)', '2 * cos(2 * x)'],
    ['sin(x^2)', 'cos(x ^ 2) * (2 * x)'],
    ['sqrt(x)', '1 / (2 * sqrt(x))'],
    ['sqrt(x^2 + 1)', '2 * x / (2 * sqrt(x ^ 2 + 1))'],
  ]);
});

test('other variables are constants, and the variable can be chosen', () => {
  check((s) => derivative(s), [['sin(y)', '0'], ['sqrt(y) * x', 'sqrt(y)'], ['y ^ 2', '0']]);
  assert.equal(derivative('y^2', 'y'), '2 * y');
  assert.equal(derivative('x*y + y^3', 'y'), 'x + 3 * y ^ 2');
  assert.equal(derivative('t^2 + 3*t', 't'), '2 * t + 3');
});

test('unsupported constructs throw DifferentiationError', () => {
  const cases = [
    ['x^x', /exponent/],
    ['2^x', /exponent/],
    ['y^(x+1)', /exponent/],
    ['min(x, 1)', /cannot differentiate function 'min'/],
    ['max(1, x)', /cannot differentiate function 'max'/],
    ['f(x)', /cannot differentiate function 'f'/],
    ['sin(x, 1)', /sin expects 1 argument but got 2/],
  ];
  for (const [src, pattern] of cases) {
    assert.throws(() => derivative(src), (err) => err instanceof DifferentiationError && err instanceof CalcError && pattern.test(err.message), src);
  }
  // functions that do not mention the variable are constants, supported or not
  assert.equal(derivative('min(y, 1) * x'), 'min(y, 1)');
  assert.equal(derivative('f(y) + x'), '1');
});

test('derivative() validates its variable argument and options', () => {
  assert.equal(derivative('y^2'), '0');
  for (const bad of ['', '1x', 'a b', 'x+1', 5, null]) {
    assert.throws(() => derivative('x^2', bad), TypeError, String(bad));
  }
  assert.equal(derivative('3*x^2 + 2*x + 1', 'x', { spaces: false }), '6*x+2');
  assert.equal(derivative('sin(x)/x', 'x', { spaces: false }), '(cos(x)*x-sin(x))/x^2');
});

test('derivative() rejects function definitions and reports syntax errors', () => {
  assert.throws(() => derivative('f(x) = x^2'), (err) => err instanceof DifferentiationError && /function definition/.test(err.message));
  assert.throws(() => derivative('1 +'), ParseError);
  assert.throws(() => derivative(5), TypeError);
});

test('symbolic derivatives match central differences at several points', () => {
  const vars = { y: 2 };
  for (const src of SMOOTH) {
    const tree = parse(src);
    const symbolic = differentiate(tree, 'x');
    for (const at of [0.7, 1.5]) {
      const expected = numericDerivative(tree, at, vars);
      const actual = evaluate(symbolic, { ...vars, x: at });
      assert.ok(Math.abs(actual - expected) <= 1e-5 * (1 + Math.abs(expected)), `${src} at ${at}: ${actual} vs ${expected}`);
    }
  }
});

test('derivatives evaluate exactly in exact mode', () => {
  const at = (src, x) => calculate(derivative(src), { x: Fraction.from(x) }, new Map(), { exact: true }).toString();
  assert.equal(at('3*x^2 + 2*x + 1', '1/2'), '5');
  assert.equal(at('sqrt(x)', '1/4'), '1');
  assert.equal(at('x^2 / (x+1)', '1'), '3/4');
  assert.equal(at('x^0.5', '4'), '1/4');
  assert.equal(at('x^3', '2'), '12');
  assert.equal(at('1 / x', '3'), '-1/9');
});

test('random expressions differentiate correctly', () => {
  let seed = 2024;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  const pick = (items) => items[Math.floor(random() * items.length)];
  const num = (value) => ({ type: 'num', value });
  const generate = (depth) => {
    const kind = depth <= 0 ? Math.floor(random() * 2) : Math.floor(random() * 8);
    switch (kind) {
      case 0:
        return num(pick([1, 2, 3, 5, 0.5]));
      case 1:
        return { type: 'var', name: pick(['x', 'x', 'y']) };
      case 2:
        return { type: 'unary', op: '-', arg: generate(depth - 1) };
      case 3:
        return { type: 'call', name: pick(['sin', 'cos', 'sqrt']), args: [generate(depth - 1)] };
      case 4:
        return { type: 'binary', op: '^', left: generate(depth - 1), right: pick([num(2), num(3), num(0.5), { type: 'unary', op: '-', arg: num(1) }]) };
      default:
        return { type: 'binary', op: pick(['+', '-', '*', '/']), left: generate(depth - 1), right: generate(depth - 1) };
    }
  };
  const vars = { y: 1.7 };
  const at = 1.3;
  let verified = 0;
  for (let i = 0; i < 400; i++) {
    const tree = generate(4);
    const symbolic = differentiate(tree, 'x');
    // the derivative prints and parses back to the same tree
    assert.deepEqual(parse(unparse(symbolic)), symbolic, unparse(tree));
    let actual;
    let expected;
    try {
      actual = evaluate(symbolic, { ...vars, x: at });
      expected = numericDerivative(tree, at, vars);
    } catch (err) {
      if (err instanceof CalcError) continue; // e.g. sqrt of a negative or division by zero here
      throw err;
    }
    if (![actual, expected].every(Number.isFinite) || Math.abs(actual) > 1e3) continue;
    assert.ok(Math.abs(actual - expected) <= 1e-4 * (1 + Math.abs(expected)), `${unparse(tree)}: ${actual} vs ${expected}`);
    verified++;
  }
  assert.ok(verified >= 150, `only ${verified} random expressions were checkable`);
});

test('repl :diff and :simplify print results without touching the session', () => {
  const { stdout, stderr, code } = runRepl(
    ':diff x^2 * sin(x)\n:diff x*y wrt y\n:diff 3*x^2+2*x+1\n:simplify 2*(3*x)+0\n:simplify 1/3+1/6\nans\n',
  );
  assert.equal(stdout, '2 * x * sin(x) + x ^ 2 * cos(x)\nx\n6 * x + 2\n6 * x\n0.5\n');
  assert.equal(stderr, "error: undefined variable 'ans'\n");
  assert.equal(code, 0);
});

test('repl :diff and :simplify report usage and errors on stderr and keep going', () => {
  const { stdout, stderr, code } = runRepl(
    ':diff\n:simplify\n:diff x^x\n:diff min(x,1)\n:diff 1 +\n:simplify f(x)=x\n:diff x wrt 1\n1 + 1\n',
  );
  assert.equal(stdout, '2\n');
  assert.deepEqual(stderr.trim().split('\n'), [
    'error: usage: :diff <expression> [wrt <variable>]',
    'error: usage: :simplify <expression>',
    "error: cannot differentiate a power with 'x' in the exponent",
    "error: cannot differentiate function 'min'",
    'error: unexpected end of input at position 3',
    'error: cannot simplify a function definition',
    "error: unexpected 'wrt' at position 2",
  ]);
  assert.equal(code, 0);
  const help = runRepl(':help\n').stdout;
  assert.ok(help.includes(':simplify EXPR'));
  assert.ok(help.includes(':diff EXPR'));
});
