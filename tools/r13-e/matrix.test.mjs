import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  parseMatrix,
  formatMatrix,
  identityMatrix,
  transpose,
  matrixAdd,
  matrixMultiply,
  determinant,
  inverse,
  solveLinear,
  rank,
  CalcError,
  EvaluationError,
  MatrixError,
  ParseError,
} from './calc.mjs';

const REPL = fileURLToPath(new URL('./repl.mjs', import.meta.url));
const runRepl = (input, args = []) => {
  const r = spawnSync(process.execPath, [REPL, ...args], { input, encoding: 'utf8', timeout: 20_000 });
  assert.equal(r.error, undefined);
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
};

const closeTo = (a, b, tolerance = 1e-9) => {
  assert.equal(a.length, b.length);
  a.forEach((row, i) => {
    assert.equal(row.length, b[i].length);
    row.forEach((x, j) => assert.ok(Math.abs(x - b[i][j]) <= tolerance, `[${i}][${j}]: ${x} vs ${b[i][j]}`));
  });
};

test('parseMatrix reads rows separated by ; and entries separated by ,', () => {
  assert.deepEqual(parseMatrix('[1, 2; 3, 4]'), [[1, 2], [3, 4]]);
  assert.deepEqual(parseMatrix('[5]'), [[5]]);
  assert.deepEqual(parseMatrix('  [ 1 , 2 , 3 ]  '), [[1, 2, 3]]);
  assert.deepEqual(parseMatrix('[1; 2; 3]'), [[1], [2], [3]]);
  assert.deepEqual(parseMatrix('[-1.5, 2e2; .5, 0]'), [[-1.5, 200], [0.5, 0]]);
});

test('entries are calculator expressions with variables and functions', () => {
  assert.deepEqual(parseMatrix('[1 + 1, 2 * 3; sqrt(16), min(1, 2)]'), [[2, 6], [4, 1]]);
  assert.deepEqual(parseMatrix('[x, x^2; -x, 0]', { vars: { x: 3 } }), [[3, 9], [-3, 0]]);
  const functions = new Map();
  parseMatrix('[1]', { functions });
  assert.throws(() => parseMatrix('[y]'), EvaluationError);
  assert.throws(() => parseMatrix('[1 +]'), ParseError);
});

test('parseMatrix rejects malformed matrices with a MatrixError', () => {
  for (const bad of ['1, 2', '[1, 2', '[[1, 2]]', '[]', '[1, 2; 3]', '[1, , 2]', '[1, 2;]', '[;]', '']) {
    assert.throws(() => parseMatrix(bad), (err) => err instanceof MatrixError && err instanceof CalcError, JSON.stringify(bad));
  }
  assert.throws(() => parseMatrix('[1, 2; 3]'), /rows must all have the same length/);
  assert.throws(() => parseMatrix('1, 2'), /expected a matrix such as "\[1, 2; 3, 4\]"/);
  assert.throws(() => parseMatrix(5), TypeError);
});

test('formatMatrix aligns columns, and inline gives the parseable form', () => {
  assert.equal(formatMatrix([[1, 2], [3, 4]]), '| 1  2 |\n| 3  4 |');
  assert.equal(formatMatrix([[1, -20], [300, 4]]), '|   1  -20 |\n| 300    4 |');
  assert.equal(formatMatrix([[1, 2], [3, 4]], { inline: true }), '[1, 2; 3, 4]');
  assert.equal(formatMatrix([[0.1 + 0.2, -0]], { inline: true }), '[0.3, 0]');
  assert.equal(formatMatrix([[1 / 3]], { precision: 4, inline: true }), '[0.3333]');
  const m = [[1.5, -2], [0, 7]];
  assert.deepEqual(parseMatrix(formatMatrix(m, { inline: true })), m);
});

test('identityMatrix, transpose and matrixAdd', () => {
  assert.deepEqual(identityMatrix(3), [[1, 0, 0], [0, 1, 0], [0, 0, 1]]);
  assert.deepEqual(identityMatrix(1), [[1]]);
  assert.deepEqual(transpose([[1, 2, 3], [4, 5, 6]]), [[1, 4], [2, 5], [3, 6]]);
  assert.deepEqual(transpose(transpose([[1, 2], [3, 4], [5, 6]])), [[1, 2], [3, 4], [5, 6]]);
  assert.deepEqual(matrixAdd([[1, 2], [3, 4]], [[10, 20], [30, 40]]), [[11, 22], [33, 44]]);
  assert.throws(() => matrixAdd([[1, 2]], [[1], [2]]), /cannot add a 1x2 matrix and a 2x1 matrix/);
  assert.throws(() => identityMatrix(0), MatrixError);
  assert.throws(() => identityMatrix(2.5), TypeError);
});

