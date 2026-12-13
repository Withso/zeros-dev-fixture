# r13-c

Small, dependency-free JavaScript (ES modules, Node 20+) utilities:

| File | What it is |
| --- | --- |
| `calc.mjs` | Expression calculator library; the public API, re-exporting the three modules below |
| `lexer.mjs` | Tokenizer (`tokenize`, `CalcSyntaxError`) |
| `parser.mjs` | Recursive-descent parser (`parse`) |
| `evaluator.mjs` | Evaluator (`evaluate`, `BUILTINS`, `CalcEvalError`), generic over an arithmetic |
| `printer.mjs` | Pretty-printer (`format`, `formatSource`): AST back to source with minimal parentheses |
| `symbolic.mjs` | `simplify` and symbolic `differentiate` / `derivative` on ASTs |
| `numeric.mjs` | Numerical `integrate`, `bisect`, `newton` and `roots` |
| `plot.mjs` | ASCII plots (`plot`, `sample`) of one or more expressions |
| `matrix.mjs` | `Matrix`: exact (fraction) matrices with determinant, inverse, rank, solve, pow |
| `units.mjs` | Exact unit conversion and dimensional analysis (`convert`, `Unit`, `Quantity`) |
| `numtheory.mjs` | Number theory on BigInts: gcd/lcm, modular arithmetic, primes, factoring, combinatorics (exported as `numtheory`) |
| `polynomial.mjs` | `Polynomial`: exact rational polynomials (expand, divide, gcd, roots, factor) |
| `complex.mjs` | `Complex`: exact complex numbers (Gaussian rationals) and `calculateComplex` |
| `strings.mjs` | String algorithms (exported as `strings`): edit distance, LCS, KMP search, palindromes, anagrams, RLE, ciphers, suggestions |
| `finance.mjs` | Exact interest, annuities, loan amortization, NPV/IRR (exported as `finance`) |
| `graph.mjs` | `Graph`: BFS/DFS, exact Dijkstra, components, topological order, cycles, spanning trees, bipartite check |
| `numerals.mjs` | Roman numerals, English number words (and back), ordinals, digit grouping |
| `calendar.mjs` | `CalDate`: Gregorian dates (weekdays, ISO weeks, date arithmetic, differences, workdays), `easter`, `calendarMonth` |
| `logic.mjs` | Boolean logic (exported as `logic`): parsing, truth tables, equivalence, Quine-McCluskey minimisation, DNF/CNF |
| `probability.mjs` | `Distribution`: exact discrete distributions (dice, binomial, hypergeometric, uniform) with pmf/cdf, mean, variance, convolution |
| `series.mjs` | Exact sums and products of expressions, closed-form polynomial sums, geometric/arithmetic series, linear recurrences |
| `cfrac.mjs` | Exact continued fractions: expansion, convergents, best approximations, `sqrt` periods and Pell equations |
| `bases.mjs` | Number bases 2-36 with repeating digits (`toBase`, `fromBase`) and bit operations (`bits`) |
| `regression.mjs` | Exact least-squares `fit` (any degree up to 20), `covariance`, `correlation`, `parsePoints` |
| `rational.mjs` | `Fraction`: exact rationals with BigInt numerator and denominator |
| `exact.mjs` | Exact-mode arithmetic (`evaluateExact`) used by `calculateExact` and `repl.mjs --exact` |
| `repl.mjs` | Interactive REPL over `calc.mjs` |
| `stats.mjs` | `mean`, `median`, `mode`, `variance`, `stddev`, `percentile`, `histogram` |
| `cli.mjs` | `node cli.mjs 1 2 3` prints all statistics for its arguments as JSON |

Every example below is executed against the real code; run the tests with
`node --test tools/r13-c` from the repository root.

## Calculator library (`calc.mjs`)

```js
import { calculate, createCalculator, parse, tokenize, evaluate } from './calc.mjs';
```

Import everything from `calc.mjs`; `lexer.mjs`, `parser.mjs` and `evaluator.mjs` are its internals.

### Quick start

```js
calculate('1 + 2 * 3');                                 // => 7
calculate('(1 + 2) * 3');                               // => 9
calculate('x * y + 1', { x: 3, y: 4 });                 // => 13
calculate('sqrt(x^2 + y^2)', { x: 3, y: 4 });           // => 5
calculate('1.5e2 + .5');                                // => 150.5
```

### Grammar

```
statement  = definition | expr ;
definition = IDENT "(" [ IDENT { "," IDENT } ] ")" "=" expr ;

expr       = term    { ("+" | "-") term } ;
term       = unary   { ("*" | "/") unary } ;
unary      = ("-" | "+") unary | power ;
power      = primary [ "^" unary ] ;
primary    = NUMBER
           | IDENT
           | IDENT "(" [ expr { "," expr } ] ")"
           | "(" expr ")" ;

NUMBER     = ( digits [ "." [ digits ] ] | "." digits ) [ ("e" | "E") [ "+" | "-" ] digits ] ;
IDENT      = ( letter | "_" ) { letter | digit | "_" } ;
```

Whitespace between tokens is ignored. A statement is treated as a definition
when it starts with `name(` and contains an `=`; `=` is not valid anywhere else.

### Precedence and associativity

From loosest to tightest:

| Level | Operators | Associativity |
| --- | --- | --- |
| 1 | `+` `-` | left |
| 2 | `*` `/` | left |
| 3 | unary `-` `+` | prefix |
| 4 | `^` | right |

Because unary minus binds looser than `^`, `-2 ^ 2` is `-(2 ^ 2)`. The right
operand of `^` may itself be signed, so `2 ^ -1` works.

```js
calculate('10 - 4 - 3');     // => 3
calculate('2 ^ 3 ^ 2');      // => 512
calculate('-2 ^ 2');         // => -4
calculate('2 ^ -1');         // => 0.5
```

### Variables

Variables come from the plain object passed as the second argument. They must
be finite numbers, and only the object's own properties count (so `constructor`
is an undefined variable, not `Object.prototype.constructor`).

```js
calculate('x * y + 1', { x: 3, y: 4 });    // => 13
calculate('y + 1');                        // throws CalcEvalError: Undefined variable "y"
```

### Functions

Built-ins:

| Function | Arguments | Result |
| --- | --- | --- |
| `sin(x)` | exactly 1 | sine, radians |
| `cos(x)` | exactly 1 | cosine, radians |
| `sqrt(x)` | exactly 1 | square root (negative input is an error) |
| `min(a, b, ...)` | 1 or more | smallest argument |
| `max(a, b, ...)` | 1 or more | largest argument |

```js
calculate('max(1, 7, 3)');                  // => 7
calculate('min(4, -9, 0)');                 // => -9
calculate('sin(0)');                        // => 0
calculate('cos(0)');                        // => 1
calculate('sin(1, 2)');                     // throws CalcEvalError: Function "sin" expects 1 argument but got 2
calculate('min()');                         // throws CalcEvalError: Function "min" expects at least 1 argument but got 0
calculate('tan(1)');                        // throws CalcEvalError: Undefined function "tan"
```

#### User-defined functions

Define a function with `f(x, y) = expression`. Definitions need somewhere to
live, so use `createCalculator(vars)`, which keeps functions between calls
(`calculate` takes an optional `Map` as its third argument if you prefer to
manage the state yourself). A definition evaluates to `undefined`.

```js
const c = createCalculator({ rate: 3 });
c.run('f(x) = x * 2');                      // => undefined
c.run('f(4)');                              // => 8
c.run('g(a, b) = f(a) + b * rate');         // => undefined
c.run('g(1, 10)');                          // => 32
```

Rules:

- Parameters shadow variables of the same name; they are not visible outside the call.
- Bodies can read global variables (at call time), call built-ins, call other user
  functions and call themselves. Functions can be defined in any order.
- Redefining a name replaces the old function. Built-ins cannot be redefined.
- Calls are limited to 100 levels deep, so runaway recursion is an error, not a crash.
- Functions and variables are separate namespaces.

```js
calculate('sin(x) = 1');                    // throws CalcEvalError: Cannot redefine built-in function "sin"
calculate('f(x, x) = 1');                   // throws CalcSyntaxError: Duplicate parameter "x" at position 5
const loop = createCalculator();
loop.run('loop(x) = loop(x + 1)');          // => undefined
loop.run('loop(0)');                        // throws CalcEvalError: Maximum call depth exceeded
```

### Tokens and AST

`tokenize(source)` returns tokens `{ type, value, pos }` ending with an `eof` token;
number tokens also carry `raw`, their source text.
`parse(sourceOrTokens)` returns an AST; `evaluate(ast, vars, functions)` runs it.

```js
tokenize('2*x');   // => [{"type":"number","value":2,"raw":"2","pos":0},{"type":"op","value":"*","pos":1},{"type":"ident","value":"x","pos":2},{"type":"eof","value":"","pos":3}]
parse('max(1, x)'); // => {"type":"call","name":"max","args":[{"type":"num","value":1},{"type":"var","name":"x"}]}
parse('f(x) = x * 2'); // => {"type":"def","name":"f","params":["x"],"body":{"type":"binary","op":"*","left":{"type":"var","name":"x"},"right":{"type":"num","value":2}}}
```

AST nodes (`parse(src, { raw: true })` also adds `raw` to `num` nodes): `num`, `var`, `unary` (`op`, `operand`), `binary` (`op`, `left`, `right`),
`call` (`name`, `args`) and `def` (`name`, `params`, `body`).

### Errors

| Class | Thrown for |
| --- | --- |
| `CalcSyntaxError` | Bad input: unexpected character, missing `)`, dangling operator, bad definition, nesting deeper than 200. Has a 0-based `pos` property, also shown in the message. |
| `CalcEvalError` | Division by zero, undefined variable or function, wrong argument count, non-finite variable values, non-finite results (`sqrt(-1)`, `10 ^ 1000`), redefining a built-in, runaway recursion. |
| `TypeError` | Wrong argument types to the API itself (for example a non-string source). |

```js
calculate('1 +');          // throws CalcSyntaxError: Unexpected end of input at position 3
calculate('(1 + 2');       // throws CalcSyntaxError: Expected ")" but found end of input at position 6
calculate('1 $ 2');        // throws CalcSyntaxError: Unexpected character "$" at position 2
calculate('x = 5');        // throws CalcSyntaxError: Unexpected "=" at position 2
calculate('1 / 0');        // throws CalcEvalError: Division by zero
calculate('sqrt(-1)');     // throws CalcEvalError: Result of sqrt() is not a finite number
calculate('10 ^ 1000');    // throws CalcEvalError: Result of 10 ^ 1000 is not a finite number
```

## Exact rational mode

`calculateExact(source, vars, functions)` evaluates with exact fractions
(`Fraction`, a BigInt numerator over a positive BigInt denominator, always in
lowest terms) instead of floating point, and returns a `Fraction`.
`createCalculator(vars, { exact: true })` does the same with remembered functions.

```js
calculateExact('0.1 + 0.2');                 // => "3/10"
calculate('0.1 + 0.2');                      // => 0.30000000000000004
calculateExact('1/3 * 3');                   // => "1"
calculateExact('(2/3)^-2');                  // => "9/4"
calculateExact('sqrt(49/16)');               // => "7/4"
calculateExact('max(1/3, 0.3, 1/4)');        // => "1/3"
calculateExact('2^200');                     // => "1606938044258990275541962092341162602522202993782792835301376"
calculateExact('x * 3', { x: '1/3' });       // => "1"
const ex = createCalculator({}, { exact: true });
ex.run('third(x) = x / 3');                  // => undefined
ex.run('third(1) + third(2)');               // => "1"
```

How exact mode differs from the default:

