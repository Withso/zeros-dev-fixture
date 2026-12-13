// Interactive REPL over calc.mjs.
//
//   node tools/r13-d/repl.mjs            floating-point arithmetic
//   node tools/r13-d/repl.mjs --exact    exact rational arithmetic (fractions)
//
// Results go to stdout and errors to stderr, one line each, so piped use is easy to
// script. The prompt and banner are only printed when stdin is a terminal.

import readline from "node:readline";
import { pathToFileURL } from "node:url";
import { Calculator, Rational, parse, evaluate, format, derivative, findRoot, integrate, plot, taylor, toLatex, matrix, convert, units, toBase, fromBase, numtheory, Polynomial, Complex, continued } from "./calc.mjs";

export const HELP = `Enter an expression (1 + 2*3, sin(pi/2), max(1, 2, 3)) or a definition (f(x) = x*2).
Commands:
  :help            show this help
  :vars            list variables
  :funcs           list user-defined functions
  :set NAME EXPR   set a variable to the value of an expression
  :fmt EXPR        print an expression with minimal parentheses
  :latex EXPR      print an expression as LaTeX
  :det M  :inv M  :rank M  :transpose M  :rref M   matrix operations, e.g. :det [[1, 2], [3, 4]]
  :add M N  :sub M N  :mul M N                      matrix sum, difference and product
  :linsolve M V    solve M x = V, e.g. :linsolve [[2, 1], [1, 3]] [5, 10]
                   (matrix entries are expressions, evaluated exactly: [[1/2, k], [sqrt(4), 0]])
  :diff NAME EXPR  print the derivative of an expression with respect to NAME
  :solve NAME GUESS EXPR    find a root of EXPR near GUESS (Newton's method)
  :solve NAME [A, B] EXPR   find a root of EXPR between A and B (bisection)
  :int NAME [A, B] EXPR     integrate EXPR over NAME from A to B
  :plot NAME [A, B] EXPR    draw EXPR over NAME from A to B as an ASCII graph
  :taylor NAME POINT ORDER EXPR   print the Taylor polynomial of EXPR around POINT
  :convert VALUE FROM to TO   convert between units, e.g. :convert 5 km to mi, :convert 100 degC to degF
                   (units have no spaces: m/s^2, kg*m/s^2; VALUE is an expression)
  :units           list the known units
  :base BASE EXPR  write a value in base 2 to 36, e.g. :base 2 10, :base 3 1/3 (repeats as 0.(1))
  :hex EXPR  :bin EXPR  :oct EXPR   write a value in base 16, 2 or 8 with a 0x, 0b or 0o prefix
  :frombase BASE TEXT   read TEXT in a base, e.g. :frombase 16 ff, :frombase 2 0.(01)
  :factor N  :isprime N  :nextprime N  :prevprime N  :totient N  :divisors N   whole-number arithmetic, e.g. :factor 360
  :cf EXPR[, N]    continued fraction of a value, e.g. :cf 355/113 (N cuts it after N terms)
  :convergents EXPR[, N]   its convergents;  :approx EXPR, D   the best fraction with denominator at most D
  :cfsqrt N        continued fraction of sqrt(N) (periodic);  :pell N   smallest x, y with x^2 - N*y^2 = 1
  :complex EXPR    evaluate with the imaginary unit i, exactly, e.g. :complex (1 + 2i)*(3 - i)
                   (functions: re, im, conj, norm, abs and sqrt when exact; whole-number powers)
  :polar EXPR      modulus and argument of a complex value, e.g. :polar 3 + 4i
  :expand NAME EXPR   write a polynomial in NAME as a sum of powers, e.g. :expand x (x + 1)^3
  :roots NAME EXPR    list the real roots of a polynomial (exact fractions in --exact mode)
  :polydiv NAME A, B  divide polynomial A by B (quotient and remainder);  :polygcd NAME A, B  their gcd
  :primes A, B     list the primes from A to B (or :primes N for 2 to N)
  :modpow B, E, M  B^E mod M     :modinv A, M  the inverse of A mod M
  :history         list previous inputs
  !!               re-run the previous input
  !N               re-run input number N from :history
  :quit            leave (also :q, :exit, or end of input)
Predefined variables: pi, e, and ans (the last result).
With --exact, arithmetic is done on exact fractions (1/3 + 1/6 is 1/2); pi and e are
not defined, exponents must be integers, sqrt must be exact, and sin/cos are unavailable.`;

