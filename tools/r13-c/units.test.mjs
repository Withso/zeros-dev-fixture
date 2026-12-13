import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Fraction, Unit, Quantity, UnitError, convert, dimensionName } from './calc.mjs';

const frac = (text) => Fraction.parse(text);
const conv = (value, from, to) => convert(value, from, to).toString();
const q = (text) => Quantity.parse(text);
const u = (text) => Unit.parse(text);
const ONE_M = frac('1');

// ----------------------------------------------------------------- Unit.parse

test('Unit.parse: base units and their SI factors', () => {
  assert.equal(u('m').factor.toString(), '1');
  assert.equal(u('km').factor.toString(), '1000');
  assert.equal(u('mi').factor.toString(), '201168/125');
  assert.deepEqual(u('km').dims, [1, 0, 0, 0]);
  assert.deepEqual(u('lb').dims, [0, 1, 0, 0]);
  assert.deepEqual(u('h').dims, [0, 0, 1, 0]);
  assert.deepEqual(u('K').dims, [0, 0, 0, 1]);
});

test('Unit.parse: SI prefixes', () => {
  const factors = { mm: '1/1000', cm: '1/100', kg: '1', mg: '1/1000000', ms: '1/1000', nm: '1/1000000000', GHz: '1000000000', kPa: '1000', MW: '1000000', µL: '1/1000000000', uL: '1/1000000000', Tm: '1000000000000' };
  for (const [name, expected] of Object.entries(factors)) {
    assert.equal(u(name).factor.toString(), expected, name);
  }
});

test('Unit.parse: whole names win over prefix + unit', () => {
  assert.deepEqual(u('min').dims, [0, 0, 1, 0]); // minute, not milli-inch
  assert.equal(u('min').factor.toString(), '60');
  assert.deepEqual(u('mi').dims, [1, 0, 0, 0]);
  assert.equal(u('cal').factor.toString(), '523/125'); // 4.184 J, not centi-"al"
  assert.deepEqual(u('Pa').dims, [-1, 1, -2, 0]);
  assert.equal(u('h').factor.toString(), '3600');
});

test('Unit.parse: aliases', () => {
  assert.equal(u('inch').toString(), 'inch');
  assert.ok(u('inch').factor.equals(u('in').factor));
  assert.ok(u('hr').factor.equals(u('h').factor));
  assert.ok(u('meter').factor.equals(ONE_M));
  assert.ok(u('°C').offset.equals(u('degC').offset));
  assert.ok(u('liter').factor.equals(u('L').factor) && u('l').factor.equals(u('L').factor));
});
test('Unit.parse: compound expressions and their dimensions', () => {
  assert.deepEqual(u('m/s^2').dims, [1, 0, -2, 0]);
  assert.deepEqual(u('kg*m/s^2').dims, u('N').dims);
  assert.ok(u('kg*m/s^2').factor.equals(u('N').factor));
  assert.deepEqual(u('N*m').dims, u('J').dims);
  assert.deepEqual(u('W/(m*K)').dims, [1, 1, -3, -1]);
  assert.deepEqual(u('1/s').dims, u('Hz').dims);
  assert.deepEqual(u('m^-1').dims, [-1, 0, 0, 0]);
  assert.deepEqual(u('(m/s)^2').dims, [2, 0, -2, 0]);
  assert.equal(u('kW*h').factor.toString(), '3600000');
  assert.deepEqual(u('m / s / s').dims, u('m/s^2').dims); // left-associative
  assert.deepEqual(u('m/s*K').dims, [1, 0, -1, 1]);
});

test('Unit.parse: the empty expression is dimensionless', () => {
  assert.ok(u('').isDimensionless);
  assert.equal(u('').toString(), '1');
  assert.equal(u('m/m').toString(), '1');
});

test('Unit: toString normalises the expression', () => {
  assert.equal(u('kg*m/s^2').toString(), 'kg*m/s^2');
  assert.equal(u('m*m').toString(), 'm^2');
  assert.equal(u('s^-1').toString(), '1/s');
  assert.equal(u('m/(s*K)').toString(), 'm/(s*K)');
  assert.equal(u('(m*s)/(s*s)').toString(), 'm/s');
  assert.equal(u('km').multiply('km').toString(), 'km^2');
  assert.equal(u('km').divide('h').toString(), 'km/h');
  assert.equal(u('m/s').pow(-2).toString(), 's^2/m^2');
});

