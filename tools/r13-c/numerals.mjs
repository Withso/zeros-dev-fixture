// Numbers as text: Roman numerals, English words, ordinals and digit grouping.
//
//   toRoman(1994)                  'MCMXCIV'          1 to 3999
//   fromRoman('MCMXCIV')           1994               strict: only canonical numerals are accepted
//   toWords(123)                   'one hundred twenty-three'     any integer below 10^36 in magnitude
//   toWords(1005, { and: true })   'one thousand and five'        British style
//   fromWords('minus forty-two')   -42n               strict: only the canonical wording is accepted
//   ordinalWords(42)               'forty-second'     ordinalSuffix(42) is '42nd'
//   formatGrouped(1234567)         '1,234,567'        { separator, size }
//
// Integers may be numbers, BigInts or digit strings.
export const MAX_ABS = 10n ** 36n - 1n;

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const SCALES = ['', 'thousand', 'million', 'billion', 'trillion', 'quadrillion', 'quintillion', 'sextillion', 'septillion', 'octillion', 'nonillion', 'decillion'];

function toInteger(value) {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) throw new RangeError('Number is not a safe integer');
    return BigInt(value);
  }
  if (typeof value === 'string' && /^\s*[+-]?\d+\s*$/.test(value)) return BigInt(value.trim());
  throw new TypeError('value must be an integer');
}

// ------------------------------------------------------------------- Roman

const ROMAN = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
const ROMAN_VALUE = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };

export function toRoman(value) {
  let n = Number(toInteger(value));
  if (n < 1 || n > 3999) throw new RangeError('Roman numerals cover 1 to 3999');
  let out = '';
  for (const [v, symbol] of ROMAN) {
    while (n >= v) {
      out += symbol;
      n -= v;
    }
  }
  return out;
}

export function fromRoman(text) {
  if (typeof text !== 'string') throw new TypeError('text must be a string');
  const s = text.trim().toUpperCase();
  if (!/^[IVXLCDM]+$/.test(s)) throw new SyntaxError(`Invalid Roman numeral "${text}"`);
  let total = 0;
  for (let i = 0; i < s.length; i++) {
    const v = ROMAN_VALUE[s[i]];
    total += i + 1 < s.length && v < ROMAN_VALUE[s[i + 1]] ? -v : v;
  }
  if (total < 1 || total > 3999 || toRoman(total) !== s) throw new SyntaxError(`Invalid Roman numeral "${text}"`);
  return total;
}

// ------------------------------------------------------------------- words

function below100(n) {
  if (n < 20) return ONES[n];
  return TENS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : '');
}

// One group of three digits (1..999) as words; with `british`, "and" precedes the tens when `needAnd`.
function group(n, british, higher) {
  const parts = [];
  const hundreds = Math.floor(n / 100);
  const rest = n % 100;
  if (hundreds) parts.push(`${ONES[hundreds]} hundred`);
  if (rest) parts.push(british && (hundreds || higher) ? `and ${below100(rest)}` : below100(rest));
  return parts.join(' ');
}

export function toWords(value, { and = false } = {}) {
  const n = toInteger(value);
  if (n > MAX_ABS || n < -MAX_ABS) throw new RangeError('Numbers must be below 10^36 in magnitude');
  if (n === 0n) return 'zero';
  const groups = [];
  for (let m = n < 0n ? -n : n; m > 0n; m /= 1000n) groups.push(Number(m % 1000n));
  const parts = [];
  for (let i = groups.length - 1; i >= 0; i--) {
    if (groups[i] === 0) continue;
    const isLast = i === 0;
    const text = group(groups[i], and && isLast, groups.length > 1);
    parts.push(i > 0 ? `${text} ${SCALES[i]}` : text);
  }
  return (n < 0n ? 'minus ' : '') + parts.join(' ');
}

const WORD_VALUE = new Map([...ONES.map((w, i) => [w, i]), ...TENS.map((w, i) => [w, i * 10]).filter(([w]) => w)]);

// Reads the canonical English wording of an integer (hyphens, "and" and "negative" are accepted).
export function fromWords(text) {
  if (typeof text !== 'string') throw new TypeError('text must be a string');
  let tokens = text.toLowerCase().replaceAll('-', ' ').split(/\s+/).filter(Boolean);
  const negative = tokens[0] === 'minus' || tokens[0] === 'negative';
  if (negative) tokens = tokens.slice(1);
  tokens = tokens.filter((t) => t !== 'and');
  if (tokens.length === 0) throw new SyntaxError(`Invalid number words "${text}"`);
  let total = 0n;
  let current = 0n;
  for (const token of tokens) {
    const scale = SCALES.indexOf(token);
    if (WORD_VALUE.has(token)) current += BigInt(WORD_VALUE.get(token));
    else if (token === 'hundred') current = (current === 0n ? 1n : current) * 100n;
    else if (scale > 0) {
      total += (current === 0n ? 1n : current) * 1000n ** BigInt(scale);
      current = 0n;
    } else throw new SyntaxError(`Unknown word "${token}" in "${text}"`);
  }
  const value = total + current;
  if (value > MAX_ABS) throw new RangeError('Numbers must be below 10^36 in magnitude');
  const canonical = toWords(value).split(/[\s-]+/).join(' ');
  if (canonical !== tokens.join(' ')) throw new SyntaxError(`"${text}" is not the standard wording of a number (expected "${toWords(value)}")`);
  return negative ? -value : value;
}

// ---------------------------------------------------------------- ordinals

const ORDINAL_WORDS = { one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth' };

export function ordinalWords(value) {
  const words = toWords(value);
  const cut = Math.max(words.lastIndexOf(' '), words.lastIndexOf('-')) + 1;
  const last = words.slice(cut);
  const ordinal = ORDINAL_WORDS[last] ?? (last.endsWith('y') ? `${last.slice(0, -1)}ieth` : `${last}th`);
  return words.slice(0, cut) + ordinal;
}

// "1st", "2nd", "3rd", "4th", "11th", "112th", "-1st".
export function ordinalSuffix(value) {
  const n = toInteger(value);
  const abs = n < 0n ? -n : n;
  const lastTwo = Number(abs % 100n);
  const suffix = lastTwo >= 11 && lastTwo <= 13 ? 'th' : { 1: 'st', 2: 'nd', 3: 'rd' }[lastTwo % 10] ?? 'th';
  return `${n}${suffix}`;
}

// ---------------------------------------------------------------- grouping

export function formatGrouped(value, { separator = ',', size = 3 } = {}) {
  if (typeof separator !== 'string') throw new TypeError('separator must be a string');
  if (!Number.isInteger(size) || size < 1 || size > 100) throw new RangeError('size must be an integer from 1 to 100');
  const n = toInteger(value);
  const digits = (n < 0n ? -n : n).toString();
  const parts = [];
  for (let end = digits.length; end > 0; end -= size) parts.unshift(digits.slice(Math.max(0, end - size), end));
  return (n < 0n ? '-' : '') + parts.join(separator);
}
