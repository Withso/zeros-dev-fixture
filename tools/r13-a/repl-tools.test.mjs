import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { bisect, findRoots, newton, parse, plot, sample, table } from './calc.mjs';

const REPL = fileURLToPath(new URL('./repl.mjs', import.meta.url));

function repl(lines, args = []) {
  const { status, stdout, stderr } = spawnSync(process.execPath, [REPL, ...args], {
    input: lines.join('\n') + '\n',
    encoding: 'utf8',
  });
  return { status, out: stdout.split('\n').filter(Boolean), err: stderr.split('\n').filter(Boolean) };
}

const SMALL_PLOT = ['  | *', '  |*', '--*--', ' *|', '* |', 'x: -2 .. 2   y: -2 .. 2'];

// -------------------------------------------------------------------- :fmt

test(':fmt prints expressions and definitions in normalized form', () => {
  const { status, out, err } = repl([':fmt 1+2*(3)', ':fmt (1+2)*3', ':fmt f(x,y)=x*y', ':fmt  -(2^2) ']);
  assert.equal(status, 0);
  assert.deepEqual(out, ['1 + 2 * 3', '(1 + 2) * 3', 'f(x, y) = x * y', '-2 ^ 2']);
  assert.deepEqual(err, []);
});

test(':fmt reports syntax errors and rejects clauses', () => {
  const { out, err } = repl([':fmt 1 +', ':fmt x ; wrt x', ':fmt 2']);
  assert.deepEqual(out, ['2']);
  assert.deepEqual(err, ['error: Unexpected end of input', 'error: Unknown clause "wrt" for :fmt (accepted: none)']);
});

// ---------------------------------------------------------------------- :d

test(':d differentiates with respect to x by default', () => {
  const { out } = repl([':d x^3', ':d x*sin(x)', ':d 5', ':d y']);
  assert.deepEqual(out, ['3 * x ^ 2', 'sin(x) + x * cos(x)', '0', '0']);
});

test(':d takes a variable with "; wrt"', () => {
  const { out } = repl([':d x*y ; wrt y', ':d t^2 + 3*t ; wrt t']);
  assert.deepEqual(out, ['x', '2 * t + 3']);
});

test(':d errors: unsupported input, empty input and bad clauses', () => {
  const { out, err } = repl([':d x^x', ':d', ':d x ; wrt 1x', ':d x ;', ':d x ; in 0 1', ':d x']);
  assert.deepEqual(out, ['1']);
  assert.equal(err.length, 5);
  assert.match(err[0], /^error: Cannot differentiate "x \^ x"/);
  assert.equal(err[1], 'error: Unexpected end of input');
  assert.equal(err[2], 'error: Invalid variable name "1x"');
  assert.equal(err[3], 'error: Empty clause after ";"');
  assert.equal(err[4], 'error: Unknown clause "in" for :d (accepted: wrt)');
});

// ------------------------------------------------------------------ :solve

test(':solve near finds one root with Newton\'s method', () => {
  const { out } = repl([':solve x^2 = 2 ; near 1', ':solve cos(x) = x ; near 1']);
  assert.deepEqual(out, ['x = 1.41421356237', 'x = 0.739085133215']);
});

test(':solve in lists every root of an interval', () => {
  const { out } = repl([':solve x^2 = 4 ; in -5 5', ':solve x^3 - 6*x^2 + 11*x - 6 ; in 0 4']);
  assert.deepEqual(out, ['x = -2', 'x = 2', 'x = 1', 'x = 2', 'x = 3']);
});

test(':solve in says so when there are no roots', () => {
  const { out } = repl([':solve x^2 + 1 ; in -5 5', ':solve 1/x ; in -1 1']);
  assert.deepEqual(out, ['no roots in [-5, 5]', 'no roots in [-1, 1]']);
});

test(':solve sees the REPL\'s variables', () => {
  const { out } = repl(['a = 3', ':solve a*x = 6 ; near 1', 'b = 4', ':solve x^2 = b ; in 0 5']);
  assert.deepEqual(out, ['a = 3', 'x = 2', 'b = 4', 'x = 2']);
});

