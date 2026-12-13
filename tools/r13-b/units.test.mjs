import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  CalcError,
  Fraction,
  UNIT_PREFIXES,
  UnitError,
  convert,
  convertExact,
  convertQuantity,
  dimensionOf,
  listUnits,
  parseQuantity,
  parseUnit,
} from './calc.mjs';

const REPL = fileURLToPath(new URL('./repl.mjs', import.meta.url));
const exact = (value, from, to) => String(convertExact(value, from, to));

function close(actual, expected, tolerance = 1e-12) {
  assert.ok(Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected)), `${actual} is not ${expected}`);
}

describe('basic conversions', () => {
  test('length', () => {
    const cases = [
      [1, 'ft', 'in', '12'], [1, 'yd', 'ft', '3'], [1, 'mi', 'ft', '5280'], [1, 'in', 'mm', '127/5'], [1, 'km', 'm', '1000'],
      [1, 'mi', 'km', '25146/15625'], [100, 'cm', 'm', '1'], [1, 'nmi', 'm', '1852'], [1, 'm', 'um', '1000000'],
    ];
    for (const [value, from, to, expected] of cases) assert.equal(exact(value, from, to), expected, `${value} ${from} -> ${to}`);
  });

  test('mass, time and volume', () => {
    const cases = [
      [1, 'kg', 'g', '1000'], [1, 'lb', 'g', '45359237/100000'], [1, 'lb', 'oz', '16'], [1, 'mg', 'kg', '1/1000000'],
      [1, 'h', 'min', '60'], [1, 'd', 'h', '24'], [1, 'wk', 'd', '7'], [1, 'min', 's', '60'], [1, 'ms', 's', '1/1000'],
      [1, 'L', 'mL', '1000'], [1, 'gal', 'qt', '4'], [1, 'gal', 'pt', '8'], [1, 'm^3', 'L', '1000'], [1, 'gal', 'L', '473176473/125000000'],
    ];
    for (const [value, from, to, expected] of cases) assert.equal(exact(value, from, to), expected, `${value} ${from} -> ${to}`);
  });

  test('energy, power, pressure, force and frequency', () => {
    const cases = [
      [1, 'kWh', 'J', '3600000'], [1, 'kcal', 'cal', '1000'], [1, 'cal', 'J', '523/125'], [1, 'kW', 'W', '1000'], [1, 'W*h', 'J', '3600'],
      [1, 'bar', 'Pa', '100000'], [1, 'atm', 'hPa', '4053/4'], [1, 'kN', 'N', '1000'], [1, 'MHz', 'Hz', '1000000'], [1, 'GHz', 'kHz', '1000000'],
    ];
    for (const [value, from, to, expected] of cases) assert.equal(exact(value, from, to), expected, `${value} ${from} -> ${to}`);
    close(convert(1, 'psi', 'Pa'), 6894.757293168362);
    close(convert(1, 'atm', 'psi'), 14.69594877551345);
  });

  test('convert returns a number, convertExact a Fraction', () => {
    assert.equal(convert(1, 'ft', 'in'), 12);
    assert.equal(typeof convert(1, 'mi', 'km'), 'number');
    close(convert(1, 'mi', 'km'), 1.609344);
    assert.ok(convertExact(1, 'ft', 'in') instanceof Fraction);
  });

  test('values may be numbers (read as decimals), strings, BigInts or Fractions', () => {
    assert.equal(exact(0.1, 'in', 'm'), '127/50000');
    assert.equal(exact('0.1', 'in', 'm'), '127/50000');
    assert.equal(exact('1/3', 'ft', 'in'), '4');
    assert.equal(exact(3n, 'ft', 'in'), '36');
    assert.equal(exact(new Fraction(1n, 2n), 'ft', 'in'), '6');
    assert.equal(exact(-2, 'ft', 'in'), '-24');
    assert.equal(convert(0, 'km', 'm'), 0);
  });
});

