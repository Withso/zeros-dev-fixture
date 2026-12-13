import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { tokenize, parse, evaluate, calc, Calculator, CalcError, isBuiltin } from "./calc.mjs";

const types = (src) => tokenize(src).map((t) => t.type);
const values = (src) => tokenize(src).map((t) => t.value);

describe("tokenize", () => {
  test("empty string yields only the end token", () => {
    assert.deepEqual(types(""), ["end"]);
    assert.deepEqual(types("   \t\n"), ["end"]);
  });

  test("integers and decimals", () => {
    assert.deepEqual(values("12 3.5 .25 7."), [12, 3.5, 0.25, 7, null]);
    assert.deepEqual(types("12 3.5"), ["num", "num", "end"]);
  });

  test("numbers carry numeric values", () => {
    const [a, b, c] = tokenize("12 3.5 .25");
    assert.deepEqual([a.type, a.value], ["num", 12]);
    assert.deepEqual([b.type, b.value], ["num", 3.5]);
    assert.deepEqual([c.type, c.value], ["num", 0.25]);
  });

  test("scientific notation", () => {
    assert.equal(tokenize("1e3")[0].value, 1000);
    assert.equal(tokenize("2.5E-2")[0].value, 0.025);
    assert.equal(tokenize("1e+2")[0].value, 100);
  });

  test("all operators", () => {
    assert.deepEqual(values("+ - * / ^"), ["+", "-", "*", "/", "^", null]);
    assert.deepEqual(types("+-*/^"), ["op", "op", "op", "op", "op", "end"]);
  });

  test("parentheses", () => {
    assert.deepEqual(types("()"), ["lparen", "rparen", "end"]);
  });

  test("identifiers", () => {
    const toks = tokenize("x _y foo_1 A2");
    assert.deepEqual(
      toks.map((t) => t.type),
      ["ident", "ident", "ident", "ident", "end"],
    );
    assert.deepEqual(toks.slice(0, 4).map((t) => t.value), ["x", "_y", "foo_1", "A2"]);
  });

  test("whitespace is ignored and positions are recorded", () => {
    const toks = tokenize("  1 +  x ");
    assert.deepEqual(toks.map((t) => t.pos), [2, 4, 7, 9]);
  });

  test("mixed expression without spaces", () => {
    assert.deepEqual(types("3*(x-1)^2"), [
      "num", "op", "lparen", "ident", "op", "num", "rparen", "op", "num", "end",
    ]);
  });

  test("exponent marker without digits is a malformed number", () => {
    // Rejected rather than silently read as the number 2 followed by a variable e.
    assert.throws(() => tokenize("2e"), CalcError);
    assert.throws(() => tokenize("2e+"), CalcError);
  });

  test("unexpected character reports its position", () => {
    assert.throws(
      () => tokenize("1 + $"),
      (err) => err instanceof CalcError && err.pos === 4 && /\$/.test(err.message),
    );
  });

  test("malformed numbers throw", () => {
    assert.throws(() => tokenize("1.2.3"), CalcError);
    assert.throws(() => tokenize("3x"), CalcError);
  });

  test("non-string input throws TypeError", () => {
    for (const bad of [undefined, null, 5, {}, ["1"]]) {
      assert.throws(() => tokenize(bad), TypeError);
    }
  });
});

