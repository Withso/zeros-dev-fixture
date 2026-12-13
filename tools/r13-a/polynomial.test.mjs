import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Polynomial, expand, Fraction, CalcError, calc } from './calc.mjs';
import { MAX_POWER } from './polynomial.mjs';

const P = (text) => Polynomial.parse(text);
const F = (text) => Fraction.parse(text);
const coefficients = (p) => p.coefficients.map(String);

// Small seeded generator so the property tests are reproducible.
function rng(seed) {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
}
function randomPoly(next, maxDegree = 4, maxCoeff = 6) {
  const degree = Math.floor(next() * (maxDegree + 1));
  return new Polynomial(Array.from({ length: degree + 1 }, () => BigInt(Math.floor(next() * (2 * maxCoeff + 1)) - maxCoeff)));
}

test('constructor trims trailing zeros, accepts mixed inputs and exposes the degree', () => {
  const p = new Polynomial([1, '1/2', 0n, 0]);
  assert.deepEqual(coefficients(p), ['1', '1/2']);
  assert.equal(p.degree, 1);
  assert.equal(new Polynomial([]).degree, -Infinity);
  assert.equal(new Polynomial([0, 0]).isZero(), true);
  assert.equal(p.coefficient(5).isZero(), true);
  assert.throws(() => new Polynomial('x'), TypeError);
  assert.throws(() => p.coefficients.push(F('1')), TypeError); // frozen
});

test('parse expands products, powers and unary minus exactly', () => {
  assert.equal(expand('(x + 1)^3'), 'x ^ 3 + 3 * x ^ 2 + 3 * x + 1');
  assert.equal(expand('(x - 1) * (x + 1)'), 'x ^ 2 - 1');
  assert.equal(expand('-(x - 2)^2'), '-x ^ 2 + 4 * x - 4');
  assert.equal(expand('0.1 * x + 0.2 * x'), '3 * x / 10');
  assert.equal(expand('(x + 1)^2 - x^2 - 2*x'), '1');
  assert.equal(expand('x - x'), '0');
});

test('parse supports division by a constant, other variables and a custom indeterminate', () => {
  assert.equal(expand('(x^2 + 2*x + 1) / 4'), 'x ^ 2 / 4 + x / 2 + 1 / 4');
  assert.equal(expand('(t + 1)^2', 't'), 't ^ 2 + 2 * t + 1');
  assert.equal(expand('(x + a)^2', 'x', { a: 3 }), 'x ^ 2 + 6 * x + 9');
  assert.equal(expand('a * x', 'x', { a: F('1/3') }), 'x / 3');
});

test('parse rejects non-polynomial input with CalcError', () => {
  assert.throws(() => P('y + 1'), (e) => e instanceof CalcError && /Unknown variable "y"/.test(e.message));
  assert.throws(() => P('sin(x)'), /Cannot expand a call to "sin"/);
  assert.throws(() => P('1 / x'), /Cannot divide by a polynomial/);
  assert.throws(() => P('x / 0'), /Division by zero/);
  assert.throws(() => P('x ^ -1'), /non-negative integer/);
  assert.throws(() => P('x ^ 0.5'), /non-negative integer/);
  assert.throws(() => P('x ^ x'), /non-negative integer/);
  assert.throws(() => P(`x ^ ${MAX_POWER + 1}`), /too large/);
  assert.throws(() => P('(x ^ 1000) ^ 11'), /degree 11000 is too large/);
  assert.throws(() => P('(x +'), CalcError);
  assert.throws(() => Polynomial.parse(5), TypeError);
  assert.throws(() => Polynomial.parse('x', '1x'), TypeError);
});

test('large integer coefficients stay exact', () => {
  const p = P('(x + 12345678901234567890)^2');
  assert.equal(p.coefficient(0).toString(), '152415787532388367501905199875019052100');
  assert.equal(p.coefficient(1).toString(), '24691357802469135780');
});

test('add, sub, neg and scale', () => {
  const a = P('x^2 + 1');
  const b = P('x^2 - 3*x');
  assert.equal(a.add(b).toString(), '2 * x ^ 2 - 3 * x + 1');
  assert.equal(a.sub(a).isZero(), true);
  assert.equal(a.sub(b).toString(), '3 * x + 1');
  assert.equal(a.neg().toString(), '-x ^ 2 - 1');
  assert.equal(a.scale('1/2').toString(), 'x ^ 2 / 2 + 1 / 2');
  assert.equal(a.scale(0).isZero(), true);
});

