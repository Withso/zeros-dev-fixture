import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { CalcError, Fraction, MAX_POLYNOMIAL_DEGREE, Polynomial, PolynomialError } from './calc.mjs';

const REPL = fileURLToPath(new URL('./repl.mjs', import.meta.url));
const P = (text) => Polynomial.parse(text);
const str = (p) => String(p);
const f = (text) => Fraction.parse(text);

function makeRandom(seed) {
  let state = seed;
  return (n) => {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    return (state >>> 8) % n;
  };
}

/** A random polynomial of degree at most `maxDegree` with small integer or simple fractional coefficients. */
function randomPoly(rnd, maxDegree = 4) {
  const n = rnd(maxDegree + 2);
  return new Polynomial(Array.from({ length: n }, () => (rnd(3) === 0 ? new Fraction(BigInt(rnd(11) - 5), BigInt(1 + rnd(4))) : rnd(13) - 6)));
}
const randomNonZero = (rnd, maxDegree) => {
  const p = randomPoly(rnd, maxDegree);
  return p.isZero() ? P('x + 1') : p;
};

describe('construction, access and printing', () => {
  test('coefficients are constant-term first, trailing zeros dropped, entries may be any Fraction input', () => {
    const p = new Polynomial([2, '-3', 0.5, 1n, new Fraction(0n), 0]);
    assert.equal(p.degree, 3);
    assert.equal(str(p), 'x^3 + 1/2*x^2 - 3x + 2');
    assert.deepEqual(p.toArray().map(String), ['2', '-3', '1/2', '1']);
    assert.equal(String(p.coefficient(2)), '1/2');
    assert.equal(String(p.coefficient(9)), '0');
    assert.equal(String(p.leading), '1');
  });

  test('the zero polynomial has degree -Infinity and prints as 0', () => {
    for (const zero of [new Polynomial([]), new Polynomial([0]), new Polynomial([0, 0, 0]), P('0'), P('x - x')]) {
      assert.equal(zero.degree, -Infinity);
      assert.ok(zero.isZero());
      assert.equal(str(zero), '0');
      assert.equal(String(zero.leading), '0');
    }
    assert.ok(!P('1').isZero());
    assert.equal(P('7').degree, 0);
  });

  test('toString: signs, unit coefficients, fractions and a chosen variable', () => {
    assert.equal(str(new Polynomial([0, -1])), '-x');
    assert.equal(str(new Polynomial([0, 0, 1])), 'x^2');
    assert.equal(str(new Polynomial([-1, 0, 0, 1])), 'x^3 - 1');
    assert.equal(str(new Polynomial([3, 2, 1])), 'x^2 + 2x + 3');
    assert.equal(str(new Polynomial(['1/2', '-1/3'])), '-1/3*x + 1/2');
    assert.equal(str(new Polynomial([-5])), '-5');
    assert.equal(new Polynomial([1, 2, 3]).toString('t'), '3t^2 + 2t + 1');
    assert.throws(() => P('x').toString('1x'), TypeError);
  });

  test('bad construction: TypeError for types, PolynomialError for a huge degree', () => {
    assert.throws(() => new Polynomial('1 2'), TypeError);
    assert.throws(() => new Polynomial([1, {}]), TypeError);
    assert.throws(() => new Polynomial([1, null]), TypeError);
    assert.throws(() => new Polynomial([Infinity]), RangeError);
    assert.equal(new Polynomial([...Array(MAX_POLYNOMIAL_DEGREE).fill(0), 1]).degree, MAX_POLYNOMIAL_DEGREE);
    assert.throws(() => new Polynomial([...Array(MAX_POLYNOMIAL_DEGREE + 1).fill(0), 1]), PolynomialError);
  });

  test('polynomials are immutable and independent of their input and output arrays', () => {
    const input = [1, 2, 3];
    const p = new Polynomial(input);
    input[0] = 99;
    assert.equal(str(p), '3x^2 + 2x + 1');
    p.toArray()[0] = f('99');
    assert.equal(str(p), '3x^2 + 2x + 1');
    assert.ok(Object.isFrozen(p));
    assert.throws(() => p.coefficient(-1), RangeError);
    assert.throws(() => p.coefficient(1.5), RangeError);
  });

  test('equals compares values', () => {
    assert.ok(P('x^2 + 2x').equals(new Polynomial([0, 2, 1, 0])));
    assert.ok(!P('x^2').equals(P('x^2 + 1')));
    assert.ok(!P('x').equals(P('x^2 + x')), 'a prefix of the other is not equal');
    assert.ok(!P('x^2 + x').equals(P('x')));
    assert.ok(!P('x').equals(P('2x')));
    assert.ok(!P('1').equals(1));
    assert.ok(new Polynomial([]).equals(P('0')));
  });
});

