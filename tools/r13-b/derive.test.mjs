import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as calc from './calc.mjs';
import {
  CalcError,
  DifferentiationError,
  ParseError,
  derivative,
  differentiate,
  evaluate,
  parse,
  simplify,
  unparse,
} from './calc.mjs';

const REPL = fileURLToPath(new URL('./repl.mjs', import.meta.url));

const num = (value) => ({ type: 'num', value });
const variable = (name) => ({ type: 'var', name });
const neg = (arg) => ({ type: 'unary', op: '-', arg });
const bin = (op, left, right) => ({ type: 'binary', op, left, right });

const simp = (source) => unparse(simplify(parse(source)));
const diff = (source, name = 'x', options) => derivative(source, name, options);

function check(table, fn) {
  for (const [input, expected] of table) {
    assert.equal(fn(input), expected, JSON.stringify(input));
  }
}

function makeRandom(seed) {
  let state = seed;
  return (n) => {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    return (state >>> 8) % n;
  };
}

// Random ASTs for simplify: any operator, calls, numbers (incl. 0 and 1), x and y.
function randomAst(rnd, depth) {
  if (depth <= 0 || rnd(4) === 0) {
    return rnd(2) ? num([0, 1, 2, 3, 5, 0.5][rnd(6)]) : variable(['x', 'y'][rnd(2)]);
  }
  switch (rnd(7)) {
    case 0:
      return neg(randomAst(rnd, depth - 1));
    case 1:
      return {
        type: 'call',
        name: ['sin', 'cos', 'sqrt', 'max', 'min'][rnd(5)],
        args: [randomAst(rnd, depth - 1)].concat(rnd(3) === 0 ? [randomAst(rnd, depth - 1)] : []),
      };
    default:
      return bin('+-*/^'[rnd(5)], randomAst(rnd, depth - 1), randomAst(rnd, depth - 1));
  }
}

// Random differentiable ASTs: constant exponents only, calls sin/cos/sqrt.
function randomDifferentiable(rnd, depth) {
  if (depth <= 0 || rnd(4) === 0) {
    return rnd(3) === 0 ? num([1, 2, 3, 4][rnd(4)]) : variable(['x', 'x', 'y'][rnd(3)]);
  }
  switch (rnd(7)) {
    case 0:
      return neg(randomDifferentiable(rnd, depth - 1));
    case 1:
      return { type: 'call', name: ['sin', 'cos', 'sqrt'][rnd(3)], args: [randomDifferentiable(rnd, depth - 1)] };
    case 2:
      return bin('^', randomDifferentiable(rnd, depth - 1), [num(2), num(3), neg(num(1))][rnd(3)]);
    default:
      return bin('+-*/'[rnd(4)], randomDifferentiable(rnd, depth - 1), randomDifferentiable(rnd, depth - 1));
  }
}

const value = (ast, vars) => {
  try {
    return evaluate(ast, vars);
  } catch {
    return undefined;
  }
};

