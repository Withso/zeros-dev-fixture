// String algorithms: edit distance and scripts, longest common subsequence and substring, pattern search (KMP),
// the Z and prefix functions, palindromes and fuzzy matching.
//
//   levenshtein('kitten', 'sitting')                3
//   editScript('kitten', 'sitting')                 the edits that turn one into the other
//   lcs('AGGTAB', 'GXTXAYB')                        'GTAB'
//   findAll('abababa', 'aba')                       [0, 2, 4]
//   longestPalindrome('forgeeksskeegfor')           'geeksskeeg'
//   closestMatches('helo', ['hello', 'help', 'world'])
//
// Strings are compared by code point (an emoji is one character), and arrays of items work too (items are compared
// with ===) in the edit-distance and subsequence functions.

import { Fraction } from './fraction.mjs';

export const MAX_TABLE_CELLS = 4_000_000;

const symbols = (value, what) => {
  if (typeof value === 'string') return Array.from(value);
  if (Array.isArray(value)) return value;
  throw new TypeError(`Expected ${what} to be a string or an array`);
};
const joinLike = (original, items) => (typeof original === 'string' ? items.join('') : items);

function checkCells(n, m) {
  if ((n + 1) * (m + 1) > MAX_TABLE_CELLS) throw new RangeError(`The inputs are too long (the table would have more than ${MAX_TABLE_CELLS} cells)`);
}

/** The minimum number of single-character insertions, deletions and replacements that turn a into b. */
export function levenshtein(a, b, { maxDistance = Infinity } = {}) {
  const x = symbols(a, 'the first argument');
  const y = symbols(b, 'the second argument');
  if (!(maxDistance >= 0)) throw new RangeError('Expected maxDistance to be a non-negative number');
  if (Math.abs(x.length - y.length) > maxDistance) return Infinity;
  let previous = Array.from({ length: y.length + 1 }, (_, j) => j);
  for (let i = 1; i <= x.length; i++) {
    const current = [i];
    for (let j = 1; j <= y.length; j++) {
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
    }
    previous = current;
  }
  const distance = previous[y.length];
  return distance > maxDistance ? Infinity : distance;
}

/** The number of positions at which two equal-length strings (or arrays) differ. */
export function hamming(a, b) {
  const x = symbols(a, 'the first argument');
  const y = symbols(b, 'the second argument');
  if (x.length !== y.length) throw new RangeError(`Expected equal lengths, got ${x.length} and ${y.length}`);
  return x.reduce((count, item, i) => count + (item === y[i] ? 0 : 1), 0);
}

/** 1 minus the edit distance over the longer length, as an exact Fraction (1 when both are empty). */
export function similarity(a, b) {
  const x = symbols(a, 'the first argument');
  const y = symbols(b, 'the second argument');
  const longest = Math.max(x.length, y.length);
  return longest === 0 ? new Fraction(1n) : new Fraction(BigInt(longest - levenshtein(x, y)), BigInt(longest));
}

/**
 * The edits that turn a into b, one per item: { op: 'match', value }, { op: 'replace', from, to },
 * { op: 'delete', value } or { op: 'insert', value }. The number of non-match edits is the Levenshtein distance.
 */
export function editScript(a, b) {
  const x = symbols(a, 'the first argument');
  const y = symbols(b, 'the second argument');
  checkCells(x.length, y.length);
  const d = Array.from({ length: x.length + 1 }, (_, i) => {
    const row = new Array(y.length + 1).fill(0);
    row[0] = i;
    return row;
  });
  for (let j = 0; j <= y.length; j++) d[0][j] = j;
  for (let i = 1; i <= x.length; i++) {
    for (let j = 1; j <= y.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
    }
  }
  const ops = [];
  let i = x.length;
  let j = y.length;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && x[i - 1] === y[j - 1] && d[i][j] === d[i - 1][j - 1]) {
      ops.push({ op: 'match', value: x[i - 1] });
      i--;
      j--;
    } else if (i > 0 && j > 0 && d[i][j] === d[i - 1][j - 1] + 1) {
      ops.push({ op: 'replace', from: x[i - 1], to: y[j - 1] });
      i--;
      j--;
    } else if (i > 0 && d[i][j] === d[i - 1][j] + 1) {
      ops.push({ op: 'delete', value: x[i - 1] });
      i--;
    } else {
      ops.push({ op: 'insert', value: y[j - 1] });
      j--;
    }
  }
  return ops.reverse();
}

