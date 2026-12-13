// Unit conversion with exact arithmetic.
//
//   convert(5, "km", "mi")           -> 3.1068559611866697
//   convert(1, "kWh", "J")           -> 3600000
//   convert(100, "km/h", "m/s")      -> 27.77777777777778
//   convert(100, "degC", "degF")     -> 212
//   convert(1, "ft", "in", { exact: true }) -> Rational 12
//
// Every unit is stored as an exact Rational factor to the base units (metre, kilogram,
// second, kelvin and bit) plus a dimension vector, so conversions are computed on
// fractions and rounded to a double only at the very end. Unit expressions combine
// units with `*`, `/`, `^` and parentheses: "m/s^2", "kg*m/s^2", "W*h", "m²".
// Metric prefixes work on the units marked below (km, mg, ms, kPa, GiB ...). Temperature
// scales (degC, degF) have an offset, so they can only be used on their own.

import { Rational } from "./rational.mjs";
import { CalcError } from "./errors.mjs";

const BASE = ["length", "mass", "time", "temperature", "data"];
const MAX_EXPONENT = 30;

const dec = (text) => Rational.parse(text);
const dim = (spec = {}) => BASE.map((name) => spec[name] ?? 0);
const ZERO = new Rational(0n);
const ONE = new Rational(1n);

const SI_PREFIXES = [
  { symbol: "T", name: "tera", factor: dec("1e12") },
  { symbol: "G", name: "giga", factor: dec("1e9") },
  { symbol: "M", name: "mega", factor: dec("1e6") },
  { symbol: "k", name: "kilo", factor: dec("1e3") },
  { symbol: "h", name: "hecto", factor: dec("1e2") },
  { symbol: "d", name: "deci", factor: dec("1e-1") },
  { symbol: "c", name: "centi", factor: dec("1e-2") },
  { symbol: "m", name: "milli", factor: dec("1e-3") },
  { symbol: "u", name: "micro", factor: dec("1e-6") },
  { symbol: "µ", name: "micro", factor: dec("1e-6") },
  { symbol: "n", name: "nano", factor: dec("1e-9") },
  { symbol: "p", name: "pico", factor: dec("1e-12") },
];
const BINARY_PREFIXES = [
  { symbol: "Ki", name: "kibi", factor: new Rational(2n ** 10n) },
  { symbol: "Mi", name: "mebi", factor: new Rational(2n ** 20n) },
  { symbol: "Gi", name: "gibi", factor: new Rational(2n ** 30n) },
  { symbol: "Ti", name: "tebi", factor: new Rational(2n ** 40n) },
];

// symbols and names are the spellings; factor converts to the base units; offset is added
// after scaling (temperature scales); prefixes is "si", "binary" or "si+binary".
const UNITS = [];
function define(group, symbols, names, spec, factor, { offset = null, prefixes = null } = {}) {
  UNITS.push({ group, symbols, names, dimension: dim(spec), factor, offset: offset ?? ZERO, affine: offset !== null, prefixes });
  return factor;
}

