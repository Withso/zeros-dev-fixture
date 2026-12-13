// Exact unit conversion and dimensional analysis.
//
//   convert(5, 'km', 'mi')              Fraction, exact (conversion factors are rational)
//   Unit.parse('kg*m/s^2')              a unit expression with its dimensions and SI factor
//   Quantity.parse('5 km/h')            a value with a unit; add, sub, mul, div, pow, to, cmp
//
// Units: SI base and derived units with prefixes (G M k c m u µ n, T), imperial
// and US customary units, time units, pressure/energy units and temperature
// (K, degC, degF). Unit expressions combine names with `*`, `/`, `^` and
// parentheses: `m/s^2`, `W/(m*K)`, `kW*h`. Everything is exact (Fractions).
// Problems throw UnitError.
import { Fraction } from './rational.mjs';

export class UnitError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UnitError';
  }
}

const F = (text) => Fraction.parse(text);
const ZERO = new Fraction(0n);
const ONE = new Fraction(1n);

// Dimensions are exponents of [length, mass, time, temperature].
const DIMENSION_NAMES = ['length', 'mass', 'time', 'temperature'];
const dims = (l, m, t, k) => [l, m, t, k];

// factor: multiply by it to get SI base units (m, kg, s, K); prefix: SI prefixes allowed.
const def = (factor, d, prefix = false, offset = ZERO) => ({ factor: F(factor), dims: d, prefix, offset });

const LENGTH = dims(1, 0, 0, 0);
const MASS = dims(0, 1, 0, 0);
const TIME = dims(0, 0, 1, 0);
const TEMPERATURE = dims(0, 0, 0, 1);
const VOLUME = dims(3, 0, 0, 0);
const FORCE = dims(1, 1, -2, 0);
const PRESSURE = dims(-1, 1, -2, 0);
const ENERGY = dims(2, 1, -2, 0);
const POWER = dims(2, 1, -3, 0);
const FREQUENCY = dims(0, 0, -1, 0);

const POUND_FORCE = F('0.45359237').mul('9.80665').toString(); // exact: lb * standard gravity, in newtons

const UNITS = new Map(
  Object.entries({
    // SI (prefixable)
    m: def('1', LENGTH, true),
    g: def('0.001', MASS, true),
    s: def('1', TIME, true),
    K: def('1', TEMPERATURE, true),
    L: def('0.001', VOLUME, true),
    N: def('1', FORCE, true),
    Pa: def('1', PRESSURE, true),
    J: def('1', ENERGY, true),
    W: def('1', POWER, true),
    Hz: def('1', FREQUENCY, true),
    bar: def('100000', PRESSURE, true),
    cal: def('4.184', ENERGY, true),
    // length
    in: def('0.0254', LENGTH),
    ft: def('0.3048', LENGTH),
    yd: def('0.9144', LENGTH),
    mi: def('1609.344', LENGTH),
    nmi: def('1852', LENGTH),
    // mass
    lb: def('0.45359237', MASS),
    oz: def(F('0.45359237').div(16).toString(), MASS),
    // time
    min: def('60', TIME),
    h: def('3600', TIME),
    day: def('86400', TIME),
    week: def('604800', TIME),
    // volume, pressure, speed
    gal: def('0.003785411784', VOLUME),
    atm: def('101325', PRESSURE),
    psi: def(F(POUND_FORCE).div('0.00064516').toString(), PRESSURE),
    knot: def(F('1852').div(3600).toString(), dims(1, 0, -1, 0)),
    // temperature scales with an offset (Kelvin = value * factor + offset)
    degC: def('1', TEMPERATURE, false, F('273.15')),
    degF: def('5/9', TEMPERATURE, false, F('459.67').mul('5/9')),
  }),
);

const ALIASES = new Map(
  Object.entries({
    meter: 'm', metre: 'm', gram: 'g', second: 's', sec: 's', liter: 'L', litre: 'L', l: 'L',
    inch: 'in', foot: 'ft', feet: 'ft', yard: 'yd', mile: 'mi', pound: 'lb', ounce: 'oz',
    minute: 'min', hour: 'h', hr: 'h', kt: 'knot', '°C': 'degC', '°F': 'degF', celsius: 'degC', fahrenheit: 'degF',
  }),
);

const PREFIXES = new Map(
  Object.entries({ T: '1e12', G: '1e9', M: '1e6', k: '1e3', c: '1e-2', m: '1e-3', u: '1e-6', µ: '1e-6', n: '1e-9' }).map(
    ([p, v]) => [p, F(v)],
  ),
);

