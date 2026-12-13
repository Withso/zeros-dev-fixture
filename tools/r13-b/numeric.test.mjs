import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as calc from './calc.mjs';
import {
  CalcError,
  EvaluationError,
  MAX_TABLE_ROWS,
  NumericError,
  ParseError,
  bisect,
  compile,
  evaluate,
  freeVariables,
  integrate,
  newton,
  parse,
  solve,
  table,
} from './calc.mjs';

const REPL = fileURLToPath(new URL('./repl.mjs', import.meta.url));

const num = (value) => ({ type: 'num', value });
const variable = (name) => ({ type: 'var', name });

function close(actual, expected, tolerance = 1e-9) {
  assert.ok(
    Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected)),
    `${actual} is not within ${tolerance} of ${expected}`,
  );
}

function makeFunctions() {
  return new Map([
    ['f', { params: ['a'], body: parse('a * 2 + x') }],
    ['g', { params: ['a', 'b'], body: parse('a - b + y') }],
    ['r', { params: ['a'], body: parse('r(a) + 1') }],
  ]);
}

function makeRandom(seed) {
  let state = seed;
  return (n) => {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    return (state >>> 8) % n;
  };
}

function randomAst(rnd, depth) {
  if (depth <= 0 || rnd(4) === 0) {
    return rnd(2) ? num([0, 1, 2, 3, 0.5][rnd(5)]) : variable(['x', 'x', 'y', 'z'][rnd(4)]);
  }
  switch (rnd(7)) {
    case 0:
      return { type: 'unary', op: '-', arg: randomAst(rnd, depth - 1) };
    case 1:
      return {
        type: 'call',
        name: ['sin', 'cos', 'sqrt', 'max', 'min', 'f', 'g', 'h'][rnd(8)],
        args: Array.from({ length: rnd(4) }, () => randomAst(rnd, depth - 1)),
      };
    default:
      return { type: 'binary', op: '+-*/^'[rnd(5)], left: randomAst(rnd, depth - 1), right: randomAst(rnd, depth - 1) };
  }
}

const outcome = (run) => {
  try {
    return { value: run() };
  } catch (error) {
    return { error: [error.name, error.message] };
  }
};