// ---- length
define("length", ["m"], ["meter", "meters", "metre", "metres"], { length: 1 }, ONE, { prefixes: "si" });
const inch = define("length", ["in"], ["inch", "inches"], { length: 1 }, dec("0.0254"));
const foot = define("length", ["ft"], ["foot", "feet"], { length: 1 }, dec("0.3048"));
define("length", ["yd"], ["yard", "yards"], { length: 1 }, dec("0.9144"));
const mile = define("length", ["mi"], ["mile", "miles"], { length: 1 }, dec("1609.344"));
const nauticalMile = define("length", ["nmi"], [], { length: 1 }, dec("1852"));
// ---- mass
define("mass", ["g"], ["gram", "grams"], { mass: 1 }, dec("0.001"), { prefixes: "si" });
const pound = define("mass", ["lb", "lbs"], ["pound", "pounds"], { mass: 1 }, dec("0.45359237"));
define("mass", ["oz"], ["ounce", "ounces"], { mass: 1 }, pound.div(new Rational(16n)));
define("mass", ["t"], ["tonne", "tonnes"], { mass: 1 }, dec("1000"));
// ---- time
define("time", ["s", "sec"], ["second", "seconds"], { time: 1 }, ONE, { prefixes: "si" });
define("time", ["min"], ["minute", "minutes"], { time: 1 }, dec("60"));
const hour = define("time", ["h", "hr"], ["hour", "hours"], { time: 1 }, dec("3600"));
define("time", ["d"], ["day", "days"], { time: 1 }, dec("86400"));
define("time", ["wk"], ["week", "weeks"], { time: 1 }, dec("604800"));
define("frequency", ["Hz"], ["hertz"], { time: -1 }, ONE, { prefixes: "si" });
// ---- temperature (K can be combined with other units; the scales below cannot)
define("temperature", ["K"], ["kelvin"], { temperature: 1 }, ONE, { prefixes: "si" });
define("temperature", ["degC", "°C"], ["celsius"], { temperature: 1 }, ONE, { offset: dec("273.15") });
define("temperature", ["degF", "°F"], ["fahrenheit"], { temperature: 1 }, dec("5").div(dec("9")), {
  offset: dec("459.67").mul(dec("5")).div(dec("9")),
});
// ---- area and volume
define("area", ["ha"], ["hectare", "hectares"], { length: 2 }, dec("10000"));
define("area", ["acre"], ["acres"], { length: 2 }, dec("4046.8564224"));
define("volume", ["L", "l"], ["liter", "liters", "litre", "litres"], { length: 3 }, dec("0.001"), { prefixes: "si" });
const gallon = define("volume", ["gal"], ["gallon", "gallons"], { length: 3 }, dec("231").mul(inch.pow(3)));
define("volume", ["qt"], ["quart", "quarts"], { length: 3 }, gallon.div(dec("4")));
define("volume", ["pt"], ["pint", "pints"], { length: 3 }, gallon.div(dec("8")));
define("volume", ["cup"], ["cups"], { length: 3 }, gallon.div(dec("16")));
const fluidOunce = define("volume", ["floz"], [], { length: 3 }, gallon.div(dec("128")));
define("volume", ["tbsp"], [], { length: 3 }, fluidOunce.div(dec("2")));
define("volume", ["tsp"], [], { length: 3 }, fluidOunce.div(dec("6")));
// ---- speed
define("speed", ["kn"], ["knot", "knots"], { length: 1, time: -1 }, nauticalMile.div(hour));
define("speed", ["mph"], [], { length: 1, time: -1 }, mile.div(hour));
// ---- force, energy, power, pressure
define("force", ["N"], ["newton", "newtons"], { mass: 1, length: 1, time: -2 }, ONE, { prefixes: "si" });
const poundForce = define("force", ["lbf"], [], { mass: 1, length: 1, time: -2 }, dec("4.4482216152605"));
define("energy", ["J"], ["joule", "joules"], { mass: 1, length: 2, time: -2 }, ONE, { prefixes: "si" });
define("energy", ["cal"], ["calorie", "calories"], { mass: 1, length: 2, time: -2 }, dec("4.184"), { prefixes: "si" });
define("energy", ["Wh"], [], { mass: 1, length: 2, time: -2 }, dec("3600"), { prefixes: "si" });
define("energy", ["BTU"], [], { mass: 1, length: 2, time: -2 }, dec("1055.05585262"));
define("power", ["W"], ["watt", "watts"], { mass: 1, length: 2, time: -3 }, ONE, { prefixes: "si" });
define("power", ["hp"], [], { mass: 1, length: 2, time: -3 }, dec("550").mul(foot).mul(poundForce));
const pressureDim = { mass: 1, length: -1, time: -2 };
define("pressure", ["Pa"], ["pascal", "pascals"], pressureDim, ONE, { prefixes: "si" });
define("pressure", ["bar"], [], pressureDim, dec("100000"), { prefixes: "si" });
define("pressure", ["atm"], [], pressureDim, dec("101325"));
define("pressure", ["psi"], [], pressureDim, poundForce.div(inch.pow(2)));
define("pressure", ["mmHg"], [], pressureDim, dec("133.322387415"));
// ---- data
define("data", ["bit", "bits"], [], { data: 1 }, ONE, { prefixes: "si+binary" });
define("data", ["B"], ["byte", "bytes"], { data: 1 }, dec("8"), { prefixes: "si+binary" });