describe('compound units', () => {
  test('speed, area, acceleration and density-like combinations', () => {
    assert.equal(exact(36, 'km/h', 'm/s'), '10');
    assert.equal(exact(1, 'm/s', 'km/h'), '18/5');
    assert.equal(exact(60, 'mi/h', 'ft/s'), '88');
    assert.equal(exact(1, 'km^2', 'm^2'), '1000000');
    assert.equal(exact(1, 'ft^2', 'in^2'), '144');
    assert.equal(exact(1, 'm/s^2', 'km/h^2'), '12960');
    assert.equal(exact(1, 'g/cm^3', 'kg/m^3'), '1000');
    assert.equal(exact(1, 'kg*m/s^2', 'N'), '1');
    assert.equal(exact(1, 'N*m', 'J'), '1');
    assert.equal(exact(1, '1/s', 'Hz'), '1');
    assert.equal(exact(1, 'J/s', 'W'), '1');
  });

  test('operators are evaluated left to right; parentheses group; ^ takes an integer', () => {
    assert.equal(exact(1, 'kg/m*s', 'kg*s/m'), '1'); // (kg/m)*s
    assert.equal(exact(1, 'kg/m*s', 'kg/(m/s)'), '1');
    assert.throws(() => convertExact(1, 'kg/m*s', 'kg/(m*s)'), UnitError);
    assert.equal(exact(1, '(m/s)^2', 'm^2/s^2'), '1');
    assert.equal(exact(1, 'm^-1', '1/m'), '1');
    assert.equal(exact(1, 'm^0', '1'), '1');
    assert.equal(exact(2, ' km / h ', 'km/h'), '2');
    assert.equal(exact(2, 'km/h\n', ' km/h'), '2');
    assert.equal(exact(1, '\tkm\t', 'm'), '1000');
  });

  test('prefixes apply to each name separately and to units with an exponent', () => {
    assert.equal(exact(1, 'km^2', 'm^2'), '1000000');
    assert.equal(exact(1, 'kWh/h', 'kW'), '1');
    assert.equal(exact(1, 'mm*km', 'm^2'), '1');
    assert.equal(exact(5, 'µm', 'nm'), '5000');
    assert.equal(exact(5, 'μm', 'um'), '5'); // both micro signs
  });

  test('exact names win over prefix readings', () => {
    assert.equal(exact(1, 'min', 's'), '60'); // not milli-inch
    assert.equal(exact(1, 'mi', 'm'), '201168/125'); // 1609.344 m: the mile, not milli-inches
    assert.equal(exact(1, 'h', 'min'), '60'); // hour, not hecto-
    assert.equal(exact(1, 'd', 'h'), '24'); // day, not deci-
    assert.equal(exact(1, 'hm', 'm'), '100'); // hecto-metre
    assert.equal(exact(1, 'dm', 'cm'), '10');
    assert.equal(exact(1, 'nmi', 'm'), '1852');
  });

  test('dimensionOf names common dimensions and spells out the rest', () => {
    const cases = {
      m: 'length', kg: 'mass', s: 'time', K: 'temperature', degC: 'temperature', 'm^2': 'area', L: 'volume', 'km/h': 'speed', 'm/s^2': 'acceleration',
      Hz: 'frequency', N: 'force', Pa: 'pressure', J: 'energy', W: 'power', 'm/m': 'dimensionless', '1': 'dimensionless',
      'm^2/s': 'length^2*time^-1', 'kg*K': 'mass*temperature', 'kg/m^3': 'length^-3*mass',
    };
    for (const [unit, name] of Object.entries(cases)) assert.equal(dimensionOf(unit), name, unit);
  });
});