test('mul, pow and the zero polynomial', () => {
  assert.equal(P('x + 1').mul(P('x - 1')).toString(), 'x ^ 2 - 1');
  assert.equal(P('x').pow(0).toString(), '1');
  assert.equal(P('x + 1').pow(5).toString(), 'x ^ 5 + 5 * x ^ 4 + 10 * x ^ 3 + 10 * x ^ 2 + 5 * x + 1');
  assert.equal(P('x + 1').mul(new Polynomial([])).isZero(), true);
  assert.throws(() => P('x').pow(-1), RangeError);
  assert.throws(() => P('x').pow(1.5), RangeError);
});

test('divmod satisfies dividend = quotient * divisor + remainder', () => {
  const { quotient, remainder } = P('x^3 - 2*x^2 - 4').divmod(P('x - 3'));
  assert.equal(quotient.toString(), 'x ^ 2 + x + 3');
  assert.equal(remainder.toString(), '5');
  const exact = P('x^4 - 1').divmod(P('x^2 + 1'));
  assert.equal(exact.quotient.toString(), 'x ^ 2 - 1');
  assert.equal(exact.remainder.isZero(), true);
  const small = P('x + 1').divmod(P('x^2'));
  assert.equal(small.quotient.isZero(), true);
  assert.equal(small.remainder.toString(), 'x + 1');
  assert.throws(() => P('x').divmod(new Polynomial([])), RangeError);
});

test('evaluate is exact (Horner) and accepts fractions', () => {
  const p = P('2*x^3 - 3*x^2 - 3*x + 2');
  assert.equal(p.evaluate(2).toString(), '0');
  assert.equal(p.evaluate('1/2').toString(), '0');
  assert.equal(p.evaluate(3).toString(), '20');
  assert.equal(P('x^2 / 3').evaluate('1/2').toString(), '1/12');
  assert.equal(new Polynomial([]).evaluate(7).toString(), '0');
});

test('compose substitutes one polynomial into another', () => {
  const f = P('x^2 + 1');
  assert.equal(f.compose(P('x + 1')).toString(), 'x ^ 2 + 2 * x + 2');
  assert.equal(f.compose(new Polynomial([3])).toString(), '10');
  assert.equal(P('x').compose(f).equals(f), true);
});

test('derivative and integral are inverse operations up to the constant', () => {
  const p = P('4*x^3 + 3*x^2 - x + 7');
  assert.equal(p.derivative().toString(), '12 * x ^ 2 + 6 * x - 1');
  assert.equal(P('3*x^2 + 2*x').integral().toString(), 'x ^ 3 + x ^ 2');
  assert.equal(p.integral().derivative().equals(p), true);
  assert.equal(P('5').derivative().isZero(), true);
  assert.equal(P('x').integral().toString(), 'x ^ 2 / 2');
});

test('gcd is monic and content/primitive split off the rational scale', () => {
  assert.equal(P('x^2 - 1').gcd(P('x^2 + 2*x + 1')).toString(), 'x + 1');
  assert.equal(P('x^2 + 1').gcd(P('x - 1')).toString(), '1');
  assert.equal(new Polynomial([]).gcd(new Polynomial([])).isZero(), true);
  assert.equal(P('6*x + 4').content().toString(), '2');
  assert.equal(P('x / 2 + 1 / 3').content().toString(), '1/6');
  assert.equal(P('x / 2 + 1 / 3').primitive().toString(), '3 * x + 2');
  assert.equal(P('(x - 1)^3 * (x + 2)').squareFree().toString(), 'x ^ 2 + x - 2');
});

test('fromRoots builds the monic polynomial with those roots', () => {
  assert.equal(Polynomial.fromRoots([1, 2, 3]).toString(), 'x ^ 3 - 6 * x ^ 2 + 11 * x - 6');
  assert.equal(Polynomial.fromRoots(['1/2', '1/2']).toString(), 'x ^ 2 - x + 1 / 4');
  assert.equal(Polynomial.fromRoots([]).toString(), '1');
  assert.throws(() => Polynomial.fromRoots(3), TypeError);
});

