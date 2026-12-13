import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Matrix, Fraction } from './calc.mjs';

const M = (rows) => Matrix.from(rows);
const str = (m) => m.toString();

// ------------------------------------------------------------ construction

test('Matrix.from accepts numbers, strings, BigInts and Fractions', () => {
  const m = M([[1, '1/2', 0.25], [2n, new Fraction(3n, 6n), '-3']]);
  assert.deepEqual([m.rows, m.cols], [2, 3]);
  assert.equal(str(m), '[[1, 1/2, 1/4], [2, 1/2, -3]]');
  assert.ok(m.get(1, 1) instanceof Fraction);
  assert.equal(Matrix.from(m), m);
});

test('Matrix rejects malformed shapes and cells', () => {
  assert.throws(() => M('abc'), TypeError);
  assert.throws(() => M([1, 2]), TypeError);
  assert.throws(() => M([]), RangeError);
  assert.throws(() => M([[]]), RangeError);
  assert.throws(() => M([[1, 2], [3]]), RangeError);
  assert.throws(() => M([[1, 'abc']]), SyntaxError);
  assert.throws(() => M([[NaN]]), RangeError);
  assert.throws(() => M([[{}]]), TypeError);
});

test('Matrix.get and toArray expose entries without allowing mutation', () => {
  const m = M([[1, 2], [3, 4]]);
  assert.equal(m.get(1, 0).toString(), '3');
  for (const [i, j] of [[2, 0], [0, 2], [-1, 0], [0.5, 0]]) assert.throws(() => m.get(i, j), RangeError);
  const copy = m.toArray();
  copy[0][0] = null;
  copy.pop();
  assert.equal(str(m), '[[1, 2], [3, 4]]');
  assert.ok(Object.isFrozen(m));
});

test('Matrix.identity and Matrix.zeros', () => {
  assert.equal(str(Matrix.identity(3)), '[[1, 0, 0], [0, 1, 0], [0, 0, 1]]');
  assert.equal(str(Matrix.zeros(2, 3)), '[[0, 0, 0], [0, 0, 0]]');
  assert.equal(str(Matrix.zeros(2)), '[[0, 0], [0, 0]]');
  for (const bad of [0, -1, 1.5, '2']) assert.throws(() => Matrix.identity(bad), RangeError);
  assert.throws(() => Matrix.zeros(2, 0), RangeError);
});

test('Matrix.parse reads bracket notation', () => {
  assert.equal(str(Matrix.parse('[[1, 2], [3, 4]]')), '[[1, 2], [3, 4]]');
  assert.equal(str(Matrix.parse('  [[1,2],[3,4]]  ')), '[[1, 2], [3, 4]]');
  assert.equal(str(Matrix.parse('[[5]]')), '[[5]]');
  assert.equal(str(Matrix.parse('[[1/2, 0.5, -2e1]]')), '[[1/2, 1/2, -20]]');
});

test('Matrix.parse reads semicolon notation', () => {
  assert.equal(str(Matrix.parse('1 2; 3 4')), '[[1, 2], [3, 4]]');
  assert.equal(str(Matrix.parse('1, 2 ; 3,4')), '[[1, 2], [3, 4]]');
  assert.equal(str(Matrix.parse('1/2 0.25')), '[[1/2, 1/4]]');
});

test('Matrix.parse rejects malformed text', () => {
  assert.throws(() => Matrix.parse(5), TypeError);
  assert.throws(() => Matrix.parse('[1, 2]'), SyntaxError);
  assert.throws(() => Matrix.parse('[[1, 2], [3]]'), RangeError);
  assert.throws(() => Matrix.parse('[[1, x]]'), SyntaxError);
  assert.throws(() => Matrix.parse(''), SyntaxError);
});

// -------------------------------------------------------------- arithmetic

test('add and sub work entry by entry and check sizes', () => {
  const a = M([[1, 2], [3, 4]]);
  const b = M([[10, 20], [30, 40]]);
  assert.equal(str(a.add(b)), '[[11, 22], [33, 44]]');
  assert.equal(str(b.sub(a)), '[[9, 18], [27, 36]]');
  assert.equal(str(a.add([[1, 1], [1, 1]])), '[[2, 3], [4, 5]]');
  assert.throws(() => a.add(M([[1, 2, 3]])), /Cannot add a 2x2 and a 1x3 matrix/);
  assert.throws(() => a.sub(M([[1], [2]])), RangeError);
});

