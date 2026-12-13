import test from 'node:test';
import assert from 'node:assert/strict';
import { Interval, enclosure, refineRoot, isolateRoots, calc, parse, evaluate, CalcError, Fraction } from './calc.mjs';

const I = (lo, hi) => new Interval(lo, hi);
const str = (x) => String(x);
const F = (v) => Fraction.from(v);

function rng(seed) {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
}
const randomInterval = (next) => {
  const a = Math.floor(next() * 21) - 10;
  const b = Math.floor(next() * 21) - 10;
  const denominator = Math.floor(next() * 3) + 1;
  return I(`${Math.min(a, b)}/${denominator}`, `${Math.max(a, b)}/${denominator}`);
};
const pointIn = (interval, next) => interval.lo.add(interval.width().mul(F(`${Math.floor(next() * 101)}/100`)));

test('construction, from, parse and basic accessors', () => {
  assert.equal(str(I(1, 2)), '[1, 2]');
  assert.equal(str(new Interval(3)), '[3, 3]');
  assert.equal(str(Interval.from(5)), '[5, 5]');
  assert.equal(str(Interval.from([1, '3/2'])), '[1, 3/2]');
  assert.equal(str(Interval.from('[0.5, 2]')), '[1/2, 2]');
  assert.equal(str(Interval.parse('2.5')), '[5/2, 5/2]');
  const i = I(1, 4);
  assert.equal(str(i.width()), '3');
  assert.equal(str(i.midpoint()), '5/2');
  assert.equal(i.isPoint(), false);
  assert.equal(Interval.from(2).isPoint(), true);
  assert.equal(Interval.from(i), i);
  assert.throws(() => { i.lo = F(0); }, TypeError);
});

test('construction and parsing errors', () => {
  assert.throws(() => I(2, 1), /Invalid interval/);
  assert.throws(() => Interval.from([1]), TypeError);
  assert.throws(() => Interval.parse(5), TypeError);
  assert.throws(() => Interval.parse('[1, abc]'), SyntaxError);
  assert.throws(() => Interval.parse('[1; 2]'), SyntaxError);
  assert.throws(() => I('x', 1), SyntaxError);
});

test('contains, overlaps, intersect and hull', () => {
  const a = I(0, 5);
  assert.equal(a.contains(0), true);
  assert.equal(a.contains('5'), true);
  assert.equal(a.contains(5.1), false);
  assert.equal(a.contains(I(1, 2)), true);
  assert.equal(a.contains(I(4, 6)), false);
  assert.equal(a.overlaps([5, 9]), true);
  assert.equal(a.overlaps([6, 9]), false);
  assert.equal(str(a.intersect([3, 9])), '[3, 5]');
  assert.equal(a.intersect([6, 9]), null);
  assert.equal(str(a.intersect([5, 9])), '[5, 5]');
  assert.equal(str(a.hull([8, 9])), '[0, 9]');
  assert.equal(a.equals([0, 5]), true);
});

test('add, sub and neg', () => {
  assert.equal(str(I(1, 2).add(I(10, 20))), '[11, 22]');
  assert.equal(str(I(1, 2).sub(I(10, 20))), '[-19, -8]');
  assert.equal(str(I(1, 2).neg()), '[-2, -1]');
  assert.equal(str(I(1, 2).add(3)), '[4, 5]');
  assert.equal(str(I(1, 2).sub(I(1, 2))), '[-1, 1]'); // the dependency problem: x - x is not [0, 0]
});

test('mul handles every sign combination', () => {
  assert.equal(str(I(1, 2).mul(I(3, 4))), '[3, 8]');
  assert.equal(str(I(-2, 3).mul(I(4, 5))), '[-10, 15]');
  assert.equal(str(I(-2, -1).mul(I(-4, -3))), '[3, 8]');
  assert.equal(str(I(-2, 3).mul(I(-5, 4))), '[-15, 12]');
  assert.equal(str(I(0, 0).mul(I(-5, 4))), '[0, 0]');
  assert.equal(str(I('1/2', 1).mul(I(2, 4))), '[1, 4]');
});