test(':solve sees the REPL\'s functions (differentiation cannot, so "near" refuses them)', () => {
  const { out, err } = repl(['f(x) = x^2 - 2', ':solve f(x) = 0 ; in 0 2', ':solve f(x) = 0 ; near 1']);
  assert.deepEqual(out, ['defined f(x)', 'x = 1.41421356237']);
  assert.deepEqual(err, ['error: Cannot differentiate a call to "f"']);
});

test(':solve can use another variable name', () => {
  const { out } = repl([':solve t^2 = 9 ; near 1 ; wrt t', ':solve t^2 = 9 ; in 0 5 ; wrt t']);
  assert.deepEqual(out, ['t = 3', 't = 3']);
});

test(':solve clause errors', () => {
  const { out, err } = repl([
    ':solve x', ':solve x ; near 1 ; in 0 1', ':solve x ; near abc', ':solve x ; in 1', ':solve x ; near 1 ; near 2',
    ':solve x ; size 3 3', ':solve x^2 + 1 ; near 0',
  ]);
  assert.deepEqual(out, []);
  assert.deepEqual(err, [
    'error: Expected "near <guess>" or "in <from> <to>"',
    'error: Use either "near" or "in", not both',
    'error: Expected a number but got "abc"',
    'error: Clause "in" expects 2 values but got 1',
    'error: Clause "near" is given twice',
    'error: Unknown clause "size" for :solve (accepted: near, in, wrt)',
    'error: The derivative is zero at x = 0',
  ]);
});

// ------------------------------------------------------------------ :table

test(':table defaults to -10 .. 10 in 10 steps', () => {
  const { out } = repl([':table x^2']);
  assert.equal(out.length, 13);
  assert.equal(out[0], '  x | x ^ 2');
  assert.equal(out[2], '-10 |   100');
  assert.equal(out.at(-1), ' 10 |   100');
});

test(':table takes in, steps and wrt', () => {
  assert.deepEqual(repl([':table x^2 ; in 0 2 ; steps 2']).out, ['x | x ^ 2', '--+------', '0 |     0', '1 |     1', '2 |     4']);
  assert.deepEqual(repl([':table 2*t ; in 0 1 ; steps 1 ; wrt t']).out, ['t | 2 * t', '--+------', '0 |     0', '1 |     2']);
});

test(':table sees the REPL\'s variables and functions', () => {
  const { out } = repl(['k = 2', 'g(x) = x+1', ':table k*x ; in 0 2 ; steps 2', ':table g(x) ; in 0 1 ; steps 1']);
  assert.deepEqual(out.slice(2), [
    'x | k * x', '--+------', '0 |     0', '1 |     2', '2 |     4',
    'x | g(x)', '--+-----', '0 |    1', '1 |    2',
  ]);
});

// ------------------------------------------------------------------- :plot

test(':plot draws on a grid of the requested size and y range', () => {
  assert.deepEqual(repl([':plot x ; in -2 2 ; size 5 5 ; y -2 2']).out, SMALL_PLOT);
});

test(':plot defaults to a 60 x 20 grid over -10 .. 10', () => {
  const { out } = repl([':plot x^2']);
  assert.equal(out.length, 21);
  assert.match(out.at(-1), /^x: -10 \.\. 10 {3}y: 0\.\d+ \.\. 100$/); // 60 columns never hit x = 0 exactly
  assert.ok(out.slice(0, -1).every((row) => row.length <= 60));
});

test(':plot errors: nothing to draw, bad sizes, bad ranges', () => {
  const { out, err } = repl([':plot 1/(x-x) ; in 0 1', ':plot x ; size 1 5', ':plot x ; in 3 3', ':plot x ; y 2 1']);
  assert.deepEqual(out, []);
  assert.deepEqual(err, [
    'error: No finite values to plot',
    'error: Expected "width" to be an integer from 2 to 1000',
    'error: Expected "from" to be less than "to"',
    'error: Expected "yMin" to be less than "yMax"',
  ]);
});