describe('parse', () => {
  test('forms of terms', () => {
    const cases = {
      'x^2 - 3x + 2': 'x^2 - 3x + 2', 'x': 'x', '-x': '-x', '+x': 'x', '5': '5', '-5': '-5', '2*x': '2x', '2 x': '2x', '0.5x': '1/2*x', '.5*x^2': '1/2*x^2',
      '1/2x^2 + 3/4': '1/2*x^2 + 3/4', '3/2*x': '3/2*x', '5.x': '5x', 'x^0': '1', '2x^0': '2', 'x^1': 'x', '3 + 2x + x^2': 'x^2 + 2x + 3',
      '  x^2   -   1  ': 'x^2 - 1', 'x - x': '0', 'x + x': '2x', '2x^2 - 2x^2 + 1': '1', 'x^3+x^3-x^3': 'x^3', '-x^2-x-1': '-x^2 - x - 1',
    };
    for (const [text, expected] of Object.entries(cases)) assert.equal(str(P(text)), expected, JSON.stringify(text));
  });

  test('another variable name', () => {
    assert.equal(Polynomial.parse('t^2 - 2t', 't').toString('t'), 't^2 - 2t');
    assert.equal(Polynomial.parse('x1^2 + 3 x1', 'x1').toString('x1'), 'x1^2 + 3x1');
    assert.throws(() => Polynomial.parse('x^2', 't'), SyntaxError);
    assert.throws(() => Polynomial.parse('t', '2t'), TypeError);
    assert.throws(() => Polynomial.parse('t', 5), TypeError);
  });

  test('toString and parse round-trip on random polynomials', () => {
    const rnd = makeRandom(1);
    for (let i = 0; i < 300; i++) {
      const p = randomPoly(rnd, 6);
      assert.ok(Polynomial.parse(str(p)).equals(p), str(p));
      assert.ok(Polynomial.parse(p.toString('z'), 'z').equals(p));
    }
  });

  test('malformed text is a SyntaxError (TypeError for a non-string)', () => {
    for (const text of ['', '  ', '+', '-', 'x +', '+ +x', 'x x', '2 3', 'x2', 'x^', 'x^-1', 'x^2.5', '3x^', '*x', '2**x', 'x*', '1/x', '1//2', 'y', '2y', 'x^2 y', '1e3x', '3/x', '(x+1)', 'x y', '2*3', 'x*2', '/2x']) {
      assert.throws(() => P(text), SyntaxError, JSON.stringify(text));
    }
    assert.throws(() => P(5), TypeError);
    assert.throws(() => P(null), TypeError);
  });

  test('a degree above the limit is a PolynomialError', () => {
    assert.equal(P(`x^${MAX_POLYNOMIAL_DEGREE}`).degree, MAX_POLYNOMIAL_DEGREE);
    assert.throws(() => P(`x^${MAX_POLYNOMIAL_DEGREE + 1}`), PolynomialError);
    assert.throws(() => P('x^99999999999999999999'), PolynomialError);
  });
});

