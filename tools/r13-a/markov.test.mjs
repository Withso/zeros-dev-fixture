import test from 'node:test';
import assert from 'node:assert/strict';
import { MarkovChain, Fraction, Matrix } from './calc.mjs';
import { MAX_STATES } from './markov.mjs';

const str = (xs) => xs.map(String);
const F = (v) => Fraction.from(v);

const weather = () => new MarkovChain({ sunny: { sunny: '9/10', rainy: '1/10' }, rainy: { sunny: '1/2', rainy: '1/2' } });
// Gambler's ruin on 0..n with a fair coin: states 0 and n absorb.
const ruin = (n, p = '1/2') => {
  const q = F(1).sub(F(p));
  const rows = Array.from({ length: n + 1 }, (_, i) => {
    const row = new Array(n + 1).fill(0);
    if (i === 0 || i === n) row[i] = 1;
    else {
      row[i + 1] = F(p);
      row[i - 1] = q;
    }
    return row;
  });
  return new MarkovChain(rows);
};

function rng(seed) {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
}

// A random irreducible chain: every row gets weight on its successor (a cycle) plus random extras, normalized exactly.
function randomIrreducible(next, n) {
  const rows = Array.from({ length: n }, (_, i) => {
    const weights = Array.from({ length: n }, (__, j) => (j === (i + 1) % n ? 1 + Math.floor(next() * 3) : next() < 0.5 ? Math.floor(next() * 4) : 0));
    const total = weights.reduce((a, b) => a + b, 0);
    return weights.map((w) => new Fraction(BigInt(w), BigInt(total)));
  });
  return new MarkovChain(rows);
}

test('construction from an object of objects (omitted probabilities are 0) and from rows', () => {
  const c = new MarkovChain({ a: { b: 1 }, b: { a: '1/2', b: '1/2' } });
  assert.deepEqual(c.states, ['a', 'b']);
  assert.equal(String(c.probability('a', 'a')), '0');
  assert.equal(String(c.probability('b', 'a')), '1/2');
  const r = new MarkovChain([[0.5, 0.5], [1, 0]]);
  assert.deepEqual(r.states, [0, 1]);
  assert.equal(r.size, 2);
  const named = new MarkovChain([[1, 0], [0, 1]], { states: ['x', 'y'] });
  assert.deepEqual(named.states, ['x', 'y']);
  assert.equal(named.matrix.equals(Matrix.identity(2)), true);
});

test('construction validates the chain', () => {
  assert.throws(() => new MarkovChain([[0.5, 0.4], [1, 0]]), /sum to 9\/10, not 1/);
  assert.throws(() => new MarkovChain([[1.5, -0.5], [1, 0]]), /between 0 and 1/);
  assert.throws(() => new MarkovChain([[1, 0, 0], [0, 1]]), /square/);
  assert.throws(() => new MarkovChain([[1]], { states: ['a', 'b'] }), RangeError);
  assert.throws(() => new MarkovChain([[1, 0], [0, 1]], { states: ['a', 'a'] }), /distinct/);
  assert.throws(() => new MarkovChain({ a: { z: 1 } }), /Unknown state "z"/);
  assert.throws(() => new MarkovChain({ a: 5 }), TypeError);
  assert.throws(() => new MarkovChain(7), TypeError);
  assert.throws(() => new MarkovChain([]), RangeError);
  assert.throws(() => new MarkovChain([[1]], { states: [{}] }), TypeError);
  assert.throws(() => new MarkovChain(Array.from({ length: MAX_STATES + 1 }, (_, i) => Array.from({ length: MAX_STATES + 1 }, (__, j) => (i === j ? 1 : 0)))), RangeError);
});

test('probability and unknown states', () => {
  assert.equal(String(weather().probability('sunny', 'rainy')), '1/10');
  assert.throws(() => weather().probability('cloudy', 'sunny'), /Unknown state "cloudy"/);
});

test('step and distributionAfter from a state, an array or an object', () => {
  const w = weather();
  assert.deepEqual(str(w.step('sunny')), ['9/10', '1/10']);
  assert.deepEqual(str(w.step(['1/2', '1/2'])), ['7/10', '3/10']);
  assert.deepEqual(str(w.step({ rainy: 1 })), ['1/2', '1/2']);
  assert.deepEqual(str(w.distributionAfter('sunny', 0)), ['1', '0']);
  assert.deepEqual(str(w.distributionAfter('sunny', 2)), ['43/50', '7/50']);
  assert.deepEqual(str(w.distributionAfter('sunny', 2)), str(w.step(w.step('sunny'))));
});

test('distribution inputs are validated', () => {
  const w = weather();
  assert.throws(() => w.step(['1/2', '1/4']), /sum to 1/);
  assert.throws(() => w.step([1, 0, 0]), /Expected 2 probabilities/);
  assert.throws(() => w.step(['2', '-1']), /must not be negative/);
  assert.throws(() => w.step('nowhere'), RangeError);
  assert.throws(() => w.distributionAfter('sunny', -1), RangeError);
  assert.throws(() => w.nStep(1.5), RangeError);
});

