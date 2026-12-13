// Exact unit conversion and dimensional analysis.
//
//   convert(5, 'km/h', 'm/s')            -> Fraction 25/18
//   Quantity.parse('3 m').mul(Quantity.parse('4 m')).toString()   -> '12 m^2'
//
// Values are Fractions, so conversions are exact (1 in = 127/5000 m). A Quantity
// stores its value in SI base units (m, kg, s, K, A) together with the exponent of
// each base unit.
//
// Unit expressions are products of unit names with optional integer exponents:
// "km/h", "m/s^2", "kg*m/s^2", "N m". "/" applies to the next factor only, so
// "kg/m/s" is kg * m^-1 * s^-1. SI prefixes (k, m, µ, ...) work on metric units.
// C and F are temperature scales with an offset: they can only stand alone
// ("20 C"), and a Quantity holds the absolute temperature in K.
// Errors: SyntaxError for text that is not a quantity or unit, RangeError for
// incompatible dimensions, TypeError for wrong argument types.

import { Fraction } from './fraction.mjs';

const BASE_SYMBOLS = ['m', 'kg', 's', 'K', 'A'];
const NO_DIMS = [0, 0, 0, 0, 0];
const ONE = new Fraction(1n);

const frac = (text) => Fraction.parse(text);

// name -> { factor (to SI base units), dims, metric (accepts SI prefixes), offset }
const UNITS = new Map();
function define(name, factor, dims, { metric = false, offset = null } = {}) {
  UNITS.set(name, { factor: frac(factor), dims, metric, offset: offset === null ? null : frac(offset) });
}

// length
define('m', '1', [1, 0, 0, 0, 0], { metric: true });
define('in', '0.0254', [1, 0, 0, 0, 0]);
define('ft', '0.3048', [1, 0, 0, 0, 0]);
define('yd', '0.9144', [1, 0, 0, 0, 0]);
define('mi', '1609.344', [1, 0, 0, 0, 0]);
define('nmi', '1852', [1, 0, 0, 0, 0]);
// mass (the SI base unit is the kilogram, so a gram is 1/1000)
define('g', '0.001', [0, 1, 0, 0, 0], { metric: true });
define('lb', '0.45359237', [0, 1, 0, 0, 0]);
define('oz', '0.028349523125', [0, 1, 0, 0, 0]);
define('t', '1000', [0, 1, 0, 0, 0]);
// time
define('s', '1', [0, 0, 1, 0, 0], { metric: true });
define('min', '60', [0, 0, 1, 0, 0]);
define('h', '3600', [0, 0, 1, 0, 0]);
define('d', '86400', [0, 0, 1, 0, 0]);
define('wk', '604800', [0, 0, 1, 0, 0]);
// temperature (C and F have an offset from kelvin)
define('K', '1', [0, 0, 0, 1, 0]);
define('C', '1', [0, 0, 0, 1, 0], { offset: '273.15' });
define('F', '5/9', [0, 0, 0, 1, 0], { offset: '45967/180' });
// electrical
define('A', '1', [0, 0, 0, 0, 1], { metric: true });
define('V', '1', [2, 1, -3, 0, -1], { metric: true });
define('ohm', '1', [2, 1, -3, 0, -2], { metric: true });
// derived
define('L', '0.001', [3, 0, 0, 0, 0], { metric: true });
define('N', '1', [1, 1, -2, 0, 0], { metric: true });
define('J', '1', [2, 1, -2, 0, 0], { metric: true });
define('W', '1', [2, 1, -3, 0, 0], { metric: true });
define('Pa', '1', [-1, 1, -2, 0, 0], { metric: true });
define('Hz', '1', [0, 0, -1, 0, 0], { metric: true });
define('bar', '100000', [-1, 1, -2, 0, 0], { metric: true });
define('atm', '101325', [-1, 1, -2, 0, 0]);
define('Wh', '3600', [2, 1, -2, 0, 0], { metric: true });
define('cal', '4.184', [2, 1, -2, 0, 0], { metric: true });
define('mph', '0.44704', [1, 0, -1, 0, 0]);
define('kn', '463/900', [1, 0, -1, 0, 0]);
define('rad', '1', NO_DIMS);