describe('arithmetic', () => {
  test('add, sub, neg and constants', () => {
    assert.equal(str(P('x^2 + 1').add(P('x - 1'))), 'x^2 + x');
    assert.equal(str(P('x^2 + 1').sub(P('x^2 + 1'))), '0');
    assert.equal(str(P('x^2').sub(P('x^3'))), '-x^3 + x^2');
    assert.equal(str(P('x').add(5)), 'x + 5');
    assert.equal(str(P('x').sub('1/2')), 'x - 1/2');
    assert.equal(str(P('x - 1').neg()), '-x + 1');
    assert.equal(str(new Polynomial([]).neg()), '0');
    assert.throws(() => P('x').add({}), TypeError);
    assert.throws(() => P('x').mul(null), TypeError);
  });

  test('multiplication, by polynomials and constants', () => {
    assert.equal(str(P('x + 1').mul(P('x - 1'))), 'x^2 - 1');
    assert.equal(str(P('x^2 + x + 1').mul(P('x - 1'))), 'x^3 - 1');
    assert.equal(str(P('x + 1').mul(P('x + 1'))), 'x^2 + 2x + 1');
    assert.equal(str(P('x^2 - 3x + 2').mul('1/2')), '1/2*x^2 - 3/2*x + 1');
    assert.equal(str(P('x').mul(0)), '0');
    assert.equal(str(new Polynomial([]).mul(P('x^5'))), '0');
    assert.equal(P('x^100').mul(P('x^100')).degree, 200);
    assert.throws(() => P('x^100').mul(P('x^101')), PolynomialError);
  });

  test('pow', () => {
    assert.equal(str(P('x + 1').pow(3)), 'x^3 + 3x^2 + 3x + 1');
    assert.equal(str(P('x - 1').pow(2)), 'x^2 - 2x + 1');
    assert.equal(str(P('x + 1').pow(0)), '1');
    assert.equal(str(new Polynomial([]).pow(0)), '1');
    assert.equal(str(new Polynomial([]).pow(5)), '0');
    assert.equal(str(P('x + 1').pow(1)), 'x + 1');
    assert.equal(str(P('2').pow(10)), '1024');
    assert.equal(str(P('1/2').pow(3)), '1/8');
    assert.equal(str(P('1').pow(1e15)), '1', 'a constant to a huge power stays cheap');
    assert.equal(P('x').pow(200).degree, 200);
    assert.throws(() => P('x').pow(201), PolynomialError);
    assert.throws(() => P('x').pow(-1), RangeError);
    assert.throws(() => P('x').pow(1.5), RangeError);
  });

  test('ring laws on random polynomials', () => {
    const rnd = makeRandom(2);
    for (let i = 0; i < 200; i++) {
      const [a, b, c] = [randomPoly(rnd), randomPoly(rnd), randomPoly(rnd)];
      assert.ok(a.add(b).equals(b.add(a)));
      assert.ok(a.mul(b).equals(b.mul(a)));
      assert.ok(a.mul(b).mul(c).equals(a.mul(b.mul(c))));
      assert.ok(a.mul(b.add(c)).equals(a.mul(b).add(a.mul(c))));
      assert.ok(a.sub(b).add(b).equals(a));
      assert.ok(a.add(a.neg()).isZero());
      assert.ok(a.mul(1).equals(a));
      assert.equal(a.mul(b).degree, a.isZero() || b.isZero() ? -Infinity : a.degree + b.degree);
    }
  });

  test('pow agrees with repeated multiplication', () => {
    const rnd = makeRandom(3);
    for (let i = 0; i < 100; i++) {
      const p = randomPoly(rnd, 3);
      let expected = P('1');
      for (let n = 0; n <= 5; n++) {
        assert.ok(p.pow(n).equals(expected), `${p}^${n}`);
        expected = expected.mul(p);
      }
    }
  });
});

