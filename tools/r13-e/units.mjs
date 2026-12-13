// Unit conversion with dimension checking.
//
//   convert(5, 'km', 'mi')              3.10685596118667
//   convert(60, 'mi/h', 'm/s')          26.8224
//   convert(100, 'C', 'F')              212
//   convertQuantity('5 km to mi')       { value: 3.10685596118667, unit: 'mi' }
//
// A unit is a product or quotient of unit names with integer exponents, written in the
// calculator's own syntax so kg*m/s^2, W/(m*K) and 1/s all work. It is read with parse(), so a
// unit expression may use only names, *, /, ^ with an integer exponent, parentheses and the
// number 1. Metric units take SI prefixes (km, mg, ms, uF-style names such as um), and
// information units also take binary prefixes (KiB, GiB). Every unit has dimensions
// (length, mass, time, temperature, current, amount, information) and conversions are
// allowed only between equal dimensions. Celsius and Fahrenheit are offset scales: on their
// own they convert as temperatures (0 C is 32 F); inside a product or quotient a degree is
// an interval (W/degC is W/K).

import { UnitError } from './errors.mjs';
import { parse } from './parser.mjs';

const DIMENSIONS = ['length', 'mass', 'time', 'temperature', 'current', 'amount', 'information'];
const D = (length = 0, mass = 0, time = 0, temperature = 0, current = 0, amount = 0, information = 0) => [
  length, mass, time, temperature, current, amount, information,
];

const SI_PREFIXES = {
  Y: 1e24, Z: 1e21, E: 1e18, P: 1e15, T: 1e12, G: 1e9, M: 1e6, k: 1e3, h: 1e2, da: 10,
  d: 0.1, c: 0.01, m: 1e-3, u: 1e-6, n: 1e-9, p: 1e-12, f: 1e-15, a: 1e-18, z: 1e-21, y: 1e-24,
};
const BINARY_PREFIXES = { Ki: 2 ** 10, Mi: 2 ** 20, Gi: 2 ** 30, Ti: 2 ** 40, Pi: 2 ** 50, Ei: 2 ** 60 };

// ---- the unit table -------------------------------------------------------------------

const UNITS = new Map(); // every name and alias -> record
const GROUPS = []; // { group, units: [record] } in definition order

// define(group, names, factor, dims, { si, binary }): factor converts one unit to the SI base
// units (kg, m, s, K, A, mol, bit).
function define(group, names, factor, dims, { si = false, binary = false } = {}) {
  const record = { name: names[0], aliases: names.slice(1), group, factor, dims, si, binary };
  for (const name of names) UNITS.set(name, record);
  let entry = GROUPS.find((g) => g.group === group);
  if (!entry) GROUPS.push((entry = { group, units: [] }));
  entry.units.push(record);
  return record;
}

const gallon = 0.003785411784;
const lbf = 4.4482216152605;
const tbsp = gallon / 128 / 2;

