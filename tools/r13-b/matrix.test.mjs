import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { CalcError, Fraction, MAX_MATRIX_SIZE, Matrix, MatrixError } from './calc.mjs';

const M = (text) => Matrix.parse(text);
const str = (value) => String(value);

function makeRandom(seed) {
  let state = seed;
  return (n) => {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    return (state >>> 8) % n;
  };
}

function randomMatrix(rnd, rows, cols, range = 7) {
  return new Matrix(Array.from({ length: rows }, () => Array.from({ length: cols }, () => rnd(2 * range + 1) - range)));
}

describe('construction and access', () => {
  test('entries may be Fractions, BigInts, numbers or strings', () => {
    const m = new Matrix([[1, '1/2'], [0.25, 3n], [new Fraction(2n, 4n), '-0.5']]);
    assert.equal(str(m), '1 1/2; 1/4 3; 1/2 -1/2');
    assert.deepEqual([m.rows, m.cols, m.isSquare], [3, 2, false]);
    assert.equal(str(m.get(1, 0)), '1/4');
    assert.equal(m.get(0, 0) instanceof Fraction, true);
  });

  test('parse reads rows separated by ; or newlines and entries by spaces or commas', () => {
    assert.equal(str(M('1 2; 3 4')), '1 2; 3 4');
    assert.equal(str(M('1, 2\n3, 4\n')), '1 2; 3 4');
    assert.equal(str(M('  1/2   -0.5 ;; 2e1 3 ')), '1/2 -1/2; 20 3');
    assert.ok(Matrix.parse(str(M('1/3 2; -4 5/6'))).equals(M('1/3 2; -4 5/6')), 'toString round-trips through parse');
  });

  test('bad input: TypeError, RangeError or SyntaxError', () => {
    assert.throws(() => new Matrix('1 2'), TypeError);
    assert.throws(() => new Matrix([1, 2]), TypeError);
    assert.throws(() => new Matrix([[1, {}]]), TypeError);
    assert.throws(() => new Matrix([[1, null]]), TypeError);
    assert.throws(() => new Matrix([]), RangeError);
    assert.throws(() => new Matrix([[]]), RangeError);
    assert.throws(() => new Matrix([[1, 2], [3]]), RangeError);
    assert.throws(() => new Matrix([[Infinity]]), RangeError);
    assert.throws(() => Matrix.parse(5), TypeError);
    assert.throws(() => Matrix.parse('  '), SyntaxError);
    assert.throws(() => Matrix.parse('1 2; 3'), SyntaxError);
    assert.throws(() => Matrix.parse('1 x'), SyntaxError);
  });

  test('size limit', () => {
    assert.equal(MAX_MATRIX_SIZE, 64);
    assert.equal(Matrix.identity(MAX_MATRIX_SIZE).rows, 64);
    assert.throws(() => Matrix.identity(MAX_MATRIX_SIZE + 1), RangeError);
    assert.throws(() => Matrix.zeros(1, MAX_MATRIX_SIZE + 1), RangeError);
    assert.throws(() => Matrix.identity(0), RangeError);
    assert.throws(() => Matrix.identity(1.5), RangeError);
  });

  test('identity, zeros and get with bad indexes', () => {
    assert.equal(str(Matrix.identity(3)), '1 0 0; 0 1 0; 0 0 1');
    assert.equal(str(Matrix.zeros(2, 3)), '0 0 0; 0 0 0');
    assert.equal(str(Matrix.zeros(2)), '0 0; 0 0');
    for (const [i, j] of [[-1, 0], [0, 2], [2, 0], [0.5, 0], ['0', 0]]) {
      assert.throws(() => M('1 2; 3 4').get(i, j), RangeError, `${i},${j}`);
    }
  });

  test('matrices are immutable and independent of their input and output arrays', () => {
    const rows = [[1, 2], [3, 4]];
    const m = new Matrix(rows);
    rows[0][0] = 99;
    assert.equal(str(m.get(0, 0)), '1');
    m.toArray()[0][0] = 99;
    assert.equal(str(m.get(0, 0)), '1');
    assert.ok(Object.isFrozen(m));
    assert.throws(() => { 'use strict'; m.rows = 5; }, TypeError);
  });

  test('toArray gives Fractions and toNumbers gives approximate numbers', () => {
    const m = M('1/2 3; -1/4 0');
    assert.deepEqual(m.toNumbers(), [[0.5, 3], [-0.25, 0]]);
    assert.ok(m.toArray().flat().every((entry) => entry instanceof Fraction));
  });

  test('equals compares shape and values, not representation', () => {
    assert.ok(M('1/2 1').equals(M('2/4 1')));
    assert.ok(!M('1 2').equals(M('1; 2')));
    assert.ok(!M('1 2').equals(M('1 3')));
    assert.ok(!M('1 2').equals([[1, 2]]));
  });
});

