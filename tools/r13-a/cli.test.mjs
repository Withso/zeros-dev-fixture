import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const CLI = fileURLToPath(new URL('./cli.mjs', import.meta.url));

function run(...args) {
  return spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8' });
}

test('prints all statistics as JSON', () => {
  const { status, stdout, stderr } = run('2', '4', '4', '4', '5', '5', '7', '9');
  assert.equal(status, 0);
  assert.equal(stderr, '');
  assert.deepEqual(JSON.parse(stdout), {
    count: 8,
    mean: 5,
    median: 4.5,
    mode: [4],
    variance: 4,
    stddev: 2,
    sampleVariance: 32 / 7,
    sampleStddev: Math.sqrt(32 / 7),
    percentiles: { p25: 4, p50: 4.5, p75: 5.5 },
  });
});

test('accepts negative and decimal numbers', () => {
  const { status, stdout } = run('-1', '1.5', '-1');
  assert.equal(status, 0);
  const out = JSON.parse(stdout);
  assert.equal(out.count, 3);
  assert.deepEqual(out.mode, [-1]);
  assert.equal(out.median, -1);
});

test('single value gives null sample statistics', () => {
  const { status, stdout } = run('7');
  assert.equal(status, 0);
  const out = JSON.parse(stdout);
  assert.equal(out.mean, 7);
  assert.equal(out.variance, 0);
  assert.equal(out.sampleVariance, null);
  assert.equal(out.sampleStddev, null);
});

test('reports ties in mode', () => {
  const { stdout } = run('3', '1', '3', '1', '2');
  assert.deepEqual(JSON.parse(stdout).mode, [1, 3]);
});

test('exits 1 with usage when no numbers are given', () => {
  const { status, stdout, stderr } = run();
  assert.equal(status, 1);
  assert.equal(stdout, '');
  assert.match(stderr, /no numbers given/);
  assert.match(stderr, /usage:/);
});

test('exits 1 on non-numeric, empty or non-finite arguments', () => {
  for (const bad of ['abc', '', '  ', 'Infinity', 'NaN', '1,2']) {
    const { status, stdout, stderr } = run('1', bad);
    assert.equal(status, 1, `arg ${JSON.stringify(bad)}`);
    assert.equal(stdout, '');
    assert.match(stderr, /not a finite number/);
  }
});
