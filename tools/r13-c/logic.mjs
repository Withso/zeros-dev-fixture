// Boolean logic: parsing, truth tables, equivalence and exact minimisation.
//
//   parseLogic('a & (b | !c) -> d')     AST        and/or/not/xor/implies/iff, true/false/1/0
//   formatLogic(ast)                    'a & (b | !c) -> d'    minimal parentheses
//   truthTable('a ^ b')                 { variables, rows: [{ values, result }] }, formatTruthTable(table)
//   isTautology / isContradiction / isSatisfiable / satisfy(text)    decisions by enumeration
//   equivalent('a -> b', '!a | b')      counterexample(a, b) gives a differing assignment or null
//   minterms(text)                      row numbers where the expression is true (first variable = top bit)
//   simplify(text)                      minimal sum of products (Quine-McCluskey): 'a & b | a & !b' -> 'a'
//   canonicalDNF(text) / canonicalCNF(text)
//
// Syntax: `!` `~` `not` | `&` `&&` `and` | `^` `xor` | `|` `||` `or` | `->` `=>` `implies` | `<->` `<=>` `==` `iff`.
// From tightest to loosest: not, and, xor, or, implies (right-associative), iff.
export class LogicError extends Error {
  constructor(message) {
    super(message);
    this.name = 'LogicError';
  }
}

export const MAX_LENGTH = 10_000;
export const MAX_DEPTH = 200;
export const MAX_TABLE_VARS = 12; // truth tables, minterms, simplify
export const MAX_CHECK_VARS = 20; // tautology / satisfiability / equivalence checks

// ------------------------------------------------------------------ tokenizer

const SYMBOL = /<->|<=>|->|=>|&&|\|\||==|[!~&|^()]/y;
const WORD = /[A-Za-z_][A-Za-z_0-9]*/y;
const BIT = /[01](?![A-Za-z_0-9.])/y;
const SYMBOL_ALIASES = { '~': '!', '&&': '&', '||': '|', '=>': '->', '<=>': '<->', '==': '<->' };
const KEYWORDS = { and: '&', or: '|', not: '!', xor: '^', implies: '->', iff: '<->' };

function readToken(text, i) {
  SYMBOL.lastIndex = i;
  let m = SYMBOL.exec(text);
  if (m) return { length: m[0].length, token: { type: 'op', value: SYMBOL_ALIASES[m[0]] ?? m[0] } };
  BIT.lastIndex = i;
  m = BIT.exec(text);
  if (m) return { length: 1, token: { type: 'const', value: m[0] === '1' } };
  WORD.lastIndex = i;
  m = WORD.exec(text);
  if (!m) return null;
  const lower = m[0].toLowerCase();
  let token;
  if (lower === 'true' || lower === 'false') token = { type: 'const', value: lower === 'true' };
  else if (KEYWORDS[lower]) token = { type: 'op', value: KEYWORDS[lower] };
  else token = { type: 'var', value: m[0] };
  return { length: m[0].length, token };
}

function tokenize(text) {
  if (typeof text !== 'string') throw new TypeError('expression must be a string');
  if (text.length > MAX_LENGTH) throw new LogicError(`Expression is longer than ${MAX_LENGTH} characters`);
  const tokens = [];
  let i = 0;
  while (i < text.length) {
    if (/\s/.test(text[i])) {
      i++;
      continue;
    }
    const read = readToken(text, i);
    if (!read) throw new LogicError(`Unexpected character "${text[i]}" at position ${i}`);
    tokens.push({ ...read.token, pos: i });
    i += read.length;
  }
  tokens.push({ type: 'end', pos: text.length });
  return tokens;
}

// --------------------------------------------------------------------- parser

const BINARY_LEVELS = [['<->', 'iff'], ['->', 'implies'], ['|', 'or'], ['^', 'xor'], ['&', 'and']];