describe('evaluation and composition', () => {
  test('evaluate is exact and accepts Fraction-convertible points', () => {
    const p = P('x^2 - 3x + 2');
    assert.equal(String(p.evaluate(0)), '2');
    assert.equal(String(p.evaluate(1)), '0');
    assert.equal(String(p.evaluate(5)), '12');
    assert.equal(String(p.evaluate('1/2')), '3/4');
    assert.equal(String(p.evaluate(0.1)), '171/100');
    assert.equal(String(p.evaluate(new Fraction(2n))), '0');
    assert.equal(String(p.evaluate(3n)), '2');
    assert.equal(String(new Polynomial([]).evaluate(7)), '0');
    assert.throws(() => p.evaluate({}), TypeError);
    assert.throws(() => p.evaluate(NaN), RangeError);
  });

  test('compose', () => {
    assert.equal(str(P('x^2').compose(P('x + 1'))), 'x^2 + 2x + 1');
    assert.equal(str(P('x^2 + x').compose(P('x - 1'))), 'x^2 - x');
    assert.equal(str(P('2x + 1').compose(P('x^2'))), '2x^2 + 1');
    assert.equal(str(P('x^3 - 2').compose(3)), '25');
    assert.equal(str(P('x').compose(P('x^2 + 1'))), 'x^2 + 1');
    assert.equal(str(P('5').compose(P('x^2'))), '5');
    assert.equal(str(new Polynomial([]).compose(P('x + 1'))), '0');
  });

  test('evaluation is a ring homomorphism, and compose agrees with evaluating twice', () => {
    const rnd = makeRandom(4);
    for (let i = 0; i < 200; i++) {
      const [a, b, c] = [randomPoly(rnd, 3), randomPoly(rnd, 3), randomPoly(rnd, 2)];
      const x = new Fraction(BigInt(rnd(21) - 10), BigInt(1 + rnd(5)));
      assert.ok(a.add(b).evaluate(x).equals(a.evaluate(x).add(b.evaluate(x))));
      assert.ok(a.mul(b).evaluate(x).equals(a.evaluate(x).mul(b.evaluate(x))));
      assert.ok(a.compose(c).evaluate(x).equals(a.evaluate(c.evaluate(x))));
    }
  });
});

