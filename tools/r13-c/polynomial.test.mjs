import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Polynomial, PolynomialError, Fraction, CalcSyntaxError } from './calc.mjs';

const P = (text) => Polynomial.parse(text);
const str = (p) => p.toString();

// Deterministic pseudo-random small polynomials (degree 0..3, integer and fractional coefficients).
function randomPolys(count, seed) {
  let state = seed;
  const next = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
  const choices = [-3, -2, -1, 0, 1, 2, 3, '1/2', '-1/3'];
  return Array.from({ length: count }, () => {
    const len = 1 + Math.floor(next() * 4);
    return new Polynomial(Array.from({ length: len }, () => choices[Math.floor(next() * choices.length)]));
  });
}

// --------------------------------------------------------------- construction

test('constructor trims trailing zeros and reports the degree', () => {
  const p = new Polynomial([1, 0, -1, 0, 0]);
  assert.equal(p.degree, 2);
  assert.equal(str(p), '-x^2 + 1');
  assert.equal(p.leading.toString(), '-1');
  assert.equal(p.coefficient(0).toString(), '1');
  assert.equal(p.coefficient(7).toString(), '0');
  assert.equal(new Polynomial().degree, -1);
  assert.ok(new Polynomial([0, 0]).isZero);
});

test('Polynomial.from accepts arrays, constants and polynomials', () => {
  assert.equal(str(Polynomial.from([1, 2, 3])), '3*x^2 + 2*x + 1');
  assert.equal(str(Polynomial.from(5)), '5');
  assert.equal(str(Polynomial.from('1/2')), '1/2');
  const p = P('x + 1');
  assert.equal(Polynomial.from(p), p);
  assert.equal(str(Polynomial.from('(x - 1)^2')), 'x^2 - 2*x + 1'); // text is parsed as an expression
  assert.equal(str(P('x^2 - 1').divmod('x - 1').quotient), 'x + 1');
  assert.equal(str(P('x').add('1/2')), 'x + 1/2');
});

test('constructor validates its input', () => {
  assert.throws(() => new Polynomial('abc'), TypeError);
  assert.throws(() => new Polynomial(['abc']), SyntaxError);
  assert.throws(() => new Polynomial([NaN]), RangeError);
  assert.throws(() => new Polynomial([...Array(2001).fill(0), 1]), /degree must be at most 2000/);
});

test('Polynomial.fromRoots builds the monic polynomial', () => {
  assert.equal(str(Polynomial.fromRoots([1, 2])), 'x^2 - 3*x + 2');
  assert.equal(str(Polynomial.fromRoots(['1/2', -1])), 'x^2 + (1/2)*x - 1/2');
  assert.equal(str(Polynomial.fromRoots([])), '1');
  assert.equal(str(Polynomial.fromRoots([0, 0, 0])), 'x^3');
  assert.throws(() => Polynomial.fromRoots(5), TypeError);
});

// -------------------------------------------------------------------- parsing

test('parse expands expressions', () => {
  const cases = {
    '(x+1)^3': 'x^3 + 3*x^2 + 3*x + 1',
    '(x-1)*(x+1)': 'x^2 - 1',
    x: 'x',
    0: '0',
    5: '5',
    '-x': '-x',
    '-x^2 + 1': '-x^2 + 1',
    '(x+1)^2 - x^2 - 2*x - 1': '0',
    '2*x^2 - x/2 + 1/3': '2*x^2 - (1/2)*x + 1/3',
    'x^2*3': '3*x^2',
    '(2*x+4)/2': 'x + 2',
    '0.5*x': '(1/2)*x',
    'x^0': '1',
    '(x+1)^0': '1',
    '1e2*x': '100*x',
    '(x-1)*(x-2)*(x-3)': 'x^3 - 6*x^2 + 11*x - 6',
    '2^10': '1024',
  };
  for (const [src, expected] of Object.entries(cases)) assert.equal(str(P(src)), expected, src);
});

test('parse accepts another variable name', () => {
  assert.equal(str(Polynomial.parse('t^2 + 1', 't')), 'x^2 + 1');
  assert.equal(Polynomial.parse('t^2 + 1', 't').toString('t'), 't^2 + 1');
  assert.throws(() => Polynomial.parse('x + 1', 't'), /Unknown variable "x" \(the polynomial variable is "t"\)/);
});