test('Unit.parse: unknown units and misplaced prefixes', () => {
  assert.throws(() => u('foo'), (e) => e instanceof UnitError && /Unknown unit "foo"/.test(e.message));
  assert.throws(() => u('kn'), /Unknown unit "kn"/);
  assert.throws(() => u('k'), UnitError);
  assert.throws(() => u('kmi'), /Unit "mi" does not take a prefix \("kmi"\)/);
  assert.throws(() => u('mdegC'), /does not take a prefix/);
});

test('Unit.parse: malformed expressions', () => {
  for (const bad of ['m//s', 'm^', '*m', 'm^x', '(m', 'm)', 'm$', 'm s', 'm^2^3', '2', 'm/']) {
    assert.throws(() => u(bad), UnitError, JSON.stringify(bad));
  }
  assert.throws(() => Unit.parse(5), TypeError);
  assert.throws(() => Unit.from(null), TypeError);
});

test('Unit: temperature scales with an offset cannot be combined', () => {
  for (const bad of ['degC/s', 'degC^2', 'degC*m', 'degF*degF']) {
    assert.throws(() => u(bad), /has an offset and cannot be combined/, bad);
  }
  assert.ok(u('K/s').offset.sign === 0);
});

test('dimensionName describes dimensions', () => {
  assert.equal(dimensionName([1, 0, 0, 0]), 'length');
  assert.equal(dimensionName([1, 0, -1, 0]), 'length/time');
  assert.equal(dimensionName([2, 1, -3, 0]), 'length^2*mass/time^3');
  assert.equal(dimensionName([0, 0, -1, 0]), '1/time');
  assert.equal(dimensionName([1, 0, 0, -1]), 'length/temperature');
  assert.equal(dimensionName([0, 0, 0, 0]), 'dimensionless');
});

// -------------------------------------------------------------------- convert

test('convert: exact length, mass, time and volume conversions', () => {
  assert.equal(conv(1, 'mi', 'm'), '201168/125');
  assert.equal(conv(1, 'in', 'mm'), '127/5');
  assert.equal(conv(1, 'ft', 'in'), '12');
  assert.equal(conv(1, 'mi', 'ft'), '5280');
  assert.equal(conv(1, 'h', 's'), '3600');
  assert.equal(conv(2, 'day', 'h'), '48');
  assert.equal(conv(16, 'oz', 'lb'), '1');
  assert.equal(conv(1, 'lb', 'kg'), frac('0.45359237').toString());
  assert.equal(conv(1, 'gal', 'L'), frac('3.785411784').toString());
  assert.equal(conv(1000, 'mL', 'L'), '1');
  assert.equal(conv(1, 'nmi', 'm'), '1852');
});

test('convert: compound units', () => {
  assert.equal(conv(90, 'km/h', 'm/s'), '25');
  assert.equal(conv(1, 'm/s', 'km/h'), '18/5');
  assert.equal(conv(60, 'mi/h', 'km/h'), frac('96.56064').toString());
  assert.equal(conv(1, 'kW*h', 'J'), '3600000');
  assert.equal(conv(1, 'N', 'kg*m/s^2'), '1');
  assert.equal(conv(1, 'knot', 'm/s'), '463/900');
  assert.equal(conv(1, 'm^2', 'cm^2'), '10000');
  assert.equal(conv(1, 'L', 'm^3'), '1/1000');
});

test('convert: pressure and energy', () => {
  assert.equal(conv(1, 'atm', 'Pa'), '101325');
  assert.equal(conv(1, 'bar', 'kPa'), '100');
  assert.equal(conv(1, 'cal', 'J'), frac('4.184').toString());
  assert.ok(Math.abs(convert(1, 'psi', 'Pa').toNumber() - 6894.757293168361) < 1e-9);
});

test('convert: temperature scales', () => {
  assert.equal(conv(0, 'degC', 'K'), '5463/20');
  assert.equal(conv(100, 'degC', 'degF'), '212');
  assert.equal(conv(32, 'degF', 'degC'), '0');
  assert.equal(conv(-40, 'degC', 'degF'), '-40');
  assert.equal(conv(0, 'K', 'degC'), '-5463/20');
  assert.equal(conv(5, 'degC', 'degC'), '5');
  assert.equal(conv(10, 'K', 'mK'), '10000');
});

