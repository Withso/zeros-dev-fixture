// Unit conversion, exact: every conversion factor is a Fraction, so
// `convertExact(1, 'ft', 'in')` is exactly 12 and 0.1 inch in metres is exactly
// 127/50000. Units can be combined (`km/h`, `kg*m/s^2`, `W*h`, `1/s`).
//
//   parseUnit('km/h')                 { factor, dims, offset, affine }
//   convert(36, 'km/h', 'm/s')        10 (a number)
//   convertExact('0.1', 'in', 'm')    Fraction 127/50000
//   convertQuantity('5 km', 'mi')     parse a quantity text, then convert
//   parseQuantity('5 km')             { value: Fraction, unit: 'km' }
//   dimensionOf('N')                  'force'
//   listUnits()                       the unit names (SI prefixes also apply, see PREFIXES)
//
// Unit expressions: names joined with `*` and `/` (evaluated left to right, so
// `kg/m*s` is `(kg/m)*s`), `^` with an integer exponent, parentheses, and the
// number `1` (`1/s`). A name is a unit (`ft`) or an SI prefix plus a unit that
// accepts prefixes (`km`, `mL`, `kWh`, `uA`...). An exact name always wins over
// a prefix reading, so `min` is the minute, `mi` the mile and `h` the hour.
//
// Temperature: `K` combines with other units (`J/K`), but `degC` and `degF`
// (`°C`, `°F`) have an offset and may only be used on their own.
//
// Errors: a TypeError for arguments of the wrong JavaScript type, and a
// UnitError (a CalcError) for an unknown unit, a malformed unit or quantity,
// or units of different dimensions (`Cannot convert 'm' to 's' ...`).

import { Fraction } from './fraction.mjs';
import { CalcError } from './lexer.mjs';

export class UnitError extends CalcError {}

// Dimension vector: exponents of [length, mass, time, temperature]; SI base
// units are metre, kilogram, second and kelvin.
const DIM_NAMES = ['length', 'mass', 'time', 'temperature'];
const NAMED_DIMENSIONS = new Map([
  ['0,0,0,0', 'dimensionless'],
  ['1,0,0,0', 'length'],
  ['0,1,0,0', 'mass'],
  ['0,0,1,0', 'time'],
  ['0,0,0,1', 'temperature'],
  ['2,0,0,0', 'area'],
  ['3,0,0,0', 'volume'],
  ['1,0,-1,0', 'speed'],
  ['1,0,-2,0', 'acceleration'],
  ['0,0,-1,0', 'frequency'],
  ['1,1,-2,0', 'force'],
  ['-1,1,-2,0', 'pressure'],
  ['2,1,-2,0', 'energy'],
  ['2,1,-3,0', 'power'],
]);

const F = (text) => Fraction.parse(text);
const dims = (length = 0, mass = 0, time = 0, temperature = 0) => [length, mass, time, temperature];

/** Largest absolute exponent accepted after `^`. */
const MAX_EXPONENT = 12;

const PREFIXES = {
  n: F('1e-9'),
  u: F('1e-6'),
  µ: F('1e-6'),
  μ: F('1e-6'),
  m: F('1e-3'),
  c: F('1e-2'),
  d: F('1e-1'),
  h: F('1e2'),
  k: F('1e3'),
  M: F('1e6'),
  G: F('1e9'),
  T: F('1e12'),
};

// name -> [factor to the SI base units, dimension vector, accepts prefixes]
const PRESSURE = dims(-1, 1, -2);
const ENERGY = dims(2, 1, -2);
const gallon = F('0.003785411784');
const lbf = F('4.4482216152605'); // newtons
const BASE_UNITS = new Map([
  ['m', [F('1'), dims(1), true]],
  ['g', [F('0.001'), dims(0, 1), true]],
  ['s', [F('1'), dims(0, 0, 1), true]],
  ['K', [F('1'), dims(0, 0, 0, 1), true]],
  ['L', [F('0.001'), dims(3), true]],
  ['l', [F('0.001'), dims(3), true]],
  ['N', [F('1'), dims(1, 1, -2), true]],
  ['J', [F('1'), ENERGY, true]],
  ['W', [F('1'), dims(2, 1, -3), true]],
  ['Pa', [F('1'), PRESSURE, true]],
  ['Hz', [F('1'), dims(0, 0, -1), true]],
  ['Wh', [F('3600'), ENERGY, true]],
  ['cal', [F('4.184'), ENERGY, true]],
  ['bar', [F('100000'), PRESSURE, true]],
  ['in', [F('0.0254'), dims(1), false]],
  ['ft', [F('0.3048'), dims(1), false]],
  ['yd', [F('0.9144'), dims(1), false]],
  ['mi', [F('1609.344'), dims(1), false]],
  ['nmi', [F('1852'), dims(1), false]],
  ['lb', [F('0.45359237'), dims(0, 1), false]],
  ['oz', [F('0.45359237').div(F('16')), dims(0, 1), false]],
  ['min', [F('60'), dims(0, 0, 1), false]],
  ['h', [F('3600'), dims(0, 0, 1), false]],
  ['d', [F('86400'), dims(0, 0, 1), false]],
  ['wk', [F('604800'), dims(0, 0, 1), false]],
  ['pt', [gallon.div(F('8')), dims(3), false]],
  ['qt', [gallon.div(F('4')), dims(3), false]],
  ['gal', [gallon, dims(3), false]],
  ['atm', [F('101325'), PRESSURE, false]],
  ['psi', [lbf.div(F('0.0254').pow(2)), PRESSURE, false]],
]);

