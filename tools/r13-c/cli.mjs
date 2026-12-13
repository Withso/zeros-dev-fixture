#!/usr/bin/env node
import { pathToFileURL } from 'node:url';
import { mean, median, mode, variance, stddev, percentile } from './stats.mjs';

const USAGE = 'usage: node cli.mjs <number> [<number> ...]';

export function parseNumbers(args) {
  if (args.length === 0) {
    throw new RangeError(`no numbers given\n${USAGE}`);
  }
  return args.map((arg) => {
    const n = arg.trim() === '' ? NaN : Number(arg);
    if (!Number.isFinite(n)) {
      throw new TypeError(`not a finite number: "${arg}"`);
    }
    return n;
  });
}

export function computeStats(values) {
  return {
    count: values.length,
    mean: mean(values),
    median: median(values),
    mode: mode(values),
    variance: variance(values),
    stddev: stddev(values),
    percentiles: {
      p25: percentile(values, 25),
      p50: percentile(values, 50),
      p75: percentile(values, 75),
    },
  };
}

function main(args) {
  try {
    console.log(JSON.stringify(computeStats(parseNumbers(args)), null, 2));
  } catch (err) {
    console.error(`error: ${err.message}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2));
}
