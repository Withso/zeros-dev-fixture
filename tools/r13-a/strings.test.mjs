import test from 'node:test';
import assert from 'node:assert/strict';
import {
  levenshtein, hamming, similarity, editScript, applyEdits, lcs, longestCommonSubstring, prefixFunction, zFunction, findAll,
  longestPalindrome, isAnagram, isRotation, closestMatches,
} from './calc.mjs';
import { MAX_TABLE_CELLS } from './strings.mjs';

function rng(seed) {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
}
const randomString = (next, alphabet = 'abc', max = 8) => Array.from({ length: Math.floor(next() * (max + 1)) }, () => alphabet[Math.floor(next() * alphabet.length)]).join('');

// A slow but obviously correct edit distance (exponential recursion) for tiny strings.
function naiveDistance(a, b) {
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  return Math.min(
    naiveDistance(a.slice(1), b) + 1,
    naiveDistance(a, b.slice(1)) + 1,
    naiveDistance(a.slice(1), b.slice(1)) + (a[0] === b[0] ? 0 : 1),
  );
}

test('levenshtein: classic examples and edge cases', () => {
  assert.equal(levenshtein('kitten', 'sitting'), 3);
  assert.equal(levenshtein('flaw', 'lawn'), 2);
  assert.equal(levenshtein('', 'abc'), 3);
  assert.equal(levenshtein('abc', ''), 3);
  assert.equal(levenshtein('', ''), 0);
  assert.equal(levenshtein('same', 'same'), 0);
  assert.equal(levenshtein('abc', 'abd'), 1);
});

test('levenshtein counts a code point as one character and accepts arrays', () => {
  assert.equal(levenshtein('😀a', '😀b'), 1);
  assert.equal(levenshtein('😀', '😁'), 1);
  assert.equal(levenshtein([1, 2, 3], [1, 3]), 1);
  assert.equal(levenshtein(['a', 'b'], ['b', 'a']), 2);
});

test('levenshtein maxDistance stops early with Infinity', () => {
  assert.equal(levenshtein('kitten', 'sitting', { maxDistance: 3 }), 3);
  assert.equal(levenshtein('kitten', 'sitting', { maxDistance: 2 }), Infinity);
  assert.equal(levenshtein('a', 'abcdefgh', { maxDistance: 2 }), Infinity);
  assert.throws(() => levenshtein('a', 'b', { maxDistance: -1 }), RangeError);
  assert.throws(() => levenshtein(5, 'b'), TypeError);
  assert.throws(() => levenshtein('a', null), TypeError);
});

test('property: levenshtein matches a naive recursion and is a metric', () => {
  const next = rng(101);
  for (let k = 0; k < 120; k++) {
    const a = randomString(next, 'abc', 6);
    const b = randomString(next, 'abc', 6);
    const c = randomString(next, 'abc', 6);
    assert.equal(levenshtein(a, b), naiveDistance(a, b), `${a} / ${b}`);
    assert.equal(levenshtein(a, b), levenshtein(b, a));
    assert.equal(levenshtein(a, a), 0);
    assert.ok(levenshtein(a, c) <= levenshtein(a, b) + levenshtein(b, c));
    assert.ok(Math.abs(a.length - b.length) <= levenshtein(a, b) && levenshtein(a, b) <= Math.max(a.length, b.length));
  }
});

test('hamming and similarity', () => {
  assert.equal(hamming('karolin', 'kathrin'), 3);
  assert.equal(hamming('', ''), 0);
  assert.equal(hamming([1, 2, 3], [1, 5, 3]), 1);
  assert.throws(() => hamming('ab', 'abc'), /equal lengths, got 2 and 3/);
  assert.equal(String(similarity('kitten', 'sitting')), '4/7');
  assert.equal(String(similarity('', '')), '1');
  assert.equal(String(similarity('abc', 'xyz')), '0');
  assert.equal(String(similarity('abc', 'abc')), '1');
});

test('editScript lists the edits, and the non-match edits number the distance', () => {
  const ops = editScript('kitten', 'sitting');
  assert.deepEqual(ops, [
    { op: 'replace', from: 'k', to: 's' },
    { op: 'match', value: 'i' },
    { op: 'match', value: 't' },
    { op: 'match', value: 't' },
    { op: 'replace', from: 'e', to: 'i' },
    { op: 'match', value: 'n' },
    { op: 'insert', value: 'g' },
  ]);
  assert.equal(ops.filter((e) => e.op !== 'match').length, 3);
  assert.deepEqual(editScript('', 'ab'), [{ op: 'insert', value: 'a' }, { op: 'insert', value: 'b' }]);
  assert.deepEqual(editScript('ab', ''), [{ op: 'delete', value: 'a' }, { op: 'delete', value: 'b' }]);
  assert.deepEqual(editScript('', ''), []);
});

