// Boolean logic: parsing, evaluation, truth tables, equivalence and minimization (Quine-McCluskey).
//
//   a & b | !c           variables are names; constants are 1/0 or true/false
//   operators, loosest to tightest:   <-> (iff)   -> (implies, right-associative)   |   ^ (xor)   &   !
//   also accepted: and, or, not, xor, &&, ||, ~, =>, <=>
//
//   evalLogic('a -> b', { a: true, b: false })            false
//   truthTable('a ^ b')                                   { variables, rows: [{ values, result }] }
//   isTautology / isSatisfiable / isContradiction / equivalent
//   simplifyLogic('a&b | a&!b')                           'a'      (a minimal sum of products)
//   toDNF / toCNF                                         canonical normal forms

import { CalcError } from './errors.mjs';

export const MAX_TABLE_VARIABLES = 16;
export const MAX_SIMPLIFY_VARIABLES = 10;
const RESERVED = new Set(['and', 'or', 'not', 'xor', 'true', 'false']);

// ---------------------------------------------------------------- lexer

const SYMBOLS = ['<->', '<=>', '->', '=>', '&&', '||', '&', '|', '^', '!', '~', '(', ')'];

function tokenize(src) {
  if (typeof src !== 'string') throw new TypeError('Expected a string');
  const tokens = [];
  let pos = 0;
  while (pos < src.length) {
    const ch = src[pos];
    if (/\s/.test(ch)) {
      pos++;
      continue;
    }
    const symbol = SYMBOLS.find((s) => src.startsWith(s, pos));
    if (symbol !== undefined) {
      tokens.push({ type: 'op', value: symbol, pos });
      pos += symbol.length;
      continue;
    }
    const word = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(pos));
    if (word !== null) {
      tokens.push({ type: 'word', value: word[0], pos });
      pos += word[0].length;
      continue;
    }
    if (ch === '0' || ch === '1') {
      tokens.push({ type: 'const', value: ch === '1', pos });
      pos++;
      continue;
    }
    throw new CalcError(`Unexpected character ${JSON.stringify(ch)} at position ${pos}`, pos);
  }
  tokens.push({ type: 'eof', pos: src.length });
  return tokens;
}

// ---------------------------------------------------------------- parser

const BINARY = {
  '<->': 'iff', '<=>': 'iff', '->': 'implies', '=>': 'implies', '|': 'or', '||': 'or', or: 'or', '^': 'xor', xor: 'xor',
  '&': 'and', '&&': 'and', and: 'and',
};
const LEVELS = [['iff'], ['implies'], ['or'], ['xor'], ['and']]; // loosest first
const PREC = { iff: 1, implies: 2, or: 3, xor: 4, and: 5, not: 6 };

function opName(token) {
  return token.type === 'op' || token.type === 'word' ? BINARY[token.value] : undefined;
}

/** Parses a Boolean expression into a tree of { type: 'var' | 'const' | 'not' | 'and' | 'or' | 'xor' | 'implies' | 'iff' }. */
export function parseLogic(src) {
  const tokens = tokenize(src);
  let i = 0;
  const peek = () => tokens[i];
  const fail = (token, what) => {
    const near = token.type === 'eof' ? 'the end of the input' : `${JSON.stringify(token.value)} at position ${token.pos}`;
    throw new CalcError(`${what}, found ${near}`, token.pos);
  };

  function level(index) {
    if (index === LEVELS.length) return unary();
    const kinds = LEVELS[index];
    let left = level(index + 1);
    if (kinds[0] === 'implies') {
      if (kinds.includes(opName(peek()))) {
        i++;
        return { type: 'implies', left, right: level(index) }; // right-associative
      }
      return left;
    }
    while (kinds.includes(opName(peek()))) {
      const type = opName(tokens[i++]);
      left = { type, left, right: level(index + 1) };
    }
    return left;
  }

  function unary() {
    const t = peek();
    if ((t.type === 'op' && (t.value === '!' || t.value === '~')) || (t.type === 'word' && t.value === 'not')) {
      i++;
      return { type: 'not', arg: unary() };
    }
    return atom();
  }

  function atom() {
    const t = tokens[i];
    if (t.type === 'const') {
      i++;
      return { type: 'const', value: t.value };
    }
    if (t.type === 'word') {
      if (t.value === 'true' || t.value === 'false') {
        i++;
        return { type: 'const', value: t.value === 'true' };
      }
      if (RESERVED.has(t.value)) fail(t, 'Expected a variable or "("');
      i++;
      return { type: 'var', name: t.value };
    }
    if (t.type === 'op' && t.value === '(') {
      i++;
      const inner = level(0);
      if (!(peek().type === 'op' && peek().value === ')')) fail(peek(), 'Expected ")"');
      i++;
      return inner;
    }
    return fail(t, 'Expected a variable, constant or "("');
  }

  const tree = level(0);
  if (peek().type !== 'eof') fail(peek(), 'Unexpected input after the expression');
  return tree;
}