describe('simplify', () => {
  test('folds integer constants exactly', () => {
    check(
      [['1+2*3', '7'], ['10/5', '2'], ['2-5', '-3'], ['2^10', '1024'], ['-(3)', '-3'], ['(-2)^3', '-8'], ['0^0', '1'], ['7*(2-2)', '0']],
      simp,
    );
  });

  test('keeps non-integer quotients in lowest terms and leaves decimals and big powers alone', () => {
    check(
      [['10/4', '5 / 2'], ['6/-4', '-3 / 2'], ['-6/4', '-3 / 2'], ['0.1+0.2', '0.1 + 0.2'], ['2^0.5', '2 ^ 0.5'], ['2^-1', '2 ^ -1'], ['2^1000', '2 ^ 1000']],
      simp,
    );
  });

  test('additive identities', () => {
    check(
      [['x+0', 'x'], ['0+x', 'x'], ['x-0', 'x'], ['0-x', '-x'], ['x-x', '0'], ['(x+1)-(x+1)', '0'], ['y+x-x', 'y'], ['x+y-x', 'y'], ['x+y-y', 'x'], ['x-(x+y)', '-y'], ['x-y+y', 'x'], ['x-y+z', 'x - y + z']],
      simp,
    );
  });

  test('multiplicative identities and the constant-first form', () => {
    check(
      [['x*1', 'x'], ['1*x', 'x'], ['x*0', '0'], ['0*x', '0'], ['x*-1', '-x'], ['-1*x', '-x'], ['x*2', '2 * x'], ['x*y', 'x * y']],
      simp,
    );
  });

  test('division and power identities; a division by zero stays visible', () => {
    check(
      [['x/1', 'x'], ['0/x', '0'], ['x/-1', '-x'], ['x^1', 'x'], ['x^0', '1'], ['1^x', '1'], ['0^2', '0'], ['x/0', 'x / 0'], ['1/0', '1 / 0'], ['0/0', '0 / 0']],
      simp,
    );
  });

  test('signs are normalised', () => {
    check(
      [['--x', 'x'], ['a+-b', 'a - b'], ['-a+b', 'b - a'], ['a--b', 'a + b'], ['(-a)*b', '-(a * b)'], ['a*(-b)', '-(a * b)'], ['(-a)*(-b)', 'a * b'], ['a/-b', '-(a / b)'], ['x+-3', 'x - 3']],
      simp,
    );
  });

  test('constant factors merge: 2*(3*x) is 6*x', () => {
    check([['2*(3*x)', '6 * x'], ['2*x*3', '6 * x'], ['2*(x*3)', '6 * x'], ['3*(2*(5*x))', '30 * x'], ['2*(-3*x)', '-6 * x']], simp);
  });

  test('calls: perfect squares, sin(0), cos(0) fold; arguments are simplified', () => {
    check(
      [['sqrt(16)', '4'], ['sqrt(15)', 'sqrt(15)'], ['sqrt(0)', '0'], ['sqrt(-4)', 'sqrt(-4)'], ['sin(0)', '0'], ['cos(0)', '1'], ['sin(x*1)', 'sin(x)'], ['max(1+1, 0+y)', 'max(2, y)'], ['sqrt(4503599627370497)', 'sqrt(4503599627370497)']],
      simp,
    );
  });

  test('definitions are simplified inside', () => {
    assert.equal(simp('f(x) = x*1 + 0*y'), 'f(x) = x');
  });

  test('it does not modify its input and returns a result that parses back to itself', () => {
    const rnd = makeRandom(11);
    for (let i = 0; i < 400; i++) {
      const ast = randomAst(rnd, 5);
      const before = structuredClone(ast);
      const result = simplify(ast);
      assert.deepEqual(ast, before);
      assert.deepEqual(parse(unparse(result)), result, unparse(result));
    }
  });

  test('simplify is idempotent and never makes the printed expression longer', () => {
    const rnd = makeRandom(21);
    for (let i = 0; i < 500; i++) {
      const ast = randomAst(rnd, 5);
      const once = simplify(ast);
      assert.deepEqual(simplify(once), once);
      assert.ok(unparse(once).length <= unparse(ast).length + 2, `${unparse(ast)} -> ${unparse(once)}`);
    }
  });

  test('the simplified expression has the same value wherever the original is defined', () => {
    const rnd = makeRandom(8);
    let compared = 0;
    for (let i = 0; i < 1500; i++) {
      const ast = randomAst(rnd, 5);
      const simplified = simplify(ast);
      for (const vars of [{ x: 1.7, y: -0.6 }, { x: 3, y: 2 }, { x: 0, y: 1 }]) {
        const expected = value(ast, vars);
        if (expected === undefined) continue;
        const actual = value(simplified, vars);
        assert.notEqual(actual, undefined, `${unparse(ast)} -> ${unparse(simplified)} at ${JSON.stringify(vars)}`);
        assert.ok(
          Math.abs(actual - expected) <= 1e-9 * Math.max(1, Math.abs(expected)),
          `${unparse(ast)} = ${expected} but ${unparse(simplified)} = ${actual}`,
        );
        compared++;
      }
    }
    assert.ok(compared > 1000, `only ${compared} comparisons`);
  });

  test('a malformed AST throws TypeError', () => {
    for (const bad of [null, undefined, 5, {}, { type: 'mystery' }, bin('%', num(1), num(2)), { type: 'unary', op: '+', arg: num(1) }, { type: 'call', name: 'f', args: 'x' }]) {
      assert.throws(() => simplify(bad), TypeError, JSON.stringify(bad));
    }
  });
});