test('div and inverse are exact and refuse intervals containing zero', () => {
  assert.equal(str(I(2, 4).div(I(1, 2))), '[1, 4]');
  assert.equal(str(I(1, 1).div(I(-4, -2))), '[-1/2, -1/4]');
  assert.equal(str(I(3, 3).inverse()), '[1/3, 1/3]');
  assert.throws(() => I(1, 2).div(I(-1, 1)), /containing zero/);
  assert.throws(() => I(1, 2).div(0), RangeError);
  assert.throws(() => I(0, 1).inverse(), RangeError);
});

test('pow: odd, even (including intervals straddling zero), zero and negative exponents', () => {
  assert.equal(str(I(-2, 3).pow(2)), '[0, 9]');
  assert.equal(str(I(-2, 3).pow(3)), '[-8, 27]');
  assert.equal(str(I(-3, -1).pow(2)), '[1, 9]');
  assert.equal(str(I(2, 3).pow(2)), '[4, 9]');
  assert.equal(str(I(-5, 2).pow(2)), '[0, 25]');
  assert.equal(str(I(-5, 2).pow(0)), '[1, 1]');
  assert.equal(str(I(2, 3).pow(-2)), '[1/9, 1/4]');
  assert.throws(() => I(-1, 1).pow(-1), RangeError);
  assert.throws(() => I(1, 2).pow(1.5), TypeError);
  assert.throws(() => I(1, 2).pow(1001), RangeError);
});

test('abs', () => {
  assert.equal(str(I(2, 3).abs()), '[2, 3]');
  assert.equal(str(I(-3, -2).abs()), '[2, 3]');
  assert.equal(str(I(-3, 2).abs()), '[0, 3]');
  assert.equal(str(I(-2, 3).abs()), '[0, 3]');
});

test('sqrt: exact for rational roots, outward-rounded decimals otherwise', () => {
  assert.equal(str(I(4, 9).sqrt()), '[2, 3]');
  assert.equal(str(I('1/4', '9/16').sqrt()), '[1/2, 3/4]');
  assert.equal(str(I(0, 0).sqrt()), '[0, 0]');
  const two = I(2, 2).sqrt(6);
  assert.equal(str(two), '[1414213/1000000, 707107/500000]'); // 1.414213 <= sqrt(2) <= 1.414214
});

test('sqrt encloses the true root, never rounding inward, and validates its input', () => {
  for (const [lo, hi] of [[2, 3], [5, 7], ['1/3', '2/3'], [10, 1000]]) {
    for (const digits of [0, 3, 10]) {
      const root = I(lo, hi).sqrt(digits);
      assert.ok(root.lo.mul(root.lo).compare(F(lo)) <= 0, `${lo} lower`);
      assert.ok(root.hi.mul(root.hi).compare(F(hi)) >= 0, `${hi} upper`);
    }
  }
  assert.throws(() => I(-1, 4).sqrt(), /negative values/);
  assert.throws(() => I(1, 4).sqrt(-1), RangeError);
  assert.throws(() => I(1, 4).sqrt(1.5), RangeError);
});

test('property: every interval operation contains the operation applied to points inside', () => {
  const next = rng(1234);
  for (let k = 0; k < 150; k++) {
    const a = randomInterval(next);
    const b = randomInterval(next);
    const x = pointIn(a, next);
    const y = pointIn(b, next);
    assert.ok(a.add(b).contains(x.add(y)));
    assert.ok(a.sub(b).contains(x.sub(y)));
    assert.ok(a.mul(b).contains(x.mul(y)));
    assert.ok(a.neg().contains(x.neg()));
    assert.ok(a.abs().contains(x.abs()));
    for (const n of [0, 1, 2, 3, 4]) assert.ok(a.pow(n).contains(x.pow(n)), `${a}^${n}`);
    if (!b.contains(0)) assert.ok(a.div(b).contains(x.div(y)));
  }
});

