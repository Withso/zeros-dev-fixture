import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { CalcError, Complex, ComplexError, quadraticRoots } from './calc.mjs';

const c = (re, im = 0) => new Complex(re, im);
const str = (z) => String(z);

function near(actual, expected, tolerance = 1e-9) {
  assert.ok(actual.equals(Complex.from(expected), tolerance * Math.max(1, expected instanceof Complex ? expected.abs() : 1)), `${actual} is not ${expected}`);
}

function makeRandom(seed) {
  let state = seed;
  return (n) => {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    return (state >>> 8) % n;
  };
}

const randomComplex = (rnd) => c((rnd(2001) - 1000) / 100, (rnd(2001) - 1000) / 100);
const randomNonZero = (rnd) => {
  const z = randomComplex(rnd);
  return z.abs() < 0.1 ? c(1, 1) : z;
};

describe('construction, parsing and printing', () => {
  test('parts are frozen finite numbers and -0 becomes 0', () => {
    const z = c(3, 4);
    assert.deepEqual([z.re, z.im], [3, 4]);
    assert.ok(Object.isFrozen(z));
    assert.ok(Object.is(c(-0, -0).re, 0) && Object.is(c(-0, -0).im, 0));
    assert.deepEqual([c(5).re, c(5).im], [5, 0]);
    assert.throws(() => new Complex('1'), TypeError);
    assert.throws(() => new Complex(1, null), TypeError);
    assert.throws(() => new Complex(NaN), ComplexError);
    assert.throws(() => new Complex(1, Infinity), /imaginary part must be finite/);
  });

  test('parse accepts real, imaginary and mixed forms', () => {
    const cases = {
      '3+4i': [3, 4], '3-4i': [3, -4], '-3-4i': [-3, -4], '4': [4, 0], '-2.5': [-2.5, 0], '2i': [0, 2], '-2i': [0, -2], i: [0, 1], '-i': [0, -1], '+i': [0, 1],
      '1+i': [1, 1], '1-i': [1, -1], ' 3 + 4 i ': [3, 4], '3+4j': [3, 4], '1e3-2.5e-1i': [1000, -0.25], '.5+.5i': [0.5, 0.5], '5.-1.i': [5, -1], j: [0, 1],
    };
    for (const [text, [re, im]] of Object.entries(cases)) {
      const z = Complex.parse(text);
      assert.deepEqual([z.re, z.im], [re, im], JSON.stringify(text));
    }
  });

  test('parse rejects everything else with a SyntaxError (or TypeError for non-strings)', () => {
    for (const text of ['', ' ', '+', 'i2', '3+', '3+4', '3i+4', '1++2i', '1+2ii', '3+4k', 'abc', '1,5', 'NaN', 'Infinity', '1e', '2 3', '--1']) {
      assert.throws(() => Complex.parse(text), SyntaxError, JSON.stringify(text));
    }
    assert.throws(() => Complex.parse(5), TypeError);
    assert.throws(() => Complex.parse(null), TypeError);
  });

  test('toString is the shortest text, and parse reads it back exactly', () => {
    const cases = [[3, 4, '3+4i'], [3, -4, '3-4i'], [0, 1, 'i'], [0, -1, '-i'], [1, 1, '1+i'], [1, -1, '1-i'], [0, 2.5, '2.5i'], [0, 0, '0'], [-7, 0, '-7'], [0.1, -0.2, '0.1-0.2i']];
    for (const [re, im, text] of cases) {
      assert.equal(str(c(re, im)), text);
      assert.ok(Complex.parse(text).equals(c(re, im)));
    }
    const rnd = makeRandom(1);
    for (let i = 0; i < 300; i++) {
      const z = new Complex(rnd(1e6) / 997 - 400, rnd(1e6) / 991 - 400);
      assert.ok(Complex.parse(str(z)).equals(z), str(z));
    }
  });

  test('format rounds to a number of significant digits', () => {
    assert.equal(c(0.1, 0.2).mul(3).format(), '0.3+0.6i');
    assert.equal(c(1 / 3, -2 / 3).format(3), '0.333-0.667i');
    assert.equal(Complex.polar(1, Math.PI).format(6), '-1');
    assert.equal(c(0, 1).exp().format(4), '0.5403+0.8415i');
    assert.equal(c(1e-20, 5).format(), '5i'); // noise relative to the modulus is dropped
    assert.equal(c(1e-5, 5).format(), '0.00001+5i');
    assert.equal(c(1e-5, 5).format(4), '5i');
    assert.throws(() => c(1).format(0), RangeError);
    assert.throws(() => c(1).format(22), RangeError);
    assert.throws(() => c(1).format(2.5), RangeError);
  });

  test('from accepts Complex, numbers and strings', () => {
    const z = c(1, 2);
    assert.equal(Complex.from(z), z);
    assert.ok(Complex.from(4).equals(c(4)));
    assert.ok(Complex.from('1+2i').equals(z));
    assert.throws(() => Complex.from({}), TypeError);
    assert.throws(() => Complex.from(null), TypeError);
    assert.throws(() => Complex.from(1n), TypeError);
  });

  test('equals compares parts, optionally within a tolerance', () => {
    assert.ok(c(1, 2).equals(c(1, 2)));
    assert.ok(!c(1, 2).equals(c(1, 3)));
    assert.ok(!c(1, 2).equals(c(2, 2)));
    assert.ok(c(1, 2).equals(c(1.0001, 1.9999), 0.001));
    assert.ok(!c(1, 2).equals(c(1.01, 2), 0.001));
    assert.ok(!c(1, 0).equals(1));
    assert.ok(!c(1, 2).equals({ re: 1, im: 2 })); // only another Complex
    assert.ok(!c(1, 2).equals('1+2i'));
    assert.ok(c(0, 0).isReal() && c(2).isReal() && !c(2, 1).isReal());
  });
});

