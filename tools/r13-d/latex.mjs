// LaTeX output: turns an AST (or source text) into LaTeX math.
//
//   toLatex("(-b + sqrt(b^2 - 4*a*c))/(2*a)")
//   // \frac{-b + \sqrt{b^{2} - 4a c}}{2a}
//
// Division becomes \frac, powers use braces, sqrt and exp become \sqrt{...} and e^{...},
// abs, floor and ceil become |x|, \lfloor x \rfloor and \lceil x \rceil, fact(n) becomes n! and
// choose(n, k) becomes \binom{n}{k}, sin, cos, ln, min, max and gcd become the matching
// LaTeX operators (round, sign, mod and lcm use \operatorname), and Greek names
// (pi, alpha, Gamma, ...) become Greek letters. A product is written without a sign
// when that is unambiguous (2x, x y) and with \cdot when the right factor starts with
// a digit (2 \cdot 3). Parentheses appear only where the tree needs them, and the
// result never contains a raw *, / or ^.

import { parse } from "./parser.mjs";

const GREEK = new Set(
  (
    "alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi pi rho sigma tau upsilon phi chi psi omega " +
    "Gamma Delta Theta Lambda Xi Pi Sigma Upsilon Phi Psi Omega"
  ).split(" "),
);
const OPERATOR_NAMES = new Set(["sin", "cos", "ln", "min", "max", "gcd"]);
const NAMED_OPERATORS = new Set(["sign", "round", "mod", "lcm"]); // \operatorname{...}

const paren = (s) => `\\left(${s}\\right)`;
const escapeUnderscore = (s) => s.replaceAll("_", "\\_");

function variableName(name) {
  if (GREEK.has(name)) return `\\${name}`;
  const sub = /^([A-Za-z])_(.+)$/.exec(name);
  if (sub) return `${sub[1]}_{${escapeUnderscore(sub[2])}}`;
  return name.length === 1 ? name : `\\mathrm{${escapeUnderscore(name)}}`;
}

const isSum = (node) => node.type === "bin" && (node.op === "+" || node.op === "-");
const isNegativeNumber = (node) => node.type === "num" && (node.value < 0 || Object.is(node.value, -0));
const isNegative = (node) => node.type === "neg" || isNegativeNumber(node);

function numberText(node) {
  let text;
  if (typeof node.text === "string") {
    text = node.text;
  } else {
    if (typeof node.value !== "number" || !Number.isFinite(node.value)) {
      throw new TypeError("cannot format a number that is not finite");
    }
    text = String(Math.abs(node.value));
  }
  const tidy = (m) => m.replace(/^\./, "0.").replace(/\.$/, "");
  const sci = /^([\d.]+)[eE]([+-]?\d+)$/.exec(text);
  return sci ? `${tidy(sci[1])} \\times 10^{${Number(sci[2])}}` : tidy(text);
}

function render(node) {
  if (node === null || typeof node !== "object") {
    throw new TypeError("expected an AST node from parse()");
  }
  switch (node.type) {
    case "num":
      return isNegativeNumber(node) ? `-${numberText(node)}` : numberText(node);
    case "var":
      return variableName(node.name);
    case "neg": {
      const operand = render(node.operand);
      return `-${isSum(node.operand) || isNegative(node.operand) ? paren(operand) : operand}`;
    }
    case "bin":
      return renderBinary(node);
    case "call":
      return renderCall(node);
    case "def":
      return `${variableName(node.name)}${paren(node.params.map(variableName).join(", "))} = ${render(node.body)}`;
    default:
      throw new TypeError("expected an AST node from parse()");
  }
}

function renderBinary({ op, left, right }) {
  switch (op) {
    case "+":
    case "-": {
      const r = render(right);
      return `${render(left)} ${op} ${isSum(right) || isNegative(right) ? paren(r) : r}`;
    }
    case "*": {
      const l = render(left);
      const r = render(right);
      const lhs = isSum(left) ? paren(l) : l;
      const rhs = isSum(right) || (right.type === "bin" && right.op === "*") || isNegative(right) ? paren(r) : r;
      if (/^[0-9.]/.test(rhs)) return `${lhs} \\cdot ${rhs}`;
      return /[0-9]$/.test(lhs) ? `${lhs}${rhs}` : `${lhs} ${rhs}`;
    }
    case "/":
      return `\\frac{${render(left)}}{${render(right)}}`;
    case "^": {
      const base = render(left);
      const needsParens =
        left.type === "bin" || isNegative(left) || (left.type === "call" && ["exp", "fact"].includes(left.name) && left.args.length === 1);
      return `${needsParens ? paren(base) : base}^{${render(right)}}`;
    }
  }
  throw new TypeError(`unknown operator "${op}"`);
}

function renderCall({ name, args }) {
  const rendered = args.map(render);
  if (args.length === 1) {
    const [arg] = rendered;
    switch (name) {
      case "sqrt":
        return `\\sqrt{${arg}}`;
      case "exp":
        return `e^{${arg}}`;
      case "abs":
        return `\\left|${arg}\\right|`;
      case "floor":
        return `\\left\\lfloor ${arg}\\right\\rfloor`;
      case "ceil":
        return `\\left\\lceil ${arg}\\right\\rceil`;
      case "fact": {
        const simple = (args[0].type === "num" && !isNegativeNumber(args[0])) || args[0].type === "var";
        return simple ? `${arg}!` : `${paren(arg)}!`;
      }
    }
  }
  if (name === "choose" && args.length === 2) return `\\binom{${rendered[0]}}{${rendered[1]}}`;
  const head = OPERATOR_NAMES.has(name)
    ? `\\${name}`
    : NAMED_OPERATORS.has(name)
      ? `\\operatorname{${name}}`
      : variableName(name);
  return `${head}${paren(rendered.join(", "))}`;
}

// Returns LaTeX for an AST or source text. Option `wrap`: "inline" gives $...$, "display" gives \[ ... \].
export function toLatex(input, { wrap } = {}) {
  if (wrap !== undefined && wrap !== "inline" && wrap !== "display") {
    throw new TypeError('expected wrap to be "inline" or "display"');
  }
  const latex = render(typeof input === "string" ? parse(input) : input);
  if (wrap === "inline") return `$${latex}$`;
  if (wrap === "display") return `\\[ ${latex} \\]`;
  return latex;
}