describe("parse", () => {
  test("number literal", () => {
    assert.deepEqual(parse("42"), { type: "num", value: 42 });
  });

  test("variable", () => {
    assert.deepEqual(parse("x"), { type: "var", name: "x" });
  });

  test("binary operation", () => {
    assert.deepEqual(parse("1+2"), {
      type: "bin",
      op: "+",
      left: { type: "num", value: 1 },
      right: { type: "num", value: 2 },
    });
  });

  test("multiplication binds tighter than addition", () => {
    const ast = parse("1+2*3");
    assert.equal(ast.op, "+");
    assert.equal(ast.right.op, "*");
  });

  test("addition and subtraction are left-associative", () => {
    const ast = parse("1-2-3");
    assert.equal(ast.op, "-");
    assert.equal(ast.left.op, "-");
    assert.deepEqual(ast.right, { type: "num", value: 3 });
  });

  test("multiplication and division are left-associative", () => {
    const ast = parse("8/4/2");
    assert.equal(ast.op, "/");
    assert.equal(ast.left.op, "/");
  });

  test("power is right-associative", () => {
    const ast = parse("2^3^2");
    assert.equal(ast.op, "^");
    assert.deepEqual(ast.left, { type: "num", value: 2 });
    assert.equal(ast.right.op, "^");
  });

  test("power binds tighter than multiplication", () => {
    const ast = parse("2*3^2");
    assert.equal(ast.op, "*");
    assert.equal(ast.right.op, "^");
  });

  test("parentheses override precedence", () => {
    const ast = parse("(1+2)*3");
    assert.equal(ast.op, "*");
    assert.equal(ast.left.op, "+");
  });

  test("unary minus", () => {
    assert.deepEqual(parse("-x"), { type: "neg", operand: { type: "var", name: "x" } });
    assert.equal(parse("--1").operand.type, "neg");
  });

  test("unary minus binds looser than power", () => {
    const ast = parse("-2^2");
    assert.equal(ast.type, "neg");
    assert.equal(ast.operand.op, "^");
  });

  test("unary minus is allowed as an exponent", () => {
    const ast = parse("2^-1");
    assert.equal(ast.op, "^");
    assert.equal(ast.right.type, "neg");
  });

  test("accepts a token array from tokenize", () => {
    assert.deepEqual(parse(tokenize("1+2")), parse("1+2"));
  });

  test("rejects invalid token input with TypeError", () => {
    assert.throws(() => parse(42), TypeError);
    assert.throws(() => parse([]), TypeError);
    assert.throws(() => parse([{ type: "num", value: 1, pos: 0 }]), TypeError);
  });

  test("empty expression is an error", () => {
    assert.throws(() => parse(""), CalcError);
    assert.throws(() => parse("   "), CalcError);
  });

  test("missing closing parenthesis", () => {
    assert.throws(() => parse("(1+2"), /Expected "\)"/);
  });

  test("unmatched closing parenthesis", () => {
    assert.throws(() => parse("1+2)"), CalcError);
  });

  test("empty parentheses", () => {
    assert.throws(() => parse("()"), CalcError);
  });

  test("dangling and doubled binary operators", () => {
    assert.throws(() => parse("1+"), CalcError);
    assert.throws(() => parse("*2"), CalcError);
    assert.throws(() => parse("1**2"), CalcError);
    assert.throws(() => parse("1 2"), CalcError);
    assert.throws(() => parse("x y"), CalcError);
  });

  test("parse errors carry a position", () => {
    assert.throws(
      () => parse("1 + * 2"),
      (err) => err instanceof CalcError && err.pos === 4,
    );
    assert.throws(
      () => parse("1 +"),
      (err) => err instanceof CalcError && err.pos === 3 && /end of input/.test(err.message),
    );
  });
});

