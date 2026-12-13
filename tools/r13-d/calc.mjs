// Small expression calculator: tokenizer, recursive-descent parser, evaluator.
//
// Grammar (lowest to highest precedence):
//   stmt    := definition | expr
//   definition := identifier "(" [identifier ("," identifier)*] ")" "=" expr
//   expr    := term (("+" | "-") term)*
//   term    := unary (("*" | "/") unary)*
//   unary   := "-" unary | power
//   power   := primary ("^" unary)?        right-associative; -2^2 is -(2^2)
//   primary := number | call | identifier | "(" expr ")"
//   call    := identifier "(" [expr ("," expr)*] ")"
//
// Built-in functions: sin(x), cos(x), sqrt(x), min(a, ...), max(a, ...).
// User-defined functions are declared with `f(x, y) = x*y` and are looked up by
// name when called, so they may refer to global variables and to other functions
// defined later.

export class CalcError extends Error {
  constructor(message, pos = null) {
    super(pos === null ? message : `${message} at position ${pos}`);
    this.name = "CalcError";
    this.pos = pos;
  }
}

const OPERATORS = new Set(["+", "-", "*", "/", "^"]);

const isDigit = (c) => c >= "0" && c <= "9";
const isIdentStart = (c) => (c >= "a" && c <= "z") || (c >= "A" && c <= "Z") || c === "_";
const isIdentPart = (c) => isIdentStart(c) || isDigit(c);

// Returns tokens:
//   { type: "num" | "ident" | "op" | "lparen" | "rparen" | "comma" | "assign" | "end", value, pos }.
// The final token is always "end".
export function tokenize(src) {
  if (typeof src !== "string") {
    throw new TypeError("expected an expression string");
  }
  const tokens = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === " " || c === "\t" || c === "\n" || c === "\r") {
      i++;
    } else if (isDigit(c) || (c === "." && isDigit(src[i + 1] ?? ""))) {
      const start = i;
      while (isDigit(src[i] ?? "")) i++;
      if (src[i] === ".") {
        i++;
        while (isDigit(src[i] ?? "")) i++;
      }
      if (src[i] === "e" || src[i] === "E") {
        let j = i + 1;
        if (src[j] === "+" || src[j] === "-") j++;
        if (isDigit(src[j] ?? "")) {
          while (isDigit(src[j] ?? "")) j++;
          i = j;
        }
      }
      if (src[i] === "." || isIdentStart(src[i] ?? "")) {
        throw new CalcError(`Malformed number "${src.slice(start, i + 1)}"`, start);
      }
      tokens.push({ type: "num", value: Number(src.slice(start, i)), pos: start });
    } else if (isIdentStart(c)) {
      const start = i;
      while (isIdentPart(src[i] ?? "")) i++;
      tokens.push({ type: "ident", value: src.slice(start, i), pos: start });
    } else if (OPERATORS.has(c)) {
      tokens.push({ type: "op", value: c, pos: i });
      i++;
    } else if (c === "(") {
      tokens.push({ type: "lparen", value: c, pos: i });
      i++;
    } else if (c === ")") {
      tokens.push({ type: "rparen", value: c, pos: i });
      i++;
    } else if (c === ",") {
      tokens.push({ type: "comma", value: c, pos: i });
      i++;
    } else if (c === "=") {
      tokens.push({ type: "assign", value: c, pos: i });
      i++;
    } else {
      throw new CalcError(`Unexpected character "${c}"`, i);
    }
  }
  tokens.push({ type: "end", value: null, pos: src.length });
  return tokens;
}