describe('arithmetic', () => {
  test('add, sub, mul and neg', () => {
    assert.equal(str(c(1, 2).add(c(3, 4))), '4+6i');
    assert.equal(str(c(1, 2).sub(c(3, 4))), '-2-2i');
    assert.equal(str(c(1, 2).mul(c(3, 4))), '-5+10i');
    assert.equal(str(c(0, 1).mul(c(0, 1))), '-1');
    assert.equal(str(c(1, 2).neg()), '-1-2i');
    assert.equal(str(c(1, 2).conj()), '1-2i');
    assert.equal(str(c(1, 2).mul(2).add(1).sub('i')), '3+3i'); // numbers and strings are accepted
  });

  test('division, including exact results and large components', () => {
    assert.equal(str(c(1, 2).div(c(3, 4))), '0.44+0.08i');
    assert.equal(str(c(0, 1).div(c(0, 1))), '1');
    assert.equal(str(c(4, 2).div(2)), '2+i');
    assert.equal(str(c(1).div(c(0, 1))), '-i');
    const big = c(1e200, 1e200).div(c(1e200, 1e200));
    assert.equal(str(big), '1'); // |w|^2 would overflow in the textbook formula
    assert.throws(() => c(1, 1).div(0), (e) => e instanceof ComplexError && /Division by zero/.test(e.message));
    assert.throws(() => c(1, 1).div(c(0, 0)), CalcError);
  });

  test('overflow is a ComplexError, wrong operand types a TypeError', () => {
    assert.throws(() => c(1e200).mul(c(1e200)), ComplexError);
    assert.throws(() => c(1).add({}), TypeError);
    assert.throws(() => c(1).mul(null), TypeError);
    assert.throws(() => c(1).add(1n), TypeError);
  });

  test('abs and arg', () => {
    assert.equal(c(3, 4).abs(), 5);
    assert.equal(c(0, -2).abs(), 2);
    assert.equal(c(1, 1).arg(), Math.PI / 4);
    assert.equal(c(-1, 0).arg(), Math.PI);
    assert.equal(c(0, -1).arg(), -Math.PI / 2);
    assert.equal(c(0, 0).arg(), 0);
    assert.equal(c(1e200, 1e200).abs(), Math.SQRT2 * 1e200);
  });

  test('field laws on random numbers', () => {
    const rnd = makeRandom(2);
    for (let i = 0; i < 300; i++) {
      const [a, b, d] = [randomComplex(rnd), randomComplex(rnd), randomComplex(rnd)];
      assert.ok(a.add(b).equals(b.add(a)));
      assert.ok(a.mul(b).equals(b.mul(a)));
      near(a.mul(b).mul(d), a.mul(b.mul(d)), 1e-9);
      near(a.mul(b.add(d)), a.mul(b).add(a.mul(d)), 1e-9);
      near(a.sub(b).add(b), a, 1e-12);
      const nz = randomNonZero(rnd);
      near(a.div(nz).mul(nz), a, 1e-9);
      near(nz.mul(new Complex(1).div(nz)), 1, 1e-12);
      near(a.conj().conj(), a, 0);
      near(a.mul(b).conj(), a.conj().mul(b.conj()), 1e-9);
      near(a.mul(a.conj()), a.abs() ** 2, 1e-9);
      close(a.mul(b).abs(), a.abs() * b.abs());
    }
  });
});

function close(actual, expected, tolerance = 1e-9) {
  assert.ok(Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected)), `${actual} is not ${expected}`);
}