describe("evaluate", () => {
  test("literals", () => {
    assert.equal(calc("42"), 42);
    assert.equal(calc("3.5"), 3.5);
  });

  test("basic arithmetic", () => {
    assert.equal(calc("1+2"), 3);
    assert.equal(calc("5-8"), -3);
    assert.equal(calc("4*2.5"), 10);
    assert.equal(calc("9/2"), 4.5);
    assert.equal(calc("2^10"), 1024);
  });

  test("operator precedence", () => {
    assert.equal(calc("1+2*3"), 7);
    assert.equal(calc("2*3+1"), 7);
    assert.equal(calc("2*3^2"), 18);
    assert.equal(calc("10-4/2"), 8);
  });

  test("left associativity", () => {
    assert.equal(calc("10-3-2"), 5);
    assert.equal(calc("100/10/5"), 2);
  });

  test("right-associative exponent", () => {
    assert.equal(calc("2^3^2"), 512);
  });

  test("parentheses", () => {
    assert.equal(calc("(1+2)*3"), 9);
    assert.equal(calc("((2))"), 2);
    assert.equal(calc("2*(3+(4-1))"), 12);
    assert.equal(calc("(2+3)^2"), 25);
  });

  test("unary minus", () => {
    assert.equal(calc("-5"), -5);
    assert.equal(calc("--5"), 5);
    assert.equal(calc("3*-2"), -6);
    assert.equal(calc("-(1+2)"), -3);
    assert.equal(calc("4--2"), 6);
  });

  test("unary minus and exponent interplay", () => {
    assert.equal(calc("-2^2"), -4);
    assert.equal(calc("(-2)^2"), 4);
    assert.equal(calc("2^-2"), 0.25);
  });

  test("fractional and negative exponents", () => {
    assert.equal(calc("9^0.5"), 3);
    assert.equal(calc("2^-1"), 0.5);
  });

  test("scientific notation literals", () => {
    assert.equal(calc("1e3+1"), 1001);
  });

  test("variables", () => {
    assert.equal(calc("x", { x: 7 }), 7);
    assert.equal(calc("x*x + y", { x: 3, y: 1 }), 10);
    assert.equal(calc("-x", { x: 2 }), -2);
    assert.equal(calc("2^n", { n: 8 }), 256);
  });

  test("variable names are case-sensitive", () => {
    assert.equal(calc("x+X", { x: 1, X: 10 }), 11);
    assert.throws(() => calc("X", { x: 1 }), CalcError);
  });

  test("undefined variable throws CalcError", () => {
    assert.throws(() => calc("x+1"), /Undefined variable "x"/);
    assert.throws(() => calc("y", { x: 1 }), CalcError);
  });

  test("inherited object properties are not variables", () => {
    assert.throws(() => calc("toString"), CalcError);
    assert.throws(() => calc("constructor"), CalcError);
    assert.throws(() => calc("__proto__"), CalcError);
  });

  test("non-number variable values throw CalcError", () => {
    for (const bad of ["1", null, undefined, NaN, {}, true]) {
      assert.throws(() => calc("x", { x: bad }), CalcError);
    }
  });

  test("division by zero throws CalcError", () => {
    assert.throws(() => calc("1/0"), /Division by zero/);
    assert.throws(() => calc("x/(y-y)", { x: 1, y: 2 }), CalcError);
    assert.throws(() => calc("0/0"), CalcError);
  });

  test("evaluate works on a hand-built AST", () => {
    const ast = {
      type: "bin",
      op: "*",
      left: { type: "num", value: 6 },
      right: { type: "var", name: "k" },
    };
    assert.equal(evaluate(ast, { k: 7 }), 42);
  });

  test("evaluate rejects malformed nodes", () => {
    assert.throws(() => evaluate(null), TypeError);
    assert.throws(() => evaluate({ type: "nope" }), TypeError);
    assert.throws(
      () => evaluate({ type: "bin", op: "%", left: { type: "num", value: 1 }, right: { type: "num", value: 2 } }),
      CalcError,
    );
  });

  test("does not mutate the vars object", () => {
    const vars = { x: 1 };
    calc("x+1", vars);
    assert.deepEqual(vars, { x: 1 });
  });
});

describe("calc", () => {
  test("realistic formulas", () => {
    assert.equal(calc("a*x^2 + b*x + c", { a: 2, b: -3, c: 1, x: 4 }), 21);
    assert.equal(calc("(a+b)/2", { a: 4, b: 10 }), 7);
    assert.equal(calc("  1 +  2 * ( 3 - 1 ) ^ 2  "), 9);
  });

  test("tokenizer errors propagate from calc", () => {
    assert.throws(() => calc("1 # 2"), CalcError);
  });

  test("non-string input throws TypeError", () => {
    assert.throws(() => calc(123), TypeError);
  });

  test("CalcError is an Error with a name", () => {
    const err = new CalcError("boom", 3);
    assert.ok(err instanceof Error);
    assert.equal(err.name, "CalcError");
    assert.equal(err.pos, 3);
    assert.match(err.message, /boom at position 3/);
  });
});

describe("tokenize: comma and assign", () => {
  test("comma and assign tokens", () => {
    assert.deepEqual(types("f(x, y) = 1"), [
      "ident", "lparen", "ident", "comma", "ident", "rparen", "assign", "num", "end",
    ]);
    assert.deepEqual(values(",="), [",", "=", null]);
  });
});

