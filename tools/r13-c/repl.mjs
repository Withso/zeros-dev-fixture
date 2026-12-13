#!/usr/bin/env node
// Interactive REPL over calc.mjs. Reads one line at a time from stdin.
//
//   <expression>        evaluate and print the result (also stored in `ans`)
//   name = <expression> assign a variable
//   f(x, y) = <expr>    define a function
//   !! / !n             repeat the previous line / history entry n
//   :vars :history :fmt <expr> :diff <expr> [wrt <var>]
//   :integrate <expr> from <a> to <b> :roots <expr> [from <a> to <b>]
//   :plot <expr>[; <expr> ...] [from <a> to <b>]
//   :matrix <op> <matrix> [<matrix|number>]
//   :convert <number> <unit> to <unit>
//   :factor <n> :gcd <a> <b> ... :lcm <a> <b> ...
//   :poly <op> <polynomial>[; <polynomial>]
//   :complex <expression>
//   :fit [degree <n>] <x,y; x,y; ...> [at <x>]
//   :base <number> to <base> | :base <text> from <base>
//   :bits <op> <a> [<b>]
//   :cf <expand|convergents|value|sqrt|approx|pell> <argument>
//   :series <sum|product|closed|recur|geom|arith> ...
//   :prob [table] <distribution> [at <x>]
//   :logic <table|simplify|check|equiv|dnf|cnf> <expression>
//   :date <info|add|diff|workdays|cal|easter> ...
//   :num <roman|words|ordinal|group> <number or text>
//   :graph <path|bfs|dfs|components|scc|topo|mst|cycle|bipartite> <edges> [; args]
//   :finance <fv|pv|pmt|balance|schedule|npv|irr|effective> <arguments>
//   :text <distance|diff|lcs|substring|find|palindrome|anagram|rle|unrle|caesar|rot13|vigenere|suggest> ...
//   :help :quit
//
// Options: --exact  use exact rational arithmetic (results print as 3/10)
//
// Results go to stdout, errors to stderr. The prompt and banner are only
// shown when stdin is a terminal, so piped input produces clean output.
import readline from 'node:readline';
import { pathToFileURL } from 'node:url';
import {
  parse,
  evaluate,
  evaluateExact,
  createCalculator,
  format,
  differentiate,
  integrate,
  roots,
  plot,
  Fraction,
  Matrix,
  Quantity,
  numtheory,
  Polynomial,
  evaluateComplex,
  fit,
  parsePoints,
  toBase,
  fromBase,
  baseOf,
  parseInteger,
  bits,
  continuedFraction,
  fromContinuedFraction,
  convergents,
  approximate,
  sqrtContinuedFraction,
  pell,
  formatContinuedFraction,
  formatPeriodic,
  parseContinuedFraction,
  sumSeries,
  productSeries,
  closedFormSum,
  arithmeticSum,
  geometricSum,
  recurrenceTerms,
  nthTerm,
  characteristicPolynomial,
  Distribution,
  logic,
  CalDate,
  easter,
  calendarMonth,
  toRoman,
  fromRoman,
  toWords,
  fromWords,
  ordinalWords,
  ordinalSuffix,
  formatGrouped,
  Graph,
  finance,
  strings,
} from './calc.mjs';

const HELP = [
  'Enter an expression to evaluate it, e.g. 2*(3+4) or sqrt(16) + max(1, 2, 3).',
  '  name = expr      assign a variable (the last result is always in "ans")',
  '  f(x, y) = expr   define a function',
  '  !!               repeat the previous line',
  '  !n               repeat history entry n',
  'Commands:',
  '  :vars            list variables',
  '  :history         list previous lines',
  '  :fmt expr        print expr normalised (minimal parentheses)',
  '  :diff expr       derivative of expr with respect to x (or: :diff expr wrt t)',
  '  :integrate e from a to b   integral of e (in x) from a to b',
  '  :roots e [from a to b]     roots of e (in x); default range -100 to 100',
  '  :plot e [from a to b]      ASCII plot of e (in x), default -10 to 10; use ; for several',
  '  :matrix op A [B]           exact matrix op, e.g. :matrix inv [[1,2],[3,4]]',
  '  :convert 5 km/h to m/s     convert units (exact; prints an exact fraction with --exact)',
  '  :factor n                  prime factorization of an integer (any size)',
  '  :poly op p                 exact polynomials: expand factor roots diff int eval gcd div',
  '  :complex expr              exact complex arithmetic; i is the imaginary unit',
  '  :fit [degree n] x,y; ...   exact least-squares fit, e.g. :fit 1,2; 2,4; 3,7 [at 10]',
  '  :base 1/6 to 3 | ff from 16   convert between bases 2-36 (repeating digits in parentheses)',
  '  :bits op a [b]             and or xor not shl shr popcount twos untwos on integers',
  '  :cf op arg                 continued fractions: expand convergents value sqrt approx pell',
  '  :series op ...             exact sums: sum product closed recur geom arith (see README)',
  '  :prob [table] dist [at x]  exact probabilities, e.g. :prob 2d6 at 7, :prob binomial 10 1/2',
  '  :logic op expr             boolean logic: table simplify check equiv dnf cnf, e.g. :logic table a & !b',
  '  :date op ...               calendar: info add diff workdays cal easter, e.g. :date add 2024-01-31 1 month',
  '  :num op x                  numerals: roman words ordinal group, e.g. :num roman 1994 (text converts back)',
  '  :graph op edges [; args]   graphs: path bfs dfs components scc topo mst cycle bipartite, e.g. :graph path a-b:2, b-c:3 ; a c',
  '  :finance op args           loans and interest: fv pv pmt balance schedule npv irr effective, e.g. :finance pmt 200000 6%/12 360',
  '  :text op a [; b]           strings: distance diff lcs substring find palindrome anagram rle unrle caesar rot13 vigenere suggest',
  '  :gcd a b ...               greatest common divisor (:lcm for the least common multiple)',
  '  :help            show this help',
  '  :quit            exit',
  'Options (on the command line):',
  '  --exact          exact rational arithmetic: 0.1 + 0.2 is 3/10',
];

