import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPL = fileURLToPath(new URL('./repl.mjs', import.meta.url));

// Runs the REPL with the given lines piped to stdin.
function repl(...lines) {
  const r = spawnSync(process.execPath, [REPL], {
    input: lines.length ? `${lines.join('\n')}\n` : '',
    encoding: 'utf8',
    timeout: 10_000,
  });
  return {
    code: r.status,
    out: r.stdout.split('\n').filter(Boolean),
    err: r.stderr.split('\n').filter(Boolean),
  };
}

test('evaluates each line and prints one result per line', () => {
  const { code, out, err } = repl('1+1', '2*(3+4)', '2^3^2', '10/4');
  assert.equal(code, 0);
  assert.deepEqual(out, ['2', '14', '512', '2.5']);
  assert.deepEqual(err, []);
});

test('hides floating-point noise in displayed results', () => {
  assert.deepEqual(repl('0.1+0.2', '1/3').out, ['0.3', '0.333333333333333']);
});

test('supports built-in functions', () => {
  assert.deepEqual(repl('sqrt(16)', 'max(1, 7, 3)', 'min(4, 2)', 'cos(0)').out, ['4', '7', '2', '1']);
});

test('defines and calls user functions across lines', () => {
  const { out, err } = repl('f(x) = x*2', 'g(a, b) = f(a) + b', 'f(4)', 'g(1, 10)');
  assert.deepEqual(out, ['defined f(x)', 'defined g(a, b)', '8', '12']);
  assert.deepEqual(err, []);
});

test('assigns variables and uses them in later lines', () => {
  const { out } = repl('x = 5', 'y=x*2', 'x + y');
  assert.deepEqual(out, ['x = 5', 'y = 10', '15']);
});

test('ans holds the previous result', () => {
  assert.deepEqual(repl('6*7', 'ans + 1', 'ans*2').out, ['42', '43', '86']);
});

test(':vars lists variables sorted by name', () => {
  assert.deepEqual(repl('b = 2', 'a = 1.5', ':vars').out, ['b = 2', 'a = 1.5', 'a = 1.5', 'b = 2']);
  assert.deepEqual(repl('5', ':vars').out, ['5', 'ans = 5']);
});

test(':vars on a fresh session says there are none', () => {
  assert.deepEqual(repl(':vars').out, ['(no variables)']);
});

test(':help describes the commands', () => {
  const { code, out } = repl(':help');
  assert.equal(code, 0);
  const text = out.join('\n');
  for (const word of [':vars', ':history', ':help', ':quit', '!!']) {
    assert.ok(text.includes(word), `help mentions ${word}`);
  }
});

test(':quit stops reading further input', () => {
  const { code, out } = repl('1', ':quit', '2', '3');
  assert.equal(code, 0);
  assert.deepEqual(out, ['1']);
});

test('end of input without :quit exits cleanly', () => {
  const none = repl();
  assert.equal(none.code, 0);
  assert.deepEqual(none.out, []);
  assert.equal(repl('1+1').code, 0);
});

test('errors go to stderr and do not end the session', () => {
  const { code, out, err } = repl('1/0', '2+', 'nope', '3+3');
  assert.equal(code, 0);
  assert.deepEqual(out, ['6']);
  assert.equal(err.length, 3);
  assert.match(err[0], /^error: Division by zero/);
  assert.match(err[1], /^error: .*end of input/);
  assert.match(err[2], /^error: Undefined variable "nope"/);
});

test(':history lists earlier lines and !! repeats the last one', () => {
  const { out } = repl('1+1', 'x = 3', ':history', '!!', ':history');
  assert.deepEqual(out, [
    '2', 'x = 3',
    '1: 1+1', '2: x = 3',
    '> x = 3', 'x = 3',
    '1: 1+1', '2: x = 3', '3: x = 3',
  ]);
});

test('!n repeats a numbered history entry and bad references are errors', () => {
  const { out, err } = repl('10+1', '20+2', '!1', '!9', '!!');
  assert.deepEqual(out, ['11', '22', '> 10+1', '11', '> 10+1', '11']);
  assert.equal(err.length, 1);
  assert.match(err[0], /no such history entry "!9"/);
});

test('unknown commands, blank lines and a clean stdout when piped', () => {
  const { code, out, err } = repl('', '   ', ':bogus', '4', '', ':vars extra');
  assert.equal(code, 0);
  assert.deepEqual(out, ['4', 'ans = 4']);
  assert.equal(err.length, 1);
  assert.match(err[0], /unknown command ":bogus"/);
});
