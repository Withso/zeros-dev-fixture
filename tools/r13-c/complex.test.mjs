import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Complex, evaluateComplex, calculateComplex, parse, Fraction, CalcEvalError } from './calc.mjs';

const C = (text) => Complex.parse(text);
const str = (z) => z.toString();
const calc = (src, vars, fns) => str(calculateComplex(src, vars, fns));

function randomComplex(count, seed) {
  let state = seed;
  const next = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
  const choices = [-3, -2, -1, 0, 1, 2, 3, '1/2', '-2/3'];
  const pick = () => choices[Math.floor(next() * choices.length)];
  return Array.from({ length: count }, () => new Complex(pick(), pick()));
}

// --------------------------------------------------------------- construction

test('constructor, parts and Complex.from', () => {
  const z = new Complex(3, -4);
  assert.equal(z.re.toString(), '3');
  assert.equal(z.im.toString(), '-4');
  assert.equal(str(new Complex()), '0');
  assert.equal(str(new Complex('1/2')), '1/2');
  assert.equal(str(Complex.from(5)), '5');
  assert.equal(str(Complex.from(7n)), '7');
  assert.equal(str(Complex.from(new Fraction(1n, 3n))), '1/3');
  assert.equal(Complex.from(z), z);
  assert.equal(str(Complex.I), 'i');
  assert.ok(Object.isFrozen(z));
});

test('Complex.parse reads the supported spellings', () => {
  assert.equal(str(C('3+4i')), '3 + 4*i');
  assert.equal(str(C(' 3 + 4 * i ')), '3 + 4*i');
  assert.equal(str(C('-i')), '-i');
  assert.equal(str(C('2*i')), '2*i');
  assert.equal(str(C('i')), 'i');
  assert.equal(str(C('1/2-3/4*i')), '1/2 - 3/4*i');
  assert.equal(str(C('0.5+1.5i')), '1/2 + 3/2*i');
  assert.equal(str(C('2-3i+1+i')), '3 - 2*i'); // like terms are combined
  assert.equal(str(C('4')), '4');
  assert.equal(str(Complex.from('1+i')), '1 + i');
});

test('Complex.parse rejects malformed text', () => {
  for (const bad of ['', '  ', 'abc', '3+', '3 4', '1+2', 'i*3', '*i', '2**i', '3+*i', '3i4', '--i', '1+i)']) {
    if (bad === '1+2') continue; // two real terms are fine
    assert.throws(() => C(bad), SyntaxError, `should reject "${bad}"`);
  }
  assert.equal(str(C('1+2')), '3');
  assert.throws(() => C('1/0'), RangeError);
  assert.throws(() => Complex.parse(5), TypeError);
});

test('toString uses calculator syntax and round-trips through parse', () => {
  const cases = [
    [new Complex(0, 0), '0'],
    [new Complex(1, 0), '1'],
    [new Complex(0, 1), 'i'],
    [new Complex(0, -1), '-i'],
    [new Complex(0, 3), '3*i'],
    [new Complex(-2, 1), '-2 + i'],
    [new Complex(-2, -1), '-2 - i'],
    [new Complex('1/2', '-1/2'), '1/2 - 1/2*i'],
  ];
  for (const [z, text] of cases) {
    assert.equal(str(z), text);
    assert.ok(C(text).equals(z), text);
  }
  assert.equal(JSON.stringify({ z: new Complex(1, 2) }), '{"z":"1 + 2*i"}');
});

// ------------------------------------------------------------------ arithmetic

test('add, sub and neg work part by part', () => {
  assert.equal(str(C('1+2i').add('3-5i')), '4 - 3*i');
  assert.equal(str(C('1+2i').sub('1+2i')), '0');
  assert.equal(str(C('1+2i').sub(3)), '-2 + 2*i');
  assert.equal(str(C('1+2i').neg()), '-1 - 2*i');
  assert.equal(str(C('1/2').add('1/3')), '5/6');
});

test('mul follows (a+bi)(c+di) = (ac-bd) + (ad+bc)i', () => {
  assert.equal(str(C('1+2i').mul('3-i')), '5 + 5*i');
  assert.equal(str(Complex.I.mul(Complex.I)), '-1');
  assert.equal(str(C('3+4i').mul('3-4i')), '25');
  assert.equal(str(C('1/2+i').mul(2)), '1 + 2*i');
});

test('div is exact and rationalises the denominator', () => {
  assert.equal(str(C('1+2i').div('3-i')), '1/10 + 7/10*i');
  assert.equal(str(Complex.from(1).div(Complex.I)), '-i');
  assert.equal(str(C('5+5i').div('3-i')), '1 + 2*i');
  assert.throws(() => C('1+i').div(0), { name: 'RangeError', message: 'Division by zero' });
});

