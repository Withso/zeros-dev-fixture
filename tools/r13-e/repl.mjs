// Interactive REPL over calc.mjs.
//
//   node tools/r13-e/repl.mjs            floating-point arithmetic
//   node tools/r13-e/repl.mjs --exact    exact rational arithmetic (results print as fractions)
//
// Results go to stdout, errors to stderr. When stdin is not a terminal (piped input) no
// banner or prompt is printed, so the output is just results. Errors never end the
// session: the process exits 0 on :quit or end of input.

import { createInterface } from 'node:readline';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { splitTopLevel } from './matrix.mjs';
import {
  parse,
  evaluate,
  format as formatSource,
  unparse,
  simplify,
  derivative,
  latex as latexSource,
  integrate,
  findRoot,
  findRoots,
  plot,
  solveOde,
  taylor,
  convertQuantity,
  toPolynomial,
  polyFit,
  correlation,
  polyToString,
  polyDivide,
  polyRoots,
  toBase,
  parseInteger,
  gcd,
  lcm,
  isPrime,
  primeFactors,
  parseMatrix,
  formatMatrix,
  transpose,
  matrixMultiply,
  determinant,
  inverse,
  solveLinear,
  rank,
  unitCatalog,
  calculate,
  CalcError,
  BUILTIN_FUNCTIONS,
} from './calc.mjs';

const ASSIGNMENT = /^([A-Za-z_][A-Za-z0-9_]*)\s*=(?!=)\s*(.*)$/;
const RECALL = /^!(!|\d+)$/;

const helpLines = (exact) => [
  exact ? 'Exact mode: arithmetic uses fractions, e.g. 1/3 + 1/6 prints 1/2' : 'Run with --exact for exact fraction arithmetic.',
  'Enter an expression to evaluate it, e.g. 1 + 2 * 3',
  '  x = 5            assign a variable',
  '  f(x) = x * 2     define a function',
  '  ans              the previous result',
  `Built-in functions: ${BUILTIN_FUNCTIONS.join(', ')}${exact ? ' (sin and cos are unavailable in exact mode)' : ''}`,
  'Commands:',
  '  :help            show this help',
  '  :vars            list variables and user-defined functions',
  '  :history         list previous lines; re-run one with !N, or the last with !!',
  '  :fmt EXPR        print EXPR in canonical form (spacing, minimal parentheses) without evaluating it',
  '  :latex EXPR      print EXPR as LaTeX math',
  '  :convert N UNIT to UNIT   convert a quantity, e.g. :convert 60 mi/h to m/s',
  '  :units           list the known units',
  '  :factor N        prime factorization, e.g. :factor 360 -> 2^3 * 3^2 * 5; :prime N tests primality (N below 2^64)',
  '  :taylor EXPR [at A] [order N]   Taylor series in powers of (x - A), default A = 0 and N = 5, e.g. :taylor sin(x) order 7',
  '  :ode EXPR [; EXPR2 ...] from A to B with y = V [, y2 = V2 ...] [samples N]   solve y\' = EXPR numerically, e.g. :ode y from 0 to 1 with y = 1',
  '  :fit XS ; YS [degree N]   least-squares polynomial through the points (default degree 1), e.g. :fit 1, 2, 3 ; 2, 4, 6',
  '  :corr XS ; YS    correlation coefficient of two lists of numbers',
  '  :poly EXPR       expand EXPR as a polynomial in x; :roots EXPR lists all its roots, complex ones too',
  '  :polydiv A by B  divide polynomials, e.g. :polydiv x^2 - 1 by x - 1',
  '  :hex N | :bin N | :oct N | :dec N   show an integer in another base; N may be 0xff, 0b1010, 0o17, digits or an expression',
  '  :gcd A, B, ...   greatest common divisor; :lcm A, B, ... least common multiple',
  '  :det M | :inv M | :transpose M | :rank M   matrix operations, e.g. :det [1, 2; 3, 4]',
  '  :mul A * B       multiply matrices; :linsolve A = b solves A x = b, e.g. :linsolve [2, 1; 1, 3] = [3; 5]',
  '  :plot EXPR [; EXPR2 ...] [from A to B]   ASCII graph in x (default -10 to 10); assigned variables act as constants',
  '  :integrate EXPR from A to B   numeric definite integral over x; variables you assigned act as constants',
  '  :solve EQ [near G | from A to B]   numeric root(s) in x: one root by Newton from G (default 0), or all roots in [A, B]',
  '  :simplify EXPR   fold constants and apply identities, e.g. 2*(3*x) + 0 -> 6 * x',
  '  :diff EXPR       derivative with respect to x; use :diff EXPR wrt y for another variable',
  '  :quit            exit (also :q, :exit, or Ctrl-D)',
];