// Exact matrix operations for `:matrix <op> A [B]`: [operand count, implementation].
const MATRIX_OPS = {
  det: [1, (a) => a.determinant()],
  trace: [1, (a) => a.trace()],
  rank: [1, (a) => a.rank()],
  transpose: [1, (a) => a.transpose()],
  inv: [1, (a) => a.inverse()],
  rref: [1, (a) => a.rref()],
  add: [2, (a, b) => a.add(Matrix.parse(b))],
  sub: [2, (a, b) => a.sub(Matrix.parse(b))],
  mul: [2, (a, b) => a.mul(b.startsWith('[') ? Matrix.parse(b) : b)],
  solve: [2, (a, b) => a.solve(Matrix.parse(b))],
  pow: [
    2,
    (a, n) => {
      if (!/^[+-]?\d+$/.test(n)) throw new Error(`exponent must be an integer, got "${n}"`);
      return a.pow(BigInt(n));
    },
  ],
};

// Exact polynomial operations for `:poly <op> <polynomial>[; <polynomial>]`.
// ":fit [degree n] x,y; x,y; ... [at x]": exact least-squares polynomial fit.
function runFit(arg) {
  let rest = arg;
  let degree = 1;
  const d = /^degree\s+(\S+)\s*/.exec(rest);
  if (d) {
    degree = Number(d[1]);
    rest = rest.slice(d[0].length);
  }
  let at = null;
  const a = /\s+at\s+(\S+)$/.exec(rest);
  if (a) {
    at = a[1];
    rest = rest.slice(0, a.index);
  }
  if (rest.trim() === '') throw new Error('usage: :fit [degree <n>] <x,y; x,y; ...> [at <x>]');
  const result = fit(parsePoints(rest), degree);
  const r2 = result.rSquared;
  const lines = [result.toString(), `r^2 = ${r2.isInteger ? r2 : `${r2} (${Number(r2.toNumber().toPrecision(6))})`}`];
  if (at !== null) lines.push(`at ${at}: ${result.predict(at)}`);
  return lines;
}

// ":base 255 to hex" / ":base ff from 16".
function runBase(arg) {
  const m = /^(.+?)\s+(to|from)\s+(\S+)$/s.exec(arg);
  if (!m) throw new Error('usage: :base <number> to <base> | :base <text> from <base>');
  const [, text, direction, base] = m;
  return [direction === 'to' ? toBase(text.trim(), baseOf(base)) : fromBase(text.trim(), baseOf(base)).toString()];
}

// ":bits and 12 10", ":bits twos -5 8", ...
function runBits(arg) {
  const [op, ...args] = arg.split(/\s+/).filter(Boolean);
  const arity = { and: 2, or: 2, xor: 2, not: 1, shl: 2, shr: 2, popcount: 1, twos: 2, untwos: 1 };
  const usage = 'usage: :bits <and|or|xor|not|shl|shr|popcount|twos|untwos> <a> [<b>]';
  if (op === undefined) throw new Error(usage);
  if (!(op in arity)) throw new Error(`unknown bit operation "${op}" (and, or, xor, not, shl, shr, popcount, twos, untwos)`);
  if (args.length !== arity[op]) throw new Error(`"${op}" takes ${arity[op]} argument${arity[op] === 1 ? '' : 's'}`);
  const result = bits[op](...args);
  if (typeof result === 'string' || typeof result === 'number') return [String(result)];
  const binary = `${result < 0n ? '-' : ''}0b${(result < 0n ? -result : result).toString(2)}`;
  return op === 'untwos' ? [String(result)] : [`${result} = ${binary}`];
}

// ":cf expand 415/93", ":cf value [4; 2, 6, 7]", ":cf sqrt 23", ":cf approx 3.14159 max 1000", ":cf pell 61".
function runCf(arg) {
  const m = /^(\S+)\s*(.*)$/s.exec(arg);
  const ops = ['expand', 'convergents', 'value', 'sqrt', 'approx', 'pell'];
  if (!m) throw new Error(`usage: :cf <${ops.join('|')}> <argument>`);
  const [, op, rest] = m;
  if (!ops.includes(op)) throw new Error(`unknown continued fraction operation "${op}" (${ops.join(', ')})`);
  if (rest === '') throw new Error(`usage: :cf ${op} <argument>`);
  switch (op) {
    case 'expand': return [formatContinuedFraction(continuedFraction(rest))];
    case 'convergents': return [convergents(rest).join(', ')];
    case 'value': return [fromContinuedFraction(parseContinuedFraction(rest)).toString()];
    case 'sqrt': return [formatPeriodic(sqrtContinuedFraction(rest))];
    case 'pell': {
      const { x, y } = pell(rest);
      return [`x = ${x}, y = ${y}`];
    }
    default: {
      const a = /^(.*\S)\s+max\s+(\S+)$/s.exec(rest);
      if (!a) throw new Error('usage: :cf approx <number> max <denominator>');
      return [approximate(a[1], a[2]).toString()];
    }
  }
}

