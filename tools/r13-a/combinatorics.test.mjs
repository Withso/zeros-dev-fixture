import test from 'node:test';
import assert from 'node:assert/strict';
import {
  permutations, combinations, combinationsWithReplacement, cartesianProduct, powerSet, multisetPermutations, integerPartitions,
  permutationCount, stirling1, stirling2, bell, catalan, derangements, partitionCount, multinomial, permutationRank, permutationUnrank,
  nextPermutation, binomial, factorial,
} from './calc.mjs';
import { MAX_TABLE_SIZE, MAX_PARTITION_N, MAX_RANK_SIZE } from './combinatorics.mjs';

const list = (iterable) => [...iterable].map((a) => a.join(''));

test('permutations: lexicographic order, k-permutations and the empty cases', () => {
  assert.deepEqual(list(permutations([1, 2, 3])), ['123', '132', '213', '231', '312', '321']);
  assert.deepEqual(list(permutations(['a', 'b', 'c'], 2)), ['ab', 'ac', 'ba', 'bc', 'ca', 'cb']);
  assert.deepEqual([...permutations([1, 2, 3], 0)], [[]]);
  assert.deepEqual([...permutations([])], [[]]);
  assert.deepEqual([...permutations([1, 2], 3)], []);
});

test('permutations yields fresh arrays and is lazy', () => {
  const it = permutations([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  const first = it.next().value;
  const second = it.next().value;
  assert.deepEqual(first, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.deepEqual(second, [1, 2, 3, 4, 5, 6, 7, 8, 10, 9]);
  first[0] = 99;
  assert.equal(second[0], 1);
});

test('combinations in lexicographic order of positions', () => {
  assert.deepEqual(list(combinations(['a', 'b', 'c', 'd'], 2)), ['ab', 'ac', 'ad', 'bc', 'bd', 'cd']);
  assert.deepEqual(list(combinations([1, 2, 3], 3)), ['123']);
  assert.deepEqual([...combinations([1, 2, 3], 0)], [[]]);
  assert.deepEqual([...combinations([1, 2], 3)], []);
  assert.deepEqual([...combinations([], 0)], [[]]);
});

test('combinationsWithReplacement allows repeats', () => {
  assert.deepEqual(list(combinationsWithReplacement([1, 2, 3], 2)), ['11', '12', '13', '22', '23', '33']);
  assert.deepEqual([...combinationsWithReplacement([1, 2], 0)], [[]]);
  assert.deepEqual([...combinationsWithReplacement([], 2)], []);
  assert.deepEqual([...combinationsWithReplacement([], 0)], [[]]);
  assert.equal([...combinationsWithReplacement([1, 2, 3, 4], 3)].length, 20); // C(6, 3)
});

test('cartesianProduct picks one from each list', () => {
  assert.deepEqual([...cartesianProduct([1, 2], ['a', 'b'])], [[1, 'a'], [1, 'b'], [2, 'a'], [2, 'b']]);
  assert.equal([...cartesianProduct([1, 2, 3], [1, 2], [1, 2, 3, 4])].length, 24);
  assert.deepEqual([...cartesianProduct()], [[]]);
  assert.deepEqual([...cartesianProduct([1], [])], []);
  assert.deepEqual([...cartesianProduct([1, 2])], [[1], [2]]);
});

test('powerSet lists subsets smallest first', () => {
  assert.deepEqual([...powerSet([1, 2, 3])].map((s) => `{${s}}`), ['{}', '{1}', '{2}', '{3}', '{1,2}', '{1,3}', '{2,3}', '{1,2,3}']);
  assert.deepEqual([...powerSet([])], [[]]);
  assert.equal([...powerSet([1, 2, 3, 4, 5, 6])].length, 64);
});

test('multisetPermutations lists each distinct ordering once', () => {
  assert.deepEqual(list(multisetPermutations(['a', 'a', 'b'])), ['aab', 'aba', 'baa']);
  assert.equal([...multisetPermutations([1, 1, 2, 2, 3])].length, 30);
  assert.deepEqual([...multisetPermutations([])], [[]]);
  assert.deepEqual([...multisetPermutations([7, 7, 7])], [[7, 7, 7]]);
});

test('integerPartitions: descending order, parts sum to n and never increase', () => {
  assert.deepEqual([...integerPartitions(5)].map((p) => p.join('+')), ['5', '4+1', '3+2', '3+1+1', '2+2+1', '2+1+1+1', '1+1+1+1+1']);
  assert.deepEqual([...integerPartitions(0)], [[]]);
  for (let n = 1; n <= 12; n++) {
    for (const p of integerPartitions(n)) {
      assert.equal(p.reduce((a, b) => a + b, 0), n);
      assert.ok(p.every((v, i) => i === 0 || p[i - 1] >= v));
    }
  }
});

test('enumeration functions validate their arguments', () => {
  assert.throws(() => [...permutations('abc')], TypeError);
  assert.throws(() => [...permutations([1, 2], -1)], RangeError);
  assert.throws(() => [...combinations([1, 2], 1.5)], RangeError);
  assert.throws(() => [...combinations(null, 1)], TypeError);
  assert.throws(() => [...cartesianProduct([1], 'a')], TypeError);
  assert.throws(() => [...integerPartitions(-1)], RangeError);
  assert.throws(() => [...powerSet(5)], TypeError);
});

test('property: generator sizes match the counting formulas', () => {
  for (let n = 0; n <= 6; n++) {
    const items = Array.from({ length: n }, (_, i) => i);
    for (let k = 0; k <= n + 1; k++) {
      assert.equal(BigInt([...permutations(items, k)].length), permutationCount(n, k));
      assert.equal(BigInt([...combinations(items, k)].length), binomial(n, k));
    }
    assert.equal(BigInt([...powerSet(items)].length), 2n ** BigInt(n));
    assert.equal(BigInt([...permutations(items)].length), factorial(n));
  }
});

test('property: every permutation of 0..n-1 is generated once, in order, and ranks agree with positions', () => {
  const all = [...permutations([0, 1, 2, 3, 4])];
  assert.equal(new Set(all.map(String)).size, 120);
  all.forEach((perm, position) => {
    assert.equal(permutationRank(perm), BigInt(position));
    assert.deepEqual(permutationUnrank(5, position), perm);
  });
  assert.deepEqual(all, [...all].sort((a, b) => String(a).localeCompare(String(b))));
});

test('permutationCount and multinomial', () => {
  assert.equal(permutationCount(5, 2), 20n);
  assert.equal(permutationCount(5), 120n);
  assert.equal(permutationCount(3, 5), 0n);
  assert.equal(permutationCount(10, 0), 1n);
  assert.equal(multinomial([2, 1, 1]), 12n);
  assert.equal(multinomial([]), 1n);
  assert.equal(multinomial([3]), 1n);
  assert.equal(BigInt([...multisetPermutations(['a', 'a', 'b', 'c', 'c', 'c'])].length), multinomial([2, 1, 3]));
  assert.throws(() => permutationCount(-1, 0), RangeError);
  assert.throws(() => multinomial([1, -1]), RangeError);
  assert.throws(() => multinomial('12'), TypeError);
});

test('Stirling numbers: known values and boundary cases', () => {
  assert.equal(stirling2(5, 2), 15n);
  assert.equal(stirling2(7, 3), 301n);
  assert.equal(stirling1(5, 2), 50n);
  assert.equal(stirling1(6, 3), 225n);
  assert.deepEqual([stirling2(0, 0), stirling2(3, 0), stirling2(3, 4), stirling2(4, 4), stirling2(4, 1)], [1n, 0n, 0n, 1n, 1n]);
  assert.deepEqual([stirling1(0, 0), stirling1(3, 0), stirling1(3, 4), stirling1(4, 4), stirling1(4, 1)], [1n, 0n, 0n, 1n, 6n]);
  assert.equal(stirling2('10', 5), 42525n);
  assert.throws(() => stirling2(MAX_TABLE_SIZE + 1, 2), RangeError);
});

test('property: Stirling rows sum to the Bell number and n!; surjections count as k! * S(n, k)', () => {
  for (let n = 0; n <= 12; n++) {
    let bellSum = 0n;
    let factorialSum = 0n;
    for (let k = 0; k <= n; k++) {
      bellSum += stirling2(n, k);
      factorialSum += stirling1(n, k);
    }
    assert.equal(bellSum, bell(n));
    assert.equal(factorialSum, factorial(n));
  }
  // The number of onto functions from 5 items to 3: 3! * S(5, 3) = 150, and 3^5 = sum over images of onto counts.
  assert.equal(factorial(3) * stirling2(5, 3), 150n);
  let all = 0n;
  for (let k = 0; k <= 3; k++) all += binomial(3, k) * factorial(k) * stirling2(5, k);
  assert.equal(all, 3n ** 5n);
});

test('Bell, Catalan and derangement numbers match their known sequences', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7].map(bell), [1n, 1n, 2n, 5n, 15n, 52n, 203n, 877n]);
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7].map(catalan), [1n, 1n, 2n, 5n, 14n, 42n, 132n, 429n]);
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6].map(derangements), [1n, 0n, 1n, 2n, 9n, 44n, 265n]);
  assert.equal(bell(25), 4638590332229999353n);
  assert.equal(catalan(30), 3814986502092304n);
  assert.throws(() => bell(MAX_TABLE_SIZE + 1), RangeError);
  assert.throws(() => catalan(-1), RangeError);
});

