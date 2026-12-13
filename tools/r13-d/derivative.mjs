// Symbolic differentiation of calculator ASTs.
//
//   format(derivative("x^2*sin(x)", "x"))   // "2*x*sin(x) + x^2*cos(x)"
//
// Supports + - * / ^, unary minus, and sin, cos, sqrt, exp and ln with the chain rule.
// Variables other than the one differentiated against are treated as constants.
// Results are simplified as they are built: 0 and 1 terms and factors disappear,
// numeric parts are folded, and x/x is 1 (assuming x is not zero).

import { CalcError } from "./errors.mjs";
import { parse } from "./parser.mjs";

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

// ---- AST construction helpers that simplify as they go

// Rounds away floating-point noise from folded constants (1.1 - 1 is 0.1, not 0.10000000000000009).
const clean = (n) => Number(n.toPrecision(12));

function num(n) {
  const value = clean(n);
  if (value < 0) return { type: "neg", operand: { type: "num", value: -value } };
  return { type: "num", value: value || 0 };
}

// The value of a node made only of number literals and unary minus, else undefined.
function numeric(node) {
  if (node.type === "num") return node.value;
  if (node.type === "neg") {
    const inner = numeric(node.operand);
    return inner === undefined ? undefined : -inner;
  }
  return undefined;
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function neg(a) {
  if (a.type === "neg") return a.operand;
  if (numeric(a) === 0) return num(0);
  return { type: "neg", operand: a };
}

// For -x, -x*y and -x/y returns x, x*y and x/y; null when the node does not start with a minus.
function withoutLeadingMinus(node) {
  if (node.type === "neg") return node.operand;
  if (node.type === "bin" && (node.op === "*" || node.op === "/") && node.left.type === "neg") {
    return { ...node, left: node.left.operand };
  }
  return null;
}

function add(a, b) {
  const na = numeric(a);
  const nb = numeric(b);
  if (na !== undefined && nb !== undefined) return num(na + nb);
  if (na === 0) return b;
  if (nb === 0) return a;
  const positive = withoutLeadingMinus(b);
  if (positive) return sub(a, positive);
  return { type: "bin", op: "+", left: a, right: b };
}

function sub(a, b) {
  const na = numeric(a);
  const nb = numeric(b);
  if (na !== undefined && nb !== undefined) return num(na - nb);
  if (nb === 0) return a;
  if (na === 0) return neg(b);
  if (same(a, b)) return num(0);
  // (p + q) - p -> q
  if (a.type === "bin" && a.op === "+") {
    if (same(a.left, b)) return a.right;
    if (same(a.right, b)) return a.left;
  }
  if (b.type === "neg") return add(a, b.operand);
  return { type: "bin", op: "-", left: a, right: b };
}

function mul(a, b) {
  const na = numeric(a);
  const nb = numeric(b);
  if (na !== undefined && nb !== undefined) return num(na * nb);
  if (na === 0 || nb === 0) return num(0);
  if (na === 1) return b;
  if (nb === 1) return a;
  if (na === -1) return neg(b);
  if (nb === -1) return neg(a);
  // 3*(2*x) -> 6*x
  if (na !== undefined && b.type === "bin" && b.op === "*" && numeric(b.left) !== undefined) {
    return mul(num(na * numeric(b.left)), b.right);
  }
  // Keep signs out of the way: (-a)*b and a*(-b) become -(a*b), or -2*b for a numeric a.
  if (a.type === "neg" && na === undefined) return neg(mul(a.operand, b));
  if (b.type === "neg" && nb === undefined) {
    return na !== undefined ? mul(num(-na), b.operand) : neg(mul(a, b.operand));
  }
  return { type: "bin", op: "*", left: a, right: b };
}

function div(a, b) {
  const na = numeric(a);
  const nb = numeric(b);
  if (na === 0) return num(0);
  if (nb === 1) return a;
  if (na !== undefined && nb !== undefined && nb !== 0 && Number.isInteger(na / nb)) return num(na / nb);
  if (same(a, b)) return num(1);
  return { type: "bin", op: "/", left: a, right: b };
}

function pow(a, b) {
  const na = numeric(a);
  const nb = numeric(b);
  if (nb === 0 || na === 1) return num(1);
  if (nb === 1) return a;
  // (x^2)^3 -> x^6, valid for integer outer exponents
  if (a.type === "bin" && a.op === "^" && nb !== undefined && Number.isInteger(nb)) {
    const inner = numeric(a.right);
    if (inner !== undefined) return pow(a.left, num(inner * nb));
  }
  if (na !== undefined && nb !== undefined) {
    const value = na ** nb;
    if (Number.isInteger(value) && Math.abs(value) < 1e15) return num(value);
  }
  return { type: "bin", op: "^", left: a, right: b };
}

const call = (name, arg) => ({ type: "call", name, args: [arg] });

// ---- differentiation

function dependsOn(node, variable) {
  switch (node.type) {
    case "var":
      return node.name === variable;
    case "neg":
      return dependsOn(node.operand, variable);
    case "bin":
      return dependsOn(node.left, variable) || dependsOn(node.right, variable);
    case "call":
      return node.args.some((a) => dependsOn(a, variable));
    default:
      return false;
  }
}

// d/dx of f(u) given u and u' (the chain rule), for each supported single-argument function
const CHAIN = {
  sin: (u, du) => mul(du, call("cos", u)),
  cos: (u, du) => mul(du, neg(call("sin", u))),
  exp: (u, du) => mul(du, call("exp", u)),
  ln: (u, du) => div(du, u),
  sqrt: (u, du) => div(du, mul(num(2), call("sqrt", u))),
  abs: (u, du) => mul(du, call("sign", u)), // undefined at 0, like abs itself
};

function derive(node, x) {
  if (node === null || typeof node !== "object") {
    throw new TypeError("expected an AST node from parse()");
  }
  switch (node.type) {
    case "num":
      return num(0);
    case "var":
      return num(node.name === x ? 1 : 0);
    case "neg":
      return neg(derive(node.operand, x));
    case "bin": {
      const { left: l, right: r } = node;
      switch (node.op) {
        case "+":
          return add(derive(l, x), derive(r, x));
        case "-":
          return sub(derive(l, x), derive(r, x));
        case "*":
          return add(mul(derive(l, x), r), mul(l, derive(r, x)));
        case "/":
          if (!dependsOn(r, x)) return div(derive(l, x), r);
          return div(sub(mul(derive(l, x), r), mul(l, derive(r, x))), pow(r, num(2)));
        case "^":
          if (!dependsOn(r, x)) {
            // power rule: v * u^(v-1) * u'
            return mul(mul(r, pow(l, sub(r, num(1)))), derive(l, x));
          }
          if (!dependsOn(l, x)) {
            // a^v: a^v * v' * ln(a)
            return mul(node, mul(derive(r, x), call("ln", l)));
          }
          // u^v: u^v * (v' * ln(u) + v * u' / u)
          return mul(node, add(mul(derive(r, x), call("ln", l)), div(mul(r, derive(l, x)), l)));
      }
      throw new TypeError(`unknown operator "${node.op}"`);
    }
    case "call": {
      if (!node.args.some((a) => dependsOn(a, x))) return num(0);
      if (!Object.hasOwn(CHAIN, node.name)) {
        throw new CalcError(`Cannot differentiate a call to "${node.name}"`);
      }
      if (node.args.length !== 1) {
        throw new CalcError(`${node.name} expects 1 argument but got ${node.args.length}`);
      }
      const [u] = node.args;
      return CHAIN[node.name](u, derive(u, x));
    }
    case "def":
      throw new CalcError("Cannot differentiate a definition");
    default:
      throw new TypeError("expected an AST node from parse()");
  }
}

// Differentiates an AST (or source text) with respect to `variable` and returns a new AST.
// Throws CalcError for min, max, user-defined functions and definitions, TypeError for bad input.
export function derivative(input, variable = "x") {
  if (typeof variable !== "string" || !IDENTIFIER.test(variable)) {
    throw new TypeError("expected a variable name");
  }
  const ast = typeof input === "string" ? parse(input) : input;
  return structuredClone(derive(ast, variable));
}
