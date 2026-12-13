// Pretty-printer: turns an AST (or source text) back into source text with the
// fewest parentheses that still parse to the same tree.
//
//   format(parse("((1+2))*(3)"))   // "(1 + 2)*3"
//   format("2^(3^2)")              // "2^3^2"
//   format("(2^3)^2")              // "(2^3)^2"
//
// Style: spaces around + and -, none around * / ^ or inside calls except after
// commas. Pass { spaces: false } for the compact form ("1+2*3").
//
// The result always parses back to an equal AST: parse(format(ast)) deepEquals ast.

import { parse } from "./parser.mjs";

// How much of the grammar a position accepts without parentheses:
//   EXPR    anything                       (call arguments, definition bodies)
//   TERM    no bare + or -                 (right operand of + and -)
//   UNARY   no bare + - * /                (operands of * / and of unary minus, right of ^)
//   PRIMARY only numbers, names, calls     (left operand of ^)
const EXPR = 1;
const TERM = 2;
const UNARY = 3;
const PRIMARY = 4;

const isNegativeNumber = (node) => node.type === "num" && (node.value < 0 || Object.is(node.value, -0));

// The tightest position a node can appear in without parentheses.
function level(node) {
  switch (node.type) {
    case "bin":
      return node.op === "+" || node.op === "-" ? EXPR : node.op === "*" || node.op === "/" ? TERM : UNARY;
    case "neg":
      return UNARY;
    case "num":
      return isNegativeNumber(node) ? UNARY : PRIMARY;
    case "var":
    case "call":
      return PRIMARY;
    default:
      throw new TypeError("expected an AST node from parse()");
  }
}

function numberText(node) {
  if (typeof node.text === "string") return node.text;
  if (typeof node.value !== "number" || !Number.isFinite(node.value)) {
    throw new TypeError("cannot format a number that is not finite");
  }
  return String(Math.abs(node.value));
}

export function format(input, { spaces = true } = {}) {
  const ast = typeof input === "string" ? parse(input) : input;
  const addSub = spaces ? (op) => ` ${op} ` : (op) => op;
  const comma = spaces ? ", " : ",";

  function fmt(node, required) {
    const text = render(node);
    return level(node) < required ? `(${text})` : text;
  }

  function render(node) {
    if (node === null || typeof node !== "object") {
      throw new TypeError("expected an AST node from parse()");
    }
    switch (node.type) {
      case "num":
        return isNegativeNumber(node) ? `-${numberText(node)}` : numberText(node);
      case "var":
        return node.name;
      case "neg":
        return `-${fmt(node.operand, UNARY)}`;
      case "bin":
        switch (node.op) {
          case "+":
          case "-":
            return fmt(node.left, EXPR) + addSub(node.op) + fmt(node.right, TERM);
          case "*":
          case "/":
            return fmt(node.left, TERM) + node.op + fmt(node.right, UNARY);
          case "^":
            return fmt(node.left, PRIMARY) + "^" + fmt(node.right, UNARY);
        }
        throw new TypeError(`unknown operator "${node.op}"`);
      case "call":
        return `${node.name}(${node.args.map((a) => fmt(a, EXPR)).join(comma)})`;
      case "def":
        return `${node.name}(${node.params.join(comma)})${spaces ? " = " : "="}${fmt(node.body, EXPR)}`;
      default:
        throw new TypeError("expected an AST node from parse()");
    }
  }

  return render(ast);
}