test('parse rejects things that are not polynomials', () => {
  assert.throws(() => P('sin(x)'), (e) => e instanceof PolynomialError && /Function "sin" is not allowed/.test(e.message));
  assert.throws(() => P('x + y'), /Unknown variable "y"/);
  for (const bad of ['x^-1', 'x^0.5', 'x^x', '1/x', 'x/0', 'x/(x+1)', '2^(1/2)']) {
    assert.throws(() => P(bad), PolynomialError, bad);
  }
  assert.throws(() => P('x^1001'), /at most 1000/);
  assert.throws(() => P('f(x) = x'), PolynomialError);
  assert.throws(() => P('1 +'), CalcSyntaxError);
  assert.throws(() => Polynomial.parse(5), TypeError);
  assert.throws(() => Polynomial.parse('x', '1x'), TypeError);
});

// ------------------------------------------------------------------ arithmetic

test('add, sub and neg', () => {
  assert.equal(str(P('x^2 + 1').add(P('x - 1'))), 'x^2 + x');
  assert.equal(str(P('x^2 + 1').sub(P('x^2 + 1'))), '0');
  assert.equal(str(P('x').sub(5)), 'x - 5');
  assert.equal(str(P('x^2 - x').neg()), '-x^2 + x');
  assert.equal(str(new Polynomial().neg()), '0');
});

test('mul', () => {
  assert.equal(str(P('x + 1').mul(P('x - 1'))), 'x^2 - 1');
  assert.equal(str(P('x + 1').mul(0)), '0');
  assert.equal(str(P('x + 1').mul(2)), '2*x + 2');
  assert.equal(P('x^3 + 1').mul(P('x^4 - 1')).degree, 7);
  assert.deepEqual(P('(x+1)^10').toJSON(), ['1', '10', '45', '120', '210', '252', '210', '120', '45', '10', '1']);
});

test('pow', () => {
  assert.equal(str(P('x').pow(5)), 'x^5');
  assert.equal(str(P('x - 1').pow(3)), 'x^3 - 3*x^2 + 3*x - 1');
  assert.equal(str(P('x + 7').pow(0)), '1');
  assert.throws(() => P('x').pow(-1), RangeError);
  assert.throws(() => P('x').pow(1.5), RangeError);
  assert.throws(() => P('x + 1').pow(2001), RangeError);
});

test('divmod gives quotient and remainder', () => {
  const show = (a, b) => {
    const { quotient, remainder } = P(a).divmod(P(b));
    return `${quotient} | ${remainder}`;
  };
  assert.equal(show('x^3 - 1', 'x - 1'), 'x^2 + x + 1 | 0');
  assert.equal(show('x^2 + 1', 'x'), 'x | 1');
  assert.equal(show('1', 'x^2'), '0 | 1');
  assert.equal(show('x^2', '2*x + 1'), '(1/2)*x - 1/4 | 1/4');
  assert.equal(show('0', 'x + 1'), '0 | 0');
  assert.equal(show('x^3 + 2*x', '5'), '(1/5)*x^3 + (2/5)*x | 0');
});

test('divmod by zero is an error; mod returns the remainder', () => {
  assert.throws(() => P('x').divmod(new Polynomial()), /Division by the zero polynomial/);
  assert.equal(str(P('x^2 + 1').mod(P('x - 1'))), '2');
});

test('gcd over the rationals is monic', () => {
  assert.equal(str(P('(x-1)*(x-2)').gcd(P('(x-2)*(x-3)'))), 'x - 2');
  assert.equal(str(P('2*x^2 - 2').gcd(P('x^2 + 2*x + 1'))), 'x + 1');
  assert.equal(str(P('x^2 + 1').gcd(P('x - 1'))), '1');
  assert.equal(str(P('3*x + 6').gcd(0)), 'x + 2');
  assert.equal(str(new Polynomial().gcd(0)), '0');
});

test('evaluate is exact', () => {
  const p = P('x^2 - 3*x + 2');
  assert.equal(p.evaluate(5).toString(), '12');
  assert.equal(p.evaluate('1/2').toString(), '3/4');
  assert.equal(p.evaluate(0.5).toString(), '3/4');
  assert.equal(p.evaluate(1).toString(), '0');
  assert.equal(p.evaluate(new Fraction(2n)).toString(), '0');
  assert.equal(new Polynomial().evaluate(7).toString(), '0');
  assert.equal(P('x^20').evaluate(3).toString(), (3n ** 20n).toString());
});

test('derivative and integral', () => {
  assert.equal(str(P('x^3 + 2*x').derivative()), '3*x^2 + 2');
  assert.equal(str(P('5').derivative()), '0');
  assert.equal(str(P('3*x^2 + 2').integral()), 'x^3 + 2*x');
  assert.equal(str(P('x').integral()), '(1/2)*x^2');
  assert.equal(str(new Polynomial().integral()), '0');
  for (const p of randomPolys(30, 5)) assert.ok(p.integral().derivative().equals(p), str(p));
});

