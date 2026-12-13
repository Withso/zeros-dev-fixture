import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { logic, LogicError } from './calc.mjs';

const { parseLogic, formatLogic, variables, evaluateLogic, truthTable, formatTruthTable } = logic;
const fmt = (text) => formatLogic(parseLogic(text));

function randomExpression(depth, state) {
  const next = () => {
    state.value = (Math.imul(state.value, 1664525) + 1013904223) >>> 0;
    return state.value / 2 ** 32;
  };
  const names = ['a', 'b', 'c', 'd'];
  if (depth === 0 || next() < 0.2) return names[Math.floor(next() * names.length)];
  const ops = ['&', '|', '^', '->', '<->'];
  if (next() < 0.2) return `!(${randomExpression(depth - 1, state)})`;
  return `(${randomExpression(depth - 1, state)} ${ops[Math.floor(next() * ops.length)]} ${randomExpression(depth - 1, state)})`;
}

// -------------------------------------------------------------------- parsing

test('parseLogic reads symbols, words and constants', () => {
  assert.equal(fmt('a & b | c'), 'a & b | c');
  assert.equal(fmt('a and (b or not c) -> d'), 'a & (b | !c) -> d');
  assert.equal(fmt('a && b || c'), 'a & b | c');
  assert.equal(fmt('~~a'), '!!a');
  assert.equal(fmt('TRUE & 0'), 'true & false');
  assert.equal(fmt('a == b'), 'a <-> b');
  assert.equal(fmt('a => b'), 'a -> b');
  assert.equal(fmt('a XOR b'), 'a ^ b');
  assert.equal(fmt('x1 & _y2'), 'x1 & _y2');
  assert.equal(fmt('1'), 'true');
});

test('precedence: not, and, xor, or, implies, iff', () => {
  assert.deepEqual(parseLogic('a | b & c').right.type, 'and');
  assert.deepEqual(parseLogic('a | b ^ c').right.type, 'xor');
  assert.deepEqual(parseLogic('a ^ b & c').right.type, 'and');
  assert.equal(parseLogic('a -> b | c').right.type, 'or');
  assert.equal(parseLogic('a <-> b -> c').type, 'iff');
  assert.equal(parseLogic('!a & b').left.type, 'not');
  assert.equal(fmt('(a | b) & c'), '(a | b) & c');
  assert.equal(fmt('!(a & b)'), '!(a & b)');
});

test('implication is right-associative, the others left', () => {
  assert.equal(parseLogic('a -> b -> c').right.type, 'implies');
  assert.equal(fmt('a -> b -> c'), 'a -> b -> c');
  assert.equal(fmt('(a -> b) -> c'), '(a -> b) -> c');
  assert.equal(parseLogic('a & b & c').left.type, 'and');
  assert.equal(parseLogic('a ^ b ^ c').left.type, 'xor');
});

test('formatLogic is idempotent and preserves meaning', () => {
  const state = { value: 7 };
  for (let i = 0; i < 40; i++) {
    const text = randomExpression(4, state);
    const once = fmt(text);
    assert.equal(fmt(once), once, text);
    assert.ok(logic.equivalent(text, once), text);
  }
});

test('parse errors name the problem and the position', () => {
  assert.throws(() => parseLogic('a &'), { name: 'LogicError', message: 'Unexpected end of input at position 3' });
  assert.throws(() => parseLogic('(a'), /Expected "\)" but found end of input/);
  assert.throws(() => parseLogic('a b'), /Unexpected "b" at position 2/);
  assert.throws(() => parseLogic('a $ b'), /Unexpected character "\$" at position 2/);
  assert.throws(() => parseLogic(''), LogicError);
  assert.throws(() => parseLogic('a & )'), /Unexpected "\)"/);
  assert.throws(() => parseLogic('2'), LogicError);
  assert.throws(() => parseLogic('('.repeat(300) + 'a' + ')'.repeat(300)), /nested too deeply/);
  assert.throws(() => parseLogic('a'.repeat(10001)), /longer than 10000 characters/);
  assert.throws(() => parseLogic(5), TypeError);
});