// Spelling -> unit, with the kind of spelling ("symbol" or "name") for prefix matching.
const TABLE = new Map();
for (const unit of UNITS) {
  for (const symbol of unit.symbols) TABLE.set(symbol, { unit, kind: "symbol" });
  for (const name of unit.names) TABLE.set(name, { unit, kind: "name" });
}

const DIMENSION_NAMES = new Map();
for (const unit of UNITS) {
  const key = unit.dimension.join(",");
  if (!DIMENSION_NAMES.has(key)) DIMENSION_NAMES.set(key, unit.group);
}
DIMENSION_NAMES.set("0,0,1,0,0", "time");
DIMENSION_NAMES.set("0,0,0,0,0", "dimensionless");
DIMENSION_NAMES.set("1,0,-2,0,0", "acceleration");

// A short name for a dimension vector: "length", "speed", or "length^2/time" when it has none.
export function dimensionName(dimension) {
  if (!Array.isArray(dimension) || dimension.length !== BASE.length) {
    throw new TypeError("expected a dimension vector with one exponent per base dimension");
  }
  const known = DIMENSION_NAMES.get(dimension.join(","));
  if (known) return known;
  const part = (i) => (Math.abs(dimension[i]) === 1 ? BASE[i] : `${BASE[i]}^${Math.abs(dimension[i])}`);
  const top = BASE.map((_, i) => i).filter((i) => dimension[i] > 0).map(part).join("*");
  const bottom = BASE.map((_, i) => i).filter((i) => dimension[i] < 0).map(part).join("*");
  return bottom === "" ? top : `${top || "1"}/${bottom}`;
}

const resolved = new Map();

// The scaled unit behind one spelling such as "km", "kilometers" or "MiB"; null if unknown.
function lookup(spelling) {
  if (resolved.has(spelling)) return resolved.get(spelling);
  let result = null;
  const direct = TABLE.get(spelling);
  if (direct) {
    result = { ...direct.unit, spelling };
  } else {
    const prefixes = [...SI_PREFIXES, ...BINARY_PREFIXES].sort((a, b) => b.symbol.length - a.symbol.length);
    for (const prefix of prefixes) {
      for (const kind of ["symbol", "name"]) {
        const head = prefix[kind];
        if (!spelling.startsWith(head) || spelling.length === head.length) continue;
        const base = TABLE.get(spelling.slice(head.length));
        const binary = BINARY_PREFIXES.includes(prefix);
        if (!base || base.kind !== kind || !base.unit.prefixes?.includes(binary ? "binary" : "si")) continue;
        result = { ...base.unit, spelling, factor: base.unit.factor.mul(prefix.factor) };
        break;
      }
      if (result) break;
    }
  }
  resolved.set(spelling, result);
  return result;
}

// ---- unit expressions

const SUPERSCRIPTS = { "²": 2, "³": 3 };

function tokenizeUnit(text) {
  const tokens = [];
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (/\s/.test(ch)) {
      i++;
    } else if (/[A-Za-zµ°]/.test(ch)) {
      let j = i;
      while (j < text.length && /[A-Za-zµ°]/.test(text[j])) j++;
      tokens.push({ type: "name", value: text.slice(i, j) });
      i = j;
    } else if (/\d/.test(ch)) {
      let j = i;
      while (j < text.length && /\d/.test(text[j])) j++;
      tokens.push({ type: "int", value: Number(text.slice(i, j)) });
      i = j;
    } else if (ch in SUPERSCRIPTS) {
      tokens.push({ type: "^" }, { type: "int", value: SUPERSCRIPTS[ch] });
      i++;
    } else if ("*/^()-·".includes(ch)) {
      tokens.push({ type: ch === "·" ? "*" : ch });
      i++;
    } else {
      throw new CalcError(`Unexpected character "${ch}" in unit "${text}"`);
    }
  }
  return tokens;
}

const power = (rational, n) => (n >= 0 ? rational.pow(n) : ONE.div(rational.pow(-n)));