describe('arithmetic', () => {
  test('add, sub and neg', () => {
    assert.equal(str(M('1 2; 3 4').add(M('1/2 0; 0 -4'))), '3/2 2; 3 0');
    assert.equal(str(M('1 2; 3 4').sub(M('1 1; 1 1'))), '0 1; 2 3');
    assert.equal(str(M('1 -2').neg()), '-1 2');
  });

  test('matrix product', () => {
    assert.equal(str(M('1 2; 3 4').mul(M('5 6; 7 8'))), '19 22; 43 50');
    assert.equal(str(M('1 2 3').mul(M('4; 5; 6'))), '32');
    assert.equal(str(M('1; 2').mul(M('3 4'))), '3 4; 6 8');
    assert.equal(str(M('1/2 1/3; 1/4 1/5').mul(Matrix.identity(2))), '1/2 1/3; 1/4 1/5');
  });

  test('scalar product accepts numbers, strings, BigInts and Fractions', () => {
    assert.equal(str(M('1 2; 3 4').mul(2)), '2 4; 6 8');
    assert.equal(str(M('1 2').mul('1/2')), '1/2 1');
    assert.equal(str(M('1 2').mul(0.1)), '1/10 1/5');
    assert.equal(str(M('1 2').mul(3n)), '3 6');
    assert.equal(str(M('3 6').mul(new Fraction(1n, 3n))), '1 2');
    assert.throws(() => M('1 2').mul({}), TypeError);
  });

  test('transpose', () => {
    assert.equal(str(M('1 2 3; 4 5 6').transpose()), '1 4; 2 5; 3 6');
    assert.ok(M('1 2; 3 4').transpose().transpose().equals(M('1 2; 3 4')));
  });

  test('mismatched dimensions are MatrixErrors (a CalcError) with the shapes in the message', () => {
    assert.throws(() => M('1 2').add(M('1; 2')), (e) => e instanceof MatrixError && e instanceof CalcError && /1x2 and a 2x1/.test(e.message));
    assert.throws(() => M('1 2').sub(M('1 2; 3 4')), MatrixError);
    assert.throws(() => M('1 2').mul(M('1 2')), (e) => e instanceof MatrixError && /Cannot multiply a 1x2 and a 1x2/.test(e.message));
    assert.throws(() => M('1 2').add(M('1 2 3')), MatrixError); // same height, different width
    assert.throws(() => M('1 2').add([[1, 2]]), TypeError);
  });

  test('pow: repeated squaring, identity for 0 and the inverse for negative exponents', () => {
    const fib = M('1 1; 1 0');
    assert.equal(str(fib.pow(10)), '89 55; 55 34');
    assert.equal(str(fib.pow(1)), '1 1; 1 0');
    assert.equal(str(fib.pow(0)), '1 0; 0 1');
    assert.equal(str(M('2 1; 1 3').pow(-2)), '2/5 -1/5; -1/5 1/5');
    assert.equal(str(M('2 0; 0 2').pow(100).get(0, 0)), String(2n ** 100n));
    assert.throws(() => fib.pow(0.5), RangeError);
    assert.throws(() => fib.pow(2 ** 60), RangeError);
    assert.throws(() => M('1 2').pow(2), MatrixError);
    assert.throws(() => M('1 2; 2 4').pow(-1), MatrixError);
  });
});