const asTree = (expr) => (typeof expr === 'string' ? parseLogic(expr) : expr);

// ---------------------------------------------------------------- printing

const SYMBOL = { and: '&', or: '|', xor: '^', implies: '->', iff: '<->' };

/** Prints a tree with the fewest parentheses that parse back to the same tree, using ! & ^ | -> <->. */
export function unparseLogic(tree) {
  const prec = (node) => (node.type === 'var' || node.type === 'const' ? 7 : PREC[node.type]);
  function print(node) {
    switch (node?.type) {
      case 'var': return node.name;
      case 'const': return node.value ? '1' : '0';
      case 'not': return `!${prec(node.arg) < PREC.not ? `(${print(node.arg)})` : print(node.arg)}`;
      case 'and': case 'or': case 'xor': case 'implies': case 'iff': {
        const p = PREC[node.type];
        const rightAssoc = node.type === 'implies';
        const left = prec(node.left) < p || (rightAssoc && prec(node.left) === p) ? `(${print(node.left)})` : print(node.left);
        const right = prec(node.right) < p || (!rightAssoc && prec(node.right) === p) ? `(${print(node.right)})` : print(node.right);
        return `${left} ${SYMBOL[node.type]} ${right}`;
      }
    }
    throw new CalcError('Invalid logic tree');
  }
  return print(tree);
}

// ---------------------------------------------------------------- evaluation

/** The variable names of an expression in order of first appearance. */
export function logicVariables(expr) {
  const names = [];
  (function walk(node) {
    if (node.type === 'var') {
      if (!names.includes(node.name)) names.push(node.name);
    } else if (node.type === 'not') walk(node.arg);
    else if (node.type !== 'const') {
      walk(node.left);
      walk(node.right);
    }
  })(asTree(expr));
  return names;
}

function run(node, env) {
  switch (node.type) {
    case 'const': return node.value;
    case 'var': {
      if (!Object.hasOwn(env, node.name)) throw new CalcError(`Undefined variable "${node.name}"`);
      return Boolean(env[node.name]);
    }
    case 'not': return !run(node.arg, env);
    case 'and': return run(node.left, env) && run(node.right, env);
    case 'or': return run(node.left, env) || run(node.right, env);
    case 'xor': return run(node.left, env) !== run(node.right, env);
    case 'implies': return !run(node.left, env) || run(node.right, env);
    case 'iff': return run(node.left, env) === run(node.right, env);
  }
  throw new CalcError('Invalid logic tree');
}

/** The truth value of an expression (a string or tree) under an assignment { name: boolean }. */
export function evalLogic(expr, env = {}) {
  if (env === null || typeof env !== 'object') throw new TypeError('Expected an assignment object');
  return run(asTree(expr), env);
}

