#!/usr/bin/env node
// Interactive REPL over calc.mjs.
//
//   1 + 2 * 3        evaluate an expression
//   x = 5            assign a variable (ans always holds the last result)
//   f(x) = x * 2     define a function
//   !! / !n          re-run the previous / n-th history entry
//   :help :vars :history :quit
//   :fmt :d :solve :table :plot :int :taylor :expand :roots :convert :factor :prime :gcd :lcm   (see tools.mjs)
//
// Start with --exact for exact rational arithmetic: results are fractions such as
// 1/3 instead of rounded floating point numbers.
//
// Results go to stdout, errors to stderr. The prompt and banner are only shown
// when stdin is a terminal, so piped input produces clean output.

import { realpathSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { TOOL_COMMANDS, runTool } from './tools.mjs';
import { Calculator, BUILTIN_FUNCTIONS, CalcError, Fraction, evaluate, parse, parseStatement } from './calc.mjs';

const ASSIGN_RE = /^([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/s;
const RECALL_RE = /^!(?:!|\d+)$/;

const HELP = [
  'Enter an expression to evaluate it, e.g. 1 + 2 * 3',
  '  x = 5             assign a variable (ans holds the last result)',
  '  f(x) = x * 2      define a function; call it as f(4)',
  `  ${BUILTIN_FUNCTIONS.join(' ')}   built-in functions (min and max take any number of arguments)`,
  '  !!  !n            re-run the previous / n-th history entry',
  'Start with --exact for exact fractions (1/3 + 1/6 = 1/2); sin, cos and sqrt then need exact results.',
  'Commands:',
  '  :help             show this help',
  '  :vars             list variables and functions',
  '  :history          list previous inputs',
  '  :quit             exit (also :q and :exit)',
  'Analysis commands (expression first, then ";"-separated clauses; floating point):',
  '  :fmt <expr>                           print the expression in normalized form',
  '  :d <expr> [; wrt <var>]               symbolic derivative (default variable x)',
  '  :solve <eq> ; near <guess>            one root by Newton\'s method; <eq> may be "lhs = rhs"',
  '  :solve <eq> ; in <from> <to>          every root in an interval',
  '  :table <expr> [; in a b] [; steps n]  values over an interval (default -10 to 10)',
  '  :plot <expr> [; in a b] [; size w h] [; y min max]   ASCII graph',
  '  :int <expr> ; in <from> <to>          definite integral',
  '  :taylor <expr> [; order n] [; at a] [; float]   Taylor polynomial (exact fractions unless "float")',
  '  :expand <expr>                        exact polynomial expansion, e.g. :expand (x + 1)^3',
  '  :roots <expr or equation>             factored form and every rational root of a polynomial',
  '  :convert <number> <unit> to <unit>    exact unit conversion, e.g. :convert 5 km/h to m/s',
  '  :factor <n>  :prime <n>               prime factorization / primality of an integer of any size',
  '  :gcd <a> <b> ...  :lcm <a> <b> ...    greatest common divisor / least common multiple',
  '  clauses may add "; wrt <var>"; your variables and functions are available',
];

function format(value) {
  if (value instanceof Fraction) return String(value);
  // Trim floating point noise for display (0.1 + 0.2 -> 0.3); ans keeps the exact value.
  return String(Number(value.toPrecision(12)));
}

export class Repl {
  constructor({ exact = false } = {}) {
    this.calculator = new Calculator(Object.create(null), { exact });
    this.history = [];
  }

  /** Handles one input line and returns { out, err, quit } with lines to print. */
  handle(line) {
    const result = { out: [], err: [], quit: false };
    const text = line.trim();
    if (text === '') return result;

    if (text.startsWith(':')) {
      this.command(text, result);
      return result;
    }

    let input = text;
    if (RECALL_RE.test(text)) {
      const n = text === '!!' ? this.history.length : Number(text.slice(1));
      const entry = this.history[n - 1];
      if (entry === undefined) {
        result.err.push(text === '!!' ? 'error: history is empty' : `error: no history entry ${n}`);
        return result;
      }
      result.out.push(`[${n}] ${entry}`);
      input = entry;
    }

    this.history.push(input);
    this.evaluate(input, result);
    return result;
  }

  evaluate(input, { out, err }) {
    const { vars, functions } = this.calculator;
    try {
      const assign = ASSIGN_RE.exec(input);
      if (assign) {
        const [, name, rhs] = assign;
        if (name === 'ans') throw new CalcError('"ans" is read-only');
        const value = evaluate(parse(rhs), vars, functions, { exact: this.calculator.exact });
        vars[name] = value;
        vars.ans = value;
        out.push(`${name} = ${format(value)}`);
        return;
      }
      const statement = parseStatement(input);
      if (statement.type === 'define') {
        this.calculator.define(statement.name, statement.params, statement.body);
        out.push(`defined ${statement.name}(${statement.params.join(', ')})`);
        return;
      }
      const value = evaluate(statement, vars, functions, { exact: this.calculator.exact });
      vars.ans = value;
      out.push(format(value));
    } catch (error) {
      err.push(`error: ${error.message}`);
    }
  }

  command(text, result) {
    const name = text.split(/\s+/)[0];
    switch (name) {
      case ':help':
        result.out.push(...HELP);
        break;
      case ':vars': {
        const { vars, functions } = this.calculator;
        const lines = [
          ...Object.keys(vars).sort().map((key) => `${key} = ${format(vars[key])}`),
          ...Object.keys(functions).sort().map((key) => `${key}(${functions[key].params.join(', ')})`),
        ];
        result.out.push(...(lines.length > 0 ? lines : ['(none)']));
        break;
      }
      case ':history':
        if (this.history.length === 0) result.out.push('(history is empty)');
        this.history.forEach((entry, i) => result.out.push(`${i + 1}: ${entry}`));
        break;
      case ':quit':
      case ':q':
      case ':exit':
        result.quit = true;
        break;
      case ':fmt':
      case ':d':
      case ':solve':
      case ':table':
      case ':plot':
      case ':int':
      case ':taylor':
      case ':expand':
      case ':roots':
      case ':convert':
      case ':factor':
      case ':prime':
      case ':gcd':
      case ':lcm':
        try {
          result.out.push(...runTool(name.slice(1), text.slice(name.length).trim(), this.calculator));
        } catch (error) {
          result.err.push(`error: ${error.message}`);
        }
        break;
      default:
        result.err.push(`error: unknown command "${name}" (try :help)`);
    }
  }
}

function main() {
  const args = process.argv.slice(2);
  const unknown = args.find((arg) => arg !== '--exact');
  if (unknown !== undefined) {
    console.error(`error: unknown option ${JSON.stringify(unknown)}`);
    console.error('usage: node repl.mjs [--exact]');
    process.exit(1);
  }
  const exact = args.includes('--exact');
  const tty = Boolean(process.stdin.isTTY);
  const repl = new Repl({ exact });
  const rl = createInterface({
    input: process.stdin,
    output: tty ? process.stdout : undefined,
    prompt: '> ',
  });
  let done = false;

  if (tty) {
    console.log(`calc REPL${exact ? ' (exact mode)' : ''}: :help for help, :quit to exit`);
    rl.prompt();
  }
  rl.on('line', (line) => {
    if (done) return;
    const { out, err, quit } = repl.handle(line);
    for (const text of out) console.log(text);
    for (const text of err) console.error(text);
    if (quit) {
      done = true;
      rl.close();
    } else if (tty) {
      rl.prompt();
    }
  });
}

const isMain = process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
if (isMain) main();
