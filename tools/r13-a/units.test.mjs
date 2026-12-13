import test from 'node:test';
import assert from 'node:assert/strict';
import { Fraction, Quantity, convert, describeUnit, formatValue } from './calc.mjs';

const c = (value, from, to) => convert(value, from, to).toString();
const exactly = (text) => Fraction.parse(text).toString();
const q = (text) => Quantity.parse(text);

// ---------------------------------------------------------- basic conversions

test('convert: length, time and mass are exact', () => {
  assert.equal(c(1, 'km', 'm'), '1000');
  assert.equal(c(1, 'h', 's'), '3600');
  assert.equal(c(1, 'd', 'h'), '24');
  assert.equal(c(1, 'wk', 'd'), '7');
  assert.equal(c(1, 'kg', 'g'), '1000');
  assert.equal(c(2500, 'g', 'kg'), '5/2');
  assert.equal(c('1/3', 'h', 'min'), '20');
});

test('convert: imperial units keep their exact definitions', () => {
  assert.equal(c(1, 'in', 'm'), '127/5000');
  assert.equal(c(1, 'ft', 'm'), '381/1250');
  assert.equal(c(1, 'mi', 'km'), exactly('1.609344'));
  assert.equal(c(1, 'lb', 'kg'), exactly('0.45359237'));
  assert.equal(c(1, 'oz', 'g'), exactly('28.349523125'));
  assert.equal(c(1, 'mi', 'ft'), '5280');
  assert.equal(c(1, 'yd', 'in'), '36');
  assert.equal(c(1, 'nmi', 'm'), '1852');
});

test('convert: values may be numbers, strings, BigInts or Fractions', () => {
  assert.equal(c(0.1, 'm', 'cm'), '10'); // 0.1 is exactly 1/10 here
  assert.equal(c('1/3', 'm', 'mm'), '1000/3');
  assert.equal(c(5n, 'km', 'm'), '5000');
  assert.equal(c(new Fraction(3n, 4n), 'h', 'min'), '45');
  assert.equal(c(-2, 'km', 'm'), '-2000');
});

// ------------------------------------------------------------------ prefixes

test('prefixes: SI prefixes on metric units, including both micro signs', () => {
  assert.equal(c(1, 'mm', 'm'), '1/1000');
  assert.equal(c(1, 'µm', 'm'), '1/1000000'); // U+00B5
  assert.equal(c(1, 'μm', 'm'), '1/1000000'); // U+03BC
  assert.equal(c(1, 'um', 'm'), '1/1000000');
  assert.equal(c(1, 'GHz', 'Hz'), '1000000000');
  assert.equal(c(1, 'ms', 's'), '1/1000');
  assert.equal(c(1, 'Ms', 's'), '1000000');
  assert.equal(c(1, 'kN', 'N'), '1000');
  assert.equal(c(1, 'MPa', 'kPa'), '1000');
  assert.equal(c(1, 'ns', 'ps'), '1000');
});

test('prefixes: exact unit names win over prefix readings', () => {
  assert.equal(c(1, 'min', 's'), '60'); // minute, not milli-inch
  assert.equal(c(1, 'mi', 'm'), exactly('1609.344')); // mile, not milli-anything
  assert.equal(c(1, 'm', 'cm'), '100');
  assert.equal(c(1, 'd', 's'), '86400'); // day, not deci-second
  assert.equal(c(1, 'dm', 'm'), '1/10');
  assert.equal(c(1, 'cm', 'm'), '1/100');
  assert.equal(c(1, 'dam', 'm'), '10');
  assert.equal(c(1, 'hm', 'm'), '100');
  assert.equal(c(1, 'h', 's'), '3600'); // hour, not hecto-anything
});

test('prefixes: only metric units take them', () => {
  for (const bad of ['mmin', 'cd', 'ha', 'kft', 'mlb', 'kmi', 'mK']) {
    assert.throws(() => c(1, bad, 'm'), (e) => e instanceof SyntaxError && e.message === `Unknown unit "${bad}"`, bad);
  }
});