// ------------------------------------------------------------------ evaluation

test('variables are sorted and unique', () => {
  assert.deepEqual(variables('c & a | b & a'), ['a', 'b', 'c']);
  assert.deepEqual(variables('true | false'), []);
  assert.deepEqual(variables(parseLogic('!z -> y')), ['y', 'z']);
});

test('evaluateLogic applies every operator', () => {
  const v = (a, b) => ({ a, b });
  assert.equal(evaluateLogic('a & b', v(true, true)), true);
  assert.equal(evaluateLogic('a & b', v(true, false)), false);
  assert.equal(evaluateLogic('a | b', v(false, true)), true);
  assert.equal(evaluateLogic('a ^ b', v(true, true)), false);
  assert.equal(evaluateLogic('a -> b', v(true, false)), false);
  assert.equal(evaluateLogic('a -> b', v(false, false)), true);
  assert.equal(evaluateLogic('a <-> b', v(false, false)), true);
  assert.equal(evaluateLogic('!a', { a: false }), true);
  assert.equal(evaluateLogic('true & !false'), true);
  assert.throws(() => evaluateLogic('a & b', { a: true }), { name: 'LogicError', message: 'No value given for variable "b"' });
  assert.throws(() => evaluateLogic('a', { a: 1 }), LogicError);
});

// ---------------------------------------------------------------- truth tables

test('truthTable lists every row with the first variable as the top bit', () => {
  const t = truthTable('a & !b');
  assert.deepEqual(t.variables, ['a', 'b']);
  assert.deepEqual(t.rows.map((r) => [...r.values.map(Number), Number(r.result)]), [[0, 0, 0], [0, 1, 0], [1, 0, 1], [1, 1, 0]]);
  assert.equal(truthTable('true').rows.length, 1);
  assert.equal(truthTable('a & b & c').rows.length, 8);
});

test('formatTruthTable prints aligned 0/1 columns', () => {
  assert.equal(formatTruthTable(truthTable('a ^ b')), 'a b | a ^ b\n0 0 | 0\n0 1 | 1\n1 0 | 1\n1 1 | 0');
  assert.equal(formatTruthTable(truthTable('true')), '| true\n| 1');
});

test('truthTable limits the number of variables', () => {
  const names = (n) => Array.from({ length: n }, (_, i) => `v${String(i).padStart(2, '0')}`).join(' & ');
  assert.equal(truthTable(names(12)).rows.length, 4096);
  assert.throws(() => truthTable(names(13)), { name: 'LogicError', message: 'At most 12 variables are supported here (found 13)' });
  assert.throws(() => logic.simplify(names(13)), LogicError);
});

// -------------------------------------------------------------------- decisions

test('tautology, contradiction and satisfiability', () => {
  assert.ok(logic.isTautology('a | !a'));
  assert.ok(logic.isTautology('(a -> b) <-> (!b -> !a)')); // contraposition
  assert.ok(logic.isTautology('!(a & b) <-> (!a | !b)')); // De Morgan
  assert.ok(!logic.isTautology('a | b'));
  assert.ok(logic.isContradiction('a & !a'));
  assert.ok(!logic.isContradiction('a'));
  assert.ok(logic.isSatisfiable('a ^ b'));
  assert.ok(!logic.isSatisfiable('(a | b) & !a & !b'));
  assert.ok(logic.isTautology('true'));
  assert.ok(logic.isContradiction('false'));
});

test('satisfy returns the first model or null', () => {
  assert.deepEqual(logic.satisfy('a & !b'), { a: true, b: false });
  assert.deepEqual(logic.satisfy('a | b'), { a: false, b: true });
  assert.equal(logic.satisfy('a & !a'), null);
  assert.deepEqual(logic.satisfy('true'), {});
});

test('equivalent and counterexample compare over all variables', () => {
  assert.ok(logic.equivalent('a -> b', '!a | b'));
  assert.ok(logic.equivalent('a ^ b', '(a | b) & !(a & b)'));
  assert.ok(logic.equivalent('a', 'a & (b | !b)')); // b is irrelevant
  assert.ok(!logic.equivalent('a & b', 'a | b'));
  assert.deepEqual(logic.counterexample('a & b', 'a | b'), { a: false, b: true });
  assert.equal(logic.counterexample('a -> b', '!a | b'), null);
  assert.deepEqual(logic.counterexample('a', 'b'), { a: false, b: true });
});