export function parseLogic(text) {
  const tokens = tokenize(text);
  let p = 0;
  let depth = 0;
  const peek = () => tokens[p];
  const describe = (t) => (t.type === 'end' ? 'end of input' : `"${t.type === 'var' ? t.value : t.type === 'const' ? (t.value ? 'true' : 'false') : t.value}"`);

  function parseLevel(level) {
    if (level === BINARY_LEVELS.length) return parseNot();
    const [symbol, type] = BINARY_LEVELS[level];
    let left = parseLevel(level + 1);
    if (type === 'implies') {
      if (peek().type === 'op' && peek().value === symbol) {
        p++;
        return { type, left, right: parseLevel(level) }; // right-associative
      }
      return left;
    }
    while (peek().type === 'op' && peek().value === symbol) {
      p++;
      left = { type, left, right: parseLevel(level + 1) };
    }
    return left;
  }

  function parseNot() {
    if (++depth > MAX_DEPTH) throw new LogicError('Expression is nested too deeply');
    try {
      const t = peek();
      if (t.type === 'op' && t.value === '!') {
        p++;
        return { type: 'not', arg: parseNot() };
      }
      if (t.type === 'op' && t.value === '(') {
        p++;
        const inner = parseLevel(0);
        if (!(peek().type === 'op' && peek().value === ')')) throw new LogicError(`Expected ")" but found ${describe(peek())}`);
        p++;
        return inner;
      }
      if (t.type === 'var') {
        p++;
        return { type: 'var', name: t.value };
      }
      if (t.type === 'const') {
        p++;
        return { type: 'const', value: t.value };
      }
      throw new LogicError(`Unexpected ${describe(t)} at position ${t.pos}`);
    } finally {
      depth--;
    }
  }

  const ast = parseLevel(0);
  if (peek().type !== 'end') throw new LogicError(`Unexpected ${describe(peek())} at position ${peek().pos}`);
  return ast;
}

// ------------------------------------------------------------------- printing

const PRECEDENCE = { iff: 1, implies: 2, or: 3, xor: 4, and: 5, not: 6 };
const SYMBOLS = { iff: '<->', implies: '->', or: '|', xor: '^', and: '&' };

function show(node) {
  switch (node.type) {
    case 'var':
      return [node.name, 7];
    case 'const':
      return [node.value ? 'true' : 'false', 7];
    case 'not': {
      const [s, prec] = show(node.arg);
      return [prec < PRECEDENCE.not ? `!(${s})` : `!${s}`, PRECEDENCE.not];
    }
    default: {
      const prec = PRECEDENCE[node.type];
      const [l, lp] = show(node.left);
      const [r, rp] = show(node.right);
      const left = lp < prec || (lp === prec && node.type === 'implies') ? `(${l})` : l;
      const right = rp < prec ? `(${r})` : r;
      return [`${left} ${SYMBOLS[node.type]} ${right}`, prec];
    }
  }
}

export function formatLogic(ast) {
  return show(ast)[0];
}

function ensureAst(input) {
  return typeof input === 'string' ? parseLogic(input) : input;
}

export function variables(input) {
  const names = new Set();
  const walk = (n) => {
    if (n.type === 'var') names.add(n.name);
    else if (n.type === 'not') walk(n.arg);
    else if (n.left) {
      walk(n.left);
      walk(n.right);
    }
  };
  walk(ensureAst(input));
  return [...names].sort();
}

// -------------------------------------------------------------- evaluation

// Compiles to a function of an array of booleans (one per name in `names`).
function compile(node, names) {
  switch (node.type) {
    case 'var': {
      const index = names.indexOf(node.name);
      return (v) => v[index];
    }
    case 'const':
      return () => node.value;
    case 'not': {
      const f = compile(node.arg, names);
      return (v) => !f(v);
    }
    default: {
      const l = compile(node.left, names);
      const r = compile(node.right, names);
      switch (node.type) {
        case 'and': return (v) => l(v) && r(v);
        case 'or': return (v) => l(v) || r(v);
        case 'xor': return (v) => l(v) !== r(v);
        case 'implies': return (v) => !l(v) || r(v);
        default: return (v) => l(v) === r(v);
      }
    }
  }
}

// Evaluates with an assignment such as { a: true, b: false } (every variable must be given).
export function evaluateLogic(input, assignment = {}) {
  const ast = ensureAst(input);
  const names = variables(ast);
  const values = names.map((name) => {
    if (typeof assignment[name] !== 'boolean') throw new LogicError(`No value given for variable "${name}"`);
    return assignment[name];
  });
  return compile(ast, names)(values);
}