// -------------------------------------------------------------- other REPL

test('exact mode: tools use the exact variables as numbers and :d stays symbolic', () => {
  const { out } = repl(['a = 1/2', ':solve a*x = 1 ; near 1', ':d x^2', ':table a*x ; in 0 1 ; steps 1'], ['--exact']);
  assert.deepEqual(out, ['a = 1/2', 'x = 2', '2 * x', 'x | a * x', '--+------', '0 |     0', '1 |   0.5']);
});

test(':help lists the analysis commands', () => {
  const text = repl([':help']).out.join('\n');
  for (const word of [':fmt', ':d ', ':solve', ':table', ':plot', 'wrt', 'near']) {
    assert.ok(text.includes(word), `help should mention ${word}`);
  }
});

test('analysis commands are not recorded in the history and leave ans alone', () => {
  const { out } = repl(['1 + 1', ':d x^2', ':fmt 1+2', ':history', 'ans']);
  assert.deepEqual(out, ['2', '2 * x', '1 + 2', '1: 1 + 1', '2']);
});

test('a failing analysis command does not end the session', () => {
  const { status, out, err } = repl([':solve', ':plot', '3 * 3', ':bogus']);
  assert.equal(status, 0);
  assert.deepEqual(out, ['9']);
  assert.equal(err.length, 3);
});

// ----------------------------------------- funcs option in the library

test('library: sample, table and plot accept user-defined functions', () => {
  const funcs = { double: { params: ['n'], body: parse('n*2') } };
  assert.deepEqual(sample('double(x)', { from: 0, to: 2, steps: 2, funcs }).map((p) => p.y), [0, 2, 4]);
  assert.equal(table('double(x)', { from: 0, to: 1, steps: 1, funcs }).split('\n')[3], '1 |         2');
  assert.match(plot('double(x)', { from: 0, to: 1, width: 3, height: 3, funcs }), /y: 0 \.\. 2$/);
  assert.deepEqual(sample('double(x)', { from: 0, to: 1, steps: 1 }).map((p) => p.y), [null, null]); // undefined without funcs
});

test('library: bisect and findRoots accept user-defined functions', () => {
  const funcs = { sq: { params: ['n'], body: parse('n^2') } };
  assert.ok(Math.abs(bisect('sq(x) - 2', { from: 0, to: 2, funcs }) - Math.SQRT2) < 1e-9);
  const roots = findRoots('sq(x) = 4', { from: -5, to: 5, funcs });
  assert.deepEqual(roots.map(Math.round), [-2, 2]);
});

test('library: newton uses funcs for parts that do not depend on the variable', () => {
  const funcs = { three: { params: [], body: parse('3') } };
  assert.ok(Math.abs(newton('x^2 = three()', { guess: 1, funcs }) - Math.sqrt(3)) < 1e-9);
  assert.throws(() => newton('three(x) = 1', { guess: 1, funcs }), /Cannot differentiate a call to "three"/);
});

test('library: funcs must be an object', () => {
  assert.throws(() => sample('x', { from: 0, to: 1, funcs: null }), TypeError);
  assert.throws(() => plot('x', { from: 0, to: 1, funcs: 'f' }), TypeError);
  assert.throws(() => bisect('x', { from: -1, to: 1, funcs: null }), TypeError);
  assert.throws(() => newton('x', { guess: 1, funcs: 5 }), TypeError);
});

// -------------------------------------------------------- :int and :taylor

test(':int integrates over an interval', () => {
  const { out } = repl([':int x^2 ; in 0 3', ':int sin(x) ; in 0 3.141592653589793', ':int x ; in 3 0']);
  assert.deepEqual(out, ['9', '2', '-4.5']);
});

