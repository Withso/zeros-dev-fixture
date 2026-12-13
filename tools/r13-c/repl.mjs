#!/usr/bin/env node
// Interactive REPL over calc.mjs. Reads one line at a time from stdin.
//
//   <expression>        evaluate and print the result (also stored in `ans`)
//   name = <expression> assign a variable
//   f(x, y) = <expr>    define a function
//   !! / !n             repeat the previous line / history entry n
//   :vars :history :fmt <expr> :diff <expr> [wrt <var>]
//   :integrate <expr> from <a> to <b> :roots <expr> [from <a> to <b>]
//   :plot <expr>[; <expr> ...] [from <a> to <b>] :help :quit
//
// Options: --exact  use exact rational arithmetic (results print as 3/10)
//
// Results go to stdout, errors to stderr. The prompt and banner are only
// shown when stdin is a terminal, so piped input produces clean output.
import readline from 'node:readline';
import { pathToFileURL } from 'node:url';
import {
  parse,
  evaluate,
  evaluateExact,
  createCalculator,
  format,
  differentiate,
  integrate,
  roots,
  plot,
  Fraction,
} from './calc.mjs';

const HELP = [
  'Enter an expression to evaluate it, e.g. 2*(3+4) or sqrt(16) + max(1, 2, 3).',
  '  name = expr      assign a variable (the last result is always in "ans")',
  '  f(x, y) = expr   define a function',
  '  !!               repeat the previous line',
  '  !n               repeat history entry n',
  'Commands:',
  '  :vars            list variables',
  '  :history         list previous lines',
  '  :fmt expr        print expr normalised (minimal parentheses)',
  '  :diff expr       derivative of expr with respect to x (or: :diff expr wrt t)',
  '  :integrate e from a to b   integral of e (in x) from a to b',
  '  :roots e [from a to b]     roots of e (in x); default range -100 to 100',
  '  :plot e [from a to b]      ASCII plot of e (in x), default -10 to 10; use ; for several',
  '  :help            show this help',
  '  :quit            exit',
  'Options (on the command line):',
  '  --exact          exact rational arithmetic: 0.1 + 0.2 is 3/10',
];

