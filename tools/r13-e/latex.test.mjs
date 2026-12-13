import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { latex, toLatex, parse, derivative, calculate, evaluate, CalcError, ParseError, TokenizeError } from './calc.mjs';

const REPL = fileURLToPath(new URL('./repl.mjs', import.meta.url));
const runRepl = (input) => {
  const r = spawnSync(process.execPath, [REPL], { input, encoding: 'utf8', timeout: 10_000 });
  assert.equal(r.error, undefined);
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
};

const check = (cases, options) => {
  for (const [input, expected] of cases) {
    assert.equal(latex(input, options), expected, `latex(${JSON.stringify(input)})`);
  }
};

// Balanced braces and \left/\right pairs, and nothing that should have become LaTeX markup.
function wellFormed(tex) {
  let depth = 0;
  for (const ch of tex.replace(/\\[{}]/g, '')) {
    if (ch === '{') depth++;
    if (ch === '}') depth--;
    if (depth < 0) return false;
  }
  const lefts = (tex.match(/\\left\(/g) ?? []).length;
  const rights = (tex.match(/\\right\)/g) ?? []).length;
  return depth === 0 && lefts === rights && !/[*/]/.test(tex) && !tex.includes('{}');
}

// A tiny reader for the LaTeX subset toLatex emits, so tests can check that the output means
// the same thing as the input: it rewrites the LaTeX back into calculator syntax and evaluates it.
function evalLatex(tex, vars) {
  let s = tex;
  for (let i = 0; i < 100; i++) {
    const before = s;
    s = s.replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, '(($1)/($2))');
    s = s.replace(/\\sqrt\{([^{}]*)\}/g, 'sqrt($1)');
    // \sin^{E}\left(ARG\right) -> (\sin\left(ARG\right))^{E}
    const trig = /\\(sin|cos)\^\{([^{}]*)\}\\left\(/.exec(s);
    if (trig) {
      const argStart = trig.index + trig[0].length;
      let depth = 1;
      let end = argStart;
      while (depth > 0) {
        if (s.startsWith('\\left(', end)) {
          depth++;
          end += 6;
        } else if (s.startsWith('\\right)', end)) {
          depth--;
          end += 7;
        } else {
          end++;
        }
      }
      const arg = s.slice(argStart, end - 7);
      s = `${s.slice(0, trig.index)}((\\${trig[1]}\\left(${arg}\\right)))^{${trig[2]}}${s.slice(end)}`;
    }
    s = s.replace(/(?<!\\(?:sin|cos))\^\{([^{}]*)\}/g, '^($1)');
    if (s === before) break;
  }
  s = s
    .replace(/\\left\(/g, '(')
    .replace(/\\right\)/g, ')')
    .replace(/\\(?:cdot|times)/g, '*')
    .replace(/\\(sin|cos|min|max)/g, '$1');
  s = s.replace(/(\d)\s*([A-Za-z(])/g, '$1*$2'); // implicit multiplication: 2x, 2(x+1), 2sin(x)
  return calculate(s, vars);
}

const VARS = { x: 3, y: 2, z: 5 };

// Expressions over x, y, z (no Greek letters or subscripts) for the well-formedness and meaning checks.
const CORPUS = [
  '42', '3.14', 'x', 'x + y * z', '(1 + 2) * 3', '1 - (2 - 3)', '(1 - 2) - 3', '8 / (4 / 2)', '2 ^ 3 ^ 2', '(2 ^ 3) ^ 2',
  '-2 ^ 2', '(-2) ^ 2', '2 ^ -2', '2 ^ -2 ^ 2', '- -x', '-(x + y)', '-(x * y)', '5 - -2', '2 * -3 ^ 2', 'x / (y * z)',
  '(x + y) ^ (z - 1)', 'min(1, x + 1, 3 * y)', 'max(sqrt(16), min(10, 20)) - 1', '-sin(x) ^ 2', '(sin(x)) ^ 2',
  '2 + 3 * 4 ^ 2 / 8 - 1', '1 + (2 + (3 + (4 + 5)))', 'sin(x)^-1', 'cos(x)^2 + sin(x)^2', 'sin(x)^(1/2)',
  '2 * x * sin(x) + x ^ 2 * cos(x)', '(cos(x) * x - sin(x)) / x ^ 2', 'x / y / z', 'x / (y / z)', 'x * y / z', '-x / y',
  '2 * (x + 1)', '2 * x ^ 2', '2 * sqrt(x)', '0.5 * x', '1000 * x - 2.25 * y', '(x / y) ^ 2', 'x ^ (y + 1)', 'sqrt(x + 1) ^ 2',
];

test('latex prints numbers, using scientific notation for exponent forms', () => {
  check([
    ['42', '42'],
    ['3.14', '3.14'],
    ['.5', '0.5'],
    ['2.5E-2', '0.025'],
    ['1e21', '1 \\times 10^{21}'],
    ['1e-7', '1 \\times 10^{-7}'],
  ]);
});

test('latex names variables: letters, Greek, subscripts and words', () => {
  check([
    ['x', 'x'],
    ['alpha', '\\alpha'],
    ['pi', '\\pi'],
    ['Gamma', '\\Gamma'],
    ['x1', 'x_{1}'],
    ['x_2', 'x_{2}'],
    ['rate', '\\mathrm{rate}'],
    ['my_var', '\\mathrm{my\\_var}'],
    ['_a', '\\mathrm{\\_a}'],
  ]);
});

test('latex prints sums, differences and signs', () => {
  check([
    ['1+2', '1 + 2'],
    ['a-b+c', 'a - b + c'],
    ['-x', '-x'],
    ['+x', '+x'],
    ['-(x+1)', '-\\left(x + 1\\right)'],
    ['-x^2', '-x^{2}'],
    ['--x', '-\\left(-x\\right)'],
    ['5 - -2', '5 - -2'],
  ]);
});

test('latex writes a number before a letter, function or group by juxtaposition', () => {
  check([
    ['2*x', '2x'],
    ['-3*x', '-3x'],
    ['2*x^2', '2x^{2}'],
    ['2*sin(x)', '2\\sin\\left(x\\right)'],
    ['2*sqrt(x)', '2\\sqrt{x}'],
    ['2*pi', '2\\pi'],
    ['2*x1', '2x_{1}'],
    ['2*(x+1)', '2\\left(x + 1\\right)'],
    ['2.5*y', '2.5y'],
  ]);
});

test('latex keeps \\cdot where juxtaposition would be ambiguous', () => {
  check([
    ['2*3', '2 \\cdot 3'],
    ['2*3^2', '2 \\cdot 3^{2}'],
    ['2*-3', '2 \\cdot -3'],
    ['2*(a/b)', '2 \\cdot \\frac{a}{b}'],
    ['x*y', 'x \\cdot y'],
    ['x*2', 'x \\cdot 2'],
    ['2*x*sin(x)', '2x \\cdot \\sin\\left(x\\right)'],
    ['sin(x)*cos(x)', '\\sin\\left(x\\right) \\cdot \\cos\\left(x\\right)'],
    ['(a+b)*(c+d)', '\\left(a + b\\right) \\cdot \\left(c + d\\right)'],
  ]);
});

test('latex prints division as \\frac, nested for chains', () => {
  check([
    ['a/b', '\\frac{a}{b}'],
    ['1/2', '\\frac{1}{2}'],
    ['a/b/c', '\\frac{\\frac{a}{b}}{c}'],
    ['a/(b/c)', '\\frac{a}{\\frac{b}{c}}'],
    ['sin(x)/x', '\\frac{\\sin\\left(x\\right)}{x}'],
  ]);
});

test('latex does not parenthesize the parts of a fraction or the fraction itself', () => {
  check([
    ['(1+2)/(3+4)', '\\frac{1 + 2}{3 + 4}'],
    ['a*b/c', '\\frac{a \\cdot b}{c}'],
    ['a/b*c', '\\frac{a}{b} \\cdot c'],
    ['-(a/b)', '-\\frac{a}{b}'],
    ['1-a/b', '1 - \\frac{a}{b}'],
    ['(cos(x)*x-sin(x))/x^2', '\\frac{\\cos\\left(x\\right) \\cdot x - \\sin\\left(x\\right)}{x^{2}}'],
  ]);
});

test('latex puts exponents in braces and nests right-associative powers', () => {
  check([
    ['x^2', 'x^{2}'],
    ['2^3^2', '2^{3^{2}}'],
    ['x^(y+1)', 'x^{y + 1}'],
    ['2^-x', '2^{-x}'],
    ['x^(1/2)', 'x^{\\frac{1}{2}}'],
    ['2^10', '2^{10}'],
  ]);
});

test('latex parenthesizes a power base unless it is a number, variable or call', () => {
  check([
    ['(2^3)^2', '\\left(2^{3}\\right)^{2}'],
    ['(x+1)^2', '\\left(x + 1\\right)^{2}'],
    ['(-2)^2', '\\left(-2\\right)^{2}'],
    ['(a/b)^2', '\\left(\\frac{a}{b}\\right)^{2}'],
    ['(x*y)^2', '\\left(x \\cdot y\\right)^{2}'],
    ['f(x)^2', 'f\\left(x\\right)^{2}'],
    ['sqrt(x)^2', '\\sqrt{x}^{2}'],
    ['(1e21)^2', '\\left(1 \\times 10^{21}\\right)^{2}'],
  ]);
});

test('latex parenthesizes where grouping matters, mirroring format', () => {
  check([
    ['(1+2)*3', '\\left(1 + 2\\right) \\cdot 3'],
    ['1-(2-3)', '1 - \\left(2 - 3\\right)'],
    ['1-(2+3)', '1 - \\left(2 + 3\\right)'],
    ['(1-2)-3', '1 - 2 - 3'],
    ['2*(3*4)', '2\\left(3 \\cdot 4\\right)'],
    ['(2*3)*4', '2 \\cdot 3 \\cdot 4'],
    ['-(2*3)', '-\\left(2 \\cdot 3\\right)'],
    ['(-2)*3', '-2 \\cdot 3'],
  ]);
});

test('latex prints sqrt, trig, min, max and other functions', () => {
  check([
    ['sin(x)', '\\sin\\left(x\\right)'],
    ['cos(2*x)', '\\cos\\left(2x\\right)'],
    ['sqrt(x+1)', '\\sqrt{x + 1}'],
    ['min(1,2,3)', '\\min\\left(1, 2, 3\\right)'],
    ['max(a,b)', '\\max\\left(a, b\\right)'],
    ['f(x,y)', 'f\\left(x, y\\right)'],
    ['foo(x)', '\\mathrm{foo}\\left(x\\right)'],
    ['f()', 'f\\left(\\right)'],
    ['sqrt(1,2)', '\\mathrm{sqrt}\\left(1, 2\\right)'],
  ]);
});

test('latex writes trig powers as \\sin^{n}, except for a sign exponent', () => {
  check([
    ['sin(x)^2', '\\sin^{2}\\left(x\\right)'],
    ['cos(x)^n', '\\cos^{n}\\left(x\\right)'],
    ['sin(x)^(1/2)', '\\sin^{\\frac{1}{2}}\\left(x\\right)'],
    ['sin(x)^-1', '\\sin\\left(x\\right)^{-1}'],
    ['sin(x,y)^2', '\\sin\\left(x, y\\right)^{2}'],
    ['-sin(x)^2', '-\\sin^{2}\\left(x\\right)'],
  ]);
});

test('latex prints function definitions', () => {
  check([
    ['f(x) = x^2', 'f\\left(x\\right) = x^{2}'],
    ['k() = 7', 'k\\left(\\right) = 7'],
    ['g(a, b) = a*b + 1', 'g\\left(a, b\\right) = a \\cdot b + 1'],
    ['area(r) = pi*r^2', '\\mathrm{area}\\left(r\\right) = \\pi \\cdot r^{2}'],
    ['area(r) = 2*pi*r', '\\mathrm{area}\\left(r\\right) = 2\\pi \\cdot r'],
  ]);
});

test('latex options: plain parentheses and explicit multiplication signs', () => {
  check([
    ['(1+2)*3', '(1 + 2) \\cdot 3'],
    ['sin(x)', '\\sin(x)'],
    ['f(x) = (x+1)^2', 'f(x) = (x + 1)^{2}'],
    ['sin(x)^2', '\\sin^{2}(x)'],
  ], { autoSize: false });
  check([
    ['2*x', '2 \\cdot x'],
    ['2*sin(x)', '2 \\cdot \\sin\\left(x\\right)'],
    ['-3*x', '-3 \\cdot x'],
  ], { implicit: false });
});

test('latex with exact: true keeps literals as written', () => {
  check([['2.50 + 1e3', '2.50 + 1 \\times 10^{3}'], ['0.10 * 1e3', '0.10 \\cdot \\left(1 \\times 10^{3}\\right)']], { exact: true });
  check([['2.50 + 1e3', '2.5 + 1000']]);
});

test('latex parenthesizes scientific notation inside products', () => {
  check([
    ['x * 1e21', 'x \\cdot \\left(1 \\times 10^{21}\\right)'],
    ['1e21 * x', '1 \\times 10^{21} \\cdot x'],
    ['1 - 1e21', '1 - 1 \\times 10^{21}'],
  ]);
});

test('latex of a derivative reads naturally', () => {
  assert.equal(latex(derivative('sin(x)/x')), '\\frac{\\cos\\left(x\\right) \\cdot x - \\sin\\left(x\\right)}{x^{2}}');
  assert.equal(latex(derivative('x^3 + 2*x')), '3x^{2} + 2');
  assert.equal(latex(derivative('sqrt(x)')), '\\frac{1}{2\\sqrt{x}}');
  assert.equal(latex(derivative('cos(2*x)')), '-2\\sin\\left(2x\\right)');
  assert.equal(latex(derivative('x^2 * sin(x)')), '2x \\cdot \\sin\\left(x\\right) + x^{2} \\cdot \\cos\\left(x\\right)');
});

test('latex output is well formed for every corpus expression', () => {
  for (const src of CORPUS) {
    for (const options of [{}, { autoSize: false }, { implicit: false }]) {
      const tex = latex(src, options);
      assert.ok(wellFormed(tex), `${src} -> ${tex}`);
    }
  }
});

test('latex output means the same thing as the input expression', () => {
  for (const src of CORPUS) {
    const expected = calculate(src, VARS);
    const actual = evalLatex(latex(src), VARS);
    assert.ok(Math.abs(actual - expected) <= 1e-9 * (1 + Math.abs(expected)), `${src} -> ${latex(src)}: ${actual} vs ${expected}`);
  }
});

test('random expressions give well-formed LaTeX with the same value', () => {
  let seed = 777;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  const pick = (items) => items[Math.floor(random() * items.length)];
  const generate = (depth) => {
    const kind = depth <= 0 ? Math.floor(random() * 2) : Math.floor(random() * 9);
    switch (kind) {
      case 0:
        return { type: 'num', value: pick([0, 1, 2, 3, 7, 0.5, 2.25, 1000]) };
      case 1:
        return { type: 'var', name: pick(['x', 'y', 'z']) };
      case 2:
      case 3:
        return { type: 'unary', op: pick(['-', '+']), arg: generate(depth - 1) };
      case 4:
        return { type: 'call', name: pick(['sin', 'cos', 'sqrt']), args: [generate(depth - 1)] };
      case 5:
        return { type: 'call', name: pick(['min', 'max']), args: [generate(depth - 1), generate(depth - 1)] };
      default:
        return { type: 'binary', op: pick(['+', '-', '*', '/', '^']), left: generate(depth - 1), right: generate(depth - 1) };
    }
  };
  const vars = { x: 1.3, y: 1.7, z: 0.6 };
  let compared = 0;
  for (let i = 0; i < 400; i++) {
    const tree = generate(4);
    const tex = toLatex(tree);
    assert.ok(wellFormed(tex), tex);
    let expected;
    try {
      expected = evaluate(tree, vars);
    } catch (err) {
      if (err instanceof CalcError) continue; // e.g. division by zero or sqrt of a negative
      throw err;
    }
    if (!Number.isFinite(expected) || Math.abs(expected) > 1e12) continue;
    const actual = evalLatex(tex, vars);
    assert.ok(Math.abs(actual - expected) <= 1e-9 * (1 + Math.abs(expected)), `${tex}: ${actual} vs ${expected}`);
    compared++;
  }
  assert.ok(compared >= 150, `only ${compared} random expressions were comparable`);
});

test('latex reports syntax errors and rejects malformed trees', () => {
  assert.throws(() => latex('1 +'), ParseError);
  assert.throws(() => latex('1 $ 2'), TokenizeError);
  assert.throws(() => latex(5), TypeError);
  for (const bad of [undefined, null, {}, { type: 'nope' }, 'x', 5]) {
    assert.throws(() => toLatex(bad), TypeError);
  }
  assert.throws(() => toLatex({ type: 'binary', op: '%', left: parse('1'), right: parse('2') }), TypeError);
  assert.throws(() => toLatex({ type: 'num', value: NaN }), TypeError);
  assert.throws(() => toLatex({ type: 'num', value: Infinity }), TypeError);
  assert.throws(() => toLatex({ type: 'var', name: 5 }), TypeError);
});

test('repl :latex prints LaTeX without evaluating or changing the session', () => {
  const { stdout, stderr, code } = runRepl(
    ':latex x^2 / (y + 1)\n:latex 2*sin(x)^2\n:latex f(x) = sqrt(x) * pi\n:latex (a+b)*c\nans\n',
  );
  assert.equal(
    stdout,
    '\\frac{x^{2}}{y + 1}\n2\\sin^{2}\\left(x\\right)\nf\\left(x\\right) = \\sqrt{x} \\cdot \\pi\n\\left(a + b\\right) \\cdot c\n',
  );
  assert.equal(stderr, "error: undefined variable 'ans'\n");
  assert.equal(code, 0);
});

test('repl :latex reports usage and syntax errors on stderr and keeps going, and :help lists it', () => {
  const { stdout, stderr, code } = runRepl(':latex\n:latex 1 +\n:latex 1 $ 2\n:latex x=1\n1 + 1\n');
  assert.equal(stdout, '2\n');
  const lines = stderr.trim().split('\n');
  assert.equal(lines.length, 4);
  assert.equal(lines[0], 'error: usage: :latex <expression>');
  assert.match(lines[1], /^error: unexpected end of input/);
  assert.match(lines[2], /^error: unexpected character '\$'/);
  assert.match(lines[3], /^error: unexpected '='/);
  assert.equal(code, 0);
  assert.ok(runRepl(':help\n').stdout.includes(':latex EXPR'));
});