test(':int sees the REPL\'s variables and functions and accepts wrt', () => {
  const { out } = repl(['a = 2', ':int a*t ; in 0 2 ; wrt t', 'f(x) = x^2', ':int f(x) ; in 0 3']);
  assert.deepEqual(out, ['a = 2', '4', 'defined f(x)', '9']);
});

test(':int errors: missing interval, bad clauses and undefined points', () => {
  const { out, err } = repl([':int x', ':int x ; in 1', ':int x ; near 1', ':int 1/x ; in -1 1', ':int x ; in 0 1']);
  assert.deepEqual(out, ['0.5']);
  assert.deepEqual(err, [
    'error: Expected "in <from> <to>"',
    'error: Clause "in" expects 2 values but got 1',
    'error: Unknown clause "near" for :int (accepted: in, wrt)',
    'error: Division by zero (at x = 0)',
  ]);
});

test(':taylor prints exact polynomials, with order and at clauses', () => {
  const { out } = repl([':taylor sin(x)', ':taylor cos(x) ; order 4', ':taylor x^2 ; at 1 ; order 3', ':taylor 5 ; order 2']);
  assert.deepEqual(out, ['x - x ^ 3 / 6 + x ^ 5 / 120', '1 - x ^ 2 / 2 + x ^ 4 / 24', '1 + 2 * (x - 1) + (x - 1) ^ 2', '5']);
});

test(':taylor float, variables, other variable names and exact mode', () => {
  assert.deepEqual(repl([':taylor sin(x) ; at 1 ; order 2 ; float']).out, [
    '0.841470984808 + 0.540302305868 * (x - 1) - 0.420735492404 * (x - 1) ^ 2',
  ]);
  assert.deepEqual(repl(['k = 3', ':taylor k*t^2 ; order 2 ; wrt t']).out, ['k = 3', '3 * t ^ 2']);
  assert.deepEqual(repl(['a = 1/2', ':taylor a*x^2 ; order 2'], ['--exact']).out, ['a = 1/2', 'x ^ 2 / 2']);
});

test(':taylor errors', () => {
  const { out, err } = repl([':taylor sin(x) ; at 1', ':taylor x ; order 99', ':taylor x ; float 1', ':taylor x^x', ':taylor x ; order 2']);
  assert.deepEqual(out, ['x']);
  assert.deepEqual(err, [
    'error: "sin(1)" has no exact rational value',
    'error: Expected "order" to be an integer from 0 to 20',
    'error: Clause "float" expects 0 values but got 1',
    'error: Cannot differentiate "x ^ x" with respect to "x": the exponent depends on "x" (ln is not available)',
  ]);
});

test(':help lists :int and :taylor, and they stay out of the history', () => {
  const text = repl([':help']).out.join('\n');
  assert.ok(text.includes(':int') && text.includes(':taylor') && text.includes('float'));
  assert.deepEqual(repl(['1 + 1', ':int x ; in 0 1', ':taylor x', ':history']).out, ['2', '0.5', 'x', '1: 1 + 1']);
});

// ---------------------------------------------------------------- :convert

test(':convert prints exact values, written out when they terminate', () => {
  const { out, err } = repl([
    ':convert 5 km to m', ':convert 1 mile to km', ':convert 60 mph to km/h', ':convert 1 atm to kPa', ':convert 1/3 h to min',
  ]);
  assert.deepEqual(out, ['5000 m', '1.609344 km', '96.56064 km/h', '101.325 kPa', '20 min']);
  assert.deepEqual(err, []);
});

test(':convert handles temperatures, compound units and non-terminating results', () => {
  const { out } = repl([
    ':convert 100 C to F', ':convert -40 F to C', ':convert 0 C to K', ':convert 5 km/h to m/s', ':convert 1 min to h', ':convert 1 N*m to J',
  ]);
  assert.deepEqual(out, ['212 F', '-40 C', '273.15 K', '25/18 ≈ 1.38888888889 m/s', '1/60 ≈ 0.0166666666667 h', '1 J']);
});

