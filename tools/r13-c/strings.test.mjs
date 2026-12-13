import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { strings } from './calc.mjs';

const {
  levenshtein, damerauLevenshtein, editOperations, describeEdits, lcs, longestCommonSubstring, findAll,
  isPalindrome, longestPalindrome, isAnagram, anagramGroups, rle, unrle, caesar, rot13, vigenere, closestMatches,
} = strings;

function randomWord(next, length, alphabet = 'abc') {
  return Array.from({ length }, () => alphabet[Math.floor(next() * alphabet.length)]).join('');
}

function generator(seed) {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

// Slow reference implementations used to cross-check the fast ones.
function referenceLevenshtein(a, b) {
  const memo = new Map();
  const go = (i, j) => {
    const key = `${i},${j}`;
    if (memo.has(key)) return memo.get(key);
    let result;
    if (i === a.length) result = b.length - j;
    else if (j === b.length) result = a.length - i;
    else result = Math.min(go(i + 1, j) + 1, go(i, j + 1) + 1, go(i + 1, j + 1) + (a[i] === b[j] ? 0 : 1));
    memo.set(key, result);
    return result;
  };
  return go(0, 0);
}

const isSubsequence = (sub, text) => {
  let k = 0;
  for (const c of text) if (c === sub[k]) k++;
  return k === sub.length;
};

// ------------------------------------------------------------------ edit distance

test('levenshtein computes the classic distances', () => {
  assert.equal(levenshtein('kitten', 'sitting'), 3);
  assert.equal(levenshtein('flaw', 'lawn'), 2);
  assert.equal(levenshtein('sunday', 'saturday'), 3);
  assert.equal(levenshtein('', 'abc'), 3);
  assert.equal(levenshtein('abc', ''), 3);
  assert.equal(levenshtein('', ''), 0);
  assert.equal(levenshtein('same', 'same'), 0);
  assert.equal(levenshtein('ca', 'ac'), 2);
});

test('levenshtein is a metric and matches a reference implementation', () => {
  const next = generator(3);
  const words = Array.from({ length: 30 }, () => randomWord(next, Math.floor(next() * 7)));
  for (let i = 0; i + 2 < words.length; i++) {
    const [a, b, c] = [words[i], words[i + 1], words[i + 2]];
    assert.equal(levenshtein(a, b), levenshtein(b, a));
    assert.equal(levenshtein(a, b), referenceLevenshtein(a, b));
    assert.ok(levenshtein(a, c) <= levenshtein(a, b) + levenshtein(b, c), 'triangle inequality');
    assert.ok(Math.abs(a.length - b.length) <= levenshtein(a, b));
  }
});

test('damerauLevenshtein counts adjacent swaps once', () => {
  assert.equal(damerauLevenshtein('ca', 'ac'), 1);
  assert.equal(damerauLevenshtein('abcdef', 'abcfad'), 3);
  assert.equal(damerauLevenshtein('kitten', 'sitting'), 3);
  assert.equal(damerauLevenshtein('teh', 'the'), 1);
  assert.equal(damerauLevenshtein('', 'ab'), 2);
  const next = generator(9);
  for (let i = 0; i < 40; i++) {
    const [a, b] = [randomWord(next, 6), randomWord(next, 6)];
    assert.ok(damerauLevenshtein(a, b) <= levenshtein(a, b));
  }
});

test('distances count code points, not UTF-16 units', () => {
  assert.equal(levenshtein('😀a', '😀b'), 1);
  assert.equal(levenshtein('😀', 'x'), 1);
  assert.equal(levenshtein('naïve', 'naive'), 1);
  assert.deepEqual(findAll('😀', 'a😀b😀'), [1, 3]);
});

test('editOperations is a valid shortest edit script', () => {
  const ops = editOperations('kitten', 'sitting');
  assert.equal(describeEdits(ops), 'k→s, e→i, +g');
  assert.deepEqual(ops[0], { op: 'replace', from: 'k', to: 's' });
  assert.deepEqual(ops.at(-1), { op: 'insert', char: 'g' });
  assert.equal(describeEdits(editOperations('abc', 'abc')), '(no edits)');
  assert.equal(describeEdits(editOperations('abc', '')), '-a, -b, -c');
  assert.equal(describeEdits(editOperations('', 'xy')), '+x, +y');
  const next = generator(5);
  for (let i = 0; i < 60; i++) {
    const [a, b] = [randomWord(next, Math.floor(next() * 8)), randomWord(next, Math.floor(next() * 8))];
    const script = editOperations(a, b);
    // Replaying the script on `a` must produce `b`, and it must use exactly `levenshtein` edits.
    const before = script.filter((o) => o.op !== 'insert').map((o) => (o.op === 'replace' ? o.from : o.char)).join('');
    const after = script.filter((o) => o.op !== 'delete').map((o) => (o.op === 'replace' ? o.to : o.char)).join('');
    assert.equal(before, a);
    assert.equal(after, b);
    assert.equal(script.filter((o) => o.op !== 'keep').length, levenshtein(a, b));
  }
});

// ------------------------------------------------------------------ common parts

test('lcs finds a longest common subsequence', () => {
  assert.equal(lcs('AGGTAB', 'GXTXAYB'), 'GTAB');
  assert.equal(lcs('abc', 'abc'), 'abc');
  assert.equal(lcs('abc', 'xyz'), '');
  assert.equal(lcs('', 'abc'), '');
  assert.equal(lcs('ABCBDAB', 'BDCABA').length, 4);
  const next = generator(11);
  for (let i = 0; i < 40; i++) {
    const [a, b] = [randomWord(next, 8), randomWord(next, 8)];
    const common = lcs(a, b);
    assert.ok(isSubsequence(common, a) && isSubsequence(common, b), `${a} ${b} ${common}`);
    // For equal-length words, LCS length relates to the insert/delete distance.
    assert.equal(a.length + b.length - 2 * common.length >= Math.abs(a.length - b.length), true);
  }
});

test('longestCommonSubstring reports the text and its positions', () => {
  assert.deepEqual(longestCommonSubstring('xabcdy', 'zabcdw'), { text: 'abcd', startA: 1, startB: 1 });
  assert.deepEqual(longestCommonSubstring('abc', 'xyz'), { text: '', startA: 0, startB: 0 });
  assert.deepEqual(longestCommonSubstring('banana', 'ananas'), { text: 'anana', startA: 1, startB: 0 });
  assert.equal(longestCommonSubstring('abcabc', 'abc').startA, 0); // earliest in the first string
});

test('findAll finds overlapping matches with KMP', () => {
  assert.deepEqual(findAll('aa', 'aaaa'), [0, 1, 2]);
  assert.deepEqual(findAll('abc', 'ababcabc'), [2, 5]);
  assert.deepEqual(findAll('x', 'abc'), []);
  assert.deepEqual(findAll('abab', 'abababab'), [0, 2, 4]);
  assert.deepEqual(findAll('a', 'a'), [0]);
  assert.deepEqual(findAll('longer than text', 'short'), []);
  assert.throws(() => findAll('', 'abc'), { name: 'RangeError', message: 'pattern must not be empty' });
  const next = generator(21);
  for (let i = 0; i < 50; i++) {
    const text = randomWord(next, 30, 'ab');
    const pattern = randomWord(next, 1 + Math.floor(next() * 4), 'ab');
    const expected = [];
    for (let at = text.indexOf(pattern); at !== -1; at = text.indexOf(pattern, at + 1)) expected.push(at);
    assert.deepEqual(findAll(pattern, text), expected, `${pattern} in ${text}`);
  }
});

// --------------------------------------------------------- palindromes and anagrams

test('isPalindrome ignores case and punctuation unless strict', () => {
  assert.ok(isPalindrome('A man, a plan, a canal: Panama'));
  assert.ok(isPalindrome('racecar'));
  assert.ok(isPalindrome('No lemon, no melon'));
  assert.ok(isPalindrome(''));
  assert.ok(!isPalindrome('hello'));
  assert.ok(!isPalindrome('A b', { strict: true }));
  assert.ok(isPalindrome('aba', { strict: true }));
  assert.ok(isPalindrome('été'));
  assert.throws(() => isPalindrome(5), TypeError);
});

test('longestPalindrome returns the earliest longest palindromic substring', () => {
  assert.equal(longestPalindrome('babad'), 'bab');
  assert.equal(longestPalindrome('cbbd'), 'bb');
  assert.equal(longestPalindrome('forgeeksskeegfor'), 'geeksskeeg');
  assert.equal(longestPalindrome('a'), 'a');
  assert.equal(longestPalindrome(''), '');
  assert.equal(longestPalindrome('abc'), 'a');
});

test('anagrams ignore case, spaces and punctuation', () => {
  assert.ok(isAnagram('Listen', 'Silent'));
  assert.ok(isAnagram('Dormitory', 'dirty room'));
  assert.ok(isAnagram('A gentleman', 'Elegant man'));
  assert.ok(!isAnagram('abc', 'abd'));
  assert.ok(!isAnagram('abc', 'abcc'));
  assert.ok(!isAnagram('...', '!!!')); // nothing to compare
  assert.deepEqual(anagramGroups(['listen', 'silent', 'enlist', 'google', 'gogole', 'cat']), [['enlist', 'listen', 'silent'], ['gogole', 'google']]);
  assert.deepEqual(anagramGroups(['a', 'b']), []);
  assert.throws(() => anagramGroups([1]), TypeError);
});

test('palindrome and anagram properties hold on random text', () => {
  const next = generator(41);
  for (let i = 0; i < 50; i++) {
    const s = randomWord(next, 1 + Math.floor(next() * 12), 'abcd');
    const mirrored = s + Array.from(s).reverse().join('');
    assert.ok(isPalindrome(mirrored, { strict: true }), mirrored);
    assert.ok(longestPalindrome(mirrored).length >= mirrored.length);
    const shuffled = Array.from(s).sort(() => next() - 0.5).join('');
    assert.ok(isAnagram(s, shuffled), `${s} ${shuffled}`);
    assert.equal(levenshtein(s, s), 0);
  }
});

// ---------------------------------------------------------------- RLE and ciphers

test('rle encodes runs and unrle decodes them', () => {
  assert.equal(rle('aaabcc'), '3a1b2c');
  assert.equal(rle(''), '');
  assert.equal(rle('a'), '1a');
  assert.equal(rle('aaaaaaaaaaaa'), '12a');
  assert.equal(unrle('3a1b2c'), 'aaabcc');
  assert.equal(unrle(''), '');
  assert.equal(unrle('12a'), 'aaaaaaaaaaaa');
  const next = generator(31);
  for (let i = 0; i < 40; i++) {
    const text = randomWord(next, Math.floor(next() * 30), 'abxy ');
    assert.equal(unrle(rle(text)), text);
  }
});

test('rle and unrle reject ambiguous or malformed input', () => {
  assert.throws(() => rle('a1'), { name: 'RangeError', message: 'Run-length encoding here needs text without digits' });
  assert.throws(() => unrle('3a1'), { name: 'SyntaxError', message: 'Invalid run-length text "3a1" (expected pairs like 3a2b)' });
  assert.throws(() => unrle('abc'), SyntaxError);
  assert.throws(() => unrle('0a'), /at least 1/);
  assert.throws(() => unrle('99999999a'), RangeError);
});

test('caesar and rot13 shift letters only', () => {
  assert.equal(caesar('Hello, World!', 3), 'Khoor, Zruog!');
  assert.equal(caesar('Khoor, Zruog!', -3), 'Hello, World!');
  assert.equal(caesar('xyz XYZ', 3), 'abc ABC');
  assert.equal(caesar('abc', 26), 'abc');
  assert.equal(caesar('abc', -27), 'zab');
  assert.equal(rot13('Hello'), 'Uryyb');
  assert.equal(rot13(rot13('Round Trip!')), 'Round Trip!');
  assert.equal(caesar('üñï 123', 1), 'üñï 123'); // only ASCII letters move
  assert.throws(() => caesar('a', 1.5), TypeError);
  assert.throws(() => caesar(1, 1), TypeError);
});

test('vigenere encrypts with a repeating key and decrypts back', () => {
  assert.equal(vigenere('ATTACKATDAWN', 'LEMON'), 'LXFOPVEFRNHR');
  assert.equal(vigenere('LXFOPVEFRNHR', 'lemon', { decrypt: true }), 'ATTACKATDAWN');
  assert.equal(vigenere('Hello, World!', 'key'), 'Rijvs, Uyvjn!'); // punctuation does not advance the key
  assert.equal(vigenere('abc', 'a'), 'abc');
  for (const key of ['k', 'abc', 'Secret']) {
    const text = 'The Quick Brown Fox, 42 times!';
    assert.equal(vigenere(vigenere(text, key), key, { decrypt: true }), text);
  }
  assert.throws(() => vigenere('x', ''), RangeError);
  assert.throws(() => vigenere('x', 'k3'), /key must be a non-empty string of letters/);
});

// -------------------------------------------------------------------- suggestions

test('closestMatches suggests near words', () => {
  assert.deepEqual(closestMatches('pln', ['plot', 'plan', 'poly', 'sqrt']), ['plan']);
  assert.deepEqual(closestMatches('integrte', ['integrate', 'differentiate', 'integer']), ['integrate', 'integer']);
  assert.deepEqual(closestMatches('PLAN', ['plan', 'Plane', 'plank']), ['plan', 'Plane', 'plank']);
  assert.deepEqual(closestMatches('zzzz', ['plot']), []);
  assert.deepEqual(closestMatches('teh', ['the', 'ten', 'tea']), ['tea', 'ten', 'the']); // all at distance 1, so alphabetical
  assert.deepEqual(closestMatches('abc', ['abd', 'abe', 'abf', 'abg'], { max: 2 }), ['abd', 'abe']);
  assert.deepEqual(closestMatches('abc', ['axx'], { maxDistance: 2 }), ['axx']);
  assert.throws(() => closestMatches('a', 'abc'), TypeError);
  assert.throws(() => closestMatches('a', ['b'], { max: 0 }), RangeError);
});

test('quadratic algorithms refuse very long strings', () => {
  const long = 'a'.repeat(2001);
  assert.throws(() => levenshtein(long, 'a'), { name: 'RangeError', message: 'a is longer than 2000 characters' });
  assert.throws(() => lcs('a', long), RangeError);
  assert.throws(() => editOperations(long, long), RangeError);
  assert.throws(() => longestPalindrome(long), RangeError);
  assert.equal(levenshtein('a'.repeat(2000), 'b'.repeat(2000)), 2000);
  assert.equal(findAll('a', long).length, 2001); // linear algorithms accept more
  assert.throws(() => levenshtein(5, 'a'), TypeError);
});

// ----------------------------------------------------------------------- REPL

const REPL = fileURLToPath(new URL('./repl.mjs', import.meta.url));
const runRepl = (...input) => {
  const r = spawnSync(process.execPath, [REPL], { input: `${input.join('\n')}\n`, encoding: 'utf8', timeout: 10_000 });
  return { code: r.status, out: r.stdout.split('\n').filter(Boolean), err: r.stderr.split('\n').filter(Boolean) };
};

test('REPL :text runs every operation', () => {
  const { code, out, err } = runRepl(
    ':text distance kitten ; sitting',
    ':text diff kitten ; sitting',
    ':text lcs AGGTAB ; GXTXAYB',
    ':text substring xabcdy ; zabcdw',
    ':text find aa ; aaaa',
    ':text palindrome A man, a plan, a canal: Panama',
    ':text palindrome babad',
    ':text anagram Listen ; Silent',
    ':text rle aaabcc',
    ':text unrle 3a1b2c',
    ':text caesar Hello, World! ; 3',
    ':text rot13 Hello',
    ':text vigenere ATTACKATDAWN ; LEMON',
    ':text unvigenere LXFOPVEFRNHR ; LEMON',
    ':text suggest pln ; plot plan poly',
  );
  assert.equal(code, 0);
  assert.deepEqual(err, []);
  assert.deepEqual(out, [
    '3 (with swaps: 3)',
    '3 edits: k→s, e→i, +g',
    '"GTAB"',
    '"abcd" at 1 and 1',
    '3 matches at 0, 1, 2',
    'yes',
    'no (longest palindromic substring: "bab")',
    'yes',
    '3a1b2c',
    'aaabcc',
    'Khoor, Zruog!',
    'Uryyb',
    'LXFOPVEFRNHR',
    'ATTACKATDAWN',
    'plan',
  ]);
});

test('REPL :text reports usage problems and invalid input', () => {
  const { code, out, err } = runRepl(':text', ':text foo a', ':text distance a', ':text rle', ':text unrle 3a1', ':text rle a1', ':text caesar Hi ; x', ':text find ; abc', ':text vigenere Hi ; k3');
  assert.equal(code, 0);
  assert.deepEqual(out, []);
  assert.equal(err.length, 9);
  assert.match(err[0], /usage: :text <distance\|diff/);
  assert.match(err[1], /unknown text operation "foo"/);
  assert.match(err[2], /usage: :text distance <a> ; <b>/);
  assert.match(err[3], /usage: :text rle <text>/);
  assert.match(err[4], /Invalid run-length text "3a1"/);
  assert.match(err[5], /without digits/);
  assert.match(err[6], /"x" is not a whole number/);
  assert.match(err[7], /pattern must not be empty/);
  assert.match(err[8], /key must be a non-empty string of letters/);
});