// ":series sum k^2 for k from 1 to 10", ":series closed k^2", ":series recur 0,1 by 1,1 term 30", ...
function runSeries(arg) {
  const m = /^(\S+)\s*(.*)$/s.exec(arg);
  const ops = ['sum', 'product', 'closed', 'recur', 'geom', 'arith'];
  if (!m) throw new Error(`usage: :series <${ops.join('|')}> ...`);
  const [, op, rest] = m;
  if (!ops.includes(op)) throw new Error(`unknown series operation "${op}" (${ops.join(', ')})`);
  const list = (text) => text.split(',').map((s) => s.trim());
  switch (op) {
    case 'sum':
    case 'product': {
      const r = /^(.*?)\s+for\s+([A-Za-z_]\w*)\s+from\s+(\S+)\s+to\s+(\S+)$/s.exec(rest);
      if (!r) throw new Error(`usage: :series ${op} <expression> for <name> from <a> to <b>`);
      return [(op === 'sum' ? sumSeries : productSeries)(r[1], r[2], r[3], r[4]).toString()];
    }
    case 'closed': {
      const r = /^(.*?)(?:\s+for\s+([A-Za-z_]\w*))?$/s.exec(rest);
      if (r[1].trim() === '') throw new Error('usage: :series closed <expression> [for <name>]');
      return [`S(n) = ${closedFormSum(r[1].trim(), r[2] ?? 'k').toString('n')}`];
    }
    case 'recur': {
      const r = /^(\S+)\s+by\s+(\S+)\s+(term|first)\s+(\S+)$/.exec(rest);
      if (!r) throw new Error('usage: :series recur <a0,a1,...> by <c1,c2,...> <term|first> <n>');
      const [initial, coefficients] = [list(r[1]), list(r[2])];
      if (r[3] === 'term') return [nthTerm(initial, coefficients, r[4]).toString()];
      return [recurrenceTerms(initial, coefficients, r[4]).join(', ')];
    }
    case 'geom': {
      const parts = rest.split(/\s+/).filter(Boolean);
      if (parts.length !== 2) throw new Error('usage: :series geom <first> <ratio>');
      return [geometricSum(parts[0], parts[1]).toString()];
    }
    default: {
      const parts = rest.split(/\s+/).filter(Boolean);
      if (parts.length !== 3) throw new Error('usage: :series arith <first> <difference> <terms>');
      return [arithmeticSum(...parts).toString()];
    }
  }
}

// ":prob 2d6 at 7", ":prob binomial 10 1/2", ":prob table hyper 52 13 5".
function runProb(arg) {
  let rest = arg;
  const table = /^table\s+/.exec(rest);
  if (table) rest = rest.slice(table[0].length);
  let at = null;
  const a = /\s+at\s+(\S+)$/.exec(rest);
  if (a) {
    at = a[1];
    rest = rest.slice(0, a.index);
  }
  if (rest.trim() === '') throw new Error('usage: :prob [table] <distribution> [at <x>]');
  const dist = Distribution.parse(rest);
  if (table) return dist.entries().map(([value, p]) => `${value}: ${p}`);
  const lines = [];
  if (at !== null) {
    lines.push(`P(X = ${at}) = ${dist.pmf(at)}`, `P(X <= ${at}) = ${dist.cdf(at)}`, `P(X >= ${at}) = ${dist.atLeast(at)}`);
  }
  lines.push(`mean = ${dist.mean()}, variance = ${dist.variance()}`);
  return lines;
}

// ":logic table a & b", ":logic simplify ...", ":logic check ...", ":logic equiv a -> b ; !a | b".
function runLogic(arg) {
  const m = /^(\S+)\s*(.*)$/s.exec(arg);
  const ops = ['table', 'simplify', 'check', 'equiv', 'dnf', 'cnf'];
  if (!m) throw new Error(`usage: :logic <${ops.join('|')}> <expression>`);
  const [, op, rest] = m;
  if (!ops.includes(op)) throw new Error(`unknown logic operation "${op}" (${ops.join(', ')})`);
  if (rest === '') throw new Error(`usage: :logic ${op} <expression>`);
  const show = (assignment) => Object.entries(assignment).map(([k, v]) => `${k}=${v ? 1 : 0}`).join(', ');
  switch (op) {
    case 'table': return logic.formatTruthTable(logic.truthTable(rest)).split('\n');
    case 'simplify': return [logic.simplify(rest)];
    case 'dnf': return [logic.canonicalDNF(rest)];
    case 'cnf': return [logic.canonicalCNF(rest)];
    case 'check': {
      if (logic.isTautology(rest)) return ['tautology (always true)'];
      if (logic.isContradiction(rest)) return ['contradiction (always false)'];
      const count = logic.minterms(rest).length;
      const total = 2 ** logic.variables(rest).length;
      return [`satisfiable: true for ${count} of ${total} assignments, e.g. ${show(logic.satisfy(rest))}`];
    }
    default: {
      const parts = rest.split(';');
      if (parts.length !== 2) throw new Error('usage: :logic equiv <expression> ; <expression>');
      const diff = logic.counterexample(parts[0], parts[1]);
      return [diff === null ? 'equivalent' : `not equivalent: they differ at ${diff && Object.keys(diff).length ? show(diff) : '(no variables)'}`];
    }
  }
}