test('applyEdits replays a script and rejects scripts that do not fit', () => {
  assert.equal(applyEdits('kitten', editScript('kitten', 'sitting')), 'sitting');
  assert.deepEqual(applyEdits([1, 2, 3], editScript([1, 2, 3], [1, 3, 4])), [1, 3, 4]);
  assert.throws(() => applyEdits('xyz', editScript('kitten', 'sitting')), /does not match the source/);
  assert.throws(() => applyEdits('kittenX', editScript('kitten', 'sitting')), /do not consume the whole source/);
  assert.throws(() => applyEdits('a', [{ op: 'swap' }]), TypeError);
  assert.throws(() => applyEdits('a', 'x'), TypeError);
});

test('property: every edit script has length-distance edits and turns a into b', () => {
  const next = rng(7);
  for (let k = 0; k < 100; k++) {
    const a = randomString(next, 'abcd', 9);
    const b = randomString(next, 'abcd', 9);
    const ops = editScript(a, b);
    assert.equal(applyEdits(a, ops), b);
    assert.equal(ops.filter((e) => e.op !== 'match').length, levenshtein(a, b));
  }
});

test('lcs: classic examples, arrays and subsequence checks', () => {
  assert.equal(lcs('AGGTAB', 'GXTXAYB'), 'GTAB');
  assert.equal(lcs('abcdef', 'acf'), 'acf');
  assert.equal(lcs('abc', 'xyz'), '');
  assert.equal(lcs('', 'abc'), '');
  assert.deepEqual(lcs([1, 2, 3, 4], [2, 4, 5]), [2, 4]);
});

test('property: lcs is a common subsequence as long as the brute-force maximum', () => {
  const isSubsequence = (small, big) => {
    let i = 0;
    for (const c of big) if (i < small.length && c === small[i]) i++;
    return i === small.length;
  };
  const subsequences = (s) => {
    const out = new Set(['']);
    for (const c of s) for (const existing of [...out]) out.add(existing + c);
    return out;
  };
  const next = rng(33);
  for (let k = 0; k < 60; k++) {
    const a = randomString(next, 'abc', 7);
    const b = randomString(next, 'abc', 7);
    const result = lcs(a, b);
    assert.ok(isSubsequence(result, a) && isSubsequence(result, b));
    const best = Math.max(...[...subsequences(a)].filter((s) => isSubsequence(s, b)).map((s) => s.length));
    assert.equal(result.length, best, `${a} / ${b}`);
  }
});

test('longestCommonSubstring: examples and brute force', () => {
  assert.equal(longestCommonSubstring('xabcdy', 'zabcdw'), 'abcd');
  assert.equal(longestCommonSubstring('abc', 'xyz'), '');
  assert.equal(longestCommonSubstring('banana', 'ananas'), 'anana');
  assert.equal(longestCommonSubstring('', 'a'), '');
  assert.deepEqual(longestCommonSubstring([1, 2, 3, 4], [9, 2, 3, 8]), [2, 3]);
  const next = rng(5);
  for (let k = 0; k < 60; k++) {
    const a = randomString(next, 'ab', 8);
    const b = randomString(next, 'ab', 8);
    let best = 0;
    for (let i = 0; i < a.length; i++) for (let j = i + 1; j <= a.length; j++) if (b.includes(a.slice(i, j))) best = Math.max(best, j - i);
    const result = longestCommonSubstring(a, b);
    assert.equal(result.length, best);
    assert.ok(a.includes(result) && b.includes(result));
  }
});

test('prefixFunction and zFunction: known values', () => {
  assert.deepEqual(prefixFunction('abacaba'), [0, 0, 1, 0, 1, 2, 3]);
  assert.deepEqual(prefixFunction('aaaa'), [0, 1, 2, 3]);
  assert.deepEqual(prefixFunction(''), []);
  assert.deepEqual(zFunction('aabxaab'), [7, 1, 0, 0, 3, 1, 0]);
  assert.deepEqual(zFunction('aaaa'), [4, 3, 2, 1]);
  assert.deepEqual(zFunction(''), []);
  assert.throws(() => prefixFunction(5), TypeError);
  assert.throws(() => zFunction([]), TypeError);
});

test('property: prefix and Z functions match their naive definitions', () => {
  const next = rng(88);
  for (let k = 0; k < 100; k++) {
    const s = randomString(next, 'ab', 12);
    const z = zFunction(s);
    const pi = prefixFunction(s);
    for (let i = 0; i < s.length; i++) {
      let common = 0;
      while (i + common < s.length && s[common] === s[i + common]) common++;
      assert.equal(z[i], common, `z[${i}] of ${s}`);
      let border = 0;
      for (let len = i; len >= 1; len--) if (s.slice(0, len) === s.slice(i + 1 - len, i + 1)) { border = len; break; }
      assert.equal(pi[i], border, `pi[${i}] of ${s}`);
    }
  }
});