- Number literals are read as exact decimals: `0.1` is `1/10`, and a long literal
  such as `0.1234567890123456789012345` keeps every digit (the parser's `raw` option).
- `^` needs an integer exponent; negative exponents take the reciprocal.
- `sqrt` works only when the argument is the square of a rational. `sin` and `cos`
  work only at `0` (their other values are irrational).
- Variables may be `Fraction`s, BigInts, finite numbers (read through their shortest
  decimal form, so `0.5` is `1/2`) or fraction strings such as `'3/4'`.
- Results whose numerator or denominator exceeds 100,000 bits are rejected, so
  `2^100000000` is an error instead of an out-of-memory crash.
- User-defined functions are shared with the default mode: the same `Map` works with
  both `calculate` and `calculateExact`.

```js
calculateExact('2^(1/2)');                   // throws CalcEvalError: Exponent 1/2 is not an integer (exact mode needs integer exponents)
calculateExact('sqrt(2)');                   // throws CalcEvalError: sqrt(2) is not a rational number
calculateExact('sin(1)');                    // throws CalcEvalError: sin(1) has no exact rational value
calculateExact('1/0');                       // throws CalcEvalError: Division by zero
calculateExact('2^100000000');               // throws CalcEvalError: Result is too large for exact arithmetic
```

`Fraction` can also be used on its own. Methods take a `Fraction`, BigInt, number or
fraction string: `add`, `sub`, `mul`, `div`, `neg`, `abs`, `pow` (integer exponent),
`cmp`, `equals`, `toNumber` (nearest double), `toString` and `toJSON`, plus the
getters `isInteger` and `sign` and the statics `Fraction.from` and `Fraction.parse`.
Instances are frozen, and `new Fraction(1n, 0n)` throws `RangeError`.

```js
new Fraction(6n, 8n);                        // => "3/4"
Fraction.parse('1.5/3');                     // => "1/2"
Fraction.from(0.1).add('0.2');               // => "3/10"
Fraction.parse('-3/4').pow(2);               // => "9/16"
Fraction.parse('1/3').cmp('0.5');            // => -1
Fraction.parse('7/2').toNumber();            // => 3.5
```

## Pretty-printer

`format(ast, { compact })` turns an AST back into source text, and
`formatSource(source, { compact })` parses and re-formats a string. The output uses
the fewest parentheses that still parse back to the *same AST*, with single spaces
around operators (`compact: true` removes them). So it normalises spacing, drops
redundant parentheses and keeps the ones that matter.

```js
formatSource('  1+   2*x ');                 // => "1 + 2 * x"
formatSource('((1 + 2)) * 3');               // => "(1 + 2) * 3"
formatSource('2^(3^2)');                     // => "2 ^ 3 ^ 2"
formatSource('(2^3)^2');                     // => "(2 ^ 3) ^ 2"
formatSource('-(2^2)');                      // => "-2 ^ 2"
formatSource('(-2)^2');                      // => "(-2) ^ 2"
formatSource('a - (b - c)');                 // => "a - (b - c)"
formatSource('max(1,2+3, -x)');              // => "max(1, 2 + 3, -x)"
formatSource('f( x ,y )=( x* y )');          // => "f(x, y) = x * y"
formatSource('1 + 2 * x', { compact: true }); // => "1+2*x"
```

`formatSource` keeps number literals as written; `format` of an AST from a plain
`parse` prints the numeric value instead (pass `parse(src, { raw: true })` to keep
the text):

```js
formatSource('1.50 + 2e3');                  // => "1.50 + 2e3"
format(parse('1.50 + 2e3'));                 // => "1.5 + 2000"
```

Guarantees (all covered by tests, including 1000 random expressions): formatting is
idempotent, `parse(format(ast))` equals `ast`, and the formatted text evaluates to
the same value. `format` throws `TypeError` for anything that is not an AST node.

## Symbolic differentiation

`derivative(source, variable = 'x')` returns the derivative of an expression as source
text. `differentiate(ast, variable)` does the same on ASTs, and `simplify(ast)` is the
simplifier it uses: it folds constants, applies identities (`x*1`, `x+0`, `x^1`,
`x-x`, `--x`, ...), moves constants to the front and groups products
(`a * (2 * b)` becomes `2 * a * b`). Other variables are treated as constants.

```js
derivative('x^2 + 3*x + 1');                 // => "2 * x + 3"
derivative('x^3');                           // => "3 * x ^ 2"
derivative('sin(2*x)');                      // => "2 * cos(2 * x)"
derivative('cos(x)');                        // => "-sin(x)"
derivative('sqrt(x)');                       // => "1 / (2 * sqrt(x))"
derivative('1/x');                           // => "-1 / x ^ 2"
derivative('x * sin(x)');                    // => "sin(x) + x * cos(x)"
derivative('a * x^2');                       // => "2 * a * x"
derivative('x^n');                           // => "n * x ^ (n - 1)"
derivative('t^3 * y', 't');                  // => "3 * t ^ 2 * y"
derivative('x^2 + 3*x', 'x', { compact: true }); // => "2*x+3"
format(differentiate(differentiate(parse('x^3')))); // => "6 * x"
format(simplify(parse('x*1 + 0*y + 2*3')));  // => "x + 6"
```

Supported: `+ - * /`, unary signs, `^` with an exponent that does not depend on the
variable, and `sin`, `cos` and `sqrt` (with the chain rule). Calls that do not involve
the variable differentiate to `0`. Anything else raises a `CalcEvalError`, because
there is no closed form to return (`ln` and `exp` are not built-ins):

```js
derivative('2^x');                           // throws CalcEvalError: Cannot differentiate a power whose exponent depends on "x"
derivative('max(x, 1)');                     // throws CalcEvalError: Cannot differentiate function "max"
derivative('f(x)');                          // throws CalcEvalError: Cannot differentiate function "f"
```

The tests check every derivative against numerical differentiation, and that the output
re-parses to the same AST.

## Numerical integration and root finding

```js
import { integrate, bisect, newton, roots } from './calc.mjs';
```

All four take an expression (source text or a parsed AST, not a function definition)
and the options `variable` (default `"x"`), `vars` (values for other variables) and
`functions` (a `Map` of user-defined functions).

- `integrate(expr, a, b, { intervals = 1000 })` is the composite Simpson rule: exact
  for polynomials up to degree 3 and accurate to roughly `h^4` otherwise. Reversed
  bounds negate the result.
- `bisect(expr, a, b, { tolerance = 1e-12, maxIterations = 200 })` finds a root in a
  bracket where the sign changes.
- `newton(expr, guess, { tolerance = 1e-12, maxIterations = 50 })` uses the symbolic
  derivative, so it works only for expressions that `differentiate` supports.
- `roots(expr, { from = -100, to = 100, samples = 1000 })` scans the range, refines
  every sign change with bisection and returns the roots in ascending order. Points
  where the expression has no value (division by zero, `sqrt` of a negative number)
  are skipped, and sign changes caused by poles such as `1/x` at `0` are discarded.
  A root that only touches zero without crossing it (like `x^2` at `0`) is found only
  if a sample lands exactly on it.

```js
integrate('x^2', 0, 3).toFixed(9);                                       // => "9.000000000"
integrate('sin(x)', 0, Math.PI).toFixed(6);                              // => "2.000000"
integrate('a * t', 0, 2, { variable: 't', vars: { a: 3 } }).toFixed(9);  // => "6.000000000"
bisect('x^2 - 2', 0, 2).toFixed(9);                                      // => "1.414213562"
newton('x^3 - x - 2', 1.5).toFixed(9);                                   // => "1.521379707"
roots('x^2 - 2').map((r) => r.toFixed(6));                               // => ["-1.414214","1.414214"]
roots('sin(x)', { from: 0, to: 7 }).map((r) => r.toFixed(6));            // => ["0.000000","3.141593","6.283185"]
roots('sqrt(x) - 1', { from: -5, to: 5 }).map((r) => r.toFixed(6));      // => ["1.000000"]
roots('1/x');                                                            // => []
```

Problems in the expression itself are reported as `CalcEvalError` and are never hidden
(an unknown variable is an error even inside `roots`); bad arguments throw `TypeError`
or `RangeError`.

```js
integrate('1/x', 0, 1);        // throws CalcEvalError: Division by zero
bisect('x^2 + 1', -1, 1);      // throws CalcEvalError: Expression has the same sign at both ends of [-1, 1]
newton('x^2 + 1', 0);          // throws CalcEvalError: Derivative is zero at x = 0
roots('x + nope');             // throws CalcEvalError: Undefined variable "nope"
```

## ASCII plots

```js
import { plot, sample } from './calc.mjs';
```

`plot(expr | [expr, ...], options)` returns a multi-line string; `sample(expr, options)`
returns the underlying `{ x, y }` points (`y` is `undefined` where the expression has
no value, such as `sqrt(x)` for negative `x`).

Options: `from` (-10), `to` (10), `width` (60 columns), `height` (15 rows), `ymin` and
`ymax` (default: the range of the data; points outside are clipped), `axes` (true), and
the usual `variable`, `vars` and `functions`. One to six expressions can share a plot;
they get the markers `*`, `o`, `x`, `#`, `@`, `%` and a legend line. The grid is
labelled with the y range on the first and last rows and the x range underneath, the
axes are drawn where zero is inside the range (`+` marks the origin, and a curve
passing through a cell overwrites the axis), and columns where the expression is
undefined stay blank. An expression with no values at all in the range is a
`CalcEvalError`; other mistakes in the expression (an unknown variable) are never hidden.

```js
plot('x', { from: -2, to: 2, width: 5, height: 5 }).split('\n');  // => [" 2   | *","     |*","   --*--","    *|","-2 * |","   -2  2"]
plot('sqrt(x)', { from: -4, to: 4, width: 9, height: 5 }).split('\n'); // => ["2     |   *","      | **","      |*","      |","0 ----*----","  -4      4"]
plot(['x', '-x'], { from: -2, to: 2, width: 5, height: 5 }).split('\n').at(-1); // => "* x   o -x"
sample('x^2', { from: 0, to: 4, points: 5 }).map((p) => p.y);   // => [0,1,4,9,16]
```

## Exact matrices

```js
import { Matrix } from './calc.mjs';
```

`Matrix` stores every entry as a `Fraction`, so determinants, inverses and linear
solves are exact. Build one with `Matrix.from(rows)` (entries may be numbers, BigInts,
`Fraction`s or text such as `'1/2'`), `Matrix.parse('[[1, 2], [3, 4]]')` (or
`'1 2; 3 4'`), `Matrix.identity(n)` or `Matrix.zeros(rows, cols)`. Matrices are
immutable. Methods: `add`, `sub`, `mul` (a matrix or a scalar), `pow` (integer
exponent, negative uses the inverse), `transpose`, `trace`, `determinant`, `rank`,
`rref`, `inverse`, `solve(b)` (a matrix, or an array for a single column), `equals`,
`get(i, j)`, `toArray()`, `toString()` and `pretty()`. Shape problems (mismatched
sizes, non-square input to `determinant`/`inverse`/`trace`/`pow`/`solve`, singular
matrices) throw `RangeError`; wrongly typed arguments throw `TypeError`.

```js
const a = Matrix.from([[4, 7], [2, 6]]);
a.determinant();                          // => "10"
a.inverse().toString();                   // => "[[3/5, -7/10], [-1/5, 2/5]]"
a.mul(a.inverse()).toString();            // => "[[1, 0], [0, 1]]"
a.mul('1/2').toString();                  // => "[[2, 7/2], [1, 3]]"
a.transpose().toString();                 // => "[[4, 2], [7, 6]]"
a.solve([1, 2]).toString();               // => "[[-4/5], [3/5]]"
Matrix.parse('1 2; 3 4').rank();          // => 2
Matrix.parse('[[1,2,3],[4,5,6],[7,8,9]]').rref().toString(); // => "[[1, 0, -1], [0, 1, 2], [0, 0, 0]]"
Matrix.from([[1, 1], [1, 0]]).pow(90).get(0, 0);             // => "4660046610375530309"
Matrix.from([[1, '1/2'], [-3, 4]]).pretty().split('\n');     // => ["[  1  1/2 ]","[ -3    4 ]"]
```

```js
Matrix.from([[1, 2], [2, 4]]).inverse();  // throws RangeError: Matrix is singular
Matrix.from([[1, 2, 3]]).determinant();   // throws RangeError: determinant needs a square matrix, got 1x3
Matrix.from([[1, 2], [3]]);               // throws RangeError: All matrix rows must have the same length
a.mul(Matrix.from([[1, 2, 3]]));          // throws RangeError: Cannot multiply a 2x2 matrix by a 1x3 matrix
```

## Units

```js
import { convert, Unit, Quantity, dimensionName } from './calc.mjs';
```

Conversion factors are rational, so conversions are exact (`Fraction`s). `convert(value,
from, to)` converts between unit expressions of the same dimension; `Unit.parse` and
`Quantity.parse` give you the pieces.

- **Units:** `m g s K L N Pa J W Hz bar cal` take SI prefixes (`T G M k c m u µ n`, so
  `km`, `kg`, `mL`, `kPa`, `MW`, `GHz`, `µm`); `in ft yd mi nmi lb oz min h day week gal
  atm psi knot` do not. Temperatures are `K`, `degC` and `degF` (also `°C`, `°F`). A few
  aliases (`meter`, `inch`, `mile`, `pound`, `hour`, `hr`, `liter`, ...) are accepted.
  A whole name always wins over prefix + unit, so `min` is the minute and `mi` the mile.
- **Expressions:** names combined with `*`, `/`, `^` and parentheses: `km/h`, `m/s^2`,
  `kg*m/s^2`, `W/(m*K)`, `kW*h`, `1/s`. `/` is left-associative, so `m/s*K` is `m*K/s`.
- **Dimensions** are exponents of length, mass, time and temperature; `convert` refuses
  to mix different ones. `degC` and `degF` carry an offset, so they cannot appear in
  compound units (use `K`), and `Quantity.add`/`sub` reject them.
- `Quantity` holds a `Fraction` value and a `Unit`: `parse('5 km/h')`, `to`, `add`, `sub`
  (the result is in the left operand's unit), `mul`, `div` (by a quantity or a scalar),
  `pow`, `cmp`, `equals`, `toNumber`, `toString`.

```js
convert(5, 'km', 'mi').toString();                         // => "78125/25146"
convert(5, 'km', 'mi').toNumber().toFixed(6);              // => "3.106856"
convert(1, 'mi', 'm').toString();                          // => "201168/125"
convert(90, 'km/h', 'm/s').toString();                     // => "25"
convert(1, 'kW*h', 'J').toString();                        // => "3600000"
convert(100, 'degC', 'degF').toString();                   // => "212"
convert(0, 'degC', 'K').toNumber();                        // => 273.15
Quantity.parse('2.5 m/s').to('km/h').toString();           // => "9 km/h"
Quantity.parse('1 km').add('500 m').toString();            // => "3/2 km"
Quantity.parse('10 km').div('2 h').toString();             // => "5 km/h"
Quantity.parse('2 kg').mul('3 m/s^2').to('N').toString();  // => "6 N"
Quantity.parse('1 km').equals('1000 m');                   // => true
Unit.parse('kg*m/s^2').toString();                         // => "kg*m/s^2"
dimensionName(Unit.parse('N').dims);                       // => "length*mass/time^2"
```

Problems throw `UnitError` (wrong argument types throw `TypeError`):

```js
convert(1, 'km', 'kg');        // throws UnitError: Cannot convert km to kg (length vs mass)
convert(1, 'foo', 'm');        // throws UnitError: Unknown unit "foo"
convert(1, 'kmi', 'm');        // throws UnitError: Unit "mi" does not take a prefix ("kmi")
Unit.parse('degC/s');          // throws UnitError: "degC" has an offset and cannot be combined with other units; use K instead
Quantity.parse('1 m').add('1 s'); // throws UnitError: Cannot convert s to m (time vs length)
```

## Number theory

```js
import { numtheory } from './calc.mjs';
const { gcd, lcm, modPow, modInverse, isPrime, nextPrime, primesUpTo, factorize, totient, divisors, formatFactorization, factorial, binomial, fibonacci } = numtheory;
```

Everything works on arbitrary-size integers and returns BigInts. Arguments may be BigInts,
safe-integer numbers or integer strings (a number above 2^53 is rejected, so pass
`'12345678901234567890'` or `12345678901234567890n`).

- `gcd(...)`, `lcm(...)` (any number of arguments), `extendedGcd(a, b)` (`{ g, x, y }` with
  `a*x + b*y = g`), `modPow(base, exp, m)` (a negative exponent uses the inverse),
  `modInverse(a, m)`, `isqrt(n)`.
- `isPrime(n)` is Miller-Rabin with the first 13 primes as bases: exact below
  3.3 * 10^24 and a strong probable-prime test above that. `nextPrime(n)` is the smallest
  prime greater than `n`; `primesUpTo(limit)` is a sieve (limit at most 10,000,000).
- `factorize(n)` returns `[[prime, exponent], ...]` using trial division and Pollard's rho.
  Prime factors up to roughly 10^10 are found within the default `maxSteps` (300,000);
  a number that resists (like 2^128 + 1) throws `RangeError` instead of running for
  minutes. `totient(n)`, `divisors(n)` and `formatFactorization(n)` build on it.
- `factorial(n)` (n at most 20,000), `binomial(n, k)`, `fibonacci(n)` (n at most 1,000,000).

```js
gcd(84, 126, 210).toString();                    // => "42"
lcm(4, 6, 10).toString();                        // => "60"
modPow(4, 13, 497).toString();                   // => "445"
modInverse(3, 11).toString();                    // => "4"
isPrime(2n ** 127n - 1n);                        // => true
isPrime(2n ** 64n + 1n);                         // => false
nextPrime(10n ** 18n).toString();                // => "1000000000000000003"
primesUpTo(30).map(String);                      // => ["2","3","5","7","11","13","17","19","23","29"]
factorize(360).map(([p, e]) => `${p}^${e}`);     // => ["2^3","3^2","5^1"]
formatFactorization(2n ** 64n + 1n);             // => "18446744073709551617 = 274177 * 67280421310721"
totient(36).toString();                          // => "12"
divisors(36).map(String);                        // => ["1","2","3","4","6","9","12","18","36"]
factorial(25).toString();                        // => "15511210043330985984000000"
binomial(52, 5).toString();                      // => "2598960"
fibonacci(100).toString();                       // => "354224848179261915075"
```

```js
modInverse(2, 4);                                // throws RangeError: 2 has no inverse modulo 4
factorize(0);                                    // throws RangeError: n must be at least 1
factorize(2n ** 128n + 1n, { maxSteps: 2000 });  // throws RangeError: 340282366920938463463374607431768211457 is too hard to factor
numtheory.toBigInt(2 ** 60);                     // throws RangeError: value is too large for a number; pass a BigInt or a string
```

## Polynomials

```js
import { Polynomial } from './calc.mjs';
```

`Polynomial` has exact rational coefficients (`Fraction`s) and is immutable.
`Polynomial.parse(text, variable = 'x')` expands an expression built from numbers, the
variable, `+ - * ^`, unary signs and division by a constant (`(x - 1)*(x + 2)^2`);
`Polynomial.from([c0, c1, ...])` takes coefficients from the constant term up (text is
parsed as an expression), and `Polynomial.fromRoots(roots)` builds the monic polynomial
with those roots. `toString()` prints calculator syntax (`3*x^2 - (1/2)*x + 1`), which
`parse` reads back.

Methods: `add`, `sub`, `mul`, `neg`, `pow(n)`, `divmod(d)` (`{ quotient, remainder }`),
`mod`, `gcd` (monic), `compose`, `evaluate(x)` (exact), `derivative`, `integral`
(constant term 0), `monic`, `equals`, `degree` (-1 for zero), `leading` and
`coefficient(i)`.

- `rationalRoots()` returns every rational root with its multiplicity, ascending, using
  the rational root theorem (so it needs to factor the constant and leading
  coefficients; fine for ordinary sizes).
- `factor()` returns `{ content, factors: [{ poly, multiplicity }] }`: all linear
  factors with rational roots, plus one monic cofactor with no rational roots (it can
  still split into higher-degree pieces, e.g. `x^4 + 4`). `toFactoredString()` prints it.

```js
const p = Polynomial.parse('(x - 1)*(x + 2)^2');
p.toString();                                          // => "x^3 + 3*x^2 - 4"
p.degree;                                              // => 3
p.evaluate(3).toString();                              // => "50"
p.derivative().toString();                             // => "3*x^2 + 6*x"
p.integral().toString();                               // => "(1/4)*x^4 + x^3 - 4*x"
p.rationalRoots().map(({ root, multiplicity }) => `${root}${multiplicity > 1 ? ` x${multiplicity}` : ''}`); // => ["-2 x2","1"]
p.toFactoredString();                                  // => "(x + 2)^2*(x - 1)"
Polynomial.parse('x^4 - 1').toFactoredString();        // => "(x + 1)*(x - 1)*(x^2 + 1)"
Polynomial.parse('x^3 - 1').divmod('x - 1').quotient.toString(); // => "x^2 + x + 1"
Polynomial.parse('(x-1)*(x-2)').gcd('(x-2)*(x-3)').toString();   // => "x - 2"
Polynomial.parse('x^2 + 1').compose('x + 1').toString();         // => "x^2 + 2*x + 2"
Polynomial.fromRoots([1, 2, '1/2']).toString();        // => "x^3 - (7/2)*x^2 + (7/2)*x - 1"
```

Anything that is not a polynomial is a `PolynomialError` (syntax errors stay
`CalcSyntaxError`; shape problems like dividing by the zero polynomial are `RangeError`):

```js
Polynomial.parse('sin(x)');                // throws PolynomialError: Function "sin" is not allowed in a polynomial
Polynomial.parse('1/x');                   // throws PolynomialError: A polynomial can only be divided by a nonzero constant
Polynomial.parse('x^-1');                  // throws PolynomialError: The exponent must be a non-negative integer constant
Polynomial.parse('x + y');                 // throws PolynomialError: Unknown variable "y" (the polynomial variable is "x")
new Polynomial().rationalRoots();          // throws PolynomialError: The zero polynomial has every number as a root
p.divmod(new Polynomial());                // throws RangeError: Division by the zero polynomial
```

## Complex numbers

```js
import { Complex, calculateComplex, evaluateComplex } from './calc.mjs';
```

`Complex` is an exact Gaussian rational `a + b*i`: both parts are `Fraction`s, and values are
immutable. `Complex.parse(text)` reads `3+4i`, `-i`, `2*i`, `1/2 - 3/4*i` and `0.5+1.5i`
(after the first term every term needs a sign); `new Complex(re, im)` and `Complex.from(value)`
take numbers, BigInts, fractions or text. `toString()` prints calculator syntax, which
`parse` reads back. Methods: `add`, `sub`, `mul`, `div`, `neg`, `conj`, `norm()` (the exact
`re^2 + im^2`), `pow(integer)`, `equals`, `isReal`, and the approximations `abs()` and `arg()`.

```js
Complex.parse('1 + 2i').mul('3 - i').toString();   // => "5 + 5*i"
Complex.parse('1 + 2i').div('3 - i').toString();   // => "1/10 + 7/10*i"
Complex.parse('1 + i').pow(-2).toString();         // => "-1/2*i"
Complex.parse('3 + 4i').conj().toString();         // => "3 - 4*i"
Complex.parse('3 + 4i').norm().toString();         // => "25"
Complex.parse('3 + 4i').abs();                     // => 5
Complex.I.pow(1000000000001n).toString();          // => "i"
```

`calculateComplex(source, vars, functions)` evaluates a calculator expression with complex
arithmetic; `i` is the imaginary unit unless `vars` defines it. `evaluateComplex(ast, vars,
functions)` does the same for a parsed AST (user-defined functions work the same way as in
`calculate`). `sqrt` is exact when the root is itself a Gaussian rational (principal root),
`sin` and `cos` only work at 0, and the extra functions `conj`, `re`, `im` and `norm` are
available.

```js
calculateComplex('(1 + 2*i)*(3 - i)').toString();                 // => "5 + 5*i"
calculateComplex('sqrt(-4)').toString();                          // => "2*i"
calculateComplex('sqrt(3 + 4*i)').toString();                     // => "2 + i"
calculateComplex('(-2 + sqrt(2^2 - 4*1*5)) / 2').toString();      // => "-1 + 2*i"
calculateComplex('(1 + i)^8').toString();                         // => "16"
calculateComplex('re(z)*im(z)', { z: '3+4i' }).toString();        // => "12"
```

Errors are `CalcEvalError`s (a malformed `Complex.parse` text is a `SyntaxError`). Powers need
integer exponents, and results beyond 100,000 bits are refused:

```js
calculateComplex('sqrt(2)');          // throws CalcEvalError: sqrt(2) is not a Gaussian rational
calculateComplex('min(1, i)');        // throws CalcEvalError: Complex numbers are not ordered, so min and max do not apply
calculateComplex('1 / (i - i)');      // throws CalcEvalError: Division by zero
calculateComplex('2^(1/2)');          // throws CalcEvalError: Exponent 1/2 is not an integer (complex mode needs integer exponents)
calculateComplex('(1+i)^100000000');  // throws CalcEvalError: Result is too large for exact arithmetic
Complex.parse('1 +');                 // throws SyntaxError: Invalid complex number "1 +"
```

## Regression (`regression.mjs`)

```js
import { fit, parsePoints, covariance, correlation } from './calc.mjs';
```

`fit(points, degree = 1)` finds the least-squares polynomial through `[x, y]` pairs (numbers,
decimals, fractions or text) by solving the normal equations with exact fractions, so there is
no rounding: points on a line give that line back with `r^2 = 1`. The result is an immutable
`Fit` with `coefficients` (`Fraction`s, constant term first), `polynomial` (a `Polynomial`),
`sse`, `sst` and `rSquared` (all exact), `predict(x)`, `residuals()` and `toString()`.
Degrees from 0 to 20 are supported, with at most 10,000 points.

```js
const f = fit([[1, 2], [2, 4], [3, 7], [4, 8]]);
f.toString();                   // => "y = (21/10)*x"
f.rSquared.toString();          // => "63/65"
f.sse.toString();               // => "7/10"
f.predict(10).toString();       // => "21"
f.residuals().map(String);      // => ["-1/10","-1/5","7/10","-2/5"]
fit([[-1, 6], [0, 2], [1, 0], [2, 0]], 2).toString();   // => "y = x^2 - 3*x + 2"
fit(parsePoints('0,1; 1,3; 2,5')).toString();           // => "y = 2*x + 1"
```

`parsePoints(text)` reads `1,2; 2,4`, `(1, 2) (2, 4)` or one `x y` pair per line.
`covariance(xs, ys, { sample })` is exact (population by default), `correlationSquared` is
exact, and `correlation` returns the Pearson coefficient as a double.

```js
covariance([1, 2, 3], [2, 4, 6]).toString();                     // => "4/3"
covariance([1, 2, 3], [2, 4, 6], { sample: true }).toString();   // => "2"
correlation([1, 2, 3, 4], [9, 7, 5, 3]);                         // => -1
```

Problems with the data are a `RegressionError`; bad arguments are `RangeError` or `TypeError`,
and unreadable text is a `SyntaxError`:

```js
fit([[1, 1], [1, 2]]);                 // throws RegressionError: A degree 1 fit needs at least 2 distinct x values
fit([[1, 1], [2, 2]], 21);             // throws RangeError: degree must be an integer from 0 to 20
correlation([1, 2, 3], [4, 4, 4]);     // throws RegressionError: The correlation is undefined when a series is constant
covariance([1, 2], [1]);               // throws RegressionError: xs has 2 values but ys has 1
parsePoints('1,2; 3');                 // throws SyntaxError: Invalid point "3" (expected "x, y")
```

## Number bases and bits (`bases.mjs`)

```js
import { toBase, fromBase, expansion, parseInteger, bits } from './calc.mjs';
```

`toBase(value, base = 10)` writes a number in any base from 2 to 36 (lower-case digits; `base`
may also be `'bin'`, `'oct'`, `'dec'` or `'hex'`). It takes BigInts of any size, numbers,
fractions and text such as `'1/6'`, `'0.25'` or `'0xff'`. Fractions are expanded exactly and
the repeating digits go in parentheses; `fromBase(text, base)` reads that notation back as
an exact `Fraction`. `expansion(value, base)` returns the digit groups `{ negative, integer,
fixed, repeating }`, and `parseInteger` reads decimal text or `0b`/`0o`/`0x` prefixes.

```js
toBase(255, 16);                    // => "ff"
toBase('0xff', 2);                  // => "11111111"
toBase('-7/4', 2);                  // => "-1.11"
toBase('1/6', 10);                  // => "0.1(6)"
toBase('1/10', 2);                  // => "0.0(0011)"
toBase('1/3', 3);                   // => "0.1"
fromBase('0.1(6)', 10).toString();  // => "1/6"
fromBase('0.(9)', 10).toString();   // => "1"
fromBase('-ff', 16).toString();     // => "-255"
expansion('1/7', 10);               // => {"negative":false,"integer":"0","fixed":"","repeating":"142857"}
parseInteger('0b1010').toString();  // => "10"
```

`bits` works on integers (BigInts, safe numbers, or text); negative numbers behave as infinite
two's complement, so `bits.not(5)` is `-6n`. `shl` and `shr` (arithmetic, rounding towards minus
infinity) accept shifts up to 100,000, `popcount` needs a non-negative integer, and
`twos(n, width)` / `untwos(bits)` convert to and from fixed-width two's complement strings.

```js
bits.and(12, 10).toString();        // => "8"
bits.or(12, 10).toString();         // => "14"
bits.xor('0xff', '0b1010').toString();  // => "245"
bits.not(5).toString();             // => "-6"
bits.shl(1, 100).toString();        // => "1267650600228229401496703205376"
bits.shr(-5, 1).toString();         // => "-3"
bits.popcount(255);                 // => 8
bits.twos(-5, 8);                   // => "11111011"
bits.untwos('11111011').toString(); // => "-5"
```

Bad input is a `SyntaxError` (unreadable text or a digit that does not exist in the base) or a
`RangeError` (bad base, shift, width, or an expansion longer than 10,000 digits):

```js
fromBase('2', 2);                   // throws SyntaxError: Invalid digit "2" for base 2 in "2"
toBase(10, 37);                     // throws RangeError: base must be an integer from 2 to 36
toBase('1/100003', 10);             // throws RangeError: Expansion is longer than 10000 digits
bits.twos(200, 8);                  // throws RangeError: 200 does not fit in 8 bits
bits.popcount(-1);                  // throws RangeError: popcount needs a non-negative integer
```

## Continued fractions (`cfrac.mjs`)

```js
import { continuedFraction, fromContinuedFraction, convergents, approximate } from './calc.mjs';
import { sqrtContinuedFraction, pell, formatContinuedFraction, formatPeriodic } from './calc.mjs';
```

`continuedFraction(value)` returns the terms `[a0; a1, a2, ...]` of any rational (a `Fraction`,
number or text such as `'415/93'` or `'3.14159'`) as BigInts: `a0` is the floor, the rest are at
least 1, and the last term is above 1 unless there is only one. `fromContinuedFraction(terms)`
is the inverse and `convergents(value)` lists the successive approximations as exact
`Fraction`s. `formatContinuedFraction` and `parseContinuedFraction` convert to and from the
`[4; 2, 6, 7]` notation.

```js
formatContinuedFraction(continuedFraction('415/93'));    // => "[4; 2, 6, 7]"
formatContinuedFraction(continuedFraction('-7/3'));      // => "[-3; 1, 2]"
formatContinuedFraction(continuedFraction('3.14159'));   // => "[3; 7, 15, 1, 25, 1, 7, 4]"
fromContinuedFraction([4, 2, 6, 7]).toString();          // => "415/93"
convergents('3.14159265').slice(0, 4).map(String);       // => ["3","22/7","333/106","355/113"]
```

`approximate(value, maxDenominator)` returns the closest fraction whose denominator is at most
the limit (it checks the last convergent and the best semiconvergent, and the smaller
denominator wins a tie).

```js
approximate('3.14159265', 1000).toString();   // => "355/113"
approximate('3.14159265', 10).toString();     // => "22/7"
approximate('0.6', 4).toString();             // => "2/3"
approximate('0.6180339887', 100).toString();  // => "55/89"
```

`sqrtContinuedFraction(n)` gives `{ first, period }` for the periodic expansion of the square
root of an integer (the period is empty for perfect squares; periods longer than 100,000 terms
are refused), and `pell(n)` finds the least positive solution `{ x, y }` of `x^2 - n*y^2 = 1`
from the convergents of that expansion.

```js
formatPeriodic(sqrtContinuedFraction(2));    // => "[1; (2)]"
formatPeriodic(sqrtContinuedFraction(23));   // => "[4; (1, 3, 1, 8)]"
formatPeriodic(sqrtContinuedFraction(49));   // => "[7]"
pell(13).x.toString();                      // => "649"
pell(13).y.toString();                      // => "180"
pell(61).x.toString();                       // => "1766319049"
pell(991).x.toString();                      // => "379516400906811930638014896080"
```

Bad input is a `RangeError` (terms below 1, a limit below 1, or a `pell` argument that is not a
positive non-square), a `SyntaxError` for unreadable text, or a `TypeError`:

```js
fromContinuedFraction([1, 0]);   // throws RangeError: terms after the first must be positive integers
approximate('1/3', 0);           // throws RangeError: maxDenominator must be at least 1
pell(4);                         // throws RangeError: n must be a positive non-square integer
parseContinuedFraction('[1;]');  // throws SyntaxError: Invalid continued fraction "[1;]"
```

## Series and recurrences (`series.mjs`)

```js
import { sumSeries, productSeries, closedFormSum, arithmeticSum, geometricSum } from './calc.mjs';
import { recurrenceTerms, nthTerm, characteristicPolynomial } from './calc.mjs';
```

`sumSeries(expression, variable, from, to, { vars })` adds an expression over an integer range
and `productSeries` multiplies it (an empty range gives 0 and 1). The terms are evaluated with
the exact rational evaluator, so the results are `Fraction`s with no rounding. Ranges are limited
to 2,000 terms and results to 100,000 bits.

```js
sumSeries('k^2', 'k', 1, 10).toString();                // => "385"
sumSeries('1/(k*(k+1))', 'k', 1, 99).toString();        // => "99/100"
sumSeries('k*m', 'k', 1, 4, { vars: { m: 2 } }).toString();  // => "20"
productSeries('k', 'k', 1, 20).toString();              // => "2432902008176640000"
productSeries('(k+1)/k', 'k', 1, 9).toString();         // => "10"
```

`closedFormSum(expression, variable = 'k')` finds the polynomial `S(n)` for the sum of a
polynomial expression from 1 to `n` (by exact interpolation); `arithmeticSum(first, difference,
terms)` and `geometricSum(first, ratio)` (the infinite sum, for `|ratio| < 1`) cover the two
classic series.

```js
closedFormSum('k^2').toString('n');         // => "(1/3)*n^3 + (1/2)*n^2 + (1/6)*n"
closedFormSum('k^3').toString('n');         // => "(1/4)*n^4 + (1/2)*n^3 + (1/4)*n^2"
closedFormSum('2*k + 1').toString('n');     // => "n^2 + 2*n"
arithmeticSum(1, 2, 10).toString();         // => "100"
geometricSum(1, '1/2').toString();          // => "2"
geometricSum(3, '-1/3').toString();         // => "9/4"
```

A linear recurrence `a(n) = c1*a(n-1) + c2*a(n-2) + ...` is given by its initial values and its
coefficients. `recurrenceTerms(initial, coefficients, count)` lists the first terms as `Fraction`s,
`nthTerm(initial, coefficients, index)` jumps to one term of an integer recurrence with matrix
powers (a BigInt, even for index 100000), and `characteristicPolynomial(coefficients)` is
`x^k - c1*x^(k-1) - ... - ck`.

```js
recurrenceTerms([0, 1], [1, 1], 10).map(String);      // => ["0","1","1","2","3","5","8","13","21","34"]
recurrenceTerms([2, 1], [1, 1], 7).map(String);       // => ["2","1","3","4","7","11","18"]
nthTerm([0, 1], [1, 1], 100).toString();              // => "354224848179261915075"
nthTerm([2, 5], [5, -6], 40).toString();              // => "12157666558568556577"
characteristicPolynomial([1, 1]).toString();          // => "x^2 - x - 1"
characteristicPolynomial([5, -6]).toString();         // => "x^2 - 5*x + 6"
```

Bad ranges, counts and shapes are a `RangeError`; expressions that cannot be evaluated exactly
keep their `CalcSyntaxError` / `CalcEvalError`:

```js
sumSeries('k', 'k', 1, 5000);                  // throws RangeError: At most 2000 terms are supported
sumSeries('1/(k-2)', 'k', 1, 3);               // throws CalcEvalError: Division by zero
geometricSum(1, 2);                            // throws RangeError: The series diverges (|ratio| must be less than 1)
recurrenceTerms([0, 1], [1], 5);               // throws RangeError: Expected 1 initial values (one per coefficient), got 2
nthTerm([0, 1], [1000000007, 1], 100000);      // throws RangeError: Term is too large to compute
```

## Probability (`probability.mjs`)

```js
import { Distribution } from './calc.mjs';
```

A `Distribution` is an immutable discrete probability distribution whose outcomes and
probabilities are `Fraction`s, so every answer is exact: two dice make a 7 with probability
`1/6`, not `0.16666666666666666`. Build one with `Distribution.dice(count, sides)`,
`binomial(n, p)`, `hypergeometric(population, successes, draws)`, `bernoulli(p)`,
`uniform(values)` or `fromWeights([[value, weight], ...])` (weights are normalised and equal
outcomes merge). `Distribution.parse(text)` reads `2d6`, `d20`, `binomial 10 1/2`,
`hyper 52 13 5`, `bernoulli 1/3` and `uniform 1,2,3`. A distribution may have at most 2,000
outcomes.

```js
const two = Distribution.dice(2, 6);
two.pmf(7).toString();                    // => "1/6"
two.cdf(7).toString();                    // => "7/12"
two.atLeast(10).toString();               // => "1/6"
two.between(6, 8).toString();             // => "4/9"
two.mean().toString();                    // => "7"
two.variance().toString();                // => "35/6"
two.mode().map(String);                   // => ["7"]
two.quantile('1/2').toString();           // => "7"
Distribution.binomial(10, '1/2').pmf(5).toString();   // => "63/256"
Distribution.hypergeometric(52, 13, 5).pmf(0).toString();   // => "2109/9520"
Distribution.parse('d20').mean().toString();          // => "21/2"
```

`probability(predicate)` and `expectation(fn)` take functions of the outcome (a `Fraction`);
`map(fn)` transforms outcomes; `add(other)` is the distribution of the sum of two independent
variables and `times(n)` the sum of `n` copies (`bernoulli(1/2).times(8)` equals
`binomial(8, 1/2)`). `stddev()` is the only approximate result.

```js
two.probability((x) => x.num % 2n === 0n).toString();   // => "1/2"
two.expectation((x) => x.mul(x)).toString();            // => "329/6"
two.map((x) => x.sub(7).abs()).pmf(0).toString();       // => "1/6"
Distribution.dice(1, 4).add(Distribution.bernoulli('1/2')).pmf(3).toString();   // => "1/4"
Distribution.dice(100, 6).mean().toString();            // => "350"
Distribution.uniform([1, 2, 3]);                      // => {"1":"1/3","2":"1/3","3":"1/3"}
```

Bad probabilities and sizes are a `RangeError`, unreadable specifications a `SyntaxError`:

```js
Distribution.binomial(10, 2);          // throws RangeError: p must be between 0 and 1
Distribution.dice(1000, 100);          // throws RangeError: Distribution is too large to compute
Distribution.hypergeometric(10, 11, 3);// throws RangeError: successes must be an integer from 0 to 10
Distribution.parse('lottery');         // throws SyntaxError: Unknown distribution "lottery" (try 2d6, binomial, hypergeometric, bernoulli or uniform)
Distribution.parse('binomial 10');     // throws SyntaxError: usage: binomial <n> <p>
```

## Boolean logic (`logic.mjs`)

```js
import { logic, LogicError } from './calc.mjs';
```

`logic` is a namespace for boolean expressions. The syntax accepts `!` `~` `not`, `&` `&&` `and`,
`^` `xor`, `|` `||` `or`, `->` `=>` `implies` (right-associative) and `<->` `<=>` `==` `iff`, the
constants `true`, `false`, `1` and `0`, and parentheses; from tightest to loosest they bind as
not, and, xor, or, implies, iff. `logic.parseLogic(text)` gives an AST, `logic.formatLogic(ast)`
prints it with the fewest parentheses, `logic.variables(expr)` lists the sorted variable names and
`logic.evaluateLogic(expr, { a: true, b: false })` evaluates it. Every function takes either text
or an AST, and problems are a `LogicError`.

```js
logic.formatLogic(logic.parseLogic('a and (b or not c) -> d'));   // => "a & (b | !c) -> d"
logic.formatLogic(logic.parseLogic('(a -> b) -> c'));             // => "(a -> b) -> c"
logic.variables('c & a | b & a');                                 // => ["a","b","c"]
logic.evaluateLogic('a -> b', { a: true, b: false });             // => false
```

`logic.truthTable(expr)` returns `{ variables, expression, rows: [{ values, result }] }` (the first
variable is the top bit of the row number) and `logic.formatTruthTable(table)` prints it as text.
Tables, minterms and minimisation allow up to 12 variables; the decision functions allow 20.

```js
logic.formatTruthTable(logic.truthTable('a ^ b')).split('\n');   // => ["a b | a ^ b","0 0 | 0","0 1 | 1","1 0 | 1","1 1 | 0"]
logic.isTautology('!(a & b) <-> (!a | !b)');                      // => true
logic.isContradiction('a & !a');                                  // => true
logic.isSatisfiable('a ^ b');                                     // => true
logic.satisfy('a & !b');                                          // => {"a":true,"b":false}
logic.equivalent('a -> b', '!a | b');                             // => true
logic.counterexample('a & b', 'a | b');                           // => {"a":false,"b":true}
logic.minterms('a ^ b');                                          // => [1,2]
```

`logic.simplify(expr)` returns the minimal sum of products (fewest terms, then fewest literals)
found with the Quine-McCluskey method, and `canonicalDNF` / `canonicalCNF` list every true row or
exclude every false row.

```js
logic.simplify('a & b | a & !b');                // => "a"
logic.simplify('a -> b');                        // => "!a | b"
logic.simplify('(a & b) | (!a & c) | (b & c)');  // => "!a & c | a & b"
logic.simplify('a | !a');                        // => "true"
logic.canonicalDNF('a ^ b');                     // => "!a & b | a & !b"
logic.canonicalCNF('a ^ b');                     // => "(a | b) & (!a | !b)"
```

```js
logic.parseLogic('a &');            // throws LogicError: Unexpected end of input at position 3
logic.parseLogic('a $ b');          // throws LogicError: Unexpected character "$" at position 2
logic.evaluateLogic('a & b', {a: true});   // throws LogicError: No value given for variable "b"
```

## Calendar dates (`calendar.mjs`)

```js
import { CalDate, isLeapYear, daysInMonth, easter, calendarMonth } from './calc.mjs';
```

`CalDate` is an immutable date in the proleptic Gregorian calendar (years 1 to 9999) computed
with integers only: no clock and no time zone are involved. `new CalDate(year, month, day)` and
`CalDate.parse('2024-02-29')` (also `2024/2/29`) validate the date, `CalDate.fromDays(n)` and
`toDays()` count days since 1970-01-01, and `fromDate` / `toDate` convert to and from a
JavaScript `Date` (UTC fields). Properties: `weekday` (1 = Monday to 7 = Sunday), `weekdayName`,
`dayOfYear`, `isLeapYear` and `isoWeek()`.

```js
const d = CalDate.parse('2024-02-29');
d.weekdayName;                                   // => "Thursday"
d.dayOfYear;                                     // => 60
d.isoWeek();                                     // => {"year":2024,"week":9}
CalDate.parse('2021-01-03').isoWeek();           // => {"year":2020,"week":53}
CalDate.parse('2024-12-30').isoWeek();           // => {"year":2025,"week":1}
d.toDays();                                      // => 19782
CalDate.fromDays(0).toString();                  // => "1970-01-01"
isLeapYear(1900);                                // => false
daysInMonth(2024, 2);                            // => 29
```

`addDays(n)`, `addMonths(n)` and `addYears(n)` return new dates (month ends are clamped, so
January 31st plus one month is the last day of February). `daysUntil(other)` is the number
of days, `difference(other)` splits the gap into calendar years, months and days (with
`total` and a `negative` flag), and `workdaysUntil(other)` counts Monday to Friday days up to
but not including `other`.

```js
CalDate.parse('2024-01-31').addMonths(1).toString();    // => "2024-02-29"
CalDate.parse('2024-02-29').addYears(1).toString();     // => "2025-02-28"
CalDate.parse('2024-12-31').addDays(1).toString();      // => "2025-01-01"
CalDate.parse('2024-01-01').daysUntil('2024-12-25');    // => 359
CalDate.parse('2024-01-01').difference('2024-12-25');   // => {"years":0,"months":11,"days":24,"total":359,"negative":false}
CalDate.parse('2024-01-01').workdaysUntil('2025-01-01');   // => 262
```

`easter(year)` is the Gregorian Easter Sunday and `calendarMonth(year, month)` prints a month
with weeks starting on Monday.

```js
easter(2024).toString();                         // => "2024-03-31"
easter(2025).toString();                         // => "2025-04-20"
calendarMonth(2024, 2).split('\n');              // => ["   February 2024","Mo Tu We Th Fr Sa Su","          1  2  3  4"," 5  6  7  8  9 10 11","12 13 14 15 16 17 18","19 20 21 22 23 24 25","26 27 28 29"]
```

Impossible dates are a `RangeError`, unreadable text a `SyntaxError`:

```js
CalDate.parse('2023-02-29');           // throws RangeError: Invalid date 2023-02-29: February has 28 days in 2023
CalDate.parse('yesterday');            // throws SyntaxError: Invalid date "yesterday" (expected YYYY-MM-DD)
new CalDate(10000, 1, 1);              // throws RangeError: year must be an integer from 1 to 9999
CalDate.parse('9999-12-31').addDays(1);   // throws RangeError: The date must be between 1-01-01 and 9999-12-31
```

## Numerals (`numerals.mjs`)

```js
import { toRoman, fromRoman, toWords, fromWords, ordinalWords, ordinalSuffix, formatGrouped } from './calc.mjs';
```

Integers may be numbers, BigInts or digit strings. `toRoman(n)` writes 1 to 3999 and `fromRoman(text)`
reads a numeral back (case-insensitive); only the canonical form is accepted, so `IIII`, `IC` and
`VX` are errors.

```js
toRoman(1994);              // => "MCMXCIV"
toRoman(3999);              // => "MMMCMXCIX"
fromRoman('mcmxciv');       // => 1994
```

`toWords(n)` spells out any integer below 10^36 in magnitude (up to decillions), and `{ and: true }`
gives the British style. `fromWords(text)` reads the standard wording back as a BigInt (hyphens
and "and" are optional, `minus` or `negative` may lead); odd wordings such as `twenty thirty`
are rejected rather than guessed at.

```js
toWords(123);                          // => "one hundred twenty-three"
toWords(-42);                          // => "minus forty-two"
toWords(1005, { and: true });          // => "one thousand and five"
toWords(2147483648n);                  // => "two billion one hundred forty-seven million four hundred eighty-three thousand six hundred forty-eight"
toWords(10n ** 33n);                   // => "one decillion"
fromWords('one hundred and one').toString();   // => "101"
fromWords('minus forty-two').toString();       // => "-42"
```

`ordinalWords(n)` and `ordinalSuffix(n)` give `forty-second` and `42nd`, and
`formatGrouped(n, { separator, size })` inserts digit separators.

```js
ordinalWords(42);                      // => "forty-second"
ordinalWords(100);                     // => "one hundredth"
ordinalWords(12);                      // => "twelfth"
ordinalSuffix(11);                     // => "11th"
ordinalSuffix(112);                    // => "112th"
ordinalSuffix(23);                     // => "23rd"
formatGrouped(1234567);                // => "1,234,567"
formatGrouped(123456789, { size: 4, separator: '_' });   // => "1_2345_6789"
```

Out-of-range numbers are a `RangeError` and unreadable text a `SyntaxError`:

```js
toRoman(4000);                         // throws RangeError: Roman numerals cover 1 to 3999
fromRoman('IIII');                     // throws SyntaxError: Invalid Roman numeral "IIII"
toWords(10n ** 36n);                   // throws RangeError: Numbers must be below 10^36 in magnitude
fromWords('twenty thirty');            // throws SyntaxError: "twenty thirty" is not the standard wording of a number (expected "fifty")
fromWords('banana');                   // throws SyntaxError: Unknown word "banana" in "banana"
```

## Graphs (`graph.mjs`)

```js
import { Graph, GraphError } from './calc.mjs';
```

`Graph.parse(text)` reads an edge list separated by commas or newlines: `a-b` and `a-b:2.5` are
undirected edges, `a->b` and `a->b:1/2` directed ones (a graph is one kind or the other), and a
bare name adds an isolated node. Weights are exact `Fraction`s that default to 1; names are
letters, digits and underscores. `new Graph(edges, { directed, nodes })` takes `[from, to, weight]`
triples directly. Graphs are immutable and limited to 1,000 nodes and 10,000 edges; self-loops
and duplicate edges are errors.

```js
const g = Graph.parse('a-b:2, b-c:3, a-c:10, c-d:1/2, e');
g.nodes;                                   // => ["a","b","c","d","e"]
g.neighbors('c');                          // => ["a","b","d"]
g.weight('c', 'd').toString();             // => "1/2"
g.bfs('a');                                // => ["a","b","c","d"]
g.dfs('a');                                // => ["a","b","c","d"]
g.components();                            // => [["a","b","c","d"],["e"]]
g.toString();                              // => "a-b:2, b-c:3, a-c:10, c-d:1/2, e"
```

`shortestPath(from, to)` runs Dijkstra's algorithm with exact weights and returns the distance and
the path (or `null`); `distances(from)` gives every reachable node. Weights must be
non-negative.

```js
g.shortestPath('a', 'd').distance.toString();   // => "11/2"
g.shortestPath('a', 'd').path;                  // => ["a","b","c","d"]
g.shortestPath('a', 'e');                       // => null
Graph.parse('a-b:1/3, b-c:1/6').shortestPath('a', 'c').distance.toString();   // => "1/2"
```

For directed graphs, `topologicalSort()` returns the alphabetically smallest valid order and
`stronglyConnected()` the strongly connected components; `findCycle()` returns a cycle such as
`['a', 'b', 'c', 'a']` (or `null`) for both kinds. For undirected graphs,
`minimumSpanningTree()` (Kruskal) gives `{ edges, weight, trees }` and `bipartition()` returns the
two colour classes, or `null` when there is an odd cycle.

```js
Graph.parse('b->c, a->b, a->d, d->c').topologicalSort();               // => ["a","b","d","c"]
Graph.parse('a->b, b->c, c->a, c->d').stronglyConnected();             // => [["a","b","c"],["d"]]
Graph.parse('a-b, b-c, c-a').findCycle();                              // => ["a","b","c","a"]
Graph.parse('a-b:1, b-c:2, a-c:3, c-d:4').minimumSpanningTree().weight.toString();   // => "7"
Graph.parse('a-b, b-c, c-d').bipartition();                            // => [["a","c"],["b","d"]]
Graph.parse('a-b, b-c, c-a').bipartition();                            // => null
```

Bad input is a `GraphError`:

```js
Graph.parse('a-a');                    // throws GraphError: Self-loops are not supported ("a")
Graph.parse('a-b, a->c');              // throws GraphError: A graph cannot mix directed (->) and undirected (-) edges
Graph.parse('a-b').neighbors('z');     // throws GraphError: Unknown node "z"
Graph.parse('a->b, b->a').topologicalSort();   // throws GraphError: The graph has a cycle, so it has no topological order
Graph.parse('a-b:-1').distances('a');  // throws GraphError: Shortest paths need non-negative weights
```

## Finance (`finance.mjs`)

```js
import { finance, FinanceError } from './calc.mjs';
```

`finance` is a namespace of exact interest and loan arithmetic. Rates are per period and are
`Fraction`s, so a mortgage payment is a true rational number and nothing is lost to rounding
until you display it. `finance.parseRate(text)` reads `5%`, `0.05`, `1/20`, or a yearly rate per
month such as `6%/12` (which is `1/200`); periods are whole numbers up to 1,200.
`finance.roundTo(value, decimals)` rounds half away from zero and `finance.formatMoney(value)`
prints `1,199.10` (options `decimals`, `symbol`, `group`).

```js
finance.parseRate('6%/12').toString();                                // => "1/200"
finance.futureValue(1000, '5%', 10).toString().length > 20;           // => true
finance.formatMoney(finance.futureValue(1000, '5%', 10));             // => "1,628.89"
finance.formatMoney(finance.presentValue(1000, '5%', 10));            // => "613.91"
finance.futureValue(100, '10%', 2).toString();                        // => "121"
finance.formatMoney(1234.5, { symbol: '$' });                         // => "$1,234.50"
finance.roundTo('2.675', 2).toString();                               // => "67/25"
finance.formatMoney(finance.effectiveRate('6%', 12).mul(100), { decimals: 6 });   // => "6.167781"
```

`annuityPayment(principal, rate, periods)` is the level end-of-period payment that repays a
loan, `annuityFutureValue(payment, rate, periods)` what regular saving grows to, and
`loanBalance(principal, rate, periods, paid)` the amount still owed.

```js
const payment = finance.annuityPayment(200000, '6%/12', 360);
finance.formatMoney(payment);                                         // => "1,199.10"
finance.formatMoney(payment.mul(360));                                // => "431,676.38"
finance.formatMoney(finance.loanBalance(200000, '6%/12', 360, 60));   // => "186,108.71"
finance.formatMoney(finance.annuityFutureValue(100, '1%', 12));       // => "1,268.25"
finance.loanBalance(200000, '6%/12', 360, 360).toString();            // => "0"
```

`amortization(principal, rate, periods, { cents })` returns one row per payment
(`{ period, payment, interest, principal, balance }`). The default schedule is exact (up to 360
periods); with `{ cents: true }` the payment and each interest charge are rounded to cents and
the last payment absorbs the difference, like a real loan (up to 1,200 periods).

```js
const rows = finance.amortization(1000, '1%', 3);
rows.map((r) => finance.formatMoney(r.interest));                     // => ["10.00","6.70","3.37"]
rows.map((r) => finance.formatMoney(r.balance));                      // => ["669.98","336.66","0.00"]
finance.amortization(1000, '1%', 3, { cents: true }).map((r) => r.payment.toString());   // => ["17001/50","17001/50","34003/100"]
```

`npv(rate, flows)` is exact (cash flow 0 happens today), while `irr(flows)` finds the rate with zero
net present value by bisection and returns a double.

```js
finance.npv('8%', [-1000, 300, 400, 500]).toString();                 // => "347000/19683"
finance.npv('10%', [-100, 110]).toString();                           // => "0"
Math.round(finance.irr([-100, 110]) * 1e9) / 1e9;                     // => 0.1
```

Bad rates and sizes are a `RangeError` or `SyntaxError`; cash flows with no sign change are a
`FinanceError`:

```js
finance.futureValue(1, '-100%', 1);          // throws RangeError: The rate per period must be greater than -100%
finance.annuityPayment(1000, '5%', 0);       // throws RangeError: periods must be an integer from 1 to 1200
finance.amortization(1000, '1%', 361);       // throws RangeError: An exact schedule is limited to 360 periods (use { cents: true } for longer loans)
finance.parseRate('5%/0');                   // throws RangeError: Cannot divide a rate by 0
finance.irr([1, 2, 3]);                      // throws FinanceError: The cash flows need at least one positive and one negative value
```

## String algorithms (`strings.mjs`)

```js
import { strings } from './calc.mjs';
```

`strings` is a namespace of text algorithms. Strings are compared by Unicode code points, and the
quadratic ones (`levenshtein`, `editOperations`, `lcs`, ...) accept up to 2,000 characters.

`levenshtein(a, b)` is the edit distance (insert, delete, replace); `damerauLevenshtein` also counts a
swap of two adjacent characters as one edit. `editOperations(a, b)` returns a shortest edit script
of `keep` / `replace` / `delete` / `insert` steps and `describeEdits` prints it.

```js
strings.levenshtein('kitten', 'sitting');                    // => 3
strings.levenshtein('flaw', 'lawn');                          // => 2
strings.damerauLevenshtein('teh', 'the');                     // => 1
strings.levenshtein('teh', 'the');                            // => 2
strings.describeEdits(strings.editOperations('kitten', 'sitting'));   // => "k→s, e→i, +g"
strings.describeEdits(strings.editOperations('abc', 'abc'));  // => "(no edits)"
```

`lcs(a, b)` is a longest common subsequence, `longestCommonSubstring(a, b)` the longest shared run
(`{ text, startA, startB }`) and `findAll(pattern, text)` lists every, possibly overlapping, match
position with the Knuth-Morris-Pratt algorithm.

```js
strings.lcs('AGGTAB', 'GXTXAYB');                             // => "GTAB"
strings.longestCommonSubstring('banana', 'ananas');           // => {"text":"anana","startA":1,"startB":0}
strings.findAll('aa', 'aaaa');                                // => [0,1,2]
strings.findAll('abc', 'ababcabc');                           // => [2,5]
```

`isPalindrome(text)` ignores case, spaces and punctuation (`{ strict: true }` compares exactly),
`longestPalindrome(text)` finds the longest palindromic substring, `isAnagram(a, b)` compares letters
and `anagramGroups(words)` collects the words that are anagrams of each other.

```js
strings.isPalindrome('A man, a plan, a canal: Panama');       // => true
strings.isPalindrome('A b', { strict: true });                // => false
strings.longestPalindrome('forgeeksskeegfor');                // => "geeksskeeg"
strings.isAnagram('Dormitory', 'dirty room');                 // => true
strings.anagramGroups(['listen', 'silent', 'enlist', 'google', 'gogole', 'cat']);   // => [["enlist","listen","silent"],["gogole","google"]]
```

`rle` and `unrle` do run-length coding (the text must not contain digits), `caesar(text, shift)` and
`rot13` shift ASCII letters, and `vigenere(text, key, { decrypt })` uses a repeating key
(non-letters pass through without advancing it). `closestMatches(word, candidates, { max,
maxDistance })` suggests the nearest candidates, case-insensitively, nearest first.

```js
strings.rle('aaabcc');                                        // => "3a1b2c"
strings.unrle('3a1b2c');                                      // => "aaabcc"
strings.caesar('Hello, World!', 3);                           // => "Khoor, Zruog!"
strings.rot13('Hello');                                       // => "Uryyb"
strings.vigenere('ATTACKATDAWN', 'LEMON');                    // => "LXFOPVEFRNHR"
strings.vigenere('LXFOPVEFRNHR', 'LEMON', { decrypt: true }); // => "ATTACKATDAWN"
strings.closestMatches('integrte', ['integrate', 'differentiate', 'integer']);   // => ["integrate","integer"]
```

Bad input is a `TypeError` (not a string), `RangeError` (too long, empty pattern, bad key) or
`SyntaxError` (invalid run-length text):

```js
strings.levenshtein('a'.repeat(2001), 'a');   // throws RangeError: a is longer than 2000 characters
strings.findAll('', 'abc');                   // throws RangeError: pattern must not be empty
strings.rle('a1');                            // throws RangeError: Run-length encoding here needs text without digits
strings.unrle('3a1');                         // throws SyntaxError: Invalid run-length text "3a1" (expected pairs like 3a2b)
strings.vigenere('x', 'k3');                  // throws RangeError: key must be a non-empty string of letters
```

## REPL (`repl.mjs`)

```
node tools/r13-c/repl.mjs [--exact]
```

Reads one line at a time from stdin. Results go to stdout and errors go to
stderr as `error: ...`; errors never end the session. The prompt (`> `) and a
banner are shown only when stdin is a terminal, so piped input gives clean
output. In a terminal the arrow keys recall earlier lines.

| Input | Effect |
| --- | --- |
| `expression` | Evaluate and print the result; it is also stored in `ans` |
| `name = expression` | Assign a variable and print `name = value` |
| `f(x, y) = expression` | Define a function and print `defined f(x, y)` |
| `!!` | Repeat the previous line (echoed as `> line`) |
| `!n` | Repeat history entry `n` |
| `:vars` | List variables sorted by name, or `(no variables)` |
| `:history` | List previous lines, numbered from 1 |
| `:fmt expression` | Print the expression normalised by the pretty-printer (not evaluated) |
| `:diff expression [wrt var]` | Print the derivative with respect to `x`, or to `var` |
| `:integrate expression from a to b` | Numeric integral over `x` (`a` and `b` are single tokens, e.g. `0`, `-2`, `p`) |
| `:roots expression [from a to b]` | Roots in `x` (default range -100 to 100) |
| `:matrix op A [B]` | Exact matrix operation: `det`, `trace`, `rank`, `transpose`, `inv`, `rref` take one matrix; `add`, `sub`, `mul` (matrix or number), `solve`, `pow` (integer) take two. Matrices are written inline as `[[1,2],[3,4]]` |
| `:convert quantity to unit` | Convert units, e.g. `:convert 5 km/h to m/s` (prints 10 significant digits, or the exact fraction with `--exact`) |
| `:factor n` | Prime factorization of an integer of any size (`360 = 2^3 * 3^2 * 5`, `97 is prime`) |
| `:gcd a b ...` / `:lcm a b ...` | Greatest common divisor / least common multiple of two or more integers |
| `:poly op p` | Exact polynomial operation: `expand`, `factor`, `roots`, `diff`, `int` take a polynomial; `eval p at x`; `gcd` and `div` take two separated by `;` |
| `:complex expr` | Exact complex arithmetic (Gaussian rationals); `i` is the imaginary unit, `sqrt` is exact when the root is a Gaussian rational, `f(z) = ...` defines functions, plus `conj`, `re`, `im`, `norm` |
| `:fit [degree n] x,y; x,y; ... [at x]` | Exact least-squares fit (default degree 1): prints the equation and `r^2`, plus the exact prediction at `x` if given |
| `:base number to base` / `:base text from base` | Convert between bases 2-36 (or `bin`, `oct`, `dec`, `hex`); fractions print repeating digits in parentheses, e.g. `1/6` is `0.1(6)` |
| `:bits op a [b]` | Bit operations on integers (decimal, `0b`, `0o`, `0x`): `and`, `or`, `xor`, `shl`, `shr` take two; `not`, `popcount`, `untwos` take one; `twos a width` |
| `:cf op argument` | Continued fractions: `expand 415/93`, `convergents 415/93`, `value [4; 2, 6, 7]`, `sqrt 23` (periodic), `approx 3.14159 max 1000` (best fraction with denominator up to the limit), `pell 61` |
| `:series op ...` | Exact series: `sum expr for k from a to b`, `product expr for k from a to b`, `closed expr [for k]` (formula for the sum from 1 to n), `recur a0,a1 by c1,c2 term n` or `first n`, `geom first ratio` (infinite sum), `arith first difference terms` |
| `:prob [table] dist [at x]` | Exact probabilities: `dist` is `2d6`, `binomial n p`, `hyper N K n`, `bernoulli p` or `uniform a,b,c`; prints the mean and variance, `P(X = x)`, `P(X <= x)` and `P(X >= x)` with `at x`, or the whole table with `table` |
| `:logic op expr` | Boolean logic: `table`, `simplify`, `check` (tautology / contradiction / satisfiable), `dnf`, `cnf` take one expression; `equiv e1 ; e2` compares two |
| `:date op ...` | Calendar: `info date`, `add date n day\|week\|month\|year`, `diff date date`, `workdays date date`, `cal year month`, `easter year` (dates are `YYYY-MM-DD`) |
| `:num op x` | Numerals: `roman` and `words` convert an integer to text or text back to a number; `ordinal n` prints `42nd (forty-second)`; `group n` inserts thousands separators |
| `:graph op edges [; args]` | Graph algorithms on an edge list such as `a-b:2, b-c:3` or `a->b, b->c`: `path edges ; from to`, `bfs edges ; start`, `dfs edges ; start`, and `components`, `scc`, `topo`, `mst`, `cycle`, `bipartite` (no arguments) |
| `:finance op args` | Loans and interest (rates like `5%` or `6%/12`): `fv`, `pv`, `pmt principal rate periods`, `balance principal rate periods paid`, `schedule principal rate periods [rows]`, `npv rate flows`, `irr flows`, `effective nominal m` |
| `:text op a [; b]` | String algorithms: `distance`, `diff`, `lcs`, `substring`, `anagram` take two texts separated by `;`; `find pattern ; text`; `palindrome`, `rle`, `unrle`, `rot13` take one text; `caesar text ; shift`, `vigenere` / `unvigenere text ; key`; `suggest word ; candidates` |
| `:plot expr[; expr ...] [from a to b]` | ASCII plot in `x` (default range -10 to 10); `;` separates several expressions |
| `:help` | Show help |
| `:quit` | Exit (end of input also exits, with status 0) |

Results are shown with 15 significant digits so floating-point noise stays
hidden (`0.1 + 0.2` prints `0.3`); `ans` keeps the exact value.

With `--exact` the REPL uses exact rational arithmetic (see above): results print as
`3/10` or `5`, variables and `ans` hold fractions, and `:vars` lists them the same way.
An unknown option prints a usage error and exits with status 1.

A session (this is the input on the first lines, the output below it):

```
$ node tools/r13-c/repl.mjs <<'EOF'
1 + 2 * 3
sqrt(16) + max(1, 2, 3)
x = 5
y = x * 2
x + y
ans * 2
f(x) = x * 2
g(a, b) = f(a) + b
g(1, 10)
0.1 + 0.2
:vars
EOF
7
7
x = 5
y = 10
15
30
defined f(x)
defined g(a, b)
12
0.3
ans = 0.3
x = 5
y = 10
```

History:

```
$ node tools/r13-c/repl.mjs <<'EOF'
10 + 1
20 + 2
!1
!!
:history
EOF
11
22
> 10 + 1
11
> 10 + 1
11
1: 10 + 1
2: 20 + 2
3: 10 + 1
4: 10 + 1
```

Normalising an expression with `:fmt`:

```
$ node tools/r13-c/repl.mjs <<'EOF'
:fmt (1+2)*3
:fmt 2^(3^2)
:fmt f(x,y)=((x))+y
EOF
(1 + 2) * 3
2 ^ 3 ^ 2
f(x, y) = x + y
```

Derivatives with `:diff`:

```
$ node tools/r13-c/repl.mjs <<'EOF'
:diff x^2 + 3*x + 1
:diff sin(2*x)
:diff t^3 wrt t
EOF
2 * x + 3
2 * cos(2 * x)
3 * t ^ 2
```

Numeric integrals and roots use the session's variables and functions, and print 10
significant digits:

```
$ node tools/r13-c/repl.mjs <<'EOF'
p = 3.141592653589793
:integrate sin(x) from 0 to p
:integrate x^2 from 0 to 3
:roots x^2 - 2
:roots sin(x) from 0 to 7
:roots x^2 + 1
EOF
p = 3.14159265358979
2
9
-1.414213562, 1.414213562
0, 3.141592654, 6.283185307
(no roots)
```

Plots use the session's variables and functions too:

```
$ node tools/r13-c/repl.mjs <<'EOF'
:plot sin(x); cos(x) from -6 to 6
EOF
  0.999 o    ****                   oooo    ****                   o
         o  *    *                 o  | o **    *                 o
          o*      *               o   |  o       *               o
          *o       *             o    |   o       *             o
         *  o       *           o     | *  o       *           o
        *    o                 o      |*    o                 o
                     *                *             *
        ------o-------*-------o-------+------o-------*-------o------
               o       *     o       *|       o       *     o
                o           o       * |        o           o       *
                        *          *  |                *          *
                 o       * o          |         o       * o      *
                  o       o       *   |          o       o      *
                   oo   oo *    **    |           oo   oo *    *
-0.9999              ooo    ****      |             ooo    ****
        -6                                                         6
* sin(x)   o cos(x)
```

Exact matrices with `:matrix` (results are fractions; errors go to stderr):

```
$ node tools/r13-c/repl.mjs <<'EOF' 2>&1
:matrix det [[1, 2], [3, 4]]
:matrix inv [[4,7],[2,6]]
:matrix mul [[1,2],[3,4]] 1/2
:matrix pow [[1,1],[1,0]] 10
:matrix solve [[2,1],[1,3]] [[3],[5]]
:matrix inv [[1,2],[2,4]]
EOF
-2
[  3/5  -7/10 ]
[ -1/5    2/5 ]
[ 1/2  1 ]
[ 3/2  2 ]
[ 89  55 ]
[ 55  34 ]
[ 4/5 ]
[ 7/5 ]
error: Matrix is singular
```

Unit conversion with `:convert`:

```
$ node tools/r13-c/repl.mjs <<'EOF' 2>&1
:convert 5 km to mi
:convert 100 degC to degF
:convert 90 km/h to m/s
:convert 1 kW*h to J
:convert 5 km to kg
:convert 1 kmi to m
EOF
3.106855961 mi
212 degF
25 m/s
3600000 J
error: Cannot convert km to kg (length vs mass)
error: Unit "mi" does not take a prefix ("kmi")
```

Integer tools:

```
$ node tools/r13-c/repl.mjs <<'EOF' 2>&1
:factor 360
:factor 97
:factor 600851475143
:factor 18446744073709551617
:gcd 84 126 210
:lcm 4 6 10
:factor 0
EOF
360 = 2^3 * 3^2 * 5
97 is prime
600851475143 = 71 * 839 * 1471 * 6857
18446744073709551617 = 274177 * 67280421310721
42
60
error: n must be at least 1
```

Polynomials with `:poly`:

```
$ node tools/r13-c/repl.mjs <<'EOF' 2>&1
:poly expand (x-1)*(x+2)^2
:poly factor x^4 - 1
:poly roots 6*x^3 - 7*x^2 + 1
:poly roots x^2 - 2
:poly eval x^2 - 3*x + 2 at 5
:poly div x^3 - 1; x - 1
:poly gcd (x-1)*(x-2); (x-2)*(x-3)
:poly expand 1/x
EOF
x^3 + 3*x^2 - 4
(x + 1)*(x - 1)*(x^2 + 1)
-1/3, 1/2, 1
(no rational roots)
12
quotient: x^2 + x + 1
remainder: 0
x - 2
error: A polynomial can only be divided by a nonzero constant
```

Complex numbers with `:complex`:

```
$ node tools/r13-c/repl.mjs <<'EOF' 2>&1
:complex (1+2*i)*(3-i)
:complex sqrt(-4)
:complex sqrt(3+4*i)
:complex (-2 + sqrt(2^2 - 4*1*5))/2
:complex f(z) = z^2 + 1
:complex f(i)
:complex (1+i)^-1
:complex (1+i)^8
:complex norm(3+4*i)
:complex sqrt(2)
EOF
5 + 5*i
2*i
2 + i
-1 + 2*i
defined f(z)
0
1/2 - 1/2*i
16
25
error: sqrt(2) is not a Gaussian rational
```

Least-squares fits with `:fit`:

```
$ node tools/r13-c/repl.mjs <<'EOF' 2>&1
:fit 1,2; 2,4; 3,7; 4,8
:fit 0,1; 1,3; 2,5 at 10
:fit degree 2 1,1; 2,4; 3,9 at 10
:fit degree 0 1,2; 2,4; 3,9
:fit 1,1; 1,2
:fit 1,2; 3
EOF
y = (21/10)*x
r^2 = 63/65 (0.969231)
y = 2*x + 1
r^2 = 1
at 10: 21
y = x^2
r^2 = 1
at 10: 100
y = 5
r^2 = 0
error: A degree 1 fit needs at least 2 distinct x values
error: Invalid point "3" (expected "x, y")
```

Bases and bits with `:base` and `:bits`:

```
$ node tools/r13-c/repl.mjs <<'EOF' 2>&1
:base 255 to hex
:base ff from 16
:base 1/6 to 10
:base 1/7 to 10
:base 0.1(6) from 10
:base -7/4 to 2
:base 12 to 40
:bits and 12 10
:bits xor 0xff 0b1010
:bits not 5
:bits shr -5 1
:bits popcount 255
:bits twos -5 8
:bits untwos 11111011
:bits twos 200 8
EOF
ff
255
0.1(6)
0.(142857)
1/6
-1.11
error: base must be an integer from 2 to 36
8 = 0b1000
245 = 0b11110101
-6 = -0b110
-3 = -0b11
8
11111011
-5
error: 200 does not fit in 8 bits
```

Continued fractions with `:cf`:

```
$ node tools/r13-c/repl.mjs <<'EOF' 2>&1
:cf expand 415/93
:cf expand 3.14159
:cf convergents 415/93
:cf value [4; 2, 6, 7]
:cf sqrt 23
:cf approx 3.14159265 max 1000
:cf pell 61
:cf pell 4
:cf value [1; 0]
EOF
[4; 2, 6, 7]
[3; 7, 15, 1, 25, 1, 7, 4]
4, 9/2, 58/13, 415/93
415/93
[4; (1, 3, 1, 8)]
355/113
x = 1766319049, y = 226153980
error: n must be a positive non-square integer
error: terms after the first must be positive integers
```

Series and recurrences with `:series`:

```
$ node tools/r13-c/repl.mjs <<'EOF' 2>&1
:series sum k^2 for k from 1 to 10
:series sum 1/(k*(k+1)) for k from 1 to 99
:series product k for k from 1 to 20
:series closed k^2
:series closed 2*j+1 for j
:series recur 0,1 by 1,1 first 10
:series recur 0,1 by 1,1 term 100
:series geom 1 1/2
:series arith 1 2 10
:series geom 1 2
:series sum k
EOF
385
99/100
2432902008176640000
S(n) = (1/3)*n^3 + (1/2)*n^2 + (1/6)*n
S(n) = n^2 + 2*n
0, 1, 1, 2, 3, 5, 8, 13, 21, 34
354224848179261915075
2
100
error: The series diverges (|ratio| must be less than 1)
error: usage: :series sum <expression> for <name> from <a> to <b>
```

Probability with `:prob`:

```
$ node tools/r13-c/repl.mjs <<'EOF' 2>&1
:prob 2d6 at 7
:prob binomial 10 1/2 at 5
:prob table d4
:prob hyper 52 13 5 at 0
:prob uniform 1,2,3
:prob binomial 10 2
:prob foo
EOF
P(X = 7) = 1/6
P(X <= 7) = 7/12
P(X >= 7) = 7/12
mean = 7, variance = 35/6
P(X = 5) = 63/256
P(X <= 5) = 319/512
P(X >= 5) = 319/512
mean = 5, variance = 5/2
1: 1/4
2: 1/4
3: 1/4
4: 1/4
P(X = 0) = 2109/9520
P(X <= 0) = 2109/9520
P(X >= 0) = 1
mean = 5/4, variance = 235/272
mean = 2, variance = 2/3
error: p must be between 0 and 1
error: Unknown distribution "foo" (try 2d6, binomial, hypergeometric, bernoulli or uniform)
```

Boolean logic with `:logic`:

```
$ node tools/r13-c/repl.mjs <<'EOF' 2>&1
:logic table a & !b
:logic simplify a & b | a & !b
:logic simplify a -> b
:logic check a | !a
:logic check a & b
:logic equiv a -> b ; !a | b
:logic equiv a & b ; a | b
:logic dnf a ^ b
:logic cnf a ^ b
:logic table a &
EOF
a b | a & !b
0 0 | 0
0 1 | 0
1 0 | 1
1 1 | 0
a
!a | b
tautology (always true)
satisfiable: true for 1 of 4 assignments, e.g. a=1, b=1
equivalent
not equivalent: they differ at a=0, b=1
!a & b | a & !b
(a | b) & (!a | !b)
error: Unexpected end of input at position 3
```

Dates with `:date`:

```
$ node tools/r13-c/repl.mjs <<'EOF' 2>&1
:date info 2024-02-29
:date add 2024-01-31 1 month
:date add 2024-12-31 2 weeks
:date diff 2024-01-01 2024-12-25
:date diff 2024-12-25 2024-01-01
:date workdays 2024-01-01 2024-01-08
:date cal 2024 2
:date easter 2024
:date info 2023-02-29
EOF
Thursday 2024-02-29, day 60 of 366, ISO week 2024-W09
2024-02-29
2025-01-14
359 days (11 months, 24 days)
-359 days (earlier by 11 months, 24 days)
5
   February 2024
Mo Tu We Th Fr Sa Su
          1  2  3  4
 5  6  7  8  9 10 11
12 13 14 15 16 17 18
19 20 21 22 23 24 25
26 27 28 29
2024-03-31
error: Invalid date 2023-02-29: February has 28 days in 2023
```

Numerals with `:num`:

```
$ node tools/r13-c/repl.mjs <<'EOF' 2>&1
:num roman 1994
:num roman MCMXCIV
:num words 123
:num words one hundred twenty-three
:num words minus forty-two
:num ordinal 42
:num group 1234567
:num roman 4000
:num words twenty thirty
EOF
MCMXCIV
1994
one hundred twenty-three
123
-42
42nd (forty-second)
1,234,567
error: Roman numerals cover 1 to 3999
error: "twenty thirty" is not the standard wording of a number (expected "fifty")
```

Graphs with `:graph`:

```
$ node tools/r13-c/repl.mjs <<'EOF' 2>&1
:graph path a-b:2, b-c:3, a-c:10, c-d:1/2 ; a d
:graph path a-b, c-d ; a d
:graph bfs a-b, a-c, b-d ; a
:graph components a-b, c-d, e
:graph scc a->b, b->c, c->a, c->d
:graph topo b->c, a->b, a->d, d->c
:graph mst a-b:1, b-c:2, a-c:3, d
:graph cycle a-b, b-c, c-a
:graph bipartite a-b, b-c, c-a
:graph topo a->b, b->a
EOF
a -> b -> c -> d (distance 11/2)
no path from a to d
a, b, c, d
{a, b}
{c, d}
{e}
{a, b, c}
{d}
a, b, d, c
a-b (1)
b-c (2)
total weight: 3 (a forest of 2 trees)
cycle: a - b - c - a
not bipartite (it has an odd cycle)
error: The graph has a cycle, so it has no topological order
```

Loans and interest with `:finance`:

```
$ node tools/r13-c/repl.mjs <<'EOF' 2>&1
:finance fv 1000 5% 10
:finance pmt 200000 6%/12 360
:finance balance 200000 6%/12 360 60
:finance schedule 1000 1% 3
:finance npv 8% -1000,300,400,500
:finance irr -100,110
:finance effective 6% 12
:finance irr 1,2
EOF
1,628.89
payment: 1,199.10
total paid: 431,676.38
total interest: 231,676.38
186,108.71
n  payment  interest  principal  balance
1   340.02     10.00     330.02   669.98
2   340.02      6.70     333.32   336.66
3   340.03      3.37     336.66     0.00
17.63
10.0000% per period
6.167781%
error: The cash flows need at least one positive and one negative value
```

Strings with `:text`:

```
$ node tools/r13-c/repl.mjs <<'EOF' 2>&1
:text distance kitten ; sitting
:text diff kitten ; sitting
:text lcs AGGTAB ; GXTXAYB
:text find aa ; aaaa
:text palindrome A man, a plan, a canal: Panama
:text palindrome babad
:text rle aaabcc
:text caesar Hello, World! ; 3
:text vigenere ATTACKATDAWN ; LEMON
:text suggest pln ; plot plan poly
:text rle a1
EOF
3 (with swaps: 3)
3 edits: k→s, e→i, +g
"GTAB"
3 matches at 0, 1, 2
yes
no (longest palindromic substring: "bab")
3a1b2c
Khoor, Zruog!
LXFOPVEFRNHR
plan
error: Run-length encoding here needs text without digits
```

Exact mode:

```
$ node tools/r13-c/repl.mjs --exact <<'EOF' 2>&1
0.1 + 0.2
1/3 + 1/6
x = 2/3
x * 3
2^0.5
:vars
EOF
3/10
1/2
x = 2/3
2
error: Exponent 1/2 is not an integer (exact mode needs integer exponents)
ans = 2
x = 2/3
```

Errors are reported and the session carries on:

```
$ node tools/r13-c/repl.mjs <<'EOF' 2>&1
1 / 0
nope + 1
:bogus
2 + 2
:quit
3 + 3
EOF
error: Division by zero
error: Undefined variable "nope"
error: unknown command ":bogus" (try :help)
4
```

Help:

```
$ node tools/r13-c/repl.mjs <<'EOF'
:help
EOF
Enter an expression to evaluate it, e.g. 2*(3+4) or sqrt(16) + max(1, 2, 3).
  name = expr      assign a variable (the last result is always in "ans")
  f(x, y) = expr   define a function
  !!               repeat the previous line
  !n               repeat history entry n
Commands:
  :vars            list variables
  :history         list previous lines
  :fmt expr        print expr normalised (minimal parentheses)
  :diff expr       derivative of expr with respect to x (or: :diff expr wrt t)
  :integrate e from a to b   integral of e (in x) from a to b
  :roots e [from a to b]     roots of e (in x); default range -100 to 100
  :plot e [from a to b]      ASCII plot of e (in x), default -10 to 10; use ; for several
  :matrix op A [B]           exact matrix op, e.g. :matrix inv [[1,2],[3,4]]
  :convert 5 km/h to m/s     convert units (exact; prints an exact fraction with --exact)
  :factor n                  prime factorization of an integer (any size)
  :poly op p                 exact polynomials: expand factor roots diff int eval gcd div
  :complex expr              exact complex arithmetic; i is the imaginary unit
  :fit [degree n] x,y; ...   exact least-squares fit, e.g. :fit 1,2; 2,4; 3,7 [at 10]
  :base 1/6 to 3 | ff from 16   convert between bases 2-36 (repeating digits in parentheses)
  :bits op a [b]             and or xor not shl shr popcount twos untwos on integers
  :cf op arg                 continued fractions: expand convergents value sqrt approx pell
  :series op ...             exact sums: sum product closed recur geom arith (see README)
  :prob [table] dist [at x]  exact probabilities, e.g. :prob 2d6 at 7, :prob binomial 10 1/2
  :logic op expr             boolean logic: table simplify check equiv dnf cnf, e.g. :logic table a & !b
  :date op ...               calendar: info add diff workdays cal easter, e.g. :date add 2024-01-31 1 month
  :num op x                  numerals: roman words ordinal group, e.g. :num roman 1994 (text converts back)
  :graph op edges [; args]   graphs: path bfs dfs components scc topo mst cycle bipartite, e.g. :graph path a-b:2, b-c:3 ; a c
  :finance op args           loans and interest: fv pv pmt balance schedule npv irr effective, e.g. :finance pmt 200000 6%/12 360
  :text op a [; b]           strings: distance diff lcs substring find palindrome anagram rle unrle caesar rot13 vigenere suggest
  :gcd a b ...               greatest common divisor (:lcm for the least common multiple)
  :help            show this help
  :quit            exit
Options (on the command line):
  --exact          exact rational arithmetic: 0.1 + 0.2 is 3/10
```

## Statistics (`stats.mjs`, `cli.mjs`)

```js
import { mean, median, mode, variance, stddev, percentile, histogram } from './stats.mjs';
```

```js
mean([1, 2, 3, 4]);                              // => 2.5
median([4, 1, 3, 2]);                            // => 2.5
mode([3, 1, 3, 1, 2]);                           // => [1,3]
variance([2, 4, 4, 4, 5, 5, 7, 9]);              // => 4
stddev([2, 4, 4, 4, 5, 5, 7, 9]);                // => 2
percentile([10, 20, 30, 40], 25);                // => 17.5
histogram([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 2); // => [{"from":0,"to":5,"count":5},{"from":5,"to":10,"count":6}]
```

`variance` and `stddev` are population statistics (divide by n). `mode` returns
every tied value in ascending order. `percentile` takes `p` from 0 to 100 and
interpolates linearly. All functions throw `RangeError` for an empty array and
`TypeError` for non-arrays or non-number entries.

```
$ node tools/r13-c/cli.mjs 1 2 3 4
{
  "count": 4,
  "mean": 2.5,
  "median": 2.5,
  "mode": [
    1,
    2,
    3,
    4
  ],
  "variance": 1.25,
  "stddev": 1.118033988749895,
  "percentiles": {
    "p25": 1.75,
    "p50": 2.5,
    "p75": 3.25
  }
}
```

## Tests

```
node --test tools/r13-c
```

`package.json` points `"main"` at `index.test.mjs`, which imports every test file,
because Node 24 treats a directory argument as a module path. The glob form
`node --test 'tools/r13-c/*.test.mjs'` also works but runs each suite twice,
since it matches `index.test.mjs` as well.