test('rationalRoots finds roots with multiplicity, including zero and fractions', () => {
  const show = (p) => p.rationalRoots().map(({ root, multiplicity }) => `${root}^${multiplicity}`);
  assert.deepEqual(show(P('2*x^3 - 3*x^2 - 3*x + 2')), ['-1^1', '1/2^1', '2^1']);
  assert.deepEqual(show(P('x^3 * (x - 1)^2 * (3*x + 2)')), ['-2/3^1', '0^3', '1^2']);
  assert.deepEqual(show(P('x^2 - 2')), []);
  assert.deepEqual(show(P('x^2 + 1')), []);
  assert.deepEqual(show(P('7')), []);
  assert.deepEqual(show(P('x / 2 - 1 / 3')), ['2/3^1']);
  assert.throws(() => new Polynomial([]).rationalRoots(), RangeError);
});

test('factorLinear splits off the content, the rational roots and a monic remainder', () => {
  const { content, factors, rest } = P('6*(x - 1)^2 * (x^2 + 1)').factorLinear();
  assert.equal(content.toString(), '6');
  assert.deepEqual(factors.map((f) => [String(f.root), f.multiplicity]), [['1', 2]]);
  assert.equal(rest.toString(), 'x ^ 2 + 1');
  assert.equal(P('x^2 - 2').factorLinear().factors.length, 0);
  assert.equal(P('(x - 1) * (x - 2)').factorLinear().rest.toString(), '1');
});

test('factorString prints integer linear factors and parses back to the same polynomial', () => {
  assert.equal(P('2*x^3 - 3*x^2 - 3*x + 2').factorString(), '(x + 1) * (2 * x - 1) * (x - 2)');
  assert.equal(P('x^4 - 1').factorString(), '(x + 1) * (x - 1) * (x ^ 2 + 1)');
  assert.equal(P('3*x^2 - 3').factorString(), '3 * (x + 1) * (x - 1)');
  assert.equal(P('x^2 * (x - 1)').factorString(), 'x ^ 2 * (x - 1)');
  assert.equal(P('-(x + 1)').factorString(), '-(x + 1)');
  assert.equal(P('x^2 - 2').factorString(), 'x ^ 2 - 2');
  assert.equal(P('(x - 1)^2 * (2*x + 1) * (x^2 + 1) / 3').factorString(), '(1 / 3) * (2 * x + 1) * (x - 1) ^ 2 * (x ^ 2 + 1)');
  assert.equal(P('5').factorString(), '5');
  assert.equal(new Polynomial([]).factorString(), '0');
  assert.equal(Polynomial.parse('t^2 - 1', 't').factorString('t'), '(t + 1) * (t - 1)');
});

test('toString and toAst round-trip, and toAst evaluates like the polynomial', () => {
  const p = P('x^2 / 4 + x / 2 - 3 / 7');
  assert.equal(p.toString(), 'x ^ 2 / 4 + x / 2 - 3 / 7');
  assert.equal(Polynomial.parse(p.toString()).equals(p), true);
  assert.equal(calc('x^2 + 2*x + 1', { x: 3 }), 16);
  assert.equal(new Polynomial([]).toString(), '0');
  assert.equal(P('-x').toString(), '-x');
  assert.equal(P('x^2 - x + 1').toString('z'), 'z ^ 2 - z + 1');
  const ast = P('x^2 + 2*x + 1').toAst();
  assert.equal(ast.type, 'binary');
});

test('property: parse(toString(p)) equals p and parse(factorString(p)) equals p', () => {
  const next = rng(42);
  for (let i = 0; i < 60; i++) {
    const p = randomPoly(next);
    assert.equal(Polynomial.parse(p.toString()).equals(p), true, p.toString());
    assert.equal(Polynomial.parse(p.factorString()).equals(p), true, `${p.toString()} => ${p.factorString()}`);
  }
});

