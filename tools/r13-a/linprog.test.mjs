import test from 'node:test';
import assert from 'node:assert/strict';
import { linprog, Matrix, Fraction } from './calc.mjs';
import { MAX_VARIABLES, MAX_CONSTRAINTS } from './linprog.mjs';

const le = (a, b) => ({ a, op: '<=', b });
const ge = (a, b) => ({ a, op: '>=', b });
const eq = (a, b) => ({ a, op: '=', b });
const F = (v) => Fraction.from(v);
const xs = (result) => result.x.map(String);

function rng(seed) {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
}

// Whether a point satisfies every constraint.
function feasible(x, constraints) {
  return constraints.every(({ a, op, b }) => {
    const lhs = a.reduce((sum, coefficient, j) => sum.add(F(coefficient).mul(x[j])), F(0));
    const order = lhs.compare(F(b));
    return op === '<=' ? order <= 0 : op === '>=' ? order >= 0 : order === 0;
  });
}

test('maximize with <= constraints: the classic two-variable problem', () => {
  const r = linprog([3, 2], [le([1, 1], 4), le([1, 3], 6), le([1, 0], 3)]);
  assert.equal(r.status, 'optimal');
  assert.equal(String(r.value), '11');
  assert.deepEqual(xs(r), ['3', '1']);
});

test('the default sense is maximize and an optimum may sit on one axis', () => {
  const r = linprog([3, 2], [le([1, 1], 4), le([1, 3], 6)]);
  assert.equal(String(r.value), '12');
  assert.deepEqual(xs(r), ['4', '0']);
});

test('minimize with >= constraints (a diet problem)', () => {
  const r = linprog([2, 3], [ge([1, 1], 4), ge([1, 3], 6)], { sense: 'min' });
  assert.equal(r.status, 'optimal');
  assert.equal(String(r.value), '9');
  assert.deepEqual(xs(r), ['3', '1']);
});

test('equality constraints', () => {
  const r = linprog([1, 1], [eq([1, 2], 4), le([1, 0], 3)]);
  assert.equal(String(r.value), '7/2');
  assert.deepEqual(xs(r), ['3', '1/2']);
  const only = linprog([1, 2], [eq([1, 1], 5)], { sense: 'min' });
  assert.equal(String(only.value), '5');
  assert.deepEqual(xs(only), ['5', '0']);
});

test('answers are exact fractions, not floats', () => {
  const r = linprog([1, 1], [le([3, 1], 1), le([1, 3], 1)]);
  assert.equal(String(r.value), '1/2');
  assert.deepEqual(xs(r), ['1/4', '1/4']);
  const decimal = linprog([1], [le([0.1], 0.3)]);
  assert.equal(String(decimal.x[0]), '3');
});

test('an unbounded problem is reported as unbounded with no solution values', () => {
  const r = linprog([1, 0], [le([1, -1], 1)]);
  assert.deepEqual(r, { status: 'unbounded', value: null, x: null });
  assert.equal(linprog([-1], [], { sense: 'min' }).status, 'unbounded');
  assert.equal(linprog([1, 1], [ge([1, 1], 1)]).status, 'unbounded');
});

test('an infeasible problem is reported as infeasible', () => {
  assert.deepEqual(linprog([1], [le([1], 1), ge([1], 2)]), { status: 'infeasible', value: null, x: null });
  assert.equal(linprog([1, 1], [eq([1, 1], -1)]).status, 'infeasible'); // x + y = -1 with x, y >= 0
  assert.equal(linprog([1, 1], [eq([1, 1], 2), eq([1, 1], 3)]).status, 'infeasible');
});

test('a problem with no constraints is optimal at zero when minimizing a non-negative objective', () => {
  const r = linprog([2, 3], [], { sense: 'min' });
  assert.equal(r.status, 'optimal');
  assert.equal(String(r.value), '0');
  assert.deepEqual(xs(r), ['0', '0']);
});

test('negative right-hand sides are handled by flipping the row', () => {
  // x - y <= -1 means y >= x + 1; minimize y gives x = 0, y = 1.
  const r = linprog([0, 1], [le([1, -1], -1)], { sense: 'min' });
  assert.equal(String(r.value), '1');
  assert.deepEqual(xs(r), ['0', '1']);
  const g = linprog([1, 1], [ge([-1, -1], -4)]); // -x - y >= -4 is x + y <= 4
  assert.equal(String(g.value), '4');
});