describe('determinant, rank, trace, inverse and solve', () => {
  test('determinant of known matrices', () => {
    const cases = [
      ['5', '5'], ['1 2; 3 4', '-2'], ['2 0 0; 0 3 0; 0 0 4', '24'], ['1 2 3; 4 5 6; 7 8 9', '0'],
      ['0 1; 1 0', '-1'], ['0 2 1; 3 0 0; 0 0 5', '-30'], ['1/2 1/3; 1/4 1/5', '1/60'],
      ['2 -1 0 0; -1 2 -1 0; 0 -1 2 -1; 0 0 -1 2', '5'],
    ];
    for (const [text, det] of cases) assert.equal(str(M(text).determinant()), det, text);
    assert.equal(str(Matrix.identity(10).determinant()), '1');
  });

  test('rank and rref', () => {
    assert.equal(M('1 2; 2 4').rank(), 1);
    assert.equal(M('1 2 3; 4 5 6; 7 8 9').rank(), 2);
    assert.equal(M('0 0; 0 0').rank(), 0);
    assert.equal(M('1 2 3; 4 5 6').rank(), 2);
    assert.equal(M('1; 2; 3').rank(), 1);
    assert.equal(str(M('1 2 3; 4 5 6; 7 8 9').rref()), '1 0 -1; 0 1 2; 0 0 0');
    assert.equal(str(M('0 2; 1 1').rref()), '1 0; 0 1');
    assert.equal(str(M('2 4 6').rref()), '1 2 3');
  });

  test('trace', () => {
    assert.equal(str(M('1 2; 3 4').trace()), '5');
    assert.equal(str(M('1/2 0; 7 1/3').trace()), '5/6');
    assert.throws(() => M('1 2 3').trace(), (e) => e instanceof MatrixError && /square/.test(e.message));
  });

  test('inverse', () => {
    assert.equal(str(M('4 7; 2 6').inverse()), '3/5 -7/10; -1/5 2/5');
    assert.equal(str(M('0 1; 1 0').inverse()), '0 1; 1 0');
    assert.equal(str(M('2').inverse()), '1/2');
    assert.equal(str(M('1 2 3; 0 1 4; 5 6 0').inverse()), '-24 18 5; 20 -15 -4; -5 4 1');
    assert.throws(() => M('1 2; 2 4').inverse(), (e) => e instanceof MatrixError && /singular/.test(e.message));
    assert.throws(() => M('0').inverse(), MatrixError);
    assert.throws(() => M('1 2 3; 4 5 6').inverse(), /square/);
  });

  test('solve a linear system exactly', () => {
    assert.equal(str(M('2 1; 1 3').solve([3, 5])), '4/5; 7/5');
    assert.equal(str(M('1 1 1; 0 2 5; 2 5 -1').solve([6, -4, 27])), '5; 3; -2');
    assert.equal(str(M('0 1; 1 0').solve(['1/2', '1/3'])), '1/3; 1/2');
    assert.equal(str(M('2 0; 0 4').solve(M('2 4; 4 8'))), '1 2; 1 2');
    assert.equal(str(M('0.1 0.2; 0.3 0.4').solve([1, 1])), '-10; 10');
  });

  test('solve errors', () => {
    assert.throws(() => M('1 2; 2 4').solve([1, 2]), /singular/);
    assert.throws(() => M('1 2; 3 4').solve([1, 2, 3]), (e) => e instanceof MatrixError && /3 right-hand-side rows/.test(e.message));
    assert.throws(() => M('1 2; 3 4').solve('12'), TypeError);
    assert.throws(() => M('1 2 3').solve([1]), /square/);
  });

  test('operations on the same matrix do not change it', () => {
    const m = M('1 2; 3 4');
    m.determinant();
    m.inverse();
    m.rref();
    m.solve([1, 1]);
    m.rank();
    assert.equal(str(m), '1 2; 3 4');
  });
});

