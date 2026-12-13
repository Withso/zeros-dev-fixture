// String algorithms: edit distance, common subsequences, substring search, palindromes,
// anagrams, run-length coding, classic ciphers and "did you mean" suggestions.
//
//   levenshtein('kitten', 'sitting')            3          damerauLevenshtein('ca', 'ac') is 1 (adjacent swaps count once)
//   editOperations('kitten', 'sitting')         [{ op: 'replace', from: 'k', to: 's' }, { op: 'keep', char: 'i' }, ...]
//   describeEdits(ops)                          'k→s, e→i, +g'
//   lcs('AGGTAB', 'GXTXAYB')                    'GTAB'     longestCommonSubstring(a, b) -> { text, startA, startB }
//   findAll('aa', 'aaaa')                       [0, 1, 2]  overlapping matches (Knuth-Morris-Pratt)
//   isPalindrome('A man, a plan, a canal: Panama')   true      longestPalindrome('babad') is 'bab'
//   isAnagram('Listen', 'Silent')  anagramGroups(words)
//   rle('aaabcc') -> '3a1b2c'   unrle('3a1b2c') -> 'aaabcc'
//   caesar(text, shift)  rot13(text)  vigenere(text, key, { decrypt })
//   closestMatches('pln', ['plot', 'plan', 'poly'])   ['plan', 'plot']
//
// Strings are compared by Unicode code points, not UTF-16 units. The quadratic algorithms accept
// strings of up to 2,000 characters.
export const MAX_LENGTH = 2000; // for the O(n*m) algorithms
export const MAX_TEXT = 1_000_000;

function chars(value, label, limit = MAX_LENGTH) {
  if (typeof value !== 'string') throw new TypeError(`${label} must be a string`);
  const list = Array.from(value);
  if (list.length > limit) throw new RangeError(`${label} is longer than ${limit} characters`);
  return list;
}

// ------------------------------------------------------------- edit distance

