// Small expression calculator: tokenizer -> recursive-descent parser -> evaluator.
//
// Grammar (lowest to highest precedence):
//   statement := definition | expr
//   definition:= IDENT '(' [IDENT (',' IDENT)*] ')' '=' expr
//   expr    := term (('+' | '-') term)*
//   term    := unary (('*' | '/') unary)*
//   unary   := ('-' | '+') unary | power
//   power   := primary ('^' unary)?        // right-associative; -2^2 === -4
//   primary := NUMBER | IDENT | IDENT '(' [expr (',' expr)*] ')' | '(' expr ')'
//
// Built-in functions: sin, cos, sqrt (one argument) and min, max (one or more).
// User-defined functions live in a Map<name, { params, body }>; their bodies
// may use their parameters (which shadow variables), global variables, other
// functions and themselves.

export class CalcSyntaxError extends Error {
  constructor(message, pos) {
    super(pos === undefined ? message : `${message} at position ${pos}`);
    this.name = 'CalcSyntaxError';
    this.pos = pos;
  }
}

export class CalcEvalError extends Error {
  constructor(message) {
    super(message);
    this.name = 'CalcEvalError';
  }
}

const MAX_DEPTH = 200;
const NUMBER_RE = /(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y;
const IDENT_RE = /[A-Za-z_][A-Za-z0-9_]*/y;
const OPERATORS = '+-*/^';

// Token: { type: 'number' | 'ident' | 'op' | 'lparen' | 'rparen' | 'comma' | 'eq' | 'eof', value, pos }
export function tokenize(source) {
  if (typeof source !== 'string') {
    throw new TypeError('source must be a string');
  }
  const tokens = [];
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    if (/\s/.test(ch)) {
      i++;
    } else if (/[0-9.]/.test(ch)) {
      NUMBER_RE.lastIndex = i;
      const m = NUMBER_RE.exec(source);
      if (!m) throw new CalcSyntaxError(`Invalid number "."`, i);
      tokens.push({ type: 'number', value: Number(m[0]), pos: i });
      i += m[0].length;
    } else if (/[A-Za-z_]/.test(ch)) {
      IDENT_RE.lastIndex = i;
      const m = IDENT_RE.exec(source);
      tokens.push({ type: 'ident', value: m[0], pos: i });
      i += m[0].length;
    } else if (OPERATORS.includes(ch)) {
      tokens.push({ type: 'op', value: ch, pos: i });
      i++;
    } else if (ch === '(') {
      tokens.push({ type: 'lparen', value: ch, pos: i });
      i++;
    } else if (ch === ')') {
      tokens.push({ type: 'rparen', value: ch, pos: i });
      i++;
    } else if (ch === ',') {
      tokens.push({ type: 'comma', value: ch, pos: i });
      i++;
    } else if (ch === '=') {
      tokens.push({ type: 'eq', value: ch, pos: i });
      i++;
    } else {
      throw new CalcSyntaxError(`Unexpected character "${ch}"`, i);
    }
  }
  tokens.push({ type: 'eof', value: '', pos: source.length });
  return tokens;
}