test('checks refuse more than 20 variables', () => {
  const many = Array.from({ length: 21 }, (_, i) => `v${String(i).padStart(2, '0')}`).join(' & ');
  assert.throws(() => logic.isTautology(many), /At most 20 variables/);
  assert.throws(() => logic.satisfy(many), LogicError);
  assert.ok(logic.isSatisfiable(Array.from({ length: 20 }, (_, i) => `v${String(i).padStart(2, '0')}`).join(' | ')));
});

// ---------------------------------------------------------------- minimisation

test('minterms number the true rows', () => {
  assert.deepEqual(logic.minterms('a & !b'), [2]);
  assert.deepEqual(logic.minterms('a ^ b'), [1, 2]);
  assert.deepEqual(logic.minterms('a | b | c').length, 7);
  assert.deepEqual(logic.minterms('false'), []);
  assert.deepEqual(logic.minterms('true'), [0]);
});

test('simplify finds minimal sums of products', () => {
  assert.equal(logic.simplify('a & b | a & !b'), 'a');
  assert.equal(logic.simplify('a | !a'), 'true');
  assert.equal(logic.simplify('a & !a'), 'false');
  assert.equal(logic.simplify('a -> b'), '!a | b');
  assert.equal(logic.simplify('a ^ b'), '!a & b | a & !b');
  assert.equal(logic.simplify('(a & b) | (!a & c) | (b & c)'), '!a & c | a & b'); // the consensus term b & c is redundant
  assert.equal(logic.simplify('a <-> b'), '!a & !b | a & b');
  assert.equal(logic.simplify('!(a | b)'), '!a & !b');
  assert.equal(logic.simplify('a & b | a & c | b & c'), 'a & b | a & c | b & c'); // majority is already minimal
  assert.equal(logic.simplify('true'), 'true');
});

test('simplify handles a four-variable function with a shared prime', () => {
  // f = sum of minterms (0, 1, 2, 5, 6, 7, 8, 9, 10, 14): the classic Quine-McCluskey exercise.
  const rows = [0, 1, 2, 5, 6, 7, 8, 9, 10, 14];
  const text = rows
    .map((m) => ['a', 'b', 'c', 'd'].map((v, i) => (((m >> (3 - i)) & 1) ? v : `!${v}`)).join(' & '))
    .join(' | ');
  const result = logic.simplify(text);
  assert.ok(logic.equivalent(text, result));
  assert.equal(result, '!a & b & d | !b & !c | c & !d'); // three terms; a brute-force search over all implicants confirms 3 is the minimum
});

test('simplify is equivalent to the input and never longer than the canonical form', () => {
  const state = { value: 99 };
  for (let i = 0; i < 60; i++) {
    const text = randomExpression(4, state);
    const simple = logic.simplify(text);
    assert.ok(logic.equivalent(text, simple), `${text} -> ${simple}`);
    const dnf = logic.canonicalDNF(text);
    assert.ok(simple.split(' | ').length <= dnf.split(' | ').length, text);
  }
});

