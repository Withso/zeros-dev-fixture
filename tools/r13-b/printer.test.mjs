import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as calc from './calc.mjs';
import { ParseError, TokenizeError, evaluate, parse, prettyPrint, unparse } from './calc.mjs';

const REPL = fileURLToPath(new URL('./repl.mjs', import.meta.url));

const num = (value) => ({ type: 'num', value });
const variable = (name) => ({ type: 'var', name });
const neg = (arg) => ({ type: 'unary', op: '-', arg });
const bin = (op, left, right) => ({ type: 'binary', op, left, right });

// Check a table of [source, expected] pairs.
function checkTable(table, options) {
  for (const [source, expected] of table) {
    assert.equal(prettyPrint(source, options), expected, `prettyPrint(${JSON.stringify(source)})`);
  }
}

// Small deterministic generator of random ASTs (shapes the parser can produce).
function makeRandom(seed) {
  let state = seed;
  return (n) => {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    return (state >>> 8) % n;
  };
}
function randomAst(rnd, depth) {
  if (depth <= 0 || rnd(4) === 0) {
    return rnd(2) ? num([1, 2, 3, 0.5, 10, 0.25][rnd(6)]) : variable(['x', 'y', 'z'][rnd(3)]);
  }
  switch (rnd(7)) {
    case 0:
      return neg(randomAst(rnd, depth - 1));
    case 1:
      return {
        type: 'call',
        name: ['f', 'g', 'max', 'min'][rnd(4)],
        args: Array.from({ length: rnd(4) }, () => randomAst(rnd, depth - 1)),
      };
    default:
      return bin('+-*/^'[rnd(5)], randomAst(rnd, depth - 1), randomAst(rnd, depth - 1));
  }
}

const OPTION_SETS = [
  {},
  { spaces: false },
  { style: 'full' },
  { style: 'full', spaces: false },
];

describe('unparse / prettyPrint: minimal parentheses', () => {
  test('atoms: numbers, variables and calls', () => {
    checkTable([['42', '42'], ['x', 'x'], ['f()', 'f()'], ['sin(x)', 'sin(x)'], ['(x)', 'x'], ['((1))', '1']]);
  });

  test('binary operators get spaces by default and none with spaces: false', () => {
    checkTable([['1+2*3', '1 + 2 * 3'], ['a/b-c', 'a / b - c']]);
    checkTable([['1 + 2 * 3', '1+2*3'], ['a / b - c', 'a/b-c'], ['2 ^ -1', '2^-1'], ['1 - -2', '1--2']], { spaces: false });
  });

  test('redundant parentheses are removed', () => {
    checkTable([
      ['1+(2*3)', '1 + 2 * 3'],
      ['(1*2)+3', '1 * 2 + 3'],
      ['((1+2))', '1 + 2'],
      ['(2^3)*4', '2 ^ 3 * 4'],
      ['((x))^2', 'x ^ 2'],
    ]);
  });

  test('parentheses the grammar needs are kept', () => {
    checkTable([
      ['(1+2)*3', '(1 + 2) * 3'],
      ['2*(3+4)', '2 * (3 + 4)'],
      ['(1+2)^2', '(1 + 2) ^ 2'],
      ['2^(1+1)', '2 ^ (1 + 1)'],
      ['-(1+2)', '-(1 + 2)'],
      ['-(2*3)', '-(2 * 3)'],
      ['(1-2)/(3+4)', '(1 - 2) / (3 + 4)'],
    ]);
  });

  test('left-associative operators: parentheses only on a right operand of equal precedence', () => {
    checkTable([
      ['(1-2)-3', '1 - 2 - 3'],
      ['1-(2-3)', '1 - (2 - 3)'],
      ['1+(2+3)', '1 + (2 + 3)'],
      ['(8/2)*4', '8 / 2 * 4'],
      ['8/(2*4)', '8 / (2 * 4)'],
      ['2*(3*4)', '2 * (3 * 4)'],
      ['(2*3)*4', '2 * 3 * 4'],
    ]);
  });

  test('^ is right-associative: parentheses only on a power as the left operand', () => {
    checkTable([
      ['2^(3^2)', '2 ^ 3 ^ 2'],
      ['2^3^2', '2 ^ 3 ^ 2'],
      ['(2^3)^2', '(2 ^ 3) ^ 2'],
      ['(2^3)^(2^3)', '(2 ^ 3) ^ 2 ^ 3'],
    ]);
  });

  test('unary minus: kept where it binds looser than ^ and dropped where it is redundant', () => {
    checkTable([
      ['-(-x)', '--x'],
      ['-(-(-x))', '---x'],
      ['(-2)^2', '(-2) ^ 2'],
      ['(-x)^2', '(-x) ^ 2'],
      ['-(2^2)', '-2 ^ 2'],
      ['-2^2', '-2 ^ 2'],
      ['2^(-1)', '2 ^ -1'],
      ['2^(-(1+1))', '2 ^ -(1 + 1)'],
      ['(-2)*3', '-2 * 3'],
      ['1-(-2)', '1 - -2'],
      ['2*-3', '2 * -3'],
    ]);
  });

  test('calls: arguments are normalised and never need parentheses', () => {
    checkTable([
      ['f( 1,2 , g(3) )', 'f(1, 2, g(3))'],
      ['max((1+2), 3)', 'max(1 + 2, 3)'],
      ['f (x)', 'f(x)'],
      ['f((1))', 'f(1)'],
    ]);
    checkTable([['max((1+2), 3)', 'max(1+2,3)'], ['f(1, g(2, 3))', 'f(1,g(2,3))']], { spaces: false });
  });

  test('function definitions', () => {
    checkTable([
      ['f(x,y)=x*y', 'f(x, y) = x * y'],
      ['answer()=42', 'answer() = 42'],
      ['g (a) = (a+1)*2', 'g(a) = (a + 1) * 2'],
      ['h(x) = ((x))', 'h(x) = x'],
    ]);
    checkTable([['g (a) = (a+1)*2', 'g(a)=(a+1)*2'], ['f(x, y) = x*y', 'f(x,y)=x*y']], { spaces: false });
  });
});