test('conj, norm, isReal, abs and arg', () => {
  const z = C('3+4i');
  assert.equal(str(z.conj()), '3 - 4*i');
  assert.equal(z.norm().toString(), '25');
  assert.equal(z.abs(), 5);
  assert.ok(C('7').isReal);
  assert.ok(!z.isReal);
  assert.ok(Math.abs(Complex.I.arg() - Math.PI / 2) < 1e-15);
  assert.ok(Math.abs(C('-1').arg() - Math.PI) < 1e-15);
  assert.equal(new Complex(0).arg(), 0);
});

test('equals compares both parts and accepts other inputs', () => {
  assert.ok(C('2/4+i').equals('1/2+i'));
  assert.ok(new Complex(3).equals(3));
  assert.ok(!C('1+i').equals('1-i'));
  assert.ok(!C('1+i').equals(1));
});

test('pow handles zero, positive, negative and huge exponents', () => {
  assert.equal(str(C('1+i').pow(8)), '16');
  assert.equal(str(C('1+i').pow(2)), '2*i');
  assert.equal(str(C('1+i').pow(0)), '1');
  assert.equal(str(C('1+i').pow(-1)), '1/2 - 1/2*i');
  assert.equal(str(C('1+i').pow(-2)), '-1/2*i');
  assert.equal(str(Complex.I.pow(1000000000001n)), 'i');
  assert.equal(str(C('0').pow(0)), '1');
  assert.equal(str(C('0').pow(5)), '0');
  assert.throws(() => C('0').pow(-1), RangeError);
  assert.throws(() => C('1+i').pow(0.5), TypeError);
  assert.throws(() => C('1+i').pow('2'), TypeError);
});

test('random values obey the field laws exactly', () => {
  const zs = randomComplex(40, 7);
  for (let k = 0; k + 2 < zs.length; k++) {
    const [a, b, c] = [zs[k], zs[k + 1], zs[k + 2]];
    assert.ok(a.mul(b).equals(b.mul(a)));
    assert.ok(a.add(b).add(c).equals(a.add(b.add(c))));
    assert.ok(a.mul(b.add(c)).equals(a.mul(b).add(a.mul(c))));
    assert.ok(a.sub(b).add(b).equals(a));
    assert.ok(a.mul(b).conj().equals(a.conj().mul(b.conj())));
    assert.ok(a.mul(b).norm().equals(a.norm().mul(b.norm())));
    if (b.norm().sign !== 0) assert.ok(a.div(b).mul(b).equals(a));
  }
});

// ------------------------------------------------------------------ evaluation

test('calculateComplex evaluates expressions with i', () => {
  assert.equal(calc('(1+2*i)*(3-i)'), '5 + 5*i');
  assert.equal(calc('i*i'), '-1');
  assert.equal(calc('i^2 + 1'), '0');
  assert.equal(calc('2*i + 3'), '3 + 2*i');
  assert.equal(calc('-i'), '-i');
  assert.equal(calc('1/(1+i)'), '1/2 - 1/2*i');
  assert.equal(calc('0.5 + 0.25*i'), '1/2 + 1/4*i');
  assert.equal(calc('(1+i)^8'), '16');
  assert.equal(calc('(1+i)^-1'), '1/2 - 1/2*i');
  assert.equal(calc('2^3^2'), '512');
});

test('sqrt is exact for Gaussian-rational roots and rejects the rest', () => {
  assert.equal(calc('sqrt(-4)'), '2*i');
  assert.equal(calc('sqrt(9)'), '3');
  assert.equal(calc('sqrt(1/4)'), '1/2');
  assert.equal(calc('sqrt(-1)'), 'i');
  assert.equal(calc('sqrt(3+4*i)'), '2 + i');
  assert.equal(calc('sqrt(3-4*i)'), '2 - i');
  assert.equal(calc('sqrt(2*i)'), '1 + i');
  assert.equal(calc('sqrt(-3+4*i)'), '1 + 2*i');
  assert.throws(() => calculateComplex('sqrt(2)'), { name: 'CalcEvalError', message: /sqrt\(2\) is not a Gaussian rational/ });
  assert.throws(() => calculateComplex('sqrt(1+i)'), CalcEvalError);
});

test('the quadratic formula gives complex roots', () => {
  assert.equal(calc('(-2 + sqrt(2^2 - 4*1*5)) / (2*1)'), '-1 + 2*i');
  assert.equal(calc('(-2 - sqrt(2^2 - 4*1*5)) / (2*1)'), '-1 - 2*i');
  assert.equal(calc('(-b + sqrt(b^2 - 4*a*c)) / (2*a)', { a: 1, b: 0, c: 1 }), 'i');
});

test('conj, re, im and norm are available', () => {
  assert.equal(calc('conj(3+4*i)'), '3 - 4*i');
  assert.equal(calc('re(3+4*i)'), '3');
  assert.equal(calc('im(3+4*i)'), '4');
  assert.equal(calc('norm(3+4*i)'), '25');
  assert.equal(calc('norm(1/2 + 1/2*i)'), '1/2');
});

