// Exact linear programming: the two-phase simplex method over Fractions, with Bland's rule so it never cycles.
//
//   linprog([3, 2], [{ a: [1, 1], op: '<=', b: 4 }, { a: [1, 3], op: '<=', b: 6 }])
//     -> { status: 'optimal', value: 12, x: [4, 0] }   (maximizes 3x + 2y with x, y >= 0)
//
//   linprog(objective, constraints, { sense: 'max' | 'min', free: [indices of unrestricted variables] })
//
// Every number in the result is an exact Fraction. status is 'optimal', 'infeasible' or 'unbounded'
// (value and x are null unless the status is 'optimal').

import { Fraction } from './fraction.mjs';

export const MAX_VARIABLES = 100;
export const MAX_CONSTRAINTS = 200;
const MAX_PIVOTS = 200000;
const ZERO = new Fraction(0n);
const ONE = new Fraction(1n);

function parseProblem(objective, constraints, { sense = 'max', free = [] } = {}) {
  if (!Array.isArray(objective) || objective.length === 0) throw new TypeError('Expected a non-empty objective array');
  if (!Array.isArray(constraints)) throw new TypeError('Expected an array of constraints');
  if (sense !== 'max' && sense !== 'min') throw new RangeError(`Expected sense to be "max" or "min", got ${JSON.stringify(sense)}`);
  if (!Array.isArray(free) || free.some((i) => !Number.isInteger(i) || i < 0 || i >= objective.length)) {
    throw new RangeError('Expected free to be an array of variable indices');
  }
  if (objective.length > MAX_VARIABLES) throw new RangeError(`At most ${MAX_VARIABLES} variables are supported`);
  if (constraints.length > MAX_CONSTRAINTS) throw new RangeError(`At most ${MAX_CONSTRAINTS} constraints are supported`);
  const n = objective.length;
  const rows = constraints.map((c, i) => {
    if (c === null || typeof c !== 'object' || !Array.isArray(c.a)) throw new TypeError(`Constraint ${i} needs an "a" array`);
    if (c.a.length !== n) throw new RangeError(`Constraint ${i} has ${c.a.length} coefficients but there are ${n} variables`);
    if (c.op !== '<=' && c.op !== '>=' && c.op !== '=') throw new RangeError(`Constraint ${i}: op must be "<=", ">=" or "=", got ${JSON.stringify(c.op)}`);
    return { a: c.a.map((v) => Fraction.from(v)), op: c.op, b: Fraction.from(c.b) };
  });
  return { c: objective.map((v) => Fraction.from(v)), rows, sense, free: new Set(free) };
}

// Pivots the tableau on (row, col).
function pivot(tableau, basis, row, col) {
  const p = tableau[row][col];
  tableau[row] = tableau[row].map((v) => v.div(p));
  for (let i = 0; i < tableau.length; i++) {
    if (i === row) continue;
    const factor = tableau[i][col];
    if (factor.isZero()) continue;
    tableau[i] = tableau[i].map((v, j) => v.sub(factor.mul(tableau[row][j])));
  }
  basis[row] = col;
}

// Minimizes cost . x over the tableau, entering only columns allowed(j). Returns 'optimal' or 'unbounded'.
function simplex(tableau, basis, cost, allowed) {
  const rhs = cost.length; // the number of variable columns; the right-hand side sits at this index
  for (let pivots = 0; pivots < MAX_PIVOTS; pivots++) {
    let entering = -1;
    for (let j = 0; j < rhs && entering < 0; j++) {
      if (!allowed(j)) continue;
      let reduced = cost[j];
      for (let i = 0; i < tableau.length; i++) reduced = reduced.sub(cost[basis[i]].mul(tableau[i][j]));
      if (reduced.sign() < 0) entering = j; // Bland: the lowest index with a negative reduced cost
    }
    if (entering < 0) return 'optimal';
    let leaving = -1;
    let best = null;
    for (let i = 0; i < tableau.length; i++) {
      if (tableau[i][entering].sign() <= 0) continue;
      const ratio = tableau[i][rhs].div(tableau[i][entering]);
      const order = best === null ? -1 : ratio.compare(best);
      if (order < 0 || (order === 0 && basis[i] < basis[leaving])) {
        best = ratio;
        leaving = i;
      }
    }
    if (leaving < 0) return 'unbounded';
    pivot(tableau, basis, leaving, entering);
  }
  throw new RangeError('The simplex method did not finish within the pivot limit');
}