// Round away floating-point noise (0.1 + 0.2 prints as 0.3).
const format = (n) => String(Number(n.toPrecision(12)));

// :fmt, :simplify and :diff take the rest of the line as an expression, print the result
// as text and never touch the session state.
function textCommand(command, line, usage, transform, out, err) {
  const source = line.slice(command.length).trim();
  if (source === '') {
    err.push(`error: usage: ${usage}`);
    return;
  }
  try {
    out.push(transform(source));
  } catch (e) {
    err.push(e instanceof CalcError ? `error: ${e.message}` : `internal error: ${e.message}`);
  }
}

function convertText(source) {
  const { value, unit } = convertQuantity(source);
  return `${format(value)} ${unit}`;
}

// One line per kind of unit; * marks units that take SI prefixes.
function unitLines() {
  const lines = unitCatalog().map(
    ({ group, units }) => `${group}: ${units.map((u) => `${u.name}${u.prefixable ? '*' : ''}`).join(', ')}`,
  );
  lines.push('* takes SI prefixes (k, m, u, G, ...); bit and B also take Ki, Mi, Gi, ...');
  return lines;
}

// Matrix commands: entries are expressions and assigned variables act as constants.
function matrixCommands(numericVars, functions) {
  const read = (text) => parseMatrix(text, { vars: numericVars(), functions });
  const pair = (source, operator) => {
    const m = new RegExp(`^(\\[[^\\]]*\\])\\s*\\${operator}\\s*(\\[[^\\]]*\\])$`).exec(source);
    if (!m) throw new CalcError(`expected two matrices separated by ${operator}, for example "[1, 2; 3, 4] ${operator} [5; 6]"`);
    return [read(m[1]), read(m[2])];
  };
  return {
    det: (source) => format(determinant(read(source))),
    rank: (source) => String(rank(read(source))),
    inv: (source) => formatMatrix(inverse(read(source))),
    transpose: (source) => formatMatrix(transpose(read(source))),
    mul: (source) => formatMatrix(matrixMultiply(...pair(source, '*'))),
    linsolve: (source) => {
      const [a, b] = pair(source, '=');
      return formatMatrix(solveLinear(a, b).map((x) => [x]));
    },
  };
}

// Integer arguments: digits of any size, a 0x / 0b / 0o literal (with optional "_" separators), or an
// expression that evaluates to a safe integer, so assigned variables work.
function integerReader(numericVars, functions) {
  return (text) => {
    if (/^[+-]?(\d[\d_]*|0[xXbBoO][0-9a-zA-Z_]*)$/.test(text)) return parseInteger(text);
    const value = calculate(text, numericVars(), functions);
    if (!Number.isSafeInteger(value)) throw new CalcError(`'${text}' is not an integer`);
    return BigInt(value);
  };
}

// :poly expands an expression in x into a polynomial, :polydiv divides two of them and :roots lists
// every root, complex ones included. Assigned variables act as constants.
// Bad values reaching a library function are the user's mistake, not an internal error.
const asNumberError = (fn) => {
  try {
    return fn();
  } catch (e) {
    if (e instanceof TypeError || e instanceof RangeError) throw new CalcError(e.message);
    throw e;
  }
};

