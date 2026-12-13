#!/usr/bin/env node
import { slugify } from "./slugify.ts";

const USAGE = `Usage: wu-slug [--sep <s>] [--max <n>] [--keep-case] [--no-and] [--strip-stopwords] [--max-words <n>] <text...>
       echo "text" | wu-slug [--sep <s>] [--max <n>] [--keep-case] [--no-and] [--strip-stopwords] [--max-words <n>]`;

export async function main(argv: string[]): Promise<number> {
  let separator: string | undefined;
  let maxLength: number | undefined;
  let keepCase = false;
  let noAnd = false;
  let stripStopwords = false;
  let maxWords: number | undefined;
  const words: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "-h" || a === "--help") {
      console.log(USAGE);
      return 0;
    } else if (a === "--sep") {
      if (i + 1 >= argv.length) { console.error("--sep requires a value"); return 2; }
      separator = argv[++i];
    } else if (a === "--max-words") {
      const n = Number(argv[++i]);
      if (!Number.isInteger(n) || n < 1) { console.error("--max-words requires a positive integer"); return 2; }
      maxWords = n;
    } else if (a === "--strip-stopwords") {
      stripStopwords = true;
    } else if (a === "--no-and") {
      noAnd = true;
    } else if (a === "--keep-case") {
      keepCase = true;
    } else if (a === "--max") {
      const n = Number(argv[++i]);
      if (!Number.isInteger(n) || n < 0) { console.error("--max requires a non-negative integer"); return 2; }
      maxLength = n;
    } else {
      words.push(a);
    }
  }
  let lines: string[];
  if (words.length > 0) {
    lines = [words.join(" ")];
  } else if (!process.stdin.isTTY) {
    let data = "";
    for await (const chunk of process.stdin) data += chunk;
    lines = data.split(/\r?\n/).filter((l) => l.trim() !== "");
  } else {
    console.error(USAGE);
    return 2;
  }
  for (const line of lines) console.log(slugify(line, { separator, maxLength, keepCase, noAnd, stripStopwords, maxWords }));
  return 0;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  process.exitCode = await main(process.argv.slice(2));
}