test('free variables may be negative', () => {
  const r = linprog([1], [ge([1], -5)], { sense: 'min', free: [0] });
  assert.equal(String(r.value), '-5');
  assert.deepEqual(xs(r), ['-5']);
  const two = linprog([1, 1], [ge([1, 0], -2), ge([0, 1], -3)], { sense: 'min', free: [0, 1] });
  assert.equal(String(two.value), '-5');
  const mixed = linprog([1, 1], [ge([1, 0], -2), ge([1, 1], 0)], { sense: 'min', free: [0] });
  assert.equal(String(mixed.value), '0');
});

test('degenerate problems do not cycle (Beale\'s example, which cycles under the largest-coefficient rule)', () => {
  const r = linprog([-0.75, 20, -0.5, 6], [le([0.25, -8, -1, 9], 0), le([0.5, -12, -0.5, 3], 0), le([0, 0, 1, 0], 1)], { sense: 'min' });
  assert.equal(r.status, 'optimal');
  assert.equal(String(r.value), '-5/4');
  assert.deepEqual(xs(r), ['1', '0', '1', '0']);
});

test('redundant equality constraints are removed, not mistaken for infeasibility', () => {
  const r = linprog([1, 1], [eq([1, 2], 4), eq([2, 4], 8), eq([3, 6], 12), le([1, 0], 3)]);
  assert.equal(r.status, 'optimal');
  assert.equal(String(r.value), '7/2');
});

test('a zero objective just finds a feasible point, and zero rows are fine', () => {
  const r = linprog([0, 0], [ge([1, 1], 2), le([1, 1], 5), le([0, 0], 1)]);
  assert.equal(r.status, 'optimal');
  assert.equal(String(r.value), '0');
  assert.equal(feasible(r.x, [ge([1, 1], 2), le([1, 1], 5)]), true);
  assert.equal(linprog([1], [le([0], -1)]).status, 'infeasible'); // 0 <= -1
});

test('the transportation-style problem has an integral exact optimum', () => {
  // Two sources (supply 20, 30) to two sinks (demand 25, 25); cost per unit: [[8, 6], [10, 9]].
  const r = linprog(
    [8, 6, 10, 9],
    [le([1, 1, 0, 0], 20), le([0, 0, 1, 1], 30), eq([1, 0, 1, 0], 25), eq([0, 1, 0, 1], 25)],
    { sense: 'min' },
  );
  assert.equal(r.status, 'optimal');
  assert.equal(String(r.value), '415'); // 6 * 20 + 9 * 5 + 10 * 25
  assert.deepEqual(xs(r), ['0', '20', '25', '5']);
});

test('the optimum is feasible and no worse than other feasible points', () => {
  const constraints = [le([2, 1], 10), le([1, 3], 15), ge([1, 1], 2)];
  const r = linprog([4, 5], constraints);
  assert.equal(feasible(r.x, constraints), true);
  for (const point of [[0, 5], [5, 0], [3, 4], [1, 1], [2, 2], [4, 2]]) {
    if (feasible(point, constraints)) assert.ok(F(point[0] * 4 + point[1] * 5).compare(r.value) <= 0);
  }
});

test('max and min are consistent: max c.x equals -(min -c.x)', () => {
  const constraints = [le([1, 2], 14), le([3, -1], 0), le([1, -1], 2)];
  const maximum = linprog([3, 4], constraints);
  const minimum = linprog([-3, -4], constraints, { sense: 'min' });
  assert.equal(maximum.value.equals(minimum.value.neg()), true);
  assert.deepEqual(xs(maximum), xs(minimum));
});

