// A small expression calculator: tokenizer -> recursive-descent parser -> evaluator.
//
// Grammar (lowest to highest precedence):
//   statement := definition | expr
//   definition:= IDENT '(' (IDENT (',' IDENT)*)? ')' '=' expr
//   expr      := term (('+' | '-') term)*
//   term      := unary (('*' | '/') unary)*
//   unary     := ('-' | '+') unary | power
//   power     := primary ('^' unary)?        // right-associative: 2^3^2 = 2^(3^2)
//   primary   := NUMBER
//              | IDENT '(' (expr (',' expr)*)? ')'   // function call
//              | IDENT                               // variable
//              | '(' expr ')'
//
// Because unary sits above power, -2^2 is -(2^2) = -4, and 2^-2 is 2^(-2) = 0.25.
//
// Built-in functions: sin, cos (radians), sqrt, and min / max (one or more arguments).
// User-defined functions live in a Map<string, { params, body }> that callers pass to
// evaluate()/calculate(); evaluating a definition registers it in that Map.

const MAX_DEPTH = 200; // parser nesting limit
const MAX_CALL_DEPTH = 100; // user-function call-stack limit

export class CalcError extends Error {
  constructor(message, pos) {
    super(pos === undefined ? message : `${message} at position ${pos}`);
    this.name = new.target.name;
    this.pos = pos;
  }
}
export class TokenizeError extends CalcError {}
export class ParseError extends CalcError {}
export class EvaluationError extends CalcError {}

const NUMBER = /(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y;
const IDENT = /[A-Za-z_][A-Za-z0-9_]*/y;
const WHITESPACE = /\s/;
const OPERATORS = '+-*/^';

// Token: { type: 'number' | 'ident' | 'op' | 'lparen' | 'rparen' | 'comma' | 'eq' | 'eof', value, pos }
export function tokenize(src) {
  if (typeof src !== 'string') {
    throw new TypeError('expression must be a string');
  }
  const tokens = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (WHITESPACE.test(ch)) {
      i++;
    } else if (OPERATORS.includes(ch)) {
      tokens.push({ type: 'op', value: ch, pos: i });
      i++;
    } else if (ch === '(' || ch === ')') {
      tokens.push({ type: ch === '(' ? 'lparen' : 'rparen', value: ch, pos: i });
      i++;
    } else if (ch === ',') {
      tokens.push({ type: 'comma', value: ch, pos: i });
      i++;
    } else if (ch === '=') {
      tokens.push({ type: 'eq', value: ch, pos: i });
      i++;
    } else {
      NUMBER.lastIndex = i;
      const num = NUMBER.exec(src);
      if (num) {
        const value = Number(num[0]);
        if (!Number.isFinite(value)) {
          throw new TokenizeError(`number '${num[0]}' is out of range`, i);
        }
        tokens.push({ type: 'number', value, pos: i });
        i += num[0].length;
        continue;
      }
      IDENT.lastIndex = i;
      const id = IDENT.exec(src);
      if (id) {
        tokens.push({ type: 'ident', value: id[0], pos: i });
        i += id[0].length;
        continue;
      }
      throw new TokenizeError(`unexpected character '${ch}'`, i);
    }
  }
  tokens.push({ type: 'eof', value: null, pos: src.length });
  return tokens;
}

function describe(token) {
  return token.type === 'eof' ? 'end of input' : `'${token.value}'`;
}