describe('compile', () => {
  test('compiles source text or an AST into a function of its parameters', () => {
    assert.equal(compile('x^2 + 1', { params: ['x'] })(3), 10);
    assert.equal(compile(parse('x^2 + 1'), { params: ['x'] })(3), 10);
    assert.equal(compile('a - b', { params: ['a', 'b'] })(10, 3), 7);
    assert.equal(compile('b - a', { params: ['a', 'b'] })(10, 3), -7);
    assert.equal(compile('2 + 3')(), 5);
    assert.equal(compile('max(x, 2) + sqrt(16) + sin(0)', { params: ['x'] })(5), 9);
  });

  test('vars are constants captured at compile time and params shadow them', () => {
    const vars = { k: 10, x: 99 };
    const f = compile('x * k', { params: ['x'], vars });
    assert.equal(f(2), 20);
    vars.k = 1000;
    assert.equal(f(3), 30);
    assert.equal(compile('k + 1', { vars })(), 1001);
  });

  test('user-defined functions are looked up when called and see the vars and params', () => {
    const functions = makeFunctions();
    const f = compile('f(x) + g(x, 1)', { params: ['x'], vars: { y: 100 }, functions });
    // f(3) = 3*2 + x(3) = 9; g(3, 1) = 3 - 1 + 100 = 102
    assert.equal(f(3), 111);
    functions.set('f', { params: ['a'], body: parse('a') });
    assert.equal(f(3), 3 + 102);
  });

  test('infinite recursion hits the same call-depth error as evaluate', () => {
    const functions = makeFunctions();
    const ast = parse('r(1)');
    const compiled = outcome(() => compile(ast, { functions })());
    const evaluated = outcome(() => evaluate(ast, {}, functions));
    assert.deepEqual(compiled, evaluated);
    assert.equal(compiled.error[0], 'EvaluationError');
    assert.match(compiled.error[1], /Maximum call depth/);
  });

  test('errors that depend on values are thrown when the function runs, not when compiling', () => {
    const undefinedVar = compile('y + 1');
    assert.throws(() => undefinedVar(), EvaluationError);
    assert.throws(() => compile('1 / x', { params: ['x'] })(0), /Division by zero/);
    assert.throws(() => compile('x ^ 1000', { params: ['x'] })(10), /finite/);
    assert.throws(() => compile('sqrt(x)', { params: ['x'] })(-1), EvaluationError);
    assert.throws(() => compile('nope(1)')(), /Undefined function 'nope'/);
    assert.throws(() => compile('max()')(), /expects at least 1 argument/);
    assert.throws(() => compile('f(1, 2)', { functions: makeFunctions() })(), /expects 1 argument, got 2/);
    assert.throws(() => compile('x', { params: ['x'] })(NaN), /must be a finite number/);
    assert.throws(() => compile('x', { params: ['x'] })('3'), EvaluationError);
    assert.equal(compile('1', { params: ['x'] })(NaN), 1); // an unused parameter is never checked
  });

  test('definitions and unknown nodes are rejected when compiling', () => {
    assert.throws(() => compile('f(x) = x'), EvaluationError);
    assert.throws(() => compile({ type: 'mystery' }), EvaluationError);
    assert.throws(() => compile({ type: 'binary', op: '%', left: num(1), right: num(2) }), EvaluationError);
    assert.throws(() => compile({ type: 'unary', op: '+', arg: num(1) }), EvaluationError);
    assert.throws(() => compile(null), EvaluationError);
    assert.throws(() => compile('1 +'), ParseError);
  });

  test('the wrong number of arguments or invalid options throw TypeError', () => {
    const f = compile('a + b', { params: ['a', 'b'] });
    assert.throws(() => f(1), TypeError);
    assert.throws(() => f(1, 2, 3), TypeError);
    for (const params of ['x', ['x', 'x'], ['1x'], [5], null]) {
      assert.throws(() => compile('1', { params }), TypeError, JSON.stringify(params));
    }
    assert.throws(() => compile('1', { vars: null }), TypeError);
    assert.throws(() => compile('1', { functions: {} }), TypeError);
  });

  test('it behaves exactly like evaluate on random expressions, errors included', () => {
    const rnd = makeRandom(1234);
    const functions = makeFunctions();
    let values = 0;
    let errors = 0;
    for (let i = 0; i < 1500; i++) {
      const ast = randomAst(rnd, 5);
      const f = compile(ast, { params: ['x'], vars: { y: 2 }, functions });
      for (const x of [0, 1.5, -2]) {
        const compiled = outcome(() => f(x));
        const evaluated = outcome(() => evaluate(ast, { y: 2, x }, functions));
        assert.deepEqual(compiled, evaluated, JSON.stringify(ast));
        if ('value' in compiled) values++;
        else errors++;
      }
    }
    assert.ok(values > 500 && errors > 500, `${values} values, ${errors} errors`);
  });

  test('a deeply nested expression compiles and runs', () => {
    const source = `${'('.repeat(400)}x${')'.repeat(400)}`;
    assert.equal(compile(source, { params: ['x'] })(7), 7);
    assert.equal(compile(`${'-'.repeat(400)}x`, { params: ['x'] })(7), 7);
  });
});

describe('freeVariables', () => {
  test('lists the variables an expression reads, sorted and without duplicates', () => {
    assert.deepEqual(freeVariables(parse('x + y * x - a')), ['a', 'x', 'y']);
    assert.deepEqual(freeVariables(parse('2 + 3')), []);
    assert.deepEqual(freeVariables(parse('max(z, sin(b), z)')), ['b', 'z']);
  });

  test('function names are not variables and definition parameters are bound', () => {
    assert.deepEqual(freeVariables(parse('f(x) + g(1)')), ['x']);
    assert.deepEqual(freeVariables(parse('f(x, y) = x * y + k')), ['k']);
  });

  test('a malformed AST throws TypeError', () => {
    for (const bad of [null, 5, { type: 'mystery' }, { type: 'call', name: 'f', args: 'x' }]) {
      assert.throws(() => freeVariables(bad), TypeError);
    }
  });
});