// Temperature scales with an offset: kelvin = value * factor + offset.
const AFFINE_UNITS = new Map([
  ['degC', [F('1'), F('273.15')]],
  ['°C', [F('1'), F('273.15')]],
  ['degF', [F('5').div(F('9')), F('459.67').mul(F('5')).div(F('9'))]],
  ['°F', [F('5').div(F('9')), F('459.67').mul(F('5')).div(F('9'))]],
]);

const ZERO = F('0');
const ONE = F('1');
const unitless = () => ({ factor: ONE, dims: dims(), offset: ZERO, affine: false });

function lookupName(name) {
  const affine = AFFINE_UNITS.get(name);
  if (affine) return { factor: affine[0], dims: dims(0, 0, 0, 1), offset: affine[1], affine: true };
  const exact = BASE_UNITS.get(name);
  if (exact) return { factor: exact[0], dims: [...exact[1]], offset: ZERO, affine: false };
  const prefix = PREFIXES[name[0]];
  const rest = BASE_UNITS.get(name.slice(1));
  if (prefix !== undefined && rest !== undefined && rest[2]) {
    return { factor: prefix.mul(rest[0]), dims: [...rest[1]], offset: ZERO, affine: false };
  }
  throw new UnitError(`Unknown unit '${name}'`);
}

function notAffine(unit) {
  if (unit.affine) throw new UnitError('A temperature scale with an offset (degC, degF) can only be used on its own');
}

const multiply = (a, b) => {
  notAffine(a);
  notAffine(b);
  return { factor: a.factor.mul(b.factor), dims: a.dims.map((d, i) => d + b.dims[i]), offset: ZERO, affine: false };
};
const divide = (a, b) => {
  notAffine(a);
  notAffine(b);
  return { factor: a.factor.div(b.factor), dims: a.dims.map((d, i) => d - b.dims[i]), offset: ZERO, affine: false };
};
const power = (a, n) => {
  notAffine(a);
  return { factor: a.factor.pow(n), dims: a.dims.map((d) => d * n), offset: ZERO, affine: false };
};

const TOKEN_RE = /\s*(?:([A-Za-zµμ°_]+)|(\d+)|(\S))/y;

function tokenizeUnit(text) {
  const tokens = [];
  TOKEN_RE.lastIndex = 0;
  let match;
  const source = text.trimEnd();
  while (TOKEN_RE.lastIndex < source.length && (match = TOKEN_RE.exec(source)) !== null) {
    if (match[1] !== undefined) tokens.push({ type: 'name', text: match[1] });
    else if (match[2] !== undefined) tokens.push({ type: 'int', text: match[2] });
    else tokens.push({ type: 'op', text: match[3] });
  }
  return tokens;
}

/**
 * Parse a unit expression such as "km/h" into `{ factor, dims, offset, affine }`:
 * `factor` (a Fraction) converts to SI base units, `dims` is the dimension
 * vector [length, mass, time, temperature], and `offset` is non-zero only for a
 * lone degC or degF (then `affine` is true).
 */