test('property: derangements by brute force, and D(n) = n! * sum (-1)^k / k! as an integer', () => {
  for (let n = 0; n <= 7; n++) {
    const items = Array.from({ length: n }, (_, i) => i);
    const brute = [...permutations(items)].filter((p) => p.every((v, i) => v !== i)).length;
    assert.equal(derangements(n), BigInt(brute));
    let sum = 0n;
    for (let k = 0; k <= n; k++) sum += (k % 2 === 0 ? 1n : -1n) * (factorial(n) / factorial(k));
    assert.equal(derangements(n), sum);
  }
});

test('partitionCount matches the generator and known values', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(partitionCount), [1n, 1n, 2n, 3n, 5n, 7n, 11n, 15n, 22n, 30n, 42n]);
  assert.equal(partitionCount(100), 190569292n);
  assert.equal(partitionCount(1000), 24061467864032622473692149727991n);
  for (let n = 0; n <= 14; n++) assert.equal(partitionCount(n), BigInt([...integerPartitions(n)].length));
  assert.throws(() => partitionCount(MAX_PARTITION_N + 1), RangeError);
  assert.throws(() => partitionCount(-5), RangeError);
});

test('permutationRank and permutationUnrank are exact for large permutations', () => {
  assert.equal(permutationRank([2, 0, 1]), 4n);
  assert.deepEqual(permutationUnrank(3, 5), [2, 1, 0]);
  assert.deepEqual(permutationUnrank(0, 0), []);
  const n = 20;
  const last = Array.from({ length: n }, (_, i) => n - 1 - i);
  assert.equal(permutationRank(last), factorial(n) - 1n);
  assert.deepEqual(permutationUnrank(n, factorial(n) - 1n), last);
  const rank = 123456789012345678n;
  assert.equal(permutationRank(permutationUnrank(n, rank)), rank);
});

