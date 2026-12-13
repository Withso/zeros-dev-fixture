// Small expression calculator: tokenizer -> recursive-descent parser -> evaluator.
//
// Grammar (lowest to highest precedence):
//   statement = definition | expr
//   definition = IDENT "(" [IDENT ("," IDENT)*] ")" "=" expr
//   expr    = term (("+" | "-") term)*
//   term    = unary (("*" | "/") unary)*
//   unary   = ("-" | "+") unary | power
//   power   = primary ("^" unary)?          // right-associative: 2^3^2 = 2^(3^2)
//   primary = NUMBER | IDENT | call | "(" expr ")"
//   call    = IDENT "(" [expr ("," expr)*] ")"
//
// Because unary sits above power, -2^2 is -(2^2) = -4, while 2^-1 is allowed.
//
// Built-in functions: sin, cos, sqrt (one argument) and min, max (one or more).
// User-defined functions are stored by a Calculator; their bodies see their own
// parameters plus the caller's variables, and are looked up when called.

export class CalcError extends Error {
  constructor(message, pos = null) {
    super(message);
    this.name = 'CalcError';
    this.pos = pos;
  }
}

const OPERATORS = new Set(['+', '-', '*', '/', '^']);
const NUMBER_RE = /(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/y;
const IDENT_RE = /[A-Za-z_][A-Za-z0-9_]*/y;
const NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const MAX_CALL_DEPTH = 100;

const BUILTINS = {
  sin: { min: 1, max: 1, fn: Math.sin },
  cos: { min: 1, max: 1, fn: Math.cos },
  sqrt: { min: 1, max: 1, fn: Math.sqrt },
  min: { min: 1, max: Infinity, fn: (...args) => Math.min(...args) },
  max: { min: 1, max: Infinity, fn: (...args) => Math.max(...args) },
};

export const BUILTIN_FUNCTIONS = Object.freeze(Object.keys(BUILTINS));

function matchAt(re, src, pos) {
  re.lastIndex = pos;
  const m = re.exec(src);
  return m ? m[0] : null;
}

/** Splits source text into tokens: { type, value, pos }. Always ends with an 'eof' token. */
export function tokenize(src) {
  if (typeof src !== 'string') {
    throw new TypeError('Expected the expression to be a string');
  }
  const tokens = [];
  let pos = 0;
  while (pos < src.length) {
    const ch = src[pos];
    if (/\s/.test(ch)) {
      pos++;
      continue;
    }
    const num = matchAt(NUMBER_RE, src, pos);
    if (num !== null) {
      tokens.push({ type: 'number', value: Number(num), pos });
      pos += num.length;
      continue;
    }
    const ident = matchAt(IDENT_RE, src, pos);
    if (ident !== null) {
      tokens.push({ type: 'ident', value: ident, pos });
      pos += ident.length;
      continue;
    }
    if (OPERATORS.has(ch)) {
      tokens.push({ type: 'op', value: ch, pos });
    } else if (ch === '(') {
      tokens.push({ type: 'lparen', value: ch, pos });
    } else if (ch === ')') {
      tokens.push({ type: 'rparen', value: ch, pos });
    } else if (ch === ',') {
      tokens.push({ type: 'comma', value: ch, pos });
    } else if (ch === '=') {
      tokens.push({ type: 'assign', value: ch, pos });
    } else {
      throw new CalcError(`Unexpected character "${ch}" at position ${pos}`, pos);
    }
    pos++;
  }
  tokens.push({ type: 'eof', value: '', pos: src.length });
  return tokens;
}

function describe(token) {
  return token.type === 'eof' ? 'end of input' : `"${token.value}" at position ${token.pos}`;
}

function unexpected(token) {
  return new CalcError(`Unexpected ${token.type === 'eof' ? '' : 'token '}${describe(token)}`, token.pos);
}

// Parses an expression from tokens[start...]; the expression must run to the eof token.
function parseTokens(tokens, start = 0) {
  let i = start;

  const peek = () => tokens[i];
  const next = () => tokens[i++];
  const isOp = (token, ...ops) => token.type === 'op' && ops.includes(token.value);

  function parseExpr() {
    let left = parseTerm();
    while (isOp(peek(), '+', '-')) {
      const op = next().value;
      left = { type: 'binary', op, left, right: parseTerm() };
    }
    return left;
  }

  function parseTerm() {
    let left = parseUnary();
    while (isOp(peek(), '*', '/')) {
      const op = next().value;
      left = { type: 'binary', op, left, right: parseUnary() };
    }
    return left;
  }

  function parseUnary() {
    if (isOp(peek(), '-', '+')) {
      const op = next().value;
      return { type: 'unary', op, arg: parseUnary() };
    }
    return parsePower();
  }

  function parsePower() {
    const base = parsePrimary();
    if (isOp(peek(), '^')) {
      next();
      return { type: 'binary', op: '^', left: base, right: parseUnary() };
    }
    return base;
  }

  function parseCall(name) {
    const open = next();
    const args = [];
    if (peek().type === 'rparen') {
      next();
      return { type: 'call', name, args };
    }
    for (;;) {
      args.push(parseExpr());
      const token = peek();
      if (token.type === 'comma') {
        next();
      } else if (token.type === 'rparen') {
        next();
        return { type: 'call', name, args };
      } else if (token.type === 'eof') {
        throw new CalcError(`Missing closing parenthesis for "(" at position ${open.pos}`, open.pos);
      } else {
        throw unexpected(token);
      }
    }
  }

  function parsePrimary() {
    const token = next();
    if (token.type === 'number') return { type: 'num', value: token.value };
    if (token.type === 'ident') {
      return peek().type === 'lparen' ? parseCall(token.value) : { type: 'var', name: token.value };
    }
    if (token.type === 'lparen') {
      const inner = parseExpr();
      const close = peek();
      if (close.type !== 'rparen') {
        throw new CalcError(`Missing closing parenthesis for "(" at position ${token.pos}`, token.pos);
      }
      next();
      return inner;
    }
    throw unexpected(token);
  }

  const ast = parseExpr();
  if (peek().type !== 'eof') throw unexpected(peek());
  return ast;
}

/** Parses an expression string into an AST. */
export function parse(src) {
  return parseTokens(tokenize(src));
}

/**
 * Parses either an expression or a function definition such as `f(x, y) = x*y`.
 * Definitions return { type: 'define', name, params, body }.
 */
export function parseStatement(src) {
  const tokens = tokenize(src);
  const assignAt = tokens.findIndex((t) => t.type === 'assign');
  if (assignAt === -1) return parseTokens(tokens);

  const invalid = () =>
    new CalcError('Invalid function definition: expected name(params) = expression', tokens[assignAt].pos);
  if (tokens[0].type !== 'ident' || tokens[1].type !== 'lparen') throw invalid();

  const params = [];
  let i = 2;
  if (tokens[i].type !== 'rparen') {
    for (;;) {
      if (tokens[i].type !== 'ident') throw invalid();
      params.push(tokens[i++].value);
      if (tokens[i].type !== 'comma') break;
      i++;
    }
  }
  if (tokens[i].type !== 'rparen' || i + 1 !== assignAt) throw invalid();

  return { type: 'define', name: tokens[0].value, params, body: parseTokens(tokens, assignAt + 1) };
}

function checkFinite(value, what) {
  if (!Number.isFinite(value)) {
    throw new CalcError(`${what} does not produce a finite number`);
  }
  return value;
}

function plural(n, word) {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

function checkArity(name, got, min, max) {
  if (got >= min && got <= max) return;
  const expected =
    min === max ? plural(min, 'argument') : `at least ${plural(min, 'argument')}`;
  throw new CalcError(`Function "${name}" expects ${expected} but got ${got}`);
}

function callFunction(name, args, vars, funcs, depth) {
  if (Object.hasOwn(BUILTINS, name)) {
    const { min, max, fn } = BUILTINS[name];
    checkArity(name, args.length, min, max);
    return checkFinite(fn(...args), `"${name}(${args.join(', ')})"`);
  }
  if (Object.hasOwn(funcs, name)) {
    const { params, body } = funcs[name];
    checkArity(name, args.length, params.length, params.length);
    if (depth >= MAX_CALL_DEPTH) {
      throw new CalcError(`Maximum call depth (${MAX_CALL_DEPTH}) exceeded in "${name}"`);
    }
    const scope = Object.assign(Object.create(null), vars);
    params.forEach((param, index) => {
      scope[param] = args[index];
    });
    return evalNode(body, scope, funcs, depth + 1);
  }
  throw new CalcError(`Undefined function "${name}"`);
}

function evalNode(ast, vars, funcs, depth) {
  switch (ast?.type) {
    case 'num':
      return ast.value;
    case 'var': {
      if (!Object.hasOwn(vars, ast.name)) {
        throw new CalcError(`Undefined variable "${ast.name}"`);
      }
      const value = vars[ast.name];
      if (typeof value !== 'number' || Number.isNaN(value)) {
        throw new CalcError(`Variable "${ast.name}" is not a number`);
      }
      return value;
    }
    case 'unary': {
      const v = evalNode(ast.arg, vars, funcs, depth);
      return ast.op === '-' ? -v : v;
    }
    case 'binary': {
      const l = evalNode(ast.left, vars, funcs, depth);
      const r = evalNode(ast.right, vars, funcs, depth);
      switch (ast.op) {
        case '+':
          return checkFinite(l + r, `"${l} + ${r}"`);
        case '-':
          return checkFinite(l - r, `"${l} - ${r}"`);
        case '*':
          return checkFinite(l * r, `"${l} * ${r}"`);
        case '/':
          if (r === 0) throw new CalcError('Division by zero');
          return checkFinite(l / r, `"${l} / ${r}"`);
        case '^':
          return checkFinite(l ** r, `"${l} ^ ${r}"`);
      }
      throw new CalcError(`Unknown operator "${ast.op}"`);
    }
    case 'call': {
      const args = ast.args.map((arg) => evalNode(arg, vars, funcs, depth));
      return callFunction(ast.name, args, vars, funcs, depth);
    }
    case 'define':
      throw new CalcError('Cannot evaluate a function definition; use Calculator#run');
  }
  throw new CalcError('Invalid expression tree');
}

/**
 * Evaluates an AST (as returned by parse) with the given variables and
 * user-defined functions ({ name: { params: string[], body: AST } }).
 */
export function evaluate(ast, vars = {}, funcs = {}) {
  if (vars === null || typeof vars !== 'object') {
    throw new TypeError('Expected variables to be an object');
  }
  if (funcs === null || typeof funcs !== 'object') {
    throw new TypeError('Expected functions to be an object');
  }
  return evalNode(ast, vars, funcs, 0);
}

/** Parses and evaluates an expression in one step. */
export function calc(src, vars = {}, funcs = {}) {
  return evaluate(parse(src), vars, funcs);
}

/**
 * Holds variables and user-defined functions across statements.
 * run() returns the value of an expression, or undefined for a definition.
 */
export class Calculator {
  constructor(vars = {}) {
    if (vars === null || typeof vars !== 'object') {
      throw new TypeError('Expected variables to be an object');
    }
    this.vars = vars;
    this.functions = Object.create(null);
  }

  define(name, params, body) {
    if (typeof name !== 'string' || !NAME_RE.test(name)) {
      throw new CalcError(`Invalid function name ${JSON.stringify(name)}`);
    }
    if (Object.hasOwn(BUILTINS, name)) {
      throw new CalcError(`Cannot redefine built-in function "${name}"`);
    }
    if (!Array.isArray(params) || params.some((p) => typeof p !== 'string' || !NAME_RE.test(p))) {
      throw new CalcError(`Invalid parameter list for function "${name}"`);
    }
    const seen = new Set();
    for (const param of params) {
      if (seen.has(param)) throw new CalcError(`Duplicate parameter "${param}" in function "${name}"`);
      seen.add(param);
    }
    this.functions[name] = { params: [...params], body };
  }

  run(src) {
    const statement = parseStatement(src);
    if (statement.type === 'define') {
      this.define(statement.name, statement.params, statement.body);
      return undefined;
    }
    return evaluate(statement, this.vars, this.functions);
  }
}