describe('polar form, exp and ln', () => {
  test('polar builds from modulus and argument and round-trips with abs and arg', () => {
    near(Complex.polar(2, Math.PI / 2), c(0, 2), 1e-12);
    near(Complex.polar(-1, 0), c(-1), 0);
    assert.throws(() => Complex.polar('1', 0), TypeError);
    const rnd = makeRandom(3);
    for (let i = 0; i < 200; i++) {
      const r = 0.1 + rnd(1000) / 100;
      const theta = (rnd(6000) - 3000) / 1000; // inside (-pi, pi]
      const z = Complex.polar(r, theta);
      close(z.abs(), r);
      close(z.arg(), theta);
    }
  });

  test('Euler: exp(i pi) = -1, exp(0) = 1, exp(z) has modulus e^re and argument im', () => {
    near(c(0, Math.PI).exp(), c(-1), 1e-12);
    assert.equal(str(c(0).exp()), '1');
    near(c(1).exp(), Math.E, 1e-12);
    const z = c(0.5, 1.2).exp();
    close(z.abs(), Math.exp(0.5));
    close(z.arg(), 1.2);
  });

  test('ln is the principal logarithm and inverts exp', () => {
    near(c(-1).ln(), c(0, Math.PI), 1e-12);
    near(c(0, 1).ln(), c(0, Math.PI / 2), 1e-12);
    near(c(Math.E).ln(), 1, 1e-12);
    assert.throws(() => c(0).ln(), /ln\(0\)/);
    const rnd = makeRandom(4);
    for (let i = 0; i < 200; i++) {
      const z = randomNonZero(rnd);
      near(z.ln().exp(), z, 1e-9);
      const w = c((rnd(400) - 200) / 100, (rnd(600) - 300) / 100); // |im| < pi
      near(w.exp().ln(), w, 1e-9);
    }
  });
});

describe('powers and roots', () => {
  test('integer powers are exact repeated multiplication', () => {
    assert.equal(str(c(0, 1).pow(2)), '-1');
    assert.equal(str(c(0, 1).pow(3)), '-i');
    assert.equal(str(c(0, 1).pow(4)), '1');
    assert.equal(str(c(1, 1).pow(8)), '16');
    assert.equal(str(c(1, 1).pow(2)), '2i');
    assert.equal(str(c(1, 2).pow(3)), '-11-2i');
    assert.equal(str(c(2, 0).pow(10)), '1024');
    assert.equal(str(c(0, 2).pow(-1)), '-0.5i');
    assert.equal(str(c(1, 1).pow(-2)), '-0.5i');
    assert.equal(str(c(5, 7).pow(0)), '1');
    assert.equal(str(c(5, 7).pow(1)), '5+7i');
  });

  test('zero: 0^0 is 1, 0^positive is 0, 0^negative is an error', () => {
    assert.equal(str(c(0).pow(0)), '1');
    assert.equal(str(c(0).pow(3)), '0');
    assert.equal(str(c(0).pow(0.5)), '0');
    assert.equal(str(c(0).pow(c(2, 5))), '0');
    assert.throws(() => c(0).pow(-1), /negative power/);
    assert.throws(() => c(0).pow(-0.5), ComplexError);
    assert.throws(() => c(0).pow(c(0, 1)), ComplexError);
  });

  test('fractional and complex exponents use the principal value', () => {
    near(c(4).pow(0.5), 2, 1e-12);
    near(c(-1).pow(0.5), c(0, 1), 1e-12);
    near(c(8).pow(1 / 3), 2, 1e-12);
    near(c(0, 1).pow(c(0, 1)), Math.exp(-Math.PI / 2), 1e-12); // i^i is real
    near(c(2).pow(c(0, 1)), Complex.polar(1, Math.log(2)), 1e-12);
    near(c(1, 1).pow(0.5), c(1.0986841134678098, 0.45508986056222733), 1e-12);
  });

  test('sqrt: principal root with non-negative real part', () => {
    assert.equal(str(c(4).sqrt()), '2');
    assert.equal(str(c(-4).sqrt()), '2i');
    assert.equal(str(c(0).sqrt()), '0');
    near(c(0, 2).sqrt(), c(1, 1), 1e-12);
    near(c(3, 4).sqrt(), c(2, 1), 1e-12);
    near(c(3, -4).sqrt(), c(2, -1), 1e-12);
    near(c(-3, 4).sqrt(), c(1, 2), 1e-12);
    const rnd = makeRandom(5);
    for (let i = 0; i < 200; i++) {
      const z = randomComplex(rnd);
      const root = z.sqrt();
      near(root.mul(root), z, 1e-9);
      assert.ok(root.re >= 0);
    }
  });

  test('pow agrees with repeated multiplication, and (z^a)(z^b) = z^(a+b) for integers', () => {
    const rnd = makeRandom(6);
    for (let i = 0; i < 200; i++) {
      const z = randomNonZero(rnd);
      const [a, b] = [rnd(9) - 4, rnd(9) - 4];
      near(z.pow(a).mul(z.pow(b)), z.pow(a + b), 1e-9);
      near(z.pow(a + 0.5).mul(z.pow(a + 0.5)), z.pow(2 * a + 1), 1e-9);
      near(z.pow(2), z.mul(z), 1e-12);
    }
  });

  test('nthRoots: n roots, all of which raise back to z, evenly spaced, principal first', () => {
    const roots = c(1).nthRoots(4);
    assert.equal(roots.length, 4);
    assert.deepEqual(roots.map((z) => z.format(6)), ['1', 'i', '-1', '-i'].map((t) => Complex.parse(t).format(6)));
    near(c(-8).nthRoots(3)[0], Complex.polar(2, Math.PI / 3), 1e-12);
    assert.equal(c(9).nthRoots(1).length, 1);
    near(c(9).nthRoots(2)[0], 3, 1e-12);
    const rnd = makeRandom(7);
    for (let i = 0; i < 100; i++) {
      const z = randomNonZero(rnd);
      const n = 1 + rnd(7);
      const rs = z.nthRoots(n);
      assert.equal(rs.length, n);
      for (const r of rs) near(r.pow(n), z, 1e-9);
      near(rs[0], z.pow(1 / n), 1e-9);
      for (let k = 1; k < n; k++) near(rs[k].div(rs[k - 1]), Complex.polar(1, (2 * Math.PI) / n), 1e-9); // evenly spaced
    }
    assert.equal(str(c(0).nthRoots(3)[1]), '0');
    assert.throws(() => c(1).nthRoots(0), RangeError);
    assert.throws(() => c(1).nthRoots(1.5), RangeError);
  });
});

