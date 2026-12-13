// Combinatorics: lazy enumeration of arrangements and exact counting (BigInt).
//
// Enumeration (generators; each yields fresh arrays, in a fixed order):
//   permutations(items, k)           k-permutations in lexicographic order of positions
//   combinations(items, k)           k-subsets, in lexicographic order of positions
//   combinationsWithReplacement(items, k)
//   cartesianProduct(...lists)       every way to pick one item from each list
//   powerSet(items)                  all subsets, smallest first
//   multisetPermutations(items)      distinct orderings when items repeat
//   integerPartitions(n)             partitions of n into positive parts, largest first
// Counting:
//   permutationCount, stirling1, stirling2, bell, catalan, derangements, partitionCount, multinomial
// Ranking:
//   permutationRank, permutationUnrank, nextPermutation

import { binomial, factorial, toBigInt } from './number-theory.mjs';

export const MAX_TABLE_SIZE = 2000; // largest n for the O(n^2) tables (Stirling, Bell)
export const MAX_PARTITION_N = 20000;
export const MAX_RANK_SIZE = 2000;

function checkItems(items) {
  if (!Array.isArray(items)) throw new TypeError('Expected an array of items');
  return items;
}

function checkCount(k, what = 'k') {
  if (!Number.isInteger(k) || k < 0) throw new RangeError(`Expected ${what} to be a non-negative integer, got ${String(k)}`);
  return k;
}

/** Every ordered selection of k items (default: all of them), in lexicographic order of positions. */
export function* permutations(items, k = items?.length) {
  checkItems(items);
  checkCount(k);
  const n = items.length;
  if (k > n) return;
  const used = new Array(n).fill(false);
  const current = [];
  function* build() {
    if (current.length === k) {
      yield current.map((i) => items[i]);
      return;
    }
    for (let i = 0; i < n; i++) {
      if (used[i]) continue;
      used[i] = true;
      current.push(i);
      yield* build();
      current.pop();
      used[i] = false;
    }
  }
  yield* build();
}

/** Every unordered selection of k items, as arrays in the original order, in lexicographic order of positions. */
export function* combinations(items, k) {
  checkItems(items);
  checkCount(k);
  const n = items.length;
  if (k > n) return;
  const idx = Array.from({ length: k }, (_, i) => i);
  for (;;) {
    yield idx.map((i) => items[i]);
    let i = k - 1;
    while (i >= 0 && idx[i] === n - k + i) i--;
    if (i < 0) return;
    idx[i]++;
    for (let j = i + 1; j < k; j++) idx[j] = idx[j - 1] + 1;
  }
}

/** Selections of k items where an item may be chosen repeatedly (the order of picks does not matter). */
export function* combinationsWithReplacement(items, k) {
  checkItems(items);
  checkCount(k);
  const n = items.length;
  if (n === 0) {
    if (k === 0) yield [];
    return;
  }
  const idx = new Array(k).fill(0);
  for (;;) {
    yield idx.map((i) => items[i]);
    let i = k - 1;
    while (i >= 0 && idx[i] === n - 1) i--;
    if (i < 0) return;
    const value = idx[i] + 1;
    for (let j = i; j < k; j++) idx[j] = value;
  }
}

/** One item from each list: cartesianProduct([1, 2], ['a', 'b']) yields [1, 'a'], [1, 'b'], [2, 'a'], [2, 'b']. */
export function* cartesianProduct(...lists) {
  lists.forEach((list) => checkItems(list));
  if (lists.some((list) => list.length === 0)) return;
  const idx = new Array(lists.length).fill(0);
  for (;;) {
    yield idx.map((i, k) => lists[k][i]);
    let k = lists.length - 1;
    while (k >= 0 && idx[k] === lists[k].length - 1) {
      idx[k] = 0;
      k--;
    }
    if (k < 0) return;
    idx[k]++;
  }
}

/** All 2^n subsets, ordered by size and then by position. */
export function* powerSet(items) {
  checkItems(items);
  for (let k = 0; k <= items.length; k++) yield* combinations(items, k);
}