test('aliases: long names and degree signs', () => {
  assert.equal(c(1, 'meters', 'cm'), '100');
  assert.equal(c(1, 'feet', 'inches'), '12');
  assert.equal(c(2, 'hours', 'minutes'), '120');
  assert.equal(c(1, 'pound', 'oz'), '16');
  assert.equal(c(1, 'liter', 'mL'), '1000');
  assert.equal(c(0, 'celsius', 'kelvin'), '5463/20');
  assert.equal(c(0, 'degC', 'K'), '5463/20');
  assert.equal(c(0, '°C', 'K'), '5463/20');
  assert.equal(c(32, '°F', '°C'), '0');
});

// -------------------------------------------------------------- temperature

test('temperature: exact conversions between C, F and K', () => {
  assert.equal(c(0, 'C', 'K'), '5463/20'); // 273.15
  assert.equal(c(100, 'C', 'F'), '212');
  assert.equal(c(32, 'F', 'C'), '0');
  assert.equal(c(-40, 'C', 'F'), '-40');
  assert.equal(c(212, 'F', 'K'), '7463/20'); // 373.15
  assert.equal(c(0, 'K', 'C'), '-5463/20');
  assert.equal(c(0, 'F', 'K'), '45967/180');
  assert.equal(c('98.6', 'F', 'C'), '37');
});

test('temperature: scales with an offset cannot be combined with other units', () => {
  for (const bad of ['C/s', 'C^2', 'm C', 'C*K', '1/C', 'F^-1']) {
    assert.throws(() => c(1, bad, 'K'), SyntaxError, bad);
  }
  assert.throws(() => c(1, 'C/s', 'K'), /Temperature scales C and F cannot be combined/);
  assert.equal(q('20 C').toString(), '5863/20 K');
  assert.equal(c(300, 'K', 'K'), '300');
});

// ------------------------------------------------------------ compound units

test('compound units: products, quotients and powers', () => {
  assert.equal(c(5, 'km/h', 'm/s'), '25/18');
  assert.equal(c(1, 'N', 'kg*m/s^2'), '1');
  assert.equal(c(1, 'N*m', 'J'), '1');
  assert.equal(c(1, 'N m', 'J'), '1'); // juxtaposition multiplies
  assert.equal(c(1, 'kg m^2 s^-2', 'J'), '1');
  assert.equal(c(1, 'W*s', 'J'), '1');
  assert.equal(c(1, '1/s', 'Hz'), '1');
  assert.equal(c(1, 's^-1', 'Hz'), '1');
  assert.equal(c(1, 'm/s^2', 'km/h^2'), '12960');
});

test('compound units: "/" applies to the next factor only', () => {
  assert.equal(describeUnit('kg/m/s').dimensions, 'm^-1 kg s^-1');
  assert.equal(describeUnit('kg/m*s').dimensions, 'm^-1 kg s');
  assert.equal(describeUnit('m/s^2').dimensions, 'm s^-2');
  assert.equal(describeUnit('m * s / kg').dimensions, 'm kg^-1 s');
});

test('compound units: areas, volumes and derived units', () => {
  assert.equal(c(1, 'm^3', 'L'), '1000');
  assert.equal(c(1, 'cm^3', 'mL'), '1');
  assert.equal(c(1, 'km^2', 'm^2'), '1000000');
  assert.equal(c(1, 'kWh', 'J'), '3600000');
  assert.equal(c(1, 'kcal', 'J'), '4184');
  assert.equal(c(1, 'cal', 'J'), '523/125');
  assert.equal(c(1, 'atm', 'kPa'), '4053/40');
  assert.equal(c(1, 'bar', 'kPa'), '100');
  assert.equal(c(60, 'mph', 'km/h'), exactly('96.56064'));
  assert.equal(c(1, 'kn', 'km/h'), '463/250');
  assert.equal(c(1, 'V', 'W/A'), '1');
});