const RANGE = /^(.*?)\s+from\s+(\S+)\s+to\s+(\S+)$/s;
const ASSIGNMENT = /^([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/;

// Trim floating-point noise for display (0.1 + 0.2 shows as 0.3). Exact
// values (Fractions) print as "3/10" or "5".
export function formatNumber(n) {
  if (n instanceof Fraction) return n.toString();
  return String(Number(n.toPrecision(15)));
}

// Numeric results are shown to 10 significant digits (root finding and
// integration are only accurate to about 1e-12).
const formatApprox = (n) => String(Number(n.toPrecision(10)));

// Holds the calculator state and history. `handle(line)` returns
// { out: string[], err: string[], quit: boolean } for one input line.
export function createSession({ exact = false } = {}) {
  const calc = createCalculator({}, { exact });
  const evalAst = exact ? evaluateExact : evaluate;
  const parseLine = (text) => parse(text, { raw: exact });
  // Variables as plain numbers, for the numeric commands (Fractions are converted).
  const numericVars = () =>
    Object.fromEntries(Object.entries(calc.vars).map(([k, v]) => [k, v instanceof Fraction ? v.toNumber() : v]));
  const history = [];

  function runLine(line) {
    const assign = ASSIGNMENT.exec(line);
    if (assign) {
      const [, name, rhs] = assign;
      const value = evalAst(parseLine(rhs), calc.vars, calc.functions);
      if (value === undefined) {
        throw new Error('cannot assign a function definition to a variable');
      }
      calc.vars[name] = value;
      return `${name} = ${formatNumber(value)}`;
    }
    const ast = parseLine(line);
    const value = evalAst(ast, calc.vars, calc.functions);
    if (ast.type === 'def') {
      return `defined ${ast.name}(${ast.params.join(', ')})`;
    }
    calc.vars.ans = value;
    return formatNumber(value);
  }

  function handle(rawLine) {
    const out = [];
    const err = [];
    let line = rawLine.trim();
    if (line === '') return { out, err, quit: false };

    if (line.startsWith(':')) {
      switch (line.split(/\s+/)[0]) {
        case ':quit':
          return { out, err, quit: true };
        case ':help':
          out.push(...HELP);
          break;
        case ':vars': {
          const names = Object.keys(calc.vars).sort();
          if (names.length === 0) out.push('(no variables)');
          for (const name of names) out.push(`${name} = ${formatNumber(calc.vars[name])}`);
          break;
        }
        case ':fmt': {
          const text = line.slice(':fmt'.length).trim();
          if (text === '') {
            err.push('error: usage: :fmt <expression>');
            break;
          }
          try {
            out.push(format(parse(text, { raw: true })));
          } catch (e) {
            err.push(`error: ${e.message}`);
          }
          break;
        }
        case ':diff': {
          const m = /^(.*?)(?:\s+wrt\s+([A-Za-z_][A-Za-z0-9_]*))?$/s.exec(line.slice(':diff'.length).trim());
          if (m[1] === '') {
            err.push('error: usage: :diff <expression> [wrt <variable>]');
            break;
          }
          try {
            out.push(format(differentiate(parse(m[1], { raw: true }), m[2] ?? 'x')));
          } catch (e) {
            err.push(`error: ${e.message}`);
          }
          break;
        }
        case ':integrate':
        case ':roots': {
          const command = line.split(/\s+/)[0];
          const rest = line.slice(command.length).trim();
          const range = RANGE.exec(rest);
          const exprText = range ? range[1] : rest;
          if (exprText === '' || (command === ':integrate' && !range)) {
            err.push(
              command === ':integrate'
                ? 'error: usage: :integrate <expression> from <a> to <b>'
                : 'error: usage: :roots <expression> [from <a> to <b>]',
            );
            break;
          }
          try {
            const vars = numericVars();
            const options = { vars, functions: calc.functions };
            const bound = (text) => evaluate(parse(text), vars, calc.functions);
            if (command === ':integrate') {
              out.push(formatApprox(integrate(exprText, bound(range[2]), bound(range[3]), options)));
            } else {
              const span = range ? { from: bound(range[2]), to: bound(range[3]) } : {};
              const found = roots(exprText, { ...options, ...span });
              out.push(found.length === 0 ? '(no roots)' : found.map(formatApprox).join(', '));
            }
          } catch (e) {
            err.push(`error: ${e.message}`);
          }
          break;
        }
        case ':plot': {
          const rest = line.slice(':plot'.length).trim();
          const range = RANGE.exec(rest);
          const exprText = range ? range[1] : rest;
          if (exprText === '') {
            err.push('error: usage: :plot <expression>[; <expression> ...] [from <a> to <b>]');
            break;
          }
          try {
            const vars = numericVars();
            const bound = (text) => evaluate(parse(text), vars, calc.functions);
            const span = range ? { from: bound(range[2]), to: bound(range[3]) } : {};
            const exprs = exprText.split(';').map((e) => e.trim());
            out.push(...plot(exprs, { vars, functions: calc.functions, ...span }).split('\n'));
          } catch (e) {
            err.push(`error: ${e.message}`);
          }
          break;
        }
        case ':history':
          if (history.length === 0) out.push('(no history)');
          history.forEach((h, i) => out.push(`${i + 1}: ${h}`));
          break;
        default:
          err.push(`error: unknown command "${line.split(/\s+/)[0]}" (try :help)`);
      }
      return { out, err, quit: false };
    }

    if (line === '!!' || /^!\d+$/.test(line)) {
      const index = line === '!!' ? history.length : Number(line.slice(1));
      const entry = history[index - 1];
      if (entry === undefined) {
        err.push(`error: no such history entry "${line}"`);
        return { out, err, quit: false };
      }
      out.push(`> ${entry}`);
      line = entry;
    }

    history.push(line);
    try {
      out.push(runLine(line));
    } catch (e) {
      err.push(`error: ${e.message}`);
    }
    return { out, err, quit: false };
  }

  return { handle, calc, history };
}

export async function main({
  input = process.stdin,
  output = process.stdout,
  errput = process.stderr,
  exact = false,
} = {}) {
  const session = createSession({ exact });
  const interactive = Boolean(input.isTTY);
  const rl = readline.createInterface({ input, output, terminal: interactive, prompt: '> ' });
  if (interactive) {
    output.write(`calc REPL${exact ? ' (exact)' : ''} - type :help for commands, :quit to exit\n`);
    rl.prompt();
  }
  for await (const line of rl) {
    const { out, err, quit } = session.handle(line);
    for (const l of out) output.write(`${l}\n`);
    for (const l of err) errput.write(`${l}\n`);
    if (quit) break;
    if (interactive) rl.prompt();
  }
  rl.close();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const unknown = args.filter((a) => a !== '--exact');
  if (unknown.length > 0) {
    console.error(`error: unknown option "${unknown[0]}"\nusage: node repl.mjs [--exact]`);
    process.exitCode = 1;
  } else {
    await main({ exact: args.includes('--exact') });
  }
}
