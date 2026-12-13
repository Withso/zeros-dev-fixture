import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  BUILTIN_FUNCTIONS,
  CONSTANTS,
  Calculator,
  DifferentiationError,
  EvaluationError,
  Fraction,
  calculate,
  compile,
  derivative,
  differentiate,
  evaluate,
  freeVariables,
  integrate,
  parse,
  simplify,
  solve,
  table,
  unparse,
} from './calc.mjs';

const REPL = fileURLToPath(new URL('./repl.mjs', import.meta.url));

const num = (value) => ({ type: 'num', value });
const variable = (name) => ({ type: 'var', name });
const neg = (arg) => ({ type: 'unary', op: '-', arg });
const bin = (op, left, right) => ({ type: 'binary', op, left, right });
const call = (name, ...args) => ({ type: 'call', name, args });

const exact = (source, vars = {}) => calculate(source, vars, new Map(), { exact: true });
const simp = (source) => unparse(simplify(parse(source)));

function close(actual, expected, tolerance = 1e-9) {
  assert.ok(
    Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected)),
    `${actual} is not within ${tolerance} of ${expected}`,
  );
}

function checkTable(table, fn) {
  for (const [input, expected] of table) {
    assert.deepEqual(fn(input), expected, JSON.stringify(input));
  }
}

function makeRandom(seed) {
  let state = seed;
  return (n) => {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    return (state >>> 8) % n;
  };
}

const ALL_FUNCTIONS = [...BUILTIN_FUNCTIONS];
const UNARY_FUNCTIONS = ALL_FUNCTIONS.filter((name) => !['atan2', 'min', 'max', 'hypot'].includes(name));

// Random expressions over every built-in function and constant (for equivalence checks).
function randomAst(rnd, depth) {
  if (depth <= 0 || rnd(4) === 0) {
    return rnd(2) ? num([0, 1, 2, 3, 0.5][rnd(5)]) : variable(['x', 'x', 'y', 'pi', 'e', 'tau'][rnd(6)]);
  }
  switch (rnd(6)) {
    case 0:
      return neg(randomAst(rnd, depth - 1));
    case 1:
      return call(ALL_FUNCTIONS[rnd(ALL_FUNCTIONS.length)], ...Array.from({ length: 1 + rnd(2) }, () => randomAst(rnd, depth - 1)));
    default:
      return bin('+-*/^'[rnd(5)], randomAst(rnd, depth - 1), randomAst(rnd, depth - 1));
  }
}