function variablesFor(tree, options, cap) {
  const own = logicVariables(tree);
  const variables = options.variables ?? own;
  if (!Array.isArray(variables) || variables.some((v) => typeof v !== 'string')) throw new TypeError('Expected variables to be an array of names');
  if (new Set(variables).size !== variables.length) throw new RangeError('Expected the variables to be distinct');
  const missing = own.filter((v) => !variables.includes(v));
  if (missing.length > 0) throw new CalcError(`The variable order leaves out ${missing.join(', ')}`);
  if (variables.length > cap) throw new RangeError(`At most ${cap} variables are supported here, got ${variables.length}`);
  return variables;
}

// The assignment for row `index`: the first variable is the most significant bit, false before true.
const assignment = (variables, index) =>
  Object.fromEntries(variables.map((name, k) => [name, ((index >> (variables.length - 1 - k)) & 1) === 1]));

/** Every row of the truth table: { variables, rows: [{ values, result }] }, the first variable varying slowest. */
export function truthTable(expr, options = {}) {
  const tree = asTree(expr);
  const variables = variablesFor(tree, options, MAX_TABLE_VARIABLES);
  const rows = [];
  for (let index = 0; index < 2 ** variables.length; index++) {
    const env = assignment(variables, index);
    rows.push({ values: variables.map((name) => env[name]), result: run(tree, env) });
  }
  return { variables, rows };
}

/** The row numbers (first variable = most significant bit) where the expression is true. */
export function minterms(expr, options = {}) {
  const { rows } = truthTable(expr, options);
  return rows.flatMap((row, index) => (row.result ? [index] : []));
}

export function isTautology(expr) {
  return truthTable(expr).rows.every((row) => row.result);
}

export function isContradiction(expr) {
  return truthTable(expr).rows.every((row) => !row.result);
}

export function isSatisfiable(expr) {
  return !isContradiction(expr);
}

/** Whether two expressions have the same value under every assignment of their combined variables. */
export function equivalent(a, b) {
  const [ta, tb] = [asTree(a), asTree(b)];
  const variables = [...new Set([...logicVariables(ta), ...logicVariables(tb)])];
  if (variables.length > MAX_TABLE_VARIABLES) throw new RangeError(`At most ${MAX_TABLE_VARIABLES} variables are supported here`);
  for (let index = 0; index < 2 ** variables.length; index++) {
    const env = assignment(variables, index);
    if (run(ta, env) !== run(tb, env)) return false;
  }
  return true;
}

// ---------------------------------------------------------------- normal forms and minimization

const literal = (name, positive) => (positive ? name : `!${name}`);

/** The canonical sum of products: one product of all variables per true row ("0" if none are true). */
export function toDNF(expr, options = {}) {
  const tree = asTree(expr);
  const variables = variablesFor(tree, options, MAX_SIMPLIFY_VARIABLES);
  const ones = minterms(tree, { variables });
  if (ones.length === 0) return '0';
  if (variables.length === 0) return '1';
  return ones.map((index) => {
    const env = assignment(variables, index);
    const term = variables.map((v) => literal(v, env[v])).join(' & ');
    return ones.length > 1 && variables.length > 1 ? `(${term})` : term;
  }).join(' | ');
}

/** The canonical product of sums: one clause of all variables per false row ("1" if none are false). */
export function toCNF(expr, options = {}) {
  const tree = asTree(expr);
  const variables = variablesFor(tree, options, MAX_SIMPLIFY_VARIABLES);
  const { rows } = truthTable(tree, { variables });
  const zeros = rows.flatMap((row, index) => (row.result ? [] : [index]));
  if (zeros.length === 0) return '1';
  if (variables.length === 0) return '0';
  return zeros.map((index) => {
    const env = assignment(variables, index);
    const clause = variables.map((v) => literal(v, !env[v])).join(' | ');
    return zeros.length > 1 && variables.length > 1 ? `(${clause})` : clause;
  }).join(' & ');
}

// An implicant over n variables: `bits` holds the fixed values and `mask` marks the positions that are "don't care".
const keyOf = (n, bits, mask) => `${bits}:${mask}`;
const covers = (term, minterm) => ((minterm & ~term.mask) === term.bits);
const literalCount = (n, term) => n - countBits(term.mask);
const countBits = (x) => x.toString(2).replace(/0/g, '').length;
const patternOf = (n, term) =>
  Array.from({ length: n }, (_, k) => {
    const bit = 1 << (n - 1 - k);
    return term.mask & bit ? '-' : term.bits & bit ? '1' : '0';
  }).join('');