// AST nodes:
//   { type: 'num', value }
//   { type: 'var', name }
//   { type: 'unary', op, arg }
//   { type: 'binary', op, left, right }
//   { type: 'call', name, args }
//   { type: 'def', name, params, body }      (top level only)
export function parse(input) {
  const tokens = typeof input === 'string' ? tokenize(input) : input;
  if (!Array.isArray(tokens) || tokens.length === 0 || tokens[tokens.length - 1]?.type !== 'eof') {
    throw new TypeError('parse expects a string or a token array ending in an eof token');
  }

  let idx = 0;
  let depth = 0;
  const peek = () => tokens[idx];
  const next = () => tokens[idx++];
  const isOp = (token, ...ops) => token.type === 'op' && ops.includes(token.value);

  function enter(token) {
    if (++depth > MAX_DEPTH) {
      throw new ParseError('expression is nested too deeply', token.pos);
    }
  }

  // Looks ahead for: IDENT '(' (IDENT (',' IDENT)*)? ')' '='
  function isDefinition() {
    if (tokens[0].type !== 'ident' || tokens[1]?.type !== 'lparen') return false;
    let i = 2;
    if (tokens[i].type !== 'rparen') {
      for (;;) {
        if (tokens[i].type !== 'ident') return false;
        i++;
        if (tokens[i].type !== 'comma') break;
        i++;
      }
    }
    return tokens[i].type === 'rparen' && tokens[i + 1]?.type === 'eq';
  }

  function parseDefinition() {
    const name = next().value;
    next(); // '('
    const params = [];
    while (peek().type !== 'rparen') {
      const param = next();
      if (params.includes(param.value)) {
        throw new ParseError(`duplicate parameter '${param.value}'`, param.pos);
      }
      params.push(param.value);
      if (peek().type === 'comma') next();
    }
    next(); // ')'
    next(); // '='
    return { type: 'def', name, params, body: parseExpr() };
  }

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
    const token = peek();
    if (isOp(token, '-', '+')) {
      next();
      enter(token);
      const arg = parseUnary();
      depth--;
      return { type: 'unary', op: token.value, arg };
    }
    return parsePower();
  }

  function parsePower() {
    const base = parsePrimary();
    const token = peek();
    if (isOp(token, '^')) {
      next();
      enter(token);
      const exponent = parseUnary();
      depth--;
      return { type: 'binary', op: '^', left: base, right: exponent };
    }
    return base;
  }

  function parseCall(name) {
    const open = next(); // '('
    enter(open);
    const args = [];
    if (peek().type !== 'rparen') {
      args.push(parseExpr());
      while (peek().type === 'comma') {
        next();
        args.push(parseExpr());
      }
    }
    const close = peek();
    if (close.type !== 'rparen') {
      throw new ParseError(`expected ')' but found ${describe(close)}`, close.pos);
    }
    next();
    depth--;
    return { type: 'call', name, args };
  }

  function parsePrimary() {
    const token = next();
    switch (token.type) {
      case 'number':
        return { type: 'num', value: token.value };
      case 'ident':
        return peek().type === 'lparen' ? parseCall(token.value) : { type: 'var', name: token.value };
      case 'lparen': {
        enter(token);
        const inner = parseExpr();
        const close = peek();
        if (close.type !== 'rparen') {
          throw new ParseError(`expected ')' but found ${describe(close)}`, close.pos);
        }
        next();
        depth--;
        return inner;
      }
      default:
        throw new ParseError(`unexpected ${describe(token)}`, token.pos);
    }
  }

  const ast = isDefinition() ? parseDefinition() : parseExpr();
  const rest = peek();
  if (rest.type !== 'eof') {
    if (rest.type === 'eq' && ast.type === 'call') {
      throw new ParseError('invalid function definition: parameters must be plain identifiers', rest.pos);
    }
    throw new ParseError(`unexpected ${describe(rest)}`, rest.pos);
  }
  return ast;
}

// Avoid leaking -0 to callers.
const clean = (n) => (n === 0 ? 0 : n);

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

const BUILTINS = new Map([
  ['sin', { minArgs: 1, maxArgs: 1, fn: Math.sin }],
  ['cos', { minArgs: 1, maxArgs: 1, fn: Math.cos }],
  ['sqrt', { minArgs: 1, maxArgs: 1, fn: Math.sqrt }],
  ['min', { minArgs: 1, maxArgs: Infinity, fn: Math.min }],
  ['max', { minArgs: 1, maxArgs: Infinity, fn: Math.max }],
]);