test('property: ring laws, division identity and evaluation homomorphism', () => {
  const next = rng(7);
  for (let i = 0; i < 40; i++) {
    const a = randomPoly(next);
    const b = randomPoly(next);
    const c = randomPoly(next);
    assert.equal(a.mul(b.add(c)).equals(a.mul(b).add(a.mul(c))), true);
    assert.equal(a.mul(b).equals(b.mul(a)), true);
    const x = F(`${Math.floor(next() * 11) - 5}/${Math.floor(next() * 4) + 1}`);
    assert.equal(a.mul(b).evaluate(x).equals(a.evaluate(x).mul(b.evaluate(x))), true);
    assert.equal(a.compose(b).evaluate(x).equals(a.evaluate(b.evaluate(x))), true);
    assert.equal(a.mul(b).derivative().equals(a.derivative().mul(b).add(a.mul(b.derivative()))), true);
    if (!b.isZero()) {
      const { quotient, remainder } = a.divmod(b);
      assert.equal(quotient.mul(b).add(remainder).equals(a), true);
      assert.equal(remainder.degree < b.degree, true);
      assert.equal(a.mul(b).divmod(b).quotient.equals(a), true);
      const g = a.gcd(b);
      if (!g.isZero()) {
        assert.equal(a.divmod(g).remainder.isZero(), true);
        assert.equal(b.divmod(g).remainder.isZero(), true);
      }
    }
  }
});

test('property: rationalRoots recovers the roots of a polynomial built from random rationals', () => {
  const next = rng(99);
  for (let i = 0; i < 25; i++) {
    const roots = Array.from({ length: 1 + Math.floor(next() * 4) }, () => F(`${Math.floor(next() * 9) - 4}/${Math.floor(next() * 3) + 1}`));
    const p = Polynomial.fromRoots(roots).scale(Math.floor(next() * 5) + 1);
    const found = p.rationalRoots().flatMap(({ root, multiplicity }) => Array(multiplicity).fill(root));
    const expected = roots.slice().sort((a, b) => a.compare(b));
    assert.deepEqual(found.map(String), expected.map(String));
    assert.equal(p.factorLinear().rest.toString(), '1');
  }
});

const REPL = fileURLToPath(new URL('./repl.mjs', import.meta.url));
function repl(lines, args = []) {
  const run = spawnSync(process.execPath, [REPL, ...args], { input: `${lines.join('\n')}\n`, encoding: 'utf8' });
  return { out: run.stdout.trim().split('\n'), err: run.stderr.trim().split('\n').filter(Boolean) };
}

test('REPL :expand expands expressions and uses variables and --wrt', () => {
  const { out, err } = repl([':expand (x + 1)^3', 'a = 2', ':expand (x + a)^2', ':expand (t - 1)^2 ; wrt t']);
  assert.deepEqual(out, ['x ^ 3 + 3 * x ^ 2 + 3 * x + 1', 'a = 2', 'x ^ 2 + 4 * x + 4', 't ^ 2 - 2 * t + 1']);
  assert.deepEqual(err, []);
});

test('REPL :roots prints the factored form, roots with multiplicity and the leftover factor', () => {
  const { out } = repl([':roots 2*x^3 - 3*x^2 - 3*x + 2', ':roots (x - 1)^2 * (x^2 + 1)', ':roots x^2 = 2', ':roots x^2 = 4']);
  assert.deepEqual(out, [
    '(x + 1) * (2 * x - 1) * (x - 2)',
    'roots: -1, 1/2, 2',
    '(x - 1) ^ 2 * (x ^ 2 + 1)',
    'roots: 1 (multiplicity 2)',
    'remaining factor without rational roots: x ^ 2 + 1',
    'x ^ 2 - 2',
    'no rational roots',
    'remaining factor without rational roots: x ^ 2 - 2',
    '(x + 2) * (x - 2)',
    'roots: -2, 2',
  ]);
});

test('REPL :expand and :roots report errors and keep going; --exact fractions work as variables', () => {
  const { out, err } = repl([':roots 0', ':expand sin(x)', ':expand 1/x', ':expand x = 1', ':roots x = 1 = 2', ':expand 2 + 2'], []);
  assert.equal(err.length, 5);
  assert.match(err[0], /zero polynomial has every number as a root/);
  assert.match(err[1], /Cannot expand a call to "sin"/);
  assert.match(err[2], /Cannot divide by a polynomial/);
  assert.match(err[3], /takes an expression, not an equation/);
  assert.match(err[4], /at most one "="/);
  assert.deepEqual(out, ['4']);
  const exact = repl(['h = 1/2', ':expand (x + h)^2'], ['--exact']);
  assert.deepEqual(exact.out, ['h = 1/2', 'x ^ 2 + x + 1 / 4']);
});