// ":date info 2024-02-29", ":date add 2024-01-31 1 month", ":date diff a b", ":date cal 2024 2", ":date easter 2024".
function runDate(arg) {
  const [op, ...args] = arg.split(/\s+/).filter(Boolean);
  const ops = { info: 1, add: 3, diff: 2, workdays: 2, cal: 2, easter: 1 };
  if (op === undefined) throw new Error(`usage: :date <${Object.keys(ops).join('|')}> ...`);
  if (!(op in ops)) throw new Error(`unknown date operation "${op}" (${Object.keys(ops).join(', ')})`);
  if (args.length !== ops[op]) throw new Error(`usage: :date ${{ info: 'info <date>', add: 'add <date> <n> <day|week|month|year>', diff: 'diff <date> <date>', workdays: 'workdays <date> <date>', cal: 'cal <year> <month>', easter: 'easter <year>' }[op]}`);
  const plural = (n, word) => `${n} ${word}${Math.abs(n) === 1 ? '' : 's'}`;
  switch (op) {
    case 'info': {
      const d = CalDate.parse(args[0]);
      const { year, week } = d.isoWeek();
      return [`${d.weekdayName} ${d}, day ${d.dayOfYear} of ${d.isLeapYear ? 366 : 365}, ISO week ${year}-W${String(week).padStart(2, '0')}`];
    }
    case 'add': {
      const n = Number(args[1]);
      const unit = args[2].toLowerCase().replace(/s$/, '');
      const d = CalDate.parse(args[0]);
      if (!Number.isInteger(n)) throw new Error(`"${args[1]}" is not a whole number`);
      const fns = { day: () => d.addDays(n), week: () => d.addDays(7 * n), month: () => d.addMonths(n), year: () => d.addYears(n) };
      if (!fns[unit]) throw new Error(`unknown unit "${args[2]}" (day, week, month, year)`);
      return [String(fns[unit]())];
    }
    case 'diff': {
      const diff = CalDate.parse(args[0]).difference(args[1]);
      const parts = [['year', diff.years], ['month', diff.months], ['day', diff.days]].filter(([, v]) => v > 0).map(([w, v]) => plural(v, w));
      if (diff.total === 0) return ['0 days'];
      return [`${plural(diff.total, 'day')} (${diff.negative ? 'earlier by ' : ''}${parts.join(', ') || '0 days'})`];
    }
    case 'workdays':
      return [String(CalDate.parse(args[0]).workdaysUntil(args[1]))];
    case 'cal':
      return calendarMonth(Number(args[0]), Number(args[1])).split('\n');
    default:
      return [`${easter(Number(args[0]))}`];
  }
}

// ":num roman 1994", ":num roman MCMXCIV", ":num words 123", ":num words one hundred twenty-three", ":num ordinal 42", ":num group 1234567".
function runNum(arg) {
  const m = /^(\S+)\s*(.*)$/s.exec(arg);
  const ops = ['roman', 'words', 'ordinal', 'group'];
  if (!m) throw new Error(`usage: :num <${ops.join('|')}> <number or text>`);
  const [, op, rest] = m;
  if (!ops.includes(op)) throw new Error(`unknown numeral operation "${op}" (${ops.join(', ')})`);
  if (rest === '') throw new Error(`usage: :num ${op} <${op === 'ordinal' || op === 'group' ? 'integer' : 'number or text'}>`);
  const isInteger = /^[+-]?\d+$/.test(rest);
  switch (op) {
    case 'roman': return [isInteger ? toRoman(rest) : String(fromRoman(rest))];
    case 'words': return [isInteger ? toWords(rest) : String(fromWords(rest))];
    case 'ordinal':
      if (!isInteger) throw new Error('usage: :num ordinal <integer>');
      return [`${ordinalSuffix(rest)} (${ordinalWords(rest)})`];
    default:
      if (!isInteger) throw new Error('usage: :num group <integer>');
      return [formatGrouped(rest)];
  }
}

// ":graph path a-b:2, b-c:3, a-c:10 ; a c", ":graph topo a->b, b->c", ":graph mst a-b:1, b-c:2, a-c:3".
function runGraph(arg) {
  const m = /^(\S+)\s*(.*)$/s.exec(arg);
  const arity = { path: 2, bfs: 1, dfs: 1, components: 0, scc: 0, topo: 0, mst: 0, cycle: 0, bipartite: 0 };
  const names = Object.keys(arity).join('|');
  if (!m) throw new Error(`usage: :graph <${names}> <edges> [; args]`);
  const [, op, rest] = m;
  if (!(op in arity)) throw new Error(`unknown graph operation "${op}" (${names.replaceAll('|', ', ')})`);
  const [text, ...tail] = rest.split(';');
  const args = tail.join(' ').split(/\s+/).filter(Boolean);
  if (text.trim() === '') throw new Error(`usage: :graph ${op} <edges>${arity[op] ? ' ; <' + (op === 'path' ? 'from> <to' : 'start') + '>' : ''}`);
  if (args.length !== arity[op]) throw new Error(`"${op}" needs ${arity[op] === 0 ? 'no arguments after ";"' : `${arity[op]} node name${arity[op] === 1 ? '' : 's'} after ";"`}`);
  const g = Graph.parse(text);
  const set = (nodes) => `{${nodes.join(', ')}}`;
  switch (op) {
    case 'path': {
      const r = g.shortestPath(args[0], args[1]);
      return [r ? `${r.path.join(' -> ')} (distance ${r.distance})` : `no path from ${args[0]} to ${args[1]}`];
    }
    case 'bfs': return [g.bfs(args[0]).join(', ')];
    case 'dfs': return [g.dfs(args[0]).join(', ')];
    case 'components': return g.components().map(set);
    case 'scc': return g.stronglyConnected().map(set);
    case 'topo': return [g.topologicalSort().join(', ')];
    case 'cycle': {
      const c = g.findCycle();
      return [c ? `cycle: ${c.join(g.directed ? ' -> ' : ' - ')}` : 'no cycle'];
    }
    case 'mst': {
      const t = g.minimumSpanningTree();
      return [...t.edges.map((e) => `${e.from}-${e.to} (${e.weight})`), `total weight: ${t.weight}${t.trees > 1 ? ` (a forest of ${t.trees} trees)` : ''}`];
    }
    default: {
      const parts = g.bipartition();
      return [parts ? `bipartite: ${set(parts[0])} | ${set(parts[1])}` : 'not bipartite (it has an odd cycle)'];
    }
  }
}