function polynomialCommands(numericVars) {
  const read = (text) => toPolynomial(text, { vars: numericVars() });
  const number = (n) => String(Number(n.toPrecision(12)) + 0);
  const root = ({ re, im }) => {
    if (im === 0) return number(re);
    const size = number(Math.abs(im));
    const imaginary = size === '1' ? 'i' : `${size}i`;
    if (re === 0) return im < 0 ? `-${imaginary}` : imaginary;
    return `${number(re)} ${im < 0 ? '-' : '+'} ${imaginary}`;
  };
  return {
    poly: (source) => polyToString(read(source)),
    roots: (source) => {
      const roots = polyRoots(read(source));
      return roots.length === 0 ? '(no roots)' : roots.map(root).join(', ');
    },
    polydiv: (source) => {
      const parts = /^(.*\S)\s+by\s+(.*\S)$/.exec(source);
      if (!parts) throw new CalcError('expected "<polynomial> by <polynomial>", for example "x^2 - 1 by x - 1"');
      const { quotient, remainder } = polyDivide(read(parts[1]), read(parts[2]));
      return `quotient: ${polyToString(quotient)}\nremainder: ${polyToString(remainder)}`;
    },
  };
}

// Rounds coefficients to 12 significant digits and prints those below 1e-10 of the largest as 0.
const cleanCoefficients = (c) => {
  const largest = Math.max(...c.map(Math.abs));
  return c.map((x) => (Math.abs(x) <= 1e-10 * largest ? 0 : Number(x.toPrecision(12))));
};

// :taylor prints a series in powers of (x - a), the form the expansion point makes natural.
function taylorCommands(numericVars, functions) {
  const bound = (text) => calculate(text, numericVars(), functions);
  return {
    taylor: (source) => {
      const form = /^(.*?)(?:\s+at\s+(.+?))?(?:\s+order\s+(\d+))?\s*$/.exec(source);
      const at = form[2] === undefined ? 0 : bound(form[2]);
      const coefficients = asNumberError(() =>
        taylor(form[1], { at, order: form[3] === undefined ? 5 : Number(form[3]), vars: numericVars(), functions, centered: true }),
      );
      const shifted = at === 0 ? 'x' : `(x ${at < 0 ? '+' : '-'} ${Math.abs(at)})`;
      return polyToString(cleanCoefficients(coefficients), { variable: shifted, ascending: true });
    },
  };
}

// :ode solves y' = f(x, y), or a system, from x = a to x = b; the names in the `with` list are the unknowns.
function odeCommands(numericVars, functions) {
  const FORM = /^(.*\S)\s+from\s+(.+?)\s+to\s+(.+?)\s+with\s+(.+?)(?:\s+samples\s+(\d+))?\s*$/;
  const bound = (text) => calculate(text, numericVars(), functions);
  const number = (n) => String(Number(n.toPrecision(8)) + 0); // the default tolerance gives about 8 digits
  return {
    ode: (source) => {
      const form = FORM.exec(source);
      if (!form) {
        throw new CalcError('expected "<expression> [; <expression> ...] from <a> to <b> with <name> = <value> [, ...] [samples <n>]", for example "y from 0 to 1 with y = 1"');
      }
      const equations = form[1].split(';').map((part) => part.trim());
      const initial = splitTopLevel(form[4], ',').map((part) => {
        const assignment = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.+)$/.exec(part);
        if (!assignment) throw new CalcError(`expected "<name> = <value>", got "${part.trim()}"`);
        return { name: assignment[1], value: bound(assignment[2]) };
      });
      if (initial.length !== equations.length) {
        throw new CalcError(`${equations.length} equation${equations.length === 1 ? '' : 's'} but ${initial.length} initial value${initial.length === 1 ? '' : 's'}`);
      }
      const system = equations.length > 1;
      const points = asNumberError(() =>
        solveOde(system ? equations : equations[0], {
          from: bound(form[2]),
          to: bound(form[3]),
          y0: system ? initial.map((v) => v.value) : initial[0].value,
          names: initial.map((v) => v.name),
          vars: numericVars(),
          functions,
          samples: form[5] === undefined ? 5 : Number(form[5]),
        }),
      );
      return points
        .map(({ x, y }) => `x = ${number(x)}: ${initial.map((v, i) => `${v.name} = ${number(system ? y[i] : y)}`).join(', ')}`)
        .join('\n');
    },
  };
}