test('describeUnit: dimensions, SI factor and offset', () => {
  assert.deepEqual(
    { ...describeUnit('km/h'), factor: describeUnit('km/h').factor.toString() },
    { dimensions: 'm s^-1', factor: '5/18', offset: null },
  );
  assert.equal(describeUnit('N').dimensions, 'm kg s^-2');
  assert.equal(describeUnit('').dimensions, 'dimensionless');
  assert.equal(describeUnit('F').offset.toString(), '45967/180');
  assert.equal(describeUnit('g').factor.toString(), '1/1000');
});

// ------------------------------------------------------------------- errors

test('convert: incompatible dimensions are reported', () => {
  assert.throws(() => c(1, 'm', 's'), (e) => e instanceof RangeError && e.message === 'Cannot convert 1 m to s: dimensions m and s differ');
  assert.throws(() => c(1, 'm^2', 'm'), /dimensions m\^2 and m differ/);
  assert.throws(() => c(1, 'N', 'J'), /dimensions m kg s\^-2 and m\^2 kg s\^-2 differ/);
  assert.throws(() => c(5, 'm', ''), /to a number: dimensions m and dimensionless differ/);
  assert.equal(c(5, '', ''), '5');
});

test('convert: unknown units, malformed expressions and bad types', () => {
  assert.throws(() => c(1, 'xyz', 'm'), /Unknown unit "xyz"/);
  assert.throws(() => c(1, 'm', 'furlong'), SyntaxError);
  assert.throws(() => c(1, 'm//s', 's'), SyntaxError);
  assert.throws(() => c(1, '/s', 'Hz'), SyntaxError);
  assert.throws(() => c(1, 'm^', 'm'), SyntaxError);
  assert.throws(() => c(1, 'm^x', 'm'), SyntaxError);
  assert.throws(() => c(1, '1^2', 'm'), SyntaxError);
  assert.throws(() => convert(1, 5, 'm'), TypeError);
  assert.throws(() => convert(1, 'm', null), TypeError);
  assert.throws(() => convert(NaN, 'm', 'm'), RangeError);
});

// ----------------------------------------------------------------- Quantity

test('Quantity.parse: numbers, fractions, exponents and bare numbers', () => {
  assert.equal(q('5 km/h').toString(), '25/18 m s^-1');
  assert.equal(q('1/2 m').toString(), '1/2 m');
  assert.equal(q('-3.5e2 g').toString(), '-7/20 kg');
  assert.equal(q('7').toString(), '7');
  assert.equal(q('  7   ft  ').toString(), '2667/1250 m');
  assert.equal(q('.5 m').toString(), '1/2 m');
  assert.equal(q('5km').toString(), '5000 m');
  assert.throws(() => q(''), /Expected a number at the start/);
  assert.throws(() => q('km'), /Expected a number at the start of "km"/);
  assert.throws(() => q('5 xyz'), /Unknown unit "xyz"/);
  assert.throws(() => Quantity.parse(5), TypeError);
});

test('Quantity: add and subtract need matching dimensions', () => {
  assert.equal(q('5 m').add(q('30 cm')).toString(), '53/10 m');
  assert.equal(q('5 m').sub(q('30 cm')).toString('cm'), '470 cm');
  assert.equal(q('1 h').add(q('30 min')).toString('min'), '90 min');
  assert.throws(() => q('5 m').add(q('3 s')), /Cannot add quantities with dimensions m and s/);
  assert.throws(() => q('5 m').sub(q('3')), RangeError);
  assert.throws(() => q('5 m').add(5), TypeError);
});

test('Quantity: multiply, divide and raise to powers', () => {
  assert.equal(q('3 m').mul(q('4 m')).toString(), '12 m^2');
  assert.equal(q('100 m').div(q('10 s')).toString(), '10 m s^-1');
  assert.equal(q('3 m').mul(2).toString(), '6 m');
  assert.equal(q('3 m').div('1/2').toString(), '6 m');
  assert.equal(q('3 m').pow(2).toString(), '9 m^2');
  assert.equal(q('2 m').pow(-1).toString(), '1/2 m^-1');
  assert.equal(q('3 m').div(q('3 m')).toString(), '1');
  assert.equal(q('3 m').neg().toString(), '-3 m');
  assert.throws(() => q('3 m').pow(0.5), TypeError);
  assert.throws(() => q('3 m').div(0), RangeError);
});

