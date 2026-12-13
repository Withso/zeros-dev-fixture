import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  parse,
  format,
  evaluate,
  simplify,
  differentiate,
  derivative,
  dependsOn,
  CalcEvalError,
} from './calc.mjs';

const d = (src, variable) => format(differentiate(parse(src), variable));
const s = (src) => format(simplify(parse(src)));

// Every node of an AST, depth first.
function* nodes(ast) {
  yield ast;
  for (const child of [ast.left, ast.right, ast.operand, ast.body, ...(ast.args ?? [])]) {
    if (child) yield* nodes(child);
  }
}

// ----------------------------------------------------------------- dependsOn

test('dependsOn finds a variable anywhere in an expression', () => {
  assert.equal(dependsOn(parse('x'), 'x'), true);
  assert.equal(dependsOn(parse('y'), 'x'), false);
  assert.equal(dependsOn(parse('3'), 'x'), false);
  assert.equal(dependsOn(parse('1 + -f(2, g(x))'), 'x'), true);
  assert.equal(dependsOn(parse('1 + -f(2, g(y))'), 'x'), false);
  assert.throws(() => dependsOn({ type: 'bogus' }, 'x'), TypeError);
});

// ----------------------------------------------------------- differentiation

test('differentiate: constants, the variable itself and other variables', () => {
  assert.equal(d('5'), '0');
  assert.equal(d('x'), '1');
  assert.equal(d('y'), '0');
  assert.equal(d('y * 3 + sin(y)'), '0');
});

test('differentiate: power rule', () => {
  assert.equal(d('x^2'), '2 * x');
  assert.equal(d('x^3'), '3 * x ^ 2');
  assert.equal(d('x^1'), '1');
  assert.equal(d('x^0'), '0');
  assert.equal(d('x^-2'), '-2 * x ^ -3');
  assert.equal(d('x^0.5'), '0.5 * x ^ -0.5');
});

test('differentiate: a symbolic exponent that does not depend on the variable', () => {
  assert.equal(d('x^n'), 'n * x ^ (n - 1)');
});

test('differentiate: sums, differences and constant multiples', () => {
  assert.equal(d('x^2 + 3*x + 1'), '2 * x + 3');
  assert.equal(d('x - x^2'), '1 - 2 * x');
  assert.equal(d('3*x'), '3');
  assert.equal(d('x*3'), '3');
  assert.equal(d('x/2'), '0.5');
});

test('differentiate: product rule', () => {
  assert.equal(d('x*x'), '2 * x');
  assert.equal(d('a*x^2'), '2 * a * x');
  assert.equal(d('x*sin(x)'), 'sin(x) + x * cos(x)');
});

test('differentiate: quotient rule', () => {
  assert.equal(d('1/x'), '-1 / x ^ 2');
  assert.equal(d('x/(x+1)'), '(x + 1 - x) / (x + 1) ^ 2');
});

test('differentiate: chain rule through sin, cos and sqrt', () => {
  assert.equal(d('sin(x)'), 'cos(x)');
  assert.equal(d('cos(x)'), '-sin(x)');
  assert.equal(d('sin(2*x)'), '2 * cos(2 * x)');
  assert.equal(d('sqrt(x)'), '1 / (2 * sqrt(x))');
  assert.equal(d('cos(x^2)'), '-(2 * sin(x ^ 2) * x)'); // -2x sin(x^2)
});

test('differentiate: unary signs', () => {
  assert.equal(d('-x'), '-1');
  assert.equal(d('+x'), '1');
  assert.equal(d('-x^2'), '-(2 * x)');
});

test('differentiate: with respect to another variable', () => {
  assert.equal(d('t^3', 't'), '3 * t ^ 2');
  assert.equal(d('x*y + y^2', 'y'), 'x + 2 * y');
  assert.equal(d('x*y + y^2', 'x'), 'y');
  assert.equal(d('y', 'y'), '1');
});