// Random differentiable expressions: any power, and the functions the differentiator supports.
const DIFFERENTIABLE = ['sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'exp', 'ln', 'log10', 'log2', 'sqrt'];
function randomDifferentiable(rnd, depth) {
  if (depth <= 0 || rnd(4) === 0) {
    return rnd(3) === 0 ? num([1, 2, 3][rnd(3)]) : variable(['x', 'x', 'y', 'pi', 'e'][rnd(5)]);
  }
  switch (rnd(7)) {
    case 0:
      return neg(randomDifferentiable(rnd, depth - 1));
    case 1:
    case 2:
      return call(DIFFERENTIABLE[rnd(DIFFERENTIABLE.length)], randomDifferentiable(rnd, depth - 1));
    case 3:
      return bin('^', randomDifferentiable(rnd, depth - 1), randomDifferentiable(rnd, depth - 1));
    default:
      return bin('+-*/'[rnd(4)], randomDifferentiable(rnd, depth - 1), randomDifferentiable(rnd, depth - 1));
  }
}

const outcome = (run) => {
  try {
    return { value: run() };
  } catch (error) {
    return { error: [error.name, error.message] };
  }
};

const value = (ast, vars) => outcome(() => evaluate(ast, vars)).value;

describe('constants pi, e and tau', () => {
  test('have their usual values', () => {
    assert.equal(calculate('pi'), Math.PI);
    assert.equal(calculate('e'), Math.E);
    assert.equal(calculate('tau'), 2 * Math.PI);
    assert.deepEqual(Object.keys(CONSTANTS).sort(), ['e', 'pi', 'tau']);
    assert.ok(Object.isFrozen(CONSTANTS));
  });

  test('work inside expressions', () => {
    close(calculate('2 * pi * r', { r: 3 }), 6 * Math.PI);
    close(calculate('pi ^ 2 + e'), Math.PI ** 2 + Math.E);
    assert.equal(calculate('tau / 2'), Math.PI);
    close(calculate('-pi ^ 2'), -(Math.PI ** 2));
    assert.equal(calculate('max(pi, e, 3)'), Math.PI);
  });

  test('a variable or parameter of the same name overrides a constant', () => {
    assert.equal(calculate('pi', { pi: 3 }), 3);
    assert.equal(calculate('e + 1', { e: 10 }), 11);
    const functions = new Map([['f', { params: ['e'], body: parse('e + 1') }]]);
    close(calculate('f(5) + e', {}, functions), 6 + Math.E);
    assert.equal(compile('e * 2', { params: ['e'] })(5), 10);
    assert.equal(compile('pi', { vars: { pi: 4 } })(), 4);
  });

  test('other unknown names are still undefined variables, and names are case-sensitive', () => {
    for (const name of ['foo', 'PI', 'Pi', 'E', 'Tau']) {
      assert.throws(() => calculate(name), /Undefined variable/, name);
    }
  });

  test('they are not variables: freeVariables skips them and a Calculator does not list them', () => {
    assert.deepEqual(freeVariables(parse('pi * r + e - tau')), ['r']);
    assert.deepEqual(freeVariables(parse('e * x')), ['x']);
    const calc = new Calculator();
    assert.deepEqual(calc.vars, {});
    close(calc.run('pi * 2'), 2 * Math.PI);
  });

  test('a function may share a name with a constant', () => {
    const calc = new Calculator();
    calc.run('pi(x) = x * 2');
    close(calc.run('pi(3) + pi'), 6 + Math.PI);
  });

  test('exact mode does not have them, unless a variable provides the value', () => {
    for (const name of ['pi', 'e', 'tau']) {
      assert.throws(() => exact(name), (error) => error instanceof EvaluationError && /irrational/.test(error.message), name);
    }
    assert.equal(String(exact('e * 2', { e: new Fraction(1n, 2n) })), '1');
  });

  test('they stay symbolic when simplifying and printing, and are constants when differentiating', () => {
    assert.deepEqual(parse('pi'), variable('pi'));
    assert.equal(simp('pi * 1'), 'pi');
    assert.equal(simp('pi - pi'), '0');
    assert.equal(derivative('pi'), '0');
    assert.equal(derivative('pi * x'), 'pi');
    assert.equal(derivative('sin(pi * x)'), 'cos(pi * x) * pi');
    assert.equal(derivative('x ^ pi'), 'pi * x ^ (pi - 1)');
  });
});

describe('math functions', () => {
  test('inverse trigonometric functions and atan2', () => {
    checkTable(
      [['tan(0)', 0], ['atan(1)', Math.PI / 4], ['asin(1)', Math.PI / 2], ['acos(1)', 0], ['acos(0)', Math.PI / 2], ['atan2(1, 1)', Math.PI / 4], ['atan2(0, -1)', Math.PI]],
      (source) => calculate(source),
    );
    close(calculate('atan2(1, -1)'), (3 * Math.PI) / 4);
    close(calculate('tan(pi / 4)'), 1, 1e-15);
  });

  test('exponential and logarithms', () => {
    checkTable(
      [['exp(0)', 1], ['exp(1)', Math.E], ['ln(1)', 0], ['ln(e)', 1], ['log10(1000)', 3], ['log2(8)', 3], ['log2(1024)', 10], ['log10(0.01)', -2]],
      (source) => calculate(source),
    );
    close(calculate('exp(ln(7))'), 7);
    close(calculate('ln(exp(2))'), 2);
  });

  test('abs, sign, floor, ceil and round (halves round up, like Math.round)', () => {
    checkTable(
      [
        ['abs(-3)', 3], ['abs(2.5)', 2.5], ['sign(-4)', -1], ['sign(0)', 0], ['sign(7)', 1],
        ['floor(-2.5)', -3], ['floor(2.5)', 2], ['ceil(-2.5)', -2], ['ceil(2.1)', 3],
        ['round(2.5)', 3], ['round(-2.5)', -2], ['round(2.4)', 2], ['round(-2.6)', -3],
      ],
      (source) => calculate(source),
    );
  });

  test('negative zero is normalised: ceil(-0.5) and round(-0.4) are 0', () => {
    assert.equal(calculate('ceil(-0.5)'), 0);
    assert.equal(calculate('round(-0.4)'), 0);
    assert.equal(calculate('sign(-0)'), 0);
  });

  test('hypot takes one or more arguments', () => {
    checkTable([['hypot(3, 4)', 5], ['hypot(1, 2, 2)', 3], ['hypot(-3)', 3], ['hypot(0, 0)', 0]], (source) => calculate(source));
  });

  test('functions compose and combine with the operators', () => {
    close(calculate('sin(pi / 6)'), 0.5);
    assert.equal(calculate('cos(pi)'), -1);
    close(calculate('atan(tan(0.5))'), 0.5);
    assert.equal(calculate('floor(log10(12345))'), 4);
    assert.equal(calculate('2 * abs(-3) ^ 2'), 18);
    assert.equal(calculate('-abs(-3)'), -3);
  });

  test('domain errors and overflow are EvaluationErrors', () => {
    for (const source of ['ln(0)', 'ln(-1)', 'log10(0)', 'log2(-1)', 'asin(2)', 'acos(-2)', 'exp(1000)', 'sqrt(-1)']) {
      assert.throws(() => calculate(source), (error) => error instanceof EvaluationError && /finite/.test(error.message), source);
    }
  });

  test('argument counts are checked', () => {
    for (const source of ['tan()', 'tan(1, 2)', 'atan2(1)', 'atan2(1, 2, 3)', 'abs()', 'hypot()', 'floor(1, 2)', 'exp()', 'ln(1, 2)', 'round()']) {
      assert.throws(() => calculate(source), /expects/, source);
    }
  });

  test('BUILTIN_FUNCTIONS lists all 20 functions, and none of them can be redefined', () => {
    assert.equal(BUILTIN_FUNCTIONS.length, 20);
    for (const name of ['tan', 'asin', 'acos', 'atan', 'atan2', 'exp', 'ln', 'log10', 'log2', 'abs', 'sign', 'floor', 'ceil', 'round', 'hypot']) {
      assert.ok(BUILTIN_FUNCTIONS.includes(name), name);
      assert.throws(() => new Calculator().run(`${name}(x) = x`), EvaluationError, name);
    }
  });

  test('compiled functions match evaluate on random expressions using every function and constant', () => {
    const rnd = makeRandom(606);
    let values = 0;
    let errors = 0;
    for (let i = 0; i < 1500; i++) {
      const ast = randomAst(rnd, 5);
      const f = compile(ast, { params: ['x'], vars: { y: 0.7 } });
      for (const x of [0, 1.5, -2]) {
        const compiled = outcome(() => f(x));
        assert.deepEqual(compiled, outcome(() => evaluate(ast, { y: 0.7, x })), unparse(ast));
        if ('value' in compiled) values++;
        else errors++;
      }
    }
    assert.ok(values > 1000 && errors > 300, `${values} values, ${errors} errors`);
  });
});

describe('exact mode', () => {
  test('abs, sign, floor, ceil and round are exact', () => {
    checkTable(
      [
        ['abs(-3/4)', '3/4'], ['sign(-3/4)', '-1'], ['sign(0)', '0'], ['sign(2)', '1'],
        ['floor(7/2)', '3'], ['floor(-7/2)', '-4'], ['floor(5)', '5'],
        ['ceil(7/2)', '4'], ['ceil(-7/2)', '-3'],
        ['round(7/2)', '4'], ['round(-7/2)', '-3'], ['round(5/2)', '3'], ['round(-5/2)', '-2'], ['round(1/3)', '0'], ['round(0.1+0.2)', '0'],
      ],
      (source) => String(exact(source)),
    );
  });

  test('hypot is exact when the sum of squares is a perfect square', () => {
    checkTable([['hypot(3, 4)', '5'], ['hypot(0.6, 0.8)', '1'], ['hypot(5/13, 12/13)', '1'], ['hypot(-3)', '3']], (source) => String(exact(source)));
    assert.throws(() => exact('hypot(1, 1)'), /not a rational number/);
  });

  test('the transcendental functions are unavailable, and argument counts are still checked', () => {
    for (const name of ['tan', 'asin', 'acos', 'atan', 'exp', 'ln', 'log10', 'log2', 'sin', 'cos']) {
      assert.throws(() => exact(`${name}(0)`), (error) => /not available in exact mode/.test(error.message), name);
    }
    assert.throws(() => exact('atan2(1, 1)'), /not available in exact mode/);
    assert.throws(() => exact('atan2(1)'), /expects 2 arguments/);
  });

  test('Fraction.floor, ceil and round follow the same rules', () => {
    const f = (n, d) => new Fraction(BigInt(n), BigInt(d));
    const cases = [
      [f(7, 2), '3', '4', '4'], [f(-7, 2), '-4', '-3', '-3'], [f(5, 2), '2', '3', '3'], [f(-5, 2), '-3', '-2', '-2'],
      [f(1, 3), '0', '1', '0'], [f(-1, 3), '-1', '0', '0'], [f(2, 3), '0', '1', '1'], [f(-2, 3), '-1', '0', '-1'],
      [f(6, 3), '2', '2', '2'], [f(0, 5), '0', '0', '0'], [f(-4, 1), '-4', '-4', '-4'],
    ];
    for (const [fraction, floor, ceil, round] of cases) {
      assert.deepEqual([String(fraction.floor()), String(fraction.ceil()), String(fraction.round())], [floor, ceil, round], String(fraction));
    }
    const big = new Fraction(10n ** 30n + 1n, 2n);
    assert.equal(String(big.floor()), String(5n * 10n ** 29n));
    assert.equal(String(big.round()), String(5n * 10n ** 29n + 1n));
  });
});

describe('simplify and differentiate with the new functions', () => {
  test('equal operands cancel in a quotient (including when they could be 0)', () => {
    checkTable(
      [['x/x', '1'], ['(x+1)/(x+1)', '1'], ['sin(x)/sin(x)', '1'], ['(-x)/(-x)', '1'], ['0/0', '0 / 0'], ['x/0', 'x / 0'], ['x/y', 'x / y']],
      simp,
    );
  });

  test('integer arguments of the new functions are folded', () => {
    checkTable(
      [
        ['abs(-5)', '5'], ['sign(-3)', '-1'], ['sign(0)', '0'], ['floor(4)', '4'], ['ceil(4)', '4'], ['round(4)', '4'],
        ['ln(1)', '0'], ['log10(1)', '0'], ['log2(1)', '0'], ['exp(0)', '1'], ['tan(0)', '0'], ['atan(0)', '0'], ['asin(0)', '0'],
        ['ln(2)', 'ln(2)'], ['exp(1)', 'exp(1)'], ['abs(x)', 'abs(x)'],
      ],
      simp,
    );
  });

  test('derivatives of the new functions', () => {
    checkTable(
      [
        ['exp(x)', 'exp(x)'], ['exp(2*x)', '2 * exp(2 * x)'], ['ln(x)', '1 / x'], ['tan(x)', '1 / cos(x) ^ 2'],
        ['atan(x)', '1 / (1 + x ^ 2)'], ['asin(x)', '1 / sqrt(1 - x ^ 2)'], ['acos(x)', '-(1 / sqrt(1 - x ^ 2))'],
        ['abs(x)', 'sign(x)'], ['log10(x)', '1 / (x * ln(10))'], ['log2(x)', '1 / (x * ln(2))'], ['x^2*exp(x)', '2 * x * exp(x) + x ^ 2 * exp(x)'],
      ],
      (source) => derivative(source),
    );
  });

  test('powers with a variable exponent: a^x, x^x and e^x', () => {
    checkTable(
      [
        ['2^x', '2 ^ x * ln(2)'], ['x^x', 'x ^ x * (ln(x) + 1)'], ['x^(x+1)', 'x ^ (x + 1) * (ln(x) + (x + 1) / x)'],
        ['e^x', 'e ^ x'], ['e^(2*x)', '2 * e ^ (2 * x)'], ['a^x', 'a ^ x * ln(a)'],
      ],
      (source) => derivative(source),
    );
    assert.equal(derivative('e^x', 'e'), 'x * e ^ (x - 1)'); // differentiating with respect to e itself
  });

  test('floor, ceil, round, sign, atan2, hypot, min and max are not differentiable', () => {
    for (const source of ['floor(x)', 'ceil(x)', 'round(x)', 'sign(x)', 'atan2(x, 1)', 'hypot(x, 3)', 'min(x, 1)', 'max(x, 1)']) {
      assert.throws(() => derivative(source), DifferentiationError, source);
    }
    assert.equal(derivative('floor(y) + x'), '1'); // not involving x: derivative 0
    assert.throws(() => derivative('floor(x)'), /supported functions are sin, cos, tan/);
  });

  test('derivatives agree with finite differences on random expressions', () => {
    const rnd = makeRandom(1717);
    const h = 1e-5;
    let checked = 0;
    for (let i = 0; i < 1500; i++) {
      const ast = randomDifferentiable(rnd, 4);
      const result = differentiate(ast, 'x');
      for (const x of [0.3, 0.7, 1.2]) {
        const vars = { x, y: 0.5 };
        const f0 = value(ast, vars);
        const hi = value(ast, { ...vars, x: x + h });
        const lo = value(ast, { ...vars, x: x - h });
        const actual = value(result, vars);
        if ([f0, hi, lo, actual].includes(undefined)) continue;
        if (Math.abs(hi - lo) > 1e2 || Math.abs(f0) > 1e4) continue; // near a pole or huge
        const numeric = (hi - lo) / (2 * h);
        assert.ok(
          Math.abs(actual - numeric) <= 1e-4 * Math.max(1, Math.abs(numeric)),
          `d/dx ${unparse(ast)} = ${unparse(result)}: ${actual} vs ${numeric} at x=${x}`,
        );
        checked++;
      }
    }
    assert.ok(checked > 500, `only ${checked} points checked`);
  });

  test('simplify keeps the value and a parseable result on random expressions with every function', () => {
    const rnd = makeRandom(88);
    let compared = 0;
    for (let i = 0; i < 1500; i++) {
      const ast = randomAst(rnd, 5);
      const simplified = simplify(ast);
      assert.deepEqual(parse(unparse(simplified)), simplified, unparse(simplified));
      assert.deepEqual(simplify(simplified), simplified);
      for (const vars of [{ x: 1.7, y: -0.6 }, { x: 3, y: 2 }]) {
        const expected = value(ast, vars);
        if (expected === undefined) continue;
        const actual = value(simplified, vars);
        assert.notEqual(actual, undefined, `${unparse(ast)} -> ${unparse(simplified)}`);
        assert.ok(
          Math.abs(actual - expected) <= 1e-9 * Math.max(1, Math.abs(expected)),
          `${unparse(ast)} = ${expected} but ${unparse(simplified)} = ${actual}`,
        );
        compared++;
      }
    }
    assert.ok(compared > 800, `only ${compared} comparisons`);
  });
});

describe('numeric tools with the new functions', () => {
  test('integrals and roots use constants and functions', () => {
    close(integrate('sin(x)', 0, Math.PI), 2, 1e-10);
    close(integrate('exp(x)', 0, 1), Math.E - 1, 1e-10);
    close(integrate('1/x', 1, Math.E), 1, 1e-8);
    close(solve('exp(x) = 5', { bracket: [0, 3] }), Math.log(5), 1e-11);
    close(solve('sin(x) = 0.5', { bracket: [0, 1] }), Math.PI / 6, 1e-11);
    close(solve('pi * r^2 - 50', { bracket: [0, 10] }), Math.sqrt(50 / Math.PI), 1e-11);
  });

  test('Newton uses the symbolic derivative of x^x', () => {
    const root = solve('x^x = 2', { guess: 1.5 });
    close(root ** root, 2, 1e-10);
    close(solve('2^x = 10', { guess: 3 }), Math.log2(10), 1e-10);
  });

  test('tables of expressions with constants', () => {
    const rows = table('cos(x)', { from: 0, to: Math.PI, step: Math.PI });
    assert.deepEqual(rows.map((row) => row.value), [1, -1]);
    assert.deepEqual(table('pi * x', { from: 1, to: 2 }).map((row) => row.value), [Math.PI, 2 * Math.PI]);
  });
});

describe('repl with constants and functions (child process)', () => {
  function run(args, ...lines) {
    const result = spawnSync(process.execPath, [REPL, ...args], {
      input: lines.map((l) => `${l}\n`).join(''),
      encoding: 'utf8',
      timeout: 10_000,
    });
    assert.equal(result.error, undefined);
    return { code: result.status, stdout: result.stdout, stderr: result.stderr };
  }

  test('constants and functions evaluate; only ans is listed by :vars, not the constants', () => {
    const r = run([], 'pi * 2', 'e', 'tau', 'atan2(1, 1) * 4', 'floor(7.9) + hypot(3, 4)', 'ln(e ^ 3)', ':vars');
    assert.equal(r.stdout, '6.28318530718\n2.71828182846\n6.28318530718\n3.14159265359\n12\n3\nans = 3\n');
    assert.equal(r.stderr, '');
  });

  test('a variable overrides a constant', () => {
    const r = run([], 'pi = 3', 'pi * 2', ':vars');
    assert.equal(r.stdout, 'pi = 3\n6\nans = 6\npi = 3\n');
  });

  test('--exact: floor, round and hypot work; constants and transcendental functions do not', () => {
    const r = run(['--exact'], 'floor(7/2)', 'round(-7/2)', 'hypot(3, 4)', 'pi', 'ln(2)', 'abs(-1/3)');
    assert.equal(r.stdout, '3\n-3\n5\n1/3 ≈ 0.333333333333\n');
    const errors = r.stderr.trim().split('\n');
    assert.equal(errors.length, 2);
    assert.match(errors[0], /pi is not available in exact mode \(it is irrational\)/);
    assert.match(errors[1], /ln\(\) is not available in exact mode/);
  });

  test(':diff and :simplify know the new functions', () => {
    const r = run([], ':diff x^x', ':diff e^x', ':diff atan(x)', ':diff 2^x', ':simplify x/x + abs(-3)', ':diff floor(x)');
    assert.equal(r.stdout, 'x ^ x * (ln(x) + 1)\ne ^ x\n1 / (1 + x ^ 2)\n2 ^ x * ln(2)\n4\n');
    assert.match(r.stderr, /Cannot differentiate floor\(\)/);
  });

  test('numeric commands accept constants and the new functions', () => {
    const r = run([], ':integrate sin(x) from 0 to pi', ':solve exp(x) = 5 near 1', ':table cos(x) from 0 to pi step pi', ':solve pi*r^2 - 50 between 0 and 10');
    assert.equal(r.stdout, '2\n1.60943791243\n0 -> 1\n3.14159265359 -> -1\n3.98942280401\n');
    assert.equal(r.stderr, '');
  });

  test(':help lists the constants and functions', () => {
    const help = run([], ':help').stdout;
    for (const word of ['pi', 'tau', 'atan2', 'log10', 'hypot', 'floor']) assert.ok(help.includes(word), word);
  });
});
