// Stage 3 of the calculator: evaluate an AST from parser.mjs.
//
// Two arithmetics share one evaluator:
//   - floating point (the default): values are JavaScript numbers;
//   - exact (`{ exact: true }`): values are `Fraction`s (BigInt numerator and
//     denominator, see fraction.mjs), so `0.1 + 0.2` is exactly 3/10.
//
// Exact mode details: number literals are read exactly from their source text
// (`0.1` is 1/10; ASTs built with `parse(source, { exact: true })` carry that
// text, others fall back to the decimal the number prints as); exponents must
// be integers (`2^0.5` and `4^(1/2)` are errors); `sqrt` and `hypot` work for
// perfect squares of rationals only; `min`, `max`, `abs`, `sign`, `floor`,
// `ceil` and `round` are exact; the trigonometric, exponential and logarithmic
// functions and the constants `pi`, `e` and `tau` are unavailable. Results larger than MAX_EXACT_BITS bits are an error, which
// stops expressions like `9^9^9` from running away.
//
// Functions: the built-ins are sin cos tan asin acos atan atan2 exp ln log10 log2
// sqrt abs sign floor ceil round min max hypot (see BUILTIN_FUNCTIONS; most take
// one argument, atan2 two, min/max/hypot one or more). The constants are pi, e
// and tau. User-defined functions are passed in as a Map of
// `name -> { params, body }` (this is what `Calculator` in calc.mjs stores).
// A function body sees its parameters first and then the variables; functions
// are looked up when called, so a function may use one that is defined later.
// There is no conditional, so recursion can never terminate and is cut off at
// MAX_CALL_DEPTH.

import { Fraction } from './fraction.mjs';
import { CalcError } from './lexer.mjs';

export class EvaluationError extends CalcError {}

/** Maximum depth of nested user-defined function calls during evaluation. */
export const MAX_CALL_DEPTH = 200;

/** Largest numerator or denominator (in bits) an exact-mode result may have. */
export const MAX_EXACT_BITS = 50_000;

const BUILTINS = new Map([
  ['sin', { min: 1, max: 1, fn: Math.sin }],
  ['cos', { min: 1, max: 1, fn: Math.cos }],
  ['tan', { min: 1, max: 1, fn: Math.tan }],
  ['asin', { min: 1, max: 1, fn: Math.asin }],
  ['acos', { min: 1, max: 1, fn: Math.acos }],
  ['atan', { min: 1, max: 1, fn: Math.atan }],
  ['atan2', { min: 2, max: 2, fn: Math.atan2 }],
  ['exp', { min: 1, max: 1, fn: Math.exp }],
  ['ln', { min: 1, max: 1, fn: Math.log }],
  ['log10', { min: 1, max: 1, fn: Math.log10 }],
  ['log2', { min: 1, max: 1, fn: Math.log2 }],
  ['sqrt', { min: 1, max: 1, fn: Math.sqrt }],
  ['abs', { min: 1, max: 1, fn: Math.abs }],
  ['sign', { min: 1, max: 1, fn: Math.sign }],
  ['floor', { min: 1, max: 1, fn: Math.floor }],
  ['ceil', { min: 1, max: 1, fn: Math.ceil }],
  ['round', { min: 1, max: 1, fn: Math.round }],
  ['min', { min: 1, max: Infinity, fn: Math.min }],
  ['max', { min: 1, max: Infinity, fn: Math.max }],
  ['hypot', { min: 1, max: Infinity, fn: Math.hypot }],
]);

/** Names of the built-in functions; they cannot be redefined. */
export const BUILTIN_FUNCTIONS = Object.freeze([...BUILTINS.keys()]);

/**
 * Predefined constants. They are read like variables but have the lowest
 * priority: a function parameter or an entry in `vars` with the same name
 * wins. They are irrational, so exact mode does not have them.
 */
export const CONSTANTS = Object.freeze({ pi: Math.PI, e: Math.E, tau: 2 * Math.PI });

/** True if `name` is a predefined constant (`pi`, `e` or `tau`). */
export function isConstant(name) {
  return Object.hasOwn(CONSTANTS, name);
}

