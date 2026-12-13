import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseLogic, unparseLogic, evalLogic, logicVariables, truthTable, minterms, isTautology, isContradiction, isSatisfiable, equivalent,
  simplifyLogic, toDNF, toCNF, CalcError,
} from './calc.mjs';
import { MAX_TABLE_VARIABLES, MAX_SIMPLIFY_VARIABLES } from './logic.mjs';

const show = (src) => unparseLogic(parseLogic(src));

function rng(seed) {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
}

// A random expression tree text over the given variables.
function randomExpression(next, vars, depth = 3) {
  if (depth === 0 || next() < 0.25) return next() < 0.15 ? (next() < 0.5 ? '1' : '0') : vars[Math.floor(next() * vars.length)];
  if (next() < 0.2) return `!(${randomExpression(next, vars, depth - 1)})`;
  const op = ['&', '|', '^', '->', '<->'][Math.floor(next() * 5)];
  return `(${randomExpression(next, vars, depth - 1)}) ${op} (${randomExpression(next, vars, depth - 1)})`;
}

test('parse and print: precedence, loosest to tightest iff, implies, or, xor, and, not', () => {
  assert.equal(show('a & b | c'), 'a & b | c');
  assert.equal(show('a | b & c'), 'a | b & c');
  assert.equal(show('(a | b) & c'), '(a | b) & c');
  assert.equal(show('a ^ b & c | d'), 'a ^ b & c | d');
  assert.equal(show('a -> b | c'), 'a -> b | c');
  assert.equal(show('a <-> b -> c'), 'a <-> b -> c');
  assert.equal(show('!a & b'), '!a & b');
  assert.equal(show('!(a & b)'), '!(a & b)');
  assert.equal(show('!!a'), '!!a');
});

test('parse accepts word operators and alternative symbols', () => {
  assert.equal(show('a and not b or c'), 'a & !b | c');
  assert.equal(show('a && b || c'), 'a & b | c');
  assert.equal(show('~a xor b'), '!a ^ b');
  assert.equal(show('a => b'), 'a -> b');
  assert.equal(show('a <=> b'), 'a <-> b');
  assert.equal(show('true & false'), '1 & 0');
  assert.equal(show('  a&b  '), 'a & b');
});

test('associativity: implies is right-associative, the others are left-associative, and printing keeps the tree', () => {
  assert.equal(show('a -> b -> c'), 'a -> b -> c');
  assert.equal(show('(a -> b) -> c'), '(a -> b) -> c');
  assert.equal(show('a -> (b -> c)'), 'a -> b -> c');
  assert.deepEqual(parseLogic('a -> b -> c').right.type, 'implies');
  assert.equal(parseLogic('a | b | c').left.type, 'or');
  assert.equal(show('a | (b | c)'), 'a | (b | c)');
  assert.equal(show('a & b & c'), 'a & b & c');
  assert.equal(show('a <-> (b <-> c)'), 'a <-> (b <-> c)');
});

test('property: parse(unparse(tree)) gives back the same tree for random expressions', () => {
  const next = rng(77);
  for (let k = 0; k < 80; k++) {
    const tree = parseLogic(randomExpression(next, ['a', 'b', 'c', 'd']));
    assert.deepEqual(parseLogic(unparseLogic(tree)), tree);
  }
});

test('parse errors name the problem and the position', () => {
  assert.throws(() => parseLogic('a &'), (e) => e instanceof CalcError && /found the end of the input/.test(e.message));
  assert.throws(() => parseLogic('a b'), /Unexpected input after the expression, found "b" at position 2/);
  assert.throws(() => parseLogic('(a | b'), /Expected "\)"/);
  assert.throws(() => parseLogic('a | )'), CalcError);
  assert.throws(() => parseLogic('a # b'), /Unexpected character "#" at position 2/);
  assert.throws(() => parseLogic('and'), /Expected a variable or "\("/);
  assert.throws(() => parseLogic(''), CalcError);
  assert.throws(() => parseLogic('2'), CalcError);
  assert.throws(() => parseLogic(7), TypeError);
});

test('logicVariables lists names in order of first appearance, without duplicates or constants', () => {
  assert.deepEqual(logicVariables('c & (a | c) -> b'), ['c', 'a', 'b']);
  assert.deepEqual(logicVariables('1 | true'), []);
  assert.deepEqual(logicVariables(parseLogic('x1 ^ _y')), ['x1', '_y']);
});