describe('differentiate / derivative', () => {
  test('constants, the variable, sums and constant multiples', () => {
    check(
      [['x', '1'], ['5', '0'], ['y', '0'], ['x+3', '1'], ['3*x', '3'], ['x*3', '3'], ['-x', '-1'], ['x/2', '1 / 2'], ['3*x+4*x', '7']],
      (source) => diff(source),
    );
  });

  test('power rule, including negative and symbolic exponents', () => {
    check(
      [['x^2', '2 * x'], ['x^3', '3 * x ^ 2'], ['x^1', '1'], ['x^0', '0'], ['5*x^4', '20 * x ^ 3'], ['x^-1', '-x ^ -2'], ['x^n', 'n * x ^ (n - 1)'], ['(x+1)^3', '3 * (x + 1) ^ 2']],
      (source) => diff(source),
    );
  });

  test('polynomials', () => {
    check(
      [['3*x^2 + 2*x + 1', '6 * x + 2'], ['x - x^2', '1 - 2 * x'], ['x^3 - 6*x^2 + 11*x - 6', '3 * x ^ 2 - 12 * x + 11']],
      (source) => diff(source),
    );
  });

  test('product rule', () => {
    check(
      [['x*sin(x)', 'sin(x) + x * cos(x)'], ['x*x', 'x + x'], ['(x+1)*(x-1)', 'x - 1 + (x + 1)']],
      (source) => diff(source),
    );
  });

  test('quotient rule', () => {
    check(
      [['1/x', '-1 / x ^ 2'], ['2/x', '-2 / x ^ 2'], ['sin(x)/x', '(cos(x) * x - sin(x)) / x ^ 2'], ['x/(x+1)', '1 / (x + 1) ^ 2']],
      (source) => diff(source),
    );
  });

  test('chain rule through sin, cos and sqrt', () => {
    check(
      [['sin(x)', 'cos(x)'], ['cos(x)', '-sin(x)'], ['sqrt(x)', '1 / (2 * sqrt(x))'], ['sin(2*x)', '2 * cos(2 * x)'], ['sin(x)^2', '2 * sin(x) * cos(x)'], ['cos(x^2)', '-(sin(x ^ 2) * (2 * x))']],
      (source) => diff(source),
    );
  });

  test('other variables are constants, and the variable can be chosen', () => {
    assert.equal(diff('x*y', 'y'), 'x');
    assert.equal(diff('x*y', 'x'), 'y');
    assert.equal(diff('a*x^2 + b*x + c', 'x'), 'a * (2 * x) + b');
    assert.equal(diff('a*x^2 + b*x + c', 'a'), 'x ^ 2');
    assert.equal(diff('x^2*y^3', 'y'), 'x ^ 2 * (3 * y ^ 2)');
    assert.equal(diff('t^2', 't'), '2 * t');
    assert.equal(diff('f(y) + max(y, 1)', 'x'), '0');
  });

  test('differentiating twice gives the second derivative', () => {
    const second = (source) => unparse(differentiate(differentiate(parse(source)), 'x'));
    assert.equal(second('x^3'), '6 * x');
    assert.equal(second('sin(x)'), '-sin(x)');
    assert.equal(second('3*x^2 + x'), '6');
  });

  test('unsupported expressions throw DifferentiationError', () => {
    for (const source of ['max(x, 1)', 'min(x, 1)', 'f(x)', 'floor(x)', 'ceil(x)', 'round(x)', 'sign(x)', 'atan2(x, 1)', 'hypot(x, 1)', 'sin(x, 1)', 'sqrt(x, 2)']) {
      assert.throws(() => diff(source), DifferentiationError, source);
    }
    assert.throws(() => differentiate(parse('f(x) = x^2')), DifferentiationError);
  });

  test('the raw derivative is available with simplify: false, and printer options pass through', () => {
    const raw = differentiate(parse('x^2'), 'x', { simplify: false });
    assert.deepEqual(raw, bin('*', bin('*', num(2), bin('^', variable('x'), bin('-', num(2), num(1)))), num(1)));
    assert.equal(diff('x^3', 'x', { simplify: false }), '3 * x ^ (3 - 1) * 1');
    assert.equal(diff('x^3', 'x', { spaces: false }), '3*x^2');
    assert.equal(diff('x^3', 'x', { style: 'full' }), '3 * (x ^ 2)');
  });

  test('every derivative is a valid, parseable AST', () => {
    const rnd = makeRandom(3);
    for (let i = 0; i < 400; i++) {
      const ast = randomDifferentiable(rnd, 4);
      const result = differentiate(ast, 'x');
      assert.deepEqual(parse(unparse(result)), result, unparse(result));
    }
  });

  test('derivatives agree with finite differences on random expressions', () => {
    const rnd = makeRandom(4242);
    const h = 1e-5;
    let checked = 0;
    for (let i = 0; i < 600; i++) {
      const ast = randomDifferentiable(rnd, 4);
      const result = differentiate(ast, 'x');
      for (const x of [0.7, 1.3, 2.1]) {
        const vars = { x, y: 1.5 };
        const f0 = value(ast, vars);
        const hi = value(ast, { ...vars, x: x + h });
        const lo = value(ast, { ...vars, x: x - h });
        const actual = value(result, vars);
        if ([f0, hi, lo, actual].includes(undefined)) continue;
        if (Math.abs(hi - lo) > 1e3 || Math.abs(f0) > 1e6) continue; // too close to a pole
        const numeric = (hi - lo) / (2 * h);
        assert.ok(
          Math.abs(actual - numeric) <= 1e-4 * Math.max(1, Math.abs(numeric)),
          `d/dx ${unparse(ast)} = ${unparse(result)}: ${actual} vs ${numeric} at x=${x}`,
        );
        checked++;
      }
    }
    assert.ok(checked > 400, `only ${checked} points checked`);
  });

  test('invalid arguments throw the right errors', () => {
    assert.throws(() => differentiate(parse('x'), '1x'), TypeError);
    assert.throws(() => differentiate(parse('x'), ''), TypeError);
    assert.throws(() => differentiate(parse('x'), 5), TypeError);
    assert.throws(() => differentiate({ type: 'mystery' }), TypeError);
    assert.throws(() => differentiate(null), TypeError);
    assert.throws(() => derivative(5), TypeError);
    assert.throws(() => derivative('x +'), ParseError);
  });

  test('exports: DifferentiationError is a CalcError, and the functions are exported from calc.mjs', () => {
    const error = new DifferentiationError('boom');
    assert.ok(error instanceof CalcError && error instanceof Error);
    assert.equal(error.name, 'DifferentiationError');
    for (const name of ['simplify', 'differentiate', 'derivative']) assert.equal(typeof calc[name], 'function');
  });
});

