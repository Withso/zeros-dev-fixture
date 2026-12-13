// Exact finite Markov chains: transition probabilities are Fractions, so stationary distributions, absorption
// probabilities and expected times come out as exact fractions.
//
//   const chain = new MarkovChain({ sunny: { sunny: '9/10', rainy: '1/10' }, rainy: { sunny: '1/2', rainy: '1/2' } });
//   chain.stationaryDistribution()        [5/6, 1/6]  (in the order of chain.states)
//   chain.hittingTime('rainy')            expected steps to reach 'rainy' from each state
//   chain.absorption()                    absorption probabilities and expected steps for chains with absorbing states
//
// States are strings or numbers. A chain is built from an array of rows (states 0, 1, 2, ... unless `{ states }` is
// given) or from an object of objects keyed by state name, where an omitted probability is 0.

import { Fraction } from './fraction.mjs';
import { Matrix } from './matrix.mjs';

export const MAX_STATES = 200;
const ZERO = new Fraction(0n);
const ONE = new Fraction(1n);

function checkState(state) {
  if (typeof state !== 'string' && !(typeof state === 'number' && Number.isFinite(state))) {
    throw new TypeError(`Expected a state to be a string or a finite number, got ${String(state)}`);
  }
  return state;
}

export class MarkovChain {
  #p; // array of rows of Fractions
  #index;

  constructor(transitions, { states } = {}) {
    let names;
    let rows;
    if (Array.isArray(transitions)) {
      names = states ?? transitions.map((_, i) => i);
      if (!Array.isArray(names) || names.length !== transitions.length) throw new RangeError('Expected one state name per row');
      rows = transitions.map((row) => {
        if (!Array.isArray(row) || row.length !== transitions.length) throw new RangeError('Expected a square matrix of probabilities');
        return row.map((v) => Fraction.from(v));
      });
    } else if (transitions !== null && typeof transitions === 'object') {
      names = states ?? Object.keys(transitions);
      rows = names.map((from) => {
        const row = transitions[from];
        if (row === null || typeof row !== 'object') throw new TypeError(`Expected an object of probabilities for state ${JSON.stringify(from)}`);
        for (const to of Object.keys(row)) {
          if (!names.includes(to)) throw new RangeError(`Unknown state ${JSON.stringify(to)} in the row for ${JSON.stringify(from)}`);
        }
        return names.map((to) => (Object.hasOwn(row, to) ? Fraction.from(row[to]) : ZERO));
      });
    } else {
      throw new TypeError('Expected an array of rows or an object of objects');
    }
    names.forEach(checkState);
    if (new Set(names).size !== names.length) throw new RangeError('Expected the states to be distinct');
    if (names.length === 0 || names.length > MAX_STATES) throw new RangeError(`Expected between 1 and ${MAX_STATES} states`);
    rows.forEach((row, i) => {
      if (row.some((v) => v.sign() < 0 || v.compare(ONE) > 0)) throw new RangeError(`Probabilities in the row for state ${names[i]} must be between 0 and 1`);
      const sum = row.reduce((a, b) => a.add(b), ZERO);
      if (!sum.equals(ONE)) throw new RangeError(`The probabilities in the row for state ${names[i]} sum to ${sum}, not 1`);
    });
    this.states = Object.freeze([...names]);
    this.#p = rows;
    this.#index = new Map(names.map((name, i) => [name, i]));
  }

  get size() {
    return this.states.length;
  }

  /** The transition matrix as a Matrix (rows = from, columns = to). */
  get matrix() {
    return new Matrix(this.#p);
  }

  #at(state) {
    const i = this.#index.get(state);
    if (i === undefined) throw new RangeError(`Unknown state ${JSON.stringify(state)}`);
    return i;
  }

