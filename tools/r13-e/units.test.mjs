import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  convert,
  convertQuantity,
  parseUnit,
  dimensions,
  compatible,
  unitCatalog,
  CalcError,
  ParseError,
  TokenizeError,
  UnitError,
} from './calc.mjs';

const REPL = fileURLToPath(new URL('./repl.mjs', import.meta.url));
const runRepl = (input, args = []) => {
  const r = spawnSync(process.execPath, [REPL, ...args], { input, encoding: 'utf8', timeout: 20_000 });
  assert.equal(r.error, undefined);
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
};

const near = (actual, expected, tolerance = 1e-9) =>
  assert.ok(Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected)), `${actual} is not within ${tolerance} of ${expected}`);

// [value, from, to, expected]
const table = (rows) => {
  for (const [value, from, to, expected] of rows) {
    near(convert(value, from, to), expected);
  }
};

test('converts lengths, including aliases', () => {
  table([
    [1, 'mi', 'km', 1.609344],
    [12, 'in', 'ft', 1],
    [1, 'yd', 'm', 0.9144],
    [100, 'cm', 'm', 1],
    [1, 'km', 'mm', 1e6],
    [5280, 'ft', 'mi', 1],
    [1, 'inch', 'cm', 2.54],
    [1, 'foot', 'inch', 12],
    [1, 'nmi', 'km', 1.852],
    [3, 'm', 'm', 3],
  ]);
});

test('SI prefixes scale units by powers of ten', () => {
  const factors = { Y: 1e24, Z: 1e21, E: 1e18, P: 1e15, T: 1e12, G: 1e9, M: 1e6, k: 1e3, h: 1e2, da: 10, d: 0.1, c: 0.01, m: 1e-3, u: 1e-6, n: 1e-9, p: 1e-12 };
  for (const [prefix, factor] of Object.entries(factors)) {
    for (const unit of ['m', 's', 'Hz', 'J', 'mol']) {
      near(convert(1, `${prefix}${unit}`, unit), factor, 1e-12);
    }
  }
  table([
    [1, 'kg', 'g', 1000],
    [5, 'mg', 'g', 0.005],
    [250, 'ms', 's', 0.25],
    [2.4, 'GHz', 'MHz', 2400],
    [3, 'kW', 'W', 3000],
    [1, 'mmol', 'mol', 0.001],
    [1, 'ug', 'mg', 0.001],
  ]);
});

test('information units take decimal and binary prefixes', () => {
  table([
    [1, 'B', 'bit', 8],
    [1, 'byte', 'bit', 8],
    [1, 'kB', 'B', 1000],
    [1, 'MB', 'kB', 1000],
    [1, 'KiB', 'B', 1024],
    [1, 'MiB', 'KiB', 1024],
    [1, 'GiB', 'MiB', 1024],
    [1, 'KiB', 'kB', 1.024],
    [8, 'Gbit', 'GB', 1],
    [1, 'TiB', 'GiB', 1024],
  ]);
  assert.throws(() => convert(1, 'KiB', 'KiW'), UnitError);
  assert.throws(() => convert(1, 'Kim', 'm'), UnitError); // binary prefixes are for information units only
});

test('converts mass, time and volume', () => {
  table([
    [1, 'lb', 'kg', 0.45359237],
    [1, 'oz', 'g', 28.349523125],
    [1, 'lb', 'oz', 16],
    [1, 'tonne', 'kg', 1000],
    [1, 'h', 'min', 60],
    [1, 'hr', 's', 3600],
    [1, 'day', 'h', 24],
    [1, 'week', 'day', 7],
    [1, 'yr', 'day', 365.25],
    [1, 'gal', 'L', 3.785411784],
    [1, 'L', 'mL', 1000],
    [1, 'l', 'cL', 100],
    [1, 'cup', 'floz', 8],
    [1, 'gal', 'floz', 128],
    [1, 'tbsp', 'tsp', 3],
    [1, 'qt', 'pt', 2],
    [1, 'm^3', 'L', 1000],
  ]);
});