test('findAll: overlapping and non-overlapping matches', () => {
  assert.deepEqual(findAll('abababa', 'aba'), [0, 2, 4]);
  assert.deepEqual(findAll('abababa', 'aba', { overlap: false }), [0, 4]);
  assert.deepEqual(findAll('aaaa', 'aa'), [0, 1, 2]);
  assert.deepEqual(findAll('aaaa', 'aa', { overlap: false }), [0, 2]);
  assert.deepEqual(findAll('hello', 'xyz'), []);
  assert.deepEqual(findAll('abc', 'abcd'), []);
  assert.deepEqual(findAll('abc', 'c'), [2]);
  assert.throws(() => findAll('abc', ''), /must not be empty/);
  assert.throws(() => findAll('abc', 5), TypeError);
});

test('property: findAll agrees with a naive search', () => {
  const next = rng(21);
  for (let k = 0; k < 120; k++) {
    const text = randomString(next, 'ab', 14);
    const pattern = randomString(next, 'ab', 4) || 'a';
    const expected = [];
    for (let i = 0; i + pattern.length <= text.length; i++) if (text.startsWith(pattern, i)) expected.push(i);
    assert.deepEqual(findAll(text, pattern), expected, `${pattern} in ${text}`);
    const separate = [];
    for (const i of expected) if (separate.length === 0 || i >= separate[separate.length - 1] + pattern.length) separate.push(i);
    assert.deepEqual(findAll(text, pattern, { overlap: false }), separate);
  }
});

test('longestPalindrome: examples, ties and punctuation characters', () => {
  assert.equal(longestPalindrome('forgeeksskeegfor'), 'geeksskeeg');
  assert.equal(longestPalindrome('babad'), 'bab'); // the leftmost of the two longest
  assert.equal(longestPalindrome('cbbd'), 'bb');
  assert.equal(longestPalindrome('a'), 'a');
  assert.equal(longestPalindrome(''), '');
  assert.equal(longestPalindrome('abc'), 'a');
  assert.equal(longestPalindrome('x#^$^#x'), 'x#^$^#x');
  assert.equal(longestPalindrome('1#2#2#1'), '1#2#2#1');
});

test('property: longestPalindrome matches a brute-force search', () => {
  const next = rng(64);
  for (let k = 0; k < 120; k++) {
    const s = randomString(next, 'ab#', 11);
    let best = '';
    for (let i = 0; i < s.length; i++) {
      for (let j = i + 1; j <= s.length; j++) {
        const piece = s.slice(i, j);
        if (piece.length > best.length && piece === [...piece].reverse().join('')) best = piece;
      }
    }
    assert.equal(longestPalindrome(s), best, s);
  }
});

test('isAnagram and isRotation', () => {
  assert.equal(isAnagram('listen', 'silent'), true);
  assert.equal(isAnagram('aab', 'abb'), false);
  assert.equal(isAnagram('abc', 'abcd'), false);
  assert.equal(isAnagram('', ''), true);
  assert.equal(isAnagram([1, 2, 2], [2, 1, 2]), true);
  assert.equal(isRotation('abcde', 'cdeab'), true);
  assert.equal(isRotation('abcde', 'abced'), false);
  assert.equal(isRotation('abc', 'abc'), true);
  assert.equal(isRotation('', ''), true);
  assert.equal(isRotation('ab', 'abc'), false);
  assert.throws(() => isRotation('a', 1), TypeError);
});

test('closestMatches ranks by distance, keeps input order on ties and honors limit and maxDistance', () => {
  const words = ['hello', 'help', 'world', 'hero', 'yellow'];
  assert.deepEqual(closestMatches('helo', words), [
    { value: 'hello', distance: 1 },
    { value: 'help', distance: 1 },
    { value: 'hero', distance: 1 },
    { value: 'yellow', distance: 3 },
    { value: 'world', distance: 4 },
  ]);
  assert.deepEqual(closestMatches('helo', words, { limit: 2 }).map((m) => m.value), ['hello', 'help']);
  assert.deepEqual(closestMatches('helo', words, { maxDistance: 1 }).map((m) => m.value), ['hello', 'help', 'hero']);
  assert.deepEqual(closestMatches('x', []), []);
  assert.deepEqual(closestMatches('hello', words, { limit: 1 })[0], { value: 'hello', distance: 0 });
  assert.throws(() => closestMatches('x', 'abc'), TypeError);
  assert.throws(() => closestMatches('x', [1]), TypeError);
  assert.throws(() => closestMatches('x', ['a'], { limit: -1 }), RangeError);
});

test('very long inputs are refused by the table-based functions but handled by the linear ones', () => {
  const long = 'a'.repeat(Math.floor(Math.sqrt(MAX_TABLE_CELLS)) + 10);
  assert.throws(() => editScript(long, long), /too long/);
  assert.throws(() => lcs(long, long), /too long/);
  assert.equal(levenshtein('a'.repeat(3000), 'a'.repeat(2990) + 'b'.repeat(10)), 10);
  assert.equal(findAll('ab'.repeat(50000), 'abab').length, 49999); // only at even positions: 0, 2, ..., 99996
  assert.equal(longestPalindrome('ab'.repeat(20000) + 'a').length, 40001);
});