describe("parse: function calls", () => {
  test("call with one argument", () => {
    assert.deepEqual(parse("sin(x)"), {
      type: "call",
      name: "sin",
      args: [{ type: "var", name: "x" }],
    });
  });

  test("call with several arguments and expressions as arguments", () => {
    const ast = parse("max(1, 2+3, -x)");
    assert.equal(ast.type, "call");
    assert.equal(ast.args.length, 3);
    assert.equal(ast.args[1].op, "+");
    assert.equal(ast.args[2].type, "neg");
  });

  test("call with no arguments", () => {
    assert.deepEqual(parse("f()"), { type: "call", name: "f", args: [] });
  });

  test("nested calls", () => {
    const ast = parse("max(min(1, 2), sqrt(4))");
    assert.equal(ast.args[0].name, "min");
    assert.equal(ast.args[1].name, "sqrt");
  });

  test("a call is a primary: it takes part in operators and powers", () => {
    const ast = parse("2*f(3)^2");
    assert.equal(ast.op, "*");
    assert.equal(ast.right.op, "^");
    assert.equal(ast.right.left.type, "call");
  });

  test("an identifier not followed by a parenthesis is still a variable", () => {
    assert.deepEqual(parse("f"), { type: "var", name: "f" });
    assert.equal(parse("f + (1)").left.type, "var");
  });

  test("call syntax errors", () => {
    assert.throws(() => parse("f(1, 2"), /Expected "," or "\)"/);
    assert.throws(() => parse("f(1 2)"), CalcError);
    assert.throws(() => parse("f(1,)"), CalcError);
    assert.throws(() => parse("f(,1)"), CalcError);
    assert.throws(() => parse("f("), CalcError);
  });
});

describe("parse: definitions", () => {
  test("single parameter", () => {
    assert.deepEqual(parse("f(x) = x*2"), {
      type: "def",
      name: "f",
      params: ["x"],
      body: parse("x*2"),
    });
  });

  test("several parameters and no parameters", () => {
    assert.deepEqual(parse("g(a, b, c) = a").params, ["a", "b", "c"]);
    assert.deepEqual(parse("k() = 42").params, []);
  });

  test("the body extends to the end of the input", () => {
    const ast = parse("f(x) = x + 1 - 2");
    assert.equal(ast.body.op, "-");
  });

  test("invalid parameter lists", () => {
    assert.throws(() => parse("f(1) = 2"), /Invalid parameter list/);
    assert.throws(() => parse("f(x,) = 2"), /Invalid parameter list/);
    assert.throws(() => parse("f(,x) = 2"), /Invalid parameter list/);
    assert.throws(() => parse("f(x y) = 2"), /Invalid parameter list/);
    assert.throws(() => parse("f(x+1) = 2"), /Invalid parameter list/);
  });

  test("duplicate parameters", () => {
    assert.throws(() => parse("f(x, x) = 1"), /Duplicate parameter "x"/);
  });

  test("missing or malformed body", () => {
    assert.throws(() => parse("f(x) ="), CalcError);
    assert.throws(() => parse("f(x) = (1"), CalcError);
    assert.throws(() => parse("f(x) = 1 2"), CalcError);
  });

  test("assignment is only allowed as a definition", () => {
    assert.throws(() => parse("x = 1"), CalcError);
    assert.throws(() => parse("1 + f(x) = 2"), CalcError);
    assert.throws(() => parse("(f(x)) = 2"), CalcError);
  });
});