function combine(a, b, sign, text) {
  if (a.affine || b.affine) throw new CalcError(`The temperature scale in "${text}" can only be used on its own`);
  const factor = sign > 0 ? a.factor.mul(b.factor) : a.factor.div(b.factor);
  return { dimension: a.dimension.map((e, i) => e + sign * b.dimension[i]), factor, offset: ZERO, affine: false };
}

// Parses a unit expression into { text, dimension, factor, offset, affine }. `dimension` is
// a vector of exponents over length, mass, time, temperature and data.
export function parseUnit(text) {
  if (typeof text !== "string") throw new TypeError("expected a unit expression string");
  const tokens = tokenizeUnit(text);
  if (tokens.length === 0) throw new CalcError("Expected a unit but got nothing");
  let pos = 0;
  const peek = () => tokens[pos]?.type;
  const describe = () => (pos < tokens.length ? `"${tokens[pos].value ?? tokens[pos].type}"` : "the end");

  function atom() {
    const token = tokens[pos];
    if (token?.type === "int") {
      pos++;
      if (token.value !== 1) throw new CalcError(`Only 1 can stand alone in a unit (as in 1/s), got ${token.value}`);
      return { dimension: dim(), factor: ONE, offset: ZERO, affine: false };
    }
    if (token?.type === "name") {
      pos++;
      const unit = lookup(token.value);
      if (!unit) throw new CalcError(`Unknown unit "${token.value}"`);
      return { dimension: unit.dimension, factor: unit.factor, offset: unit.offset, affine: unit.affine };
    }
    if (token?.type === "(") {
      pos++;
      const inner = expression();
      if (peek() !== ")") throw new CalcError(`Expected ")" in unit "${text}" but found ${describe()}`);
      pos++;
      return inner;
    }
    throw new CalcError(`Expected a unit in "${text}" but found ${describe()}`);
  }

  function factorTerm() {
    const base = atom();
    if (peek() !== "^") return base;
    pos++;
    let sign = 1;
    if (peek() === "-") {
      sign = -1;
      pos++;
    }
    if (peek() !== "int") throw new CalcError(`Expected an integer exponent in unit "${text}" but found ${describe()}`);
    const n = sign * tokens[pos++].value;
    if (Math.abs(n) > MAX_EXPONENT) throw new CalcError(`Unit exponent ${n} is out of range`);
    if (n === 1) return base;
    if (base.affine) throw new CalcError(`The temperature scale in "${text}" can only be used on its own`);
    return {
      dimension: base.dimension.map((e) => e * n),
      factor: power(base.factor, n),
      offset: ZERO,
      affine: false,
    };
  }

  function expression() {
    let value = factorTerm();
    while (peek() === "*" || peek() === "/") {
      const sign = tokens[pos++].type === "*" ? 1 : -1;
      value = combine(value, factorTerm(), sign, text);
    }
    return value;
  }

  const result = expression();
  if (pos < tokens.length) throw new CalcError(`Unexpected ${describe()} in unit "${text}"`);
  return Object.freeze({ text, ...result });
}

function toRational(value) {
  if (typeof value === "number" && !Number.isFinite(value)) throw new CalcError("Cannot convert a non-finite value");
  return Rational.from(value);
}

// Converts `value` (a number, BigInt or Rational) between two unit expressions. The result
// is a number, or a Rational with { exact: true }. Throws CalcError for unknown units and
// for units of different dimensions.
export function convert(value, from, to, { exact = false } = {}) {
  const source = parseUnit(from);
  const target = parseUnit(to);
  if (source.dimension.join() !== target.dimension.join()) {
    throw new CalcError(
      `Cannot convert ${source.text} to ${target.text}: ${dimensionName(source.dimension)} and ${dimensionName(target.dimension)} differ`,
    );
  }
  const base = toRational(value).mul(source.factor).add(source.offset);
  const result = base.sub(target.offset).div(target.factor);
  return exact ? result : result.toNumber();
}

// The canonical unit symbols grouped by kind: [{ group: "length", units: ["m", "in", ...] }].
export function listUnits() {
  const groups = [];
  for (const unit of UNITS) {
    let entry = groups.find((g) => g.group === unit.group);
    if (!entry) groups.push((entry = { group: unit.group, units: [] }));
    entry.units.push(unit.symbols[0]);
  }
  return groups;
}