test('matrixMultiply follows the row-by-column rule', () => {
  assert.deepEqual(matrixMultiply([[1, 2], [3, 4]], [[5, 6], [7, 8]]), [[19, 22], [43, 50]]);
  assert.deepEqual(matrixMultiply([[1, 2, 3]], [[1], [2], [3]]), [[14]]);
  assert.deepEqual(matrixMultiply([[1], [2]], [[3, 4]]), [[3, 4], [6, 8]]);
  const a = [[2, -1], [0, 3]];
  assert.deepEqual(matrixMultiply(a, identityMatrix(2)), a);
  assert.deepEqual(matrixMultiply(identityMatrix(2), a), a);
  assert.notDeepEqual(matrixMultiply([[1, 2], [3, 4]], [[0, 1], [1, 0]]), matrixMultiply([[0, 1], [1, 0]], [[1, 2], [3, 4]]));
  assert.throws(() => matrixMultiply([[1, 2]], [[1, 2]]), /cannot multiply a 1x2 matrix by a 1x2 matrix/);
});

test('determinants of small and larger matrices', () => {
  assert.equal(determinant([[7]]), 7);
  assert.equal(determinant([[1, 2], [3, 4]]), -2);
  assert.equal(determinant([[2, 0, 0], [0, 3, 0], [0, 0, 4]]), 24);
  assert.equal(determinant([[6, 1, 1], [4, -2, 5], [2, 8, 7]]), -306);
  assert.equal(determinant([[0, 1], [1, 0]]), -1);
  assert.equal(determinant(identityMatrix(6)), 1);
  assert.equal(determinant([[1, 2, 3, 4], [5, 6, 7, 8], [2, 6, 4, 8], [3, 1, 1, 2]]), 72);
  assert.ok(Math.abs(determinant([[0.5, 1.5], [2.5, 3.5]]) - -2) < 1e-12);
});

test('integer determinants are exact and the sign of a row swap is tracked', () => {
  assert.equal(determinant([[3, 7], [2, 5]]), 1);
  assert.equal(determinant([[0, 2, 1], [3, 0, 0], [0, 0, 5]]), -30);
  const vandermonde = [[1, 1, 1], [1, 2, 4], [1, 3, 9]]; // product of the differences 2-1, 3-1, 3-2
  assert.equal(determinant(vandermonde), 2);
  assert.ok(Object.is(determinant([[0, 0], [0, 0]]), 0));
  assert.equal(determinant([[1, 2], [2, 4]]), 0);
  assert.equal(determinant([[1, 2, 3], [4, 5, 6], [7, 8, 9]]), 0);
});

test('determinant requires a square matrix', () => {
  assert.throws(() => determinant([[1, 2, 3], [4, 5, 6]]), /must be square, but it is 2x3/);
  assert.throws(() => determinant([[1, 2]]), MatrixError);
});

test('inverse of known matrices', () => {
  closeTo(inverse([[1, 2], [3, 4]]), [[-2, 1], [1.5, -0.5]]);
  closeTo(inverse([[2, 0], [0, 4]]), [[0.5, 0], [0, 0.25]]);
  closeTo(inverse([[0, 1], [1, 0]]), [[0, 1], [1, 0]]);
  closeTo(inverse([[5]]), [[0.2]]);
  closeTo(inverse([[4, 7], [2, 6]]), [[0.6, -0.7], [-0.2, 0.4]]);
});

test('a matrix times its inverse is the identity', () => {
  const samples = [
    [[2, 1, 1], [1, 3, 2], [1, 0, 0]],
    [[4, -2, 1], [0, 5, 3], [2, 2, 7]],
    [[1, 2, 0, 1], [0, 1, 3, 2], [2, 0, 1, 1], [1, 1, 1, 5]],
  ];
  for (const m of samples) {
    closeTo(matrixMultiply(m, inverse(m)), identityMatrix(m.length));
    closeTo(matrixMultiply(inverse(m), m), identityMatrix(m.length));
  }
  closeTo(inverse(inverse(samples[0])), samples[0]);
});

test('singular matrices have no inverse', () => {
  assert.throws(() => inverse([[1, 2], [2, 4]]), (err) => err instanceof MatrixError && err.message === 'matrix is singular');
  assert.throws(() => inverse([[0, 0], [0, 0]]), /singular/);
  assert.throws(() => inverse([[1, 2, 3], [4, 5, 6], [7, 8, 9]]), /singular/);
  assert.throws(() => inverse([[1, 2, 3], [4, 5, 6]]), /must be square/);
});

test('rank counts independent rows', () => {
  assert.equal(rank([[1, 2], [3, 4]]), 2);
  assert.equal(rank([[1, 2], [2, 4]]), 1);
  assert.equal(rank([[0, 0], [0, 0]]), 0);
  assert.equal(rank([[1, 2, 3], [4, 5, 6], [7, 8, 9]]), 2);
  assert.equal(rank([[1, 0, 0], [0, 1, 0]]), 2);
  assert.equal(rank([[1, 2, 3, 4]]), 1);
  assert.equal(rank(transpose([[1, 2, 3], [2, 4, 6], [1, 0, 1]])), 2);
});