/**
 * Maximizes (or minimizes) objective . x subject to the constraints and x >= 0 (except the `free` variables).
 * Each constraint is { a: [coefficients], op: '<=' | '>=' | '=', b: rightHandSide }.
 */
export function linprog(objective, constraints, options = {}) {
  const problem = parseProblem(objective, constraints, options);
  const n = problem.c.length;

  // Free variables become x = plus - minus; column layout: [originals (+ minus parts)] [slack/surplus] [artificial].
  const freeIndices = [...problem.free].sort((a, b) => a - b);
  const minusColumn = new Map(freeIndices.map((v, k) => [v, n + k]));
  const structural = n + freeIndices.length;
  const sign = problem.sense === 'max' ? ONE.neg() : ONE; // internally always minimize

  const rows = problem.rows.map((r) => {
    const flip = r.b.sign() < 0;
    const a = r.a.map((v) => (flip ? v.neg() : v));
    const op = !flip || r.op === '=' ? r.op : r.op === '<=' ? '>=' : '<=';
    return { a, op, b: flip ? r.b.neg() : r.b };
  });
  const slackCount = rows.filter((r) => r.op !== '=').length;
  const artificialCount = rows.filter((r) => r.op !== '<=').length;
  const total = structural + slackCount + artificialCount;
  const tableau = [];
  const basis = [];
  let slack = structural;
  let artificial = structural + slackCount;
  for (const r of rows) {
    const line = new Array(total + 1).fill(ZERO);
    r.a.forEach((v, j) => {
      line[j] = v;
      if (minusColumn.has(j)) line[minusColumn.get(j)] = v.neg();
    });
    line[total] = r.b;
    if (r.op === '<=') {
      line[slack] = ONE;
      basis.push(slack++);
    } else {
      if (r.op === '>=') line[slack++] = ONE.neg();
      line[artificial] = ONE;
      basis.push(artificial++);
    }
    tableau.push(line);
  }

  const firstArtificial = structural + slackCount;
  if (artificialCount > 0) {
    const phase1 = new Array(total).fill(ZERO).map((_, j) => (j >= firstArtificial ? ONE : ZERO));
    simplex(tableau, basis, phase1, () => true);
    const infeasibility = basis.reduce((sum, col, i) => (col >= firstArtificial ? sum.add(tableau[i][total]) : sum), ZERO);
    if (infeasibility.sign() > 0) return { status: 'infeasible', value: null, x: null };
    // Drive remaining (zero-level) artificial variables out of the basis, dropping redundant rows.
    for (let i = tableau.length - 1; i >= 0; i--) {
      if (basis[i] < firstArtificial) continue;
      const col = tableau[i].findIndex((v, j) => j < firstArtificial && !v.isZero());
      if (col >= 0) pivot(tableau, basis, i, col);
      else {
        tableau.splice(i, 1);
        basis.splice(i, 1);
      }
    }
  }

  const cost = new Array(total).fill(ZERO);
  problem.c.forEach((v, j) => {
    cost[j] = v.mul(sign);
    if (minusColumn.has(j)) cost[minusColumn.get(j)] = v.mul(sign).neg();
  });
  const status = simplex(tableau, basis, cost, (j) => j < firstArtificial);
  if (status === 'unbounded') return { status, value: null, x: null };

  const values = new Array(total).fill(ZERO);
  basis.forEach((col, i) => {
    values[col] = tableau[i][total];
  });
  const x = Array.from({ length: n }, (_, j) => (minusColumn.has(j) ? values[j].sub(values[minusColumn.get(j)]) : values[j]));
  const value = x.reduce((sum, v, j) => sum.add(v.mul(problem.c[j])), ZERO);
  return { status: 'optimal', value, x };
}