describe('division, gcd and roots', () => {
  test('divmod with known results', () => {
    const cases = [
      ['x^3 - 1', 'x - 1', 'x^2 + x + 1', '0'],
      ['x^2 + 1', 'x - 1', 'x + 1', '2'],
      ['x^3 + 2x + 5', 'x^2 + 1', 'x', 'x + 5'],
      ['x', 'x^2', '0', 'x'],
      ['6x^2 - 5x + 1', '2x - 1', '3x - 1', '0'],
      ['x^2', '2', '1/2*x^2', '0'],
      ['0', 'x + 1', '0', '0'],
    ];
    for (const [a, b, q, r] of cases) {
      const result = P(a).divmod(P(b));
      assert.equal(str(result.quotient), q, `${a} / ${b}`);
      assert.equal(str(result.remainder), r, `${a} % ${b}`);
    }
    assert.equal(str(P('x^2 - 1').divmod(2).quotient), '1/2*x^2 - 1/2');
  });

  test('division by the zero polynomial is a PolynomialError', () => {
    assert.throws(() => P('x').divmod(P('0')), (e) => e instanceof PolynomialError && e instanceof CalcError && /zero polynomial/.test(e.message));
    assert.throws(() => P('x').divmod(0), PolynomialError);
  });

  test('a = q*d + r with deg r < deg d, on random polynomials', () => {
    const rnd = makeRandom(5);
    for (let i = 0; i < 300; i++) {
      const a = randomPoly(rnd, 6);
      const d = randomNonZero(rnd, 3);
      const { quotient, remainder } = a.divmod(d);
      assert.ok(quotient.mul(d).add(remainder).equals(a), `${a} / ${d}`);
      assert.ok(remainder.degree < d.degree);
    }
  });

  test('gcd is monic, divides both, and finds the common factor', () => {
    assert.equal(str(P('x^2 - 1').gcd(P('x^2 + 2x + 1'))), 'x + 1');
    assert.equal(str(P('x^3 - x').gcd(P('x^2 - x'))), 'x^2 - x');
    assert.equal(str(P('x^2 + 1').gcd(P('x - 1'))), '1');
    assert.equal(str(P('4x^2 - 4').gcd(P('6x - 6'))), 'x - 1');
    assert.equal(str(P('x').gcd(new Polynomial([]))), 'x');
    assert.equal(str(new Polynomial([]).gcd(P('2x'))), 'x');
    assert.equal(str(new Polynomial([]).gcd(new Polynomial([]))), '0');
    const rnd = makeRandom(6);
    for (let i = 0; i < 100; i++) {
      const [common, a, b] = [randomNonZero(rnd, 2), randomNonZero(rnd, 2), randomNonZero(rnd, 2)];
      const g = common.mul(a).gcd(common.mul(b));
      assert.ok(g.leading.equals(f('1')));
      assert.ok(common.mul(a).divmod(g).remainder.isZero());
      assert.ok(common.mul(b).divmod(g).remainder.isZero());
      assert.ok(g.divmod(common).remainder.isZero(), 'the gcd is a multiple of the common factor');
    }
  });

  test('rationalRoots', () => {
    const cases = [
      ['x^2 - 3x + 2', ['1', '2']], ['2x^2 - 3x + 1', ['1/2', '1']], ['x^3 - x', ['-1', '0', '1']], ['x^2 + 1', []], ['x^2 - 2', []],
      ['6x^2 - x - 1', ['-1/3', '1/2']], ['x', ['0']], ['x^2', ['0']], ['x - 1/2', ['1/2']], ['7', []], ['x^3 - 6x^2 + 11x - 6', ['1', '2', '3']],
      ['x^4 - 1', ['-1', '1']], ['1/2*x^2 - 1/8', ['-1/2', '1/2']], ['x^2 - 4x + 4', ['2']], ['x^3 + x^2', ['-1', '0']],
    ];
    for (const [text, roots] of cases) assert.deepEqual(P(text).rationalRoots().map(String), roots, text);
  });

  test('rationalRoots finds every root of products of linear factors, each once', () => {
    const rnd = makeRandom(7);
    for (let i = 0; i < 100; i++) {
      const roots = Array.from({ length: 1 + rnd(4) }, () => new Fraction(BigInt(rnd(13) - 6), BigInt(1 + rnd(4))));
      const found = Polynomial.fromRoots(roots).rationalRoots();
      const expected = [...new Map(roots.map((r) => [String(r), r])).values()].sort((a, b) => a.compare(b));
      assert.deepEqual(found.map(String), expected.map(String));
      for (const r of found) assert.ok(Polynomial.fromRoots(roots).evaluate(r).isZero());
    }
  });

  test('rationalRoots limits: the zero polynomial, huge coefficients, too many candidates', () => {
    assert.throws(() => new Polynomial([]).rationalRoots(), /Every number is a root/);
    assert.throws(() => new Polynomial([10n ** 13n, 1]).rationalRoots(), PolynomialError);
    assert.throws(() => new Polynomial([1, 10n ** 13n]).rationalRoots(), PolynomialError);
    assert.throws(() => new Polynomial([963761198400n, 1, 963761198400n]).rationalRoots(), /too many candidates/);
    assert.deepEqual(new Polynomial([-(10n ** 12n), 1]).rationalRoots().map(String), [String(10n ** 12n)]);
  });

  test('fromRoots builds the monic polynomial', () => {
    assert.equal(str(Polynomial.fromRoots([1, 2])), 'x^2 - 3x + 2');
    assert.equal(str(Polynomial.fromRoots([])), '1');
    assert.equal(str(Polynomial.fromRoots([0, 0, 3])), 'x^3 - 3x^2');
    assert.equal(str(Polynomial.fromRoots(['1/2', '-1/2'])), 'x^2 - 1/4');
    assert.throws(() => Polynomial.fromRoots(5), TypeError);
    assert.throws(() => Polynomial.fromRoots([{}]), TypeError);
  });
});

