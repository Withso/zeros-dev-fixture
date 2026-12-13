import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parse, format, formatSource, calculate, CalcSyntaxError } from './calc.mjs';

const fmt = (src, options) => format(parse(src), options);
const num = (value) => ({ type: 'num', value });
const v = (name) => ({ type: 'var', name });
const bin = (op, left, right) => ({ type: 'binary', op, left, right });
const neg = (operand) => ({ type: 'unary', op: '-', operand });
const call = (name, ...args) => ({ type: 'call', name, args });

test('format: numbers and variables', () => {
  assert.equal(fmt('42'), '42');
  assert.equal(fmt('3.25'), '3.25');
  assert.equal(fmt('x'), 'x');
  assert.equal(fmt('_under_score9'), '_under_score9');
});

test('format: binary operators get single spaces', () => {
  assert.equal(fmt('1+2'), '1 + 2');
  assert.equal(fmt('1-2'), '1 - 2');
  assert.equal(fmt('1*2'), '1 * 2');
  assert.equal(fmt('1/2'), '1 / 2');
  assert.equal(fmt('1^2'), '1 ^ 2');
});

test('format: compact mode drops the spaces', () => {
  assert.equal(fmt('1 + 2 * x', { compact: true }), '1+2*x');
  assert.equal(fmt('max(1, 2)', { compact: true }), 'max(1,2)');
  assert.equal(fmt('f(x, y) = x - y', { compact: true }), 'f(x,y)=x-y');
});

test('format: no parentheses where precedence already groups', () => {
  assert.equal(fmt('1 + 2 * 3'), '1 + 2 * 3');
  assert.equal(fmt('(1 * 2) + 3'), '1 * 2 + 3');
  assert.equal(fmt('1 + (2 * 3)'), '1 + 2 * 3');
  assert.equal(fmt('(2 ^ 3) * 4'), '2 ^ 3 * 4');
  assert.equal(fmt('1 - (2 / 4)'), '1 - 2 / 4');
});

test('format: parentheses where precedence would regroup', () => {
  assert.equal(fmt('(1 + 2) * 3'), '(1 + 2) * 3');
  assert.equal(fmt('2 * (3 + 4)'), '2 * (3 + 4)');
  assert.equal(fmt('(1 - 2) / (3 + 4)'), '(1 - 2) / (3 + 4)');
  assert.equal(fmt('2 ^ (3 + 1)'), '2 ^ (3 + 1)');
  assert.equal(fmt('(1 + 2) ^ 2'), '(1 + 2) ^ 2');
});

test('format: left-associative operators keep parentheses only on the right', () => {
  assert.equal(fmt('(a - b) - c'), 'a - b - c');
  assert.equal(fmt('a - (b - c)'), 'a - (b - c)');
  assert.equal(fmt('(a / b) / c'), 'a / b / c');
  assert.equal(fmt('a / (b / c)'), 'a / (b / c)');
  assert.equal(fmt('a + (b + c)'), 'a + (b + c)'); // different AST, so the parentheses stay
  assert.equal(fmt('a * (b * c)'), 'a * (b * c)');
});

test('format: ^ is right-associative', () => {
  assert.equal(fmt('2 ^ 3 ^ 2'), '2 ^ 3 ^ 2');
  assert.equal(fmt('2 ^ (3 ^ 2)'), '2 ^ 3 ^ 2');
  assert.equal(fmt('(2 ^ 3) ^ 2'), '(2 ^ 3) ^ 2');
});

test('format: unary minus and plus', () => {
  assert.equal(fmt('-x'), '-x');
  assert.equal(fmt('+x'), '+x');
  assert.equal(fmt('-2 ^ 2'), '-2 ^ 2'); // -(2 ^ 2)
  assert.equal(fmt('(-2) ^ 2'), '(-2) ^ 2');
  assert.equal(fmt('-(2 ^ 2)'), '-2 ^ 2');
});

test('format: unary operators around other operators', () => {
  assert.equal(fmt('-2 * 3'), '-2 * 3');
  assert.equal(fmt('2 * -3'), '2 * -3');
  assert.equal(fmt('1 - -2'), '1 - -2');
  assert.equal(fmt('-(a + b)'), '-(a + b)');
  assert.equal(fmt('-(a * b)'), '-(a * b)');
  assert.equal(fmt('2 ^ -1'), '2 ^ -1');
  assert.equal(fmt('2 ^ -(1 + 1)'), '2 ^ -(1 + 1)');
});

test('format: stacked signs', () => {
  assert.equal(fmt('--x'), '--x');
  assert.equal(fmt('-(-x)'), '--x');
  assert.equal(fmt('-+x'), '-+x');
});

test('format: function calls', () => {
  assert.equal(fmt('f()'), 'f()');
  assert.equal(fmt('sin(x)'), 'sin(x)');
  assert.equal(fmt('max(1,2,3)'), 'max(1, 2, 3)');
  assert.equal(fmt('max(1+2, -x, min(3,4))'), 'max(1 + 2, -x, min(3, 4))');
  assert.equal(fmt('2 * sqrt(x) ^ 2'), '2 * sqrt(x) ^ 2');
  assert.equal(fmt('(max(1, 2))'), 'max(1, 2)');
});

test('format: function definitions', () => {
  assert.equal(fmt('f(x)=x*2'), 'f(x) = x * 2');
  assert.equal(fmt('add(a,b) = (a+b)'), 'add(a, b) = a + b');
  assert.equal(fmt('one()=1'), 'one() = 1');
  assert.equal(fmt('g(x) = f(x) ^ 2'), 'g(x) = f(x) ^ 2');
});

