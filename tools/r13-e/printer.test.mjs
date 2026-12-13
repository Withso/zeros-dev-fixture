import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { format, unparse, parse, calculate, ParseError, TokenizeError } from './calc.mjs';

const REPL = fileURLToPath(new URL('./repl.mjs', import.meta.url));
const runRepl = (input) => {
  const r = spawnSync(process.execPath, [REPL], { input, encoding: 'utf8', timeout: 10_000 });
  assert.equal(r.error, undefined);
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
};

// [input, expected canonical output]
const check = (cases, options) => {
  for (const [input, expected] of cases) {
    assert.equal(format(input, options), expected, `format(${JSON.stringify(input)})`);
  }
};

// Expressions covering every construct; used for the round-trip, idempotence and value checks.
const CORPUS = [
  '1', '.5', '2.', '1e3', 'x', 'x + y * z', '(1 + 2) * 3', '1 - (2 - 3)', '(1 - 2) - 3', '8 / (4 / 2)',
  '2 ^ 3 ^ 2', '(2 ^ 3) ^ 2', '-2 ^ 2', '(-2) ^ 2', '2 ^ -2', '2 ^ -2 ^ 2', '- -x', '-(x + y)', '-(x * y)',
  '5 - -2', '2 * -3 ^ 2', 'x / (y * z)', '(x + y) ^ (z - 1)', 'min(1, x + 1, 3 * y)', 'max(sqrt(16), min(10, 20)) - 1',
  '-sin(x) ^ 2', '(sin(x)) ^ 2', '2 + 3 * 4 ^ 2 / 8 - 1', '((((x))))', '1 + (2 + (3 + (4 + 5)))',
  'f(x) = x * 2', 'g(a, b) = sqrt(a ^ 2 + b ^ 2)', 'k() = 7',
];

test('format prints numbers, variables and calls', () => {
  check([
    ['42', '42'],
    ['x', 'x'],
    ['_my_var2', '_my_var2'],
    ['f(1,2)', 'f(1, 2)'],
    ['f()', 'f()'],
    ['min(1,max(2,3),x)', 'min(1, max(2, 3), x)'],
  ]);
});

test('format normalizes whitespace', () => {
  check([
    ['  1+2   *3 ', '1 + 2 * 3'],
    ['\t1\n+\n2', '1 + 2'],
    ['f (  x ,y )', 'f(x, y)'],
  ]);
});

test('format removes redundant parentheses', () => {
  check([
    ['((1+2))', '1 + 2'],
    ['(1)+(2)*(3)', '1 + 2 * 3'],
    ['(2*3)+1', '2 * 3 + 1'],
    ['1+(2*3)', '1 + 2 * 3'],
    ['(2^3)', '2 ^ 3'],
    ['((x))*(y)', 'x * y'],
    ['(((1)))', '1'],
  ]);
});

test('format keeps parentheses that change the meaning', () => {
  check([
    ['(1+2)*3', '(1 + 2) * 3'],
    ['2*(3+4)', '2 * (3 + 4)'],
    ['(1+2)^2', '(1 + 2) ^ 2'],
    ['2^(1+2)', '2 ^ (1 + 2)'],
    ['(1-2)/(3+4)', '(1 - 2) / (3 + 4)'],
    ['2^(3*4)', '2 ^ (3 * 4)'],
  ]);
});

test('format respects left-associativity of + - * /', () => {
  check([
    ['(1-2)-3', '1 - 2 - 3'],
    ['1-(2-3)', '1 - (2 - 3)'],
    ['1-(2+3)', '1 - (2 + 3)'],
    ['(1+2)+3', '1 + 2 + 3'],
    ['1+(2+3)', '1 + (2 + 3)'],
    ['(8/4)/2', '8 / 4 / 2'],
    ['8/(4/2)', '8 / (4 / 2)'],
    ['(2*3)*4', '2 * 3 * 4'],
    ['2*(3*4)', '2 * (3 * 4)'],
    ['8/(4*2)', '8 / (4 * 2)'],
  ]);
});

test('format respects right-associativity of ^', () => {
  check([
    ['2^3^2', '2 ^ 3 ^ 2'],
    ['2^(3^2)', '2 ^ 3 ^ 2'],
    ['(2^3)^2', '(2 ^ 3) ^ 2'],
    ['2^(3^(4^5))', '2 ^ 3 ^ 4 ^ 5'],
    ['((2^3)^4)^5', '((2 ^ 3) ^ 4) ^ 5'],
  ]);
});