test('mul by a scalar scales every entry', () => {
  const a = M([[1, 2], [3, 4]]);
  assert.equal(str(a.mul(2)), '[[2, 4], [6, 8]]');
  assert.equal(str(a.mul('1/2')), '[[1/2, 1], [3/2, 2]]');
  assert.equal(str(a.mul(new Fraction(-1n))), '[[-1, -2], [-3, -4]]');
  assert.equal(str(a.mul(0n)), '[[0, 0], [0, 0]]');
});

test('mul multiplies matrices, including non-square shapes', () => {
  const a = M([[1, 2, 3], [4, 5, 6]]);
  const b = M([[7, 8], [9, 10], [11, 12]]);
  assert.equal(str(a.mul(b)), '[[58, 64], [139, 154]]');
  assert.equal(str(b.mul(a)), '[[39, 54, 69], [49, 68, 87], [59, 82, 105]]');
  assert.throws(() => a.mul(a), /Cannot multiply a 2x3 matrix by a 2x3 matrix/);
});

test('the identity matrix is neutral for multiplication', () => {
  const a = M([[1, 2, 3], [4, 5, 6], [7, 8, 10]]);
  assert.ok(a.mul(Matrix.identity(3)).equals(a));
  assert.ok(Matrix.identity(3).mul(a).equals(a));
});

test('transpose swaps rows and columns', () => {
  const a = M([[1, 2, 3], [4, 5, 6]]);
  assert.equal(str(a.transpose()), '[[1, 4], [2, 5], [3, 6]]');
  assert.ok(a.transpose().transpose().equals(a));
});

test('trace sums the diagonal of a square matrix', () => {
  assert.equal(M([[1, 2], [3, 4]]).trace().toString(), '5');
  assert.equal(M([['1/2', 0], [0, '1/3']]).trace().toString(), '5/6');
  assert.throws(() => M([[1, 2, 3]]).trace(), /trace needs a square matrix, got 1x3/);
});

// ------------------------------------------------- determinant and inverse

test('determinant: small matrices, including row swaps', () => {
  assert.equal(M([[7]]).determinant().toString(), '7');
  assert.equal(M([[1, 2], [3, 4]]).determinant().toString(), '-2');
  assert.equal(M([[0, 1], [1, 0]]).determinant().toString(), '-1');
  assert.equal(M([[2, -1, 0], [-1, 2, -1], [0, -1, 2]]).determinant().toString(), '4');
  assert.equal(M([[0, 2, 1], [1, 0, 3], [4, 1, 0]]).determinant().toString(), '25');
});

test('determinant is exact for fractions', () => {
  assert.equal(M([['1/2', '1/3'], ['1/4', '1/5']]).determinant().toString(), '1/60');
  assert.equal(M([[0.1, 0.2], [0.3, 0.4]]).determinant().toString(), '-1/50');
});

test('determinant: singular matrices give zero, non-square matrices are rejected', () => {
  assert.equal(M([[1, 2], [2, 4]]).determinant().toString(), '0');
  assert.equal(M([[1, 2, 3], [4, 5, 6], [7, 8, 9]]).determinant().toString(), '0');
  assert.equal(M([[0, 0], [0, 0]]).determinant().toString(), '0');
  assert.throws(() => M([[1, 2, 3], [4, 5, 6]]).determinant(), /needs a square matrix, got 2x3/);
});

test('inverse is exact', () => {
  assert.equal(str(M([[4, 7], [2, 6]]).inverse()), '[[3/5, -7/10], [-1/5, 2/5]]');
  const tri = M([[2, -1, 0], [-1, 2, -1], [0, -1, 2]]).inverse();
  assert.equal(str(tri), '[[3/4, 1/2, 1/4], [1/2, 1, 1/2], [1/4, 1/2, 3/4]]');
  assert.equal(str(M([[0, 1], [1, 0]]).inverse()), '[[0, 1], [1, 0]]');
});

test('inverse rejects singular and non-square matrices', () => {
  assert.throws(() => M([[1, 2], [2, 4]]).inverse(), /Matrix is singular/);
  assert.throws(() => M([[0]]).inverse(), RangeError);
  assert.throws(() => M([[1, 2, 3]]).inverse(), /needs a square matrix/);
});

// ------------------------------------------------------------------ pow

test('pow uses repeated squaring and stays exact beyond 2^53', () => {
  const fib = M([[1, 1], [1, 0]]);
  assert.equal(str(fib.pow(10)), '[[89, 55], [55, 34]]');
  assert.equal(str(fib.pow(90)), '[[4660046610375530309, 2880067194370816120], [2880067194370816120, 1779979416004714189]]');
  assert.equal(str(fib.pow(1)), str(fib));
  assert.equal(str(fib.pow(0)), '[[1, 0], [0, 1]]');
  assert.equal(str(fib.pow(10n)), str(fib.pow(10)));
});