describe('calculus', () => {
  test('derivative and integral', () => {
    assert.equal(str(P('x^3 + 2x^2 - x + 5').derivative()), '3x^2 + 4x - 1');
    assert.equal(str(P('7').derivative()), '0');
    assert.equal(str(new Polynomial([]).derivative()), '0');
    assert.equal(str(P('x^3').integral()), '1/4*x^4');
    assert.equal(str(P('3x^2 + 2x + 1').integral()), 'x^3 + x^2 + x');
    assert.equal(str(new Polynomial([]).integral()), '0');
    assert.equal(str(P('1/2*x').derivative()), '1/2');
  });

  test('definite integrals are exact', () => {
    assert.equal(String(P('x^2').integrate(0, 3)), '9');
    assert.equal(String(P('x').integrate(0, 1)), '1/2');
    assert.equal(String(P('x^3 - x').integrate(-1, 1)), '0');
    assert.equal(String(P('1').integrate('1/2', 2)), '3/2');
    assert.equal(String(P('x^2').integrate(1, 0)), '-1/3');
    assert.equal(String(P('3').integrate(5, 5)), '0');
  });

  test('derivative laws: linearity, product rule, chain rule, and integral then derivative is the identity', () => {
    const rnd = makeRandom(8);
    for (let i = 0; i < 200; i++) {
      const [a, b, c] = [randomPoly(rnd, 4), randomPoly(rnd, 4), randomPoly(rnd, 2)];
      assert.ok(a.add(b).derivative().equals(a.derivative().add(b.derivative())));
      assert.ok(a.mul(b).derivative().equals(a.derivative().mul(b).add(a.mul(b.derivative()))));
      assert.ok(a.compose(c).derivative().equals(a.derivative().compose(c).mul(c.derivative())));
      assert.ok(a.integral().derivative().equals(a));
      assert.equal(String(a.integrate(1, 4)), String(a.integral().evaluate(4).sub(a.integral().evaluate(1))));
      assert.equal(String(a.integrate(1, 4).add(a.integrate(4, 7))), String(a.integrate(1, 7)));
    }
  });
});

describe('fromExpression', () => {
  test('expands calculator expressions', () => {
    const cases = {
      '(x+1)^3': 'x^3 + 3x^2 + 3x + 1', '(x+1)^3 - x': 'x^3 + 3x^2 + 2x + 1', '(x-1)*(x+1)': 'x^2 - 1', '(x+1)*(x-2)*(x+3)': 'x^3 + 2x^2 - 5x - 6',
      '2*(3+4)': '14', 'x': 'x', '-x^2': '-x^2', '(-x)^2': 'x^2', '-(x+1)': '-x - 1', 'x^0': '1', '0*x': '0', '(x+1)^2 - (x-1)^2': '4x',
      'x/2 + 1/3': '1/2*x + 1/3', '(2*x+4)/2': 'x + 2', '0.1*x + 0.2': '1/10*x + 1/5', '1e3 + x': 'x + 1000', 'x^2^2': 'x^4', '2^3*x': '8x', '(x^2)^3': 'x^6',
      '((x+1)^2)^2': 'x^4 + 4x^3 + 6x^2 + 4x + 1', 'x*x*x': 'x^3', '3': '3', '(x+1)^(1+1)': 'x^2 + 2x + 1', 'x^(4/2)': 'x^2',
    };
    for (const [source, expected] of Object.entries(cases)) assert.equal(str(Polynomial.fromExpression(source)), expected, source);
  });

  test('number literals are read exactly, not through a double', () => {
    assert.equal(str(Polynomial.fromExpression('0.1234567890123456789*x')), '1234567890123456789/10000000000000000000*x');
    assert.equal(str(Polynomial.fromExpression('x + 1e-30')), `x + 1/${10n ** 30n}`);
    assert.equal(str(Polynomial.fromExpression('x*12345678901234567890123')), '12345678901234567890123x');
    assert.equal(str(Polynomial.fromExpression('0.1 + 0.2')), '3/10');
  });

  test('the variable is inferred, or given', () => {
    assert.equal(Polynomial.variableOf('(a+1)^2'), 'a');
    assert.equal(Polynomial.variableOf('2*3'), 'x');
    assert.equal(Polynomial.variableOf('t'), 't');
    assert.equal(Polynomial.fromExpression('(t+1)^2').toString('t'), 't^2 + 2t + 1');
    assert.equal(str(Polynomial.fromExpression('(t+1)^2', 't')), 'x^2 + 2x + 1'); // the polynomial itself does not remember its variable's name
    assert.equal(str(Polynomial.fromExpression('2*3', 'q')), '6');
    assert.throws(() => Polynomial.fromExpression('x + 1', 't'), /Not a polynomial in t: it uses x/);
    assert.throws(() => Polynomial.fromExpression('x + y'), /uses x, y/);
    assert.throws(() => Polynomial.variableOf('a*b'), PolynomialError);
    assert.throws(() => Polynomial.variableOf(5), TypeError);
  });

  test('what is not a polynomial is a PolynomialError', () => {
    const cases = ['sin(x)', 'sqrt(4)', '1/x', 'x/x', 'x^-1', 'x^0.5', 'x^x', '2^x', 'x/0', '(x+1)^(1/2)', 'f(x) = x', 'pi * x', 'x^(1-2)'];
    for (const source of cases) assert.throws(() => Polynomial.fromExpression(source), CalcError, source);
    assert.throws(() => Polynomial.fromExpression('sin(x)'), /calls sin\(\)/);
    assert.throws(() => Polynomial.fromExpression('1/x'), /divisor contains x/);
    assert.throws(() => Polynomial.fromExpression('x^0.5'), /not a non-negative integer/);
    assert.throws(() => Polynomial.fromExpression('x/0'), /Division by zero/);
    assert.throws(() => Polynomial.fromExpression('x +'), CalcError); // parse errors propagate
    assert.throws(() => Polynomial.fromExpression('f(x) = x'), /function definition/);
    assert.throws(() => Polynomial.variableOf('f(x) = x'), /function definition/);
    assert.throws(() => Polynomial.fromExpression(5), TypeError);
  });

  test('the degree limit applies', () => {
    assert.equal(Polynomial.fromExpression('(x+1)^200').degree, 200);
    assert.throws(() => Polynomial.fromExpression('(x+1)^201'), PolynomialError);
    assert.throws(() => Polynomial.fromExpression('x^1000000000'), PolynomialError);
  });

  test('expanded expressions evaluate like the expression', () => {
    const source = '(x+2)*(x-3)^2 - 4*x + 1/2';
    const p = Polynomial.fromExpression(source);
    for (const x of [0, 1, -2, '1/3', 5]) {
      const value = Number(x === '1/3' ? 1 / 3 : x);
      const direct = (value + 2) * (value - 3) ** 2 - 4 * value + 0.5;
      assert.ok(Math.abs(p.evaluate(x).toNumber() - direct) < 1e-9);
    }
  });
});