test('enclosure evaluates expressions over intervals', () => {
  assert.equal(str(enclosure('x + 1', { x: [1, 2] })), '[2, 3]');
  assert.equal(str(enclosure('x * y', { x: [1, 2], y: [-1, 3] })), '[-2, 6]');
  assert.equal(str(enclosure('x^2 - 2*x', { x: [0, 3] })), '[-6, 9]');
  assert.equal(str(enclosure('1 / x', { x: [2, 4] })), '[1/4, 1/2]');
  assert.equal(str(enclosure('-x^2', { x: [-2, 1] })), '[-4, 0]');
  assert.equal(str(enclosure('0.1 + 0.2')), '[3/10, 3/10]');
  assert.equal(str(enclosure('sqrt(x) + max(x, 1)', { x: [4, 9] })), '[6, 12]');
  assert.equal(str(enclosure('min(x, y, 5)', { x: [1, 8], y: [2, 3] })), '[1, 3]');
  assert.equal(str(enclosure(parse('x * x'), { x: 3 })), '[9, 9]');
});

test('enclosure shows the dependency problem, and a tighter form of the same function', () => {
  assert.equal(str(enclosure('x - x', { x: [0, 1] })), '[-1, 1]');
  assert.equal(str(enclosure('x^2 - 2*x', { x: [0, 3] })), '[-6, 9]');
  // (x - 1)^2 - 1 is the same function with a single use of x: the exact range [-1, 3].
  assert.equal(str(enclosure('(x - 1)^2 - 1', { x: [0, 3] })), '[-1, 3]');
});

test('y^2 is tighter than y*y over an interval straddling zero', () => {
  assert.equal(str(enclosure('y^2', { y: [-2, 3] })), '[0, 9]');
  assert.equal(str(enclosure('y*y', { y: [-2, 3] })), '[-6, 9]');
});

test('enclosure errors are CalcErrors', () => {
  assert.throws(() => enclosure('x + y', { x: 1 }), (e) => e instanceof CalcError && /Undefined variable "y"/.test(e.message));
  assert.throws(() => enclosure('1 / x', { x: [-1, 1] }), (e) => e instanceof CalcError && /containing zero/.test(e.message));
  assert.throws(() => enclosure('x ^ y', { x: 2, y: [1, 2] }), /constant integer/);
  assert.throws(() => enclosure('x ^ 0.5', { x: 2 }), /constant integer/);
  assert.throws(() => enclosure('sin(x)', { x: 1 }), /only sqrt, min and max/);
  assert.throws(() => enclosure('sqrt(x)', { x: [-1, 4] }), CalcError);
  assert.throws(() => enclosure('x', 5), TypeError);
});

test('property: the enclosure of a random polynomial expression contains its exact value at points inside', () => {
  const next = rng(99);
  const expressions = ['x^2 - 3*x + 1', 'x*y - y^2', '(x + y)^3 - x', 'x / (y^2 + 1) + y', '2*x^3 - x*y + 7'];
  for (let k = 0; k < 120; k++) {
    const x = randomInterval(next);
    const y = randomInterval(next);
    const px = pointIn(x, next);
    const py = pointIn(y, next);
    for (const source of expressions) {
      const exact = evaluate(parse(source), { x: px, y: py }, {}, { exact: true });
      assert.ok(enclosure(source, { x, y }).contains(exact), `${source} at ${px}, ${py} in ${x}, ${y}`);
    }
  }
});

test('refineRoot brackets sqrt(2) with an exact certificate', () => {
  const root = refineRoot('x^2 - 2', 'x', [1, 2]);
  assert.ok(root.width().compare('1/1000000000') <= 0);
  assert.ok(root.lo.mul(root.lo).compare(2) <= 0 && root.hi.mul(root.hi).compare(2) >= 0);
  const coarse = refineRoot('x^2 - 2', 'x', [1, 2], { tolerance: '1/100' });
  assert.ok(coarse.width().compare('1/100') <= 0);
  assert.ok(coarse.lo.toNumber() <= Math.SQRT2 && Math.SQRT2 <= coarse.hi.toNumber());
});

