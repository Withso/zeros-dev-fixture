// A small expression calculator: tokenizer, recursive-descent parser, evaluator.
//
// Grammar (lowest to highest precedence):
//
//   statement  := definition | expression
//   definition := IDENTIFIER '(' [IDENTIFIER (',' IDENTIFIER)*] ')' '=' expression
//   expression := term (('+' | '-') term)*
//   term       := unary (('*' | '/') unary)*
//   unary      := '-' unary | power
//   power      := primary ('^' unary)?          // right-associative
//   primary    := NUMBER
//               | IDENTIFIER '(' [expression (',' expression)*] ')'   // call
//               | IDENTIFIER                                          // variable
//               | '(' expression ')'
//
// Consequences: `-2^2` is -(2^2) = -4, `2^3^2` is 2^(3^2) = 512 and `2^-1` is
// 0.5. Unary plus, implicit multiplication (`2x`) and assignment (`x = 5`)
// are not supported.
//
// Functions: the built-ins are sin, cos, sqrt (one argument each) and min, max
// (one or more arguments). User-defined functions look like `f(x, y) = x*y+1`;
// a definition is a statement, so it is run through a `Calculator` (or parsed
// with `parse`), not `evaluate`. A function body sees its parameters first and
// then the calculator's variables; functions are looked up when called, so a
// function may use one that is defined later. There is no conditional, so
// recursion can never terminate and is cut off at MAX_CALL_DEPTH.
//
// Errors: TokenizeError, ParseError and EvaluationError all extend CalcError.
// Tokenizer and parser errors carry the character `position` of the problem.
// Passing arguments of the wrong JavaScript type throws a plain TypeError.

export class CalcError extends Error {
  constructor(message, position) {
    super(message);
    this.name = new.target.name;
    if (position !== undefined) this.position = position;
  }
}
export class TokenizeError extends CalcError {}
export class ParseError extends CalcError {}
export class EvaluationError extends CalcError {}

/** Maximum nesting depth (parentheses, unary minus, `^` chains, calls) the parser accepts. */
export const MAX_DEPTH = 500;

/** Maximum depth of nested user-defined function calls during evaluation. */
export const MAX_CALL_DEPTH = 200;

const BUILTINS = new Map([
  ['sin', { min: 1, max: 1, fn: Math.sin }],
  ['cos', { min: 1, max: 1, fn: Math.cos }],
  ['sqrt', { min: 1, max: 1, fn: Math.sqrt }],
  ['min', { min: 1, max: Infinity, fn: Math.min }],
  ['max', { min: 1, max: Infinity, fn: Math.max }],
]);

/** Names of the built-in functions; they cannot be redefined. */
export const BUILTIN_FUNCTIONS = Object.freeze([...BUILTINS.keys()]);

const NUMBER_RE = /(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/y;
const IDENT_RE = /[A-Za-z_][A-Za-z0-9_]*/y;
const WHITESPACE_RE = /\s/;
const OPERATORS = '+-*/^';

function matchAt(re, source, index) {
  re.lastIndex = index;
  const m = re.exec(source);
  return m ? m[0] : null;
}

/**
 * Split `source` into tokens. Each token is
 * `{ type, value, text, pos, end }` where `type` is 'number', 'ident', 'op',
 * 'lparen', 'rparen', 'comma' or 'equals'; `value` is a Number for numbers and
 * the text otherwise.
 */
export function tokenize(source) {
  if (typeof source !== 'string') {
    throw new TypeError('source must be a string');
  }
  const tokens = [];
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    if (WHITESPACE_RE.test(ch)) {
      i++;
      continue;
    }
    const num = matchAt(NUMBER_RE, source, i);
    if (num !== null) {
      const value = Number(num);
      if (!Number.isFinite(value)) {
        throw new TokenizeError(`Number '${num}' is too large`, i);
      }
      tokens.push({ type: 'number', value, text: num, pos: i, end: i + num.length });
      i += num.length;
      continue;
    }
    const ident = matchAt(IDENT_RE, source, i);
    if (ident !== null) {
      tokens.push({ type: 'ident', value: ident, text: ident, pos: i, end: i + ident.length });
      i += ident.length;
      continue;
    }
    if (OPERATORS.includes(ch)) {
      tokens.push({ type: 'op', value: ch, text: ch, pos: i, end: i + 1 });
    } else if (ch === '(') {
      tokens.push({ type: 'lparen', value: ch, text: ch, pos: i, end: i + 1 });
    } else if (ch === ')') {
      tokens.push({ type: 'rparen', value: ch, text: ch, pos: i, end: i + 1 });
    } else if (ch === ',') {
      tokens.push({ type: 'comma', value: ch, text: ch, pos: i, end: i + 1 });
    } else if (ch === '=') {
      tokens.push({ type: 'equals', value: ch, text: ch, pos: i, end: i + 1 });
    } else {
      throw new TokenizeError(`Unexpected character '${ch}' at position ${i}`, i);
    }
    i++;
  }
  return tokens;
}