function plural(n, word) {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

// --- floating-point arithmetic -------------------------------------------

function checked(result, what) {
  if (!Number.isFinite(result)) {
    throw new EvaluationError(`${what} does not produce a finite number`);
  }
  // Normalise -0 to 0.
  return result === 0 ? 0 : result;
}

export const floatArithmetic = {
  literal: (node) => node.value,
  variable(value, name) {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new EvaluationError(`Variable '${name}' must be a finite number`);
    }
    return value;
  },
  constant: (name) => CONSTANTS[name],
  neg: (x) => checked(-x, 'Negation'),
  add: (a, b) => checked(a + b, 'Addition'),
  sub: (a, b) => checked(a - b, 'Subtraction'),
  mul: (a, b) => checked(a * b, 'Multiplication'),
  div(a, b) {
    if (b === 0) throw new EvaluationError('Division by zero');
    return checked(a / b, 'Division');
  },
  pow: (a, b) => checked(a ** b, `Exponentiation ${a}^${b}`),
  builtin: (name, args) => checked(BUILTINS.get(name).fn(...args), `${name}()`),
};

// --- exact (Fraction) arithmetic -----------------------------------------

function fit(result) {
  if (result.bitLength() > MAX_EXACT_BITS) {
    throw new EvaluationError(`Result is too large for exact arithmetic (over ${MAX_EXACT_BITS} bits)`);
  }
  return result;
}

const exactArithmetic = {
  literal(node) {
    try {
      return node.text !== undefined ? Fraction.parse(node.text) : Fraction.from(node.value);
    } catch (error) {
      throw new EvaluationError(`Invalid number literal: ${error.message}`);
    }
  },
  variable(value, name) {
    if (value instanceof Fraction) return value;
    if (typeof value === 'bigint' || (typeof value === 'number' && Number.isFinite(value))) {
      return Fraction.from(value);
    }
    throw new EvaluationError(`Variable '${name}' must be a Fraction, a BigInt or a finite number`);
  },
  constant(name) {
    throw new EvaluationError(`${name} is not available in exact mode (it is irrational)`);
  },
  neg: (x) => x.neg(),
  add: (a, b) => fit(a.add(b)),
  sub: (a, b) => fit(a.sub(b)),
  mul: (a, b) => fit(a.mul(b)),
  div(a, b) {
    if (b.isZero()) throw new EvaluationError('Division by zero');
    return fit(a.div(b));
  },
  pow(a, b) {
    if (!b.isInteger()) {
      throw new EvaluationError(`Exponent ${b} is not an integer (exact mode supports integer exponents only)`);
    }
    if (a.isZero() && b.sign() < 0) {
      throw new EvaluationError(`Exponentiation ${a}^${b} is undefined`);
    }
    const trivialBase = a.isZero() || (a.isInteger() && a.numerator * a.numerator === 1n);
    if (!trivialBase) {
      // The result has at least (bits - 1) * |exponent| bits: refuse before computing it.
      const exponent = b.numerator < 0n ? -b.numerator : b.numerator;
      if (BigInt(a.bitLength() - 1) * exponent > BigInt(MAX_EXACT_BITS)) {
        throw new EvaluationError(`Result is too large for exact arithmetic (over ${MAX_EXACT_BITS} bits)`);
      }
    }
    return fit(a.pow(b));
  },
  builtin(name, args) {
    switch (name) {
      case 'sqrt': {
        const [x] = args;
        if (x.sign() < 0) throw new EvaluationError(`sqrt(${x}) is not a real number`);
        try {
          return x.sqrt();
        } catch {
          throw new EvaluationError(`sqrt(${x}) is not a rational number`);
        }
      }
      case 'min':
        return args.reduce((best, x) => (x.compare(best) < 0 ? x : best));
      case 'max':
        return args.reduce((best, x) => (x.compare(best) > 0 ? x : best));
      case 'abs':
        return args[0].abs();
      case 'sign':
        return new Fraction(BigInt(args[0].sign()));
      case 'floor':
        return args[0].floor();
      case 'ceil':
        return args[0].ceil();
      case 'round':
        return args[0].round();
      case 'hypot': {
        const sumOfSquares = fit(args.reduce((total, x) => total.add(x.mul(x)), new Fraction(0n)));
        try {
          return sumOfSquares.sqrt();
        } catch {
          throw new EvaluationError('hypot() of these values is not a rational number');
        }
      }
      default: // the trigonometric, exponential and logarithmic functions are irrational
        throw new EvaluationError(`${name}() is not available in exact mode`);
    }
  },
};

/** True if `name` is one of the built-in functions. */
export function isBuiltin(name) {
  return BUILTINS.has(name);
}

/**
 * Call the built-in `name` (which must satisfy `isBuiltin`) with already
 * evaluated `args`, checking the argument count. Shared by `evaluate` and the
 * compiler in numeric.mjs so both report identical errors.
 */
