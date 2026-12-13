import test from 'node:test';
import assert from 'node:assert/strict';
import { Fraction, Matrix } from './calc.mjs';

const M = (text) => Matrix.parse(text);
const str = (m) => m.toString();
const f = (n, d = 1n) => new Fraction(BigInt(n), BigInt(d));

// ------------------------------------------------------------ construction

test('Matrix: built from numbers, strings, BigInts and Fractions', () => {
  const m = new Matrix([[1, '1/2'], [0.25, 3n]]);
  assert.equal(str(m), '1 1/2; 1/4 3');
  assert.equal(m.rows, 2);
  assert.equal(m.cols, 2);
  assert.ok(m.get(0, 1) instanceof Fraction);
  assert.equal(new Matrix([[f(1, 3)]]).get(0, 0).toString(), '1/3');
});

test('Matrix: rejects bad shapes and entries', () => {
  assert.throws(() => new Matrix([]), RangeError);
  assert.throws(() => new Matrix([[]]), RangeError);
  assert.throws(() => new Matrix([[1, 2], [3]]), /rectangular/);
  assert.throws(() => new Matrix('1 2'), TypeError);
  assert.throws(() => new Matrix([1, 2]), TypeError);
  assert.throws(() => new Matrix([[1, NaN]]), RangeError);
  assert.throws(() => new Matrix([[{}]]), TypeError);
});

test('Matrix: parse accepts semicolons, newlines, commas, fractions and decimals', () => {
  assert.equal(str(M('1 2; 3 4')), '1 2; 3 4');
  assert.equal(str(M('1, 2\n3, 4')), '1 2; 3 4');
  assert.equal(str(M('  1/2   .25 ; -3 1e2 ;')), '1/2 1/4; -3 100');
  assert.throws(() => M(''), RangeError);
  assert.throws(() => M('1 2; 3'), RangeError);
  assert.throws(() => M('1 x'), SyntaxError);
  assert.throws(() => Matrix.parse(5), TypeError);
});

test('Matrix: identity and zeros', () => {
  assert.equal(str(Matrix.identity(3)), '1 0 0; 0 1 0; 0 0 1');
  assert.equal(str(Matrix.zeros(2, 3)), '0 0 0; 0 0 0');
  assert.throws(() => Matrix.identity(0), RangeError);
  assert.throws(() => Matrix.zeros(1, 2.5), RangeError);
});

test('Matrix: immutable, with copies handed out by toArray', () => {
  const source = [[1, 2], [3, 4]];
  const m = new Matrix(source);
  source[0][0] = 99;
  assert.equal(m.get(0, 0).toString(), '1');
  const copy = m.toArray();
  copy[0][0] = null;
  assert.equal(m.get(0, 0).toString(), '1');
  assert.ok(Object.isFrozen(m) && Object.isFrozen(m.data) && Object.isFrozen(m.data[0]));
  assert.deepEqual(M('1/2 3; 5 0.25').toNumbers(), [[0.5, 3], [5, 0.25]]);
});

test('Matrix: get checks its indices; equals compares shape and values', () => {
  const m = M('1 2; 3 4');
  assert.equal(m.get(1, 0).toString(), '3');
  assert.throws(() => m.get(2, 0), /outside a 2x2 matrix/);
  assert.throws(() => m.get(-1, 0), RangeError);
  assert.throws(() => m.get(0, 0.5), RangeError);
  assert.ok(m.equals(M('2/2 4/2; 3 8/2')));
  assert.ok(!m.equals(M('1 2; 3 5')));
  assert.ok(!m.equals(M('1 2 3; 4 5 6')));
  assert.ok(!m.equals([[1, 2], [3, 4]]));
});

// -------------------------------------------------------------- arithmetic

test('Matrix: add, sub, scale and neg', () => {
  const a = M('1 2; 3 4');
  const b = M('1/2 0; 1 1');
  assert.equal(str(a.add(b)), '3/2 2; 4 5');
  assert.equal(str(a.sub(b)), '1/2 2; 2 3');
  assert.equal(str(a.scale('1/2')), '1/2 1; 3/2 2');
  assert.equal(str(a.scale(0.5)), '1/2 1; 3/2 2');
  assert.equal(str(a.neg()), '-1 -2; -3 -4');
  assert.throws(() => a.add(M('1 2 3')), /Cannot add a 2x2 and a 1x3 matrix/);
  assert.throws(() => a.sub(M('1')), RangeError);
  assert.throws(() => a.add([[1, 2], [3, 4]]), TypeError);
});