/**
 * Parse a string (or an array of tokens from `tokenize`) into an AST made of:
 *   { type: 'num', value }
 *   { type: 'var', name }
 *   { type: 'unary', op: '-', arg }
 *   { type: 'binary', op: '+' | '-' | '*' | '/' | '^', left, right }
 *   { type: 'call', name, args: [node, ...] }
 *   { type: 'def', name, params: [string, ...], body: node }   // `f(x) = ...`
 */
export function parse(input) {
  const tokens = typeof input === 'string' ? tokenize(input) : input;
  if (!Array.isArray(tokens)) {
    throw new TypeError('input must be a string or an array of tokens');
  }
  const endPos = tokens.length > 0 ? tokens[tokens.length - 1].end : 0;
  let index = 0;
  let depth = 0;

  const peek = () => tokens[index];
  const isOp = (token, ...ops) => token !== undefined && token.type === 'op' && ops.includes(token.value);

  function unexpected(token) {
    if (token === undefined) {
      return new ParseError('Unexpected end of input', endPos);
    }
    return new ParseError(`Unexpected '${token.text}' at position ${token.pos}`, token.pos);
  }

  function expectRparen(open) {
    const close = peek();
    if (close === undefined) {
      throw new ParseError(`Missing ')' to match '(' at position ${open.pos}`, endPos);
    }
    if (close.type !== 'rparen') throw unexpected(close);
    index++;
  }

  // `name(params) = ` at the very start of the input. Returns null when the
  // tokens do not have that shape, so the input is parsed as an expression.
  function parseDefinition() {
    const [nameToken, open] = tokens;
    if (nameToken?.type !== 'ident' || open?.type !== 'lparen') return null;
    let close = 2;
    while (close < tokens.length && tokens[close].type !== 'rparen') close++;
    if (tokens[close + 1]?.type !== 'equals') return null;

    const params = [];
    for (let k = 2; k < close; k++) {
      const token = tokens[k];
      if ((k - 2) % 2 === 0) {
        if (token.type !== 'ident') {
          throw new ParseError(
            `Expected a parameter name but found '${token.text}' at position ${token.pos}`,
            token.pos,
          );
        }
        if (params.includes(token.value)) {
          throw new ParseError(`Duplicate parameter '${token.value}' at position ${token.pos}`, token.pos);
        }
        params.push(token.value);
      } else if (token.type !== 'comma') {
        throw unexpected(token);
      }
    }
    if (close > 2 && (close - 2) % 2 === 0) {
      // The list ended with a comma, e.g. `f(x,) = ...`.
      throw unexpected(tokens[close]);
    }
    index = close + 2;
    return { type: 'def', name: nameToken.value, params, body: parseExpression() };
  }

  function parseExpression() {
    let left = parseTerm();
    while (isOp(peek(), '+', '-')) {
      const op = tokens[index++].value;
      left = { type: 'binary', op, left, right: parseTerm() };
    }
    return left;
  }

  function parseTerm() {
    let left = parseUnary();
    while (isOp(peek(), '*', '/')) {
      const op = tokens[index++].value;
      left = { type: 'binary', op, left, right: parseUnary() };
    }
    return left;
  }

  function parseUnary() {
    if (++depth > MAX_DEPTH) {
      throw new ParseError('Expression is nested too deeply', peek()?.pos ?? endPos);
    }
    try {
      if (isOp(peek(), '-')) {
        index++;
        return { type: 'unary', op: '-', arg: parseUnary() };
      }
      return parsePower();
    } finally {
      depth--;
    }
  }

  function parsePower() {
    const base = parsePrimary();
    if (isOp(peek(), '^')) {
      index++;
      // The exponent goes through parseUnary: this makes `^` right-associative
      // and allows a negative exponent (`2^-1`).
      return { type: 'binary', op: '^', left: base, right: parseUnary() };
    }
    return base;
  }

  function parseArguments(open) {
    const args = [];
    if (peek()?.type === 'rparen') {
      index++;
      return args;
    }
    for (;;) {
      args.push(parseExpression());
      if (peek()?.type === 'comma') {
        index++;
        continue;
      }
      expectRparen(open);
      return args;
    }
  }

  function parsePrimary() {
    const token = peek();
    if (token === undefined) throw unexpected(token);
    switch (token.type) {
      case 'number':
        index++;
        return { type: 'num', value: token.value };
      case 'ident': {
        index++;
        const open = peek();
        if (open?.type === 'lparen') {
          index++;
          return { type: 'call', name: token.value, args: parseArguments(open) };
        }
        return { type: 'var', name: token.value };
      }
      case 'lparen': {
        index++;
        const inner = parseExpression();
        expectRparen(token);
        return inner;
      }
      default:
        throw unexpected(token);
    }
  }

  const ast = parseDefinition() ?? parseExpression();
  if (index < tokens.length) throw unexpected(tokens[index]);
  return ast;
}

function checked(result, what) {
  if (!Number.isFinite(result)) {
    throw new EvaluationError(`${what} does not produce a finite number`);
  }
  // Normalise -0 to 0.
  return result === 0 ? 0 : result;
}