/** Applies an edit script to a source string (or array); the result is what the script was computed against. */
export function applyEdits(source, ops) {
  const items = symbols(source, 'the source');
  if (!Array.isArray(ops)) throw new TypeError('Expected an array of edits');
  const out = [];
  let i = 0;
  const expect = (value) => {
    if (i >= items.length || items[i] !== value) throw new RangeError(`The edit does not match the source at position ${i}`);
    i++;
  };
  for (const edit of ops) {
    switch (edit?.op) {
      case 'match': expect(edit.value); out.push(edit.value); break;
      case 'replace': expect(edit.from); out.push(edit.to); break;
      case 'delete': expect(edit.value); break;
      case 'insert': out.push(edit.value); break;
      default: throw new TypeError('Expected each edit to have op "match", "replace", "delete" or "insert"');
    }
  }
  if (i !== items.length) throw new RangeError('The edits do not consume the whole source');
  return joinLike(source, out);
}

/** A longest common subsequence (items in order, not necessarily adjacent): the first one found by the standard table walk. */
export function lcs(a, b) {
  const x = symbols(a, 'the first argument');
  const y = symbols(b, 'the second argument');
  checkCells(x.length, y.length);
  const t = Array.from({ length: x.length + 1 }, () => new Array(y.length + 1).fill(0));
  for (let i = x.length - 1; i >= 0; i--) {
    for (let j = y.length - 1; j >= 0; j--) {
      t[i][j] = x[i] === y[j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1]);
    }
  }
  const out = [];
  for (let i = 0, j = 0; i < x.length && j < y.length;) {
    if (x[i] === y[j]) {
      out.push(x[i]);
      i++;
      j++;
    } else if (t[i + 1][j] >= t[i][j + 1]) i++;
    else j++;
  }
  return joinLike(a, out);
}

/** A longest run of items that appears contiguously in both (the first by position in a). */
export function longestCommonSubstring(a, b) {
  const x = symbols(a, 'the first argument');
  const y = symbols(b, 'the second argument');
  let best = 0;
  let end = 0;
  let previous = new Array(y.length + 1).fill(0);
  for (let i = 1; i <= x.length; i++) {
    const current = new Array(y.length + 1).fill(0);
    for (let j = 1; j <= y.length; j++) {
      if (x[i - 1] === y[j - 1]) {
        current[j] = previous[j - 1] + 1;
        if (current[j] > best) {
          best = current[j];
          end = i;
        }
      }
    }
    previous = current;
  }
  return joinLike(a, x.slice(end - best, end));
}

function checkString(value, what) {
  if (typeof value !== 'string') throw new TypeError(`Expected ${what} to be a string`);
}

/** The KMP failure function: for each position, the length of the longest proper prefix that is also a suffix. */
export function prefixFunction(s) {
  checkString(s, 'the argument');
  const pi = new Array(s.length).fill(0);
  for (let i = 1; i < s.length; i++) {
    let k = pi[i - 1];
    while (k > 0 && s[i] !== s[k]) k = pi[k - 1];
    if (s[i] === s[k]) k++;
    pi[i] = k;
  }
  return pi;
}