const ALIASES = {
  meter: 'm', meters: 'm', metre: 'm', metres: 'm', inch: 'in', inches: 'in', foot: 'ft', feet: 'ft',
  yard: 'yd', yards: 'yd', mile: 'mi', miles: 'mi', gram: 'g', grams: 'g', pound: 'lb', pounds: 'lb', lbs: 'lb',
  ounce: 'oz', ounces: 'oz', tonne: 't', second: 's', seconds: 's', sec: 's', minute: 'min', minutes: 'min',
  hour: 'h', hours: 'h', hr: 'h', day: 'd', days: 'd', week: 'wk', weeks: 'wk', kelvin: 'K', celsius: 'C',
  fahrenheit: 'F', degC: 'C', degF: 'F', '°C': 'C', '°F': 'F', liter: 'L', liters: 'L', litre: 'L', litres: 'L',
  newton: 'N', newtons: 'N', joule: 'J', joules: 'J', watt: 'W', watts: 'W', pascal: 'Pa', pascals: 'Pa',
  hertz: 'Hz', ampere: 'A', amperes: 'A', amp: 'A', amps: 'A', volt: 'V', volts: 'V', ohms: 'ohm', knot: 'kn', knots: 'kn',
};

// Longest symbols first so "da" is tried before "d".
const PREFIXES = [
  ['da', 1], ['Y', 24], ['Z', 21], ['E', 18], ['P', 15], ['T', 12], ['G', 9], ['M', 6], ['k', 3], ['h', 2],
  ['d', -1], ['c', -2], ['m', -3], ['µ', -6], ['μ', -6], ['u', -6], ['n', -9], ['p', -12], ['f', -15],
].sort((a, b) => b[0].length - a[0].length);

const power10 = (e) => (e >= 0 ? new Fraction(10n ** BigInt(e)) : new Fraction(1n, 10n ** BigInt(-e)));

function resolve(token) {
  const name = Object.hasOwn(ALIASES, token) ? ALIASES[token] : token;
  if (UNITS.has(name)) return { ...UNITS.get(name), factor: UNITS.get(name).factor };
  for (const [symbol, exponent] of PREFIXES) {
    if (!name.startsWith(symbol)) continue;
    const base = UNITS.get(name.slice(symbol.length));
    if (base?.metric) return { ...base, factor: base.factor.mul(power10(exponent)) };
  }
  throw new SyntaxError(`Unknown unit ${JSON.stringify(token)}`);
}

const TOKEN_RE = /\s*([*/])?\s*([A-Za-z°µμ_]+|1)(?:\s*\^\s*([+-]?\d+))?/y;

// Parses a unit expression into { factor, dims, offset }.
function parseUnit(text) {
  if (typeof text !== 'string') throw new TypeError('Expected a unit expression string');
  const source = text.trim();
  let factor = ONE;
  let dims = [...NO_DIMS];
  let offset = null;
  let factors = 0;
  let pos = 0;
  while (pos < source.length) {
    TOKEN_RE.lastIndex = pos;
    const m = TOKEN_RE.exec(source);
    if (m === null || m.index !== pos) throw new SyntaxError(`Cannot read the unit expression ${JSON.stringify(text)} at "${source.slice(pos)}"`);
    pos = TOKEN_RE.lastIndex;
    const [, operator, token, exponentText] = m;
    if (factors === 0 && operator !== undefined) throw new SyntaxError(`Cannot read the unit expression ${JSON.stringify(text)}`);
    factors++;
    if (token === '1') {
      if (exponentText !== undefined) throw new SyntaxError(`Cannot read the unit expression ${JSON.stringify(text)}`);
      continue;
    }
    const unit = resolve(token);
    const exponent = (operator === '/' ? -1 : 1) * (exponentText === undefined ? 1 : Number(exponentText));
    if (unit.offset !== null) {
      if (exponent !== 1) throw new SyntaxError(`${token} is a temperature scale and cannot be raised to a power or divided by`);
      offset = unit.offset;
    }
    factor = factor.mul(unit.factor.pow(exponent));
    dims = dims.map((d, i) => d + unit.dims[i] * exponent);
  }
  if (offset !== null && factors !== 1) {
    throw new SyntaxError(`Temperature scales C and F cannot be combined with other units: ${JSON.stringify(text)}`);
  }
  return { factor, dims, offset };
}

const sameDims = (a, b) => a.every((d, i) => d === b[i]);

function dimensionString(dims) {
  const parts = dims.flatMap((d, i) => (d === 0 ? [] : [d === 1 ? BASE_SYMBOLS[i] : `${BASE_SYMBOLS[i]}^${d}`]));
  return parts.length > 0 ? parts.join(' ') : 'dimensionless';
}

/** The dimensions (as text, e.g. "m s^-1"), SI factor and offset of a unit expression. */
export function describeUnit(text) {
  const { factor, dims, offset } = parseUnit(text);
  return { dimensions: dimensionString(dims), factor, offset };
}

const NUMBER_RE = /^\s*([+-]?(?:\d+\/\d+|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?))\s*(.*)$/s;

export class Quantity {
  /** `value` is in SI base units; `dims` holds the exponents of m, kg, s, K and A. */
  constructor(value, dims = NO_DIMS) {
    if (!Array.isArray(dims) || dims.length !== BASE_SYMBOLS.length || !dims.every(Number.isInteger)) {
      throw new TypeError('Expected five integer dimension exponents');
    }
    this.si = Fraction.from(value);
    this.dims = Object.freeze([...dims]);
    Object.freeze(this);
  }