// :fit and :corr take two lists of numbers separated by ";": the x values, then the y values.
// Entries are expressions separated by commas; assigned variables act as constants.
function regressionCommands(numericVars, functions) {
  const read = (source) => {
    const parts = source.split(';');
    if (parts.length !== 2) throw new CalcError('expected "<x values> ; <y values>", for example "1, 2, 3 ; 2, 4, 6"');
    return parts.map((part) => splitTopLevel(part, ',').map((entry) => {
      if (entry.trim() === '') throw new CalcError('empty value in a list of numbers');
      return calculate(entry, numericVars(), functions);
    }));
  };
  return {
    fit: (source) => {
      const withDegree = /^(.*?)\s+degree\s+(\d+)\s*$/.exec(source);
      const [xs, ys] = read(withDegree ? withDegree[1] : source);
      const { coefficients, r2 } = asNumberError(() => polyFit(xs, ys, withDegree ? Number(withDegree[2]) : 1));
      return `y = ${polyToString(cleanCoefficients(coefficients))}\nR^2 = ${format(r2)}`;
    },
    corr: (source) => format(correlation(...read(source))),
  };
}

// :hex, :bin, :oct and :dec show one integer in another base.
function baseCommands(integer) {
  const show = (base) => (source) => toBase(integer(source), base, { prefix: base !== 10 });
  return { hex: show(16), bin: show(2), oct: show(8), dec: show(10) };
}

// Number-theory commands take integers; several arguments are separated by commas or spaces.
function numberTheoryCommands(integer) {
  const list = (source) => (source.includes(',') ? source.split(',') : source.split(/\s+/)).map((part) => integer(part.trim()));
  return {
    factor: (source) => {
      const factors = primeFactors(integer(source));
      return factors.length === 0 ? '1' : factors.map(({ prime, exponent }) => (exponent === 1 ? `${prime}` : `${prime}^${exponent}`)).join(' * ');
    },
    prime: (source) => {
      const n = integer(source);
      return `${n} is ${isPrime(n) ? 'prime' : 'not prime'}`;
    },
    gcd: (source) => String(gcd(...list(source))),
    lcm: (source) => String(lcm(...list(source))),
  };
}

function simplifyText(source) {
  const tree = parse(source);
  if (tree.type === 'def') throw new CalcError('cannot simplify a function definition');
  return unparse(simplify(tree));
}

function diffText(source) {
  const target = /^(.*\S)\s+wrt\s+([A-Za-z_][A-Za-z0-9_]*)$/.exec(source);
  return target ? derivative(target[1], target[2]) : derivative(source);
}