// Splits "a, b" at the first comma outside parentheses; null when there is none.
function splitBounds(text) {
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "(") depth++;
    else if (text[i] === ")") depth--;
    else if (text[i] === "," && depth === 0) return [text.slice(0, i), text.slice(i + 1)];
  }
  return null;
}

const NUMBER = String.raw`[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?`;
const NUMERIC_COMMAND = new RegExp(
  String.raw`^:(solve|int|plot)\s+([A-Za-z_][A-Za-z0-9_]*)\s+(?:\[(.*)\]|(${NUMBER}))\s+(.+)$`,
);

// Commands on matrix literals. `usage` names the arguments; `run` gets one evaluated
// matrix (nested arrays of Rationals) per argument and returns the text to print.
const MATRIX_COMMANDS = {
  ":det": { usage: "MATRIX", run: ([a]) => String(matrix.determinant(a)) },
  ":inv": { usage: "MATRIX", run: ([a]) => matrix.formatMatrix(matrix.inverse(a)) },
  ":rank": { usage: "MATRIX", run: ([a]) => String(matrix.rank(a)) },
  ":transpose": { usage: "MATRIX", run: ([a]) => matrix.formatMatrix(matrix.transpose(a)) },
  ":rref": { usage: "MATRIX", run: ([a]) => matrix.formatMatrix(matrix.rref(a).matrix) },
  ":add": { usage: "MATRIX MATRIX", run: ([a, b]) => matrix.formatMatrix(matrix.add(a, b)) },
  ":sub": { usage: "MATRIX MATRIX", run: ([a, b]) => matrix.formatMatrix(matrix.subtract(a, b)) },
  ":mul": { usage: "MATRIX MATRIX", run: ([a, b]) => matrix.formatMatrix(matrix.multiply(a, b)) },
  ":linsolve": { usage: "MATRIX VECTOR", run: ([a, b]) => matrix.formatVector(matrix.solveLinear(a, b)) },
};

// Splits "a, b, c" at the commas outside parentheses.
function splitArgs(text) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "(") depth++;
    else if (text[i] === ")") depth--;
    else if (text[i] === "," && depth === 0) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(text.slice(start));
  return parts.map((part) => part.trim());
}

// A value as an exact fraction: Rationals stay, and a double is read as the simple fraction it
// is within 1e-12 of (3.142857142857143 is 22/7) or else as its shortest decimal.
function exactOf(value) {
  if (value instanceof Rational) return value;
  return (Number.isFinite(value) ? Rational.approximate(value) : null) ?? Rational.from(value);
}