export function applyBuiltin(arithmetic, name, args) {
  const builtin = BUILTINS.get(name);
  if (args.length < builtin.min || args.length > builtin.max) {
    const expected =
      builtin.max === Infinity
        ? `at least ${plural(builtin.min, 'argument')}`
        : plural(builtin.min, 'argument');
    throw new EvaluationError(`${name}() expects ${expected}, got ${args.length}`);
  }
  return arithmetic.builtin(name, args);
}

/**
 * Check a call to the user-defined function `fn` (undefined if there is none
 * called `name`) before running it: it must exist, take `argCount` arguments
 * and not exceed MAX_CALL_DEPTH.
 */
export function checkUserCall(name, fn, argCount, callDepth) {
  if (fn === undefined) {
    throw new EvaluationError(`Undefined function '${name}'`);
  }
  if (argCount !== fn.params.length) {
    throw new EvaluationError(`${name}() expects ${plural(fn.params.length, 'argument')}, got ${argCount}`);
  }
  if (callDepth >= MAX_CALL_DEPTH) {
    throw new EvaluationError(
      `Maximum call depth (${MAX_CALL_DEPTH}) exceeded in '${name}()'; recursion cannot terminate`,
    );
  }
}

/**
 * Evaluate an expression AST from `parse`. `vars` maps variable names to
 * numbers (in exact mode: Fractions, BigInts or finite numbers); `functions`
 * is a Map of user-defined functions (name -> `{ params, body }`).
 * `options.exact` selects exact rational arithmetic and the result is then a
 * `Fraction`.
 *
 * Throws EvaluationError for undefined variables or functions, wrong argument
 * counts, division by zero, unknown node types, definitions (statements, not
 * expressions) and any operation whose result is not a finite number
 * (overflow, `0^-1`, `sqrt(-1)`, ...), or, in exact mode, not representable
 * exactly (`2^0.5`, `sqrt(2)`, results over MAX_EXACT_BITS bits).
 */
export function evaluate(node, vars = {}, functions = new Map(), options = {}) {
  if (vars === null || typeof vars !== 'object') {
    throw new TypeError('vars must be an object');
  }
  if (!(functions instanceof Map)) {
    throw new TypeError('functions must be a Map');
  }
  if (options === null || typeof options !== 'object') {
    throw new TypeError('options must be an object');
  }
  const arithmetic = options.exact ? exactArithmetic : floatArithmetic;

  // `locals` holds the parameters of the user function being run (or null at
  // top level); `callDepth` counts nested user-function calls.
  function ev(n, locals, callDepth) {
    if (n === null || typeof n !== 'object') {
      throw new EvaluationError('Invalid AST node');
    }
    switch (n.type) {
      case 'num':
        return arithmetic.literal(n);
      case 'var': {
        if (locals !== null && locals.has(n.name)) return locals.get(n.name);
        if (Object.hasOwn(vars, n.name)) return arithmetic.variable(vars[n.name], n.name);
        if (isConstant(n.name)) return arithmetic.constant(n.name);
        throw new EvaluationError(`Undefined variable '${n.name}'`);
      }
      case 'unary':
        if (n.op !== '-') throw new EvaluationError(`Unknown unary operator '${n.op}'`);
        return arithmetic.neg(ev(n.arg, locals, callDepth));
      case 'binary': {
        const left = ev(n.left, locals, callDepth);
        const right = ev(n.right, locals, callDepth);
        switch (n.op) {
          case '+':
            return arithmetic.add(left, right);
          case '-':
            return arithmetic.sub(left, right);
          case '*':
            return arithmetic.mul(left, right);
          case '/':
            return arithmetic.div(left, right);
          case '^':
            return arithmetic.pow(left, right);
          default:
            throw new EvaluationError(`Unknown binary operator '${n.op}'`);
        }
      }
      case 'call': {
        // Arguments are evaluated in the caller's scope.
        const args = n.args.map((arg) => ev(arg, locals, callDepth));
        if (isBuiltin(n.name)) return applyBuiltin(arithmetic, n.name, args);
        const fn = functions.get(n.name);
        checkUserCall(n.name, fn, args.length, callDepth);
        const scope = new Map(fn.params.map((param, i) => [param, args[i]]));
        return ev(fn.body, scope, callDepth + 1);
      }
      case 'def':
        throw new EvaluationError(
          `'${n.name}(...) = ...' is a definition, not an expression; run it with Calculator.run`,
        );
      default:
        throw new EvaluationError(`Unknown node type '${n.type}'`);
    }
  }

  return ev(node, null, 0);
}
