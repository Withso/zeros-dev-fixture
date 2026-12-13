#!/usr/bin/env node
// An interactive REPL over calc.mjs.
//
//   node tools/r13-b/repl.mjs            floating-point arithmetic
//   node tools/r13-b/repl.mjs --exact    exact rational arithmetic
//
// Each line is a calculator statement (see calc.mjs) or a command starting
// with ':'. Results go to stdout, errors to stderr. Prompts and the banner are
// only printed when stdin and stdout are terminals, so piped input produces
// clean, scriptable output.
//
// Statements:
//   1 + 2 * 3          evaluate an expression (the result is also stored in `ans`)
//   x = 4 * 2          assign a variable
//   f(x, y) = x * y    define a function
//   !!   !<n>          re-run the previous / n-th history entry
//
// Commands: :help  :vars  :funcs  :history  :fmt <expr>  :parens <expr>
//           :simplify <expr>  :diff <expr> [wrt <var>]
//           :table <expr> from <a> to <b> [step <s>]  :integrate <expr> from <a> to <b>
//           :solve <expr or equation> between <a> and <b>  |  near <guess>
//           :convert <number> <unit> to <unit>  :expand <polynomial expression>
//           :quit (or :q, :exit)
//
// The numeric commands (:table, :integrate, :solve) use floating point even with
// --exact (session variables are converted to numbers). They work on one free
// variable, which is inferred from the expression.
//
// With --exact every value is a fraction (BigInt numerator and denominator):
// 0.1 + 0.2 is exactly 3/10, 1/3 stays 1/3. Non-integer results are shown with
// a decimal approximation, e.g. `1/3 ≈ 0.333333333333`.

import { realpathSync } from 'node:fs';
import readline from 'node:readline';
import { pathToFileURL } from 'node:url';
import {
  Calculator,
  EvaluationError,
  Fraction,
  Polynomial,
  convertQuantity,
  derivative,
  evaluate,
  integrate,
  parse,
  prettyPrint,
  simplify,
  solve,
  table,
  unparse,
} from './calc.mjs';

export const HELP = [
  'Statements:',
  '  <expression>        evaluate it, e.g. 2 * (3 + 4) ^ 2; the result is stored in ans',
  '  <name> = <expr>     assign a variable, e.g. x = 5',
  '  f(x, y) = <expr>    define a function, e.g. hyp(a, b) = sqrt(a^2 + b^2)',
  '  !!                  re-run the previous history entry',
  '  !<n>                re-run history entry number n',
  'Operators: + - * / ^ and parentheses. Constants: pi e tau (a variable of the same name overrides them).',
  'Functions: sin cos tan asin acos atan atan2 exp ln log10 log2 sqrt abs sign floor ceil round min max hypot',
  'Commands:',
  '  :help               show this help',
  '  :vars               list variables',
  '  :funcs              list user-defined functions',
  '  :history            list previous inputs',
  '  :fmt <expr>         pretty-print an expression with minimal parentheses (does not evaluate it)',
  '  :parens <expr>      show how an expression groups, with every operand parenthesised',
  '  :simplify <expr>    simplify an expression algebraically, e.g. 2*(3*x)+0 gives 6 * x',
  '  :diff <expr>        differentiate with respect to x; :diff <expr> wrt <var> picks the variable',
  '  :table <expr> from <a> to <b> [step <s>]   values of an expression over a range',
  '  :integrate <expr> from <a> to <b>          definite integral (Simpson rule)',
  '  :solve <expr> between <a> and <b>          root in an interval (bisection); an equation',
  '  :solve <expr> near <guess>                 such as cos(x) = x works too (Newton)',
  '  :convert <number> <unit> to <unit>         unit conversion, e.g. :convert 36 km/h to m/s',
  '  :expand <expr>      expand a polynomial expression, e.g. :expand (x+1)^3 gives x^3 + 3x^2 + 3x + 1',
  '  :quit               leave the REPL (also :q, :exit, or end of input)',
  'Start with --exact for exact fractions instead of floating point (0.1 + 0.2 = 3/10).',
];

export const USAGE = [
  'Usage: node repl.mjs [--exact] [--help]',
  '  --exact   exact rational arithmetic (fractions) instead of floating point',
  '  --help    show this message',
];

class ReplError extends Error {}

/** Format a result: at most 12 significant digits, so 0.1 + 0.2 prints as 0.3. */
export function formatNumber(value) {
  return String(Number(value.toPrecision(12)));
}