describe('quadraticRoots', () => {
  test('real roots, descending', () => {
    assert.deepEqual(quadraticRoots(1, -3, 2).map(str), ['2', '1']);
    assert.deepEqual(quadraticRoots(1, 0, -4).map(str), ['2', '-2']);
    assert.deepEqual(quadraticRoots(-1, 0, 4).map(str), ['2', '-2']);
    assert.deepEqual(quadraticRoots(2, -3, 0).map(str), ['1.5', '0']);
    assert.deepEqual(quadraticRoots(1, 2, 1).map(str), ['-1', '-1']);
    assert.deepEqual(quadraticRoots(1, 0, 0).map(str), ['0', '0']);
  });

  test('complex conjugate roots, positive imaginary part first', () => {
    assert.deepEqual(quadraticRoots(1, 2, 5).map(str), ['-1+2i', '-1-2i']);
    assert.deepEqual(quadraticRoots(1, 0, 1).map(str), ['i', '-i']);
    assert.deepEqual(quadraticRoots(-1, 0, -1).map(str), ['i', '-i']);
    assert.deepEqual(quadraticRoots(2, 2, 5).map((z) => z.format(6)), ['-0.5+1.5i', '-0.5-1.5i']);
  });

  test('both roots satisfy the equation, and are accurate even when b^2 >> 4ac', () => {
    const rnd = makeRandom(8);
    for (let i = 0; i < 300; i++) {
      const [a, b, k] = [(rnd(200) - 100) / 10 || 1, (rnd(200) - 100) / 10, (rnd(200) - 100) / 10];
      for (const root of quadraticRoots(a, b, k)) {
        const residual = c(a).mul(root).mul(root).add(c(b).mul(root)).add(k).abs();
        assert.ok(residual <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b), Math.abs(k)) * Math.max(1, root.abs() ** 2), `${a} ${b} ${k}: ${residual}`);
      }
    }
    const [small, large] = [quadraticRoots(1, -1e8, 1)[1], quadraticRoots(1, -1e8, 1)[0]];
    close(small.re, 1e-8, 1e-12); // the textbook formula loses this root entirely
    close(large.re, 1e8, 1e-12);
  });

  test('errors', () => {
    assert.throws(() => quadraticRoots(0, 1, 1), /not quadratic/);
    assert.throws(() => quadraticRoots(1, NaN, 1), ComplexError);
    assert.throws(() => quadraticRoots('1', 1, 1), TypeError);
    assert.throws(() => quadraticRoots(1, 1), TypeError);
    assert.throws(() => quadraticRoots(c(1), 1, 1), TypeError);
  });
});