/** The distinct orderings of a multiset, e.g. ['a', 'a', 'b'] gives aab, aba, baa (ordered by first appearance of each value). */
export function* multisetPermutations(items) {
  checkItems(items);
  const counts = new Map();
  for (const item of items) counts.set(item, (counts.get(item) ?? 0) + 1);
  const values = [...counts.keys()];
  const current = [];
  function* build() {
    if (current.length === items.length) {
      yield [...current];
      return;
    }
    for (const value of values) {
      if (counts.get(value) === 0) continue;
      counts.set(value, counts.get(value) - 1);
      current.push(value);
      yield* build();
      current.pop();
      counts.set(value, counts.get(value) + 1);
    }
  }
  yield* build();
}

/** The partitions of n into positive parts, each listed largest part first, in descending lexicographic order. */
export function* integerPartitions(n) {
  checkCount(n, 'n');
  const parts = [];
  function* build(remaining, max) {
    if (remaining === 0) {
      yield [...parts];
      return;
    }
    for (let first = Math.min(remaining, max); first >= 1; first--) {
      parts.push(first);
      yield* build(remaining - first, first);
      parts.pop();
    }
  }
  yield* build(n, n);
}

const big = (value, what) => {
  const n = toBigInt(value, what);
  if (n < 0n) throw new RangeError(`Expected ${what} to be non-negative`);
  return n;
};

/** n!/(n-k)!: the number of ordered selections of k from n (0 when k > n). */
export function permutationCount(nValue, kValue = nValue) {
  const n = big(nValue, '"n"');
  const k = big(kValue, '"k"');
  if (k > n) return 0n;
  let result = 1n;
  for (let i = 0n; i < k; i++) result *= n - i;
  return result;
}

function tableLimit(n, what) {
  if (n > BigInt(MAX_TABLE_SIZE)) throw new RangeError(`${what}: n is limited to ${MAX_TABLE_SIZE}`);
  return Number(n);
}

/** Stirling numbers of the second kind: the ways to split n labelled items into k non-empty groups. */
export function stirling2(nValue, kValue) {
  const n = tableLimit(big(nValue, '"n"'), 'stirling2');
  const k = big(kValue, '"k"');
  if (k > BigInt(n)) return 0n;
  const kk = Number(k);
  let row = [1n]; // S(0, j)
  for (let i = 1; i <= n; i++) {
    const next = new Array(Math.min(i, kk) + 1).fill(0n);
    for (let j = 1; j < next.length; j++) next[j] = (row[j - 1] ?? 0n) + BigInt(j) * (row[j] ?? 0n);
    row = next;
  }
  return row[kk] ?? 0n;
}

/** Unsigned Stirling numbers of the first kind: the permutations of n items with exactly k cycles. */
export function stirling1(nValue, kValue) {
  const n = tableLimit(big(nValue, '"n"'), 'stirling1');
  const k = big(kValue, '"k"');
  if (k > BigInt(n)) return 0n;
  const kk = Number(k);
  let row = [1n];
  for (let i = 1; i <= n; i++) {
    const next = new Array(Math.min(i, kk) + 1).fill(0n);
    for (let j = 1; j < next.length; j++) next[j] = (row[j - 1] ?? 0n) + BigInt(i - 1) * (row[j] ?? 0n);
    row = next;
  }
  return row[kk] ?? 0n;
}

/** Bell numbers: the number of ways to partition n labelled items into groups. */
export function bell(nValue) {
  const n = tableLimit(big(nValue, '"n"'), 'bell');
  let row = [1n]; // the Bell triangle
  for (let i = 1; i <= n; i++) {
    const next = [row[row.length - 1]];
    for (let j = 0; j < row.length; j++) next.push(next[j] + row[j]);
    row = next;
  }
  return row[0];
}

/** Catalan numbers: C(2n, n) / (n + 1). */
export function catalan(nValue) {
  const n = big(nValue, '"n"');
  return binomial(2n * n, n) / (n + 1n);
}