/**
 * Format an exact result: an integer as is, any other fraction followed by its
 * decimal approximation ("1/3 ≈ 0.333333333333").
 */
export function formatFraction(value) {
  return value.isInteger() ? String(value) : `${value} ≈ ${formatNumber(value.toNumber())}`;
}

/**
 * Create a REPL session. `handle(line)` processes one input line and returns
 * `{ out, err, quit }`: lines for stdout, lines for stderr, and whether the
 * user asked to quit. With `{ exact: true }` the session does exact rational
 * arithmetic.
 */
export function createSession({ exact = false } = {}) {
  const calc = new Calculator({}, { exact });
  const format = exact ? formatFraction : formatNumber;
  const history = [];
  const sources = new Map(); // function name -> definition text

  function evaluateExpression(text) {
    const ast = parse(text, { exact });
    if (ast.type === 'def') {
      throw new EvaluationError('A function definition cannot be used as a value');
    }
    return evaluate(ast, calc.vars, calc.functions, { exact });
  }

  function expandHistory(line, out) {
    if (!line.startsWith('!')) return line;
    let entry;
    if (line === '!!') {
      entry = history.at(-1);
      if (entry === undefined) throw new ReplError('No history yet');
    } else if (/^!\d+$/.test(line)) {
      const n = Number(line.slice(1));
      entry = history[n - 1];
      if (entry === undefined) throw new ReplError(`No history entry ${n}`);
    } else {
      throw new ReplError(`Invalid history reference '${line}'; use !! or !<number>`);
    }
    out.push(entry); // echo the expanded line, like a shell does
    return entry;
  }

  // The numeric commands work in floating point: session variables become numbers.
  function numericVars() {
    return Object.fromEntries(
      Object.entries(calc.vars).map(([name, value]) => [name, value instanceof Fraction ? value.toNumber() : value]),
    );
  }

  function numberFrom(text) {
    return evaluate(parse(text), numericVars(), calc.functions);
  }

  function runStatement(line, out) {
    const assignment = /^([A-Za-z_][A-Za-z0-9_]*)\s*=(?!=)\s*(.*)$/s.exec(line);
    if (assignment) {
      const [, name, expression] = assignment;
      const value = evaluateExpression(expression);
      calc.vars[name] = value;
      out.push(`${name} = ${format(value)}`);
      return;
    }
    const ast = parse(line, { exact });
    if (ast.type === 'def') {
      calc.define(ast.name, ast.params, ast.body);
      sources.set(ast.name, line);
      out.push(`defined ${ast.name}(${ast.params.join(', ')})`);
      return;
    }
    const value = evaluate(ast, calc.vars, calc.functions, { exact });
    calc.vars.ans = value;
    out.push(format(value));
  }

  // Returns true when the command asks to quit.
  function runCommand(line, out) {
    const [, commandName, argument] = /^:(\S*)\s*(.*)$/s.exec(line);
    const name = commandName.toLowerCase();
    switch (name) {
      case 'help':
        out.push(...HELP);
        return false;
      case 'vars': {
        const names = Object.keys(calc.vars).sort();
        out.push(...(names.length > 0 ? names.map((k) => `${k} = ${format(calc.vars[k])}`) : ['(no variables)']));
        return false;
      }
      case 'funcs': {
        const names = [...sources.keys()].sort();
        out.push(...(names.length > 0 ? names.map((k) => sources.get(k)) : ['(no functions)']));
        return false;
      }
      case 'history':
        out.push(...(history.length > 0 ? history.map((entry, i) => `${i + 1}: ${entry}`) : ['(no history)']));
        return false;
      case 'fmt':
      case 'parens':
        if (argument === '') throw new ReplError(`Usage: :${name} <expression>`);
        out.push(prettyPrint(argument, name === 'parens' ? { style: 'full' } : {}));
        return false;
      case 'simplify':
        if (argument === '') throw new ReplError('Usage: :simplify <expression>');
        out.push(unparse(simplify(parse(argument))));
        return false;
      case 'diff': {
        if (argument === '') throw new ReplError('Usage: :diff <expression> [wrt <variable>]');
        const withVariable = /^(.*\S)\s+wrt\s+([A-Za-z_][A-Za-z0-9_]*)$/s.exec(argument);
        out.push(withVariable ? derivative(withVariable[1], withVariable[2]) : derivative(argument));
        return false;
      }
      case 'table': {
        const m = /^(.*\S)\s+from\s+(.+?)\s+to\s+(.+?)(?:\s+step\s+(.+))?$/s.exec(argument);
        if (!m) throw new ReplError('Usage: :table <expression> from <a> to <b> [step <s>]');
        const rows = table(m[1], {
          from: numberFrom(m[2]),
          to: numberFrom(m[3]),
          ...(m[4] === undefined ? {} : { step: numberFrom(m[4]) }),
          vars: numericVars(),
          functions: calc.functions,
        });
        for (const row of rows) {
          const shown = row.error === undefined ? formatNumber(row.value) : `Error: ${row.error}`;
          out.push(`${formatNumber(row.x)} -> ${shown}`);
        }
        return false;
      }
      case 'integrate': {
        const m = /^(.*\S)\s+from\s+(.+?)\s+to\s+(.+)$/s.exec(argument);
        if (!m) throw new ReplError('Usage: :integrate <expression> from <a> to <b>');
        const value = integrate(m[1], numberFrom(m[2]), numberFrom(m[3]), {
          vars: numericVars(),
          functions: calc.functions,
        });
        out.push(formatNumber(value));
        return false;
      }
      case 'solve': {
        const options = { vars: numericVars(), functions: calc.functions };
        const interval = /^(.*\S)\s+between\s+(.+?)\s+and\s+(.+)$/s.exec(argument);
        const near = /^(.*\S)\s+near\s+(.+)$/s.exec(argument);
        if (interval) {
          options.bracket = [numberFrom(interval[2]), numberFrom(interval[3])];
        } else if (near) {
          options.guess = numberFrom(near[2]);
        } else {
          throw new ReplError('Usage: :solve <expression or equation> between <a> and <b>, or ... near <guess>');
        }
        out.push(formatNumber(solve((interval ?? near)[1], options)));
        return false;
      }
      case 'convert': {
        const m = /^(.+?)\s+to\s+(.+)$/s.exec(argument);
        if (!m) throw new ReplError('Usage: :convert <number> <unit> to <unit>, e.g. :convert 5 km to mi');
        const result = convertQuantity(m[1], m[2].trim(), { exact });
        out.push(exact ? formatFraction(result) : formatNumber(result));
        return false;
      }
      case 'expand': {
        if (argument === '') throw new ReplError('Usage: :expand <polynomial expression>');
        const polynomial = Polynomial.fromExpression(argument);
        out.push(polynomial.toString(Polynomial.variableOf(argument)));
        return false;
      }
      case 'quit':
      case 'q':
      case 'exit':
        return true;
      default:
        throw new ReplError(`Unknown command ':${name}'; type :help for a list of commands`);
    }
  }

  function handle(rawLine) {
    const out = [];
    const err = [];
    let quit = false;
    const line = rawLine.trim();
    if (line === '') return { out, err, quit };
    try {
      if (line.startsWith(':')) {
        quit = runCommand(line, out);
      } else {
        const expanded = expandHistory(line, out);
        history.push(expanded);
        runStatement(expanded, out);
      }
    } catch (error) {
      err.push(`Error: ${error.message}`);
    }
    return { out, err, quit };
  }

  return { handle };
}