// AST nodes:
//   { type: 'num', value } | { type: 'var', name }
//   { type: 'unary', op, operand } | { type: 'binary', op, left, right }
//   { type: 'call', name, args } | { type: 'def', name, params, body }
export function parse(input) {
  const tokens = typeof input === 'string' ? tokenize(input) : input;
  if (!Array.isArray(tokens) || tokens.length === 0 || tokens.at(-1).type !== 'eof') {
    throw new TypeError('parse expects a source string or a token array ending in eof');
  }
  let p = 0;
  let depth = 0;

  const peek = () => tokens[p];
  const next = () => tokens[p++];
  const isOp = (t, ...ops) => t.type === 'op' && ops.includes(t.value);
  const describe = (t) => (t.type === 'eof' ? 'end of input' : `"${t.value}"`);

  function enter() {
    if (++depth > MAX_DEPTH) {
      throw new CalcSyntaxError('Expression is nested too deeply', peek().pos);
    }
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
    if (isOp(peek(), '-', '+')) {
      enter();
      const op = next().value;
      const operand = parseUnary();
      depth--;
      return { type: 'unary', op, operand };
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

  function parsePrimary() {
    const t = next();
    if (t.type === 'number') return { type: 'num', value: t.value };
    if (t.type === 'ident') {
      if (peek().type !== 'lparen') return { type: 'var', name: t.value };
      next();
      enter();
      const args = [];
      if (peek().type === 'rparen') {
        next();
      } else {
        for (;;) {
          args.push(parseExpr());
          const sep = next();
          if (sep.type === 'rparen') break;
          if (sep.type !== 'comma') {
            throw new CalcSyntaxError(`Expected "," or ")" but found ${describe(sep)}`, sep.pos);
          }
        }
      }
      depth--;
      return { type: 'call', name: t.value, args };
    }
    if (t.type === 'lparen') {
      enter();
      const inner = parseExpr();
      const close = next();
      if (close.type !== 'rparen') {
        throw new CalcSyntaxError(`Expected ")" but found ${describe(close)}`, close.pos);
      }
      depth--;
      return inner;
    }
    throw new CalcSyntaxError(`Unexpected ${describe(t)}`, t.pos);
  }

  function parseDefinition() {
    const name = next().value;
    next(); // '('
    const params = [];
    if (peek().type === 'rparen') {
      next();
    } else {
      for (;;) {
        const param = next();
        if (param.type !== 'ident') {
          throw new CalcSyntaxError(`Expected a parameter name but found ${describe(param)}`, param.pos);
        }
        if (params.includes(param.value)) {
          throw new CalcSyntaxError(`Duplicate parameter "${param.value}"`, param.pos);
        }
        params.push(param.value);
        const sep = next();
        if (sep.type === 'rparen') break;
        if (sep.type !== 'comma') {
          throw new CalcSyntaxError(`Expected "," or ")" but found ${describe(sep)}`, sep.pos);
        }
      }
    }
    const eq = next();
    if (eq.type !== 'eq') {
      throw new CalcSyntaxError(`Expected "=" but found ${describe(eq)}`, eq.pos);
    }
    return { type: 'def', name, params, body: parseExpr() };
  }

  // A statement is a definition when it looks like `name(` and contains an `=`.
  const isDefinition =
    tokens[0].type === 'ident' && tokens[1]?.type === 'lparen' && tokens.some((t) => t.type === 'eq');
  const ast = isDefinition ? parseDefinition() : parseExpr();
  const rest = peek();
  if (rest.type !== 'eof') {
    throw new CalcSyntaxError(`Unexpected ${describe(rest)}`, rest.pos);
  }
  return ast;
}

function checkFinite(n, what) {
  if (!Number.isFinite(n)) {
    throw new CalcEvalError(`${what} is not a finite number`);
  }
  return n;
}

const MAX_CALL_DEPTH = 100;

// Built-in functions: [minimum arity, maximum arity, implementation].
export const BUILTINS = new Map([
  ['sin', [1, 1, Math.sin]],
  ['cos', [1, 1, Math.cos]],
  ['sqrt', [1, 1, Math.sqrt]],
  ['min', [1, Infinity, Math.min]],
  ['max', [1, Infinity, Math.max]],
]);

const plural = (n) => `${n} argument${n === 1 ? '' : 's'}`;

// Evaluates an AST. `vars` maps variable names to finite numbers; `functions` is a
// Map<name, { params, body }> of user-defined functions. A definition node adds
// to `functions` and evaluates to undefined.
export function evaluate(ast, vars = {}, functions = new Map()) {
  if (vars === null || typeof vars !== 'object') {
    throw new TypeError('vars must be an object');
  }
  if (!(functions instanceof Map)) {
    throw new TypeError('functions must be a Map');
  }
  let callDepth = 0;

  const call = (node, locals) => {
    const args = node.args.map((a) => run(a, locals));
    const builtin = BUILTINS.get(node.name);
    if (builtin) {
      const [min, max, fn] = builtin;
      if (args.length < min || args.length > max) {
        const expected = min === max ? plural(min) : `at least ${plural(min)}`;
        throw new CalcEvalError(`Function "${node.name}" expects ${expected} but got ${args.length}`);
      }
      return checkFinite(fn(...args), `Result of ${node.name}()`);
    }
    const user = functions.get(node.name);
    if (!user) {
      throw new CalcEvalError(`Undefined function "${node.name}"`);
    }
    if (args.length !== user.params.length) {
      throw new CalcEvalError(
        `Function "${node.name}" expects ${plural(user.params.length)} but got ${args.length}`,
      );
    }
    if (++callDepth > MAX_CALL_DEPTH) {
      throw new CalcEvalError('Maximum call depth exceeded');
    }
    try {
      return run(user.body, new Map(user.params.map((p, i) => [p, args[i]])));
    } finally {
      callDepth--;
    }
  };

  const run = (node, locals = null) => {
    switch (node?.type) {
      case 'num':
        return node.value;
      case 'var': {
        if (locals?.has(node.name)) return locals.get(node.name);
        if (!Object.hasOwn(vars, node.name)) {
          throw new CalcEvalError(`Undefined variable "${node.name}"`);
        }
        const v = vars[node.name];
        if (typeof v !== 'number' || !Number.isFinite(v)) {
          throw new CalcEvalError(`Variable "${node.name}" is not a finite number`);
        }
        return v;
      }
      case 'call':
        return call(node, locals);
      case 'def':
        if (BUILTINS.has(node.name)) {
          throw new CalcEvalError(`Cannot redefine built-in function "${node.name}"`);
        }
        functions.set(node.name, { params: node.params, body: node.body });
        return undefined;
      case 'unary': {
        const v = run(node.operand, locals);
        return node.op === '-' ? -v : v;
      }
      case 'binary': {
        const l = run(node.left, locals);
        const r = run(node.right, locals);
        switch (node.op) {
          case '+': return checkFinite(l + r, 'Result of addition');
          case '-': return checkFinite(l - r, 'Result of subtraction');
          case '*': return checkFinite(l * r, 'Result of multiplication');
          case '/':
            if (r === 0) throw new CalcEvalError('Division by zero');
            return checkFinite(l / r, 'Result of division');
          case '^': return checkFinite(l ** r, `Result of ${l} ^ ${r}`);
          default: throw new CalcEvalError(`Unknown operator "${node.op}"`);
        }
      }
      default:
        throw new CalcEvalError('Invalid AST node');
    }
  };
  const result = run(ast);
  return Object.is(result, -0) ? 0 : result;
}

export function calculate(source, vars = {}, functions = new Map()) {
  return evaluate(parse(source), vars, functions);
}

// A calculator that remembers user-defined functions between calls.
// `run('f(x) = x*2')` defines f and returns undefined; `run('f(4)')` returns 8.
export function createCalculator(initialVars = {}) {
  const vars = { ...initialVars };
  const functions = new Map();
  return { vars, functions, run: (source) => calculate(source, vars, functions) };
}
