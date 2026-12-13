// REPL analysis commands: :fmt, :d, :solve, :table and :plot.
//
// Syntax: the expression comes first, then ";"-separated clauses (a semicolon keeps
// the clause words from clashing with variable names):
//
//   :fmt   <expr>
//   :d     <expr> [; wrt <var>]
//   :solve <expr or equation> ; near <guess>     |   ; in <from> <to>     [; wrt <var>]
//   :table <expr> [; in <from> <to>] [; steps <n>] [; wrt <var>]
//   :plot  <expr> [; in <from> <to>] [; size <w> <h>] [; y <min> <max>] [; wrt <var>]
//
// Numeric commands use floating point, with the REPL's variables and functions in scope.

import { CalcError } from './errors.mjs';
import { Fraction } from './fraction.mjs';
import { prettify } from './format.mjs';
import { derivative } from './derivative.mjs';
import { findRoots, newton } from './solve.mjs';
import { plot, table } from './plot.mjs';

const CLAUSE_ARITY = { in: 2, near: 1, size: 2, wrt: 1, steps: 1, y: 2 };
const ALLOWED = {
  fmt: [],
  d: ['wrt'],
  solve: ['near', 'in', 'wrt'],
  table: ['in', 'steps', 'wrt'],
  plot: ['in', 'size', 'y', 'wrt'],
};

export const TOOL_COMMANDS = Object.keys(ALLOWED);

const show = (value) => String(Number(value.toPrecision(12)));

function numberOf(text) {
  const n = text.trim() === '' ? NaN : Number(text);
  if (!Number.isFinite(n)) throw new CalcError(`Expected a number but got ${JSON.stringify(text)}`);
  return n;
}

function parseClauses(command, parts) {
  const found = new Map();
  for (const part of parts) {
    const [key, ...args] = part.split(/\s+/).filter(Boolean);
    if (key === undefined) throw new CalcError('Empty clause after ";"');
    if (!ALLOWED[command].includes(key)) {
      const accepted = ALLOWED[command].length > 0 ? ALLOWED[command].join(', ') : 'none';
      throw new CalcError(`Unknown clause "${key}" for :${command} (accepted: ${accepted})`);
    }
    if (found.has(key)) throw new CalcError(`Clause "${key}" is given twice`);
    const arity = CLAUSE_ARITY[key];
    if (args.length !== arity) {
      throw new CalcError(`Clause "${key}" expects ${arity} value${arity === 1 ? '' : 's'} but got ${args.length}`);
    }
    found.set(key, args.map(numberOrWord(key)));
  }
  return found;
}

// "wrt" takes a variable name; every other clause takes numbers.
const numberOrWord = (key) => (arg) => (key === 'wrt' ? arg : numberOf(arg));

// Variables as plain numbers (exact-mode Fractions are converted).
function floatVars(vars) {
  const result = Object.create(null);
  for (const name of Object.keys(vars)) {
    const value = vars[name];
    if (value instanceof Fraction) result[name] = value.toNumber();
    else if (typeof value === 'number') result[name] = value;
  }
  return result;
}

/** Runs a tool command and returns the output lines. Throws on bad input. */
export function runTool(command, rest, { vars, functions }) {
  const [expression, ...parts] = rest.split(';').map((part) => part.trim());
  const clauses = parseClauses(command, parts);
  if (command === 'fmt') return [prettify(expression)];

  const variable = clauses.get('wrt')?.[0] ?? 'x';
  if (command === 'd') return [derivative(expression, variable)];

  const [from, to] = clauses.get('in') ?? [-10, 10];
  const common = { variable, vars: floatVars(vars), funcs: functions, from, to };

  if (command === 'table') {
    const steps = clauses.get('steps');
    return table(expression, { ...common, ...(steps && { steps: steps[0] }) }).split('\n');
  }
  if (command === 'plot') {
    const size = clauses.get('size');
    const y = clauses.get('y');
    return plot(expression, {
      ...common,
      ...(size && { width: size[0], height: size[1] }),
      ...(y && { yMin: y[0], yMax: y[1] }),
    }).split('\n');
  }

  // solve
  if (clauses.has('near') && clauses.has('in')) throw new CalcError('Use either "near" or "in", not both');
  if (clauses.has('near')) {
    return [`${variable} = ${show(newton(expression, { ...common, guess: clauses.get('near')[0] }))}`];
  }
  if (clauses.has('in')) {
    const roots = findRoots(expression, common);
    return roots.length > 0 ? roots.map((r) => `${variable} = ${show(r)}`) : [`no roots in [${from}, ${to}]`];
  }
  throw new CalcError('Expected "near <guess>" or "in <from> <to>"');
}