// Parses a string (or a token array from tokenize) into an AST:
//   { type: "num", value } | { type: "var", name }
//   { type: "neg", operand } | { type: "bin", op, left, right }
//   { type: "call", name, args }
//   { type: "def", name, params, body }          (only as the whole statement)
export function parse(input) {
  const tokens = typeof input === "string" ? tokenize(input) : input;
  if (!Array.isArray(tokens) || tokens.length === 0 || tokens.at(-1).type !== "end") {
    throw new TypeError("expected a string or a token array from tokenize()");
  }
  let p = 0;
  const peek = () => tokens[p];
  const next = () => tokens[p++];
  const isOp = (t, ...ops) => t.type === "op" && ops.includes(t.value);

  function describe(t) {
    return t.type === "end" ? "end of input" : `"${t.value}"`;
  }

  function expr() {
    let left = term();
    while (isOp(peek(), "+", "-")) {
      const op = next().value;
      left = { type: "bin", op, left, right: term() };
    }
    return left;
  }

  function term() {
    let left = unary();
    while (isOp(peek(), "*", "/")) {
      const op = next().value;
      left = { type: "bin", op, left, right: unary() };
    }
    return left;
  }

  function unary() {
    if (isOp(peek(), "-")) {
      next();
      return { type: "neg", operand: unary() };
    }
    return power();
  }

  function power() {
    const base = primary();
    if (isOp(peek(), "^")) {
      next();
      return { type: "bin", op: "^", left: base, right: unary() };
    }
    return base;
  }

  function primary() {
    const t = next();
    if (t.type === "num") return { type: "num", value: t.value };
    if (t.type === "ident") {
      if (peek().type !== "lparen") return { type: "var", name: t.value };
      next();
      const args = [];
      if (peek().type !== "rparen") {
        for (;;) {
          args.push(expr());
          if (peek().type !== "comma") break;
          next();
        }
      }
      const close = next();
      if (close.type !== "rparen") {
        throw new CalcError(`Expected "," or ")" but found ${describe(close)}`, close.pos);
      }
      return { type: "call", name: t.value, args };
    }
    if (t.type === "lparen") {
      const inner = expr();
      const close = next();
      if (close.type !== "rparen") {
        throw new CalcError(`Expected ")" but found ${describe(close)}`, close.pos);
      }
      return inner;
    }
    throw new CalcError(`Unexpected ${describe(t)}`, t.pos);
  }

  // `name(params) = body`: the first ")" followed by "=" marks a definition.
  function definition() {
    if (tokens[0].type !== "ident" || tokens[1]?.type !== "lparen") return null;
    let close = 2;
    while (tokens[close].type !== "rparen" && tokens[close].type !== "end") close++;
    if (tokens[close].type !== "rparen" || tokens[close + 1].type !== "assign") return null;

    const name = tokens[0].value;
    const params = [];
    for (let i = 2; i < close; i++) {
      const t = tokens[i];
      const expectParam = i === 2 || tokens[i - 1].type === "comma";
      if (expectParam && t.type === "ident") {
        if (params.includes(t.value)) {
          throw new CalcError(`Duplicate parameter "${t.value}"`, t.pos);
        }
        params.push(t.value);
      } else if (!(t.type === "comma" && !expectParam)) {
        throw new CalcError(`Invalid parameter list for "${name}"`, t.pos);
      }
    }
    if (close > 2 && tokens[close - 1].type === "comma") {
      throw new CalcError(`Invalid parameter list for "${name}"`, tokens[close - 1].pos);
    }
    p = close + 2;
    return { type: "def", name, params, body: expr() };
  }

  const ast = definition() ?? expr();
  const rest = peek();
  if (rest.type !== "end") {
    throw new CalcError(`Unexpected ${describe(rest)}`, rest.pos);
  }
  return ast;
}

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

export function calc(src, vars = {}, funcs = {}) {
  return evaluate(parse(src), vars, funcs);
}

// Keeps variables and user-defined functions between calls to run().
export class Calculator {
  constructor({ vars = {}, funcs = {} } = {}) {
    this.vars = { ...vars };
    this.funcs = { ...funcs };
  }

  run(src) {
    return calc(src, this.vars, this.funcs);
  }
}