describe('temperature', () => {
  test('Celsius, Fahrenheit and Kelvin convert exactly', () => {
    const cases = [
      [0, 'degC', 'K', '5463/20'], [100, 'degC', 'degF', '212'], [32, 'degF', 'degC', '0'], [-40, 'degC', 'degF', '-40'], [-40, 'degF', 'degC', '-40'],
      [0, 'K', 'degC', '-5463/20'], [273.15, 'K', 'degC', '0'], [212, 'degF', 'K', '7463/20'], [37, 'degC', 'degF', '493/5'], [0, 'K', 'degF', '-45967/100'],
    ];
    for (const [value, from, to, expected] of cases) assert.equal(exact(value, from, to), expected, `${value} ${from} -> ${to}`);
    assert.equal(exact(100, '°C', '°F'), '212');
    assert.equal(convert(0, 'degC', 'K'), 273.15);
  });

  test('K combines with other units (a difference, so no offset), degC and degF do not', () => {
    assert.equal(exact(1, 'J/K', 'J/K'), '1');
    assert.equal(exact(1, 'kJ/K', 'J/K'), '1000');
    for (const unit of ['degC/s', 'm*degC', 'degC^2', 'kdegC', '(degC)*m', 'degC/degC']) {
      assert.throws(() => parseUnit(unit), UnitError, unit);
    }
    assert.throws(() => parseUnit('degC/s'), /only be used on its own/);
    assert.equal(parseUnit('degC').affine, true);
    assert.equal(parseUnit('(degC)').affine, true);
    assert.equal(parseUnit('K').affine, false);
  });

  test('a temperature cannot be converted to a non-temperature', () => {
    assert.throws(() => convert(1, 'degC', 'm'), /temperature vs length/);
  });
});

describe('quantities', () => {
  test('parseQuantity splits a number and a unit', () => {
    const q = parseQuantity('  5 km/h ');
    assert.equal(String(q.value), '5');
    assert.equal(q.unit, 'km/h');
    assert.deepEqual(['-2.5e1 m', '+3/4 ft', '.5in', '1e3 g'].map((t) => String(parseQuantity(t).value)), ['-25', '3/4', '1/2', '1000']);
    assert.deepEqual(['-2.5e1 m', '+3/4 ft', '.5in', '1e3 g'].map((t) => parseQuantity(t).unit), ['m', 'ft', 'in', 'g']);
  });

  test('convertQuantity returns a number, or a Fraction with { exact: true }', () => {
    close(convertQuantity('5 km', 'mi'), 3.1068559611866697);
    assert.equal(convertQuantity('36 km/h', 'm/s'), 10);
    assert.equal(String(convertQuantity('1/3 ft', 'in', { exact: true })), '4');
    assert.equal(String(convertQuantity('5 km', 'mi', { exact: true })), '78125/25146');
    assert.equal(convertQuantity('212 degF', 'degC'), 100);
  });

  test('malformed quantities are UnitErrors', () => {
    for (const text of ['km', '', '5', '5 ', 'x 5 km', '5 furlongs', '5 km/']) {
      assert.throws(() => parseQuantity(text), UnitError, JSON.stringify(text));
    }
    assert.throws(() => parseQuantity('5'), /missing unit/);
  });
});

describe('errors', () => {
  test('UnitError is a CalcError', () => {
    assert.throws(() => convert(1, 'm', 's'), (error) => error instanceof UnitError && error instanceof CalcError);
    assert.ok(new UnitError('x') instanceof CalcError);
    assert.equal(new UnitError('x').name, 'UnitError');
  });

  test('incompatible dimensions name both', () => {
    assert.throws(() => convert(1, 'm', 's'), /Cannot convert 'm' to 's' \(length vs time\)/);
    assert.throws(() => convert(1, 'kg', 'N'), /mass vs force/);
    assert.throws(() => convert(1, 'm^2', 'L'), /area vs volume/);
    assert.throws(() => convert(1, 'm/s', 'm'), /speed vs length/);
    assert.throws(() => convert(1, 'm', 'm^2/m^3'), /length vs length\^-1/);
  });

  test('unknown or malformed units', () => {
    assert.throws(() => parseUnit('furlong'), /Unknown unit 'furlong'/);
    assert.throws(() => parseUnit('kin'), /Unknown unit 'kin'/); // k is not a prefix of an inch
    assert.throws(() => parseUnit('kmin'), UnitError); // minutes do not take prefixes
    assert.throws(() => parseUnit('Km'), UnitError); // case matters
    assert.throws(() => parseUnit('KM'), UnitError);
    for (const text of ['', '  ', 'm/', '/m', 'm*', 'm^', 'm^x', 'm^2.5', '(m', 'm)', 'm m', '2', 'm+s', 'm^13', 'm^-13']) {
      assert.throws(() => parseUnit(text), UnitError, JSON.stringify(text));
    }
    assert.throws(() => parseUnit('  '), /Empty unit/);
    assert.throws(() => parseUnit('m*'), /Unexpected end/);
    assert.throws(() => parseUnit('m^x'), /integer exponent/);
    assert.throws(() => parseUnit('m^13'), /too large/);
  });

  test('wrong JavaScript types throw TypeError; bad values throw UnitError', () => {
    assert.throws(() => parseUnit(5), TypeError);
    assert.throws(() => parseQuantity(5), TypeError);
    assert.throws(() => convert(1, 5, 'm'), TypeError);
    assert.throws(() => convert(1, 'm', null), TypeError);
    assert.throws(() => convert({}, 'm', 'm'), TypeError);
    assert.throws(() => convert(null, 'm', 'm'), TypeError);
    assert.throws(() => convert(Infinity, 'm', 'm'), UnitError);
    assert.throws(() => convert(NaN, 'm', 'm'), UnitError);
    assert.throws(() => convert('abc', 'm', 'm'), UnitError);
    assert.throws(() => dimensionOf('nothing'), UnitError);
  });
});