// Number theory commands. `min` and `max` bound how many comma-separated expressions they
// take; `run` gets the evaluated values (numbers or Rationals) and returns the lines to print.
const NUMTHEORY_COMMANDS = {
  ":factor": { usage: "EXPR", min: 1, max: 1, run: ([n]) => [`${numtheory.toBigInt(n)} = ${numtheory.formatFactors(numtheory.factorize(n))}`] },
  ":isprime": { usage: "EXPR", min: 1, max: 1, run: ([n]) => [String(numtheory.isPrime(n))] },
  ":nextprime": { usage: "EXPR", min: 1, max: 1, run: ([n]) => [String(numtheory.nextPrime(n))] },
  ":prevprime": { usage: "EXPR", min: 1, max: 1, run: ([n]) => [String(numtheory.previousPrime(n))] },
  ":totient": { usage: "EXPR", min: 1, max: 1, run: ([n]) => [String(numtheory.totient(n))] },
  ":divisors": { usage: "EXPR", min: 1, max: 1, run: ([n]) => [numtheory.divisors(n).join(" ")] },
  ":primes": {
    usage: "EXPR or EXPR, EXPR",
    min: 1,
    max: 2,
    run: ([a, b]) => [(b === undefined ? numtheory.primesUpTo(a) : numtheory.primesBetween(a, b)).join(" ")],
  },
  ":modpow": { usage: "BASE, EXPONENT, MODULUS", min: 3, max: 3, run: ([b, e, m]) => [String(numtheory.modPow(b, e, m))] },
  ":cf": {
    usage: "EXPR or EXPR, N",
    min: 1,
    max: 2,
    run: ([v, n]) => {
      const options = n === undefined ? {} : { maxTerms: Number(numtheory.toBigInt(n)), truncate: true };
      return [continued.formatContinuedFraction(continued.continuedFraction(exactOf(v), options))];
    },
  },
  ":convergents": {
    usage: "EXPR or EXPR, N",
    min: 1,
    max: 2,
    run: ([v, n]) => [continued.convergents(exactOf(v), n === undefined ? {} : { count: Number(numtheory.toBigInt(n)) }).join(" ")],
  },
  ":approx": {
    usage: "EXPR, MAXDENOMINATOR",
    min: 2,
    max: 2,
    run: ([v, d]) => {
      const target = exactOf(v);
      const best = continued.bestApproximation(target, d);
      const error = best.sub(target).abs();
      return [`${best} (${error.sign === 0 ? "exact" : `error ${formatNumber(error.toNumber())}`})`];
    },
  },
  ":cfsqrt": { usage: "N", min: 1, max: 1, run: ([n]) => [continued.formatContinuedFraction(continued.sqrtContinuedFraction(n))] },
  ":pell": {
    usage: "N",
    min: 1,
    max: 1,
    run: ([n]) => {
      const { x, y } = continued.pell(n);
      return [`x = ${x}, y = ${y}`];
    },
  },
  ":modinv": { usage: "A, MODULUS", min: 2, max: 2, run: ([a, m]) => [String(numtheory.modInverse(a, m))] },
};

const POLY_COMMAND = /^:(expand|roots|polydiv|polygcd)\s+([A-Za-z_][A-Za-z0-9_]*)\s+(.+)$/;

const TAYLOR_COMMAND = new RegExp(String.raw`^:taylor\s+([A-Za-z_][A-Za-z0-9_]*)\s+(${NUMBER})\s+(\d+)\s+(.+)$`);

export function formatNumber(n) {
  if (!Number.isFinite(n)) return String(n);
  return String(Number(n.toPrecision(12)));
}

// Numbers are rounded to 12 significant digits; Rationals print exactly ("7/2").
export function formatValue(v) {
  return v instanceof Rational ? v.toString() : formatNumber(v);
}