test('differentiate: repeated differentiation', () => {
  const nth = (src, n) => {
    let ast = parse(src);
    for (let i = 0; i < n; i++) ast = differentiate(ast);
    return format(ast);
  };
  assert.equal(nth('x^3', 2), '6 * x');
  assert.equal(nth('x^3', 3), '6');
  assert.equal(nth('x^3', 4), '0');
  assert.deepEqual([1, 2, 3, 4].map((n) => nth('sin(x)', n)), ['cos(x)', '-sin(x)', '-cos(x)', 'sin(x)']);
});

test('differentiate: calls that do not involve the variable are constants', () => {
  assert.equal(d('f(y) * x'), 'f(y)');
  assert.equal(d('max(y, 2) + x'), '1');
});

test('differentiate: unsupported forms throw CalcEvalError', () => {
  assert.throws(() => d('2^x'), (e) => e instanceof CalcEvalError && /exponent depends on "x"/.test(e.message));
  assert.throws(() => d('x^x'), CalcEvalError);
  assert.throws(() => d('max(x, 1)'), /Cannot differentiate function "max"/);
  assert.throws(() => d('f(x)'), /Cannot differentiate function "f"/);
  assert.throws(() => d('sin(x, 1)'), /expects 1 argument but got 2/);
});

test('differentiate: invalid arguments throw TypeError', () => {
  assert.throws(() => differentiate(parse('f(x) = x^2')), /differentiate its body/);
  assert.throws(() => differentiate(parse('x'), '2x'), TypeError);
  assert.throws(() => differentiate(parse('x'), 5), TypeError);
  assert.throws(() => differentiate({ type: 'bogus' }), TypeError);
  assert.throws(() => differentiate(null), TypeError);
});

const CORPUS = [
  'x^2', 'x^3 - 2*x + 1', 'a*x^2 + x', 'sin(x)*cos(x)', 'sqrt(x)*x', '1/x', '(x+1)/(x-0.2)', 'sin(x^2)',
  'cos(3*x)/x', 'sqrt(x^2 + 1)', '-x^3 + x', 'x^2*sin(x)', 'x^-2', 'sin(cos(x))', '2*x/(x^2+1)', '(x^2+1)^3',
  'sqrt(sin(x)+2)', 'x^a', 'a^2*x', '(x - a)*(x + a)', 'x^2^2', '-(x*x)/3',
];

test('differentiate: results agree with numerical differentiation', () => {
  const h = 1e-6;
  for (const src of CORPUS) {
    const f = parse(src);
    const df = differentiate(f);
    for (const x of [0.5, 1.3, 2.1]) {
      const vars = (value) => ({ x: value, a: 2 });
      const numeric = (evaluate(f, vars(x + h)) - evaluate(f, vars(x - h))) / (2 * h);
      const exact = evaluate(df, vars(x));
      assert.ok(
        Math.abs(numeric - exact) <= 1e-4 * (1 + Math.abs(exact)),
        `d/dx ${src} at ${x}: symbolic ${exact}, numeric ${numeric} (${format(df)})`,
      );
    }
  }
});

test('differentiate: output formats and re-parses to the same AST, with no negative numbers', () => {
  for (const src of CORPUS) {
    const df = differentiate(parse(src));
    assert.deepEqual(parse(format(df)), df, `${src} -> ${format(df)}`);
    for (const n of nodes(df)) {
      if (n.type === 'num') assert.ok(n.value >= 0 && !Object.is(n.value, -0), `${src}: ${n.value}`);
    }
  }
});

test('derivative: parses, differentiates and formats source text', () => {
  assert.equal(derivative('x^2 + 3*x'), '2 * x + 3');
  assert.equal(derivative('t^2 * y', 't'), '2 * t * y');
  assert.equal(derivative('x^2 + 3*x', 'x', { compact: true }), '2*x+3');
  assert.throws(() => derivative('x +'), /Unexpected end of input/);
});

// ------------------------------------------------------------------ simplify