describe('repl :expand (child process)', () => {
  function run(args, ...lines) {
    const result = spawnSync(process.execPath, [REPL, ...args], { input: lines.map((l) => `${l}\n`).join(''), encoding: 'utf8', timeout: 10_000 });
    assert.equal(result.error, undefined);
    return { stdout: result.stdout, stderr: result.stderr };
  }

  test('prints the expanded polynomial in the expression variable', () => {
    const r = run([], ':expand (x+1)^3 - x', ':expand (a-1)*(a+1)', ':expand 2*(3+4)', ':expand x/2 + 1/3', ':expand (t+1)^2 - t^2');
    assert.equal(r.stdout, 'x^3 + 3x^2 + 2x + 1\na^2 - 1\n14\n1/2*x + 1/3\n2t + 1\n');
    assert.equal(r.stderr, '');
  });

  test('errors go to stderr and the session continues', () => {
    const r = run([], ':expand sin(x)', ':expand x + y', ':expand x^-1', ':expand', ':expand (x', '1 + 1');
    assert.equal(r.stdout, '2\n');
    const errors = r.stderr.trim().split('\n');
    assert.equal(errors.length, 5);
    assert.match(errors[0], /calls sin\(\)/);
    assert.match(errors[1], /uses x, y/);
    assert.match(errors[2], /not a non-negative integer/);
    assert.match(errors[3], /Usage: :expand/);
  });

  test('--exact works the same, session variables are ignored, and :help documents it', () => {
    const r = run(['--exact'], 'x = 5', ':expand (x+1)^2', ':help');
    assert.match(r.stdout, /^x = 5\nx\^2 \+ 2x \+ 1\n/);
    assert.match(r.stdout, /:expand <expr>/);
  });
});