test('permutationRank and permutationUnrank validate their input', () => {
  assert.throws(() => permutationRank([0, 0, 1]), /permutation of 0\.\.2/);
  assert.throws(() => permutationRank([1, 2, 3]), RangeError);
  assert.throws(() => permutationRank('012'), TypeError);
  assert.throws(() => permutationUnrank(3, 6), /below 3! = 6/);
  assert.throws(() => permutationUnrank(3, -1), RangeError);
  assert.throws(() => permutationUnrank(-1, 0), RangeError);
  assert.throws(() => permutationUnrank(MAX_RANK_SIZE + 1, 0), RangeError);
});

test('nextPermutation walks the whole lexicographic list and does not mutate its argument', () => {
  const start = [1, 2, 3];
  assert.deepEqual(nextPermutation(start), [1, 3, 2]);
  assert.deepEqual(start, [1, 2, 3]);
  assert.equal(nextPermutation([3, 2, 1]), null);
  assert.equal(nextPermutation([]), null);
  assert.deepEqual(nextPermutation([1, 1, 2]), [1, 2, 1]);
  assert.deepEqual(nextPermutation(['a', 'c', 'b']), ['b', 'a', 'c']);
  const seen = [];
  for (let p = [0, 1, 2, 3]; p !== null; p = nextPermutation(p)) seen.push(p.join(''));
  assert.deepEqual(seen, list(permutations([0, 1, 2, 3])));
  assert.equal(seen.length, 24);
});