test('Matrix: product of square and rectangular matrices', () => {
  assert.equal(str(M('1 2; 3 4').mul(M('0 1; 1 0'))), '2 1; 4 3');
  assert.equal(str(M('1 2 3; 4 5 6').mul(M('1 0; 0 1; 1 1'))), '4 5; 10 11');
  assert.equal(str(M('1 2; 3 4').mul(Matrix.identity(2))), '1 2; 3 4');
  assert.throws(() => M('1 2 3; 4 5 6').mul(M('1 2 3; 4 5 6')), /Cannot multiply a 2x3 by a 2x3 matrix/);
  assert.throws(() => M('1 2').mul(5), TypeError);
});

test('Matrix: transpose and trace', () => {
  assert.equal(str(M('1 2 3; 4 5 6').transpose()), '1 4; 2 5; 3 6');
  assert.ok(M('1 2; 3 4').transpose().transpose().equals(M('1 2; 3 4')));
  assert.equal(M('1 2; 3 4').trace().toString(), '5');
  assert.throws(() => M('1 2 3').trace(), /trace needs a square matrix, got 1x3/);
});

test('Matrix: integer powers, including 0 and negatives', () => {
  const fib = M('1 1; 1 0');
  assert.equal(str(fib.pow(10)), '89 55; 55 34');
  assert.equal(str(fib.pow(0)), '1 0; 0 1');
  assert.equal(str(fib.pow(1)), '1 1; 1 0');
  assert.equal(str(fib.pow(-1)), '0 1; 1 -1');
  assert.ok(fib.pow(-3).mul(fib.pow(3)).equals(Matrix.identity(2)));
  assert.throws(() => fib.pow(0.5), TypeError);
  assert.throws(() => M('1 2 3').pow(2), RangeError);
  assert.throws(() => M('1 2; 2 4').pow(-1), /singular/);
});

// ------------------------------------------------- determinant and inverse

test('Matrix: determinants', () => {
  assert.equal(M('5').det().toString(), '5');
  assert.equal(M('1 2; 3 4').det().toString(), '-2');
  assert.equal(M('2 0 1; 1 3 2; 1 1 4').det().toString(), '18');
  assert.equal(M('1 2; 2 4').det().toString(), '0');
  assert.equal(M('0 1; 1 0').det().toString(), '-1'); // needs a row swap
  assert.equal(Matrix.identity(4).det().toString(), '1');
  assert.throws(() => M('1 2 3; 4 5 6').det(), /determinant needs a square matrix/);
});

test('Matrix: the Hilbert matrix has an exact determinant and inverse', () => {
  const hilbert = M('1 1/2 1/3; 1/2 1/3 1/4; 1/3 1/4 1/5');
  assert.equal(hilbert.det().toString(), '1/2160');
  assert.equal(str(hilbert.inverse()), '9 -36 30; -36 192 -180; 30 -180 180');
  assert.ok(hilbert.mul(hilbert.inverse()).equals(Matrix.identity(3)));
});

test('Matrix: inverse of a 2x2 and of singular matrices', () => {
  assert.equal(str(M('1 2; 3 4').inverse()), '-2 1; 3/2 -1/2');
  assert.equal(str(M('4').inverse()), '1/4');
  assert.throws(() => M('1 2; 2 4').inverse(), /The matrix is singular/);
  assert.throws(() => M('0 0; 0 0').inverse(), RangeError);
  assert.throws(() => M('1 2 3').inverse(), /inverse needs a square matrix/);
});

// ------------------------------------------- rref, rank, nullspace, solve

test('Matrix: reduced row echelon form and pivots', () => {
  const { matrix, pivots } = M('1 2 3; 4 5 6; 7 8 9').rref();
  assert.equal(str(matrix), '1 0 -1; 0 1 2; 0 0 0');
  assert.deepEqual(pivots, [0, 1]);
  assert.equal(str(M('0 2; 0 4').rref().matrix), '0 1; 0 0');
  assert.deepEqual(M('0 2; 0 4').rref().pivots, [1]);
  assert.equal(str(M('2 4 6').rref().matrix), '1 2 3');
});

test('Matrix: rank', () => {
  assert.equal(M('1 2 3; 4 5 6; 7 8 9').rank(), 2);
  assert.equal(Matrix.identity(5).rank(), 5);
  assert.equal(Matrix.zeros(3, 4).rank(), 0);
  assert.equal(M('1 2; 2 4; 3 6').rank(), 1);
  assert.equal(M('1 0 0 0; 0 1 0 0').rank(), 2);
});