// A session holds the variables, functions and history; handle() runs one line of input
// and returns { out, err, quit } without touching any streams.
export function createSession({ exact = false } = {}) {
  const options = { exact };
  const show = exact ? (value) => value.toString() : format;
  const vars = Object.create(null);
  const functions = new Map();
  const definitions = new Map(); // function name -> display text
  const history = [];

  // :integrate and :solve work in floating point; assigned variables (Fractions in exact mode)
  // are passed as plain numbers.
  const numericVars = () => Object.fromEntries(Object.entries(vars).map(([name, value]) => [name, typeof value === 'number' ? value : value.toNumber()]));
  const bound = (text) => calculate(text, numericVars(), functions);
  const matrix = matrixCommands(numericVars, functions);
  const polynomials = polynomialCommands(numericVars);
  const regression = regressionCommands(numericVars, functions);
  const odes = odeCommands(numericVars, functions);
  const series = taylorCommands(numericVars, functions);
  const integer = integerReader(numericVars, functions);
  const numbers = numberTheoryCommands(integer);
  const bases = baseCommands(integer);
  const RANGE = /^(.*\S)\s+from\s+(.+?)\s+to\s+(.+)$/;

  const asUserError = asNumberError;

  function integrateText(source) {
    const m = RANGE.exec(source);
    if (!m) throw new CalcError('usage: :integrate <expression> from <a> to <b>');
    return asUserError(() => format(integrate(m[1], bound(m[2]), bound(m[3]), { vars: numericVars(), functions })));
  }

  function solveText(source) {
    const options = { vars: numericVars(), functions };
    const range = RANGE.exec(source);
    if (range) {
      const roots = asUserError(() => findRoots(range[1], { ...options, from: bound(range[2]), to: bound(range[3]) }));
      return roots.length > 0 ? roots.map(format).join(', ') : '(no roots found)';
    }
    const near = /^(.*\S)\s+near\s+(.+)$/.exec(source);
    return asUserError(() => format(findRoot(near ? near[1] : source, near ? { ...options, guess: bound(near[2]) } : options)));
  }

  function plotText(source) {
    const range = RANGE.exec(source);
    const expressions = (range ? range[1] : source).split(';').map((part) => part.trim()).filter(Boolean);
    if (expressions.length === 0) throw new CalcError('usage: :plot <expression> [; <expression> ...] [from <a> to <b>]');
    const options = { vars: numericVars(), functions, width: 60, height: 16 };
    if (range) {
      options.from = bound(range[2]);
      options.to = bound(range[3]);
    }
    return asUserError(() => plot(expressions, options));
  }

  function listVars(out) {
    const names = Object.keys(vars).sort();
    const fnNames = [...definitions.keys()].sort();
    if (names.length === 0 && fnNames.length === 0) {
      out.push('(nothing defined)');
      return;
    }
    for (const name of names) out.push(`${name} = ${show(vars[name])}`);
    for (const name of fnNames) out.push(definitions.get(name));
  }

  function evaluateLine(line, out) {
    const assignment = ASSIGNMENT.exec(line);
    const source = assignment ? assignment[2] : line;
    const ast = parse(source, options);
    if (ast.type === 'def') {
      if (assignment) throw new CalcError('cannot assign a function definition to a variable');
      evaluate(ast, vars, functions, options);
      const text = `${ast.name}(${ast.params.join(', ')})`;
      definitions.set(ast.name, `${text} = ${line.slice(line.indexOf('=') + 1).trim()}`);
      out.push(`defined ${text}`);
      return;
    }
    const value = evaluate(ast, vars, functions, options);
    vars.ans = value;
    if (assignment) {
      vars[assignment[1]] = value;
      out.push(`${assignment[1]} = ${show(value)}`);
    } else {
      out.push(show(value));
    }
  }

  function handle(rawLine) {
    const out = [];
    const err = [];
    let quit = false;
    let line = rawLine.trim();
    if (line === '') return { out, err, quit };

    const recall = RECALL.exec(line);
    if (recall) {
      const index = recall[1] === '!' ? history.length : Number(recall[1]);
      if (index < 1 || index > history.length) {
        err.push(`error: no history entry ${recall[0]}`);
        return { out, err, quit };
      }
      line = history[index - 1];
      out.push(`> ${line}`);
    }
    history.push(line);

    if (line.startsWith(':')) {
      const command = line.split(/\s+/)[0];
      switch (command) {
        case ':help':
          out.push(...helpLines(exact));
          break;
        case ':vars':
          listVars(out);
          break;
        case ':fmt':
          textCommand(command, line, ':fmt <expression>', formatSource, out, err);
          break;
        case ':integrate':
          textCommand(command, line, ':integrate <expression> from <a> to <b>', integrateText, out, err);
          break;
        case ':solve':
          textCommand(command, line, ':solve <expression or equation> [near <guess> | from <a> to <b>]', solveText, out, err);
          break;
        case ':plot':
          textCommand(command, line, ':plot <expression> [; <expression> ...] [from <a> to <b>]', plotText, out, err);
          break;
        case ':convert':
          textCommand(command, line, ':convert <number> <unit> to <unit>', convertText, out, err);
          break;
        case ':units':
          out.push(...unitLines());
          break;
        case ':factor':
          textCommand(command, line, ':factor <integer>', numbers.factor, out, err);
          break;
        case ':prime':
          textCommand(command, line, ':prime <integer>', numbers.prime, out, err);
          break;
        case ':taylor':
          textCommand(command, line, ':taylor <expression> [at <a>] [order <n>]', series.taylor, out, err);
          break;
        case ':ode':
          textCommand(command, line, ':ode <expression> [; <expression> ...] from <a> to <b> with <name> = <value> [, ...] [samples <n>]', odes.ode, out, err);
          break;
        case ':fit':
          textCommand(command, line, ':fit <x values> ; <y values> [degree <n>]', regression.fit, out, err);
          break;
        case ':corr':
          textCommand(command, line, ':corr <x values> ; <y values>', regression.corr, out, err);
          break;
        case ':poly':
          textCommand(command, line, ':poly <expression in x>', polynomials.poly, out, err);
          break;
        case ':roots':
          textCommand(command, line, ':roots <expression in x>', polynomials.roots, out, err);
          break;
        case ':polydiv':
          textCommand(command, line, ':polydiv <polynomial> by <polynomial>', polynomials.polydiv, out, err);
          break;
        case ':hex':
          textCommand(command, line, ':hex <integer>', bases.hex, out, err);
          break;
        case ':bin':
          textCommand(command, line, ':bin <integer>', bases.bin, out, err);
          break;
        case ':oct':
          textCommand(command, line, ':oct <integer>', bases.oct, out, err);
          break;
        case ':dec':
          textCommand(command, line, ':dec <integer>', bases.dec, out, err);
          break;
        case ':gcd':
          textCommand(command, line, ':gcd <integer>, <integer>, ...', numbers.gcd, out, err);
          break;
        case ':lcm':
          textCommand(command, line, ':lcm <integer>, <integer>, ...', numbers.lcm, out, err);
          break;
        case ':det':
          textCommand(command, line, ':det <matrix>', matrix.det, out, err);
          break;
        case ':rank':
          textCommand(command, line, ':rank <matrix>', matrix.rank, out, err);
          break;
        case ':inv':
          textCommand(command, line, ':inv <matrix>', matrix.inv, out, err);
          break;
        case ':transpose':
          textCommand(command, line, ':transpose <matrix>', matrix.transpose, out, err);
          break;
        case ':mul':
          textCommand(command, line, ':mul <matrix> * <matrix>', matrix.mul, out, err);
          break;
        case ':linsolve':
          textCommand(command, line, ':linsolve <matrix> = <column>', matrix.linsolve, out, err);
          break;
        case ':latex':
          textCommand(command, line, ':latex <expression>', latexSource, out, err);
          break;
        case ':simplify':
          textCommand(command, line, ':simplify <expression>', simplifyText, out, err);
          break;
        case ':diff':
          textCommand(command, line, ':diff <expression> [wrt <variable>]', diffText, out, err);
          break;
        case ':history':
          history.forEach((entry, i) => out.push(`${String(i + 1).padStart(3)}  ${entry}`));
          break;
        case ':quit':
        case ':q':
        case ':exit':
          quit = true;
          break;
        default:
          err.push(`error: unknown command '${command}' (try :help)`);
      }
      return { out, err, quit };
    }

    try {
      evaluateLine(line, out);
    } catch (e) {
      err.push(e instanceof CalcError ? `error: ${e.message}` : `internal error: ${e.message}`);
    }
    return { out, err, quit };
  }

  return { handle };
}

export async function startRepl({ input = process.stdin, output = process.stdout, errorOutput = process.stderr, exact = false } = {}) {
  const interactive = Boolean(input.isTTY);
  const rl = createInterface({ input, output, terminal: interactive, prompt: '> ' });
  const session = createSession({ exact });

  if (interactive) {
    output.write(`calc REPL${exact ? ' (exact mode)' : ''}. Type :help for commands, :quit to exit.\n`);
    rl.prompt();
  }
  for await (const line of rl) {
    const { out, err, quit } = session.handle(line);
    for (const text of out) output.write(`${text}\n`);
    for (const text of err) errorOutput.write(`${text}\n`);
    if (quit) break;
    if (interactive) rl.prompt();
  }
  rl.close();
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const args = process.argv.slice(2);
  const unknown = args.filter((arg) => arg !== '--exact');
  if (unknown.length > 0) {
    process.stderr.write(`unknown argument '${unknown[0]}'\nusage: node repl.mjs [--exact]\n`);
    process.exitCode = 2;
  } else {
    await startRepl({ exact: args.includes('--exact') });
  }
}
