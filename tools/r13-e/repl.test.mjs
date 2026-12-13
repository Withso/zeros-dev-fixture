import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPL = fileURLToPath(new URL('./repl.mjs', import.meta.url));

// Runs the REPL with `input` piped to stdin and waits for it to exit.
function run(input) {
  const result = spawnSync(process.execPath, [REPL], { input, encoding: 'utf8', timeout: 10_000 });
  assert.equal(result.error, undefined);
  return { code: result.status, stdout: result.stdout, stderr: result.stderr };
}

test('evaluates an expression and prints the result', () => {
  const { code, stdout, stderr } = run('1 + 2 * 3\n');
  assert.equal(stdout, '7\n');
  assert.equal(stderr, '');
  assert.equal(code, 0);
});

test('prints one result per line, ignores blank lines, and prints no prompt when piped', () => {
  const { stdout, code } = run('1+1\n\n   \n2+2\nmax(3, 9, 4)\n');
  assert.equal(stdout, '2\n4\n9\n');
  assert.equal(code, 0);
});

test('assigns variables and uses them in later lines', () => {
  const { stdout } = run('x = 5\ny = x * 2\nx + y\n');
  assert.equal(stdout, 'x = 5\ny = 10\n15\n');
});

test('defines and calls user functions', () => {
  const { stdout, stderr } = run('f(x) = x*2\ng(a, b) = sqrt(a^2 + b^2)\nf(21)\ng(3, 4)\n');
  assert.equal(stdout, 'defined f(x)\ndefined g(a, b)\n42\n5\n');
  assert.equal(stderr, '');
});

test('ans holds the previous result', () => {
  const { stdout } = run('6 * 7\nans + 8\nans / 5\n');
  assert.equal(stdout, '42\n50\n10\n');
});

test('rounds floating-point noise in results', () => {
  const { stdout } = run('0.1 + 0.2\n1 / 3\n');
  assert.equal(stdout, '0.3\n0.333333333333\n');
});

test('reports errors on stderr and keeps going', () => {
  const { code, stdout, stderr } = run('1 +\n2 + 2\n1 / 0\nnope + 1\n3 $ 4\nsqrt(-1)\n5 + 5\n');
  assert.equal(stdout, '4\n10\n');
  const lines = stderr.trim().split('\n');
  assert.equal(lines.length, 5);
  assert.match(lines[0], /^error: unexpected end of input/);
  assert.match(lines[1], /^error: division by zero/);
  assert.match(lines[2], /^error: undefined variable 'nope'/);
  assert.match(lines[3], /^error: unexpected character '\$'/);
  assert.match(lines[4], /^error: sqrt\(-1\) is not a real number/);
  assert.equal(code, 0);
});

test(':vars lists variables and functions, or says nothing is defined', () => {
  assert.equal(run(':vars\n').stdout, '(nothing defined)\n');
  const { stdout } = run('b = 2\na = 1\ng(x, y) = x + y\n:vars\n');
  assert.equal(stdout, 'b = 2\na = 1\ndefined g(x, y)\na = 1\nans = 1\nb = 2\ng(x, y) = x + y\n');
});

test(':help describes the commands and built-in functions', () => {
  const { stdout, stderr, code } = run(':help\n');
  for (const text of [':help', ':vars', ':history', ':quit', 'sin, cos, sqrt, min, max', 'f(x) = x * 2', 'ans']) {
    assert.ok(stdout.includes(text), `help should mention ${text}`);
  }
  assert.equal(stderr, '');
  assert.equal(code, 0);
});

test(':history lists the lines entered, numbered from 1', () => {
  const { stdout } = run('1 + 1\nx = 3\n:history\n');
  assert.equal(stdout, '2\nx = 3\n  1  1 + 1\n  2  x = 3\n  3  :history\n');
});

test('!N and !! re-run a history entry and echo it', () => {
  const { stdout, stderr } = run('1 + 2\n2 * 5\n!2\n!!\n!1\n!9\n');
  assert.equal(stdout, '3\n10\n> 2 * 5\n10\n> 2 * 5\n10\n> 1 + 2\n3\n');
  assert.equal(stderr, 'error: no history entry !9\n');
});

test(':quit stops processing the remaining input', () => {
  const { code, stdout } = run('1 + 1\n:quit\n2 + 2\n');
  assert.equal(stdout, '2\n');
  assert.equal(code, 0);
  assert.equal(run(':q\n3 + 3\n').stdout, '');
});

test('unknown commands are reported on stderr and the session continues', () => {
  const { stdout, stderr, code } = run(':nope\n4 + 4\n');
  assert.equal(stderr, "error: unknown command ':nope' (try :help)\n");
  assert.equal(stdout, '8\n');
  assert.equal(code, 0);
});

test('exits cleanly at end of input without :quit', () => {
  const result = run('2 ^ 10');
  assert.equal(result.stdout, '1024\n');
  assert.equal(result.code, 0);
  const empty = run('');
  assert.equal(empty.stdout, '');
  assert.equal(empty.code, 0);
});

test('works interactively: state persists across separate writes to stdin', { timeout: 20_000 }, async () => {
  const child = spawn(process.execPath, [REPL], { stdio: ['pipe', 'pipe', 'pipe'] });
  let stdout = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    stdout += chunk;
  });
  const closed = new Promise((resolve) => child.on('close', resolve));
  const waitFor = (text) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`timed out waiting for ${JSON.stringify(text)}; got ${JSON.stringify(stdout)}`)), 5000);
      const check = () => {
        if (stdout.includes(text)) {
          clearTimeout(timer);
          child.stdout.off('data', check);
          resolve();
        }
      };
      child.stdout.on('data', check);
      check();
    });

  try {
    child.stdin.write('x = 4\n');
    await waitFor('x = 4\n');
    child.stdin.write('x * 2.5\n');
    await waitFor('10\n');
    child.stdin.write('ans + x\n');
    await waitFor('14\n');
    child.stdin.write(':quit\n');
    assert.equal(await closed, 0);
    assert.equal(stdout, 'x = 4\n10\n14\n');
  } finally {
    child.kill();
  }
});
