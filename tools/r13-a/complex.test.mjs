import test from 'node:test';
import assert from 'node:assert/strict';
import { Complex, quadraticRoots, evaluateAt, Polynomial, Fraction } from './calc.mjs';
import { MAX_COMPLEX_EXPONENT } from './complex.mjs';

const Z = (text) => Complex.parse(text);
const str = (z) => z.toString();

function rng(seed) {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
}
const randomComplex = (next) =>
  new Complex(`${Math.floor(next() * 21) - 10}/${Math.floor(next() * 4) + 1}`, `${Math.floor(next() * 21) - 10}/${Math.floor(next() * 4) + 1}`);

test('construction takes exact parts and the value is immutable', () => {
  const z = new Complex('1/2', 0.25);
  assert.equal(String(z.re), '1/2');
  assert.equal(String(z.im), '1/4');
  assert.equal(str(new Complex(3)), '3');
  assert.throws(() => { z.re = Fraction.parse('1'); }, TypeError);
  assert.equal(str(Complex.I), 'i');
  assert.equal(Complex.from(5).equals(new Complex(5, 0)), true);
});

test('parse reads the usual notations exactly', () => {
  assert.equal(str(Z('3+4i')), '3 + 4i');
  assert.equal(str(Z('3 - 4i')), '3 - 4i');
  assert.equal(str(Z('i')), 'i');
  assert.equal(str(Z('-i')), '-i');
  assert.equal(str(Z('-2.5i')), '-5/2i');
  assert.equal(str(Z('1/2 - 3/4i')), '1/2 - 3/4i');
  assert.equal(str(Z('7')), '7');
  assert.equal(str(Z('2i + 1')), '1 + 2i');
  assert.equal(str(Z('1e-1+2i')), '1/10 + 2i');
  assert.equal(str(Z('0')), '0');
});

test('parse rejects malformed input', () => {
  for (const bad of ['', '   ', '3+', '++i', '3i+4i', '1+2', 'i3', 'x', '3 4', '1 + 2 i j', '2*i']) {
    assert.throws(() => Z(bad), SyntaxError, JSON.stringify(bad));
  }
  assert.throws(() => Complex.parse(5), TypeError);
});

test('toString and parse round-trip for random values', () => {
  const next = rng(11);
  for (let i = 0; i < 50; i++) {
    const z = randomComplex(next);
    assert.equal(Z(z.toString()).equals(z), true, z.toString());
  }
});

test('add, sub, neg and conj', () => {
  assert.equal(str(Z('1+2i').add(Z('3-5i'))), '4 - 3i');
  assert.equal(str(Z('1+2i').sub(Z('1+2i'))), '0');
  assert.equal(str(Z('1+2i').neg()), '-1 - 2i');
  assert.equal(str(Z('1+2i').conj()), '1 - 2i');
  assert.equal(str(Z('1+2i').add(5)), '6 + 2i');
  assert.equal(str(Z('2').sub('i')), '2 - i');
});

test('mul uses i^2 = -1', () => {
  assert.equal(str(Complex.I.mul(Complex.I)), '-1');
  assert.equal(str(Z('1+2i').mul(Z('3-4i'))), '11 + 2i');
  assert.equal(str(Z('1/2+i').mul(Z('2'))), '1 + 2i');
});

test('div and inverse are exact, and dividing by zero throws', () => {
  assert.equal(str(Z('1+2i').div(Z('3-4i'))), '-1/5 + 2/5i');
  assert.equal(str(Z('2i').inverse()), '-1/2i');
  assert.equal(str(Z('4').div(2)), '2');
  assert.throws(() => Z('1+i').div(0), RangeError);
  assert.throws(() => new Complex(0, 0).inverse(), /Division by zero/);
});

test('abs2 is exact, abs and arg are floating point', () => {
  assert.equal(String(Z('3+4i').abs2()), '25');
  assert.equal(Z('3+4i').abs(), 5);
  assert.equal(String(Z('1/2+1/2i').abs2()), '1/2');
  assert.equal(Z('i').arg(), Math.PI / 2);
  assert.equal(Z('-1').arg(), Math.PI);
  assert.ok(Math.abs(Z('1+i').arg() - Math.PI / 4) < 1e-15);
  assert.equal(Z('-i').arg(), -Math.PI / 2);
});

test('pow handles zero, positive and negative integer exponents', () => {
  assert.equal(str(Z('1+i').pow(8)), '16');
  assert.equal(str(Z('1+i').pow(2)), '2i');
  assert.equal(str(Z('3+4i').pow(0)), '1');
  assert.equal(str(Z('3+4i').pow(-2)), '-7/625 - 24/625i');
  assert.equal(str(Complex.I.pow(2001)), 'i');
  assert.equal(str(new Complex(0, 0).pow(0)), '1');
  assert.throws(() => Z('i').pow(1.5), TypeError);
  assert.throws(() => Z('i').pow(MAX_COMPLEX_EXPONENT + 1), RangeError);
  assert.throws(() => new Complex(0, 0).pow(-1), RangeError);
});

test('sqrt is exact when the parts are rational', () => {
  assert.equal(str(Z('3+4i').sqrt()), '2 + i');
  assert.equal(str(Z('-4').sqrt()), '2i');
  assert.equal(str(Z('4').sqrt()), '2');
  assert.equal(str(Z('3-4i').sqrt()), '2 - i');
  assert.equal(str(Z('0').sqrt()), '0');
  assert.equal(str(Z('-9/4').sqrt()), '3/2i');
});