test('every 3-variable function simplifies to an equivalent expression with the fewest terms', () => {
  const names = ['a', 'b', 'c'];
  // Every implicant is a pattern over {0, 1, -}; list the rows each one covers.
  const patterns = [];
  for (let p = 0; p < 27; p++) {
    const digits = [Math.floor(p / 9) % 3, Math.floor(p / 3) % 3, p % 3]; // 0, 1 or 2 = don't care
    const rows = [...Array(8).keys()].filter((m) => digits.every((d, i) => d === 2 || d === ((m >> (2 - i)) & 1)));
    patterns.push(rows.reduce((mask, m) => mask | (1 << m), 0));
  }
  const fewestTerms = (table) => {
    const usable = patterns.filter((mask) => (mask & ~table) === 0);
    const best = (covered, limit) => {
      if (covered === table) return 0;
      if (limit === 0) return Infinity;
      return Math.min(...usable.map((mask) => (mask & ~covered ? 1 + best(covered | mask, limit - 1) : Infinity)));
    };
    for (let k = 0; k <= 4; k++) if (best(0, k) === k || table === 0) return k;
    return Infinity;
  };
  for (let table = 0; table < 256; table++) {
    const text = [...Array(8).keys()]
      .filter((m) => (table >> m) & 1)
      .map((m) => names.map((v, i) => (((m >> (2 - i)) & 1) ? v : `!${v}`)).join(' & '))
      .join(' | ') || 'false';
    const simple = logic.simplify(text);
    assert.ok(logic.equivalent(text, simple), `table ${table}: ${simple}`);
    if (table !== 0 && table !== 255) assert.equal(simple.split(' | ').length, fewestTerms(table), `table ${table}: ${simple}`);
  }
});

test('canonical forms list the true rows (DNF) or exclude the false rows (CNF)', () => {
  assert.equal(logic.canonicalDNF('a ^ b'), '!a & b | a & !b');
  assert.equal(logic.canonicalCNF('a ^ b'), '(a | b) & (!a | !b)');
  assert.equal(logic.canonicalCNF('a & b'), '(a | b) & (a | !b) & (!a | b)');
  assert.equal(logic.canonicalCNF('a | b'), 'a | b');
  assert.equal(logic.canonicalDNF('a & !a'), 'false');
  assert.equal(logic.canonicalCNF('a | !a'), 'true');
  assert.equal(logic.canonicalCNF('a & !a'), 'false');
  for (const text of ['a -> b', 'a <-> (b ^ c)', '!(a & b) | c']) {
    assert.ok(logic.equivalent(text, logic.canonicalDNF(text)));
    assert.ok(logic.equivalent(text, logic.canonicalCNF(text)));
  }
});

// ----------------------------------------------------------------------- REPL

const REPL = fileURLToPath(new URL('./repl.mjs', import.meta.url));
const runRepl = (...input) => {
  const r = spawnSync(process.execPath, [REPL], { input: `${input.join('\n')}\n`, encoding: 'utf8', timeout: 10_000 });
  return { code: r.status, out: r.stdout.split('\n').filter(Boolean), err: r.stderr.split('\n').filter(Boolean) };
};

test('REPL :logic runs every operation', () => {
  const { code, out, err } = runRepl(
    ':logic table a & !b',
    ':logic simplify a & b | a & !b',
    ':logic simplify a -> b',
    ':logic check a | !a',
    ':logic check a & !a',
    ':logic check a & b',
    ':logic equiv a -> b ; !a | b',
    ':logic equiv a & b ; a | b',
    ':logic dnf a ^ b',
    ':logic cnf a ^ b',
  );
  assert.equal(code, 0);
  assert.deepEqual(err, []);
  assert.deepEqual(out, [
    'a b | a & !b',
    '0 0 | 0',
    '0 1 | 0',
    '1 0 | 1',
    '1 1 | 0',
    'a',
    '!a | b',
    'tautology (always true)',
    'contradiction (always false)',
    'satisfiable: true for 1 of 4 assignments, e.g. a=1, b=1',
    'equivalent',
    'not equivalent: they differ at a=0, b=1',
    '!a & b | a & !b',
    '(a | b) & (!a | !b)',
  ]);
});

test('REPL :logic reports usage problems and parse errors', () => {
  const { code, out, err } = runRepl(':logic', ':logic foo a', ':logic table', ':logic table a &', ':logic equiv a', ':logic table a & $');
  assert.equal(code, 0);
  assert.deepEqual(out, []);
  assert.equal(err.length, 6);
  assert.match(err[0], /usage: :logic <table\|simplify/);
  assert.match(err[1], /unknown logic operation "foo"/);
  assert.match(err[2], /usage: :logic table <expression>/);
  assert.match(err[3], /Unexpected end of input at position 3/);
  assert.match(err[4], /usage: :logic equiv/);
  assert.match(err[5], /Unexpected character "\$"/);
});