describe('algebraic laws on random matrices (exact, so equality is exact)', () => {
  test('(AB)C = A(BC), A(B+C) = AB + AC and (AB)^T = B^T A^T', () => {
    const rnd = makeRandom(11);
    for (let i = 0; i < 100; i++) {
      const [p, q, r, s] = [1 + rnd(4), 1 + rnd(4), 1 + rnd(4), 1 + rnd(4)];
      const A = randomMatrix(rnd, p, q);
      const B = randomMatrix(rnd, q, r);
      const C = randomMatrix(rnd, r, s);
      const B2 = randomMatrix(rnd, q, r);
      assert.ok(A.mul(B).mul(C).equals(A.mul(B.mul(C))));
      assert.ok(A.mul(B.add(B2)).equals(A.mul(B).add(A.mul(B2))));
      assert.ok(A.mul(B).transpose().equals(B.transpose().mul(A.transpose())));
    }
  });

  test('det(AB) = det(A) det(B), det(A^T) = det(A), det(kA) = k^n det(A)', () => {
    const rnd = makeRandom(22);
    for (let i = 0; i < 100; i++) {
      const n = 1 + rnd(5);
      const A = randomMatrix(rnd, n, n);
      const B = randomMatrix(rnd, n, n);
      assert.ok(A.mul(B).determinant().equals(A.determinant().mul(B.determinant())));
      assert.ok(A.transpose().determinant().equals(A.determinant()));
      assert.ok(A.mul(3).determinant().equals(A.determinant().mul(new Fraction(3n).pow(n))));
    }
  });

  test('A * inverse(A) = I for every invertible matrix; singular ones throw', () => {
    const rnd = makeRandom(33);
    let invertible = 0;
    let singular = 0;
    for (let i = 0; i < 200; i++) {
      const n = 1 + rnd(5);
      const A = randomMatrix(rnd, n, n, 2); // small entries: some singular
      if (A.determinant().isZero()) {
        assert.throws(() => A.inverse(), MatrixError);
        assert.ok(A.rank() < n);
        singular++;
      } else {
        const inv = A.inverse();
        assert.ok(A.mul(inv).equals(Matrix.identity(n)));
        assert.ok(inv.mul(A).equals(Matrix.identity(n)));
        assert.ok(inv.inverse().equals(A));
        assert.equal(A.rank(), n);
        invertible++;
      }
    }
    assert.ok(invertible > 50 && singular > 10, `${invertible} invertible, ${singular} singular`);
  });

  test('solve returns x with A x = b', () => {
    const rnd = makeRandom(44);
    let solved = 0;
    for (let i = 0; i < 200; i++) {
      const n = 1 + rnd(5);
      const A = randomMatrix(rnd, n, n);
      const b = randomMatrix(rnd, n, 2);
      if (A.determinant().isZero()) {
        assert.throws(() => A.solve(b), MatrixError);
        continue;
      }
      assert.ok(A.mul(A.solve(b)).equals(b));
      solved++;
    }
    assert.ok(solved > 100, `${solved} solved`);
  });

  test('rank is invariant under transpose and tr(AB) = tr(BA)', () => {
    const rnd = makeRandom(55);
    for (let i = 0; i < 100; i++) {
      const [p, q] = [1 + rnd(4), 1 + rnd(4)];
      const A = randomMatrix(rnd, p, q, 3);
      const B = randomMatrix(rnd, q, p, 3);
      assert.equal(A.rank(), A.transpose().rank());
      assert.ok(A.rank() <= Math.min(p, q));
      assert.ok(A.mul(B).trace().equals(B.mul(A).trace()));
    }
  });

  test('exactness: no rounding error where floating point has it', () => {
    const m = M('0.1 0.2; 0.3 0.4');
    assert.equal(str(m.mul(M('3; 1')).get(0, 0)), '1/2');
    assert.equal(str(M('1/3 1/3; 1/3 1/3').add(M('1/3 1/3; 1/3 1/3')).add(M('1/3 1/3; 1/3 1/3')).get(1, 1)), '1');
    const hilbert = new Matrix(Array.from({ length: 8 }, (_, i) => Array.from({ length: 8 }, (_, j) => new Fraction(1n, BigInt(i + j + 1)))));
    assert.ok(hilbert.mul(hilbert.inverse()).equals(Matrix.identity(8)));
    assert.equal(str(hilbert.inverse().get(0, 0)), '64');
  });
});