// Resolves a unit name (with optional prefix or alias) to { factor, dims, offset }.
function resolveName(name) {
  const canonical = ALIASES.get(name) ?? name;
  const direct = UNITS.get(canonical);
  if (direct) return direct;
  const prefix = PREFIXES.get(canonical[0]);
  const rest = canonical.slice(1);
  const base = prefix && rest ? UNITS.get(ALIASES.get(rest) ?? rest) : undefined;
  if (base?.prefix) {
    return { factor: base.factor.mul(prefix), dims: base.dims, offset: ZERO };
  }
  if (base) throw new UnitError(`Unit "${ALIASES.get(rest) ?? rest}" does not take a prefix ("${name}")`);
  throw new UnitError(`Unknown unit "${name}"`);
}

export function dimensionName(d) {
  const part = (list) => list.join('*');
  const named = (sign) =>
    d
      .map((e, i) => [DIMENSION_NAMES[i], e * sign])
      .filter(([, e]) => e > 0)
      .map(([n, e]) => (e === 1 ? n : `${n}^${e}`));
  const top = named(1);
  const bottom = named(-1);
  if (top.length === 0 && bottom.length === 0) return 'dimensionless';
  const numerator = top.length ? part(top) : '1';
  if (bottom.length === 0) return numerator;
  return `${numerator}/${bottom.length > 1 ? `(${part(bottom)})` : bottom[0]}`;
}

// ------------------------------------------------------------------- Unit

export class Unit {
  constructor(terms = []) {
    const merged = new Map();
    for (const [name, exp] of terms) {
      if (!Number.isInteger(exp)) throw new UnitError(`Exponent of "${name}" must be an integer`);
      merged.set(name, (merged.get(name) ?? 0) + exp);
    }
    for (const [name, exp] of merged) if (exp === 0) merged.delete(name);

    let factor = ONE;
    let offset = ZERO;
    const d = [0, 0, 0, 0];
    for (const [name, exp] of merged) {
      const info = resolveName(name);
      if (info.offset.sign !== 0 && (merged.size > 1 || exp !== 1)) {
        throw new UnitError(`"${name}" has an offset and cannot be combined with other units; use K instead`);
      }
      factor = factor.mul(info.factor.pow(exp));
      offset = info.offset;
      info.dims.forEach((e, i) => (d[i] += e * exp));
    }
    this.terms = [...merged];
    this.factor = factor;
    this.offset = offset;
    this.dims = d;
    Object.freeze(this);
  }

  static from(unit) {
    if (unit instanceof Unit) return unit;
    if (typeof unit === 'string') return Unit.parse(unit);
    throw new TypeError('unit must be a Unit or a string');
  }

  // Parses `m`, `km/h`, `kg*m/s^2`, `W/(m*K)`, `1/s`, `m^-1`, ...
  static parse(text) {
    if (typeof text !== 'string') throw new TypeError('unit must be a string');
    const source = text.trim();
    if (source === '') return new Unit();
    const tokens = [...source.matchAll(/\s*([A-Za-z°µ_][A-Za-z°µ_]*|[+-]?\d+|[*/^()])/gy)].map((m) => m[1]);
    if (tokens.join('') !== source.replace(/\s+/g, '')) throw new UnitError(`Invalid unit expression "${text}"`);
    let p = 0;
    const fail = (why) => {
      throw new UnitError(`Invalid unit expression "${text}": ${why}`);
    };

    // expr := factor (('*' | '/') factor)* ; each factor after '/' is inverted.
    const parseExpr = () => {
      const out = [];
      let sign = 1;
      for (;;) {
        for (const [name, exp] of parseFactor()) out.push([name, exp * sign]);
        const op = tokens[p];
        if (op === '*' || op === '/') {
          sign = op === '/' ? -1 : 1;
          p++;
        } else {
          return out;
        }
      }
    };
    const parseFactor = () => {
      const t = tokens[p++];
      let terms;
      if (t === undefined) fail('unexpected end');
      if (t === '(') {
        terms = parseExpr();
        if (tokens[p++] !== ')') fail('missing ")"');
      } else if (t === '1') {
        terms = [];
      } else if (/^[A-Za-z°µ_]/.test(t)) {
        terms = [[t, 1]];
      } else {
        fail(`unexpected "${t}"`);
      }
      if (tokens[p] === '^') {
        p++;
        const e = tokens[p++];
        if (e === undefined || !/^[+-]?\d+$/.test(e)) fail('expected an integer exponent after "^"');
        terms = terms.map(([name, exp]) => [name, exp * Number(e)]);
      }
      return terms;
    };

    const terms = parseExpr();
    if (p < tokens.length) fail(`unexpected "${tokens[p]}"`);
    return new Unit(terms);
  }

  multiply(other) {
    return new Unit([...this.terms, ...Unit.from(other).terms]);
  }

  divide(other) {
    return new Unit([...this.terms, ...Unit.from(other).terms.map(([n, e]) => [n, -e])]);
  }

  pow(n) {
    if (!Number.isInteger(n)) throw new TypeError('exponent must be an integer');
    return new Unit(this.terms.map(([name, e]) => [name, e * n]));
  }