test('compose and monic', () => {
  assert.equal(str(P('x^2 + 1').compose(P('x + 1'))), 'x^2 + 2*x + 2');
  assert.equal(str(P('x^2 + 1').compose(3)), '10');
  assert.equal(str(P('3*x^2 - x').compose(P('x'))), '3*x^2 - x');
  assert.equal(str(P('2*x^2 + 4').monic()), 'x^2 + 2');
  assert.equal(str(new Polynomial().monic()), '0');
});

// --------------------------------------------------------------- roots, factors

const roots = (text) => P(text).rationalRoots().map(({ root, multiplicity }) => `${root}${multiplicity > 1 ? `x${multiplicity}` : ''}`);

test('rationalRoots finds integer and fractional roots with multiplicity', () => {
  assert.deepEqual(roots('(x-1)*(x-2)*(x+3)'), ['-3', '1', '2']);
  assert.deepEqual(roots('(x-1)^2*(x+2)'), ['-2', '1x2']);
  assert.deepEqual(roots('(2*x-1)*(3*x+2)'), ['-2/3', '1/2']);
  assert.deepEqual(roots('(x - 1/2)*(x + 1/3)'), ['-1/3', '1/2']);
  assert.deepEqual(roots('x^4 - 1'), ['-1', '1']);
  assert.deepEqual(roots('x^3'), ['0x3']);
  assert.deepEqual(roots('x^2*(x-4)'), ['0x2', '4']);
  assert.deepEqual(roots('6*x^3 - 7*x^2 + 1'), ['-1/3', '1/2', '1']);
});

test('rationalRoots: none, constants and the zero polynomial', () => {
  assert.deepEqual(roots('x^2 - 2'), []);
  assert.deepEqual(roots('x^2 + 1'), []);
  assert.deepEqual(roots('5'), []);
  assert.throws(() => new Polynomial().rationalRoots(), /every number as a root/);
});

test('every reported root really is a root', () => {
  for (const p of randomPolys(60, 11)) {
    if (p.isZero) continue;
    for (const { root } of p.rationalRoots()) assert.equal(p.evaluate(root).sign, 0, `${p} at ${root}`);
  }
});

test('factor extracts linear factors and a cofactor without rational roots', () => {
  assert.equal(P('x^4 - 1').toFactoredString(), '(x + 1)*(x - 1)*(x^2 + 1)');
  assert.equal(P('3*(x-1)^2*(x^2+1)').toFactoredString(), '3*(x - 1)^2*(x^2 + 1)');
  assert.equal(P('x^3 - 6*x^2 + 11*x - 6').toFactoredString(), '(x - 1)*(x - 2)*(x - 3)');
  assert.equal(P('x^4 + 4').toFactoredString(), 'x^4 + 4'); // (x^2+2x+2)(x^2-2x+2) is not found: no rational roots
  assert.equal(P('x^2*(x-4)').toFactoredString(), '(x)^2*(x - 4)');
});

test('factor: content, sign and trivial cases', () => {
  assert.equal(P('1 - x').toFactoredString(), '-(x - 1)');
  assert.equal(P('(x-1)/2').toFactoredString(), '(1/2)*(x - 1)');
  assert.equal(P('2*x + 4').toFactoredString(), '2*(x + 2)');
  assert.equal(P('x^2 + 1').toFactoredString(), 'x^2 + 1');
  assert.equal(P('7').toFactoredString(), '7');
  assert.equal(P('x').toFactoredString(), 'x'); // a single factor needs no parentheses
  assert.throws(() => new Polynomial().factor(), PolynomialError);
});

test('factor: content times the factors multiplies back to the polynomial', () => {
  for (const p of randomPolys(60, 21)) {
    if (p.isZero) continue;
    const { content, factors } = p.factor();
    const rebuilt = factors.reduce((acc, { poly, multiplicity }) => acc.mul(poly.pow(multiplicity)), new Polynomial([content]));
    assert.ok(rebuilt.equals(p), `${p} -> ${p.toFactoredString()}`);
  }
});

// --------------------------------------------------------------------- output

test('toString is accepted by parse (round trip)', () => {
  for (const p of randomPolys(80, 33)) assert.ok(P(p.toString()).equals(p), str(p));
  assert.equal(str(P('-(1/2)*x^3 + x - 7')), '-(1/2)*x^3 + x - 7');
  assert.equal(P('x^2 - 1').toString('z'), 'z^2 - 1');
});

