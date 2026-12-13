import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPL = fileURLToPath(new URL('./repl.mjs', import.meta.url));

// Feed `lines` to the REPL on stdin (then close it) and collect the results.
function run(...lines) {
  const result = spawnSync(process.execPath, [REPL], {
    input: lines.map((l) => `${l}\n`).join(''),
    encoding: 'utf8',
    timeout: 10_000,
  });
  assert.equal(result.error, undefined, 'the REPL process should start and finish in time');
  return { code: result.status, stdout: result.stdout, stderr: result.stderr };
}

describe('repl (child process, piped stdin)', () => {
  test('evaluates an expression, prints only the result and exits 0 at end of input', () => {
    const r = run('1 + 2 * 3');
    assert.equal(r.stdout, '7\n');
    assert.equal(r.stderr, '');
    assert.equal(r.code, 0);
  });

  test('handles several lines in order and ignores blank lines', () => {
    const r = run('1 + 1', '', '   ', '2 * 3', '2 ^ 10');
    assert.equal(r.stdout, '2\n6\n1024\n');
  });

  test('formats floating-point results without rounding noise', () => {
    const r = run('0.1 + 0.2', '1 / 3', '2 ^ 0.5');
    assert.equal(r.stdout, '0.3\n0.333333333333\n1.41421356237\n');
  });

  test('errors go to stderr and the REPL keeps going', () => {
    const r = run('1 / 0', '2 +', '1 $ 2', 'nope + 1', '3 + 4');
    assert.equal(r.stdout, '7\n');
    const errors = r.stderr.trim().split('\n');
    assert.equal(errors.length, 4);
    assert.ok(errors.every((e) => e.startsWith('Error: ')));
    assert.match(errors[0], /Division by zero/);
    assert.match(errors[1], /end of input/);
    assert.match(errors[2], /Unexpected character '\$'/);
    assert.match(errors[3], /Undefined variable 'nope'/);
    assert.equal(r.code, 0);
  });

  test('assigns variables and uses them in later lines', () => {
    const r = run('x = 5', 'y = x * 2', 'x + y');
    assert.equal(r.stdout, 'x = 5\ny = 10\n15\n');
  });

  test(':vars lists variables sorted by name, or says there are none', () => {
    assert.equal(run(':vars').stdout, '(no variables)\n');
    const r = run('b = 2', 'a = 1.5', ':vars');
    assert.equal(r.stdout, 'b = 2\na = 1.5\na = 1.5\nb = 2\n');
  });

  test('the last result is available as ans', () => {
    const r = run('6 * 7', 'ans + 1', 'ans / 2', ':vars');
    assert.equal(r.stdout, '42\n43\n21.5\nans = 21.5\n');
  });

  test('defines and calls functions, and :funcs lists them', () => {
    assert.equal(run(':funcs').stdout, '(no functions)\n');
    const r = run('f(x) = x * 2', 'hyp(a, b) = sqrt(a^2 + b^2)', 'f(21)', 'hyp(3, 4)', 'max(f(1), 3)', ':funcs');
    assert.equal(
      r.stdout,
      'defined f(x)\ndefined hyp(a, b)\n42\n5\n3\nf(x) = x * 2\nhyp(a, b) = sqrt(a^2 + b^2)\n',
    );
    assert.equal(r.stderr, '');
  });

  test(':help lists every command', () => {
    const r = run(':help');
    for (const command of [':help', ':vars', ':funcs', ':history', ':quit']) {
      assert.ok(r.stdout.includes(command), `help mentions ${command}`);
    }
    assert.equal(r.stderr, '');
  });

  test(':history lists numbered inputs, including failed ones, but not commands', () => {
    assert.equal(run(':history').stdout, '(no history)\n');
    const r = run('1 + 1', ':vars', 'x = 3', '1 / 0', ':history');
    assert.equal(r.stdout, '2\nans = 2\nx = 3\n1: 1 + 1\n2: x = 3\n3: 1 / 0\n');
  });

  test('!! and !n re-run history entries and echo them', () => {
    const r = run('x = 2', 'x * 10', '!!', '!1', '!2', ':history');
    assert.equal(
      r.stdout,
      ['x = 2', '20', 'x * 10', '20', 'x = 2', 'x = 2', 'x * 10', '20',
        '1: x = 2', '2: x * 10', '3: x * 10', '4: x = 2', '5: x * 10', ''].join('\n'),
    );
  });

  test('invalid history references are errors', () => {
    const r = run('!!', '!9', '!x', '1 + 1', '!0');
    assert.equal(r.stdout, '2\n');
    const errors = r.stderr.trim().split('\n');
    assert.equal(errors.length, 4);
    assert.match(errors[0], /No history yet/);
    assert.match(errors[1], /No history entry 9/);
    assert.match(errors[2], /Invalid history reference/);
    assert.match(errors[3], /No history entry 0/);
  });

  test(':quit stops processing the rest of the input (and :q works too)', () => {
    const r = run('1', ':quit', '2', '3');
    assert.equal(r.stdout, '1\n');
    assert.equal(r.code, 0);
    assert.equal(run('4', ':q', '5').stdout, '4\n');
  });

  test(':quit exits promptly even when stdin stays open', async () => {
    const child = spawn(process.execPath, [REPL], { stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => (stdout += chunk));
    const timer = setTimeout(() => child.kill('SIGKILL'), 10_000);
    child.stdin.write('2 + 2\n:quit\n'); // note: stdin is never ended
    const [code, signal] = await new Promise((resolve) => child.on('close', (c, s) => resolve([c, s])));
    clearTimeout(timer);
    assert.equal(signal, null, 'the REPL should exit by itself');
    assert.equal(code, 0);
    assert.equal(stdout, '4\n');
  });

  test('unknown commands are errors and the REPL keeps going', () => {
    const r = run(':frobnicate', ':', '5 * 5');
    assert.equal(r.stdout, '25\n');
    const errors = r.stderr.trim().split('\n');
    assert.equal(errors.length, 2);
    assert.match(errors[0], /Unknown command ':frobnicate'/);
    assert.match(errors[1], /Unknown command ':'/);
  });
});