  /** A quantity from a value (Fraction, BigInt, number or string) in the given unit. */
  static of(value, unit) {
    const { factor, dims, offset } = parseUnit(unit);
    return new Quantity(Fraction.from(value).mul(factor).add(offset ?? 0), dims);
  }

  /** Parses "5 km/h", "1/2 m", "-3.5e2 g" or a bare number. */
  static parse(text) {
    if (typeof text !== 'string') throw new TypeError('Expected a string');
    const m = NUMBER_RE.exec(text);
    if (m === null) throw new SyntaxError(`Expected a number at the start of ${JSON.stringify(text)}`);
    return Quantity.of(Fraction.parse(m[1]), m[2]);
  }

  get dimension() {
    return dimensionString(this.dims);
  }

  /** The value expressed in `unit`, as a Fraction. */
  to(unit) {
    const { factor, dims, offset } = parseUnit(unit);
    if (!sameDims(this.dims, dims)) {
      throw new RangeError(`Cannot convert ${this.toString()} to ${unit.trim() || 'a number'}: dimensions ${this.dimension} and ${dimensionString(dims)} differ`);
    }
    return this.si.sub(offset ?? 0).div(factor);
  }

  #sameDimensionsAs(other, what) {
    if (!(other instanceof Quantity)) throw new TypeError('Expected a Quantity');
    if (!sameDims(this.dims, other.dims)) {
      throw new RangeError(`Cannot ${what} quantities with dimensions ${this.dimension} and ${other.dimension}`);
    }
  }

  add(other) {
    this.#sameDimensionsAs(other, 'add');
    return new Quantity(this.si.add(other.si), this.dims);
  }

  sub(other) {
    this.#sameDimensionsAs(other, 'subtract');
    return new Quantity(this.si.sub(other.si), this.dims);
  }

  /** Multiplies by a Quantity (dimensions add) or a scalar. */
  mul(other) {
    if (other instanceof Quantity) return new Quantity(this.si.mul(other.si), this.dims.map((d, i) => d + other.dims[i]));
    return new Quantity(this.si.mul(Fraction.from(other)), this.dims);
  }

  /** Divides by a Quantity (dimensions subtract) or a scalar. */
  div(other) {
    if (other instanceof Quantity) return new Quantity(this.si.div(other.si), this.dims.map((d, i) => d - other.dims[i]));
    return new Quantity(this.si.div(Fraction.from(other)), this.dims);
  }

  pow(n) {
    if (!Number.isInteger(n)) throw new TypeError('Expected an integer exponent');
    return new Quantity(this.si.pow(n), this.dims.map((d) => d * n));
  }

  neg() {
    return new Quantity(this.si.neg(), this.dims);
  }

  equals(other) {
    return other instanceof Quantity && sameDims(this.dims, other.dims) && this.si.equals(other.si);
  }

  /** "5000 m" in SI base units, or "5 km" when a unit is given. */
  toString(unit) {
    if (unit !== undefined) return `${this.to(unit)} ${unit.trim()}`.trim();
    const parts = this.dims.flatMap((d, i) => (d === 0 ? [] : [d === 1 ? BASE_SYMBOLS[i] : `${BASE_SYMBOLS[i]}^${d}`]));
    return [this.si.toString(), ...parts].join(' ');
  }
}

/** Converts a value (Fraction, BigInt, number or string) between two unit expressions, exactly. */
export function convert(value, from, to) {
  return Quantity.of(value, from).to(to);
}

/**
 * Formats a Fraction in a unit: whole numbers and terminating decimals are written out
 * in full (1.609344 km), other values as a fraction with a decimal approximation.
 */
export function formatValue(value, unit = '') {
  const suffix = unit.trim() === '' ? '' : ` ${unit.trim()}`;
  let d = value.denominator;
  let twos = 0;
  let fives = 0;
  while (d % 2n === 0n) {
    d /= 2n;
    twos++;
  }
  while (d % 5n === 0n) {
    d /= 5n;
    fives++;
  }
  if (d !== 1n) {
    const approx = String(Number(value.toNumber().toPrecision(12)));
    return `${value} ≈ ${approx}${suffix}`;
  }
  const places = Math.max(twos, fives);
  if (places === 0) return `${value}${suffix}`;
  const scaled = (value.numerator * 10n ** BigInt(places)) / value.denominator;
  const digits = (scaled < 0n ? -scaled : scaled).toString().padStart(places + 1, '0');
  const text = `${scaled < 0n ? '-' : ''}${digits.slice(0, -places)}.${digits.slice(-places)}`;
  return `${text}${suffix}`;
}