define('length', ['m'], 1, D(1), { si: true });
define('length', ['in', 'inch'], 0.0254, D(1));
define('length', ['ft', 'foot'], 0.3048, D(1));
define('length', ['yd'], 0.9144, D(1));
define('length', ['mi'], 1609.344, D(1));
define('length', ['nmi'], 1852, D(1));
define('area', ['ha'], 1e4, D(2));
define('area', ['acre'], 4046.8564224, D(2));
define('volume', ['L', 'l'], 1e-3, D(3), { si: true });
define('volume', ['gal'], gallon, D(3));
define('volume', ['qt'], gallon / 4, D(3));
define('volume', ['pt'], gallon / 8, D(3));
define('volume', ['cup'], gallon / 16, D(3));
define('volume', ['floz'], gallon / 128, D(3));
define('volume', ['tbsp'], tbsp, D(3));
define('volume', ['tsp'], tbsp / 3, D(3));
define('mass', ['g'], 1e-3, D(0, 1), { si: true });
define('mass', ['lb'], 0.45359237, D(0, 1));
define('mass', ['oz'], 0.45359237 / 16, D(0, 1));
define('mass', ['tonne'], 1000, D(0, 1));
define('time', ['s'], 1, D(0, 0, 1), { si: true });
define('time', ['min'], 60, D(0, 0, 1));
define('time', ['h', 'hr'], 3600, D(0, 0, 1));
define('time', ['day'], 86400, D(0, 0, 1));
define('time', ['week'], 604800, D(0, 0, 1));
define('time', ['yr'], 31557600, D(0, 0, 1)); // Julian year, 365.25 days
define('temperature', ['K'], 1, D(0, 0, 0, 1), { si: true });
define('temperature', ['degC', 'C'], 1, D(0, 0, 0, 1));
define('temperature', ['degF', 'F'], 5 / 9, D(0, 0, 0, 1));
define('current', ['A'], 1, D(0, 0, 0, 0, 1), { si: true });
define('amount', ['mol'], 1, D(0, 0, 0, 0, 0, 1), { si: true });
define('information', ['bit'], 1, D(0, 0, 0, 0, 0, 0, 1), { si: true, binary: true });
define('information', ['B', 'byte'], 8, D(0, 0, 0, 0, 0, 0, 1), { si: true, binary: true });
define('angle', ['rad'], 1, D(), { si: true });
define('angle', ['deg'], Math.PI / 180, D());
define('angle', ['turn'], 2 * Math.PI, D());
define('speed', ['mph'], 1609.344 / 3600, D(1, 0, -1));
define('speed', ['kn', 'knot'], 1852 / 3600, D(1, 0, -1));
define('force', ['N'], 1, D(1, 1, -2), { si: true });
define('force', ['lbf'], lbf, D(1, 1, -2));
define('pressure', ['Pa'], 1, D(-1, 1, -2), { si: true });
define('pressure', ['bar'], 1e5, D(-1, 1, -2), { si: true });
define('pressure', ['atm'], 101325, D(-1, 1, -2));
define('pressure', ['psi'], lbf / 0.0254 ** 2, D(-1, 1, -2));
define('pressure', ['mmHg'], 133.322387415, D(-1, 1, -2));
define('pressure', ['torr'], 101325 / 760, D(-1, 1, -2)); // exactly 1/760 atm
define('energy', ['J'], 1, D(2, 1, -2), { si: true });
define('energy', ['cal'], 4.184, D(2, 1, -2), { si: true });
define('energy', ['Wh'], 3600, D(2, 1, -2), { si: true });
define('energy', ['eV'], 1.602176634e-19, D(2, 1, -2), { si: true });
define('energy', ['BTU'], 1055.05585262, D(2, 1, -2));
define('power', ['W'], 1, D(2, 1, -3), { si: true });
define('power', ['hp'], 745.6998715822702, D(2, 1, -3));
define('frequency', ['Hz'], 1, D(0, 0, -1), { si: true });
define('voltage', ['V'], 1, D(2, 1, -3, 0, -1), { si: true });
define('resistance', ['ohm'], 1, D(2, 1, -3, 0, -2), { si: true });

// A unit name with an optional prefix: { factor, dims }, or null if it is not a unit.
function lookupAtom(name) {
  const direct = UNITS.get(name);
  if (direct) return direct;
  for (const [prefixes, allowed] of [[BINARY_PREFIXES, 'binary'], [SI_PREFIXES, 'si']]) {
    // longest prefix first, so 'dam' is deca-metre and not deci-'am'
    for (const prefix of Object.keys(prefixes).sort((a, b) => b.length - a.length)) {
      if (!name.startsWith(prefix) || name.length === prefix.length) continue;
      const base = UNITS.get(name.slice(prefix.length));
      if (base?.[allowed]) return { ...base, name, factor: prefixes[prefix] * base.factor, aliases: [] };
    }
  }
  return null;
}

// ---- parsing unit expressions ---------------------------------------------------------

const AFFINE = new Set(['degC', 'C', 'degF', 'F']);
const MAX_EXPONENT = 20;

function integerExponent(node) {
  let sign = 1;
  let inner = node;
  while (inner.type === 'unary') {
    if (inner.op === '-') sign = -sign;
    inner = inner.arg;
  }
  if (inner.type !== 'num' || !Number.isInteger(inner.value)) throw new UnitError('unit exponents must be integers');
  if (inner.value > MAX_EXPONENT) throw new UnitError(`unit exponents may not exceed ${MAX_EXPONENT}`);
  return sign * inner.value;
}

function evalUnit(node) {
  switch (node.type) {
    case 'num':
      if (node.value !== 1) throw new UnitError(`only the number 1 may appear in a unit, not ${node.value}`);
      return { factor: 1, dims: D() };
    case 'var': {
      const atom = lookupAtom(node.name);
      if (!atom) throw new UnitError(`unknown unit '${node.name}'`);
      return { factor: atom.factor, dims: atom.dims };
    }
    case 'binary': {
      if (node.op === '^') {
        const base = evalUnit(node.left);
        const exponent = integerExponent(node.right);
        return { factor: base.factor ** exponent, dims: base.dims.map((d) => d * exponent) };
      }
      if (node.op === '*' || node.op === '/') {
        const left = evalUnit(node.left);
        const right = evalUnit(node.right);
        const sign = node.op === '*' ? 1 : -1;
        return {
          factor: node.op === '*' ? left.factor * right.factor : left.factor / right.factor,
          dims: left.dims.map((d, i) => d + sign * right.dims[i]),
        };
      }
      throw new UnitError(`only *, / and ^ may appear in a unit, not '${node.op}'`);
    }
    default:
      throw new UnitError('a unit may contain only unit names, *, /, ^, parentheses and the number 1');
  }
}

