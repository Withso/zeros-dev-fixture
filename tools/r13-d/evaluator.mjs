// Evaluator: evaluates an AST produced by the parser.
//
// Two arithmetic modes share one tree walk:
//   - floating point (default): values are JavaScript numbers.
//   - exact ({ exact: true }): values are Rationals (BigInt fractions), so 0.1 + 0.2
//     is exactly 3/10. Exponents must be integers, sqrt must have a rational result,
//     and sin/cos are unavailable.
//
// Built-in functions: sin(x), cos(x), sqrt(x), exp(x), ln(x), min(a, ...), max(a, ...).
// User-defined functions are declared with `f(x, y) = x*y` and are looked up by
// name when called, so they may refer to global variables and to other functions
// defined later.

import { CalcError } from "./errors.mjs";
import { Rational } from "./rational.mjs";

const MAX_CALL_DEPTH = 100;

const plural = (n) => `${n} argument${n === 1 ? "" : "s"}`;

// Runs Rational code, turning its RangeError/SyntaxError into CalcError.
function exactly(fn) {
  try {
    return fn();
  } catch (e) {
    if (e instanceof RangeError || e instanceof SyntaxError) throw new CalcError(e.message);
    throw e;
  }
}

const unavailable = (name) => () => {
  throw new CalcError(`${name} is not available in exact mode`);
};

// Built-in functions. `min`/`max` are inclusive bounds on the argument count; `float`
// and `exact` implement the function for each mode.
const BUILTINS = {
  sin: { min: 1, max: 1, float: Math.sin, exact: unavailable("sin") },
  cos: { min: 1, max: 1, float: Math.cos, exact: unavailable("cos") },
  sqrt: {
    min: 1,
    max: 1,
    float: (x) => {
      if (x < 0) throw new CalcError("sqrt of a negative number");
      return Math.sqrt(x);
    },
    exact: (x) => {
      if (x.sign < 0) throw new CalcError("sqrt of a negative number");
      const root = x.sqrt();
      if (root === null) throw new CalcError(`sqrt(${x}) is not rational, so it is not available in exact mode`);
      return root;
    },
  },
  exp: { min: 1, max: 1, float: Math.exp, exact: unavailable("exp") },
  ln: {
    min: 1,
    max: 1,
    float: (x) => {
      if (x <= 0) throw new CalcError("ln of a non-positive number");
      return Math.log(x);
    },
    exact: unavailable("ln"),
  },
  min: {
    min: 1,
    max: Infinity,
    float: (...xs) => Math.min(...xs),
    exact: (...xs) => xs.reduce((a, b) => (b.compare(a) < 0 ? b : a)),
  },
  max: {
    min: 1,
    max: Infinity,
    float: (...xs) => Math.max(...xs),
    exact: (...xs) => xs.reduce((a, b) => (b.compare(a) > 0 ? b : a)),
  },
};

const FLOAT = {
  key: "float",
  literal: (node) => node.value,
  variable(name, v) {
    if (typeof v !== "number" || Number.isNaN(v)) {
      throw new CalcError(`Variable "${name}" is not a number`);
    }
    return v;
  },
  neg: (a) => -a,
  add: (a, b) => a + b,
  sub: (a, b) => a - b,
  mul: (a, b) => a * b,
  div(a, b) {
    if (b === 0) throw new CalcError("Division by zero");
    return a / b;
  },
  pow: (a, b) => a ** b,
};

const EXACT = {
  key: "exact",
  literal: (node) => exactly(() => Rational.parse(node.text ?? String(node.value))),
  variable(name, v) {
    const ok = v instanceof Rational || typeof v === "bigint" || (typeof v === "number" && Number.isFinite(v));
    if (!ok) throw new CalcError(`Variable "${name}" is not an exact number`);
    return Rational.from(v);
  },
  neg: (a) => a.neg(),
  add: (a, b) => a.add(b),
  sub: (a, b) => a.sub(b),
  mul: (a, b) => a.mul(b),
  div: (a, b) => exactly(() => a.div(b)),
  pow: (a, b) => exactly(() => a.pow(b)),
};

export function isBuiltin(name) {
  return Object.hasOwn(BUILTINS, name);
}

function checkArity(name, got, min, max) {
  if (got >= min && got <= max) return;
  const want =
    min === max ? plural(min) : max === Infinity ? `at least ${plural(min)}` : `${min} to ${plural(max)}`;
  throw new CalcError(`${name} expects ${want} but got ${got}`);
}

function evalNode(ast, vars, funcs, depth, mode) {
  switch (ast?.type) {
    case "num":
      return mode.literal(ast);
    case "var": {
      if (!Object.hasOwn(vars, ast.name)) {
        throw new CalcError(`Undefined variable "${ast.name}"`);
      }
      return mode.variable(ast.name, vars[ast.name]);
    }
    case "neg":
      return mode.neg(evalNode(ast.operand, vars, funcs, depth, mode));
    case "bin": {
      const a = evalNode(ast.left, vars, funcs, depth, mode);
      const b = evalNode(ast.right, vars, funcs, depth, mode);
      switch (ast.op) {
        case "+":
          return mode.add(a, b);
        case "-":
          return mode.sub(a, b);
        case "*":
          return mode.mul(a, b);
        case "/":
          return mode.div(a, b);
        case "^":
          return mode.pow(a, b);
      }
      throw new CalcError(`Unknown operator "${ast.op}"`);
    }
    case "call": {
      const args = ast.args.map((a) => evalNode(a, vars, funcs, depth, mode));
      if (isBuiltin(ast.name)) {
        const builtin = BUILTINS[ast.name];
        checkArity(ast.name, args.length, builtin.min, builtin.max);
        return builtin[mode.key](...args);
      }
      if (!Object.hasOwn(funcs, ast.name)) {
        throw new CalcError(`Undefined function "${ast.name}"`);
      }
      const { params, body } = funcs[ast.name];
      checkArity(ast.name, args.length, params.length, params.length);
      if (depth >= MAX_CALL_DEPTH) {
        throw new CalcError(`Maximum call depth exceeded in "${ast.name}"`);
      }
      // Parameters shadow global variables; other globals stay visible.
      const scope = Object.assign(Object.create(null), vars);
      params.forEach((name, i) => {
        scope[name] = args[i];
      });
      return evalNode(body, scope, funcs, depth + 1, mode);
    }
    default:
      throw new TypeError("expected an AST node from parse()");
  }
}

// Evaluates an AST. `vars` maps variable names to numbers; `funcs` maps names to
// user-defined functions ({ params, body }). A "def" statement registers its
// function in `funcs` and returns undefined; any other statement returns a number,
// or a Rational when `exact` is set (variables may then be Rationals, BigInts or
// finite numbers).
export function evaluate(ast, vars = {}, funcs = {}, { exact = false } = {}) {
  if (ast?.type === "def") {
    if (isBuiltin(ast.name)) {
      throw new CalcError(`Cannot redefine built-in function "${ast.name}"`);
    }
    Object.defineProperty(funcs, ast.name, {
      value: { params: ast.params, body: ast.body },
      enumerable: true,
      writable: true,
      configurable: true,
    });
    return undefined;
  }
  return evalNode(ast, vars, funcs, 0, exact ? EXACT : FLOAT);
}