test('equals, toJSON and immutability', () => {
  assert.ok(P('(x+1)^2').equals(P('x^2 + 2*x + 1')));
  assert.ok(P('x').equals([0, 1]));
  assert.ok(!P('x').equals(P('x + 1')));
  assert.ok(new Polynomial([0]).equals(0));
  assert.equal(JSON.stringify({ p: P('x/2 + 1') }), '{"p":["1","1/2"]}');
  const p = P('x + 1');
  assert.ok(Object.isFrozen(p) && Object.isFrozen(p.coefficients));
  p.add(P('x')); p.mul(P('x')); p.pow(3); p.derivative();
  assert.equal(str(p), 'x + 1');
});

// ------------------------------------------------------------------ properties

test('property: algebraic identities hold exactly', () => {
  const polys = randomPolys(40, 77);
  for (let i = 0; i + 1 < polys.length; i += 2) {
    const [a, b] = [polys[i], polys[i + 1]];
    assert.ok(a.add(b).pow(2).equals(a.pow(2).add(a.mul(b).mul(2)).add(b.pow(2))), '(a+b)^2');
    assert.ok(a.mul(b).derivative().equals(a.derivative().mul(b).add(a.mul(b.derivative()))), 'product rule');
    assert.ok(a.mul(b).evaluate(3).equals(a.evaluate(3).mul(b.evaluate(3))), 'evaluation is multiplicative');
    assert.ok(a.compose(b).evaluate('1/2').equals(a.evaluate(b.evaluate('1/2'))), 'composition');
    if (!b.isZero) {
      const { quotient, remainder } = a.divmod(b);
      assert.ok(quotient.mul(b).add(remainder).equals(a), 'a = q*b + r');
      assert.ok(remainder.degree < b.degree, 'deg r < deg b');
      assert.ok(a.mul(b).divmod(b).remainder.isZero, 'exact division');
      assert.ok(a.mul(b).divmod(b).quotient.equals(a), 'exact quotient');
      const g = a.gcd(b);
      if (!g.isZero) {
        assert.ok(a.mod(g).isZero && b.mod(g).isZero, 'gcd divides both');
        assert.ok(g.leading.equals(1), 'gcd is monic');
      }
    }
  }
});

// ----------------------------------------------------------------------- REPL

const REPL = fileURLToPath(new URL('./repl.mjs', import.meta.url));
const runRepl = (...input) => {
  const r = spawnSync(process.execPath, [REPL], { input: `${input.join('\n')}\n`, encoding: 'utf8', timeout: 10_000 });
  return { code: r.status, out: r.stdout.split('\n').filter(Boolean), err: r.stderr.split('\n').filter(Boolean) };
};

test('REPL :poly runs exact polynomial operations', () => {
  const { code, out, err } = runRepl(
    ':poly expand (x+1)^3',
    ':poly factor x^4 - 1',
    ':poly roots (x-1)*(x-2)*(2*x-1)',
    ':poly roots x^2 - 2',
    ':poly roots x^3',
    ':poly diff x^3 + 2*x',
    ':poly int 3*x^2 + 2',
    ':poly eval x^2 - 3*x + 2 at 5',
    ':poly gcd (x-1)*(x-2); (x-2)*(x-3)',
    ':poly div x^3 - 1; x - 1',
    ':history',
  );
  assert.equal(code, 0);
  assert.deepEqual(err, []);
  assert.deepEqual(out, [
    'x^3 + 3*x^2 + 3*x + 1',
    '(x + 1)*(x - 1)*(x^2 + 1)',
    '1/2, 1, 2',
    '(no rational roots)',
    '0 (x3)',
    '3*x^2 + 2',
    'x^3 + 2*x',
    '12',
    'x - 2',
    'quotient: x^2 + x + 1',
    'remainder: 0',
    '(no history)',
  ]);
});

test('REPL :poly reports usage problems and math errors', () => {
  const { code, out, err } = runRepl(':poly', ':poly foo x', ':poly expand', ':poly expand sin(x)', ':poly expand y', ':poly expand x^-1', ':poly div x', ':poly eval x', ':poly div x; 0', ':poly roots 0');
  assert.equal(code, 0);
  assert.deepEqual(out, []);
  assert.equal(err.length, 10);
  assert.match(err[0], /usage: :poly <op>/);
  assert.match(err[1], /unknown polynomial operation "foo"/);
  assert.match(err[2], /usage: :poly expand <polynomial>/);
  assert.match(err[3], /Function "sin" is not allowed/);
  assert.match(err[4], /Unknown variable "y"/);
  assert.match(err[5], /exponent must be a non-negative integer constant/);
  assert.match(err[6], /"div" needs two polynomials separated by ";"/);
  assert.match(err[7], /usage: :poly eval <polynomial> at <value>/);
  assert.match(err[8], /Division by the zero polynomial/);
  assert.match(err[9], /every number as a root/);
});