test('converts energy, pressure, force and power', () => {
  table([
    [1, 'kcal', 'J', 4184],
    [1, 'cal', 'J', 4.184],
    [1, 'kWh', 'MJ', 3.6],
    [1, 'Wh', 'J', 3600],
    [1, 'eV', 'J', 1.602176634e-19],
    [1, 'BTU', 'J', 1055.05585262],
    [1, 'atm', 'Pa', 101325],
    [1, 'atm', 'psi', 14.695948775322],
    [1, 'bar', 'kPa', 100],
    [1, 'psi', 'Pa', 6894.757293168361],
    [1, 'mmHg', 'Pa', 133.322387415],
    [1, 'atm', 'torr', 760],
    [1, 'torr', 'Pa', 101325 / 760],
    [1, 'hp', 'W', 745.6998715822702],
    [1, 'lbf', 'N', 4.4482216152605],
    [1, 'kN', 'N', 1000],
    [1, 'V', 'mV', 1000],
    [1, 'kohm', 'ohm', 1000],
  ]);
});

test('converts compound units built with *, / and ^', () => {
  table([
    [60, 'mi/h', 'm/s', 26.8224],
    [1, 'km/h', 'm/s', 1 / 3.6],
    [1, 'mph', 'km/h', 1.609344],
    [1, 'kn', 'km/h', 1.852],
    [1, 'knot', 'nmi/h', 1],
    [9.81, 'm/s^2', 'ft/s^2', 9.81 / 0.3048],
    [1, 'N', 'kg*m/s^2', 1],
    [1, 'J', 'N*m', 1],
    [1, 'W', 'J/s', 1],
    [1, 'Pa', 'N/m^2', 1],
    [1, 'V', 'W/A', 1],
    [1, 'g/cm^3', 'kg/m^3', 1000],
    [1, 'm^2', 'cm^2', 1e4],
    [1, '1/s', 'Hz', 1],
    [1, 'Hz', 's^-1', 1],
    [1, 'm^-1', '1/m', 1],
    [1, 'kg*m^2/s^2', 'J', 1],
    [1, 'ha', 'm^2', 1e4],
    [1, 'acre', 'ft^2', 43560],
  ]);
});

test('parentheses group and / and * associate left to right', () => {
  assert.deepEqual(dimensions('W/(m*K)'), dimensions('W/m/K'));
  assert.deepEqual(dimensions('W/(m*K)'), { length: 1, mass: 1, time: -3, temperature: -1 });
  assert.deepEqual(dimensions('kg*m/s^2'), { length: 1, mass: 1, time: -2 });
  assert.deepEqual(dimensions('m/s/s'), dimensions('m/s^2'));
  near(convert(1, 'W/(m*K)', 'W/m/K'), 1);
  assert.notDeepEqual(dimensions('W/m*K'), dimensions('W/(m*K)')); // (W/m)*K
});

test('Celsius, Fahrenheit and kelvin convert as offset scales', () => {
  table([
    [0, 'C', 'F', 32],
    [100, 'C', 'F', 212],
    [32, 'F', 'C', 0],
    [212, 'degF', 'degC', 100],
    [0, 'degC', 'K', 273.15],
    [300, 'K', 'C', 26.85],
    [-40, 'F', 'C', -40],
    [-40, 'C', 'F', -40],
    [0, 'K', 'C', -273.15],
    [98.6, 'F', 'C', 37],
    [1000, 'mK', 'K', 1],
  ]);
});

test('inside a product or quotient a degree is an interval', () => {
  assert.equal(parseUnit('C').affine, 'C');
  assert.equal(parseUnit('degF').affine, 'F');
  assert.equal(parseUnit('K').affine, null);
  assert.equal(parseUnit('mK').affine, null);
  assert.equal(parseUnit('W/degC').affine, null);
  assert.equal(parseUnit('degC^2').affine, null);
  table([
    [1, 'W/degC', 'W/K', 1],
    [1, 'J/degF', 'J/K', 1.8],
    [10, 'degC*s', 'K*s', 10],
  ]);
});

test('temperatures below absolute zero are rejected', () => {
  assert.throws(() => convert(-300, 'C', 'K'), (err) => err instanceof UnitError && /-300 C is below absolute zero/.test(err.message));
  assert.throws(() => convert(-500, 'F', 'C'), UnitError);
  assert.throws(() => convert(-1, 'K', 'C'), UnitError);
  assert.doesNotThrow(() => convert(-273.15, 'C', 'K'));
  near(convert(-273.15, 'C', 'K'), 0);
  assert.doesNotThrow(() => convert(0, 'K', 'F'));
});

test('angles are dimensionless and convert among themselves', () => {
  table([
    [180, 'deg', 'rad', Math.PI],
    [1, 'turn', 'deg', 360],
    [1, 'turn', 'rad', 2 * Math.PI],
    [Math.PI, 'rad', 'deg', 180],
    [1500, 'mrad', 'rad', 1.5],
    [1, 'rad', '1', 1],
  ]);
  assert.ok(compatible('rad', 'deg'));
  assert.deepEqual(dimensions('rad'), {});
});