export function parseUnit(text) {
  if (typeof text !== 'string') throw new TypeError('unit must be a string');
  const tokens = tokenizeUnit(text);
  if (tokens.length === 0) throw new UnitError('Empty unit');
  let pos = 0;
  const peek = () => tokens[pos];
  const isOp = (op) => peek()?.type === 'op' && peek().text === op;

  function parseExpression() {
    let left = parseTerm();
    while (isOp('*') || isOp('/')) {
      const op = tokens[pos++].text;
      const right = parseTerm();
      left = op === '*' ? multiply(left, right) : divide(left, right);
    }
    return left;
  }

  function parseTerm() {
    const base = parseFactor();
    if (!isOp('^')) return base;
    pos++;
    const sign = isOp('-') ? (pos++, -1) : 1;
    const token = peek();
    if (token?.type !== 'int') throw new UnitError(`Expected an integer exponent after '^' in '${text}'`);
    pos++;
    const exponent = sign * Number(token.text);
    if (Math.abs(exponent) > MAX_EXPONENT) throw new UnitError(`Exponent ${exponent} is too large (limit ${MAX_EXPONENT})`);
    return power(base, exponent);
  }

  function parseFactor() {
    const token = tokens[pos++];
    if (token === undefined) throw new UnitError(`Unexpected end of unit '${text}'`);
    if (token.type === 'name') return lookupName(token.text);
    if (token.type === 'int' && token.text === '1') return unitless();
    if (token.type === 'op' && token.text === '(') {
      const inner = parseExpression();
      if (!isOp(')')) throw new UnitError(`Missing ')' in unit '${text}'`);
      pos++;
      return inner;
    }
    throw new UnitError(`Unexpected '${token.text}' in unit '${text}'`);
  }

  const unit = parseExpression();
  if (pos < tokens.length) throw new UnitError(`Unexpected '${tokens[pos].text}' in unit '${text}'`);
  return unit;
}

/** The name of a unit's dimension: 'length', 'speed', 'force', ... or e.g. 'length^2*time^-1'. */
export function dimensionOf(text) {
  const { dims: vector } = typeof text === 'string' ? parseUnit(text) : text;
  return (
    NAMED_DIMENSIONS.get(vector.join(',')) ??
    vector
      .map((d, i) => (d === 0 ? null : d === 1 ? DIM_NAMES[i] : `${DIM_NAMES[i]}^${d}`))
      .filter(Boolean)
      .join('*')
  );
}

/** Convert a value to a Fraction: a Fraction, BigInt, finite number or numeric string. */
function toValue(value) {
  if (!(value instanceof Fraction) && !['bigint', 'number', 'string'].includes(typeof value)) {
    throw new TypeError('value must be a Fraction, BigInt, number or string');
  }
  try {
    return Fraction.from(value);
  } catch (error) {
    throw new UnitError(`Invalid value: ${error.message}`);
  }
}

/** Convert exactly; the result is a Fraction. `value` may be a Fraction, BigInt, number or string. */
export function convertExact(value, from, to) {
  const amount = toValue(value);
  const source = parseUnit(from);
  const target = parseUnit(to);
  if (source.dims.some((d, i) => d !== target.dims[i])) {
    throw new UnitError(`Cannot convert '${from}' to '${to}' (${dimensionOf(source)} vs ${dimensionOf(target)})`);
  }
  return amount.mul(source.factor).add(source.offset).sub(target.offset).div(target.factor);
}

/** Convert; the result is a number (the nearest double to the exact answer). */
export function convert(value, from, to) {
  return convertExact(value, from, to).toNumber();
}

const QUANTITY_RE = /^\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?(?:\/\d+)?)\s*(.*?)\s*$/s;

/** Split "5 km/h" into `{ value: Fraction(5), unit: 'km/h' }`. The value is a decimal, an `a/b` fraction or `1e3`. */
export function parseQuantity(text) {
  if (typeof text !== 'string') throw new TypeError('quantity must be a string');
  const match = QUANTITY_RE.exec(text);
  if (match === null) throw new UnitError(`Invalid quantity '${text}': expected a number followed by a unit`);
  if (match[2] === '') throw new UnitError(`Invalid quantity '${text}': missing unit`);
  parseUnit(match[2]);
  return { value: Fraction.parse(match[1]), unit: match[2] };
}

/** Convert a quantity text: `convertQuantity('5 km', 'mi')`. With `{ exact: true }` the result is a Fraction. */
export function convertQuantity(text, to, { exact = false } = {}) {
  const { value, unit } = parseQuantity(text);
  const result = convertExact(value, unit, to);
  return exact ? result : result.toNumber();
}

/** The unit names without prefixes, sorted: ['Hz', 'J', ...]. */
export function listUnits() {
  return [...BASE_UNITS.keys(), ...[...AFFINE_UNITS.keys()].filter((name) => !name.startsWith('°'))].sort();
}

export const UNIT_PREFIXES = Object.freeze(Object.fromEntries(Object.entries(PREFIXES).map(([k, v]) => [k, String(v)])));
