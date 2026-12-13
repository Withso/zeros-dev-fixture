#!/usr/bin/env node
// An interactive REPL over calc.mjs.
//
//   node tools/r13-b/repl.mjs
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
// Commands: :help  :vars  :funcs  :history  :quit (or :q, :exit)

import { realpathSync } from 'node:fs';
import readline from 'node:readline';
import { pathToFileURL } from 'node:url';
import { Calculator, EvaluationError, evaluate, parse } from './calc.mjs';

export const HELP = [
  'Statements:',
  '  <expression>        evaluate it, e.g. 2 * (3 + 4) ^ 2; the result is stored in ans',
  '  <name> = <expr>     assign a variable, e.g. x = 5',
  '  f(x, y) = <expr>    define a function, e.g. hyp(a, b) = sqrt(a^2 + b^2)',
  '  !!                  re-run the previous history entry',
  '  !<n>                re-run history entry number n',
  'Operators: + - * / ^ and parentheses. Built-in functions: sin cos sqrt min max',
  'Commands:',
  '  :help               show this help',
  '  :vars               list variables',
  '  :funcs              list user-defined functions',
  '  :history            list previous inputs',
  '  :quit               leave the REPL (also :q, :exit, or end of input)',
];

class ReplError extends Error {}

/** Format a result: at most 12 significant digits, so 0.1 + 0.2 prints as 0.3. */
export function formatNumber(value) {
  return String(Number(value.toPrecision(12)));
}

/**
 * Create a REPL session. `handle(line)` processes one input line and returns
 * `{ out, err, quit }`: lines for stdout, lines for stderr, and whether the
 * user asked to quit.
 */
export function createSession() {
  const calc = new Calculator();
  const history = [];
  const sources = new Map(); // function name -> definition text

  function evaluateExpression(text) {
    const ast = parse(text);
    if (ast.type === 'def') {
      throw new EvaluationError('A function definition cannot be used as a value');
    }
    return evaluate(ast, calc.vars, calc.functions);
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

  function runStatement(line, out) {
    const assignment = /^([A-Za-z_][A-Za-z0-9_]*)\s*=(?!=)\s*(.*)$/s.exec(line);
    if (assignment) {
      const [, name, expression] = assignment;
      const value = evaluateExpression(expression);
      calc.vars[name] = value;
      out.push(`${name} = ${formatNumber(value)}`);
      return;
    }
    const ast = parse(line);
    if (ast.type === 'def') {
      calc.define(ast.name, ast.params, ast.body);
      sources.set(ast.name, line);
      out.push(`defined ${ast.name}(${ast.params.join(', ')})`);
      return;
    }
    const value = evaluate(ast, calc.vars, calc.functions);
    calc.vars.ans = value;
    out.push(formatNumber(value));
  }

  // Returns true when the command asks to quit.
  function runCommand(line, out) {
    const name = line.slice(1).split(/\s+/)[0].toLowerCase();
    switch (name) {
      case 'help':
        out.push(...HELP);
        return false;
      case 'vars': {
        const names = Object.keys(calc.vars).sort();
        out.push(...(names.length > 0 ? names.map((k) => `${k} = ${formatNumber(calc.vars[k])}`) : ['(no variables)']));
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

async function main() {
  const interactive = Boolean(process.stdin.isTTY && process.stdout.isTTY);
  const session = createSession();
  const rl = readline.createInterface({
    input: process.stdin,
    output: interactive ? process.stdout : undefined,
    terminal: interactive,
    prompt: '> ',
    historySize: 1000,
  });

  if (interactive) {
    process.stdout.write('calc REPL: type :help for help, :quit to exit\n');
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