test('solveLinear solves A x = b for vectors and columns', () => {
  const x = solveLinear([[2, 1], [1, 3]], [3, 5]);
  assert.ok(Math.abs(x[0] - 0.8) < 1e-12 && Math.abs(x[1] - 1.4) < 1e-12);
  const y = solveLinear([[1, 1, 1], [0, 2, 5], [2, 5, -1]], [[6], [-4], [27]]);
  closeTo([y], [[5, 3, -2]], 1e-9);
  assert.deepEqual(solveLinear([[4]], [8]), [2]);
  // a system that needs a row swap (zero in the first pivot position)
  closeTo([solveLinear([[0, 1], [1, 0]], [7, 9])], [[9, 7]]);
});

test('solveLinear checks shapes and singularity', () => {
  assert.throws(() => solveLinear([[1, 2], [2, 4]], [1, 2]), /singular/);
  assert.throws(() => solveLinear([[1, 2], [3, 4]], [1, 2, 3]), /right-hand side has 3 entries but the matrix has 2 rows/);
  assert.throws(() => solveLinear([[1, 2], [3, 4]], [[1, 2], [3, 4]]), /right-hand side must be a single column/);
  assert.throws(() => solveLinear([[1, 2, 3], [4, 5, 6]], [1, 2]), /coefficient matrix must be square/);
  assert.throws(() => solveLinear([[1]], 5), TypeError);
});

test('functions validate their arguments', () => {
  for (const bad of [null, 5, 'x', [1, 2], [[1, 'a']], [[NaN]], [[Infinity]]]) {
    assert.throws(() => determinant(bad), TypeError, JSON.stringify(bad));
    assert.throws(() => transpose(bad), TypeError, JSON.stringify(bad));
  }
  assert.throws(() => determinant([]), /must not be empty/);
  assert.throws(() => determinant([[]]), /must not be empty/);
  assert.throws(() => determinant([[1, 2], [3]]), /rows must all have the same length/);
  assert.throws(() => formatMatrix('x'), TypeError);
});

test('inputs are never modified', () => {
  const m = [[0, 2], [3, 4]];
  const snapshot = JSON.stringify(m);
  determinant(m);
  inverse(m);
  rank(m);
  solveLinear(m, [1, 2]);
  transpose(m);
  matrixMultiply(m, m);
  assert.equal(JSON.stringify(m), snapshot);
});

test('repl :det, :rank, :inv and :transpose', () => {
  const { stdout, stderr, code } = runRepl(
    ':det [1, 2; 3, 4]\n:rank [1, 2; 2, 4]\n:inv [1, 2; 3, 4]\n:transpose [1, 2, 3; 4, 5, 6]\n',
  );
  assert.equal(stdout, '-2\n1\n|  -2     1 |\n| 1.5  -0.5 |\n| 1  4 |\n| 2  5 |\n| 3  6 |\n');
  assert.equal(stderr, '');
  assert.equal(code, 0);
});

test('repl :mul and :linsolve', () => {
  const { stdout, stderr } = runRepl(':mul [1, 2; 3, 4] * [5, 6; 7, 8]\n:linsolve [2, 1; 1, 3] = [3; 5]\n');
  assert.equal(stdout, '| 19  22 |\n| 43  50 |\n| 0.8 |\n| 1.4 |\n');
  assert.equal(stderr, '');
});

test('repl matrix entries may use assigned variables, also in exact mode', () => {
  for (const args of [[], ['--exact']]) {
    const { stdout, stderr } = runRepl('k = 3\n:det [k, 1; 0, k + 1]\n', args);
    assert.equal(stdout, `k = 3\n12\n`);
    assert.equal(stderr, '');
  }
});

test('repl matrix commands report errors on stderr and keep going', () => {
  const { stdout, stderr } = runRepl(
    ':det\n:det [1, 2]\n:inv [1, 2; 2, 4]\n:mul [1, 2] * [1, 2]\n:mul [1]\n:det [1, ]\n:linsolve [1, 2; 3, 4] = [1; 2; 3]\n:det [y]\n1 + 1\n',
  );
  assert.equal(stdout, '2\n');
  assert.deepEqual(stderr.trim().split('\n'), [
    'error: usage: :det <matrix>',
    'error: matrix must be square, but it is 1x2',
    'error: matrix is singular',
    'error: cannot multiply a 1x2 matrix by a 1x2 matrix',
    'error: expected two matrices separated by *, for example "[1, 2; 3, 4] * [5; 6]"',
    'error: empty matrix entry',
    'error: right-hand side has 3 entries but the matrix has 2 rows',
    "error: undefined variable 'y'",
  ]);
});

test('repl :help mentions the matrix commands', () => {
  const help = runRepl(':help\n').stdout;
  assert.ok(help.includes(':det M'));
  assert.ok(help.includes(':linsolve A = b'));
});