describe('properties', () => {
  const SAMPLE = [
    'm', 'km', 'cm', 'mm', 'in', 'ft', 'yd', 'mi', 'nmi', 'g', 'kg', 'mg', 'lb', 'oz', 's', 'ms', 'min', 'h', 'd', 'wk', 'L', 'mL', 'gal', 'qt', 'pt',
    'N', 'kN', 'J', 'kJ', 'cal', 'kcal', 'Wh', 'kWh', 'W', 'kW', 'Pa', 'hPa', 'bar', 'atm', 'psi', 'Hz', 'kHz', 'K', 'degC', 'degF', 'm/s', 'km/h', 'mi/h',
    'ft/s', 'm^2', 'ft^2', 'm^3', 'in^3', 'kg*m/s^2', 'g/cm^3', 'kg/m^3', 'W*h', 'N*m', 'J/K', 'kg*m^2/s^2',
  ];

  test('a round trip returns the original value, for every compatible pair', () => {
    let pairs = 0;
    for (const a of SAMPLE) {
      for (const b of SAMPLE) {
        if (dimensionOf(a) !== dimensionOf(b)) continue;
        for (const value of ['1', '-7/3', '12345.678']) {
          assert.equal(String(convertExact(convertExact(value, a, b), b, a)), String(Fraction.parse(value)), `${a} <-> ${b}`);
        }
        assert.equal(exact(1, a, a), '1');
        pairs++;
      }
    }
    assert.ok(pairs > 200, `${pairs} compatible pairs`);
  });

  test('every pair of incompatible units throws, every compatible pair does not', () => {
    for (const a of SAMPLE) {
      for (const b of SAMPLE) {
        const compatible = dimensionOf(a) === dimensionOf(b);
        if (compatible) assert.doesNotThrow(() => convert(1, a, b), `${a} -> ${b}`);
        else assert.throws(() => convert(1, a, b), /Cannot convert/, `${a} -> ${b}`);
      }
    }
  });

  test('conversions are linear for units without an offset, and chain: a -> b -> c = a -> c', () => {
    const lengths = SAMPLE.filter((u) => dimensionOf(u) === 'length');
    for (const a of lengths) {
      for (const b of lengths) {
        const one = convertExact(1, a, b);
        assert.ok(convertExact(7, a, b).equals(one.mul(new Fraction(7n))));
        assert.ok(convertExact('2/3', a, b).add(convertExact('1/3', a, b)).equals(one));
        for (const c of lengths) assert.ok(convertExact(1, b, c).mul(one).equals(convertExact(1, a, c)), `${a} ${b} ${c}`);
      }
    }
  });

  test('dimension algebra: multiplying and dividing units combines dimensions', () => {
    assert.equal(dimensionOf('N*m'), dimensionOf('J'));
    assert.equal(dimensionOf('J/s'), dimensionOf('W'));
    assert.equal(dimensionOf('W*s'), dimensionOf('J'));
    assert.equal(dimensionOf('N/m^2'), dimensionOf('Pa'));
    assert.equal(dimensionOf('m/s/s'), 'acceleration');
    assert.equal(dimensionOf('m*m*m'), 'volume');
    assert.equal(dimensionOf('Hz*s'), 'dimensionless');
    assert.equal(exact(1, 'Hz*s', '1'), '1');
    assert.equal(exact(3, 'km/m', '1'), '3000');
  });

  test('known physical values', () => {
    close(convert(1, 'mi', 'km'), 1.609344);
    close(convert(1, 'lb', 'kg'), 0.45359237);
    close(convert(1, 'gal', 'L'), 3.785411784);
    close(convert(1, 'atm', 'bar'), 1.01325);
    close(convert(1, 'kWh', 'MJ'), 3.6);
    close(convert(1, 'cal', 'J'), 4.184);
    close(convert(1, 'ft', 'm'), 0.3048);
    close(convert(60, 'mi/h', 'km/h'), 96.56064);
    close(convert(98.6, 'degF', 'degC'), 37);
    close(convert(1, 'd', 's'), 86400);
  });

  test('listUnits and UNIT_PREFIXES', () => {
    const units = listUnits();
    assert.deepEqual(units, [...units].sort());
    for (const name of ['m', 'g', 'ft', 'lb', 'h', 'min', 'J', 'Pa', 'degC', 'degF', 'K', 'psi']) assert.ok(units.includes(name), name);
    assert.ok(!units.includes('°C'));
    assert.ok(units.every((name) => parseUnit(name)));
    assert.equal(UNIT_PREFIXES.k, '1000');
    assert.equal(UNIT_PREFIXES.m, '1/1000');
    assert.equal(UNIT_PREFIXES.µ, '1/1000000');
    assert.ok(Object.isFrozen(UNIT_PREFIXES));
  });
});