/** Parse command-line flags: `{ exact, help }`, or `{ unknown }` for an unrecognised one. */
export function parseArgs(argv) {
  const options = { exact: false, help: false };
  for (const arg of argv) {
    if (arg === '--exact') options.exact = true;
    else if (arg === '--help' || arg === '-h') options.help = true;
    else return { unknown: arg };
  }
  return options;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.unknown !== undefined) {
    process.stderr.write(`Unknown option '${args.unknown}'\n${USAGE.join('\n')}\n`);
    process.exitCode = 2;
    return;
  }
  if (args.help) {
    process.stdout.write(`${USAGE.join('\n')}\n`);
    return;
  }
  const interactive = Boolean(process.stdin.isTTY && process.stdout.isTTY);
  const session = createSession({ exact: args.exact });
  const rl = readline.createInterface({
    input: process.stdin,
    output: interactive ? process.stdout : undefined,
    terminal: interactive,
    prompt: '> ',
    historySize: 1000,
  });

  if (interactive) {
    process.stdout.write(`calc REPL${args.exact ? ' (exact fractions)' : ''}: type :help for help, :quit to exit\n`);
    rl.prompt();
  }
  let quit = false;
  for await (const line of rl) {
    const result = session.handle(line);
    for (const text of result.out) process.stdout.write(`${text}\n`);
    for (const text of result.err) process.stderr.write(`${text}\n`);
    quit = result.quit;
    if (quit) break;
    if (interactive) rl.prompt();
  }
  rl.close();
  if (interactive && !quit) process.stdout.write('\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  await main();
}