test('convert: numbers and fraction text are read exactly', () => {
  assert.equal(conv(0.1, 'm', 'cm'), '10');
  assert.equal(conv('1/3', 'm', 'mm'), '1000/3');
  assert.equal(conv(new Fraction(1n, 3n), 'km', 'm'), '1000/3');
  assert.equal(conv(5n, 'km', 'm'), '5000');
});

test('convert: round trips are exact', () => {
  const pairs = [['km', 'mi'], ['ft', 'm'], ['lb', 'g'], ['gal', 'L'], ['psi', 'bar'], ['knot', 'km/h'], ['degC', 'degF'], ['K', 'degC'], ['cal', 'kW*h'], ['atm', 'psi']];
  for (const [a, b] of pairs) {
    const v = new Fraction(7n, 3n);
    assert.ok(convert(convert(v, a, b), b, a).equals(v), `${a} <-> ${b}`);
  }
});

test('convert: incompatible dimensions and bad arguments', () => {
  assert.throws(() => convert(1, 'km', 'kg'), (e) => e instanceof UnitError && e.message === 'Cannot convert km to kg (length vs mass)');
  assert.throws(() => convert(1, 'm/s', 'm'), /Cannot convert m\/s to m \(length\/time vs length\)/);
  assert.throws(() => convert(1, 'K', 'W'), UnitError);
  assert.throws(() => convert(1, 'foo', 'm'), /Unknown unit "foo"/);
  assert.throws(() => convert(NaN, 'm', 'km'), RangeError);
  assert.throws(() => convert(1, 5, 'm'), TypeError);
});

// ------------------------------------------------------------------- Quantity

test('Quantity.parse reads numbers followed by units', () => {
  assert.equal(q('5 km/h').toString(), '5 km/h');
  assert.equal(q('-1.5e3 m').toString(), '-1500 m');
  assert.equal(q('1/2 mi').toString(), '1/2 mi');
  assert.equal(q('2.5 /s').toString(), '5/2 1/s');
  assert.equal(q('.5kg').toString(), '1/2 kg');
  assert.equal(q('  42  ').toString(), '42');
  assert.equal(JSON.stringify({ x: q('3 m') }), '{"x":"3 m"}');
});

test('Quantity.parse rejects malformed text', () => {
  for (const bad of ['', 'abc', 'km 5', '5 foo']) assert.throws(() => q(bad), UnitError, JSON.stringify(bad));
  assert.throws(() => Quantity.parse(5), TypeError);
});

test('Quantity.to converts and keeps exactness', () => {
  assert.equal(q('2.5 m/s').to('km/h').toString(), '9 km/h');
  assert.equal(q('1 mi').to('m').toString(), '201168/125 m');
  assert.equal(q('100 degC').to('degF').toString(), '212 degF');
  assert.throws(() => q('1 m').to('s'), UnitError);
  assert.ok(Math.abs(q('1 mi').to('km').toNumber() - 1.609344) < 1e-12);
});

test('Quantity: add and sub convert the right operand to the left unit', () => {
  assert.equal(q('1 km').add('500 m').toString(), '3/2 km');
  assert.equal(q('1 m').sub('1 ft').toString(), '869/1250 m');
  assert.equal(q('1 h').add(q('30 min')).toString(), '3/2 h');
  assert.throws(() => q('1 m').add('1 s'), /Cannot convert s to m \(time vs length\)/);
});

test('Quantity: offset temperatures cannot be added, but their differences can use K', () => {
  assert.throws(() => q('20 degC').add('5 K'), /Cannot add temperatures in degC/);
  assert.throws(() => q('20 degC').sub('5 K'), /Cannot subtract temperatures in degC/);
  assert.equal(q('20 K').add('5 K').toString(), '25 K');
  assert.equal(q('20 degC').to('K').add('5 K').to('degC').toString(), '25 degC');
});

test('Quantity: mul and div combine units', () => {
  assert.equal(q('5 m').mul('2 m').toString(), '10 m^2');
  assert.equal(q('5 m').mul(q('2 s')).toString(), '10 m*s');
  assert.equal(q('10 km').div('2 h').toString(), '5 km/h');
  assert.equal(q('6 m^2').div('3 m').toString(), '2 m');
  assert.equal(q('5 m').div('5 m').toString(), '1');
  assert.equal(q('3 m').mul(2).toString(), '6 m');
  assert.equal(q('3 m').mul('1/2').toString(), '3/2 m');
  assert.equal(q('3 m').div(4).toString(), '3/4 m');
});