// ":finance pmt 200000 6%/12 360", ":finance fv 1000 5% 10", ":finance schedule 1000 1% 3", ":finance irr -100,110".
function runFinance(arg) {
  const [op, ...args] = arg.split(/\s+/).filter(Boolean);
  const usage = {
    fv: 'fv <principal> <rate> <periods>',
    pv: 'pv <future value> <rate> <periods>',
    pmt: 'pmt <principal> <rate> <periods>',
    balance: 'balance <principal> <rate> <periods> <paid>',
    schedule: 'schedule <principal> <rate> <periods> [rows]',
    npv: 'npv <rate> <cash flow>,<cash flow>,...',
    irr: 'irr <cash flow>,<cash flow>,...',
    effective: 'effective <nominal rate> <times per year>',
  };
  if (op === undefined) throw new Error(`usage: :finance <${Object.keys(usage).join('|')}> <arguments>`);
  if (!(op in usage)) throw new Error(`unknown finance operation "${op}" (${Object.keys(usage).join(', ')})`);
  const counts = { fv: [3, 3], pv: [3, 3], pmt: [3, 3], balance: [4, 4], schedule: [3, 4], npv: [2, 99], irr: [1, 99], effective: [2, 2] }[op];
  if (args.length < counts[0] || args.length > counts[1]) throw new Error(`usage: :finance ${usage[op]}`);
  const money = (v) => finance.formatMoney(v);
  const flows = (list) => list.join(' ').split(/[,\s]+/).filter(Boolean);
  switch (op) {
    case 'fv': return [money(finance.futureValue(args[0], args[1], args[2]))];
    case 'pv': return [money(finance.presentValue(args[0], args[1], args[2]))];
    case 'pmt': {
      const payment = finance.annuityPayment(args[0], args[1], args[2]);
      const total = payment.mul(Number(args[2]));
      return [`payment: ${money(payment)}`, `total paid: ${money(total)}`, `total interest: ${money(total.sub(args[0]))}`];
    }
    case 'balance': return [money(finance.loanBalance(args[0], args[1], args[2], args[3]))];
    case 'schedule': {
      const rows = finance.amortization(args[0], args[1], args[2], { cents: true });
      const limit = args[3] === undefined ? 12 : Number(args[3]);
      if (!Number.isInteger(limit) || limit < 1) throw new Error('rows must be a positive integer');
      const table = [['n', 'payment', 'interest', 'principal', 'balance'], ...rows.slice(0, limit).map((r) => [String(r.period), money(r.payment), money(r.interest), money(r.principal), money(r.balance)])];
      const widths = table[0].map((_, c) => Math.max(...table.map((row) => row[c].length)));
      const lines = table.map((row) => row.map((cell, c) => cell.padStart(widths[c])).join('  '));
      if (limit < rows.length) lines.push(`... ${rows.length - limit} more payments`);
      return lines;
    }
    case 'npv': return [money(finance.npv(args[0], flows(args.slice(1))))];
    case 'irr': return [`${(finance.irr(flows(args)) * 100).toFixed(4)}% per period`];
    default: return [`${finance.formatMoney(finance.effectiveRate(args[0], args[1]).mul(100), { decimals: 6, group: false })}%`];
  }
}