/** For each position, the length of the longest common prefix of the string and its suffix starting there (z[0] is the length). */
export function zFunction(s) {
  checkString(s, 'the argument');
  const n = s.length;
  const z = new Array(n).fill(0);
  if (n > 0) z[0] = n;
  for (let i = 1, l = 0, r = 0; i < n; i++) {
    if (i < r) z[i] = Math.min(r - i, z[i - l]);
    while (i + z[i] < n && s[z[i]] === s[i + z[i]]) z[i]++;
    if (i + z[i] > r) {
      l = i;
      r = i + z[i];
    }
  }
  return z;
}

/** The start index of every occurrence of `pattern` in `text` (Knuth-Morris-Pratt). With { overlap: false }, matches may not overlap. */
export function findAll(text, pattern, { overlap = true } = {}) {
  checkString(text, 'the text');
  checkString(pattern, 'the pattern');
  if (pattern.length === 0) throw new RangeError('The pattern must not be empty');
  const pi = prefixFunction(pattern);
  const found = [];
  let k = 0;
  for (let i = 0; i < text.length; i++) {
    while (k > 0 && text[i] !== pattern[k]) k = pi[k - 1];
    if (text[i] === pattern[k]) k++;
    if (k === pattern.length) {
      found.push(i - k + 1);
      k = overlap ? pi[k - 1] : 0;
    }
  }
  return found;
}

/** The longest palindromic substring (the leftmost one on ties), in linear time (Manacher's algorithm). */
export function longestPalindrome(s) {
  checkString(s, 'the argument');
  const chars = Array.from(s);
  if (chars.length === 0) return '';
  // Unique sentinels (symbols never equal a character of the input): a separator between characters and two end markers.
  const gap = Symbol('gap');
  const t = [Symbol('start')];
  for (const c of chars) t.push(gap, c);
  t.push(gap, Symbol('end'));
  const p = new Array(t.length).fill(0);
  let center = 0;
  let right = 0;
  for (let i = 1; i < t.length - 1; i++) {
    if (i < right) p[i] = Math.min(right - i, p[2 * center - i]);
    while (t[i + 1 + p[i]] === t[i - 1 - p[i]]) p[i]++;
    if (i + p[i] > right) {
      center = i;
      right = i + p[i];
    }
  }
  let bestLength = 0;
  let bestCenter = 0;
  for (let i = 1; i < t.length - 1; i++) {
    if (p[i] > bestLength) {
      bestLength = p[i];
      bestCenter = i;
    }
  }
  const start = (bestCenter - bestLength) / 2;
  return chars.slice(start, start + bestLength).join('');
}

/** Whether two strings (or arrays) contain the same items with the same multiplicities. */
export function isAnagram(a, b) {
  const x = symbols(a, 'the first argument');
  const y = symbols(b, 'the second argument');
  if (x.length !== y.length) return false;
  const counts = new Map();
  for (const item of x) counts.set(item, (counts.get(item) ?? 0) + 1);
  for (const item of y) {
    if (!counts.get(item)) return false;
    counts.set(item, counts.get(item) - 1);
  }
  return true;
}

/** Whether b is a rotation of a (including a itself). */
export function isRotation(a, b) {
  checkString(a, 'the first argument');
  checkString(b, 'the second argument');
  return a.length === b.length && (a + a).includes(b);
}

/**
 * The candidates closest to a word by edit distance: [{ value, distance }], nearest first (ties keep the input order).
 * Options: { limit } keeps the first few, { maxDistance } drops anything farther.
 */
export function closestMatches(word, candidates, { limit = Infinity, maxDistance = Infinity } = {}) {
  checkString(word, 'the word');
  if (!Array.isArray(candidates)) throw new TypeError('Expected an array of candidates');
  if (!(limit >= 0)) throw new RangeError('Expected limit to be a non-negative number');
  return candidates
    .map((value, index) => {
      checkString(value, 'each candidate');
      return { value, distance: levenshtein(word, value, { maxDistance }), index };
    })
    .filter((entry) => entry.distance !== Infinity)
    .sort((x, y) => x.distance - y.distance || x.index - y.index)
    .slice(0, limit)
    .map(({ value, distance }) => ({ value, distance }));
}
