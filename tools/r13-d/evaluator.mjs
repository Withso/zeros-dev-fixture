// Evaluator: evaluates an AST produced by the parser.
//
// Built-in functions: sin(x), cos(x), sqrt(x), min(a, ...), max(a, ...).
// User-defined functions are declared with `f(x, y) = x*y` and are looked up by
// name when called, so they may refer to global variables and to other functions
// defined later.

import { CalcError } from "./errors.mjs";

const MAX_CALL_DEPTH = 100;

const plural = (n) => `${n} argument${n === 1 ? "" : "s"}`;

// Built-in functions. `min`/`max` arities are inclusive bounds on argument count.
const BUILTINS = {
  sin: { min: 1, max: 1, fn: Math.sin },
  cos: { min: 1, max: 1, fn: Math.cos },
  sqrt: {
    min: 1,
    max: 1,
    fn: (x) => {
      if (x < 0) throw new CalcError("sqrt of a negative number");
      return Math.sqrt(x);
    },
  },
  min: { min: 1, max: Infinity, fn: (...xs) => Math.min(...xs) },
  max: { min: 1, max: Infinity, fn: (...xs) => Math.max(...xs) },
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

function evalNode(ast, vars, funcs, depth) {
  switch (ast?.type) {
    case "num":
      return ast.value;
    case "var": {
      if (!Object.hasOwn(vars, ast.name)) {
        throw new CalcError(`Undefined variable "${ast.name}"`);
      }
      const v = vars[ast.name];
      if (typeof v !== "number" || Number.isNaN(v)) {
        throw new CalcError(`Variable "${ast.name}" is not a number`);
      }
      return v;
    }
    case "neg":
      return -evalNode(ast.operand, vars, funcs, depth);
    case "bin": {
      const a = evalNode(ast.left, vars, funcs, depth);
      const b = evalNode(ast.right, vars, funcs, depth);
      switch (ast.op) {
        case "+":
          return a + b;
        case "-":
          return a - b;
        case "*":
          return a * b;
        case "/":
          if (b === 0) throw new CalcError("Division by zero");
          return a / b;
        case "^":
          return a ** b;
      }
      throw new CalcError(`Unknown operator "${ast.op}"`);
    }
    case "call": {
      const args = ast.args.map((a) => evalNode(a, vars, funcs, depth));
      if (isBuiltin(ast.name)) {
        const { min, max, fn } = BUILTINS[ast.name];
        checkArity(ast.name, args.length, min, max);
        return fn(...args);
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
      return evalNode(body, scope, funcs, depth + 1);
    }
    default:
      throw new TypeError("expected an AST node from parse()");
  }
}

// Evaluates an AST. `vars` maps variable names to numbers; `funcs` maps names to
// user-defined functions ({ params, body }). A "def" statement registers its
// function in `funcs` and returns undefined; any other statement returns a number.
export function evaluate(ast, vars = {}, funcs = {}) {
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
  return evalNode(ast, vars, funcs, 0);
}