test('property: the simplex value equals the best vertex found by brute force', () => {
  const next = rng(2025);
  let optimal = 0;
  let infeasible = 0;
  for (let trial = 0; trial < 60; trial++) {
    const n = 2 + (trial % 2);
    const constraints = Array.from({ length: 2 + Math.floor(next() * 3) }, () =>
      le(Array.from({ length: n }, () => Math.floor(next() * 7) - 2), Math.floor(next() * 14) - 3),
    );
    const box = Array.from({ length: n }, (_, j) => le(Array.from({ length: n }, (__, k) => (k === j ? 1 : 0)), 8));
    const objective = Array.from({ length: n }, () => Math.floor(next() * 9) - 4);
    const result = linprog(objective, [...constraints, ...box]);

    const rows = [...constraints, ...box, ...Array.from({ length: n }, (_, j) => le(Array.from({ length: n }, (__, k) => (k === j ? -1 : 0)), 0))];
    let best = null;
    const choose = (start, picked) => {
      if (picked.length === n) {
        try {
          const solution = new Matrix(picked.map((i) => rows[i].a)).solve(picked.map((i) => rows[i].b));
          const point = Array.from({ length: n }, (_, j) => solution.get(j, 0));
          if (!feasible(point, rows)) return;
          const value = point.reduce((sum, v, j) => sum.add(v.mul(objective[j])), F(0));
          if (best === null || value.compare(best) > 0) best = value;
        } catch (error) {
          if (!(error instanceof RangeError)) throw error; // singular system: not a vertex
        }
        return;
      }
      for (let i = start; i < rows.length; i++) choose(i + 1, [...picked, i]);
    };
    choose(0, []);

    if (best === null) {
      assert.equal(result.status, 'infeasible');
      infeasible++;
    } else {
      assert.equal(result.status, 'optimal');
      assert.equal(result.value.equals(best), true, `LP ${result.value} vs brute force ${best}`);
      assert.equal(feasible(result.x, [...constraints, ...box]) && result.x.every((v) => v.sign() >= 0), true);
      optimal++;
    }
  }
  assert.ok(optimal >= 20 && infeasible >= 1, `optimal ${optimal}, infeasible ${infeasible}`);
});

test('inputs are not modified and numbers, strings and Fractions are all accepted', () => {
  const objective = ['1/2', 1];
  const constraints = [le([1, 1], '3/2')];
  const snapshot = JSON.stringify([objective, constraints]);
  const r = linprog(objective, constraints);
  assert.equal(JSON.stringify([objective, constraints]), snapshot);
  assert.equal(String(r.value), '3/2');
  const fractions = linprog([F('1/2'), F(1)], [le([F(1), F(1)], F('3/2'))]);
  assert.equal(String(fractions.value), '3/2');
});

test('validation of the problem description', () => {
  assert.throws(() => linprog([], []), TypeError);
  assert.throws(() => linprog('x', []), TypeError);
  assert.throws(() => linprog([1], 'x'), TypeError);
  assert.throws(() => linprog([1], [null]), TypeError);
  assert.throws(() => linprog([1], [{ a: 5, op: '<=', b: 1 }]), TypeError);
  assert.throws(() => linprog([1, 2], [le([1], 1)]), /has 1 coefficients but there are 2 variables/);
  assert.throws(() => linprog([1], [{ a: [1], op: '<', b: 1 }]), /op must be/);
  assert.throws(() => linprog([1], [], { sense: 'maximise' }), RangeError);
  assert.throws(() => linprog([1], [], { free: [1] }), RangeError);
  assert.throws(() => linprog([1], [le(['x'], 1)]), SyntaxError);
  assert.throws(() => linprog(new Array(MAX_VARIABLES + 1).fill(1), []), /At most 100 variables/);
  assert.throws(() => linprog([1], new Array(MAX_CONSTRAINTS + 1).fill(le([1], 1))), /At most 200 constraints/);
});

test('a larger problem solves exactly: a 10-variable knapsack relaxation', () => {
  const n = 10;
  const values = [10, 13, 18, 31, 7, 15, 22, 9, 28, 12];
  const weights = [5, 7, 9, 15, 4, 8, 11, 5, 14, 6];
  const bounds = Array.from({ length: n }, (_, j) => le(Array.from({ length: n }, (__, k) => (k === j ? 1 : 0)), 1));
  const r = linprog(values, [le(weights, 40), ...bounds]);
  assert.equal(r.status, 'optimal');
  assert.equal(feasible(r.x, [le(weights, 40), ...bounds]), true);
  // The greedy fractional knapsack (by value per weight) is optimal for the relaxation.
  const order = values.map((v, i) => i).sort((a, b) => values[b] * weights[a] - values[a] * weights[b]);
  let room = F(40);
  let greedy = F(0);
  for (const i of order) {
    const take = room.compare(weights[i]) >= 0 ? F(1) : room.div(weights[i]);
    greedy = greedy.add(take.mul(values[i]));
    room = room.sub(take.mul(weights[i]));
    if (room.isZero()) break;
  }
  assert.equal(r.value.equals(greedy), true);
});