test('sqrt rejects values whose root is irrational', () => {
  assert.throws(() => Z('2').sqrt(), /does not have rational parts/);
  assert.throws(() => Z('-2').sqrt(), RangeError);
  assert.throws(() => Z('1+i').sqrt(), RangeError);
});

test('property: the field laws hold exactly', () => {
  const next = rng(3);
  for (let i = 0; i < 40; i++) {
    const a = randomComplex(next);
    const b = randomComplex(next);
    const c = randomComplex(next);
    assert.equal(a.mul(b.add(c)).equals(a.mul(b).add(a.mul(c))), true);
    assert.equal(a.mul(b).equals(b.mul(a)), true);
    assert.equal(a.add(b).add(c).equals(a.add(b.add(c))), true);
    assert.equal(a.mul(b).conj().equals(a.conj().mul(b.conj())), true);
    assert.equal(a.mul(b).abs2().equals(a.abs2().mul(b.abs2())), true);
    if (!a.isZero()) {
      assert.equal(a.mul(a.inverse()).equals(1), true);
      assert.equal(b.div(a).mul(a).equals(b), true);
    }
    assert.equal(a.mul(a.conj()).equals(new Complex(a.abs2(), 0)), true);
  }
});

test('property: sqrt squares back to the original for perfect squares', () => {
  const next = rng(17);
  for (let i = 0; i < 40; i++) {
    const root = randomComplex(next);
    const square = root.mul(root);
    const back = square.sqrt();
    assert.equal(back.mul(back).equals(square), true);
    assert.ok(back.re.sign() > 0 || (back.re.isZero() && back.im.sign() >= 0), `${back} should be the principal root`);
  }
});

test('isZero, isReal and equals', () => {
  assert.equal(Z('0').isZero(), true);
  assert.equal(Z('i').isZero(), false);
  assert.equal(Z('5').isReal(), true);
  assert.equal(Z('5+i').isReal(), false);
  assert.equal(Z('1+i').equals('1 + i'), true);
  assert.equal(Z('1+i').equals(Z('1-i')), false);
});

test('quadraticRoots: real roots', () => {
  assert.deepEqual(quadraticRoots(2, -3, 1).map(str), ['1/2', '1']);
  assert.deepEqual(quadraticRoots(1, -5, 6).map(str), ['2', '3']);
  assert.deepEqual(quadraticRoots(1, 2, 1).map(str), ['-1', '-1']);
  assert.deepEqual(quadraticRoots('1/2', 0, -2).map(str), ['-2', '2']);
});

test('quadraticRoots: complex conjugate roots', () => {
  assert.deepEqual(quadraticRoots(1, 0, 1).map(str), ['-i', 'i']);
  assert.deepEqual(quadraticRoots(1, 2, 5).map(str), ['-1 - 2i', '-1 + 2i']);
  assert.deepEqual(quadraticRoots(4, 4, 5).map(str), ['-1/2 - i', '-1/2 + i']);
});

test('quadraticRoots: roots satisfy the equation, errors for a = 0 or an irrational discriminant', () => {
  const next = rng(23);
  for (let i = 0; i < 20; i++) {
    const r1 = randomComplex(next);
    const real = new Complex(r1.re, 0);
    const poly = Polynomial.fromRoots([real.re, r1.re.add(1)]).scale(Math.floor(next() * 4) + 1);
    const [x, y] = quadraticRoots(poly.coefficient(2), poly.coefficient(1), poly.coefficient(0));
    assert.equal(evaluateAt(poly, x).isZero(), true);
    assert.equal(evaluateAt(poly, y).isZero(), true);
  }
  assert.throws(() => quadraticRoots(0, 1, 1), /must not be zero/);
  assert.throws(() => quadraticRoots(1, 0, -2), /rational parts/);
});

test('evaluateAt evaluates a Polynomial exactly at a complex point', () => {
  const p = Polynomial.parse('x^2 + 1');
  assert.equal(str(evaluateAt(p, 'i')), '0');
  assert.equal(str(evaluateAt(Polynomial.parse('x^3'), Z('1+i'))), '-2 + 2i');
  assert.equal(str(evaluateAt(Polynomial.parse('x^2 - 2*x + 5'), Z('1+2i'))), '0');
  assert.equal(str(evaluateAt(new Polynomial([]), Z('1+2i'))), '0');
  assert.equal(str(evaluateAt(Polynomial.parse('2*x + 1'), 3)), '7');
  assert.throws(() => evaluateAt('x', 1), TypeError);
});

test('powers of i cycle with period four and (1+i)^4 is -4', () => {
  assert.deepEqual([0, 1, 2, 3, 4].map((n) => str(Complex.I.pow(n))), ['1', 'i', '-1', '-i', '1']);
  assert.equal(Z('1+i').pow(4).equals(-4), true);
  assert.equal(Z('1-i').pow(4).equals(-4), true);
});

test('Complex.from accepts numbers, strings and Complexes, and mixed operands work', () => {
  assert.equal(Complex.from('2+i').equals(new Complex(2, 1)), true);
  assert.equal(Complex.from(3).equals(3), true);
  const z = Z('1+i');
  assert.equal(Complex.from(z), z);
  assert.equal(str(z.mul('1-i')), '2');
  assert.equal(str(z.add(Fraction.parse('1/2'))), '3/2 + i');
});