test('pow with a negative exponent uses the inverse', () => {
  const a = M([[2, 0], [0, 4]]);
  assert.equal(str(a.pow(-1)), '[[1/2, 0], [0, 1/4]]');
  assert.equal(str(a.pow(-2)), '[[1/4, 0], [0, 1/16]]');
  assert.ok(a.pow(3).mul(a.pow(-3)).equals(Matrix.identity(2)));
});

test('pow rejects bad matrices and exponents', () => {
  assert.throws(() => M([[1, 2, 3]]).pow(2), RangeError);
  assert.throws(() => M([[1, 2], [3, 4]]).pow(1.5), TypeError);
  assert.throws(() => M([[1, 2], [3, 4]]).pow('2'), TypeError);
  assert.throws(() => M([[1, 2], [2, 4]]).pow(-1), /singular/);
});

// ------------------------------------------------------- rank, rref, solve

test('rref and rank', () => {
  const a = M([[1, 2, 3], [4, 5, 6], [7, 8, 9]]);
  assert.equal(str(a.rref()), '[[1, 0, -1], [0, 1, 2], [0, 0, 0]]');
  assert.equal(a.rank(), 2);
  assert.equal(M([[1, 2], [3, 4]]).rank(), 2);
  assert.equal(M([[0, 0], [0, 0]]).rank(), 0);
  assert.equal(M([[1, 2, 3], [2, 4, 6]]).rank(), 1);
  assert.equal(str(M([[2, 4], [1, 3]]).rref()), '[[1, 0], [0, 1]]');
});

test('solve finds the exact solution of a linear system', () => {
  const a = M([[2, 1], [1, 3]]);
  assert.equal(str(a.solve([[3], [5]])), '[[4/5], [7/5]]');
  assert.equal(str(a.solve([3, 5])), '[[4/5], [7/5]]'); // a plain array is a column vector
  assert.equal(str(a.solve(M([[3, 1], [5, 0]]))), '[[4/5, 3/5], [7/5, -1/5]]'); // several right-hand sides
  const big = M([[2, 1, -1], [-3, -1, 2], [-2, 1, 2]]);
  assert.equal(str(big.solve([8, -11, -3])), '[[2], [3], [-1]]');
});

test('solve rejects singular systems and shape mismatches', () => {
  assert.throws(() => M([[1, 2], [2, 4]]).solve([1, 2]), /singular/);
  assert.throws(() => M([[1, 2], [3, 4]]).solve([1, 2, 3]), /Right-hand side has 3 rows but the matrix has 2/);
  assert.throws(() => M([[1, 2, 3]]).solve([1]), /needs a square matrix/);
});

// ---------------------------------------------------------------- output

test('equals, toString and toJSON', () => {
  const a = M([[1, '1/2'], [0.5, 2]]);
  assert.ok(a.equals(M([[1, 0.5], ['1/2', 2]])));
  assert.ok(!a.equals(M([[1, 0.5], [0.5, 3]])));
  assert.ok(!a.equals(M([[1, 0.5]])));
  assert.ok(!a.equals([[1, 0.5], [0.5, 2]]));
  assert.equal(JSON.stringify({ a }), '{"a":[["1","1/2"],["1/2","2"]]}');
});

test('pretty aligns columns', () => {
  assert.equal(M([[1, 2], [3, 4]]).pretty(), '[ 1  2 ]\n[ 3  4 ]');
  assert.equal(M([[1, '1/2'], [-3, 4]]).pretty(), '[  1  1/2 ]\n[ -3    4 ]');
  assert.equal(M([[5]]).pretty(), '[ 5 ]');
});

test('operations never modify their operands', () => {
  const a = M([[1, 2], [3, 4]]);
  const b = M([[5, 6], [7, 8]]);
  a.add(b); a.sub(b); a.mul(b); a.mul(3); a.pow(3); a.transpose(); a.inverse(); a.rref(); a.determinant(); a.solve([1, 2]);
  assert.equal(str(a), '[[1, 2], [3, 4]]');
  assert.equal(str(b), '[[5, 6], [7, 8]]');
});

// ------------------------------------------------------------ properties

function randomMatrices(count, size, seed = 2024) {
  let state = seed;
  const next = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
  const make = () => M(Array.from({ length: size }, () => Array.from({ length: size }, () => Math.floor(next() * 11) - 5)));
  return Array.from({ length: count }, make);
}

