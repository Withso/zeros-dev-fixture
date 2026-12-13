// Interactive REPL over calc.mjs.
//
//   node tools/r13-d/repl.mjs
//
// Results go to stdout and errors to stderr, one line each, so piped use is easy to
// script. The prompt and banner are only printed when stdin is a terminal.

import readline from "node:readline";
import { pathToFileURL } from "node:url";
import { Calculator, parse, evaluate } from "./calc.mjs";

export const HELP = `Enter an expression (1 + 2*3, sin(pi/2), max(1, 2, 3)) or a definition (f(x) = x*2).
Commands:
  :help            show this help
  :vars            list variables
  :funcs           list user-defined functions
  :set NAME EXPR   set a variable to the value of an expression
  :history         list previous inputs
  !!               re-run the previous input
  !N               re-run input number N from :history
  :quit            leave (also :q, :exit, or end of input)
Predefined variables: pi, e, and ans (the last result).`;

export function formatNumber(n) {
  if (!Number.isFinite(n)) return String(n);
  return String(Number(n.toPrecision(12)));
}

// A session holds the calculator state and input history. handle() processes one
// line and returns { out, err, quit }: lines for stdout, lines for stderr, and
// whether the session has ended.
export function createSession() {
  const calculator = new Calculator({ vars: { pi: Math.PI, e: Math.E } });
  const history = [];
  let quit = false;

  function handle(rawLine) {
    const out = [];
    const err = [];
    const result = () => ({ out, err, quit });
    let line = rawLine.trim();
    if (quit || line === "") return result();

    if (line.startsWith("!")) {
      const m = /^!(!|\d+)$/.exec(line);
      const entry = m ? (m[1] === "!" ? history.at(-1) : history[Number(m[1]) - 1]) : undefined;
      if (entry === undefined) {
        err.push(`error: no such history entry "${line}"`);
        return result();
      }
      line = entry;
      out.push(`> ${line}`);
    }
    history.push(line);

    if (line.startsWith(":")) {
      runCommand(line, out, err);
      return result();
    }

    try {
      const ast = parse(line);
      const value = evaluate(ast, calculator.vars, calculator.funcs);
      if (ast.type === "def") {
        out.push(`defined ${ast.name}(${ast.params.join(", ")})`);
      } else {
        if (!Number.isNaN(value)) calculator.vars.ans = value;
        out.push(formatNumber(value));
      }
    } catch (e) {
      if (!(e instanceof Error)) throw e;
      err.push(`error: ${e.message}`);
    }
    return result();
  }

  function runCommand(line, out, err) {
    const name = line.split(/\s+/)[0];
    switch (name) {
      case ":help":
        out.push(HELP);
        break;
      case ":quit":
      case ":q":
      case ":exit":
        quit = true;
        break;
      case ":vars":
        for (const key of Object.keys(calculator.vars).sort()) {
          out.push(`${key} = ${formatNumber(calculator.vars[key])}`);
        }
        break;
      case ":funcs": {
        const names = Object.keys(calculator.funcs).sort();
        if (names.length === 0) out.push("(no user-defined functions)");
        for (const fname of names) {
          out.push(`${fname}(${calculator.funcs[fname].params.join(", ")})`);
        }
        break;
      }
      case ":history":
        history.forEach((entry, i) => out.push(`${String(i + 1).padStart(3)}  ${entry}`));
        break;
      case ":set": {
        const m = /^:set\s+([A-Za-z_][A-Za-z0-9_]*)\s+(.+)$/.exec(line);
        if (!m) {
          err.push("error: usage: :set NAME EXPR");
          break;
        }
        try {
          const value = evaluate(parse(m[2]), calculator.vars, calculator.funcs);
          if (value === undefined) throw new Error("expected an expression, not a definition");
          if (Number.isNaN(value)) throw new Error("result is not a number");
          Object.defineProperty(calculator.vars, m[1], {
            value,
            enumerable: true,
            writable: true,
            configurable: true,
          });
          out.push(`${m[1]} = ${formatNumber(value)}`);
        } catch (e) {
          if (!(e instanceof Error)) throw e;
          err.push(`error: ${e.message}`);
        }
        break;
      }
      default:
        err.push(`error: unknown command "${name}" (try :help)`);
    }
  }

  return { handle, history };
}

export function main(input = process.stdin, output = process.stdout, errput = process.stderr) {
  const interactive = Boolean(input.isTTY);
  const session = createSession();
  const rl = readline.createInterface({ input, output, terminal: interactive, prompt: "> " });

  if (interactive) {
    output.write("calc REPL. Type :help for commands, :quit to leave.\n");
    rl.prompt();
  }

  let ended = false;
  rl.on("line", (line) => {
    if (ended) return;
    const { out, err, quit } = session.handle(line);
    if (out.length > 0) output.write(out.join("\n") + "\n");
    if (err.length > 0) errput.write(err.join("\n") + "\n");
    if (quit) {
      ended = true;
      rl.close();
    } else if (interactive) {
      rl.prompt();
    }
  });
  return rl;
}

const entry = process.argv[1];
if (entry && import.meta.url === pathToFileURL(entry).href) {
  main();
}