test('nStep gives the exact n-step matrix, and rows converge to the stationary distribution', () => {
  const w = weather();
  assert.equal(w.nStep(0).equals(Matrix.identity(2)), true);
  assert.equal(w.nStep(1).equals(w.matrix), true);
  const far = w.nStep(60).toNumbers();
  for (const row of far) {
    assert.ok(Math.abs(row[0] - 5 / 6) < 1e-12);
    assert.ok(Math.abs(row[1] - 1 / 6) < 1e-12);
  }
});

test('communicating classes, closed (recurrent) classes and transient states', () => {
  const c = new MarkovChain({
    a: { b: 1 }, b: { a: '1/2', c: '1/2' }, c: { d: 1 }, d: { e: '1/2', d: '1/2' }, e: { e: 1 },
  });
  assert.deepEqual(c.communicatingClasses(), [['a', 'b'], ['c'], ['d'], ['e']]);
  assert.deepEqual(c.recurrentClasses(), [['e']]);
  assert.deepEqual(c.transientStates(), ['a', 'b', 'c', 'd']);
  assert.equal(c.isIrreducible(), false);
  assert.equal(c.isAbsorbing('e'), true);
  assert.equal(c.isAbsorbing('d'), false);
  assert.equal(weather().isIrreducible(), true);
  assert.deepEqual(weather().transientStates(), []);
});

test('period: cycles, self-loops and a bipartite walk', () => {
  assert.equal(new MarkovChain([[0, 1, 0], [0, 0, 1], [1, 0, 0]]).period(), 3);
  assert.equal(new MarkovChain([[0, 1], [1, 0]]).period(), 2);
  assert.equal(new MarkovChain([['1/2', '1/2'], [1, 0]]).period(), 1);
  assert.equal(weather().isAperiodic(), true);
  const walk = new MarkovChain([[0, 1, 0], ['1/2', 0, '1/2'], [0, 1, 0]]);
  assert.equal(walk.period(), 2);
  assert.equal(walk.isAperiodic(), false);
  assert.throws(() => ruin(3).period(), /irreducible chains only/);
});

test('stationaryDistribution: the weather chain and a three-state chain, exactly', () => {
  assert.deepEqual(str(weather().stationaryDistribution()), ['5/6', '1/6']);
  const c = new MarkovChain([['1/2', '1/2', 0], ['1/4', '1/2', '1/4'], [0, '1/2', '1/2']]);
  assert.deepEqual(str(c.stationaryDistribution()), ['1/4', '1/2', '1/4']);
  assert.deepEqual(str(new MarkovChain([[1]]).stationaryDistribution()), ['1']);
});

test('stationaryDistribution with transient states and for periodic chains', () => {
  const c = new MarkovChain({ t: { u: '1/2', x: '1/2' }, u: { t: 1 }, x: { y: 1 }, y: { x: '1/3', y: '2/3' } });
  assert.deepEqual(str(c.stationaryDistribution()), ['0', '0', '1/4', '3/4']);
  assert.deepEqual(str(new MarkovChain([[0, 1], [1, 0]]).stationaryDistribution()), ['1/2', '1/2']); // exists even when periodic
});

test('stationaryDistribution is refused when it is not unique', () => {
  assert.throws(() => ruin(3).stationaryDistribution(), /not unique: the chain has 2 closed classes/);
});

test('property: pi P = pi and sum(pi) = 1 for random irreducible chains, and Kac\'s lemma holds', () => {
  const next = rng(42);
  for (let k = 0; k < 25; k++) {
    const chain = randomIrreducible(next, 2 + (k % 4));
    assert.equal(chain.isIrreducible(), true);
    const pi = chain.stationaryDistribution();
    assert.equal(pi.reduce((a, b) => a.add(b), F(0)).equals(1), true);
    assert.deepEqual(str(chain.step(pi)), str(pi));
    assert.ok(pi.every((x) => x.sign() > 0));
    chain.states.forEach((state, i) => assert.equal(chain.meanReturnTime(state).equals(pi[i].inverse()), true, `state ${state}`)); // E[return] = 1 / pi
  }
});

test('absorption on the gambler\'s ruin chain matches the closed forms', () => {
  const { absorbing, transient, probabilities, expectedSteps } = ruin(4).absorption();
  assert.deepEqual(absorbing, [0, 4]);
  assert.deepEqual(transient, [1, 2, 3]);
  assert.deepEqual(probabilities.map(str), [['3/4', '1/4'], ['1/2', '1/2'], ['1/4', '3/4']]);
  assert.deepEqual(str(expectedSteps), ['3', '4', '3']); // i * (n - i)
});

