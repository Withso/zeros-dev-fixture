import { test } from "node:test";
import assert from "node:assert/strict";
import { parse, calc } from "./calc.mjs";

// Renders an AST fully parenthesized so grouping is visible: "1+2*3" -> "(1+(2*3))".
function show(node) {
  switch (node.type) {
    case "num":
      return String(node.value);
    case "var":
      return node.name;
    case "neg":
      return `(-${show(node.operand)})`;
    case "bin":
      return `(${show(node.left)}${node.op}${show(node.right)})`;
    case "call":
      return `${node.name}(${node.args.map(show).join(",")})`;
    default:
      throw new Error(`unexpected node ${node.type}`);
  }
}

// Asserts how `src` groups and what it evaluates to.
function check(src, grouping, value, vars = {}) {
  assert.equal(show(parse(src)), grouping, `grouping of ${src}`);
  assert.equal(calc(src, vars), value, `value of ${src}`);
}

test("multiplication binds tighter than addition", () => {
  check("1+2*3", "(1+(2*3))", 7);
  check("2*3+1", "((2*3)+1)", 7);
});

test("division binds tighter than subtraction", () => {
  check("10-6/2", "(10-(6/2))", 7);
  check("6/2-10", "((6/2)-10)", -7);
});

test("all five levels together", () => {
  check("1+2*-3^2", "(1+(2*(-(3^2))))", -17);
  check("a-b/c^d", "(a-(b/(c^d)))", 7, { a: 10, b: 12, c: 2, d: 2 });
});

test("addition and subtraction are left-associative in the tree", () => {
  assert.equal(show(parse("1-2-3")), "((1-2)-3)");
  assert.equal(show(parse("1+2+3")), "((1+2)+3)");
  assert.equal(show(parse("1+2-3+4")), "(((1+2)-3)+4)");
});

test("subtraction chains evaluate left to right", () => {
  assert.equal(calc("10-3-2"), 5); // right-associative would give 9
  assert.equal(calc("100-50-25-5"), 20);
});

test("mixed + and - at one level keep their order", () => {
  check("1-2+3", "((1-2)+3)", 2); // right-associative would give -4
  check("10-4+2", "((10-4)+2)", 8);
});

test("multiplication and division are left-associative", () => {
  check("8/4/2", "((8/4)/2)", 1); // right-associative would give 4
  check("8/4*2", "((8/4)*2)", 4);
  check("2*8/4", "((2*8)/4)", 4);
});

test("a longer * and / chain groups from the left", () => {
  check("2*3/4*5", "(((2*3)/4)*5)", 7.5);
  check("100/10/5/2", "(((100/10)/5)/2)", 1);
});

test("exponent is right-associative", () => {
  check("2^3^2", "(2^(3^2))", 512); // left-associative would give 64
  check("2^2^3", "(2^(2^3))", 256);
});

test("a longer exponent chain groups from the right", () => {
  check("2^2^2^2", "(2^(2^(2^2)))", 65536);
  check("2^1^5", "(2^(1^5))", 2);
});

test("exponent binds tighter than * and /", () => {
  check("2*3^2", "(2*(3^2))", 18);
  check("3^2*2", "((3^2)*2)", 18);
  check("8/2^2", "(8/(2^2))", 2);
  check("2^3/4", "((2^3)/4)", 2);
});

test("exponent binds tighter than + and -", () => {
  check("1+2^3", "(1+(2^3))", 9);
  check("1-2^2", "(1-(2^2))", -3);
  check("2^2-1", "((2^2)-1)", 3);
});

test("unary minus binds looser than exponent", () => {
  check("-2^2", "(-(2^2))", -4);
  check("-2^3", "(-(2^3))", -8);
  check("(-2)^2", "((-2)^2)", 4);
});

test("unary minus binds tighter than * and /", () => {
  check("-2*3", "((-2)*3)", -6);
  check("2*-3", "(2*(-3))", -6);
  check("-6/-3", "((-6)/(-3))", 2);
});

test("unary minus binds tighter than + and -", () => {
  check("-1+2", "((-1)+2)", 1);
  check("1--2", "(1-(-2))", 3);
  check("1+-2", "(1+(-2))", -1);
});

test("stacked unary minus", () => {
  check("--2", "(-(-2))", 2);
  check("---2", "(-(-(-2)))", -2);
  check("--2^2", "(-(-(2^2)))", 4);
});

test("a unary minus is allowed inside an exponent and extends over a power", () => {
  check("2^-2", "(2^(-2))", 0.25);
  check("2^-2^2", "(2^(-(2^2)))", 0.0625);
  check("2^--2", "(2^(-(-2)))", 4);
});

test("parentheses override precedence", () => {
  check("(1+2)*3", "((1+2)*3)", 9);
  check("2*(3+4)", "(2*(3+4))", 14);
  check("(1+2)^2", "((1+2)^2)", 9);
  check("-(1+2)^2", "(-((1+2)^2))", -9);
});

test("parentheses override associativity", () => {
  check("1-(2-3)", "(1-(2-3))", 2);
  check("8/(4/2)", "(8/(4/2))", 4);
  check("(2^3)^2", "((2^3)^2)", 64);
  check("2^(3^2)", "(2^(3^2))", 512);
});

test("function calls and variables are primaries that follow the same rules", () => {
  check("2*max(1,2)^2", "(2*(max(1,2)^2))", 8);
  check("-sqrt(4)^2", "(-(sqrt(4)^2))", -4);
  check("min(2,3)+x*y", "(min(2,3)+(x*y))", 14, { x: 3, y: 4 });
  check("x^y^z", "(x^(y^z))", 512, { x: 2, y: 3, z: 2 });
});