describe('integrate', () => {
  test('Simpson is exact for polynomials up to degree 3', () => {
    close(integrate((x) => x ** 2, 0, 1), 1 / 3, 1e-14);
    close(integrate((x) => x ** 3, 0, 1), 0.25, 1e-14);
    close(integrate((x) => 3, 0, 5), 15, 1e-14);
    close(integrate((x) => 2 * x + 1, -1, 3), 12, 1e-13);
  });

  test('smooth functions converge: the integral of sin over [0, pi] is 2', () => {
    close(integrate(Math.sin, 0, Math.PI), 2, 1e-10);
    const error = (intervals) => Math.abs(integrate(Math.sin, 0, Math.PI, { intervals }) - 2);
    assert.ok(error(2) > 0.05);
    assert.ok(error(10) < error(2));
    assert.ok(error(1000) < error(10));
  });

  test('reversed bounds negate the result and equal bounds give 0', () => {
    close(integrate((x) => x ** 2, 1, 0), -1 / 3, 1e-14);
    assert.equal(integrate((x) => x ** 2, 2, 2), 0);
  });

  test('an expression string can be integrated, with an inferred or explicit variable', () => {
    close(integrate('x^2', 0, 3), 9, 1e-12);
    close(integrate('t^2', 0, 3), 9, 1e-12);
    close(integrate('k*x', 0, 2, { vars: { k: 3 } }), 6, 1e-12);
    close(integrate('t^2 + x', 0, 3, { variable: 't', vars: { x: 1 } }), 12, 1e-12);
    close(integrate('5', 0, 2), 10, 1e-12);
    const functions = new Map([['sq', { params: ['a'], body: parse('a * a') }]]);
    close(integrate('sq(x)', 0, 2, { functions }), 8 / 3, 1e-12);
  });

  test('invalid arguments throw TypeError or RangeError', () => {
    assert.throws(() => integrate(5, 0, 1), TypeError);
    assert.throws(() => integrate((x) => x, '0', 1), TypeError);
    assert.throws(() => integrate((x) => x, 0, NaN), RangeError);
    assert.throws(() => integrate((x) => x, -Infinity, 1), RangeError);
    for (const intervals of [3, 0, -2, 1.5, 20_000_000]) {
      assert.throws(() => integrate((x) => x, 0, 1, { intervals }), RangeError, String(intervals));
    }
    assert.throws(() => integrate((x) => x, 0, 1, { intervals: '10' }), TypeError);
  });

  test('a function that is not finite where it is sampled is a NumericError; other errors pass through', () => {
    assert.throws(() => integrate(() => NaN, 0, 1), NumericError);
    assert.throws(() => integrate((x) => (x > 0.5 ? Infinity : 1), 0, 1), NumericError);
    assert.throws(() => integrate(() => 'one', 0, 1), NumericError);
    assert.throws(() => integrate(() => { throw new Error('boom'); }, 0, 1), /boom/);
    assert.throws(() => integrate('1/x', 0, 1), /Division by zero/);
    assert.throws(() => integrate('x +', 0, 1), ParseError);
  });
});

describe('bisect and newton', () => {
  test('bisect finds the square root of 2 and the fixed point of cos', () => {
    close(bisect((x) => x * x - 2, 0, 2), Math.SQRT2, 1e-11);
    close(bisect((x) => Math.cos(x) - x, 0, 1), 0.7390851332151607, 1e-11);
  });

  test('bisect accepts a reversed bracket and a root at an endpoint or the midpoint', () => {
    close(bisect((x) => x * x - 2, 2, 0), Math.SQRT2, 1e-11);
    assert.equal(bisect((x) => x, 0, 5), 0);
    assert.equal(bisect((x) => x - 5, 0, 5), 5);
    assert.equal(bisect((x) => x, -1, 1), 0);
  });

  test('bisect needs a bracketing interval and a function that stays finite', () => {
    assert.throws(() => bisect((x) => x * x + 1, 0, 2), /bracket/);
    assert.throws(() => bisect((x) => x * x + 1, 0, 2), NumericError);
    assert.throws(() => bisect(() => NaN, 0, 1), NumericError);
    assert.throws(() => bisect((x) => 1 / x, -1, 1), NumericError); // jumps over 0, but x = 0 is the midpoint
  });

  test('a looser tolerance needs fewer evaluations; too few iterations is a NumericError', () => {
    const countCalls = (tolerance) => {
      let calls = 0;
      bisect((x) => { calls++; return x * x - 2; }, 0, 2, { tolerance });
      return calls;
    };
    assert.ok(countCalls(1e-3) < countCalls(1e-12));
    assert.throws(() => bisect((x) => x * x - 2, 0, 2, { maxIterations: 3 }), /converge/);
  });

  test('bisect uses a relative tolerance for large roots', () => {
    close(bisect((x) => x - 123456789.5, 0, 1e9), 123456789.5, 1e-11);
  });

  test('bisect and newton validate their arguments', () => {
    assert.throws(() => bisect(5, 0, 1), TypeError);
    assert.throws(() => bisect((x) => x, '0', 1), TypeError);
    assert.throws(() => bisect((x) => x, 0, Infinity), RangeError);
    for (const tolerance of [0, -1, NaN]) {
      assert.throws(() => bisect((x) => x - 0.5, 0, 1, { tolerance }), RangeError, String(tolerance));
    }
    assert.throws(() => bisect((x) => x - 0.5, 0, 1, { maxIterations: 0 }), RangeError);
    assert.throws(() => bisect((x) => x - 0.5, 0, 1, { maxIterations: 1.5 }), RangeError);
    assert.throws(() => newton((x) => x, 5, 1), TypeError);
    assert.throws(() => newton((x) => x, (x) => 1, '1'), TypeError);
    assert.throws(() => newton((x) => x, (x) => 1, NaN), RangeError);
  });

  test('newton converges quickly from a good guess', () => {
    close(newton((x) => x * x - 2, (x) => 2 * x, 1), Math.SQRT2, 1e-12);
    close(newton((x) => Math.cos(x) - x, (x) => -Math.sin(x) - 1, 1), 0.7390851332151607, 1e-12);
    let calls = 0;
    assert.equal(newton((x) => { calls++; return x - 3; }, () => 1, 3), 3);
    assert.equal(calls, 1);
  });

  test('newton reports a zero derivative, a runaway step and non-convergence', () => {
    assert.throws(() => newton((x) => x * x - 2, (x) => 2 * x, 0), /derivative is zero/);
    assert.throws(() => newton(() => 1, () => 1e-320, 0), /left the finite numbers/);
    assert.throws(() => newton((x) => x * x - 2, (x) => 2 * x, 1000, { maxIterations: 3 }), /did not converge/);
    assert.throws(() => newton((x) => x, () => NaN, 1), NumericError);
  });
});