function plural(n, word) {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

/**
 * Evaluate an expression AST from `parse`. `vars` maps variable names to
 * finite numbers; `functions` is a Map of user-defined functions
 * (name -> `{ params, body }`, as stored by `Calculator`).
 *
 * Throws EvaluationError for undefined variables or functions, wrong argument
 * counts, division by zero, unknown node types, definitions (statements, not
 * expressions) and any operation whose result is not a finite number
 * (overflow, `0^-1`, `sqrt(-1)`, ...).
 */
export function evaluate(node, vars = {}, functions = new Map()) {
  if (vars === null || typeof vars !== 'object') {
    throw new TypeError('vars must be an object');
  }
  if (!(functions instanceof Map)) {
    throw new TypeError('functions must be a Map');
  }

  // `locals` holds the parameters of the user function being run (or null at
  // top level); `callDepth` counts nested user-function calls.
  function ev(n, locals, callDepth) {
    if (n === null || typeof n !== 'object') {
      throw new EvaluationError('Invalid AST node');
    }
    switch (n.type) {
      case 'num':
        return n.value;
      case 'var': {
        if (locals !== null && locals.has(n.name)) return locals.get(n.name);
        if (!Object.hasOwn(vars, n.name)) {
          throw new EvaluationError(`Undefined variable '${n.name}'`);
        }
        const value = vars[n.name];
        if (typeof value !== 'number' || !Number.isFinite(value)) {
          throw new EvaluationError(`Variable '${n.name}' must be a finite number`);
        }
        return value;
      }
      case 'unary':
        if (n.op !== '-') throw new EvaluationError(`Unknown unary operator '${n.op}'`);
        return checked(-ev(n.arg, locals, callDepth), `Negation`);
      case 'binary': {
        const left = ev(n.left, locals, callDepth);
        const right = ev(n.right, locals, callDepth);
        switch (n.op) {
          case '+':
            return checked(left + right, 'Addition');
          case '-':
            return checked(left - right, 'Subtraction');
          case '*':
            return checked(left * right, 'Multiplication');
          case '/':
            if (right === 0) throw new EvaluationError('Division by zero');
            return checked(left / right, 'Division');
          case '^':
            return checked(left ** right, `Exponentiation ${left}^${right}`);
          default:
            throw new EvaluationError(`Unknown binary operator '${n.op}'`);
        }
      }
      case 'call': {
        // Arguments are evaluated in the caller's scope.
        const args = n.args.map((arg) => ev(arg, locals, callDepth));
        const builtin = BUILTINS.get(n.name);
        if (builtin !== undefined) {
          if (args.length < builtin.min || args.length > builtin.max) {
            const expected =
              builtin.max === Infinity
                ? `at least ${plural(builtin.min, 'argument')}`
                : plural(builtin.min, 'argument');
            throw new EvaluationError(`${n.name}() expects ${expected}, got ${args.length}`);
          }
          return checked(builtin.fn(...args), `${n.name}()`);
        }
        const fn = functions.get(n.name);
        if (fn === undefined) {
          throw new EvaluationError(`Undefined function '${n.name}'`);
        }
        if (args.length !== fn.params.length) {
          throw new EvaluationError(
            `${n.name}() expects ${plural(fn.params.length, 'argument')}, got ${args.length}`,
          );
        }
        if (callDepth >= MAX_CALL_DEPTH) {
          throw new EvaluationError(
            `Maximum call depth (${MAX_CALL_DEPTH}) exceeded in '${n.name}()'; recursion cannot terminate`,
          );
        }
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

/**
 * Tokenize, parse and evaluate `source` in one step. `source` must be an
 * expression; use `Calculator` to run function definitions.
 */
export function calculate(source, vars = {}, functions = new Map()) {
  return evaluate(parse(source), vars, functions);
}

/**
 * A calculator with state: variables (`vars`, a plain object you may modify)
 * and user-defined functions (`functions`, a Map).
 *
 *   const calc = new Calculator({ k: 3 });
 *   calc.run('f(x) = x * k');   // defines f, returns undefined
 *   calc.run('f(2) + 1');       // 7
 */
export class Calculator {
  constructor(vars = {}) {
    if (vars === null || typeof vars !== 'object') {
      throw new TypeError('vars must be an object');
    }
    this.vars = { ...vars };
    this.functions = new Map();
  }

  /** Define (or replace) a user function. Built-in names cannot be redefined. */
  define(name, params, body) {
    if (BUILTINS.has(name)) {
      throw new EvaluationError(`Cannot redefine built-in function '${name}'`);
    }
    this.functions.set(name, { params: [...params], body });
  }

  /**
   * Run one statement. A definition registers the function and returns
   * undefined; an expression returns its numeric value.
   */
  run(source) {
    const ast = parse(source);
    if (ast.type === 'def') {
      this.define(ast.name, ast.params, ast.body);
      return undefined;
    }
    return evaluate(ast, this.vars, this.functions);
  }
}