test('format handles unary signs against ^, * and the binary operators', () => {
  check([
    ['-2^2', '-2 ^ 2'],
    ['-(2^2)', '-2 ^ 2'],
    ['(-2)^2', '(-2) ^ 2'],
    ['2^-2', '2 ^ -2'],
    ['2^(-2)', '2 ^ -2'],
    ['-(2+3)', '-(2 + 3)'],
    ['-(2*3)', '-(2 * 3)'],
    ['(-2)*3', '-2 * 3'],
    ['2*(-3)', '2 * -3'],
    ['1-(-2)', '1 - -2'],
    ['1+(-2)', '1 + -2'],
    ['+3', '+3'],
    ['-x', '-x'],
  ]);
});

test('format parenthesizes a unary sign applied to another unary sign', () => {
  check([
    ['- -3', '-(-3)'],
    ['--3', '-(-3)'],
    ['-+3', '-(+3)'],
    ['2^--3', '2 ^ -(-3)'],
    ['2^(-2^2)', '2 ^ -2 ^ 2'],
    ['(-x)^2', '(-x) ^ 2'],
  ]);
});

test('format leaves call arguments without extra parentheses and treats calls as primaries', () => {
  check([
    ['max((1+2),(3*4))', 'max(1 + 2, 3 * 4)'],
    ['min(1,(2))', 'min(1, 2)'],
    ['sqrt((x))', 'sqrt(x)'],
    ['(sin(x))^2', 'sin(x) ^ 2'],
    ['-sin(x)^2', '-sin(x) ^ 2'],
    ['2*(max(1,2))', '2 * max(1, 2)'],
    ['max(min(1,2),min(3,4))', 'max(min(1, 2), min(3, 4))'],
  ]);
});

test('format prints function definitions', () => {
  check([
    ['f( x ,y )=x*y+1', 'f(x, y) = x * y + 1'],
    ['k()=7', 'k() = 7'],
    ['sq(x)=((x)*(x))', 'sq(x) = x * x'],
    ['h(a)=(a+1)*2', 'h(a) = (a + 1) * 2'],
  ]);
});

test('format with spaces: false prints a compact form that still parses to the same tree', () => {
  const compact = { spaces: false };
  check([
    ['1 + 2 * 3', '1+2*3'],
    ['(1 + 2) * 3', '(1+2)*3'],
    ['f(x, y) = (x + y) * 2', 'f(x,y)=(x+y)*2'],
    ['min(1, 2, 3)', 'min(1,2,3)'],
    ['1 - -2', '1--2'],
    ['2 ^ -2 ^ 2', '2^-2^2'],
  ], compact);
  for (const src of CORPUS) {
    assert.deepEqual(parse(format(src, compact)), parse(src), src);
  }
});

test('format prints numbers in their shortest form unless exact mode keeps the literal', () => {
  check([
    ['2.', '2'],
    ['.5', '0.5'],
    ['1e3', '1000'],
    ['2.5E-2', '0.025'],
    ['1e21', '1e+21'],
    ['1e-7', '1e-7'],
  ]);
  check([
    ['2.50 + 1e3', '2.50 + 1e3'],
    ['.5 * 2.', '.5 * 2.'],
    ['12345678901234567890', '12345678901234567890'],
  ], { exact: true });
});

test('format is idempotent', () => {
  for (const src of CORPUS) {
    const once = format(src);
    assert.equal(format(once), once, src);
  }
});

test('parsing the formatted text gives back the same tree', () => {
  for (const src of CORPUS) {
    assert.deepEqual(parse(format(src)), parse(src), src);
    assert.deepEqual(parse(unparse(parse(src))), parse(src), src);
  }
});

test('a formatted expression has the same value as the original, in float and exact mode', () => {
  const vars = { x: 3, y: 2, z: 5 };
  const expressions = CORPUS.filter((src) => !src.includes('='));
  for (const src of expressions) {
    assert.equal(calculate(format(src), vars), calculate(src, vars), src);
  }
  const exactOnly = expressions.filter((src) => !/sin|cos|sqrt/.test(src));
  for (const src of exactOnly) {
    const original = calculate(src, vars, new Map(), { exact: true });
    const printed = calculate(format(src), vars, new Map(), { exact: true });
    assert.ok(original.equals(printed), src);
  }
});