export const BUILTIN_FUNCTIONS = Object.freeze([...BUILTINS.keys()]);

function callBuiltin(name, builtin, args) {
  const { minArgs, maxArgs, fn } = builtin;
  if (args.length < minArgs || args.length > maxArgs) {
    const expected = minArgs === maxArgs ? plural(minArgs, 'argument') : `at least ${plural(minArgs, 'argument')}`;
    throw new EvaluationError(`${name} expects ${expected} but got ${args.length}`);
  }
  const result = fn(...args);
  if (Number.isNaN(result)) {
    throw new EvaluationError(`${name}(${args.join(', ')}) is not a real number`);
  }
  return clean(result);
}

function callUser(name, fn, args, ctx) {
  if (args.length !== fn.params.length) {
    throw new EvaluationError(`${name} expects ${plural(fn.params.length, 'argument')} but got ${args.length}`);
  }
  if (ctx.depth >= MAX_CALL_DEPTH) {
    throw new EvaluationError(`maximum call depth exceeded in '${name}'`);
  }
  // Parameters shadow global variables; everything else stays visible.
  const scope = Object.fromEntries([...Object.entries(ctx.vars), ...fn.params.map((p, i) => [p, args[i]])]);
  return run(fn.body, { ...ctx, vars: scope, depth: ctx.depth + 1 });
}

function run(node, ctx) {
  switch (node?.type) {
    case 'num':
      return node.value;
    case 'var': {
      if (!Object.hasOwn(ctx.vars, node.name)) {
        throw new EvaluationError(`undefined variable '${node.name}'`);
      }
      const value = ctx.vars[node.name];
      if (typeof value !== 'number' || Number.isNaN(value)) {
        throw new EvaluationError(`variable '${node.name}' is not a number`);
      }
      return value;
    }
    case 'unary': {
      const arg = run(node.arg, ctx);
      return node.op === '-' ? clean(0 - arg) : arg;
    }
    case 'binary': {
      const left = run(node.left, ctx);
      const right = run(node.right, ctx);
      switch (node.op) {
        case '+':
          return clean(left + right);
        case '-':
          return clean(left - right);
        case '*':
          return clean(left * right);
        case '/':
          if (right === 0) throw new EvaluationError('division by zero');
          return clean(left / right);
        case '^': {
          const result = left ** right;
          if (Number.isNaN(result)) {
            throw new EvaluationError(`${left} ^ ${right} is not a real number`);
          }
          return clean(result);
        }
        default:
          throw new TypeError(`unknown operator '${node.op}'`);
      }
    }
    case 'call': {
      const user = ctx.functions.get(node.name);
      const builtin = user ? undefined : BUILTINS.get(node.name);
      if (!user && !builtin) {
        throw new EvaluationError(`undefined function '${node.name}'`);
      }
      const args = node.args.map((arg) => run(arg, ctx));
      return user ? callUser(node.name, user, args, ctx) : callBuiltin(node.name, builtin, args);
    }
    default:
      throw new TypeError('invalid AST node');
  }
}

// Evaluates an expression and returns a number. Evaluating a definition registers the
// function in `functions` and returns undefined.
export function evaluate(node, vars = {}, functions = new Map()) {
  if (vars === null || typeof vars !== 'object') {
    throw new TypeError('variables must be an object');
  }
  if (!(functions instanceof Map)) {
    throw new TypeError('functions must be a Map');
  }
  if (node?.type === 'def') {
    if (BUILTINS.has(node.name)) {
      throw new EvaluationError(`cannot redefine built-in function '${node.name}'`);
    }
    functions.set(node.name, { params: node.params, body: node.body });
    return undefined;
  }
  return run(node, { vars, functions, depth: 0 });
}

export function calculate(src, vars = {}, functions = new Map()) {
  return evaluate(parse(src), vars, functions);
}