test('converting there and back returns the starting value for every pair of compatible units', () => {
  const byGroup = new Map();
  for (const { group, units } of unitCatalog()) {
    byGroup.set(group, units.flatMap((u) => [u.name, ...u.aliases]));
  }
  let pairs = 0;
  for (const [group, names] of byGroup) {
    for (const a of names) {
      for (const b of names) {
        const forth = convert(12.5, a, b);
        near(convert(forth, b, a), 12.5, 1e-9);
        pairs++;
      }
    }
    assert.ok(names.length >= 1, group);
  }
  assert.ok(pairs > 300, `only ${pairs} pairs were checked`);
});

test('dimensions() reports the exponent of each base dimension', () => {
  assert.deepEqual(dimensions('m'), { length: 1 });
  assert.deepEqual(dimensions('N'), { length: 1, mass: 1, time: -2 });
  assert.deepEqual(dimensions('m/s'), { length: 1, time: -1 });
  assert.deepEqual(dimensions('J'), { length: 2, mass: 1, time: -2 });
  assert.deepEqual(dimensions('V'), { length: 2, mass: 1, time: -3, current: -1 });
  assert.deepEqual(dimensions('mol/L'), { length: -3, amount: 1 });
  assert.deepEqual(dimensions('B/s'), { time: -1, information: 1 });
  assert.deepEqual(dimensions('1'), {});
  assert.deepEqual(dimensions('m/m'), {});
  assert.deepEqual(dimensions('s^0'), {});
});

test('compatible() compares dimensions, not names', () => {
  assert.ok(compatible('J', 'N*m'));
  assert.ok(compatible('km/h', 'kn'));
  assert.ok(compatible('Hz', '1/s'));
  assert.ok(compatible('L', 'm^3'));
  assert.ok(compatible('C', 'K'));
  assert.ok(!compatible('m', 's'));
  assert.ok(!compatible('J', 'N'));
  assert.ok(!compatible('Pa', 'N'));
  assert.ok(!compatible('rad', 'm'));
});

test('incompatible dimensions are refused with both dimensions named', () => {
  assert.throws(
    () => convert(1, 'm', 's'),
    (err) => err instanceof UnitError && err.message === "cannot convert 'm' to 's': incompatible dimensions (length vs time)",
  );
  assert.throws(() => convert(1, 'kg', 'N'), /mass vs length\*mass\/time\^2/);
  assert.throws(() => convert(1, 'J', 'N'), /length\^2\*mass\/time\^2 vs length\*mass\/time\^2/);
  assert.throws(() => convert(1, 'Hz', 'm'), /1\/time vs length/);
  assert.throws(() => convert(1, 'rad', 'm'), /dimensionless vs length/);
  assert.throws(() => convert(1, 'W/(m*K)', 'W'), /incompatible dimensions/);
  assert.ok(new UnitError('x') instanceof CalcError);
});

test('unknown units are named in the error, and names are case-sensitive', () => {
  for (const bad of ['furlong', 'KM', 'Km', 'M', 'k', 'kin', 'mmin', 'kmph', 'hz', 'cd', 'x', 'mph2']) {
    assert.throws(() => convert(1, bad, 'm'), (err) => err instanceof UnitError && err.message.includes(`unknown unit '${bad}'`), bad);
    assert.throws(() => convert(1, 'm', bad), UnitError, bad);
  }
  assert.throws(() => convert(1, 'm/furlong', 'm'), /unknown unit 'furlong'/);
});

test('ambiguous names resolve to the real unit before trying prefixes', () => {
  assert.deepEqual(dimensions('min'), { time: 1 }); // minute, not milli-inch
  near(convert(1, 'min', 's'), 60);
  near(convert(1, 'mi', 'm'), 1609.344); // mile, not milli-anything
  assert.deepEqual(dimensions('ha'), { length: 2 }); // hectare, not hecto-annum
  assert.deepEqual(dimensions('Pa'), { length: -1, mass: 1, time: -2 });
  assert.deepEqual(dimensions('pt'), { length: 3 }); // pint, not pico-tonne
  near(convert(1, 'h', 's'), 3600); // hour, not hecto-anything
  near(convert(1, 'dam', 'm'), 10); // deca-metre, not deci-'am'
  near(convert(1, 'hm', 'm'), 100);
  near(convert(1, 'mmHg', 'torr'), 1, 1e-6); // the two differ by about 1.4e-7
  near(convert(1, 'cal', 'kcal'), 0.001);
  near(convert(1, 'ft', 'in'), 12);
});