  sameDimensions(other) {
    return this.dims.every((e, i) => e === other.dims[i]);
  }

  get isDimensionless() {
    return this.dims.every((e) => e === 0);
  }

  toString() {
    const part = ([name, e]) => (Math.abs(e) === 1 ? name : `${name}^${Math.abs(e)}`);
    const top = this.terms.filter(([, e]) => e > 0).map(part);
    const bottom = this.terms.filter(([, e]) => e < 0).map(part);
    if (top.length === 0 && bottom.length === 0) return '1';
    const numerator = top.length ? top.join('*') : '1';
    if (bottom.length === 0) return numerator;
    return `${numerator}/${bottom.length > 1 ? `(${bottom.join('*')})` : bottom[0]}`;
  }
}

// ------------------------------------------------------------------ convert

// Converts a value between compatible units; the result is an exact Fraction.
export function convert(value, from, to) {
  const a = Unit.from(from);
  const b = Unit.from(to);
  if (!a.sameDimensions(b)) {
    throw new UnitError(`Cannot convert ${a} to ${b} (${dimensionName(a.dims)} vs ${dimensionName(b.dims)})`);
  }
  const si = Fraction.from(value).mul(a.factor).add(a.offset);
  return si.sub(b.offset).div(b.factor);
}

// ----------------------------------------------------------------- Quantity

const QUANTITY = /^\s*([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?(?:\s*\/\s*\d+)?)\s*(.*)$/s;

export class Quantity {
  constructor(value, unit = new Unit()) {
    this.value = Fraction.from(value);
    this.unit = Unit.from(unit);
    Object.freeze(this);
  }

  // "5 km/h", "-1.5e3 m", "1/2 mi", "2.5 /s", "42" (dimensionless)
  static parse(text) {
    if (typeof text !== 'string') throw new TypeError('text must be a string');
    const m = QUANTITY.exec(text);
    if (!m) throw new UnitError(`Invalid quantity "${text}"`);
    const unit = m[2].trim();
    return new Quantity(Fraction.parse(m[1]), unit.startsWith('/') ? `1${unit}` : unit);
  }

  static from(value) {
    return value instanceof Quantity ? value : Quantity.parse(value);
  }

  get #si() {
    return this.value.mul(this.unit.factor).add(this.unit.offset);
  }

  to(unit) {
    const target = Unit.from(unit);
    return new Quantity(convert(this.value, this.unit, target), target);
  }

  #linear(op) {
    if (this.unit.offset.sign !== 0) {
      throw new UnitError(`Cannot ${op} temperatures in ${this.unit} (it has an offset); convert to K first`);
    }
  }

  // The result is expressed in this quantity's unit.
  add(other) {
    this.#linear('add');
    const o = Quantity.from(other).to(this.unit);
    return new Quantity(this.value.add(o.value), this.unit);
  }

  sub(other) {
    this.#linear('subtract');
    const o = Quantity.from(other).to(this.unit);
    return new Quantity(this.value.sub(o.value), this.unit);
  }

  // `other` is a Quantity, quantity text, or a plain scalar.
  mul(other) {
    if (other instanceof Quantity || (typeof other === 'string' && /[A-Za-z°µ]/.test(other))) {
      const o = Quantity.from(other);
      return new Quantity(this.value.mul(o.value), this.unit.multiply(o.unit));
    }
    return new Quantity(this.value.mul(other), this.unit);
  }

  div(other) {
    if (other instanceof Quantity || (typeof other === 'string' && /[A-Za-z°µ]/.test(other))) {
      const o = Quantity.from(other);
      if (o.value.sign === 0) throw new UnitError('Division by zero');
      return new Quantity(this.value.div(o.value), this.unit.divide(o.unit));
    }
    const k = Fraction.from(other);
    if (k.sign === 0) throw new UnitError('Division by zero');
    return new Quantity(this.value.div(k), this.unit);
  }

  pow(n) {
    if (!Number.isInteger(n)) throw new TypeError('exponent must be an integer');
    if (n < 0 && this.value.sign === 0) throw new UnitError('Division by zero');
    return new Quantity(this.value.pow(n), this.unit.pow(n));
  }

  cmp(other) {
    const o = Quantity.from(other);
    if (!this.unit.sameDimensions(o.unit)) {
      throw new UnitError(
        `Cannot compare ${dimensionName(this.unit.dims)} with ${dimensionName(o.unit.dims)}`,
      );
    }
    return this.#si.cmp(o.#si);
  }

  equals(other) {
    const o = Quantity.from(other);
    return this.unit.sameDimensions(o.unit) && this.cmp(o) === 0;
  }

  toNumber() {
    return this.value.toNumber();
  }

  toString() {
    const unit = this.unit.toString();
    return unit === '1' ? `${this.value}` : `${this.value} ${unit}`;
  }

  toJSON() {
    return this.toString();
  }
}