test(':convert errors: bad syntax, unknown units and incompatible dimensions', () => {
  const { out, err } = repl([':convert 5', ':convert 3 xyz to m', ':convert 5 m to s', ':convert m to cm', ':convert 5 C/s to K', ':convert 5 m to m']);
  assert.deepEqual(out, ['5 m']);
  assert.deepEqual(err, [
    'error: Expected "<value> <unit> to <unit>"',
    'error: Unknown unit "xyz"',
    'error: Cannot convert 5 m to s: dimensions m and s differ',
    'error: Expected a number at the start of "m"',
    'error: Temperature scales C and F cannot be combined with other units: "C/s"',
  ]);
});

test(':convert takes no clauses, is listed in :help and stays out of the history', () => {
  assert.deepEqual(repl([':convert 1 m to cm ; wrt x']).err, ['error: Unknown clause "wrt" for :convert (accepted: none)']);
  assert.ok(repl([':help']).out.join('\n').includes(':convert'));
  assert.deepEqual(repl(['2 + 2', ':convert 1 km to m', ':history', 'ans']).out, ['4', '1000 m', '1: 2 + 2', '4']);
});

// -------------------------------------------- :factor, :prime, :gcd and :lcm

test(':factor prints the prime factorization of integers of any size', () => {
  const { out, err } = repl([
    ':factor 360', ':factor 97', ':factor 1', ':factor 1000000007 ', ':factor 1267650600228229401496703205376', ':factor +12',
  ]);
  assert.deepEqual(out, [
    '360 = 2^3 * 3^2 * 5', '97 = 97 (prime)', '1 = 1', '1000000007 = 1000000007 (prime)',
    '1267650600228229401496703205376 = 2^100', '12 = 2^2 * 3',
  ]);
  assert.deepEqual(err, []);
});

test(':prime tests primality and names the next prime', () => {
  const { out } = repl([':prime 97', ':prime 100', ':prime 1', ':prime -7', ':prime 2305843009213693951', ':prime 2305843009213693953']);
  assert.deepEqual(out, [
    '97 is prime', '100 is not prime; the next prime is 101', '1 is not prime; the next prime is 2',
    '-7 is not prime; the next prime is 2', '2305843009213693951 is prime',
    '2305843009213693953 is not prime; the next prime is 2305843009213693967',
  ]);
});

test(':gcd and :lcm take two or more integers', () => {
  const { out } = repl([':gcd 12 18', ':gcd 12 18 27', ':lcm 4 6', ':lcm 4 6 10', ':gcd 0 5', ':gcd 123456789012345678901234567890 987654321098765432109876543210', ':lcm 0 5']);
  assert.deepEqual(out, ['6', '3', '12', '60', '5', '9000000000900000000090', '0']);
});

test('number theory command errors; commands stay out of the history and take no clauses', () => {
  const { out, err } = repl([':gcd 5', ':lcm', ':factor', ':factor 1 2', ':factor 0', ':factor -12', ':factor 1.5', ':prime abc', ':gcd 4 x', ':factor 12 ; wrt x']);
  assert.deepEqual(out, []);
  assert.deepEqual(err, [
    'error: Expected at least two integers',
    'error: Expected at least two integers',
    'error: Expected exactly one integer',
    'error: Expected exactly one integer',
    'error: Expected a positive integer to factorize',
    'error: Expected a positive integer to factorize',
    'error: Expected "n" to be an integer (BigInt, safe integer or digit string)',
    'error: Expected "n" to be an integer (BigInt, safe integer or digit string)',
    'error: Expected value to be an integer (BigInt, safe integer or digit string)',
    'error: Unknown clause "wrt" for :factor (accepted: none)',
  ]);
  assert.ok(repl([':help']).out.join('\n').includes(':factor'));
  assert.deepEqual(repl(['3 + 4', ':factor 12', ':gcd 4 6', ':history', 'ans']).out, ['7', '12 = 2^2 * 3', '2', '1: 3 + 4', '7']);
});