describe('solve', () => {
  test('solves an expression for 0 by bisection or by Newton from a guess', () => {
    close(solve('x^2 - 2', { bracket: [0, 2] }), Math.SQRT2, 1e-11);
    close(solve('x^3 - 8', { guess: 3 }), 2, 1e-10);
    close(solve('sin(x)', { bracket: [3, 4] }), Math.PI, 1e-11);
  });

  test('an equation lhs = rhs is solved as lhs - rhs = 0', () => {
    close(solve('x^2 = 2', { bracket: [0, 2] }), Math.SQRT2, 1e-11);
    close(solve('cos(x) = x', { guess: 1 }), 0.7390851332151607, 1e-12);
    close(solve('x^3 = 8', { guess: 3 }), 2, 1e-10);
    close(solve('2*x + 1 = 3*x - 4', { bracket: [-100, 100] }), 5, 1e-10);
  });

  test('the variable is inferred, or given, and vars are constants', () => {
    close(solve('t^2 - 9', { bracket: [0, 5] }), 3, 1e-11);
    close(solve('a*x - 6', { vars: { a: 3 }, bracket: [0, 10] }), 2, 1e-10);
    close(solve('a*x - b', { vars: { a: 3, b: 6 }, guess: 10 }), 2, 1e-12);
    close(solve('a*x - 6', { variable: 'a', vars: { x: 2 }, bracket: [0, 10] }), 3, 1e-10);
    assert.throws(() => solve('a*x - b', { bracket: [0, 1] }), /several free variables \(a, b, x\)/);
    assert.throws(() => solve('x', { variable: '1x', bracket: [-1, 1] }), TypeError);
  });

  test('Newton falls back to a numeric derivative when the expression cannot be differentiated', () => {
    close(solve('max(x, 0) - 2', { guess: 5 }), 2, 1e-8);
    const functions = new Map([['f', { params: ['a'], body: parse('a*a + 1') }]]);
    close(solve('f(x) = 10', { functions, bracket: [0, 10] }), 3, 1e-10);
    close(solve('f(x) = 10', { functions, guess: 5 }), 3, 1e-8);
  });

  test('options are passed on, and missing or invalid input is an error', () => {
    assert.throws(() => solve('x^2 - 2', { bracket: [0, 2], maxIterations: 2 }), /converge/);
    assert.throws(() => solve('x^2 + 1', { bracket: [0, 2] }), NumericError);
    assert.throws(() => solve('5', { bracket: [0, 1] }), NumericError);
    assert.throws(() => solve('x^2 - 2'), /bracket.*guess/);
    assert.throws(() => solve('x^2 - 2', { bracket: [0] }), TypeError);
    assert.throws(() => solve('x^2 - 2', { bracket: 'ab' }), TypeError);
    assert.throws(() => solve(5, { bracket: [0, 1] }), TypeError);
  });

  test('a malformed equation is a ParseError', () => {
    assert.throws(() => solve('x = 1 = 2', { guess: 1 }), (error) => error instanceof ParseError && error.position === 6);
    assert.throws(() => solve('= 3', { guess: 1 }), ParseError);
    assert.throws(() => solve('x +', { guess: 1 }), ParseError);
    assert.throws(() => solve('x = ', { guess: 1 }), ParseError);
  });
});