test('user-defined functions work in complex mode', () => {
  const functions = new Map();
  evaluateComplex(parse('f(z) = z^2 + 1', { raw: true }), {}, functions);
  evaluateComplex(parse('g(a, b) = a*b + i', { raw: true }), {}, functions);
  assert.equal(calc('f(i)', {}, functions), '0');
  assert.equal(calc('f(1+i)', {}, functions), '1 + 2*i');
  assert.equal(calc('g(i, i)', {}, functions), '-1 + i');
});

test('variables accept Complex values, numbers and text, and can shadow i', () => {
  assert.equal(calc('z + 1', { z: C('1+i') }), '2 + i');
  assert.equal(calc('z * 2', { z: '1/2+i' }), '1 + 2*i');
  assert.equal(calc('x + y', { x: 3, y: 4n }), '7');
  assert.equal(calc('i + 1', { i: 5 }), '6');
  assert.throws(() => calculateComplex('z', { z: {} }), { name: 'CalcEvalError', message: /Variable "z" is not a complex number/ });
  assert.throws(() => calculateComplex('z', { z: 'banana' }), CalcEvalError);
  assert.throws(() => calculateComplex('w + 1'), /Undefined variable "w"/);
});

test('evaluation errors are reported with clear messages', () => {
  assert.throws(() => calculateComplex('1/0'), { name: 'CalcEvalError', message: 'Division by zero' });
  assert.throws(() => calculateComplex('1/(i-i)'), /Division by zero/);
  assert.throws(() => calculateComplex('0^-1'), /Division by zero/);
  assert.throws(() => calculateComplex('2^(1/2)'), /Exponent 1\/2 is not an integer/);
  assert.throws(() => calculateComplex('2^i'), /is not an integer/);
  assert.throws(() => calculateComplex('min(1, 2)'), /not ordered/);
  assert.throws(() => calculateComplex('max(i)'), /not ordered/);
  assert.throws(() => calculateComplex('sin(1)'), /no exact Gaussian rational value/);
  assert.equal(calc('sin(0)'), '0');
  assert.equal(calc('cos(0)'), '1');
  assert.throws(() => calculateComplex('conj(1, 2)'), CalcEvalError);
});

test('built-in complex functions cannot be redefined', () => {
  assert.throws(() => evaluateComplex(parse('conj(z) = z', { raw: true }), {}, new Map()), /Cannot redefine built-in function "conj"/);
  assert.throws(() => evaluateComplex(parse('sqrt(z) = z', { raw: true }), {}, new Map()), /Cannot redefine built-in function "sqrt"/);
});

test('huge results are refused instead of exhausting memory', () => {
  assert.throws(() => calculateComplex('(1+i)^100000000'), /too large for exact arithmetic/);
  assert.throws(() => calculateComplex('(3/5+4/5*i)^100000000'), /too large for exact arithmetic/);
  assert.equal(calc('i^1000000000000'), '1');
  assert.equal(calc('(3/5+4/5*i)^0'), '1');
});

// ----------------------------------------------------------------------- REPL

const REPL = fileURLToPath(new URL('./repl.mjs', import.meta.url));
const runRepl = (...input) => {
  const r = spawnSync(process.execPath, [REPL], { input: `${input.join('\n')}\n`, encoding: 'utf8', timeout: 10_000 });
  return { code: r.status, out: r.stdout.split('\n').filter(Boolean), err: r.stderr.split('\n').filter(Boolean) };
};

test('REPL :complex evaluates exact complex expressions', () => {
  const { code, out, err } = runRepl(
    ':complex (1+2*i)*(3-i)',
    ':complex sqrt(-4)',
    ':complex sqrt(3+4*i)',
    ':complex (-2 + sqrt(2^2 - 4*1*5))/2',
    ':complex f(z) = z^2 + 1',
    ':complex f(i)',
    ':complex (1+i)^-1',
    ':complex conj(3+4*i)',
  );
  assert.equal(code, 0);
  assert.deepEqual(err, []);
  assert.deepEqual(out, ['5 + 5*i', '2*i', '2 + i', '-1 + 2*i', 'defined f(z)', '0', '1/2 - 1/2*i', '3 - 4*i']);
});

test('REPL :complex reports usage problems and math errors', () => {
  const { code, out, err } = runRepl(':complex', ':complex 1/0', ':complex sqrt(2)', ':complex min(1, 2)', ':complex 2^(1/2)', ':complex conj(z) = z', ':complex 1 +');
  assert.equal(code, 0);
  assert.deepEqual(out, []);
  assert.equal(err.length, 7);
  assert.match(err[0], /usage: :complex <expression>/);
  assert.match(err[1], /Division by zero/);
  assert.match(err[2], /not a Gaussian rational/);
  assert.match(err[3], /not ordered/);
  assert.match(err[4], /not an integer/);
  assert.match(err[5], /Cannot redefine built-in function "conj"/);
  assert.match(err[6], /^error:/);
});
