import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPL = fileURLToPath(new URL('./repl.mjs', import.meta.url));

function run(lines) {
  const input = Array.isArray(lines) ? lines.join('\n') + '\n' : lines;
  const { status, stdout, stderr } = spawnSync(process.execPath, [REPL], { input, encoding: 'utf8' });
  return { status, out: stdout.split('\n').filter(Boolean), err: stderr.split('\n').filter(Boolean) };
}

test('evaluates expressions, one result per line, with no prompt or banner when piped', () => {
  const { status, out, err } = run(['1 + 2 * 3', '(1 + 2) * 3', '2 ^ 10']);
  assert.equal(status, 0);
  assert.deepEqual(out, ['7', '9', '1024']);
  assert.deepEqual(err, []);
});

test('ignores blank and whitespace-only lines', () => {
  const { out } = run(['', '   ', '4 / 2', '\t']);
  assert.deepEqual(out, ['2']);
});

test('trims floating point noise in displayed results', () => {
  const { out } = run(['0.1 + 0.2', '1 / 3']);
  assert.deepEqual(out, ['0.3', '0.333333333333']);
});

test('assigns variables and uses them in later lines', () => {
  const { out } = run(['x = 5', 'y = x * 2', 'x + y']);
  assert.deepEqual(out, ['x = 5', 'y = 10', '15']);
});

test('ans holds the last result and is read-only', () => {
  const { out, err } = run(['6 * 7', 'ans + 8', 'ans = 1', 'ans']);
  assert.deepEqual(out, ['42', '50', '50']);
  assert.deepEqual(err, ['error: "ans" is read-only']);
});

test('defines and calls user functions', () => {
  const { out } = run(['f(x) = x * 2', 'g(a, b) = f(a) + b', 'g(3, 4)', 'answer() = 42', 'answer()']);
  assert.deepEqual(out, ['defined f(x)', 'defined g(a, b)', '10', 'defined answer()', '42']);
});

test('supports the built-in functions', () => {
  const { out } = run(['sqrt(16)', 'max(1, 9, 4)', 'min(3, 2)', 'cos(0)', 'sin(0)']);
  assert.deepEqual(out, ['4', '9', '2', '1', '0']);
});

test(':vars lists variables sorted, then functions; reports (none) when empty', () => {
  const empty = run([':vars']);
  assert.deepEqual(empty.out, ['(none)']);
  const { out } = run(['b = 2', 'a = 1.5', 'double(x) = x * 2', 'area(w, h) = w * h', ':vars']);
  // ans (the last assigned value) is listed with the variables
  assert.deepEqual(out.slice(4), ['a = 1.5', 'ans = 1.5', 'b = 2', 'area(w, h)', 'double(x)']);
});

test(':help lists the commands', () => {
  const { status, out } = run([':help']);
  assert.equal(status, 0);
  const text = out.join('\n');
  for (const word of [':help', ':vars', ':history', ':quit', '!!', 'sqrt', 'ans']) {
    assert.ok(text.includes(word), `help should mention ${word}`);
  }
});

test(':history numbers previous inputs and skips commands', () => {
  const empty = run([':history']);
  assert.deepEqual(empty.out, ['(history is empty)']);
  const { out } = run(['1 + 1', 'x = 3', ':vars', 'f(x) = x', ':history']);
  assert.deepEqual(out.slice(-3), ['1: 1 + 1', '2: x = 3', '3: f(x) = x']);
});

test('!! and !n re-run history entries and add them to history', () => {
  const { out } = run(['2 + 3', 'x = 4', '!!', '!1', ':history']);
  assert.deepEqual(out, ['5', 'x = 4', '[2] x = 4', 'x = 4', '[1] 2 + 3', '5', '1: 2 + 3', '2: x = 4', '3: x = 4', '4: 2 + 3']);
});

test('!! and !n report missing history entries on stderr', () => {
  const { out, err } = run(['!!', '1 + 1', '!7', '!0']);
  assert.deepEqual(out, ['2']);
  assert.deepEqual(err, ['error: history is empty', 'error: no history entry 7', 'error: no history entry 0']);
});

test(':quit stops processing the remaining lines and exits 0', () => {
  const { status, out } = run(['1 + 1', ':quit', '2 + 2']);
  assert.equal(status, 0);
  assert.deepEqual(out, ['2']);
});

test(':q and :exit are aliases, and end of input exits 0 without :quit', () => {
  assert.deepEqual(run(['1', ':q', '2']).out, ['1']);
  assert.deepEqual(run(['1', ':exit', '2']).out, ['1']);
  const eof = run('3 + 4');
  assert.equal(eof.status, 0);
  assert.deepEqual(eof.out, ['7']);
});

test('errors go to stderr, the REPL keeps going and still exits 0', () => {
  const { status, out, err } = run(['1 / 0', 'missing + 1', '2 +', 'foo(1)', ':nope', '3 * 3']);
  assert.equal(status, 0);
  assert.deepEqual(out, ['9']);
  assert.deepEqual(err, [
    'error: Division by zero',
    'error: Undefined variable "missing"',
    'error: Unexpected end of input',
    'error: Undefined function "foo"',
    'error: unknown command ":nope" (try :help)',
  ]);
});