test('refineRoot returns a point for an exact root and handles other variables and expressions', () => {
  assert.equal(str(refineRoot('x^2 - 4', 'x', [0, 8])), '[2, 2]'); // bisection tries 4, then 2: an exact hit
  assert.equal(str(refineRoot('x - 3', 'x', [3, 10])), '[3, 3]');
  assert.equal(str(refineRoot('x - 3', 'x', [0, 3])), '[3, 3]');
  const cube = refineRoot('t^3 + t - 1', 't', [0, 1], { tolerance: '1/1000000' });
  assert.ok(cube.contains(0.6823278038280193) || Math.abs(cube.midpoint().toNumber() - 0.6823278038280193) < 1e-6);
  const withParam = refineRoot('x^2 - c', 'x', [0, 6], { vars: { c: 9 } });
  assert.equal(str(withParam), '[3, 3]'); // the first midpoint is the root
  const off = refineRoot('x^2 - 4', 'x', [0, 5]); // 2 is not a dyadic fraction of [0, 5], so an interval remains
  assert.ok(off.contains(2) && off.width().compare('1/1000000000') <= 0);
});

test('refineRoot requires a sign change and validates its arguments', () => {
  assert.throws(() => refineRoot('x^2 + 1', 'x', [-1, 1]), /same sign at both ends/);
  assert.throws(() => refineRoot('x^2 - 2', 'x', [1, 2], { tolerance: 0 }), RangeError);
  assert.throws(() => refineRoot('x^2 - 2', 5, [1, 2]), TypeError);
  assert.throws(() => refineRoot('x^2 - 2', 'x', [2, 1]), RangeError);
});

test('isolateRoots finds an interval around every root and none when there are none', () => {
  const found = isolateRoots('x^2 - 2', 'x', [-3, 3], { depth: 12 });
  assert.equal(found.length, 2);
  assert.ok(found[0].contains(-Math.SQRT2) && found[1].contains(Math.SQRT2));
  assert.ok(found.every((cell) => cell.width().compare('1/100') < 0));
  assert.deepEqual(isolateRoots('x^2 + 1', 'x', [-3, 3]), []);
  assert.deepEqual(isolateRoots('x - 10', 'x', [0, 5]), []);
});

test('isolateRoots on a cubic with three roots, a double root and parameters', () => {
  const three = isolateRoots('(x - 1) * (x - 2) * (x - 3)', 'x', [0, 4], { depth: 10 });
  for (const r of [1, 2, 3]) assert.ok(three.some((cell) => cell.contains(r)), `root ${r}`);
  const double = isolateRoots('(x - 1)^2', 'x', [0, 2], { depth: 10 });
  assert.equal(double.length, 1);
  assert.ok(double[0].contains(1));
  const withParam = isolateRoots('x^2 - c', 'x', [0, 5], { vars: { c: 4 }, depth: 10 });
  assert.ok(withParam.some((cell) => cell.contains(2)));
});

test('isolateRoots validates depth and limits the work', () => {
  assert.throws(() => isolateRoots('x', 'x', [0, 1], { depth: -1 }), RangeError);
  assert.throws(() => isolateRoots('x', 'x', [0, 1], { depth: 61 }), RangeError);
  assert.throws(() => isolateRoots('x - x', 'x', [0, 1], { depth: 40 }), /Too many subintervals/); // enclosure never excludes 0
});

test('interval results agree with the float evaluator on point intervals', () => {
  const next = rng(7);
  for (let k = 0; k < 30; k++) {
    const x = Math.floor(next() * 20) - 10;
    const result = enclosure('x^3 - 4*x + 2', { x });
    assert.ok(result.isPoint());
    assert.equal(result.lo.toNumber(), calc('x^3 - 4*x + 2', { x }));
  }
});