describe("evaluate: built-in functions", () => {
  test("sin and cos", () => {
    assert.equal(calc("sin(0)"), 0);
    assert.equal(calc("cos(0)"), 1);
    assert.ok(Math.abs(calc("sin(x)", { x: Math.PI / 2 }) - 1) < 1e-12);
    assert.ok(Math.abs(calc("cos(x)", { x: Math.PI })  + 1) < 1e-12);
  });

  test("sqrt", () => {
    assert.equal(calc("sqrt(16)"), 4);
    assert.equal(calc("sqrt(2.25)"), 1.5);
    assert.equal(calc("sqrt(0)"), 0);
  });

  test("sqrt of a negative number throws CalcError", () => {
    assert.throws(() => calc("sqrt(-1)"), /sqrt of a negative number/);
    assert.throws(() => calc("sqrt(1-2)"), CalcError);
  });

  test("min and max with one, two and many arguments", () => {
    assert.equal(calc("min(5)"), 5);
    assert.equal(calc("max(5)"), 5);
    assert.equal(calc("min(3, 1)"), 1);
    assert.equal(calc("max(3, 1)"), 3);
    assert.equal(calc("min(4, 9, -2, 7, 0)"), -2);
    assert.equal(calc("max(4, 9, -2, 7, 0)"), 9);
  });

  test("min and max accept expressions and variables", () => {
    assert.equal(calc("max(a*2, b+1, 3)", { a: 4, b: 10 }), 11);
    assert.equal(calc("min(-a, a)", { a: 3 }), -3);
  });

  test("functions compose and nest", () => {
    assert.equal(calc("sqrt(max(9, 16))"), 4);
    assert.equal(calc("max(min(1, 2), min(3, 4))"), 3);
    assert.equal(calc("sqrt(3^2 + 4^2)"), 5);
  });

  test("calls take part in arithmetic", () => {
    assert.equal(calc("2*sqrt(9) + 1"), 7);
    assert.equal(calc("-sqrt(4)"), -2);
    assert.equal(calc("sqrt(16)^2"), 16);
    assert.equal(calc("2^sqrt(4)"), 4);
  });

  test("wrong argument counts throw CalcError", () => {
    assert.throws(() => calc("sin()"), /sin expects 1 argument but got 0/);
    assert.throws(() => calc("cos(1, 2)"), /cos expects 1 argument but got 2/);
    assert.throws(() => calc("sqrt(1, 2, 3)"), CalcError);
    assert.throws(() => calc("min()"), /min expects at least 1 argument but got 0/);
    assert.throws(() => calc("max()"), CalcError);
  });

  test("errors inside arguments propagate", () => {
    assert.throws(() => calc("sin(1/0)"), /Division by zero/);
    assert.throws(() => calc("max(1, y)"), /Undefined variable "y"/);
  });

  test("isBuiltin", () => {
    for (const name of ["sin", "cos", "sqrt", "min", "max"]) assert.equal(isBuiltin(name), true);
    for (const name of ["tan", "f", "toString", "constructor"]) assert.equal(isBuiltin(name), false);
  });

  test("a built-in name is still usable as a variable", () => {
    assert.equal(calc("max + 1", { max: 4 }), 5);
  });
});