// ":text distance kitten ; sitting", ":text caesar Hello ; 3", ":text rot13 Hello", ":text suggest pln ; plot plan poly".
function runText(arg) {
  const m = /^(\S+)\s*(.*)$/s.exec(arg);
  // Each operation takes one text (the whole rest of the line) or two texts separated by ";".
  const ops = {
    distance: '<a> ; <b>', diff: '<a> ; <b>', lcs: '<a> ; <b>', substring: '<a> ; <b>', find: '<pattern> ; <text>',
    palindrome: '<text>', anagram: '<a> ; <b>', rle: '<text>', unrle: '<text>', caesar: '<text> ; <shift>',
    rot13: '<text>', vigenere: '<text> ; <key>', unvigenere: '<text> ; <key>', suggest: '<word> ; <candidate> <candidate> ...',
  };
  const names = Object.keys(ops).join('|');
  if (!m) throw new Error(`usage: :text <${names}> <text> [; <text>]`);
  const [, op, rest] = m;
  if (!(op in ops)) throw new Error(`unknown text operation "${op}" (${names.replaceAll('|', ', ')})`);
  const two = ops[op].includes(';');
  const parts = two ? rest.split(';').map((p) => p.trim()) : [rest.trim()];
  if (parts.length !== (two ? 2 : 1) || (!two && parts[0] === '') || (two && parts.join('') === '')) {
    throw new Error(`usage: :text ${op} ${ops[op]}`);
  }
  const [a, b] = parts;
  const yes = (v) => (v ? 'yes' : 'no');
  switch (op) {
    case 'distance': return [`${strings.levenshtein(a, b)} (with swaps: ${strings.damerauLevenshtein(a, b)})`];
    case 'diff': {
      const ops2 = strings.editOperations(a, b);
      const edits = ops2.filter((o) => o.op !== 'keep').length;
      return [`${edits} edit${edits === 1 ? '' : 's'}: ${strings.describeEdits(ops2)}`];
    }
    case 'lcs': return [JSON.stringify(strings.lcs(a, b))];
    case 'substring': {
      const r = strings.longestCommonSubstring(a, b);
      return [r.text === '' ? 'no common substring' : `${JSON.stringify(r.text)} at ${r.startA} and ${r.startB}`];
    }
    case 'find': {
      const found = strings.findAll(a, b);
      return [found.length === 0 ? 'not found' : `${found.length} match${found.length === 1 ? '' : 'es'} at ${found.join(', ')}`];
    }
    case 'palindrome': return [strings.isPalindrome(a) ? 'yes' : `no (longest palindromic substring: ${JSON.stringify(strings.longestPalindrome(a))})`];
    case 'anagram': return [yes(strings.isAnagram(a, b))];
    case 'rle': return [strings.rle(a)];
    case 'unrle': return [strings.unrle(a)];
    case 'caesar': {
      if (!/^[+-]?\d+$/.test(b)) throw new Error(`"${b}" is not a whole number`);
      return [strings.caesar(a, Number(b))];
    }
    case 'rot13': return [strings.rot13(a)];
    case 'vigenere': return [strings.vigenere(a, b)];
    case 'unvigenere': return [strings.vigenere(a, b, { decrypt: true })];
    default: {
      const matches = strings.closestMatches(a, b.split(/\s+/).filter(Boolean));
      return [matches.length === 0 ? 'no close matches' : matches.join(', ')];
    }
  }
}

function runPoly(op, arg) {
  const P = (text) => Polynomial.parse(text);
  const pair = () => {
    const parts = arg.split(';');
    if (parts.length !== 2) throw new Error(`"${op}" needs two polynomials separated by ";"`);
    return parts.map(P);
  };
  if (!['expand', 'factor', 'roots', 'diff', 'int', 'eval', 'gcd', 'div'].includes(op)) {
    throw new Error(`unknown polynomial operation "${op}" (expand, factor, roots, diff, int, eval, gcd, div)`);
  }
  if (arg === '') throw new Error(`usage: :poly ${op} <polynomial>`);
  switch (op) {
    case 'expand': return [P(arg).toString()];
    case 'factor': return [P(arg).toFactoredString()];
    case 'diff': return [P(arg).derivative().toString()];
    case 'int': return [P(arg).integral().toString()];
    case 'roots': {
      const roots = P(arg).rationalRoots();
      return [roots.length === 0 ? '(no rational roots)' : roots.map(({ root, multiplicity }) => (multiplicity > 1 ? `${root} (x${multiplicity})` : `${root}`)).join(', ')];
    }
    case 'eval': {
      const m = /^(.*)\s+at\s+(\S+)$/s.exec(arg);
      if (!m) throw new Error('usage: :poly eval <polynomial> at <value>');
      return [P(m[1]).evaluate(m[2]).toString()];
    }
    case 'gcd': return [pair().reduce((a, b) => a.gcd(b)).toString()];
    default: {
      const [a, b] = pair();
      const { quotient, remainder } = a.divmod(b);
      return [`quotient: ${quotient}`, `remainder: ${remainder}`];
    }
  }
}

function runMatrix(op, operands) {
  const spec = Object.hasOwn(MATRIX_OPS, op) ? MATRIX_OPS[op] : undefined;
  if (!spec) throw new Error(`unknown matrix operation "${op}" (${Object.keys(MATRIX_OPS).join(', ')})`);
  const [count, fn] = spec;
  if (operands.length !== count) {
    throw new Error(`"${op}" needs ${count} operand${count === 1 ? '' : 's'}, got ${operands.length}`);
  }
  const result = fn(Matrix.parse(operands[0]), ...operands.slice(1));
  return result instanceof Matrix ? result.pretty() : String(result);
}