test('property: A * inverse(A) = I, det(AB) = det(A) det(B), det(A^T) = det(A), (AB)^T = B^T A^T', () => {
  const mats = randomMatrices(60, 3);
  let invertible = 0;
  for (let i = 0; i + 1 < mats.length; i += 2) {
    const [a, b] = [mats[i], mats[i + 1]];
    assert.ok(a.mul(b).determinant().equals(a.determinant().mul(b.determinant())), 'det(AB)');
    assert.ok(a.transpose().determinant().equals(a.determinant()), 'det(A^T)');
    assert.ok(a.mul(b).transpose().equals(b.transpose().mul(a.transpose())), '(AB)^T');
    assert.ok(a.add(b).sub(b).equals(a), 'A + B - B');
    if (a.determinant().sign !== 0) {
      invertible++;
      assert.ok(a.mul(a.inverse()).equals(Matrix.identity(3)), 'A A^-1');
      assert.ok(a.inverse().mul(a).equals(Matrix.identity(3)), 'A^-1 A');
      assert.ok(a.inverse().determinant().equals(Fraction.from(1).div(a.determinant())), 'det(A^-1)');
    } else {
      assert.throws(() => a.inverse(), /singular/);
      assert.ok(a.rank() < 3);
    }
  }
  assert.ok(invertible >= 10, `only ${invertible} invertible samples`);
});

test('property: solve returns x with A x = b', () => {
  const mats = randomMatrices(40, 3, 7);
  let solved = 0;
  for (const a of mats) {
    if (a.determinant().sign === 0) continue;
    const b = M([[1], [-2], [3]]);
    assert.ok(a.mul(a.solve(b)).equals(b));
    solved++;
  }
  assert.ok(solved >= 10);
});

// ------------------------------------------------------------------ REPL

const REPL = fileURLToPath(new URL('./repl.mjs', import.meta.url));
const runRepl = (...input) => {
  const r = spawnSync(process.execPath, [REPL], { input: `${input.join('\n')}\n`, encoding: 'utf8', timeout: 10_000 });
  return { code: r.status, out: r.stdout.split('\n').filter(Boolean), err: r.stderr.split('\n').filter(Boolean) };
};

test('REPL :matrix evaluates exact matrix operations', () => {
  const { code, out, err } = runRepl(
    ':matrix det [[1, 2], [3, 4]]',
    ':matrix trace [[1,2],[3,4]]',
    ':matrix rank [[1,2],[2,4]]',
    ':matrix inv [[4,7],[2,6]]',
    ':matrix transpose [[1,2,3],[4,5,6]]',
    ':matrix mul [[1,2],[3,4]] [[0,1],[1,0]]',
    ':matrix mul [[1,2],[3,4]] 1/2',
    ':matrix add [[1,2],[3,4]] [[1,1],[1,1]]',
    ':matrix pow [[1,1],[1,0]] 10',
    ':matrix solve [[2,1],[1,3]] [[3],[5]]',
    ':history',
  );
  assert.equal(code, 0);
  assert.deepEqual(err, []);
  assert.deepEqual(out, [
    '-2', '5', '1',
    '[  3/5  -7/10 ]', '[ -1/5    2/5 ]',
    '[ 1  4 ]', '[ 2  5 ]', '[ 3  6 ]',
    '[ 2  1 ]', '[ 4  3 ]',
    '[ 1/2  1 ]', '[ 3/2  2 ]',
    '[ 2  3 ]', '[ 4  5 ]',
    '[ 89  55 ]', '[ 55  34 ]',
    '[ 4/5 ]', '[ 7/5 ]',
    '(no history)',
  ]);
});

test('REPL :matrix reports usage problems and math errors', () => {
  const { code, out, err } = runRepl(
    ':matrix',
    ':matrix foo [[1]]',
    ':matrix det',
    ':matrix add [[1]]',
    ':matrix inv [[1,2],[2,4]]',
    ':matrix det [[1,2,3]]',
    ':matrix pow [[1,1],[1,0]] 1.5',
    ':matrix mul [[1,2]] [[1,2]]',
    ':matrix det [[1,x]]',
  );
  assert.equal(code, 0);
  assert.deepEqual(out, []);
  assert.equal(err.length, 9);
  assert.match(err[0], /usage: :matrix <op>/);
  assert.match(err[1], /unknown matrix operation "foo"/);
  assert.match(err[2], /^error: "det" needs 1 operand, got 0$/);
  assert.match(err[3], /"add" needs 2 operands, got 1/);
  assert.match(err[4], /Matrix is singular/);
  assert.match(err[5], /determinant needs a square matrix/);
  assert.match(err[6], /exponent must be an integer/);
  assert.match(err[7], /Cannot multiply a 1x2 matrix by a 1x2 matrix/);
  assert.match(err[8], /Invalid fraction/);
});