test('Quantity: physics identities come out in the right units', () => {
  assert.equal(q('2 kg').mul(q('3 m/s^2')).to('N').toString(), '6'); // F = m a
  assert.equal(q('1 N').mul(q('1 m')).to('J').toString(), '1'); // W = F d
  assert.equal(q('3600 J').div(q('1 h')).to('W').toString(), '1'); // P = E / t
  assert.equal(q('100 m').div(q('9.58 s')).to('km/h').toString(), '18000/479'); // 100 m in 9.58 s
  assert.equal(q('1 V').div(q('1 A')).to('ohm').toString(), '1'); // R = V / I
});

test('Quantity: to() and toString(unit)', () => {
  assert.equal(q('5 km').to('m').toString(), '5000');
  assert.equal(q('5 km').toString('mi'), `${convert(5, 'km', 'mi')} mi`);
  assert.equal(q('5 km').toString(' m '), '5000 m');
  assert.equal(q('100 C').toString('F'), '212 F');
  assert.throws(() => q('5 km').to('s'), RangeError);
  assert.equal(q('5 km').dimension, 'm');
});

test('Quantity: equality, immutability and constructor checks', () => {
  assert.ok(q('1 km').equals(q('1000 m')));
  assert.ok(q('1 h').equals(q('60 min')));
  assert.ok(!q('1 km').equals(q('1000 s')));
  assert.ok(!q('1 km').equals('1000 m'));
  assert.ok(Object.isFrozen(q('1 m')) && Object.isFrozen(q('1 m').dims));
  assert.throws(() => new Quantity(1, [1, 0, 0]), TypeError);
  assert.throws(() => new Quantity(1, [1, 0, 0, 0, 0.5]), TypeError);
  assert.equal(new Quantity(5, [1, 0, 0, 0, 0]).toString(), '5 m');
});

// -------------------------------------------------------------- formatValue

test('formatValue: terminating decimals are written out, other fractions get an approximation', () => {
  assert.equal(formatValue(convert(1, 'mi', 'km'), 'km'), '1.609344 km');
  assert.equal(formatValue(new Fraction(5000n), 'm'), '5000 m');
  assert.equal(formatValue(new Fraction(-1n, 8n)), '-0.125');
  assert.equal(formatValue(new Fraction(1n, 20n), ' s '), '0.05 s');
  assert.equal(formatValue(new Fraction(1n, 3n), 'h'), '1/3 ≈ 0.333333333333 h');
  assert.equal(formatValue(new Fraction(-2n, 3n)), '-2/3 ≈ -0.666666666667');
  assert.equal(formatValue(convert(1, 'min', 'h'), 'h'), '1/60 ≈ 0.0166666666667 h');
});

// --------------------------------------------------------------- properties

test('convert: round trips and chains are exact within each family of units', () => {
  const families = [
    ['m', 'km', 'cm', 'mm', 'in', 'ft', 'yd', 'mi', 'nmi', 'µm'],
    ['g', 'kg', 'lb', 'oz', 't', 'mg'],
    ['s', 'ms', 'min', 'h', 'd', 'wk', 'µs'],
    ['K', 'C', 'F'],
    ['J', 'kJ', 'Wh', 'kWh', 'cal', 'kcal'],
    ['m/s', 'km/h', 'mph', 'kn', 'ft/s'],
    ['Pa', 'kPa', 'bar', 'atm'],
    ['L', 'mL', 'm^3', 'cm^3'],
  ];
  let seed = 77;
  const rand = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (const units of families) {
    for (let i = 0; i < 25; i++) {
      const [a, b, third] = [0, 0, 0].map(() => units[Math.floor(rand() * units.length)]);
      const x = new Fraction(BigInt(Math.floor(rand() * 2001) - 1000), BigInt(1 + Math.floor(rand() * 12)));
      assert.ok(convert(convert(x, a, b), b, a).equals(x), `${x} ${a} -> ${b} -> ${a}`);
      assert.ok(convert(convert(x, a, b), b, third).equals(convert(x, a, third)), `${a} -> ${b} -> ${third}`);
    }
  }
});