test('unit expressions allow only names, * / ^ ( ) and the number 1', () => {
  assert.throws(() => parseUnit('m^2.5'), /exponents must be integers/);
  assert.throws(() => parseUnit('m^x'), /exponents must be integers/);
  assert.throws(() => parseUnit('m^(1+1)'), /exponents must be integers/);
  assert.throws(() => parseUnit('m^21'), /may not exceed 20/);
  assert.throws(() => parseUnit('m^-21'), /may not exceed 20/);
  assert.throws(() => parseUnit('m+m'), /only \*, \/ and \^/);
  assert.throws(() => parseUnit('m-m'), /only \*, \/ and \^/);
  assert.throws(() => parseUnit('2*m'), /only the number 1/);
  assert.throws(() => parseUnit('0.5/s'), /only the number 1/);
  assert.throws(() => parseUnit('sin(m)'), UnitError);
  assert.throws(() => parseUnit('-m'), UnitError);
  assert.throws(() => parseUnit('f(x) = x'), UnitError);
  assert.deepEqual(parseUnit('s^0').dims, {});
  near(parseUnit('m^-2').factor, 1);
  near(parseUnit('cm^2').factor, 1e-4);
});

test('malformed unit text raises the usual syntax errors or UnitError', () => {
  assert.throws(() => parseUnit('m*'), ParseError);
  assert.throws(() => parseUnit('(m'), ParseError);
  assert.throws(() => parseUnit('kg m'), ParseError); // write kg*m
  assert.throws(() => parseUnit('k$g'), TokenizeError);
  assert.throws(() => parseUnit(''), (err) => err instanceof UnitError && /empty unit/.test(err.message));
  assert.throws(() => parseUnit('   '), UnitError);
  for (const bad of [5, null, undefined, {}]) assert.throws(() => parseUnit(bad), TypeError);
  near(convert(1, '  km  ', ' m '), 1000);
});

test('convert validates its value', () => {
  for (const bad of [NaN, Infinity, '1', null, undefined]) {
    assert.throws(() => convert(bad, 'm', 'km'), TypeError, String(bad));
  }
  assert.equal(convert(0, 'm', 'km'), 0);
  near(convert(-5, 'km', 'm'), -5000);
});

test('well-known equivalences hold', () => {
  table([
    [1, 'hp', 'ft*lbf/s', 550],
    [1, 'acre', 'ft^2', 43560],
    [1, 'mi', 'ft', 5280],
    [1, 'ft', 'in', 12],
    [1, 'day', 's', 86400],
    [1, 'kWh', 'J', 3.6e6],
    [1, 'L', 'cm^3', 1000],
    [1, 'atm', 'torr', 760],
    [1, 'ft^3', 'L', 28.316846592],
    [1, 'mol/L', 'mmol/mL', 1],
    [100, 'km/h', 'mph', 62.13711922373339],
    [1, 'GiB', 'B', 2 ** 30],
  ]);
});

test('convertQuantity reads "<number> <unit> to <unit>"', () => {
  near(convertQuantity('5 km to mi').value, 3.1068559611866697);
  assert.equal(convertQuantity('5 km to mi').unit, 'mi');
  assert.deepEqual(convertQuantity('-2.5e3 m to km'), { value: -2.5, unit: 'km' });
  assert.deepEqual(convertQuantity('.5 h to min'), { value: 30, unit: 'min' });
  near(convertQuantity('2. ft to in').value, 24);
  assert.equal(convertQuantity('2. ft to in').unit, 'in');
  assert.deepEqual(convertQuantity('5km to m'), { value: 5000, unit: 'm' });
  assert.deepEqual(convertQuantity('  1e3   m   to   km  '), { value: 1, unit: 'km' });
  near(convertQuantity('60 mi/h to m/s').value, 26.8224);
  assert.deepEqual(convertQuantity('100 C to F'), { value: 212, unit: 'F' });
  assert.deepEqual(convertQuantity('1 W/(m*K) to W/m/K'), { value: 1, unit: 'W/m/K' });
  assert.deepEqual(convertQuantity('5 min to s'), { value: 300, unit: 's' }); // 'min' is a unit, not a prefix
});