describe('repl :convert (child process)', () => {
  function run(args, ...lines) {
    const result = spawnSync(process.execPath, [REPL, ...args], {
      input: lines.map((l) => `${l}\n`).join(''),
      encoding: 'utf8',
      timeout: 10_000,
    });
    assert.equal(result.error, undefined);
    return { stdout: result.stdout, stderr: result.stderr };
  }

  test('prints the converted number', () => {
    const r = run([], ':convert 5 km to mi', ':convert 36 km/h to m/s', ':convert 100 degC to degF', ':convert 1/3 ft to in', ':convert 1 kWh to MJ', ':convert 0.5 L to mL');
    assert.equal(r.stdout, '3.10685596119\n10\n212\n4\n3.6\n500\n');
    assert.equal(r.stderr, '');
  });

  test('--exact prints the exact fraction', () => {
    const r = run(['--exact'], ':convert 5 km to mi', ':convert 1 ft to in', ':convert 1 mi to km');
    assert.equal(r.stdout, '78125/25146 ≈ 3.10685596119\n12\n25146/15625 ≈ 1.609344\n');
  });

  test('errors go to stderr and do not end the session', () => {
    const r = run([], ':convert 1 m to s', ':convert 1 furlong to m', ':convert 1 to m', ':convert', ':convert 5 km', ':convert 5 km to', '1 + 1');
    assert.equal(r.stdout, '2\n');
    const errors = r.stderr.trim().split('\n');
    assert.equal(errors.length, 6);
    assert.match(errors[0], /Cannot convert 'm' to 's' \(length vs time\)/);
    assert.match(errors[1], /Unknown unit 'furlong'/);
    assert.match(errors[2], /missing unit/);
    for (const line of errors.slice(3)) assert.match(line, /Usage: :convert/);
  });

  test('the conversion does not change the session and :help documents it', () => {
    const r = run([], ':convert 5 km to mi', ':vars', ':help');
    assert.match(r.stdout, /^3\.10685596119\n\(no variables\)\n/);
    assert.match(r.stdout, /:convert <number> <unit> to <unit>/);
  });
});