function rowValues(row, n) {
  return Array.from({ length: n }, (_, i) => ((row >> (n - 1 - i)) & 1) === 1); // first variable is the top bit
}

function checkVars(names, limit) {
  if (names.length > limit) throw new LogicError(`At most ${limit} variables are supported here (found ${names.length})`);
}

export function truthTable(input) {
  const ast = ensureAst(input);
  const names = variables(ast);
  checkVars(names, MAX_TABLE_VARS);
  const f = compile(ast, names);
  const rows = Array.from({ length: 2 ** names.length }, (_, row) => {
    const values = rowValues(row, names.length);
    return { values, result: f(values) };
  });
  return { variables: names, expression: formatLogic(ast), rows };
}

export function formatTruthTable(table) {
  const bit = (b) => (b ? '1' : '0');
  const header = `${table.variables.join(' ')}${table.variables.length ? ' ' : ''}| ${table.expression}`;
  return [header, ...table.rows.map((r) => `${r.values.map(bit).join(' ')}${r.values.length ? ' ' : ''}| ${bit(r.result)}`)].join('\n');
}

// Finds the first assignment (in truth-table order) where test(result) holds.
function search(ast, names, test) {
  const f = compile(ast, names);
  for (let row = 0; row < 2 ** names.length; row++) {
    const values = rowValues(row, names.length);
    if (test(f(values))) return values;
  }
  return null;
}

const toAssignment = (names, values) => Object.fromEntries(names.map((n, i) => [n, values[i]]));

// The first satisfying assignment as { a: true, ... }, or null.
export function satisfy(input) {
  const ast = ensureAst(input);
  const names = variables(ast);
  checkVars(names, MAX_CHECK_VARS);
  const found = search(ast, names, (r) => r);
  return found && toAssignment(names, found);
}

export const isSatisfiable = (input) => satisfy(input) !== null;

export function isTautology(input) {
  const ast = ensureAst(input);
  const names = variables(ast);
  checkVars(names, MAX_CHECK_VARS);
  return search(ast, names, (r) => !r) === null;
}

export function isContradiction(input) {
  return !isSatisfiable(input);
}

// An assignment (over the variables of both) where the expressions differ, or null if equivalent.
export function counterexample(a, b) {
  const [x, y] = [ensureAst(a), ensureAst(b)];
  const names = [...new Set([...variables(x), ...variables(y)])].sort();
  checkVars(names, MAX_CHECK_VARS);
  const [fx, fy] = [compile(x, names), compile(y, names)];
  for (let row = 0; row < 2 ** names.length; row++) {
    const values = rowValues(row, names.length);
    if (fx(values) !== fy(values)) return toAssignment(names, values);
  }
  return null;
}

export const equivalent = (a, b) => counterexample(a, b) === null;

// ------------------------------------------------------------- minimisation

export function minterms(input) {
  const { rows } = truthTable(input);
  return rows.flatMap((r, i) => (r.result ? [i] : []));
}

const popcount = (n) => n.toString(2).replaceAll('0', '').length;

function primeImplicants(terms) {
  let current = new Map(terms.map((m) => [`${m}:0`, { bits: m, mask: 0 }]));
  const primes = [];
  while (current.size > 0) {
    const items = [...current.values()];
    const used = new Set();
    const next = new Map();
    for (let i = 0; i < items.length; i++) {
      for (let j = i + 1; j < items.length; j++) {
        const [a, b] = [items[i], items[j]];
        if (a.mask !== b.mask) continue;
        const diff = a.bits ^ b.bits;
        if (diff === 0 || (diff & (diff - 1)) !== 0) continue;
        const merged = { bits: a.bits & b.bits, mask: a.mask | diff };
        next.set(`${merged.bits}:${merged.mask}`, merged);
        used.add(`${a.bits}:${a.mask}`).add(`${b.bits}:${b.mask}`);
      }
    }
    for (const item of items) if (!used.has(`${item.bits}:${item.mask}`)) primes.push(item);
    current = next;
  }
  return primes;
}