describe('repl :simplify and :diff (child process)', () => {
  function run(...lines) {
    const result = spawnSync(process.execPath, [REPL], {
      input: lines.map((l) => `${l}\n`).join(''),
      encoding: 'utf8',
      timeout: 10_000,
    });
    assert.equal(result.error, undefined);
    return { code: result.status, stdout: result.stdout, stderr: result.stderr };
  }

  test(':simplify prints the simplified expression', () => {
    const r = run(':simplify 2*(3*x)+0', ':simplify 1+2*3', ':simplify x*1 + 0*y', ':simplify f(x)=x*1');
    assert.equal(r.stdout, '6 * x\n7\nx\nf(x) = x\n');
    assert.equal(r.stderr, '');
  });

  test(':diff differentiates with respect to x by default and to another variable with wrt', () => {
    const r = run(':diff x^3 + 2*x', ':diff sin(x)/x', ':diff x^2*y wrt y', ':diff a*t^2 wrt t', ':diff   y + 1   wrt   x');
    assert.equal(r.stdout, '3 * x ^ 2 + 2\n(cos(x) * x - sin(x)) / x ^ 2\nx ^ 2\na * (2 * t)\n0\n');
    assert.equal(r.stderr, '');
  });

  test(':diff and :simplify do not evaluate, define or record anything', () => {
    const r = run('x = 3', ':diff x^2', ':simplify x*2', ':vars', ':history');
    assert.equal(r.stdout, 'x = 3\n2 * x\n2 * x\nx = 3\n1: x = 3\n');
  });

  test('errors go to stderr and the session continues', () => {
    const r = run(':diff', ':simplify', ':diff floor(x)', ':diff max(x, 1)', ':diff x +', ':diff f(x) = x', ':diff x wrt 1', '1 + 1');
    assert.equal(r.stdout, '2\n');
    const errors = r.stderr.trim().split('\n');
    assert.equal(errors.length, 7);
    assert.match(errors[0], /Usage: :diff/);
    assert.match(errors[1], /Usage: :simplify/);
    assert.match(errors[2], /Cannot differentiate floor\(\)/);
    assert.match(errors[3], /Cannot differentiate max\(\)/);
    assert.match(errors[4], /end of input/);
    assert.match(errors[5], /definition/);
    assert.match(errors[6], /Unexpected/);
  });

  test(':help documents :simplify and :diff', () => {
    const help = run(':help').stdout;
    assert.ok(help.includes(':simplify') && help.includes(':diff'));
  });
});