describe("evaluate: user-defined functions", () => {
  test("define and call", () => {
    const funcs = {};
    assert.equal(calc("f(x) = x*2", {}, funcs), undefined);
    assert.equal(calc("f(21)", {}, funcs), 42);
  });

  test("several parameters", () => {
    const funcs = {};
    calc("hyp(a, b) = sqrt(a^2 + b^2)", {}, funcs);
    assert.equal(calc("hyp(3, 4)", {}, funcs), 5);
  });

  test("no parameters", () => {
    const funcs = {};
    calc("answer() = 6*7", {}, funcs);
    assert.equal(calc("answer()", {}, funcs), 42);
  });

  test("functions can call other functions, including ones defined later", () => {
    const funcs = {};
    calc("double(x) = x*2", {}, funcs);
    calc("quad(x) = double(double(x))", {}, funcs);
    assert.equal(calc("quad(3)", {}, funcs), 12);
    calc("early(x) = late(x) + 1", {}, funcs);
    calc("late(x) = x*10", {}, funcs);
    assert.equal(calc("early(2)", {}, funcs), 21);
  });

  test("arguments may be expressions that call functions", () => {
    const funcs = {};
    calc("sq(x) = x^2", {}, funcs);
    assert.equal(calc("sq(sq(2) + 1)", {}, funcs), 25);
    assert.equal(calc("max(sq(3), sq(2)) + sq(1)", {}, funcs), 10);
  });

  test("parameters shadow global variables", () => {
    const funcs = {};
    calc("f(x) = x + 1", {}, funcs);
    assert.equal(calc("f(10)", { x: 100 }, funcs), 11);
  });

  test("bodies can read global variables", () => {
    const funcs = {};
    calc("scale(x) = x*k", {}, funcs);
    assert.equal(calc("scale(3)", { k: 5 }, funcs), 15);
    assert.equal(calc("scale(3)", { k: 7 }, funcs), 21);
  });

  test("a function's parameters do not leak into the caller", () => {
    const funcs = {};
    calc("f(x) = x", {}, funcs);
    assert.throws(() => calc("f(1) + x", {}, funcs), /Undefined variable "x"/);
  });

  test("redefining replaces the earlier definition", () => {
    const funcs = {};
    calc("f(x) = x + 1", {}, funcs);
    calc("f(x) = x * 100", {}, funcs);
    assert.equal(calc("f(2)", {}, funcs), 200);
  });

  test("a function and a variable can share a name", () => {
    const funcs = {};
    calc("f(x) = x*2", {}, funcs);
    assert.equal(calc("f(3) + f", { f: 1 }, funcs), 7);
  });

  test("wrong argument counts throw CalcError", () => {
    const funcs = {};
    calc("f(x, y) = x + y", {}, funcs);
    assert.throws(() => calc("f(1)", {}, funcs), /f expects 2 arguments but got 1/);
    assert.throws(() => calc("f(1, 2, 3)", {}, funcs), CalcError);
    calc("one(x) = x", {}, funcs);
    assert.throws(() => calc("one()", {}, funcs), /one expects 1 argument but got 0/);
  });

  test("undefined functions throw CalcError", () => {
    assert.throws(() => calc("g(1)"), /Undefined function "g"/);
    const funcs = {};
    calc("f(x) = g(x)", {}, funcs);
    assert.throws(() => calc("f(1)", {}, funcs), /Undefined function "g"/);
  });

  test("inherited object properties are not functions", () => {
    assert.throws(() => calc("toString(1)"), /Undefined function/);
    assert.throws(() => calc("constructor(1)"), /Undefined function/);
  });

  test("built-ins cannot be redefined", () => {
    const funcs = {};
    for (const name of ["sin", "cos", "sqrt", "min", "max"]) {
      assert.throws(() => calc(`${name}(x) = x`, {}, funcs), /Cannot redefine built-in/);
    }
    assert.deepEqual(Object.keys(funcs), []);
  });

  test("runaway recursion throws CalcError instead of overflowing the stack", () => {
    const funcs = {};
    calc("loop(x) = loop(x + 1)", {}, funcs);
    assert.throws(() => calc("loop(0)", {}, funcs), /Maximum call depth exceeded/);
    calc("a(x) = b(x)", {}, funcs);
    calc("b(x) = a(x)", {}, funcs);
    assert.throws(() => calc("a(0)", {}, funcs), CalcError);
  });

  test("moderately deep call chains still work", () => {
    const funcs = {};
    for (let i = 0; i < 50; i++) calc(`f${i}(x) = ${i === 49 ? "x" : `f${i + 1}(x) + 1`}`, {}, funcs);
    assert.equal(calc("f0(0)", {}, funcs), 49);
  });

  test("a function named __proto__ is just a function", () => {
    const funcs = {};
    calc("__proto__(x) = x + 1", {}, funcs);
    assert.equal(calc("__proto__(1)", {}, funcs), 2);
    assert.equal(Object.getPrototypeOf(funcs), Object.prototype);
  });

  test("calling does not mutate vars or funcs", () => {
    const vars = { k: 2 };
    const funcs = {};
    calc("f(x) = x*k", {}, funcs);
    const before = JSON.stringify(funcs);
    calc("f(4)", vars, funcs);
    assert.deepEqual(vars, { k: 2 });
    assert.equal(JSON.stringify(funcs), before);
  });

  test("evaluate rejects a definition nested inside an expression", () => {
    const nested = { type: "neg", operand: { type: "def", name: "f", params: [], body: { type: "num", value: 1 } } };
    assert.throws(() => evaluate(nested), TypeError);
  });
});

describe("Calculator", () => {
  test("remembers function definitions between runs", () => {
    const c = new Calculator();
    c.run("f(x) = x*x");
    c.run("g(x) = f(x) + 1");
    assert.equal(c.run("g(4)"), 17);
  });

  test("uses and updates its own variables", () => {
    const c = new Calculator({ vars: { r: 2 } });
    c.run("area(r) = 3*r^2");
    assert.equal(c.run("area(r)"), 12);
    c.vars.r = 3;
    assert.equal(c.run("area(r)"), 27);
  });

  test("instances are independent and do not alias their inputs", () => {
    const vars = { x: 1 };
    const a = new Calculator({ vars });
    const b = new Calculator();
    a.run("f(x) = x");
    assert.throws(() => b.run("f(1)"), CalcError);
    a.vars.x = 99;
    assert.equal(vars.x, 1);
  });

  test("an error does not discard earlier definitions", () => {
    const c = new Calculator();
    c.run("f(x) = x + 1");
    assert.throws(() => c.run("f(1, 2)"), CalcError);
    assert.equal(c.run("f(1)"), 2);
  });
});