describe('table', () => {
  test('gives the value of an expression at each step', () => {
    const rows = table('sin(x)', { from: 0, to: 1, step: 0.25 });
    assert.deepEqual(rows.map((row) => row.x), [0, 0.25, 0.5, 0.75, 1]);
    assert.deepEqual(rows.map((row) => row.value), [0, 0.25, 0.5, 0.75, 1].map(Math.sin));
    assert.deepEqual(table('x^2', { from: 0, to: 3 }).map((row) => row.value), [0, 1, 4, 9]);
  });

  test('rows where the expression cannot be evaluated carry the error message', () => {
    assert.deepEqual(table('1/x', { from: -1, to: 1 }), [
      { x: -1, value: -1 },
      { x: 0, error: 'Division by zero' },
      { x: 1, value: 1 },
    ]);
    assert.equal(table('sqrt(x)', { from: -1, to: 1 })[0].error.includes('finite'), true);
  });

  test('x values are clean numbers and the range may count down', () => {
    const xs = table('x', { from: 0, to: 1, step: 0.1 }).map((row) => row.x);
    assert.deepEqual(xs, [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1]);
    assert.deepEqual(table('x', { from: 3, to: 0, step: -1.5 }).map((row) => row.x), [3, 1.5, 0]);
    // 0.3 / 0.1 is 2.9999999999999996 in floating point, yet the last row must not be lost.
    assert.deepEqual(table('x', { from: 0, to: 0.3, step: 0.1 }).map((row) => row.x), [0, 0.1, 0.2, 0.3]);
    assert.equal(table('x', { from: 0, to: 0.7, step: 0.1 }).length, 8);
    assert.deepEqual(table('x', { from: 2, to: 2 }), [{ x: 2, value: 2 }]);
  });

  test('the variable is inferred or given, vars and user functions work', () => {
    assert.deepEqual(table('t*2', { from: 1, to: 2 }).map((row) => row.value), [2, 4]);
    assert.deepEqual(table('k*x', { from: 1, to: 2, vars: { k: 5 } }).map((row) => row.value), [5, 10]);
    assert.deepEqual(table('a + b', { from: 1, to: 2, variable: 'a', vars: { b: 10 } }).map((row) => row.value), [11, 12]);
    const functions = new Map([['sq', { params: ['a'], body: parse('a * a') }]]);
    assert.deepEqual(table('sq(x)', { from: 1, to: 3, functions }).map((row) => row.value), [1, 4, 9]);
    assert.throws(() => table('a + b', { from: 1, to: 2 }), NumericError);
  });

  test('invalid ranges and sources are errors', () => {
    assert.throws(() => table('x', { from: 0, to: 1, step: 0 }), /step must not be 0/);
    assert.throws(() => table('x', { from: 0, to: 1, step: -1 }), /moves away/);
    assert.throws(() => table('x', { from: 1, to: 0, step: 1 }), RangeError);
    assert.throws(() => table('x', { from: 0, to: NaN }), RangeError);
    assert.throws(() => table('x', { from: '0', to: 1 }), TypeError);
    assert.throws(() => table('x', { to: 1 }), TypeError);
    assert.throws(() => table(5, { from: 0, to: 1 }), TypeError);
    assert.throws(() => table('x +', { from: 0, to: 1 }), ParseError);
  });

  test('a table is limited to MAX_TABLE_ROWS rows', () => {
    assert.equal(MAX_TABLE_ROWS, 10_000);
    assert.equal(table('x', { from: 0, to: 9999 }).length, 10_000);
    assert.throws(() => table('x', { from: 0, to: 10_000 }), /limit/);
    assert.throws(() => table('x', { from: 0, to: 1, step: 1e-9 }), RangeError);
  });

  test('NumericError is a CalcError and the functions are exported from calc.mjs', () => {
    const error = new NumericError('boom');
    assert.ok(error instanceof CalcError && error instanceof Error);
    assert.equal(error.name, 'NumericError');
    for (const name of ['compile', 'freeVariables', 'integrate', 'bisect', 'newton', 'solve', 'table']) {
      assert.equal(typeof calc[name], 'function', name);
    }
  });
});