test('Quantity: derived units line up with their definitions', () => {
  assert.equal(q('2 kg').mul('3 m/s^2').toString(), '6 kg*m/s^2');
  assert.equal(q('2 kg').mul('3 m/s^2').to('N').toString(), '6 N');
  assert.equal(q('2 kg').mul('3 m/s^2').to('kN').toString(), '3/500 kN');
  assert.equal(q('5 m').div('2 s').to('km/h').toString(), '9 km/h');
  assert.equal(q('3 N').mul('2 m').to('J').toString(), '6 J');
  assert.equal(q('1000 W').mul('2 h').to('kW*h').toString(), '2 kW*h');
});

test('Quantity: pow', () => {
  assert.equal(q('3 m').pow(2).toString(), '9 m^2');
  assert.equal(q('2 m').pow(3).to('L').toString(), '8000 L');
  assert.equal(q('3 m').pow(-1).toString(), '1/3 1/m');
  assert.equal(q('3 m').pow(0).toString(), '1');
  assert.throws(() => q('0 m').pow(-1), /Division by zero/);
  assert.throws(() => q('3 m').pow(1.5), TypeError);
});

test('Quantity: division by zero is an error', () => {
  assert.throws(() => q('1 m').div(0), /Division by zero/);
  assert.throws(() => q('1 m').div('0 s'), /Division by zero/);
});

test('Quantity: equals and cmp work across units', () => {
  assert.ok(q('1 km').equals('1000 m'));
  assert.ok(!q('1 km').equals('999 m'));
  assert.ok(!q('1 km').equals('1000 s'));
  assert.ok(q('0 degC').equals('273.15 K'));
  assert.equal(q('1 mi').cmp('1 km'), 1);
  assert.equal(q('1 ft').cmp('30 cm'), 1);
  assert.equal(q('100 degC').cmp('200 degF'), 1);
  assert.equal(q('1 h').cmp('60 min'), 0);
  assert.throws(() => q('1 m').cmp('1 s'), /Cannot compare length with time/);
});

// ----------------------------------------------------------------------- REPL

const REPL = fileURLToPath(new URL('./repl.mjs', import.meta.url));
const runRepl = (args, ...input) => {
  const r = spawnSync(process.execPath, [REPL, ...args], { input: `${input.join('\n')}\n`, encoding: 'utf8', timeout: 10_000 });
  return { code: r.status, out: r.stdout.split('\n').filter(Boolean), err: r.stderr.split('\n').filter(Boolean) };
};

test('REPL :convert prints converted quantities', () => {
  const { code, out, err } = runRepl([], ':convert 5 km to mi', ':convert 100 degC to degF', ':convert 90 km/h to m/s', ':convert 1 kW*h to J', ':convert 2.5 atm to psi', ':history');
  assert.equal(code, 0);
  assert.deepEqual(err, []);
  assert.deepEqual(out, ['3.106855961 mi', '212 degF', '25 m/s', '3600000 J', '36.73987194 psi', '(no history)']);
});

test('REPL :convert --exact prints exact fractions and reports errors', () => {
  const exact = runRepl(['--exact'], ':convert 5 km to mi', ':convert 100 degF to degC');
  assert.deepEqual(exact.out, ['78125/25146 mi', '340/9 degC']);
  const bad = runRepl([], ':convert 5 km to kg', ':convert 5 foo to m', ':convert 5 km', ':convert 1 kmi to m', ':convert 1 degC/s to K/s', ':convert x m to km');
  assert.deepEqual(bad.out, []);
  assert.equal(bad.err.length, 6);
  assert.match(bad.err[0], /Cannot convert km to kg \(length vs mass\)/);
  assert.match(bad.err[1], /Unknown unit "foo"/);
  assert.match(bad.err[2], /usage: :convert <number> <unit> to <unit>/);
  assert.match(bad.err[3], /does not take a prefix/);
  assert.match(bad.err[4], /has an offset/);
  assert.match(bad.err[5], /Invalid quantity "x m"/);
});