export function levenshtein(a, b) {
  const [x, y] = [chars(a, 'a'), chars(b, 'b')];
  let previous = Array.from({ length: y.length + 1 }, (_, j) => j);
  for (let i = 1; i <= x.length; i++) {
    const row = [i];
    for (let j = 1; j <= y.length; j++) {
      row[j] = Math.min(previous[j] + 1, row[j - 1] + 1, previous[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
    }
    previous = row;
  }
  return previous[y.length];
}

// Optimal string alignment distance: like Levenshtein, but swapping two adjacent characters costs 1.
export function damerauLevenshtein(a, b) {
  const [x, y] = [chars(a, 'a'), chars(b, 'b')];
  let beforePrevious = null;
  let previous = Array.from({ length: y.length + 1 }, (_, j) => j);
  for (let i = 1; i <= x.length; i++) {
    const row = [i];
    for (let j = 1; j <= y.length; j++) {
      row[j] = Math.min(previous[j] + 1, row[j - 1] + 1, previous[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && x[i - 1] === y[j - 2] && x[i - 2] === y[j - 1]) row[j] = Math.min(row[j], beforePrevious[j - 2] + 1);
    }
    beforePrevious = previous;
    previous = row;
  }
  return previous[y.length];
}

// A shortest sequence of edits turning `a` into `b`: keep / replace / delete / insert.
export function editOperations(a, b) {
  const [x, y] = [chars(a, 'a'), chars(b, 'b')];
  const width = y.length + 1;
  const d = new Uint16Array((x.length + 1) * width);
  for (let i = 0; i <= x.length; i++) d[i * width] = i;
  for (let j = 0; j <= y.length; j++) d[j] = j;
  for (let i = 1; i <= x.length; i++) {
    for (let j = 1; j <= y.length; j++) {
      d[i * width + j] = Math.min(d[(i - 1) * width + j] + 1, d[i * width + j - 1] + 1, d[(i - 1) * width + j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
    }
  }
  const ops = [];
  let [i, j] = [x.length, y.length];
  while (i > 0 || j > 0) {
    const here = d[i * width + j];
    if (i > 0 && j > 0 && x[i - 1] === y[j - 1] && here === d[(i - 1) * width + j - 1]) {
      ops.push({ op: 'keep', char: x[i - 1] });
      i--;
      j--;
    } else if (i > 0 && j > 0 && here === d[(i - 1) * width + j - 1] + 1) {
      ops.push({ op: 'replace', from: x[i - 1], to: y[j - 1] });
      i--;
      j--;
    } else if (i > 0 && here === d[(i - 1) * width + j] + 1) {
      ops.push({ op: 'delete', char: x[i - 1] });
      i--;
    } else {
      ops.push({ op: 'insert', char: y[j - 1] });
      j--;
    }
  }
  return ops.reverse();
}

// "k→s, e→i, +g, -x" (nothing is printed for characters that are kept).
export function describeEdits(ops) {
  const parts = ops.filter((o) => o.op !== 'keep').map((o) => (o.op === 'replace' ? `${o.from}→${o.to}` : o.op === 'insert' ? `+${o.char}` : `-${o.char}`));
  return parts.length === 0 ? '(no edits)' : parts.join(', ');
}

// ---------------------------------------------------------------- common parts

export function lcs(a, b) {
  const [x, y] = [chars(a, 'a'), chars(b, 'b')];
  const width = y.length + 1;
  const d = new Uint16Array((x.length + 1) * width);
  for (let i = 1; i <= x.length; i++) {
    for (let j = 1; j <= y.length; j++) {
      d[i * width + j] = x[i - 1] === y[j - 1] ? d[(i - 1) * width + j - 1] + 1 : Math.max(d[(i - 1) * width + j], d[i * width + j - 1]);
    }
  }
  const out = [];
  let [i, j] = [x.length, y.length];
  while (i > 0 && j > 0) {
    if (x[i - 1] === y[j - 1]) {
      out.push(x[i - 1]);
      i--;
      j--;
    } else if (d[(i - 1) * width + j] >= d[i * width + j - 1]) i--;
    else j--;
  }
  return out.reverse().join('');
}

// The longest run of characters shared by both strings (the earliest one in `a` wins ties).
export function longestCommonSubstring(a, b) {
  const [x, y] = [chars(a, 'a'), chars(b, 'b')];
  let best = { text: '', startA: 0, startB: 0 };
  let bestLength = 0;
  let previous = new Array(y.length + 1).fill(0);
  for (let i = 1; i <= x.length; i++) {
    const row = new Array(y.length + 1).fill(0);
    for (let j = 1; j <= y.length; j++) {
      if (x[i - 1] !== y[j - 1]) continue;
      row[j] = previous[j - 1] + 1;
      if (row[j] > bestLength) {
        bestLength = row[j];
        best = { text: x.slice(i - row[j], i).join(''), startA: i - row[j], startB: j - row[j] };
      }
    }
    previous = row;
  }
  return best;
}

// Indices (in characters) of every, possibly overlapping, occurrence of `pattern` in `text`.
export function findAll(pattern, text) {
  const [p, t] = [chars(pattern, 'pattern', MAX_TEXT), chars(text, 'text', MAX_TEXT)];
  if (p.length === 0) throw new RangeError('pattern must not be empty');
  const fail = new Array(p.length).fill(0);
  for (let i = 1, k = 0; i < p.length; i++) {
    while (k > 0 && p[i] !== p[k]) k = fail[k - 1];
    if (p[i] === p[k]) k++;
    fail[i] = k;
  }
  const found = [];
  for (let i = 0, k = 0; i < t.length; i++) {
    while (k > 0 && t[i] !== p[k]) k = fail[k - 1];
    if (t[i] === p[k]) k++;
    if (k === p.length) {
      found.push(i - p.length + 1);
      k = fail[k - 1];
    }
  }
  return found;
}

// ------------------------------------------------------------ palindromes, anagrams

const normalise = (text) => Array.from(text.toLowerCase()).filter((c) => /[\p{L}\p{N}]/u.test(c));

// By default case, spaces and punctuation are ignored; { strict: true } compares the exact characters.
export function isPalindrome(text, { strict = false } = {}) {
  chars(text, 'text', MAX_TEXT); // validates the type and size
  const list = strict ? Array.from(text) : normalise(text);
  return list.every((c, i) => c === list[list.length - 1 - i]);
}

// The longest palindromic substring of the exact text (the earliest one wins ties).
export function longestPalindrome(text) {
  const list = chars(text, 'text');
  let [start, length] = [0, 0];
  const expand = (left, right) => {
    while (left >= 0 && right < list.length && list[left] === list[right]) {
      left--;
      right++;
    }
    if (right - left - 1 > length) [start, length] = [left + 1, right - left - 1];
  };
  for (let i = 0; i < list.length; i++) {
    expand(i, i);
    expand(i, i + 1);
  }
  return list.slice(start, start + length).join('');
}

const letterKey = (word) => normalise(word).sort().join('');

export function isAnagram(a, b) {
  chars(a, 'a', MAX_TEXT);
  chars(b, 'b', MAX_TEXT);
  const [x, y] = [letterKey(a), letterKey(b)];
  return x === y && x !== '';
}

// Groups of two or more words that are anagrams of each other, each group and the list sorted.
export function anagramGroups(words) {
  if (!Array.isArray(words)) throw new TypeError('words must be an array');
  const groups = new Map();
  for (const word of words) {
    if (typeof word !== 'string') throw new TypeError('words must be strings');
    const key = letterKey(word);
    if (key === '') continue;
    groups.set(key, [...(groups.get(key) ?? []), word]);
  }
  return [...groups.values()].filter((g) => g.length > 1).map((g) => [...g].sort()).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
}

// ----------------------------------------------------------- coding and ciphers

// "aaabcc" -> "3a1b2c" (the text must not contain digits, which would be ambiguous).
export function rle(text) {
  const list = chars(text, 'text', MAX_TEXT);
  if (list.some((c) => /\d/u.test(c))) throw new RangeError('Run-length encoding here needs text without digits');
  let out = '';
  for (let i = 0; i < list.length; ) {
    let j = i;
    while (j < list.length && list[j] === list[i]) j++;
    out += `${j - i}${list[i]}`;
    i = j;
  }
  return out;
}

export function unrle(text) {
  if (typeof text !== 'string') throw new TypeError('text must be a string');
  if (!/^(?:\d+[^\d])*$/u.test(text)) throw new SyntaxError(`Invalid run-length text "${text}" (expected pairs like 3a2b)`);
  let out = '';
  for (const [, count, char] of text.matchAll(/(\d+)([^\d])/gu)) {
    if (out.length + Number(count) > MAX_TEXT) throw new RangeError(`The decoded text would be longer than ${MAX_TEXT} characters`);
    if (Number(count) === 0) throw new SyntaxError('Run lengths must be at least 1');
    out += char.repeat(Number(count));
  }
  return out;
}

function shiftLetter(char, shift) {
  const code = char.charCodeAt(0);
  const base = code >= 65 && code <= 90 ? 65 : code >= 97 && code <= 122 ? 97 : null;
  return base === null ? char : String.fromCharCode(base + ((((code - base + shift) % 26) + 26) % 26));
}

export function caesar(text, shift) {
  if (typeof text !== 'string') throw new TypeError('text must be a string');
  if (!Number.isInteger(shift)) throw new TypeError('shift must be an integer');
  return Array.from(text, (c) => shiftLetter(c, shift)).join('');
}

export const rot13 = (text) => caesar(text, 13);

// Vigenère cipher: letters are shifted by the matching letter of the repeating key; other characters pass through.
export function vigenere(text, key, { decrypt = false } = {}) {
  if (typeof text !== 'string') throw new TypeError('text must be a string');
  if (typeof key !== 'string' || !/^[A-Za-z]+$/.test(key)) throw new RangeError('key must be a non-empty string of letters');
  let k = 0;
  return Array.from(text, (c) => {
    if (!/[A-Za-z]/.test(c)) return c;
    const shift = key[k++ % key.length].toLowerCase().charCodeAt(0) - 97;
    return shiftLetter(c, decrypt ? -shift : shift);
  }).join('');
}

// ------------------------------------------------------------------ suggestions

// The candidates closest to `word` (case-insensitive), nearest first, then alphabetical.
export function closestMatches(word, candidates, { max = 3, maxDistance } = {}) {
  if (!Array.isArray(candidates)) throw new TypeError('candidates must be an array');
  if (!Number.isInteger(max) || max < 1) throw new RangeError('max must be a positive integer');
  const limit = maxDistance ?? Math.max(1, Math.floor(chars(word, 'word').length / 2));
  return candidates
    .map((candidate) => ({ candidate, distance: damerauLevenshtein(word.toLowerCase(), String(candidate).toLowerCase()) }))
    .filter((m) => m.distance <= limit)
    .sort((a, b) => a.distance - b.distance || (a.candidate < b.candidate ? -1 : a.candidate > b.candidate ? 1 : 0))
    .slice(0, max)
    .map((m) => m.candidate);
}