test('random syntax trees survive unparse then parse, with and without spaces', () => {
  let seed = 12345;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  const pick = (items) => items[Math.floor(random() * items.length)];
  const generate = (depth) => {
    const kind = depth <= 0 ? Math.floor(random() * 2) : Math.floor(random() * 7);
    switch (kind) {
      case 0:
        return { type: 'num', value: pick([0, 1, 2, 3, 7, 10, 0.5, 2.25, 1000]) };
      case 1:
        return { type: 'var', name: pick(['x', 'y', 'z']) };
      case 2:
      case 3:
        return { type: 'unary', op: pick(['-', '+']), arg: generate(depth - 1) };
      case 6:
        return { type: 'call', name: pick(['min', 'max', 'f']), args: Array.from({ length: 1 + Math.floor(random() * 3) }, () => generate(depth - 1)) };
      default:
        return { type: 'binary', op: pick(['+', '-', '*', '/', '^']), left: generate(depth - 1), right: generate(depth - 1) };
    }
  };
  for (let i = 0; i < 500; i++) {
    const tree = generate(4);
    for (const spaces of [true, false]) {
      const text = unparse(tree, { spaces });
      assert.deepEqual(parse(text), tree, text);
    }
  }
});

test('unparse accepts hand-built trees, including negative numbers, and rejects malformed ones', () => {
  const num = (value) => ({ type: 'num', value });
  const bin = (op, left, right) => ({ type: 'binary', op, left, right });
  assert.equal(unparse(num(-3)), '-3');
  assert.equal(unparse(bin('^', num(-3), num(2))), '(-3) ^ 2');
  assert.equal(unparse(bin('-', num(1), num(-3))), '1 - -3');
  assert.equal(unparse(bin('*', num(2), bin('+', num(1), num(2)))), '2 * (1 + 2)');
  for (const bad of [undefined, null, {}, { type: 'nope' }, 'x', 5]) {
    assert.throws(() => unparse(bad), TypeError);
  }
  assert.throws(() => unparse(bin('%', num(1), num(2))), TypeError);
  assert.throws(() => unparse(num(NaN)), TypeError);
  assert.throws(() => unparse(num(Infinity)), TypeError);
  assert.throws(() => unparse(num('1')), TypeError);
});

test('format reports syntax errors with the usual error types', () => {
  assert.throws(() => format('1 +'), ParseError);
  assert.throws(() => format('(1 + 2'), ParseError);
  assert.throws(() => format('f(x, x) = 1'), ParseError);
  assert.throws(() => format('1 $ 2'), TokenizeError);
  assert.throws(() => format(5), TypeError);
});

test('repl :fmt prints the canonical form without evaluating or changing state', () => {
  const { stdout, stderr, code } = runRepl(':fmt ((1+2))*(3)\n:fmt f( x )=(x*2)\n:fmt 2^(3^2)\n:fmt -(2^2)\nans\n');
  assert.equal(stdout, '(1 + 2) * 3\nf(x) = x * 2\n2 ^ 3 ^ 2\n-2 ^ 2\n');
  assert.equal(stderr, "error: undefined variable 'ans'\n");
  assert.equal(code, 0);
  // :fmt did not define f or set ans
  assert.match(runRepl(':fmt f(x)=x\nf(1)\n').stderr, /undefined function 'f'/);
});

test('repl :fmt reports usage and syntax errors on stderr and the session continues', () => {
  const { stdout, stderr, code } = runRepl(':fmt\n:fmt 1 +\n:fmt 1 $ 2\n:fmt x=1\n1 + 1\n');
  assert.equal(stdout, '2\n');
  const lines = stderr.trim().split('\n');
  assert.equal(lines.length, 4);
  assert.equal(lines[0], 'error: usage: :fmt <expression>');
  assert.match(lines[1], /^error: unexpected end of input/);
  assert.match(lines[2], /^error: unexpected character '\$'/);
  assert.match(lines[3], /^error: unexpected '='/);
  assert.equal(code, 0);
});

test('repl :help lists :fmt', () => {
  const { stdout } = runRepl(':help\n');
  assert.ok(stdout.includes(':fmt EXPR'));
});