// A session holds the calculator state and input history. handle() processes one
// line and returns { out, err, quit }: lines for stdout, lines for stderr, and
// whether the session has ended.
export function createSession({ exact = false } = {}) {
  const calculator = new Calculator({ vars: exact ? {} : { pi: Math.PI, e: Math.E }, exact });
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
      const ast = parse(line, { exact });
      const value = evaluate(ast, calculator.vars, calculator.funcs, { exact });
      if (ast.type === "def") {
        out.push(`defined ${ast.name}(${ast.params.join(", ")})`);
      } else {
        if (!Number.isNaN(value)) calculator.vars.ans = value;
        out.push(formatValue(value));
      }
    } catch (e) {
      if (!(e instanceof Error)) throw e;
      err.push(`error: ${e.message}`);
    }
    return result();
  }

  // Numeric commands always work in floating point, even in exact mode.
  function numericVars() {
    return Object.fromEntries(
      Object.entries(calculator.vars).map(([k, v]) => [k, v instanceof Rational ? v.toNumber() : v]),
    );
  }

  // Matrix entries are calculator expressions, always evaluated exactly.
  function runMatrixCommand(name, line, out, err) {
    const spec = MATRIX_COMMANDS[name];
    const usage = `error: usage: ${name} ${spec.usage}`;
    const text = line.slice(name.length);
    if (text.trim() === "") {
      err.push(usage);
      return;
    }
    try {
      const groups = matrix.parseBrackets(text);
      if (groups.length !== spec.usage.split(" ").length) {
        err.push(usage);
        return;
      }
      const cell = (entry) => {
        if (Array.isArray(entry)) return entry.map(cell);
        const ast = parse(entry, { exact: true });
        if (ast.type === "def") throw new Error("matrix entries must be expressions, not definitions");
        return evaluate(ast, calculator.vars, calculator.funcs, { exact: true });
      };
      out.push(spec.run(groups.map(cell)));
    } catch (e) {
      if (!(e instanceof Error)) throw e;
      err.push(`error: ${e.message}`);
    }
  }

  function runNumTheoryCommand(name, line, out, err) {
    const spec = NUMTHEORY_COMMANDS[name];
    const usage = `error: usage: ${name} ${spec.usage}`;
    const text = line.slice(name.length).trim();
    const parts = text === "" ? [] : splitArgs(text);
    if (parts.length < spec.min || parts.length > spec.max || parts.includes("")) {
      err.push(usage);
      return;
    }
    try {
      const values = parts.map((part) => {
        const ast = parse(part, { exact });
        if (ast.type === "def") throw new Error("arguments must be expressions, not definitions");
        return evaluate(ast, calculator.vars, calculator.funcs, { exact });
      });
      out.push(...spec.run(values));
    } catch (e) {
      if (!(e instanceof Error)) throw e;
      err.push(`error: ${e.message}`);
    }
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
          out.push(`${key} = ${formatValue(calculator.vars[key])}`);
        }
        if (out.length === 0) out.push("(no variables)");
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
          const value = evaluate(parse(m[2], { exact }), calculator.vars, calculator.funcs, { exact });
          if (value === undefined) throw new Error("expected an expression, not a definition");
          if (Number.isNaN(value)) throw new Error("result is not a number");
          Object.defineProperty(calculator.vars, m[1], {
            value,
            enumerable: true,
            writable: true,
            configurable: true,
          });
          out.push(`${m[1]} = ${formatValue(value)}`);
        } catch (e) {
          if (!(e instanceof Error)) throw e;
          err.push(`error: ${e.message}`);
        }
        break;
      }
      case ":fmt": {
        const m = /^:fmt\s+(.+)$/.exec(line);
        if (!m) {
          err.push("error: usage: :fmt EXPR");
          break;
        }
        try {
          out.push(format(parse(m[1], { exact })));
        } catch (e) {
          if (!(e instanceof Error)) throw e;
          err.push(`error: ${e.message}`);
        }
        break;
      }
      case ":latex": {
        const m = /^:latex\s+(.+)$/.exec(line);
        if (!m) {
          err.push("error: usage: :latex EXPR");
          break;
        }
        try {
          out.push(toLatex(parse(m[1], { exact })));
        } catch (e) {
          if (!(e instanceof Error)) throw e;
          err.push(`error: ${e.message}`);
        }
        break;
      }
      case ":convert": {
        const m = /^:convert\s+(.+)\s+(\S+)\s+to\s+(\S+)$/.exec(line);
        if (!m) {
          err.push("error: usage: :convert VALUE FROM to TO");
          break;
        }
        try {
          const ast = parse(m[1], { exact });
          if (ast.type === "def") throw new Error("the value must be an expression, not a definition");
          const value = evaluate(ast, calculator.vars, calculator.funcs, { exact });
          out.push(formatValue(convert(value, m[2], m[3], { exact })));
        } catch (e) {
          if (!(e instanceof Error)) throw e;
          err.push(`error: ${e.message}`);
        }
        break;
      }
      case ":base":
      case ":hex":
      case ":bin":
      case ":oct": {
        const fixed = { ":hex": 16, ":bin": 2, ":oct": 8 }[name];
        const m = (fixed ? /^:\w+\s+()(.+)$/ : /^:base\s+(\d+)\s+(.+)$/).exec(line);
        if (!m) {
          err.push(fixed ? `error: usage: ${name} EXPR` : "error: usage: :base BASE EXPR");
          break;
        }
        try {
          const ast = parse(m[2], { exact });
          if (ast.type === "def") throw new Error("the value must be an expression, not a definition");
          const value = evaluate(ast, calculator.vars, calculator.funcs, { exact });
          out.push(toBase(value, fixed ?? Number(m[1]), { prefix: Boolean(fixed) }));
        } catch (e) {
          if (!(e instanceof Error)) throw e;
          err.push(`error: ${e.message}`);
        }
        break;
      }
      case ":frombase": {
        const m = /^:frombase\s+(\d+)\s+(\S+)$/.exec(line);
        if (!m) {
          err.push("error: usage: :frombase BASE TEXT");
          break;
        }
        try {
          out.push(formatValue(fromBase(m[2], Number(m[1]), { exact })));
        } catch (e) {
          if (!(e instanceof Error)) throw e;
          err.push(`error: ${e.message}`);
        }
        break;
      }
      case ":complex":
      case ":polar": {
        const m = /^:\w+\s+(.+)$/.exec(line);
        if (!m) {
          err.push(`error: usage: ${name} EXPR`);
          break;
        }
        try {
          const z = Complex.parse(m[1], calculator.vars);
          if (name === ":complex") {
            out.push(z.toString());
          } else {
            const modulus = z.norm().sqrt();
            const degrees = (z.arg() * 180) / Math.PI;
            out.push(`r = ${modulus ? modulus : formatNumber(z.abs())}, theta = ${formatNumber(z.arg())} rad = ${formatNumber(degrees)} deg`);
          }
        } catch (e) {
          if (!(e instanceof Error)) throw e;
          err.push(`error: ${e.message}`);
        }
        break;
      }
      case ":expand":
      case ":roots":
      case ":polydiv":
      case ":polygcd": {
        const m = POLY_COMMAND.exec(line);
        const parts = m ? splitArgs(m[3]) : [];
        const wanted = name === ":polydiv" || name === ":polygcd" ? 2 : 1;
        if (!m || parts.length !== wanted || parts.includes("")) {
          err.push(wanted === 2 ? `error: usage: ${name} NAME A, B` : `error: usage: ${name} NAME EXPR`);
          break;
        }
        try {
          const variable = m[2];
          const polys = parts.map((part) => Polynomial.parse(part, variable));
          if (name === ":expand") {
            out.push(polys[0].toString(variable));
          } else if (name === ":polygcd") {
            out.push(polys[0].gcd(polys[1]).toString(variable));
          } else if (name === ":polydiv") {
            const { quotient, remainder } = polys[0].divmod(polys[1]);
            out.push(`quotient: ${quotient.toString(variable)}, remainder: ${remainder.toString(variable)}`);
          } else {
            const roots = polys[0].roots();
            if (roots.length === 0) out.push("no real roots");
            for (const { value, multiplicity } of roots) {
              const text = exact || !(value instanceof Rational) ? formatValue(value) : formatNumber(value.toNumber());
              out.push(multiplicity > 1 ? `${text} (multiplicity ${multiplicity})` : text);
            }
          }
        } catch (e) {
          if (!(e instanceof Error)) throw e;
          err.push(`error: ${e.message}`);
        }
        break;
      }
      case ":units":
        for (const { group, units: names } of units.listUnits()) out.push(`${group}: ${names.join(", ")}`);
        break;
      case ":diff": {
        const m = /^:diff\s+([A-Za-z_][A-Za-z0-9_]*)\s+(.+)$/.exec(line);
        if (!m) {
          err.push("error: usage: :diff NAME EXPR");
          break;
        }
        try {
          out.push(format(derivative(parse(m[2], { exact }), m[1])));
        } catch (e) {
          if (!(e instanceof Error)) throw e;
          err.push(`error: ${e.message}`);
        }
        break;
      }
      case ":solve":
      case ":int":
      case ":plot": {
        const m = NUMERIC_COMMAND.exec(line);
        const bounds = m?.[3] === undefined ? null : splitBounds(m[3]);
        if (!m || (m[3] !== undefined && !bounds) || (name !== ":solve" && m[3] === undefined)) {
          err.push(
            name === ":solve"
              ? "error: usage: :solve NAME GUESS|[A, B] EXPR"
              : `error: usage: ${name} NAME [A, B] EXPR`,
          );
          break;
        }
        try {
          const vars = numericVars();
          const funcs = calculator.funcs;
          const bound = (text) => {
            const value = evaluate(parse(text), vars, funcs);
            if (typeof value !== "number") throw new Error("bounds must be numbers");
            return value;
          };
          const expr = m[5];
          let result;
          if (name === ":plot") {
            out.push(plot(expr, { variable: m[2], from: bound(bounds[0]), to: bound(bounds[1]), vars, funcs }));
            break;
          } else if (name === ":int") {
            result = integrate(expr, m[2], bound(bounds[0]), bound(bounds[1]), { vars, funcs });
          } else if (bounds) {
            result = findRoot(expr, { variable: m[2], bracket: [bound(bounds[0]), bound(bounds[1])], vars, funcs });
          } else {
            result = findRoot(expr, { variable: m[2], guess: Number(m[4]), vars, funcs });
          }
          out.push(formatNumber(result));
        } catch (e) {
          if (!(e instanceof Error)) throw e;
          err.push(`error: ${e.message}`);
        }
        break;
      }
      case ":taylor": {
        const m = TAYLOR_COMMAND.exec(line);
        if (!m) {
          err.push("error: usage: :taylor NAME POINT ORDER EXPR");
          break;
        }
        try {
          const ast = taylor(m[4], {
            variable: m[1],
            point: Number(m[2]),
            order: Number(m[3]),
            vars: numericVars(),
            funcs: calculator.funcs,
          });
          out.push(format(ast));
        } catch (e) {
          if (!(e instanceof Error)) throw e;
          err.push(`error: ${e.message}`);
        }
        break;
      }
      default:
        if (Object.hasOwn(MATRIX_COMMANDS, name)) runMatrixCommand(name, line, out, err);
        else if (Object.hasOwn(NUMTHEORY_COMMANDS, name)) runNumTheoryCommand(name, line, out, err);
        else err.push(`error: unknown command "${name}" (try :help)`);
    }
  }

  return { handle, history };
}

// Parses command-line arguments (without node and the script path). Returns
// { exact } or throws an Error describing the problem.
export function parseArgs(argv) {
  const options = { exact: false };
  for (const arg of argv) {
    if (arg === "--exact") options.exact = true;
    else throw new Error(`unknown option "${arg}"`);
  }
  return options;
}

export const USAGE = "usage: node tools/r13-d/repl.mjs [--exact]";

export function main(
  input = process.stdin,
  output = process.stdout,
  errput = process.stderr,
  { exact = false } = {},
) {
  const interactive = Boolean(input.isTTY);
  const session = createSession({ exact });
  const rl = readline.createInterface({ input, output, terminal: interactive, prompt: "> " });

  if (interactive) {
    output.write(`calc REPL${exact ? " (exact mode)" : ""}. Type :help for commands, :quit to leave.\n`);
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
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (e) {
    process.stderr.write(`error: ${e.message}\n${USAGE}\n`);
    process.exit(2);
  }
  main(process.stdin, process.stdout, process.stderr, options);
}