test('property: gambler\'s ruin for fair games is linear in the start and quadratic in the duration', () => {
  for (const n of [3, 5, 8]) {
    const { probabilities, expectedSteps } = ruin(n).absorption();
    for (let i = 1; i < n; i++) {
      assert.equal(String(probabilities[i - 1][1]), String(new Fraction(BigInt(i), BigInt(n)))); // P(reach n) = i / n
      assert.equal(String(expectedSteps[i - 1]), String(i * (n - i)));
    }
  }
});

test('absorption with a biased coin is exact, and every row of probabilities sums to 1', () => {
  const { probabilities } = ruin(3, '1/3').absorption();
  assert.deepEqual(probabilities.map(str), [['6/7', '1/7'], ['4/7', '3/7']]);
  for (const row of ruin(6, '2/5').absorption().probabilities) assert.equal(row.reduce((a, b) => a.add(b), F(0)).equals(1), true);
});

test('absorption error cases and trivial cases', () => {
  assert.throws(() => weather().absorption(), /no absorbing state/);
  const stuck = new MarkovChain({ a: { b: 1 }, b: { a: 1 }, c: { c: 1 } });
  assert.throws(() => stuck.absorption(), /never reach an absorbing state/);
  assert.deepEqual(new MarkovChain([[1, 0], [0, 1]]).absorption(), { absorbing: [0, 1], transient: [], probabilities: [], expectedSteps: [] });
});

test('hittingProbability: certain, impossible and partial', () => {
  assert.deepEqual(str(weather().hittingProbability('rainy')), ['1', '1']);
  assert.deepEqual(str(ruin(4).hittingProbability(4)), ['0', '1/4', '1/2', '3/4', '1']);
  assert.deepEqual(str(ruin(4).hittingProbability([0, 4])), ['1', '1', '1', '1', '1']);
  const c = new MarkovChain({ a: { b: '1/2', c: '1/2' }, b: { b: 1 }, c: { c: 1 } });
  assert.deepEqual(str(c.hittingProbability('c')), ['1/2', '0', '1']);
  assert.throws(() => c.hittingProbability([]), RangeError);
});

test('hittingTime: expected steps, zero at the target and Infinity when it is not certain', () => {
  assert.deepEqual(str(weather().hittingTime('rainy')), ['10', '0']);
  assert.deepEqual(str(weather().hittingTime('sunny')), ['0', '2']);
  assert.deepEqual(str(ruin(4).hittingTime([0, 4])), ['0', '3', '4', '3', '0']);
  const c = new MarkovChain({ a: { b: '1/2', c: '1/2' }, b: { b: 1 }, c: { c: 1 } });
  assert.deepEqual(c.hittingTime('c').map(String), ['Infinity', 'Infinity', '0']);
  assert.deepEqual(c.hittingTime('b').map(String), ['Infinity', '0', 'Infinity']);
});

test('property: hitting times and probabilities satisfy their defining equations', () => {
  const next = rng(11);
  for (let k = 0; k < 15; k++) {
    const chain = randomIrreducible(next, 3 + (k % 3));
    const target = chain.states[k % chain.size];
    const times = chain.hittingTime(target);
    chain.states.forEach((state, i) => {
      if (state === target) return;
      const expected = chain.states.reduce((sum, to, j) => sum.add(chain.probability(state, to).mul(times[j])), F(1));
      assert.equal(times[i].equals(expected), true);
    });
    assert.ok(chain.hittingProbability(target).every((p) => p.equals(1))); // irreducible and finite: certain
  }
});

test('meanReturnTime', () => {
  assert.equal(String(weather().meanReturnTime('sunny')), '6/5');
  assert.equal(String(weather().meanReturnTime('rainy')), '6');
  assert.equal(String(new MarkovChain([[0, 1], [1, 0]]).meanReturnTime(0)), '2');
  assert.equal(ruin(3).meanReturnTime(1), Infinity); // it can be absorbed and never come back
  assert.equal(String(ruin(3).meanReturnTime(0)), '1');
});

test('sample follows the cumulative row and skips zero-probability states', () => {
  const w = weather();
  assert.equal(w.sample('sunny', 0), 'sunny');
  assert.equal(w.sample('sunny', 0.89), 'sunny');
  assert.equal(w.sample('sunny', 0.91), 'rainy');
  assert.equal(w.sample('rainy', 0.5), 'rainy');
  const det = new MarkovChain([[0, 1], [1, 0]]);
  assert.equal(det.sample(0, 0), 1);
  assert.equal(det.sample(0, 0.999), 1);
  assert.throws(() => w.sample('sunny', 1), RangeError);
  assert.throws(() => w.sample('sunny', '0.5'), RangeError);
});

test('simulating many steps from a seeded stream approaches the stationary distribution (a sanity check on sample)', () => {
  const next = rng(2024);
  const w = weather();
  let state = 'sunny';
  let sunny = 0;
  const steps = 20000;
  for (let i = 0; i < steps; i++) {
    state = w.sample(state, next());
    if (state === 'sunny') sunny++;
  }
  assert.ok(Math.abs(sunny / steps - 5 / 6) < 0.02, `${sunny / steps}`);
});