test('simplify: removes additive and multiplicative identities', () => {
  assert.equal(s('x*1 + 0'), 'x');
  assert.equal(s('x + 0'), 'x');
  assert.equal(s('0 - x'), '-x');
  assert.equal(s('0 * x'), '0');
  assert.equal(s('x / 1'), 'x');
  assert.equal(s('x ^ 1'), 'x');
  assert.equal(s('x ^ 0'), '1');
  assert.equal(s('1 ^ x'), '1');
});

test('simplify: folds constant sub-expressions', () => {
  assert.equal(s('2*3 + 4'), '10');
  assert.equal(s('2 - 5'), '-3');
  assert.equal(s('2 ^ 10'), '1024');
  assert.equal(s('10 / 4'), '2.5');
  assert.equal(s('x + 2*3'), 'x + 6');
  assert.equal(s('f(1+1, x*1)'), 'f(2, x)');
});

test('simplify: leaves undefined or non-finite constants alone', () => {
  assert.equal(s('1 / 0'), '1 / 0');
  assert.equal(s('10 ^ 1000'), '10 ^ 1000');
  assert.equal(s('0 / 0'), '0 / 0');
});

test('simplify: cancels and combines repeated terms and signs', () => {
  assert.equal(s('x - x'), '0');
  assert.equal(s('x + x'), '2 * x');
  assert.equal(s('--x'), 'x');
  assert.equal(s('-(-x)'), 'x');
  assert.equal(s('+x'), 'x');
  assert.equal(s('x - -y'), 'x + y');
  assert.equal(s('(x + y) - (x + y)'), '0');
});

test('simplify: moves constants to the front and groups products', () => {
  assert.equal(s('x * 2'), '2 * x');
  assert.equal(s('(x * 2) * 3'), '6 * x');
  assert.equal(s('3 * (2 * x)'), '6 * x');
  assert.equal(s('a * (2 * b)'), '2 * a * b');
  assert.equal(s('a * (b * c)'), 'a * b * c');
});

test('simplify: handles function definitions', () => {
  assert.equal(s('f(x) = x*1 + 0'), 'f(x) = x');
});

test('simplify: preserves the value of an expression', () => {
  const corpus = [
    'x*1 + 0*y', '(x+0)*(y^1)', '--x - -y', 'x - x + y', 'x + x * 2', '2*x*3', '3 * (2 * x)', '(x * 2) * 3',
    'x/1 + 0/2', '(2+3) * x ^ (1+1)', 'x^0 + 1^x', '-(-x) * -y', 'x - (y - x)', '(x + y) * (x + y) - 0',
  ];
  for (const src of corpus) {
    const vars = { x: 1.7, y: 0.6 };
    const before = evaluate(parse(src), vars);
    const after = evaluate(simplify(parse(src)), vars);
    assert.ok(Math.abs(before - after) < 1e-12, `${src}: ${before} vs ${after}`);
  }
});

test('simplify: rejects things that are not AST nodes', () => {
  assert.throws(() => simplify(null), TypeError);
  assert.throws(() => simplify({ type: 'bogus' }), TypeError);
  assert.throws(() => simplify({ type: 'binary', op: '%', left: parse('1'), right: parse('2') }), /unknown operator/);
});

// ---------------------------------------------------------------- REPL :diff

const REPL = fileURLToPath(new URL('./repl.mjs', import.meta.url));

test('REPL :diff prints derivatives, with an optional "wrt" variable', () => {
  const lines = [':diff x^2 + 3*x + 1', ':diff sin(2*x)', ':diff t^3 wrt t', ':diff   y   wrt   y', ':diff 2^x', ':diff', ':history'];
  const r = spawnSync(process.execPath, [REPL], { input: `${lines.join('\n')}\n`, encoding: 'utf8', timeout: 10_000 });
  assert.equal(r.status, 0);
  assert.deepEqual(r.stdout.split('\n').filter(Boolean), ['2 * x + 3', '2 * cos(2 * x)', '3 * t ^ 2', '1', '(no history)']);
  const err = r.stderr.split('\n').filter(Boolean);
  assert.equal(err.length, 2);
  assert.match(err[0], /exponent depends on "x"/);
  assert.match(err[1], /usage: :diff <expression>/);
});