  #targets(target) {
    const list = Array.isArray(target) ? target : [target];
    if (list.length === 0) throw new RangeError('Expected at least one target state');
    return new Set(list.map((s) => this.#at(s)));
  }

  /** P(next = to | now = from). */
  probability(from, to) {
    return this.#p[this.#at(from)][this.#at(to)];
  }

  #vector(distribution) {
    const n = this.size;
    let v;
    if (Array.isArray(distribution)) {
      if (distribution.length !== n) throw new RangeError(`Expected ${n} probabilities, got ${distribution.length}`);
      v = distribution.map((x) => Fraction.from(x));
    } else if (distribution !== null && typeof distribution === 'object') {
      v = new Array(n).fill(ZERO);
      for (const key of Object.keys(distribution)) v[this.#at(this.states.find((s) => String(s) === key) ?? key)] = Fraction.from(distribution[key]);
    } else {
      v = new Array(n).fill(ZERO);
      v[this.#at(distribution)] = ONE;
    }
    if (v.some((x) => x.sign() < 0)) throw new RangeError('Probabilities must not be negative');
    if (!v.reduce((a, b) => a.add(b), ZERO).equals(ONE)) throw new RangeError('The distribution must sum to 1');
    return v;
  }

  /**
   * The distribution after one step. `distribution` is a state (all the probability there), an array in state order,
   * or an object of probabilities by state. The result is an array of Fractions in state order.
   */
  step(distribution) {
    const v = this.#vector(distribution);
    return this.states.map((_, j) => v.reduce((sum, x, i) => sum.add(x.mul(this.#p[i][j])), ZERO));
  }

  /** The distribution after n steps (n >= 0), by repeated squaring of the transition matrix. */
  distributionAfter(distribution, n) {
    if (!Number.isInteger(n) || n < 0) throw new RangeError('Expected a non-negative integer number of steps');
    const v = this.#vector(distribution);
    const power = this.matrix.pow(n);
    return this.states.map((_, j) => v.reduce((sum, x, i) => sum.add(x.mul(power.get(i, j))), ZERO));
  }

  /** The n-step transition matrix P^n. */
  nStep(n) {
    if (!Number.isInteger(n) || n < 0) throw new RangeError('Expected a non-negative integer number of steps');
    return this.matrix.pow(n);
  }

  /** The next state for a uniform number u in [0, 1): feed it Math.random() to simulate the chain. */
  sample(from, u) {
    if (typeof u !== 'number' || !(u >= 0 && u < 1)) throw new RangeError('Expected a number in [0, 1)');
    const row = this.#p[this.#at(from)];
    let running = ZERO;
    for (let j = 0; j < row.length; j++) {
      running = running.add(row[j]);
      if (!row[j].isZero() && running.toNumber() > u) return this.states[j];
    }
    return this.states[row.findLastIndex((v) => !v.isZero())];
  }

  // The set of states reachable from `start` (including itself) following edges of positive probability.
  #reach(start, blocked = new Set()) {
    const seen = new Set([start]);
    const stack = [start];
    while (stack.length > 0) {
      const i = stack.pop();
      if (blocked.has(i)) continue;
      this.#p[i].forEach((v, j) => {
        if (!v.isZero() && !seen.has(j)) {
          seen.add(j);
          stack.push(j);
        }
      });
    }
    return seen;
  }

  /** The communicating classes: groups of states that can all reach each other, ordered by first state. */
  communicatingClasses() {
    const reach = this.states.map((_, i) => this.#reach(i));
    const assigned = new Set();
    const classes = [];
    for (let i = 0; i < this.size; i++) {
      if (assigned.has(i)) continue;
      const group = [...reach[i]].filter((j) => reach[j].has(i)).sort((a, b) => a - b);
      group.forEach((j) => assigned.add(j));
      classes.push(group.map((j) => this.states[j]));
    }
    return classes;
  }

  /** The closed communicating classes (once inside, the chain never leaves). */
  recurrentClasses() {
    return this.communicatingClasses().filter((group) => {
      const inside = new Set(group.map((s) => this.#at(s)));
      return group.every((s) => this.#p[this.#at(s)].every((v, j) => v.isZero() || inside.has(j)));
    });
  }

  /** The states the chain eventually leaves for good. */
  transientStates() {
    const recurrent = new Set(this.recurrentClasses().flat());
    return this.states.filter((s) => !recurrent.has(s));
  }

  isAbsorbing(state) {
    return this.#p[this.#at(state)][this.#at(state)].equals(ONE);
  }

  isIrreducible() {
    return this.communicatingClasses().length === 1;
  }

  /** The period of an irreducible chain: the gcd of its cycle lengths (1 means aperiodic). */
  period() {
    if (!this.isIrreducible()) throw new RangeError('The period is defined here for irreducible chains only');
    const level = new Array(this.size).fill(-1);
    level[0] = 0;
    const queue = [0];
    for (let head = 0; head < queue.length; head++) {
      const i = queue[head];
      this.#p[i].forEach((v, j) => {
        if (!v.isZero() && level[j] < 0) {
          level[j] = level[i] + 1;
          queue.push(j);
        }
      });
    }
    const gcd = (a, b) => (b === 0 ? a : gcd(b, a % b));
    let g = 0;
    this.#p.forEach((row, i) => row.forEach((v, j) => {
      if (!v.isZero()) g = gcd(g, Math.abs(level[i] + 1 - level[j]));
    }));
    return g;
  }

  isAperiodic() {
    return this.period() === 1;
  }

  /**
   * The stationary distribution (pi P = pi, sum 1) as an array of Fractions in state order. It needs exactly one
   * closed class (otherwise it is not unique); transient states get probability 0.
   */
  stationaryDistribution() {
    const closed = this.recurrentClasses();
    if (closed.length !== 1) throw new RangeError(`The stationary distribution is not unique: the chain has ${closed.length} closed classes`);
    const members = closed[0].map((s) => this.#at(s));
    const k = members.length;
    // Row `row` is the balance equation for member `row` (sum_i pi_i P[i][row] - pi_row = 0), except that the last
    // equation is replaced by sum(pi) = 1.
    const system = members.map((_, row) =>
      row === k - 1 ? new Array(k).fill(ONE) : members.map((from, col) => this.#p[from][members[row]].sub(col === row ? ONE : ZERO)),
    );
    const solution = new Matrix(system).solve(Array.from({ length: k }, (_, row) => (row === k - 1 ? ONE : ZERO)));
    const pi = new Array(this.size).fill(ZERO);
    members.forEach((state, row) => {
      pi[state] = solution.get(row, 0);
    });
    return pi;
  }

  /**
   * For a chain with absorbing states: { absorbing, transient, probabilities, expectedSteps }, where probabilities[i][j]
   * is the chance of ending in absorbing[j] when starting at transient[i], and expectedSteps[i] is the expected number
   * of steps before absorption. Every transient state must be able to reach an absorbing state.
   */
  absorption() {
    const absorbing = this.states.filter((s) => this.isAbsorbing(s));
    const transient = this.states.filter((s) => !this.isAbsorbing(s));
    if (absorbing.length === 0) throw new RangeError('The chain has no absorbing state');
    if (transient.length === 0) return { absorbing, transient, probabilities: [], expectedSteps: [] };
    const t = transient.map((s) => this.#at(s));
    const a = absorbing.map((s) => this.#at(s));
    const iMinusQ = new Matrix(t.map((from, row) => t.map((to, col) => (row === col ? ONE : ZERO).sub(this.#p[from][to]))));
    let fundamental;
    try {
      fundamental = iMinusQ.inverse();
    } catch (error) {
      if (error instanceof RangeError) throw new RangeError('Some transient states never reach an absorbing state');
      throw error;
    }
    const r = new Matrix(t.map((from) => a.map((to) => this.#p[from][to])));
    const probabilities = fundamental.mul(r).toArray();
    const expectedSteps = fundamental.toArray().map((row) => row.reduce((x, y) => x.add(y), ZERO));
    return { absorbing, transient, probabilities, expectedSteps };
  }

  /** For each state (in order), the probability of ever reaching the target state or set of states. */
  hittingProbability(target) {
    const goal = this.#targets(target);
    const can = this.states.map((_, i) => goal.has(i) || [...this.#reach(i)].some((j) => goal.has(j)));
    const unknown = this.states.map((_, i) => i).filter((i) => !goal.has(i) && can[i]);
    const h = this.states.map((_, i) => (goal.has(i) ? ONE : ZERO));
    if (unknown.length > 0) {
      const system = new Matrix(unknown.map((from, row) => unknown.map((to, col) => (row === col ? ONE : ZERO).sub(this.#p[from][to]))));
      const rhs = unknown.map((from) => [...goal].reduce((sum, to) => sum.add(this.#p[from][to]), ZERO));
      const solution = system.solve(rhs);
      unknown.forEach((state, row) => {
        h[state] = solution.get(row, 0);
      });
    }
    return h;
  }

  /**
   * For each state, the expected number of steps to reach the target state or set (0 for the target itself).
   * It is Infinity when the target is not reached with certainty.
   */
  hittingTime(target) {
    const goal = this.#targets(target);
    const can = this.states.map((_, i) => goal.has(i) || [...this.#reach(i)].some((j) => goal.has(j)));
    const finite = this.states.map((_, i) => goal.has(i) || [...this.#reach(i, goal)].every((j) => goal.has(j) || can[j]));
    const unknown = this.states.map((_, i) => i).filter((i) => !goal.has(i) && finite[i]);
    const times = this.states.map((_, i) => (goal.has(i) ? ZERO : Infinity));
    if (unknown.length > 0) {
      const system = new Matrix(unknown.map((from, row) => unknown.map((to, col) => (row === col ? ONE : ZERO).sub(this.#p[from][to]))));
      const solution = system.solve(unknown.map(() => ONE));
      unknown.forEach((state, row) => {
        times[state] = solution.get(row, 0);
      });
    }
    return times;
  }

  /** The expected number of steps for the chain to return to `state` after leaving it (Infinity if it may never return). */
  meanReturnTime(state) {
    const i = this.#at(state);
    const times = this.hittingTime(state);
    let total = ONE;
    for (let j = 0; j < this.size; j++) {
      const p = this.#p[i][j];
      if (p.isZero()) continue;
      if (times[j] === Infinity) return Infinity;
      total = total.add(p.mul(times[j]));
    }
    return total;
  }
}