// Fewest terms first, then fewest literals.
function minimalCover(primes, terms, n) {
  const covers = primes.map((p) => terms.filter((m) => (m & ~p.mask) === p.bits));
  const literals = primes.map((p) => n - popcount(p.mask));
  const chosen = [];
  let uncovered = new Set(terms);
  for (let changed = true; changed; ) {
    changed = false;
    for (const m of [...uncovered]) {
      const who = primes.map((_, i) => i).filter((i) => covers[i].includes(m));
      if (who.length === 1 && !chosen.includes(who[0])) {
        chosen.push(who[0]);
        uncovered = new Set([...uncovered].filter((x) => !covers[who[0]].includes(x)));
        changed = true;
      }
    }
  }
  if (uncovered.size === 0) return chosen;
  const candidates = primes.map((_, i) => i).filter((i) => !chosen.includes(i) && covers[i].some((m) => uncovered.has(m)));
  const cost = (picked) => [picked.length, picked.reduce((s, i) => s + literals[i], 0)];
  const better = (a, b) => a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]);
  let best = null;
  const search = (left, picked) => {
    if (best && picked.length >= best.length && left.size > 0) return;
    if (left.size === 0) {
      if (!best || better(cost(picked), cost(best))) best = picked;
      return;
    }
    if (candidates.length > 24 && best) return; // too many primes: keep the first (greedy-ordered) cover
    const options = (m) => candidates.filter((i) => covers[i].includes(m));
    const target = [...left].reduce((a, m) => (options(m).length < options(a).length ? m : a));
    const ordered = options(target).sort((a, b) => covers[b].filter((m) => left.has(m)).length - covers[a].filter((m) => left.has(m)).length);
    for (const i of ordered) search(new Set([...left].filter((m) => !covers[i].includes(m))), [...picked, i]);
  };
  search(uncovered, []);
  return [...chosen, ...best];
}

function literalText(names, bits, mask, joiner) {
  const n = names.length;
  return names
    .map((name, i) => {
      const bit = n - 1 - i;
      if ((mask >> bit) & 1) return null;
      return (bits >> bit) & 1 ? name : `!${name}`;
    })
    .filter(Boolean)
    .join(joiner);
}

// The minimal sum of products ("a & b | !a & c"), or "true" / "false".
export function simplify(input) {
  const ast = ensureAst(input);
  const names = variables(ast);
  checkVars(names, MAX_TABLE_VARS);
  const terms = minterms(ast);
  if (terms.length === 0) return 'false';
  if (terms.length === 2 ** names.length) return 'true';
  const primes = primeImplicants(terms);
  const picked = minimalCover(primes, terms, names.length).map((i) => primes[i]);
  const pattern = (p) => names.map((_, i) => ((p.mask >> (names.length - 1 - i)) & 1 ? '2' : (p.bits >> (names.length - 1 - i)) & 1)).join('') // 0, 1, then "don't care";
  picked.sort((a, b) => (pattern(a) < pattern(b) ? -1 : 1));
  return picked.map((p) => literalText(names, p.bits, p.mask, ' & ')).join(' | ');
}

// Sum of all true rows, e.g. "!a & b | a & !b".
export function canonicalDNF(input) {
  const ast = ensureAst(input);
  const names = variables(ast);
  const terms = minterms(ast);
  if (terms.length === 0) return 'false';
  if (terms.length === 2 ** names.length) return 'true';
  return terms.map((m) => literalText(names, m, 0, ' & ')).join(' | ');
}

// Product of the clauses that exclude every false row, e.g. "(a | b) & (!a | !b)".
export function canonicalCNF(input) {
  const ast = ensureAst(input);
  const names = variables(ast);
  const { rows } = truthTable(ast);
  const falseRows = rows.flatMap((r, i) => (r.result ? [] : [i]));
  if (falseRows.length === 0) return 'true';
  if (falseRows.length === rows.length) return 'false';
  const clauses = falseRows.map((m) => literalText(names, ~m & (2 ** names.length - 1), 0, ' | '));
  return clauses.length === 1 ? clauses[0] : clauses.map((c) => `(${c})`).join(' & ');
}