test('Matrix: nullspace basis', () => {
  const a = M('1 2 3; 4 5 6; 7 8 9');
  const basis = a.nullspace();
  assert.deepEqual(basis.map(str), ['1; -2; 1']);
  for (const v of basis) assert.ok(a.mul(v).equals(Matrix.zeros(3, 1)));
  assert.deepEqual(Matrix.identity(3).nullspace(), []);
  assert.equal(Matrix.zeros(2, 3).nullspace().length, 3);
  assert.deepEqual(M('1 1 1 1').nullspace().map(str), ['-1; 1; 0; 0', '-1; 0; 1; 0', '-1; 0; 0; 1']);
});

test('Matrix: solving linear systems exactly', () => {
  assert.equal(str(M('2 1; 1 3').solve([3, 5])), '4/5; 7/5');
  assert.equal(str(M('2 1; 1 3').solve(M('3 1; 5 0'))), '4/5 3/5; 7/5 -1/5');
  assert.equal(str(M('1 1 1; 0 2 5; 2 5 -1').solve(['6', '-4', '27'])), '5; 3; -2');
  const a = M('1 1/2 1/3; 1/2 1/3 1/4; 1/3 1/4 1/5');
  assert.ok(a.mul(a.solve([1, 2, 3])).equals(M('1; 2; 3')));
});

test('Matrix: solve errors', () => {
  assert.throws(() => M('1 2; 2 4').solve([1, 2]), /singular/);
  assert.throws(() => M('1 2 3; 4 5 6').solve([1, 2]), /solve needs a square matrix/);
  assert.throws(() => M('1 0; 0 1').solve([1, 2, 3]), /right-hand side has 3 rows but the matrix has 2/);
  assert.throws(() => M('1 0; 0 1').solve('1 2'), TypeError);
});

// ----------------------------------------------------------- text and props

test('Matrix: toString round-trips through parse', () => {
  for (const text of ['1', '1 2; 3 4', '1/2 -3/4; 5 0', '1 2 3', '-1; 2; 1/3']) {
    assert.equal(str(M(text)), text);
    assert.ok(M(str(M(text))).equals(M(text)));
  }
});

test('Matrix: pretty prints an aligned grid', () => {
  assert.equal(M('1 1/2; 3 4').pretty(), '[ 1  1/2 ]\n[ 3    4 ]');
  assert.equal(M('-10 2; 3 -4').pretty(), '[ -10   2 ]\n[   3  -4 ]');
  assert.equal(M('7').pretty(), '[ 7 ]');
});

// --------------------------------------------------------------- properties

test('Matrix: random integer matrices satisfy the algebraic identities', () => {
  let seed = 2024;
  const rand = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const random = (n, m) => new Matrix(Array.from({ length: n }, () => Array.from({ length: m }, () => Math.floor(rand() * 11) - 5)));

  for (let round = 0; round < 40; round++) {
    const n = 2 + Math.floor(rand() * 3);
    const a = random(n, n);
    const b = random(n, n);
    assert.ok(a.det().mul(b.det()).equals(a.mul(b).det()), 'det(AB) = det(A) det(B)');
    assert.ok(a.det().equals(a.transpose().det()), 'det(A) = det(A^T)');
    assert.ok(a.add(b).trace().equals(a.trace().add(b.trace())), 'trace is additive');
    assert.ok(a.mul(b).transpose().equals(b.transpose().mul(a.transpose())), '(AB)^T = B^T A^T');
    if (a.det().isZero()) {
      assert.ok(a.rank() < n);
      assert.ok(a.nullspace().length >= 1);
      assert.throws(() => a.inverse(), RangeError);
    } else {
      assert.equal(a.rank(), n);
      assert.ok(a.mul(a.inverse()).equals(Matrix.identity(n)), 'A A^-1 = I');
      assert.ok(a.inverse().mul(a).equals(Matrix.identity(n)));
      const x = random(n, 1);
      assert.ok(a.solve(a.mul(x)).equals(x), 'solve recovers x');
    }
  }
});

test('Matrix: rank-nullity holds and null vectors are annihilated', () => {
  for (const [rows, cols, text] of [
    [3, 3, '1 2 3; 2 4 6; 1 0 1'], [2, 4, '1 0 2 3; 0 1 1 1'], [4, 2, '1 2; 2 4; 3 6; 0 0'], [3, 4, '0 0 0 0; 0 0 0 0; 0 0 0 1'],
  ]) {
    const a = M(text);
    assert.equal(a.rows, rows);
    assert.equal(a.cols, cols);
    const basis = a.nullspace();
    assert.equal(a.rank() + basis.length, cols);
    for (const v of basis) assert.ok(a.mul(v).equals(Matrix.zeros(rows, 1)));
  }
});
