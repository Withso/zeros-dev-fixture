// REPL analysis commands: :fmt, :d, :solve, :table, :plot, :int, :taylor, :expand, :roots, :convert, :factor, :gcd, :lcm and :prime.
//
// Syntax: the expression comes first, then ";"-separated clauses (a semicolon keeps
// the clause words from clashing with variable names):
//
//   :fmt   <expr>
//   :d     <expr> [; wrt <var>]
//   :solve <expr or equation> ; near <guess>     |   ; in <from> <to>     [; wrt <var>]
//   :table <expr> [; in <from> <to>] [; steps <n>] [; wrt <var>]
//   :plot  <expr> [; in <from> <to>] [; size <w> <h>] [; y <min> <max>] [; wrt <var>]
//   :int   <expr> ; in <from> <to> [; wrt <var>]
//   :taylor <expr> [; order <n>] [; at <point>] [; float] [; wrt <var>]
//   :expand <expr> [; wrt <var>]              exact expansion of a polynomial expression
//   :roots  <expr or equation> [; wrt <var>]  factored form and every rational root
//   :convert <number> <unit> to <unit>        exact unit conversion (no clauses)
//   :factor <n> | :prime <n> | :gcd <a> <b> ... | :lcm <a> <b> ...   integers of any size (no clauses)
//
// Numeric commands use floating point, with the REPL's variables and functions in scope;
// :taylor computes exact coefficients unless given the "float" clause.

import { CalcError } from './errors.mjs';
import { Fraction } from './fraction.mjs';
import { prettify } from './format.mjs';
import { derivative } from './derivative.mjs';
import { findRoots, newton } from './solve.mjs';
import { plot, table } from './plot.mjs';
import { integrate, taylor } from './calculus.mjs';
import { Quantity, formatValue } from './units.mjs';
import { Polynomial } from './polynomial.mjs';
import { factorize, factorString, gcd, isPrime, lcm, nextPrime, toBigInt } from './number-theory.mjs';

const CLAUSE_ARITY = { in: 2, near: 1, size: 2, wrt: 1, steps: 1, y: 2, order: 1, at: 1, float: 0 };
const ALLOWED = {
  fmt: [],
  d: ['wrt'],
  solve: ['near', 'in', 'wrt'],
  table: ['in', 'steps', 'wrt'],
  plot: ['in', 'size', 'y', 'wrt'],
  int: ['in', 'wrt'],
  taylor: ['order', 'at', 'float', 'wrt'],
  expand: ['wrt'],
  roots: ['wrt'],
  convert: [],
  factor: [],
  prime: [],
  gcd: [],
  lcm: [],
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

// Variables as exact constants for :expand and :roots (numbers go through their shortest decimal form).
function exactVars(vars) {
  const result = Object.create(null);
  for (const name of Object.keys(vars)) {
    const value = vars[name];
    if (value instanceof Fraction || (typeof value === 'number' && Number.isFinite(value))) result[name] = value;
  }
  return result;
}

function rootsReport(polynomial, variable) {
  if (polynomial.isZero()) throw new CalcError('The zero polynomial has every number as a root');
  const { factors, rest } = polynomial.factorLinear();
  const lines = [polynomial.factorString(variable)];
  lines.push(
    factors.length === 0
      ? 'no rational roots'
      : `roots: ${factors.map(({ root, multiplicity }) => `${root}${multiplicity > 1 ? ` (multiplicity ${multiplicity})` : ''}`).join(', ')}`,
  );
  if (rest.degree > 0) lines.push(`remaining factor without rational roots: ${rest.primitive().toString(variable)}`);
  return lines;
}

/** Runs a tool command and returns the output lines. Throws on bad input. */
export function runTool(command, rest, { vars, functions }) {
  const [expression, ...parts] = rest.split(';').map((part) => part.trim());
  const clauses = parseClauses(command, parts);
  if (command === 'fmt') return [prettify(expression)];
  if (command === 'factor' || command === 'prime' || command === 'gcd' || command === 'lcm') {
    const args = expression.split(/\s+/).filter(Boolean);
    if (command === 'gcd' || command === 'lcm') {
      if (args.length < 2) throw new CalcError('Expected at least two integers');
      return [String((command === 'gcd' ? gcd : lcm)(...args))];
    }
    if (args.length !== 1) throw new CalcError('Expected exactly one integer');
    if (command === 'prime') {
      const n = toBigInt(args[0], '"n"');
      return [isPrime(n) ? `${n} is prime` : `${n} is not prime; the next prime is ${nextPrime(n)}`];
    }
    const n = toBigInt(args[0], '"n"');
    const factors = factorize(n);
    return [`${n} = ${factorString(n)}${factors.length === 1 && factors[0][1] === 1n ? ' (prime)' : ''}`];
  }
  if (command === 'convert') {
    const match = /^(.*?)\s+to\s+(.+)$/s.exec(expression);
    if (match === null) throw new CalcError('Expected "<value> <unit> to <unit>"');
    const target = match[2].trim();
    return [formatValue(Quantity.parse(match[1]).to(target), target)];
  }

  const variable = clauses.get('wrt')?.[0] ?? 'x';
  if (command === 'expand' || command === 'roots') {
    const sides = expression.split('=');
    if (sides.length > 2) throw new CalcError('Expected at most one "=" in the equation');
    const source = command === 'roots' && sides.length === 2 ? `(${sides[0]}) - (${sides[1]})` : expression;
    if (command === 'expand' && sides.length > 1) throw new CalcError(':expand takes an expression, not an equation');
    const polynomial = Polynomial.parse(source, variable, exactVars(vars));
    if (command === 'expand') return [polynomial.toString(variable)];
    return rootsReport(polynomial, variable);
  }
  if (command === 'd') return [derivative(expression, variable)];

  if (command === 'taylor') {
    const text = taylor(expression, {
      variable,
      vars,
      funcs: functions,
      exact: !clauses.has('float'),
      ...(clauses.has('order') && { order: clauses.get('order')[0] }),
      ...(clauses.has('at') && { at: clauses.get('at')[0] }),
    });
    return [text];
  }
  if (command === 'int' && !clauses.has('in')) throw new CalcError('Expected "in <from> <to>"');

  const [from, to] = clauses.get('in') ?? [-10, 10];
  const common = { variable, vars: floatVars(vars), funcs: functions, from, to };

  if (command === 'int') return [show(integrate(expression, common))];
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