const cache = new Map();

// parseUnit(text): { factor, dims, affine } where dims is an object of the non-zero
// dimensions, factor converts to SI base units, and affine is 'C' or 'F' for a lone Celsius or
// Fahrenheit scale.
export function parseUnit(text) {
  if (typeof text !== 'string') throw new TypeError('unit must be a string');
  const source = text.trim();
  if (source === '') throw new UnitError('empty unit');
  if (!cache.has(source)) {
    const tree = parse(source);
    const { factor, dims } = evalUnit(tree);
    const affine = tree.type === 'var' && AFFINE.has(tree.name) ? (tree.name.endsWith('C') ? 'C' : 'F') : null;
    cache.set(source, { factor, dimsArray: dims, affine });
  }
  const { factor, dimsArray, affine } = cache.get(source);
  return { factor, dims: toObject(dimsArray), affine };
}

function toObject(dimsArray) {
  return Object.fromEntries(DIMENSIONS.flatMap((name, i) => (dimsArray[i] !== 0 ? [[name, dimsArray[i]]] : [])));
}

// "length/time", "length*mass/time^2", "dimensionless".
function describeDims(dims) {
  const part = ([name, power]) => (Math.abs(power) === 1 ? name : `${name}^${Math.abs(power)}`);
  const entries = Object.entries(dims);
  if (entries.length === 0) return 'dimensionless';
  const top = entries.filter(([, p]) => p > 0).map(part).join('*');
  const bottom = entries.filter(([, p]) => p < 0).map(part).join('*');
  if (!bottom) return top;
  return `${top || '1'}/${bottom.includes('*') ? `(${bottom})` : bottom}`;
}

export function dimensions(text) {
  return parseUnit(text).dims;
}

export function compatible(a, b) {
  return describeDims(dimensions(a)) === describeDims(dimensions(b));
}

// ---- conversion -----------------------------------------------------------------------

const toKelvin = (value, scale) => (scale === 'C' ? value + 273.15 : ((value - 32) * 5) / 9 + 273.15);
const fromKelvin = (kelvin, scale) => (scale === 'C' ? kelvin - 273.15 : ((kelvin - 273.15) * 9) / 5 + 32);

export function convert(value, from, to) {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new TypeError('value must be a finite number');
  const source = parseUnit(from);
  const target = parseUnit(to);
  if (describeDims(source.dims) !== describeDims(target.dims)) {
    throw new UnitError(
      `cannot convert '${from.trim()}' to '${to.trim()}': incompatible dimensions (${describeDims(source.dims)} vs ${describeDims(target.dims)})`,
    );
  }
  if (source.affine || target.affine) {
    // a temperature scale on its own: go through kelvin, refusing anything below absolute zero
    const kelvin = source.affine ? toKelvin(value, source.affine) : value * source.factor;
    if (kelvin < -1e-9) throw new UnitError(`${value} ${from.trim()} is below absolute zero`);
    return target.affine ? fromKelvin(kelvin, target.affine) : kelvin / target.factor;
  }
  return (value * source.factor) / target.factor;
}

const QUANTITY = /^\s*([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)\s*(.+?)\s+to\s+(.+?)\s*$/;

// convertQuantity('5 km to mi') -> { value: 3.106..., unit: 'mi' }
export function convertQuantity(text) {
  if (typeof text !== 'string') throw new TypeError('quantity must be a string');
  const match = QUANTITY.exec(text);
  if (!match) throw new UnitError('expected "<number> <unit> to <unit>", for example "5 km to mi"');
  return { value: convert(Number(match[1]), match[2], match[3]), unit: match[3] };
}

// The known units grouped by kind: [{ group, units: [{ name, aliases, prefixable }] }].
export function unitCatalog() {
  return GROUPS.map(({ group, units }) => ({
    group,
    units: units.map(({ name, aliases, si, binary }) => ({ name, aliases: [...aliases], prefixable: si, binaryPrefixable: binary })),
  }));
}