test('format: redundant parentheses and odd spacing are normalised away', () => {
  assert.equal(fmt('((1 + 2))'), '1 + 2');
  assert.equal(fmt('( ( x ) )'), 'x');
  assert.equal(formatSource('  1+   2*x \n'), '1 + 2 * x');
  assert.equal(formatSource('f( x ,y )=( x* y )'), 'f(x, y) = x * y');
});

test('format: formatSource keeps the literal text of numbers, format of a plain AST uses the value', () => {
  assert.equal(formatSource('1.50 + 2e3 + .5'), '1.50 + 2e3 + .5');
  assert.equal(fmt('1.50 + 2e3 + .5'), '1.5 + 2000 + 0.5');
  assert.equal(format(num(1e21)), '1e+21');
  assert.deepEqual(parse(format(num(1e21))), num(1e21));
});

test('format: hand-built ASTs are accepted', () => {
  assert.equal(format(bin('*', bin('+', num(1), v('x')), neg(call('f', num(2))))), '(1 + x) * -f(2)');
});

test('format: is idempotent', () => {
  const corpus = ['1+2*3', '-(a+b)^2', '2^-x^2', 'f(x)=max(x, -x)/2', '(a-b)-(c-d)', '--x*+y', '1e3/(2-x)'];
  for (const src of corpus) {
    const once = formatSource(src);
    assert.equal(formatSource(once), once, src);
  }
});

test('format: output parses back to the identical AST for tricky expressions', () => {
  const corpus = [
    '1 - (2 - 3)', '1 - 2 - 3', '(1 + 2) * (3 - 4) / 5', '2 ^ 3 ^ 4', '(2 ^ 3) ^ 4', '-2 ^ -2',
    '(-2) ^ (-2)', '-(2 ^ 2) ^ 2', '(-(2 ^ 2)) ^ 2', '- - 3', '2 * -3 ^ 2', '(2 * -3) ^ 2',
    'f(g(1, h(2)), -3) ^ 2', 'a / (b * c) / d', 'a / b * c', 'a - (b + c) * -d', '-(-(-x))',
    '(a + b) ^ (c - d) ^ e', '2 ^ (3 * 4)', '(2 ^ 3) * 4', 'f(x, y) = (x - y) ^ 2 / -y',
  ];
  for (const src of corpus) {
    const ast = parse(src);
    assert.deepEqual(parse(format(ast)), ast, `${src} -> ${format(ast)}`);
    assert.deepEqual(parse(format(ast, { compact: true })), ast, `${src} (compact)`);
  }
});

test('format: random ASTs survive a format/parse round trip', () => {
  let seed = 12345;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  const pick = (items) => items[Math.floor(rand() * items.length)];
  const gen = (depth) => {
    const r = rand();
    if (depth === 0 || r < 0.2) return pick([num(1), num(2.5), num(10), v('x'), v('y')]);
    if (r < 0.4) return { type: 'unary', op: pick(['-', '+']), operand: gen(depth - 1) };
    if (r < 0.5) return call(pick(['f', 'max', 'min']), ...Array.from({ length: Math.floor(rand() * 4) }, () => gen(depth - 1)));
    return bin(pick(['+', '-', '*', '/', '^']), gen(depth - 1), gen(depth - 1));
  };
  for (let i = 0; i < 1000; i++) {
    const ast = gen(5);
    const text = format(ast);
    assert.deepEqual(parse(text), ast, text);
    assert.equal(format(parse(text)), text, text);
  }
});

test('format: formatting preserves the value of an expression', () => {
  const vars = { x: 2, y: 3 };
  const corpus = [
    '1 + 2 * 3 - 4 / 8', '(1 + 2) * (3 - 4)', '2 ^ 3 ^ 2', '-x ^ 2 + y', '(-x) ^ 2 * -y', '2 * -x ^ -1',
    'max(x, y) - min(x, y) / 2', 'sqrt((x + y) * (x - y) + 9)', '-(-(x - y)) ^ 2', '10 - (4 - (3 - 1))',
  ];
  for (const src of corpus) {
    assert.equal(calculate(formatSource(src), vars), calculate(src, vars), src);
    assert.equal(calculate(formatSource(src, { compact: true }), vars), calculate(src, vars), src);
  }
});

test('format: rejects things that are not AST nodes', () => {
  assert.throws(() => format(null), TypeError);
  assert.throws(() => format({ type: 'bogus' }), /type "bogus"/);
  assert.throws(() => format(bin('%', num(1), num(2))), /unknown operator "%"/);
  assert.throws(() => format(bin('+', num(1), { type: 'nope' })), TypeError);
  assert.throws(() => formatSource('1 +'), CalcSyntaxError);
});

// ------------------------------------------------------------------ REPL :fmt

const REPL = fileURLToPath(new URL('./repl.mjs', import.meta.url));

test('REPL :fmt prints the normalised form, or an error', () => {
  const lines = [':fmt (1+2)*3', ':fmt   2*( (x) )  ^2', ':fmt f(x,y)=((x))+y', ':fmt 1.50*2', ':fmt', ':fmt 1 +', ':history'];
  const r = spawnSync(process.execPath, [REPL], { input: `${lines.join('\n')}\n`, encoding: 'utf8', timeout: 10_000 });
  assert.equal(r.status, 0);
  assert.deepEqual(r.stdout.split('\n').filter(Boolean), [
    '(1 + 2) * 3',
    '2 * x ^ 2',
    'f(x, y) = x + y',
    '1.50 * 2',
    '(no history)',
  ]);
  const err = r.stderr.split('\n').filter(Boolean);
  assert.equal(err.length, 2);
  assert.match(err[0], /usage: :fmt <expression>/);
  assert.match(err[1], /^error: .*end of input/);
});