/** The number of permutations of n items with no item in its original position. */
export function derangements(nValue) {
  const n = big(nValue, '"n"');
  if (n === 0n) return 1n;
  let previous = 1n;
  let current = 0n;
  for (let i = 2n; i <= n; i++) [previous, current] = [current, (i - 1n) * (current + previous)];
  return current;
}

/** The number of integer partitions of n (Euler's pentagonal number recurrence). */
export function partitionCount(nValue) {
  const n = big(nValue, '"n"');
  if (n > BigInt(MAX_PARTITION_N)) throw new RangeError(`partitionCount: n is limited to ${MAX_PARTITION_N}`);
  const size = Number(n);
  const p = new Array(size + 1).fill(0n);
  p[0] = 1n;
  for (let m = 1; m <= size; m++) {
    let sum = 0n;
    for (let k = 1; ; k++) {
      const g1 = (k * (3 * k - 1)) / 2;
      if (g1 > m) break;
      const sign = k % 2 === 1 ? 1n : -1n;
      sum += sign * p[m - g1];
      const g2 = (k * (3 * k + 1)) / 2;
      if (g2 <= m) sum += sign * p[m - g2];
    }
    p[m] = sum;
  }
  return p[size];
}

/** The multinomial coefficient (k1 + k2 + ...)! / (k1! k2! ...): arrangements of a multiset with these multiplicities. */
export function multinomial(counts) {
  if (!Array.isArray(counts)) throw new TypeError('Expected an array of counts');
  let total = 0n;
  let result = 1n;
  for (const c of counts) {
    const k = big(c, 'each count');
    total += k;
    result *= binomial(total, k);
  }
  return result;
}

function checkPermutation(perm) {
  if (!Array.isArray(perm)) throw new TypeError('Expected an array');
  const seen = new Set();
  for (const v of perm) {
    if (!Number.isInteger(v) || v < 0 || v >= perm.length || seen.has(v)) {
      throw new RangeError(`Expected a permutation of 0..${perm.length - 1}`);
    }
    seen.add(v);
  }
}

/** The position (0-based) of a permutation of 0..n-1 in the lexicographic list of all n! permutations. */
export function permutationRank(perm) {
  checkPermutation(perm);
  if (perm.length > MAX_RANK_SIZE) throw new RangeError(`Permutations are limited to ${MAX_RANK_SIZE} items`);
  const n = perm.length;
  let rank = 0n;
  for (let i = 0; i < n; i++) {
    let smaller = 0;
    for (let j = i + 1; j < n; j++) if (perm[j] < perm[i]) smaller++;
    rank += BigInt(smaller) * factorial(n - 1 - i);
  }
  return rank;
}

/** The permutation of 0..n-1 at the given lexicographic position; the inverse of permutationRank. */
export function permutationUnrank(n, rankValue) {
  checkCount(n, 'n');
  if (n > MAX_RANK_SIZE) throw new RangeError(`Permutations are limited to ${MAX_RANK_SIZE} items`);
  let rank = big(rankValue, '"rank"');
  if (rank >= factorial(n)) throw new RangeError(`Expected a rank below ${n}! = ${factorial(n)}`);
  const pool = Array.from({ length: n }, (_, i) => i);
  const out = [];
  for (let i = 0; i < n; i++) {
    const f = factorial(n - 1 - i);
    const index = Number(rank / f);
    rank %= f;
    out.push(pool.splice(index, 1)[0]);
  }
  return out;
}

/** The next permutation in lexicographic order (comparing items with < and >), or null for the last one. */
export function nextPermutation(items) {
  checkItems(items);
  const a = [...items];
  let i = a.length - 2;
  while (i >= 0 && !(a[i] < a[i + 1])) i--;
  if (i < 0) return null;
  let j = a.length - 1;
  while (!(a[j] > a[i])) j--;
  [a[i], a[j]] = [a[j], a[i]];
  for (let l = i + 1, r = a.length - 1; l < r; l++, r--) [a[l], a[r]] = [a[r], a[l]];
  return a;
}
