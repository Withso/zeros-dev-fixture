import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const CLI = fileURLToPath(new URL('./cli.mjs', import.meta.url));

function run(...args) {
  const r = spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8' });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
}

test('prints all statistics as JSON', () => {
  const { code, stdout, stderr } = run('2', '4', '4', '4', '5', '5', '7', '9');
  assert.equal(code, 0);
  assert.equal(stderr, '');
  assert.deepEqual(JSON.parse(stdout), {
    count: 8,
    mean: 5,
    median: 4.5,
    mode: [4],
    variance: 4,
    stddev: 2,
    percentiles: { p25: 4, p50: 4.5, p75: 5.5 },
  });
});

test('accepts negative and fractional numbers', () => {
  const { code, stdout } = run('-1', '1', '0.5');
  assert.equal(code, 0);
  const out = JSON.parse(stdout);
  assert.equal(out.count, 3);
  assert.equal(out.median, 0.5);
  assert.deepEqual(out.mode, [-1, 0.5, 1]);
});

test('reports multiple modes as an array', () => {
  const { stdout } = run('1', '1', '2', '2', '3');
  assert.deepEqual(JSON.parse(stdout).mode, [1, 2]);
});

test('single number works', () => {
  const { code, stdout } = run('7');
  assert.equal(code, 0);
  const out = JSON.parse(stdout);
  assert.equal(out.mean, 7);
  assert.equal(out.variance, 0);
  assert.equal(out.percentiles.p75, 7);
});

test('no arguments exits 1 with usage on stderr', () => {
  const { code, stdout, stderr } = run();
  assert.equal(code, 1);
  assert.equal(stdout, '');
  assert.match(stderr, /no numbers given/);
  assert.match(stderr, /usage:/);
});

test('invalid arguments exit 1 and name the bad value', () => {
  for (const bad of ['abc', '', 'NaN', 'Infinity']) {
    const { code, stdout, stderr } = run('1', bad, '3');
    assert.equal(code, 1, `exit code for "${bad}"`);
    assert.equal(stdout, '');
    assert.match(stderr, /not a finite number/);
  }
});