test('convertQuantity rejects text that is not a conversion', () => {
  for (const bad of ['km to mi', '5 km', '5 km to', '5 to mi', '', 'five km to mi', '5 km in mi']) {
    assert.throws(() => convertQuantity(bad), (err) => err instanceof UnitError && /expected "<number> <unit> to <unit>"/.test(err.message), bad);
  }
  assert.throws(() => convertQuantity('5 km to mi to ft'), ParseError);
  assert.throws(() => convertQuantity('5 kg to m'), /incompatible dimensions/);
  assert.throws(() => convertQuantity(5), TypeError);
});

test('unitCatalog lists every unit grouped by kind', () => {
  const catalog = unitCatalog();
  const groups = catalog.map((g) => g.group);
  for (const expected of ['length', 'mass', 'time', 'temperature', 'volume', 'energy', 'pressure', 'information', 'angle', 'speed']) {
    assert.ok(groups.includes(expected), expected);
  }
  assert.equal(new Set(groups).size, groups.length);
  const names = catalog.flatMap((g) => g.units.flatMap((u) => [u.name, ...u.aliases]));
  assert.equal(new Set(names).size, names.length); // no name or alias is listed twice
  assert.ok(names.length >= 60, `only ${names.length} names`);
  for (const name of names) assert.doesNotThrow(() => parseUnit(name), name);
  const find = (name) => catalog.flatMap((g) => g.units).find((u) => u.name === name);
  assert.equal(find('m').prefixable, true);
  assert.equal(find('in').prefixable, false);
  assert.equal(find('B').binaryPrefixable, true);
  assert.equal(find('m').binaryPrefixable, false);
  assert.deepEqual(find('degC').aliases, ['C']);
});

test('parseUnit returns the factor to SI base units, the dimensions and the offset scale', () => {
  assert.deepEqual(parseUnit('m'), { factor: 1, dims: { length: 1 }, affine: null });
  near(parseUnit('km').factor, 1000);
  near(parseUnit('mi').factor, 1609.344);
  near(parseUnit('kg').factor, 1);
  near(parseUnit('J').factor, 1);
  near(parseUnit('degF').factor, 5 / 9);
  assert.deepEqual(parseUnit('degC').dims, { temperature: 1 });
  assert.deepEqual(parseUnit('km'), parseUnit(' km '));
});

test('repl :convert prints the converted quantity', () => {
  const { stdout, stderr, code } = runRepl(
    ':convert 5 km to mi\n:convert 60 mi/h to m/s\n:convert 100 C to F\n:convert 1 kWh to MJ\n:convert 1 KiB to B\n:convert -40 F to C\n:convert 5 min to s\n',
  );
  assert.equal(stdout, '3.10685596119 mi\n26.8224 m/s\n212 F\n3.6 MJ\n1024 B\n-40 C\n300 s\n');
  assert.equal(stderr, '');
  assert.equal(code, 0);
  assert.equal(runRepl(':convert 5 km to mi\n', ['--exact']).stdout, '3.10685596119 mi\n'); // numeric even in exact mode
});

test('repl :convert reports usage and unit errors on stderr and keeps going', () => {
  const { stdout, stderr, code } = runRepl(
    ':convert\n:convert 5 kg to m\n:convert 5 furlong to m\n:convert -300 C to K\n:convert 5 m to\n:convert 1 +\n:convert 5 m^2.5 to m\n1 + 1\n',
  );
  assert.equal(stdout, '2\n');
  assert.deepEqual(stderr.trim().split('\n'), [
    'error: usage: :convert <number> <unit> to <unit>',
    "error: cannot convert 'kg' to 'm': incompatible dimensions (mass vs length)",
    "error: unknown unit 'furlong'",
    'error: -300 C is below absolute zero',
    'error: expected "<number> <unit> to <unit>", for example "5 km to mi"',
    'error: expected "<number> <unit> to <unit>", for example "5 km to mi"',
    'error: unit exponents must be integers',
  ]);
  assert.equal(code, 0);
});

test('repl :units lists the units by kind, and :help mentions both commands', () => {
  const { stdout, stderr } = runRepl(':units\n');
  const lines = stdout.trimEnd().split('\n');
  assert.equal(lines.length, unitCatalog().length + 1);
  assert.equal(lines[0], 'length: m*, in, ft, yd, mi, nmi');
  assert.ok(lines.includes('information: bit*, B*'));
  assert.ok(lines.includes('temperature: K*, degC, degF'));
  assert.match(lines.at(-1), /^\* takes SI prefixes/);
  assert.equal(stderr, '');
  const help = runRepl(':help\n').stdout;
  assert.ok(help.includes(':convert N UNIT to UNIT'));
  assert.ok(help.includes(':units'));
});
