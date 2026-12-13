#!/usr/bin/env node
import { mean, median, mode, variance, stddev, percentile } from './stats.mjs';

function fail(message) {
  console.error(`error: ${message}`);
  console.error('usage: node cli.mjs <number> [<number> ...]');
  process.exit(1);
}

function parseNumber(arg) {
  const n = arg.trim() === '' ? NaN : Number(arg);
  if (!Number.isFinite(n)) fail(`not a finite number: ${JSON.stringify(arg)}`);
  return n;
}

const args = process.argv.slice(2);
if (args.length === 0) fail('no numbers given');

const values = args.map(parseNumber);
const canSample = values.length >= 2;

const result = {
  count: values.length,
  mean: mean(values),
  median: median(values),
  mode: mode(values),
  variance: variance(values),
  stddev: stddev(values),
  sampleVariance: canSample ? variance(values, { sample: true }) : null,
  sampleStddev: canSample ? stddev(values, { sample: true }) : null,
  percentiles: {
    p25: percentile(values, 25),
    p50: percentile(values, 50),
    p75: percentile(values, 75),
  },
};

console.log(JSON.stringify(result, null, 2));