describe('unparse / prettyPrint: full parentheses', () => {
  test('every operator operand is parenthesised, showing how the expression groups', () => {
    checkTable(
      [
        ['1 + 2 * 3', '1 + (2 * 3)'],
        ['1-2-3', '(1 - 2) - 3'],
        ['2^3^2', '2 ^ (3 ^ 2)'],
        ['-2^2', '-(2 ^ 2)'],
        ['--x', '-(-x)'],
        ['a*b+c*d', '(a * b) + (c * d)'],
        ['(1+2)*3', '(1 + 2) * 3'],
        ['2^-1', '2 ^ (-1)'],
        ['1 - -2', '1 - (-2)'],
      ],
      { style: 'full' },
    );
  });

  test('atoms, a top-level expression, call arguments and definitions are left alone', () => {
    checkTable(
      [
        ['1 + 2', '1 + 2'],
        ['-x', '-x'],
        ['f(1+2*3, -x)', 'f(1 + (2 * 3), -x)'],
        ['f(x)=x+1*2', 'f(x) = x + (1 * 2)'],
        ['x', 'x'],
      ],
      { style: 'full' },
    );
    assert.equal(prettyPrint('1+2*3', { style: 'full', spaces: false }), '1+(2*3)');
  });

  test('minimal never uses more parentheses than full', () => {
    const rnd = makeRandom(7);
    const count = (text) => (text.match(/\(/g) ?? []).length;
    for (let i = 0; i < 300; i++) {
      const ast = randomAst(rnd, 5);
      assert.ok(count(unparse(ast)) <= count(unparse(ast, { style: 'full' })));
    }
  });
});

describe('unparse / prettyPrint: number literals', () => {
  test('literals are kept exactly as written by prettyPrint', () => {
    assert.equal(prettyPrint('0.50 + 1e3 * .5 - 5.'), '0.50 + 1e3 * .5 - 5.');
    assert.equal(prettyPrint('2.5E-2'), '2.5E-2');
  });

  test('an AST without literal text prints the number as JavaScript shows it', () => {
    assert.equal(unparse(parse('0.50 + 1e3 + .5')), '0.5 + 1000 + 0.5');
    assert.equal(unparse(parse('1e21')), '1e+21');
    assert.equal(unparse(parse('1e-7')), '1e-7');
    assert.deepEqual(parse(unparse(parse('1e21'))), parse('1e21'));
    assert.equal(unparse(parse('0.50 + 1', { exact: true })), '0.50 + 1');
  });

  test('a hand-built negative number prints as a negative literal and is parenthesised as an operand of ^', () => {
    assert.equal(unparse(num(-3)), '-3');
    assert.equal(unparse(bin('^', num(-3), num(2))), '(-3) ^ 2');
    assert.equal(unparse(bin('+', num(1), num(-3))), '1 + -3');
  });
});

describe('unparse: round trips and invariants', () => {
  test('parse(unparse(ast)) is the original AST, for every option combination', () => {
    const rnd = makeRandom(2024);
    for (let i = 0; i < 1500; i++) {
      const ast = randomAst(rnd, 6);
      for (const options of OPTION_SETS) {
        const text = unparse(ast, options);
        assert.deepEqual(parse(text), ast, `${text}  (${JSON.stringify(options)})`);
      }
    }
  });

  test('definitions round trip too', () => {
    const rnd = makeRandom(99);
    for (let i = 0; i < 200; i++) {
      const params = ['x', 'y', 'z'].slice(0, rnd(4));
      const ast = { type: 'def', name: 'fn', params, body: randomAst(rnd, 4) };
      for (const options of OPTION_SETS) {
        assert.deepEqual(parse(unparse(ast, options)), ast);
      }
    }
  });

  test('printing is stable: printing the reparsed text gives the same text', () => {
    const rnd = makeRandom(5);
    for (let i = 0; i < 500; i++) {
      const ast = randomAst(rnd, 6);
      for (const options of OPTION_SETS) {
        const once = unparse(ast, options);
        assert.equal(unparse(parse(once), options), once);
      }
    }
  });

  test('the printed expression evaluates to the same result (or the same error)', () => {
    const rnd = makeRandom(31);
    const vars = { x: 2, y: 3, z: 5 };
    const functions = new Map([
      ['f', { params: ['a'], body: parse('a * 2 + 1') }],
      ['g', { params: ['a', 'b'], body: parse('a - b') }],
    ]);
    const outcome = (ast) => {
      try {
        return { value: evaluate(ast, vars, functions) };
      } catch (error) {
        return { error: error.message };
      }
    };
    for (let i = 0; i < 1000; i++) {
      const ast = randomAst(rnd, 5);
      for (const options of OPTION_SETS) {
        assert.deepEqual(outcome(parse(unparse(ast, options))), outcome(ast));
      }
    }
  });

  test('deeply nested input is printed without overflowing the stack', () => {
    assert.equal(prettyPrint('('.repeat(400) + '1' + ')'.repeat(400)), '1');
    const minuses = `${'-'.repeat(400)}x`;
    assert.equal(prettyPrint(minuses), minuses);
    const chain = Array(1000).fill('1').join(' + ');
    assert.equal(prettyPrint(chain), chain);
  });
});

describe('unparse / prettyPrint: errors and exports', () => {
  test('a malformed AST throws TypeError', () => {
    const bad = [
      null,
      undefined,
      '1+2',
      42,
      {},
      { type: 'mystery' },
      num(NaN),
      num(Infinity),
      { type: 'num', value: '3' },
      { type: 'num', value: 1, text: '1+2' },
      { type: 'var', name: '1x' },
      { type: 'var', name: 'a b' },
      { type: 'unary', op: '+', arg: num(1) },
      bin('%', num(1), num(2)),
      bin('+', num(1), null),
      { type: 'call', name: 'f', args: 'x' },
      { type: 'call', name: 'f(', args: [] },
      bin('+', num(1), { type: 'def', name: 'f', params: [], body: num(1) }),
      { type: 'def', name: 'f', params: ['x y'], body: num(1) },
    ];
    for (const ast of bad) {
      assert.throws(() => unparse(ast), TypeError, JSON.stringify(ast));
    }
  });

  test('invalid options throw TypeError', () => {
    assert.throws(() => unparse(num(1), { style: 'weird' }), TypeError);
    assert.throws(() => unparse(num(1), { style: 'FULL' }), TypeError);
    assert.throws(() => unparse(num(1), null), TypeError);
    assert.throws(() => prettyPrint('1', { style: 'weird' }), TypeError);
  });

  test('prettyPrint reports syntax errors with the parser error classes and rejects non-strings', () => {
    assert.throws(() => prettyPrint('1 +'), ParseError);
    assert.throws(() => prettyPrint('(1'), ParseError);
    assert.throws(() => prettyPrint('1 $ 2'), TokenizeError);
    assert.throws(() => prettyPrint('x = 5'), ParseError);
    for (const bad of [undefined, null, 5, [], {}]) {
      assert.throws(() => prettyPrint(bad), TypeError);
    }
  });

  test('unparse and prettyPrint are exported from calc.mjs as functions', () => {
    assert.equal(typeof calc.unparse, 'function');
    assert.equal(typeof calc.prettyPrint, 'function');
  });
});

describe('repl :fmt and :parens (child process)', () => {
  function run(args, ...lines) {
    const result = spawnSync(process.execPath, [REPL, ...args], {
      input: lines.map((l) => `${l}\n`).join(''),
      encoding: 'utf8',
      timeout: 10_000,
    });
    assert.equal(result.error, undefined);
    return { code: result.status, stdout: result.stdout, stderr: result.stderr };
  }

  test(':fmt normalises an expression and :parens shows its grouping', () => {
    const r = run([], ':fmt  ( ( 1+2 ) )*  3', ':fmt 1+(2*3)', ':fmt 2^(3^2)', ':parens 1+2*3', ':parens 2^3^2', ':PARENS -2^2');
    assert.equal(r.stdout, '(1 + 2) * 3\n1 + 2 * 3\n2 ^ 3 ^ 2\n1 + (2 * 3)\n2 ^ (3 ^ 2)\n-(2 ^ 2)\n');
    assert.equal(r.stderr, '');
    assert.equal(r.code, 0);
  });

  test(':fmt keeps number literals and handles definitions, without defining anything', () => {
    const r = run([], ':fmt 0.50*  2', ':fmt f(x)=x*2', 'f(1)', ':funcs');
    assert.equal(r.stdout, '0.50 * 2\nf(x) = x * 2\n(no functions)\n');
    assert.match(r.stderr, /Undefined function 'f'/);
  });

  test(':fmt and :parens do not evaluate: no errors, no ans, no history', () => {
    const r = run([], ':fmt 1/0', ':parens undefined_name + 1', ':vars', ':history');
    assert.equal(r.stdout, '1 / 0\nundefined_name + 1\n(no variables)\n(no history)\n');
    assert.equal(r.stderr, '');
  });

  test('a missing or invalid argument is an error on stderr and the session continues', () => {
    const r = run([], ':fmt', ':parens', ':fmt 1 +', ':fmt 1 $ 2', ':fmt (1', '2 + 2');
    assert.equal(r.stdout, '4\n');
    const errors = r.stderr.trim().split('\n');
    assert.equal(errors.length, 5);
    assert.match(errors[0], /Usage: :fmt <expression>/);
    assert.match(errors[1], /Usage: :parens <expression>/);
    assert.match(errors[2], /end of input/);
    assert.match(errors[3], /Unexpected character '\$'/);
    assert.match(errors[4], /Missing '\)'/);
  });

  test(':help documents the commands and --exact does not change :fmt', () => {
    const help = run([], ':help').stdout;
    assert.ok(help.includes(':fmt') && help.includes(':parens'));
    const r = run(['--exact'], ':fmt 0.50 + 1/3', ':parens 1/2/2', '1/2 + 1/3');
    assert.equal(r.stdout, '0.50 + 1 / 3\n(1 / 2) / 2\n5/6 ≈ 0.833333333333\n');
  });
});