// Orders products so the ones that fix the leading variables first come first: 0 before 1 before "don't care".
const rank = (pattern) => [...pattern].reduce((sum, c) => sum * 3 + (c === '0' ? 0 : c === '1' ? 1 : 2), 0);

function primeImplicants(n, ones) {
  let current = new Map(ones.map((m) => [keyOf(n, m, 0), { bits: m, mask: 0 }]));
  const primes = [];
  while (current.size > 0) {
    const next = new Map();
    const combined = new Set();
    const terms = [...current.values()];
    for (let a = 0; a < terms.length; a++) {
      for (let b = a + 1; b < terms.length; b++) {
        const x = terms[a];
        const y = terms[b];
        if (x.mask !== y.mask) continue;
        const diff = x.bits ^ y.bits;
        if (diff === 0 || (diff & (diff - 1)) !== 0) continue; // differ in exactly one position
        const merged = { bits: x.bits & y.bits, mask: x.mask | diff };
        next.set(keyOf(n, merged.bits, merged.mask), merged);
        combined.add(keyOf(n, x.bits, x.mask));
        combined.add(keyOf(n, y.bits, y.mask));
      }
    }
    for (const [key, term] of current) if (!combined.has(key)) primes.push(term);
    current = next;
  }
  return primes;
}

// The cheapest set of primes covering every minterm: fewest terms, then fewest literals (exact branch and bound).
function minimumCover(n, ones, primes) {
  const chosen = [];
  let remaining = [...ones];
  // Essential primes: the only prime covering some minterm.
  for (const m of ones) {
    const covering = primes.filter((p) => covers(p, m));
    if (covering.length === 1 && !chosen.includes(covering[0])) chosen.push(covering[0]);
  }
  remaining = remaining.filter((m) => !chosen.some((p) => covers(p, m)));
  let best = null;
  const cost = (set) => [set.length, set.reduce((sum, p) => sum + literalCount(n, p), 0)];
  const better = (a, b) => a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]);
  (function search(left, picked) {
    if (best !== null && !better(cost(picked), cost(best.set)) && picked.length >= best.set.length) return;
    if (left.length === 0) {
      if (best === null || better(cost(picked), cost(best.set))) best = { set: picked };
      return;
    }
    // Branch on the minterm with the fewest covering primes.
    let target = left[0];
    let options = primes.filter((p) => covers(p, target));
    for (const m of left) {
      const candidates = primes.filter((p) => covers(p, m));
      if (candidates.length < options.length) {
        target = m;
        options = candidates;
      }
    }
    for (const p of options) search(left.filter((m) => !covers(p, m)), [...picked, p]);
  })(remaining, []);
  return [...chosen, ...(best?.set ?? [])];
}

/**
 * A minimal sum of products equivalent to the expression (Quine-McCluskey with an exact minimum cover): the
 * fewest products, then the fewest literals. Returns "0" or "1" for constants. Up to 10 variables.
 */
export function simplifyLogic(expr, options = {}) {
  const tree = asTree(expr);
  const variables = variablesFor(tree, options, MAX_SIMPLIFY_VARIABLES);
  const n = variables.length;
  const ones = minterms(tree, { variables });
  if (ones.length === 0) return '0';
  if (ones.length === 2 ** n) return '1';
  const cover = minimumCover(n, ones, primeImplicants(n, ones));
  return cover
    .map((term) => ({ term, pattern: patternOf(n, term) }))
    .sort((a, b) => rank(a.pattern) - rank(b.pattern) || (a.pattern < b.pattern ? -1 : 1))
    .map(({ pattern }) => {
      const parts = [...pattern].flatMap((c, k) => (c === '-' ? [] : [literal(variables[k], c === '1')]));
      return parts.join(' & ');
    })
    .join(' | ');
}