test('evalLogic evaluates every operator', () => {
  const t = { a: true, b: true };
  const f = { a: true, b: false };
  assert.equal(evalLogic('a & b', t), true);
  assert.equal(evalLogic('a & b', f), false);
  assert.equal(evalLogic('a | b', f), true);
  assert.equal(evalLogic('a ^ b', t), false);
  assert.equal(evalLogic('a ^ b', f), true);
  assert.equal(evalLogic('a -> b', f), false);
  assert.equal(evalLogic('a -> b', { a: false, b: false }), true);
  assert.equal(evalLogic('a <-> b', t), true);
  assert.equal(evalLogic('!a', f), false);
  assert.equal(evalLogic('1 & !0'), true);
});

test('evalLogic reports undefined variables and bad arguments', () => {
  assert.throws(() => evalLogic('a & b', { a: true }), /Undefined variable "b"/);
  assert.throws(() => evalLogic('a', 5), TypeError);
  assert.equal(evalLogic('a', { a: 1 }), true); // truthy values count as true
  assert.equal(evalLogic('a', { a: 0 }), false);
});

test('truthTable: rows run in binary order with the first variable slowest', () => {
  const { variables, rows } = truthTable('a -> b');
  assert.deepEqual(variables, ['a', 'b']);
  assert.deepEqual(rows.map((r) => `${r.values.map(Number).join('')}=${Number(r.result)}`), ['00=1', '01=1', '10=0', '11=1']);
  assert.equal(truthTable('1').rows.length, 1);
  assert.deepEqual(truthTable('1').rows[0], { values: [], result: true });
});

test('truthTable with an explicit variable order, extra variables and limits', () => {
  const t = truthTable('a & !b', { variables: ['b', 'a'] });
  assert.deepEqual(t.rows.map((r) => Number(r.result)), [0, 1, 0, 0]);
  assert.equal(truthTable('a', { variables: ['a', 'z'] }).rows.length, 4);
  assert.throws(() => truthTable('a & b', { variables: ['a'] }), /leaves out b/);
  assert.throws(() => truthTable('a', { variables: ['a', 'a'] }), RangeError);
  assert.throws(() => truthTable('a', { variables: 'a' }), TypeError);
  const many = Array.from({ length: MAX_TABLE_VARIABLES + 1 }, (_, i) => `v${i}`).join(' & ');
  assert.throws(() => truthTable(many), /At most 16 variables/);
});

test('minterms number the true rows', () => {
  assert.deepEqual(minterms('a ^ b'), [1, 2]);
  assert.deepEqual(minterms('a & b & c'), [7]);
  assert.deepEqual(minterms('a | b', { variables: ['b', 'a'] }), [1, 2, 3]);
  assert.deepEqual(minterms('0'), []);
});

test('tautologies, contradictions and satisfiability', () => {
  assert.equal(isTautology('a | !a'), true);
  assert.equal(isTautology('a -> (b -> a)'), true);
  assert.equal(isTautology('((a -> b) -> a) -> a'), true); // Peirce's law
  assert.equal(isTautology('a | b'), false);
  assert.equal(isContradiction('a & !a'), true);
  assert.equal(isContradiction('(a ^ b) & (a <-> b)'), true);
  assert.equal(isSatisfiable('a & b'), true);
  assert.equal(isSatisfiable('a & !a'), false);
  assert.equal(isTautology('1'), true);
  assert.equal(isSatisfiable('0'), false);
});

test('equivalent compares over the combined variables', () => {
  assert.equal(equivalent('!(a & b)', '!a | !b'), true); // De Morgan
  assert.equal(equivalent('!(a | b)', '!a & !b'), true);
  assert.equal(equivalent('a -> b', '!a | b'), true);
  assert.equal(equivalent('a -> b', 'b -> a'), false);
  assert.equal(equivalent('a ^ b', '(a | b) & !(a & b)'), true);
  assert.equal(equivalent('a & (b | !b)', 'a'), true);
  assert.equal(equivalent('a', 'b'), false);
  assert.equal(equivalent('a | !a', '1'), true);
  assert.equal(equivalent('a <-> b', '(a -> b) & (b -> a)'), true);
});

test('toDNF and toCNF give the canonical forms', () => {
  assert.equal(toDNF('a ^ b'), '(!a & b) | (a & !b)');
  assert.equal(toCNF('a ^ b'), '(a | b) & (!a | !b)');
  assert.equal(toDNF('a & b'), 'a & b');
  assert.equal(toCNF('a | b'), 'a | b');
  assert.equal(toDNF('a & !a'), '0');
  assert.equal(toCNF('a | !a'), '1');
  assert.equal(toDNF('a'), 'a');
  assert.equal(toCNF('a -> b'), '!a | b');
  assert.equal(toDNF('1'), '1');
  assert.equal(toCNF('0'), '0');
});

test('property: the canonical forms are equivalent to the original', () => {
  const next = rng(5);
  for (let k = 0; k < 60; k++) {
    const source = randomExpression(next, ['a', 'b', 'c']);
    assert.equal(equivalent(source, toDNF(source, { variables: ['a', 'b', 'c'] })), true, source);
    assert.equal(equivalent(source, toCNF(source, { variables: ['a', 'b', 'c'] })), true, source);
  }
});