const RANGE = /^(.*?)\s+from\s+(\S+)\s+to\s+(\S+)$/s;
const ASSIGNMENT = /^([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/;

// Trim floating-point noise for display (0.1 + 0.2 shows as 0.3). Exact
// values (Fractions) print as "3/10" or "5".
export function formatNumber(n) {
  if (n instanceof Fraction) return n.toString();
  return String(Number(n.toPrecision(15)));
}

// Numeric results are shown to 10 significant digits (root finding and
// integration are only accurate to about 1e-12).
const formatApprox = (n) => String(Number(n.toPrecision(10)));

// Holds the calculator state and history. `handle(line)` returns
// { out: string[], err: string[], quit: boolean } for one input line.
export function createSession({ exact = false } = {}) {
  const calc = createCalculator({}, { exact });
  const evalAst = exact ? evaluateExact : evaluate;
  const parseLine = (text) => parse(text, { raw: exact });
  // Variables as plain numbers, for the numeric commands (Fractions are converted).
  const numericVars = () =>
    Object.fromEntries(Object.entries(calc.vars).map(([k, v]) => [k, v instanceof Fraction ? v.toNumber() : v]));
  const history = [];

  function runLine(line) {
    const assign = ASSIGNMENT.exec(line);
    if (assign) {
      const [, name, rhs] = assign;
      const value = evalAst(parseLine(rhs), calc.vars, calc.functions);
      if (value === undefined) {
        throw new Error('cannot assign a function definition to a variable');
      }
      calc.vars[name] = value;
      return `${name} = ${formatNumber(value)}`;
    }
    const ast = parseLine(line);
    const value = evalAst(ast, calc.vars, calc.functions);
    if (ast.type === 'def') {
      return `defined ${ast.name}(${ast.params.join(', ')})`;
    }
    calc.vars.ans = value;
    return formatNumber(value);
  }

  function handle(rawLine) {
    const out = [];
    const err = [];
    let line = rawLine.trim();
    if (line === '') return { out, err, quit: false };

    if (line.startsWith(':')) {
      switch (line.split(/\s+/)[0]) {
        case ':quit':
          return { out, err, quit: true };
        case ':help':
          out.push(...HELP);
          break;
        case ':vars': {
          const names = Object.keys(calc.vars).sort();
          if (names.length === 0) out.push('(no variables)');
          for (const name of names) out.push(`${name} = ${formatNumber(calc.vars[name])}`);
          break;
        }
        case ':fmt': {
          const text = line.slice(':fmt'.length).trim();
          if (text === '') {
            err.push('error: usage: :fmt <expression>');
            break;
          }
          try {
            out.push(format(parse(text, { raw: true })));
          } catch (e) {
            err.push(`error: ${e.message}`);
          }
          break;
        }
        case ':diff': {
          const m = /^(.*?)(?:\s+wrt\s+([A-Za-z_][A-Za-z0-9_]*))?$/s.exec(line.slice(':diff'.length).trim());
          if (m[1] === '') {
            err.push('error: usage: :diff <expression> [wrt <variable>]');
            break;
          }
          try {
            out.push(format(differentiate(parse(m[1], { raw: true }), m[2] ?? 'x')));
          } catch (e) {
            err.push(`error: ${e.message}`);
          }
          break;
        }
        case ':integrate':
        case ':roots': {
          const command = line.split(/\s+/)[0];
          const rest = line.slice(command.length).trim();
          const range = RANGE.exec(rest);
          const exprText = range ? range[1] : rest;
          if (exprText === '' || (command === ':integrate' && !range)) {
            err.push(
              command === ':integrate'
                ? 'error: usage: :integrate <expression> from <a> to <b>'
                : 'error: usage: :roots <expression> [from <a> to <b>]',
            );
            break;
          }
          try {
            const vars = numericVars();
            const options = { vars, functions: calc.functions };
            const bound = (text) => evaluate(parse(text), vars, calc.functions);
            if (command === ':integrate') {
              out.push(formatApprox(integrate(exprText, bound(range[2]), bound(range[3]), options)));
            } else {
              const span = range ? { from: bound(range[2]), to: bound(range[3]) } : {};
              const found = roots(exprText, { ...options, ...span });
              out.push(found.length === 0 ? '(no roots)' : found.map(formatApprox).join(', '));
            }
          } catch (e) {
            err.push(`error: ${e.message}`);
          }
          break;
        }
        case ':plot': {
          const rest = line.slice(':plot'.length).trim();
          const range = RANGE.exec(rest);
          const exprText = range ? range[1] : rest;
          if (exprText === '') {
            err.push('error: usage: :plot <expression>[; <expression> ...] [from <a> to <b>]');
            break;
          }
          try {
            const vars = numericVars();
            const bound = (text) => evaluate(parse(text), vars, calc.functions);
            const span = range ? { from: bound(range[2]), to: bound(range[3]) } : {};
            const exprs = exprText.split(';').map((e) => e.trim());
            out.push(...plot(exprs, { vars, functions: calc.functions, ...span }).split('\n'));
          } catch (e) {
            err.push(`error: ${e.message}`);
          }
          break;
        }
        case ':matrix': {
          const [op, ...operands] = [...line.slice(':matrix'.length).matchAll(/\[\[.*?\]\]|\S+/g)].map((m) => m[0]);
          if (op === undefined) {
            err.push('error: usage: :matrix <op> <matrix> [<matrix|number>]');
            break;
          }
          try {
            out.push(...runMatrix(op, operands).split('\n'));
          } catch (e) {
            err.push(`error: ${e.message}`);
          }
          break;
        }
        case ':convert': {
          const m = /^(.+?)\s+to\s+(.+)$/s.exec(line.slice(':convert'.length).trim());
          if (!m) {
            err.push('error: usage: :convert <number> <unit> to <unit>');
            break;
          }
          try {
            const result = Quantity.parse(m[1]).to(m[2].trim());
            out.push(exact ? result.toString() : `${formatApprox(result.toNumber())} ${result.unit}`);
          } catch (e) {
            err.push(`error: ${e.message}`);
          }
          break;
        }
        case ':factor':
        case ':gcd':
        case ':lcm': {
          const command = line.split(/\s+/)[0];
          const args = line.slice(command.length).trim().split(/\s+/).filter(Boolean);
          const needed = command === ':factor' ? args.length === 1 : args.length >= 2;
          if (!needed) {
            err.push(command === ':factor' ? 'error: usage: :factor <integer>' : `error: usage: ${command} <integer> <integer> ...`);
            break;
          }
          try {
            out.push(
              command === ':factor'
                ? numtheory.formatFactorization(args[0])
                : String((command === ':gcd' ? numtheory.gcd : numtheory.lcm)(...args)),
            );
          } catch (e) {
            err.push(`error: ${e.message}`);
          }
          break;
        }
        case ':poly': {
          const m = /^(\S+)\s*(.*)$/s.exec(line.slice(':poly'.length).trim());
          if (!m) {
            err.push('error: usage: :poly <op> <polynomial>[; <polynomial>]');
            break;
          }
          try {
            out.push(...runPoly(m[1], m[2].trim()));
          } catch (e) {
            err.push(`error: ${e.message}`);
          }
          break;
        }
        case ':text': {
          try {
            out.push(...runText(line.slice(':text'.length).trim()));
          } catch (e) {
            err.push(`error: ${e.message}`);
          }
          break;
        }
        case ':finance': {
          try {
            out.push(...runFinance(line.slice(':finance'.length).trim()));
          } catch (e) {
            err.push(`error: ${e.message}`);
          }
          break;
        }
        case ':graph': {
          try {
            out.push(...runGraph(line.slice(':graph'.length).trim()));
          } catch (e) {
            err.push(`error: ${e.message}`);
          }
          break;
        }
        case ':num': {
          try {
            out.push(...runNum(line.slice(':num'.length).trim()));
          } catch (e) {
            err.push(`error: ${e.message}`);
          }
          break;
        }
        case ':date': {
          try {
            out.push(...runDate(line.slice(':date'.length).trim()));
          } catch (e) {
            err.push(`error: ${e.message}`);
          }
          break;
        }
        case ':logic': {
          try {
            out.push(...runLogic(line.slice(':logic'.length).trim()));
          } catch (e) {
            err.push(`error: ${e.message}`);
          }
          break;
        }
        case ':prob': {
          try {
            out.push(...runProb(line.slice(':prob'.length).trim()));
          } catch (e) {
            err.push(`error: ${e.message}`);
          }
          break;
        }
        case ':series': {
          try {
            out.push(...runSeries(line.slice(':series'.length).trim()));
          } catch (e) {
            err.push(`error: ${e.message}`);
          }
          break;
        }
        case ':cf': {
          try {
            out.push(...runCf(line.slice(':cf'.length).trim()));
          } catch (e) {
            err.push(`error: ${e.message}`);
          }
          break;
        }
        case ':base':
        case ':bits': {
          try {
            const cmd = line.split(/\s+/)[0];
            const run = cmd === ':base' ? runBase : runBits;
            out.push(...run(line.slice(cmd.length).trim()));
          } catch (e) {
            err.push(`error: ${e.message}`);
          }
          break;
        }
        case ':fit': {
          try {
            out.push(...runFit(line.slice(':fit'.length).trim()));
          } catch (e) {
            err.push(`error: ${e.message}`);
          }
          break;
        }
        case ':complex': {
          const text = line.slice(':complex'.length).trim();
          if (text === '') {
            err.push('error: usage: :complex <expression>');
            break;
          }
          try {
            const ast = parse(text, { raw: true });
            const value = evaluateComplex(ast, numericVars(), calc.functions);
            out.push(ast.type === 'def' ? `defined ${ast.name}(${ast.params.join(', ')})` : value.toString());
          } catch (e) {
            err.push(`error: ${e.message}`);
          }
          break;
        }
        case ':history':
          if (history.length === 0) out.push('(no history)');
          history.forEach((h, i) => out.push(`${i + 1}: ${h}`));
          break;
        default:
          err.push(`error: unknown command "${line.split(/\s+/)[0]}" (try :help)`);
      }
      return { out, err, quit: false };
    }

    if (line === '!!' || /^!\d+$/.test(line)) {
      const index = line === '!!' ? history.length : Number(line.slice(1));
      const entry = history[index - 1];
      if (entry === undefined) {
        err.push(`error: no such history entry "${line}"`);
        return { out, err, quit: false };
      }
      out.push(`> ${entry}`);
      line = entry;
    }

    history.push(line);
    try {
      out.push(runLine(line));
    } catch (e) {
      err.push(`error: ${e.message}`);
    }
    return { out, err, quit: false };
  }

  return { handle, calc, history };
}

export async function main({
  input = process.stdin,
  output = process.stdout,
  errput = process.stderr,
  exact = false,
} = {}) {
  const session = createSession({ exact });
  const interactive = Boolean(input.isTTY);
  const rl = readline.createInterface({ input, output, terminal: interactive, prompt: '> ' });
  if (interactive) {
    output.write(`calc REPL${exact ? ' (exact)' : ''} - type :help for commands, :quit to exit\n`);
    rl.prompt();
  }
  for await (const line of rl) {
    const { out, err, quit } = session.handle(line);
    for (const l of out) output.write(`${l}\n`);
    for (const l of err) errput.write(`${l}\n`);
    if (quit) break;
    if (interactive) rl.prompt();
  }
  rl.close();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const unknown = args.filter((a) => a !== '--exact');
  if (unknown.length > 0) {
    console.error(`error: unknown option "${unknown[0]}"\nusage: node repl.mjs [--exact]`);
    process.exitCode = 1;
  } else {
    await main({ exact: args.includes('--exact') });
  }
}