describe('repl :table, :integrate and :solve (child process)', () => {
  function run(args, ...lines) {
    const result = spawnSync(process.execPath, [REPL, ...args], {
      input: lines.map((l) => `${l}\n`).join(''),
      encoding: 'utf8',
      timeout: 10_000,
    });
    assert.equal(result.error, undefined);
    return { code: result.status, stdout: result.stdout, stderr: result.stderr };
  }

  test(':table lists values, including errors, with an optional step', () => {
    const r = run([], ':table x^2 from 0 to 3', ':table 1/x from -1 to 1', ':table 2*x from 0 to 1 step 0.25');
    assert.equal(
      r.stdout,
      [
        '0 -> 0', '1 -> 1', '2 -> 4', '3 -> 9',
        '-1 -> -1', '0 -> Error: Division by zero', '1 -> 1',
        '0 -> 0', '0.25 -> 0.5', '0.5 -> 1', '0.75 -> 1.5', '1 -> 2',
        '',
      ].join('\n'),
    );
    assert.equal(r.stderr, '');
  });

  test(':integrate prints the definite integral', () => {
    const r = run([], ':integrate x^2 from 0 to 1', ':integrate sin(x) from 0 to 3.14159265358979', ':integrate 2*t from 0 to 3');
    assert.equal(r.stdout, '0.333333333333\n2\n9\n');
  });

  test(':solve finds roots in an interval or near a guess, and solves equations', () => {
    const r = run([], ':solve x^2 - 2 between 0 and 2', ':solve cos(x) = x near 1', ':solve x^3 = 8 near 3', ':solve 2*x = 7 between -10 and 10');
    assert.equal(r.stdout, '1.41421356237\n0.739085133215\n2\n3.5\n');
    assert.equal(r.stderr, '');
  });

  test('session variables and user functions are available, also with --exact', () => {
    const lines = ['a = 3', ':solve a*x - 6 between 0 and 10', ':table a*x from 0 to 2', 'f(x) = x^2', ':integrate f(x) from 0 to 3', ':solve f(x) = 16 between 0 and 10'];
    assert.equal(run([], ...lines).stdout, 'a = 3\n2\n0 -> 0\n1 -> 3\n2 -> 6\ndefined f(x)\n9\n4\n');
    const exact = run(['--exact'], 'a = 1/2', ':table a*x from 0 to 2', ':integrate a*x from 0 to 2');
    assert.equal(exact.stdout, 'a = 1/2 ≈ 0.5\n0 -> 0\n1 -> 0.5\n2 -> 1\n1\n');
  });

  test('errors go to stderr and the session continues', () => {
    const r = run(
      [],
      ':table x', ':integrate x', ':solve x^2', ':solve x^2 + 1 between 0 and 2', ':solve a*x + b*y near 1',
      ':table x from 0 to 1 step 0', ':table 1 +  from 0 to 1', ':integrate nope(x) from 0 to 1', '2 + 2',
    );
    assert.equal(r.stdout, '4\n');
    const errors = r.stderr.trim().split('\n');
    assert.equal(errors.length, 8);
    assert.match(errors[0], /Usage: :table/);
    assert.match(errors[1], /Usage: :integrate/);
    assert.match(errors[2], /Usage: :solve/);
    assert.match(errors[3], /does not bracket a root/);
    assert.match(errors[4], /several free variables \(a, b, x, y\)/);
    assert.match(errors[5], /step must not be 0/);
    assert.match(errors[6], /Unexpected/);
    assert.match(errors[7], /Undefined function 'nope'/);
  });

  test('the numeric commands do not change the session and are listed in :help', () => {
    const r = run([], ':table x from 0 to 1', ':integrate x from 0 to 1', ':solve x between 0 and 1', ':vars', ':history');
    assert.ok(r.stdout.endsWith('(no variables)\n(no history)\n'), r.stdout);
    const help = run([], ':help').stdout;
    assert.ok(help.includes(':table') && help.includes(':integrate') && help.includes(':solve'));
  });
});