test('simplifyLogic: textbook reductions', () => {
  assert.equal(simplifyLogic('a & b | a & !b'), 'a');
  assert.equal(simplifyLogic('a | !a'), '1');
  assert.equal(simplifyLogic('a & !a'), '0');
  assert.equal(simplifyLogic('(a -> b) & (b -> a)'), '!a & !b | a & b');
  assert.equal(simplifyLogic('a | a & b'), 'a'); // absorption
  assert.equal(simplifyLogic('a & (a | b)'), 'a');
  assert.equal(simplifyLogic('!(a & b)'), '!a | !b');
  assert.equal(simplifyLogic('a & b | !a & c | b & c'), '!a & c | a & b'); // the consensus term b & c is redundant
});

test('simplifyLogic on a four-variable Karnaugh-map example', () => {
  assert.equal(simplifyLogic('!a&!b&!c&!d | !a&!b&!c&d | !a&!b&c&d | !a&b&!c&d | !a&b&c&d | a&!b&c&d | a&b&c&d'), '!a & !b & !c | !a & d | c & d');
  // Variables with no effect disappear, and the variable order is respected.
  assert.equal(simplifyLogic('b | (a & !a)', { variables: ['a', 'b'] }), 'b');
  assert.equal(simplifyLogic('x | y', { variables: ['y', 'x'] }), 'y | x');
});

test('simplifyLogic limits and options', () => {
  const many = Array.from({ length: MAX_SIMPLIFY_VARIABLES + 1 }, (_, i) => `v${i}`).join(' | ');
  assert.throws(() => simplifyLogic(many), /At most 10 variables/);
  assert.equal(simplifyLogic(Array.from({ length: 6 }, (_, i) => `v${i}`).join(' & ')), 'v0 & v1 & v2 & v3 & v4 & v5');
  assert.equal(simplifyLogic('a ^ b ^ c').split(' | ').length, 4); // parity needs all four odd minterms
});

test('property: the simplified form is equivalent to the original and never has more terms than minterms', () => {
  const next = rng(2026);
  for (let k = 0; k < 80; k++) {
    const vars = ['a', 'b', 'c', 'd'].slice(0, 2 + (k % 3));
    const source = randomExpression(next, vars, 4);
    const simplified = simplifyLogic(source, { variables: vars });
    assert.equal(equivalent(source, simplified) || logicVariables(source).length === 0, true, `${source} => ${simplified}`);
    const terms = simplified === '0' || simplified === '1' ? 0 : simplified.split(' | ').length;
    assert.ok(terms <= Math.max(minterms(source, { variables: vars }).length, 1));
  }
});

test('property: the simplified sum of products has the minimum number of terms (brute force over all implicants, 3 variables)', () => {
  // Every product of literals over a, b, c: each variable positive, negative or absent (27 implicants).
  const implicants = [];
  for (let code = 0; code < 27; code++) {
    const pattern = [code % 3, Math.floor(code / 3) % 3, Math.floor(code / 9)];
    implicants.push(pattern); // 0 = absent, 1 = positive, 2 = negative
  }
  const rowsOf = (pattern) => {
    const rows = [];
    for (let row = 0; row < 8; row++) {
      const bits = [(row >> 2) & 1, (row >> 1) & 1, row & 1];
      if (pattern.every((p, k) => p === 0 || (p === 1 ? bits[k] === 1 : bits[k] === 0))) rows.push(row);
    }
    return rows;
  };
  const next = rng(31);
  for (let k = 0; k < 40; k++) {
    const function8 = Array.from({ length: 8 }, () => next() < 0.5);
    const ones = function8.flatMap((v, i) => (v ? [i] : []));
    if (ones.length === 0 || ones.length === 8) continue;
    const inside = implicants.filter((p) => rowsOf(p).every((row) => function8[row]));
    let best = Infinity;
    for (let size = 1; size <= 4 && best === Infinity; size++) {
      const choose = (start, picked) => {
        if (picked.length === size) {
          const covered = new Set(picked.flatMap((p) => rowsOf(p)));
          if (ones.every((m) => covered.has(m))) best = size;
          return;
        }
        for (let i = start; i < inside.length && best === Infinity; i++) choose(i + 1, [...picked, inside[i]]);
      };
      choose(0, []);
    }
    const source = ones.map((m) => `${m & 4 ? '' : '!'}a & ${m & 2 ? '' : '!'}b & ${m & 1 ? '' : '!'}c`).join(' | ');
    assert.equal(simplifyLogic(source, { variables: ['a', 'b', 'c'] }).split(' | ').length, best, `minterms ${ones}`);
  }
});
