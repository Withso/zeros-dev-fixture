# r13-a

Small dependency-free JavaScript (ES modules) utilities, tested on Node 24.

| File | What it is |
| --- | --- |
| `calc.mjs` | Expression calculator library and public entry point (re-exports the modules below, adds `calc` and `Calculator`) |
| `lexer.mjs` | Tokenizer: source text to tokens |
| `parser.mjs` | Recursive-descent parser: tokens to AST |
| `evaluator.mjs` | Evaluator: AST to number, built-in functions |
| `errors.mjs` | `CalcError`, shared by the lexer, parser and evaluator |
| `number-theory.mjs` | BigInt number theory: gcd/lcm, modular arithmetic, primes, factorization, CRT, binomials, continued fractions |
| `units.mjs` | Exact unit conversion: `convert`, `Quantity`, SI prefixes, compound units, temperature scales |
| `matrix.mjs` | `Matrix`: exact matrices (determinant, inverse, row reduction, rank, null space, linear solve) |
| `polynomial.mjs` | `Polynomial`: exact polynomial arithmetic, division, GCD, rational roots, factoring, `expand` |
| `calendar.mjs` | Gregorian date arithmetic: day counts, weekdays, ISO weeks, Easter, business days, ages |
| `strings.mjs` | Edit distance and scripts, LCS, KMP search, Z function, palindromes, fuzzy matching |
| `markov.mjs` | `MarkovChain`: exact stationary distributions, absorption probabilities, hitting and return times |
| `logic.mjs` | Boolean logic: parsing, truth tables, equivalence, canonical forms, minimal sums of products (Quine-McCluskey) |
| `interval.mjs` | Exact `Interval` arithmetic, rigorous `enclosure` of expressions, certified `refineRoot` and `isolateRoots` |
| `linprog.mjs` | Exact linear programming: two-phase simplex over `Fraction`s (Bland's rule, no cycling) |
| `combinatorics.mjs` | Lazy permutations, combinations and partitions; exact Stirling, Bell, Catalan numbers; permutation ranking |
| `graph.mjs` | `Graph`: exact-weight shortest paths, spanning trees, components, topological order |
| `geometry.mjs` | Exact plane geometry: `Point`, polygon area and centroid, convex hull, point in polygon, intersections, circumcircle |
| `formatting.mjs` | Exact radix expansions with repeating digits, Roman numerals, English words and ordinals |
| `probability.mjs` | Exact binomial, hypergeometric and geometric probabilities, finite `Distribution`s, the normal distribution |
| `complex.mjs` | `Complex`: exact complex numbers, `quadraticRoots`, `evaluateAt` |
| `regression.mjs` | Covariance, correlation, `linearRegression`, exact `fitPolynomial` and `rSquared` |
| `calculus.mjs` | `integrate` (adaptive Simpson) and `taylor` / `taylorSeries` (exact Taylor polynomials) |
| `tools.mjs` | The REPL's analysis commands (`:fmt`, `:d`, `:solve`, `:table`, `:plot`, `:int`, `:taylor`, `:expand`, `:roots`, `:convert`, `:factor`, `:prime`, `:gcd`, `:lcm`) |
| `plot.mjs` | `sample`, `table` and `plot`: tables and ASCII graphs of expressions |
| `solve.mjs` | Free-variable analysis, `compile`, and numeric root finding (`bisect`, `newton`, `findRoots`) |
| `derivative.mjs` | Symbolic differentiation and algebraic simplification of ASTs |
| `format.mjs` | Pretty-printer: AST back to source text with minimal parentheses |
| `fraction.mjs` | `Fraction`: exact rationals with BigInt numerator and denominator |
| `exact.mjs` | Exact-arithmetic backend the evaluator uses in exact mode |
| `repl.mjs` | Interactive REPL over `calc.mjs` |
| `stats.mjs` | `mean`, `median`, `mode`, `variance`, `stddev`, `percentile`, `histogram`, `range`, `iqr` |
| `cli.mjs` | Prints all statistics for the numbers given as arguments, as JSON |
| `*.test.mjs` | `node:test` tests for each of the above |

Run every test with:

```
node --test tools/r13-a/*.test.mjs
```

(`node --test tools/r13-a` does not work on Node 24, which treats the folder as a file.)

## Calculator (`calc.mjs`)

### Grammar

```
statement  = definition | expr
definition = IDENT "(" [ IDENT { "," IDENT } ] ")" "=" expr
expr       = term    { ("+" | "-") term }
term       = unary   { ("*" | "/") unary }
unary      = ("-" | "+") unary | power
power      = primary [ "^" unary ]
primary    = NUMBER | IDENT | call | "(" expr ")"
call       = IDENT "(" [ expr { "," expr } ] ")"
```

Tokens:

- `NUMBER`: `42`, `3.14`, `.5`, `5.`, and exponents such as `1e3` or `2.5E-2`.
- `IDENT`: `[A-Za-z_][A-Za-z0-9_]*`. An identifier directly followed by `(` (whitespace allowed) is a function call; otherwise it is a variable.
- Operators and punctuation: `+ - * / ^ ( ) , =`. Whitespace is ignored. Anything else is an error.

Precedence, from loosest to tightest: `+ -`, then `* /`, then unary `- +`, then `^`.

- `+ - * /` are left-associative: `10 - 4 - 3` is `(10 - 4) - 3`.
- `^` is right-associative: `2 ^ 3 ^ 2` is `2 ^ (3 ^ 2)`.
- Unary minus binds looser than `^`, so `-2 ^ 2` is `-(2 ^ 2)`. A unary operator is still allowed in an exponent: `2 ^ -1`.
- There is no implicit multiplication: `2x` and `(1)(2)` are errors.
- `=` is only valid in a function definition. `parse` accepts expressions only; use `parseStatement` or `Calculator#run` for definitions.

```js
import { calc, parse, tokenize } from './calc.mjs';

calc('1 + 2 * 3');                    // => 7
calc('(1 + 2) * 3');                  // => 9
calc('10 - 4 - 3');                   // => 3
calc('2 ^ 3 ^ 2');                    // => 512
calc('-2 ^ 2');                       // => -4
calc('(-2) ^ 2');                     // => 4
calc('2 ^ -1');                       // => 0.5
calc('1e3 + .5');                     // => 1000.5
calc('x * 2 + y', { x: 4, y: 1 });    // => 9

tokenize('2*x').map((t) => `${t.type}:${t.value}`);   // => ['number:2', 'op:*', 'ident:x', 'eof:']
parse('1 + 2 * 3');   // => { type: 'binary', op: '+', left: { type: 'num', value: 1 }, right: { type: 'binary', op: '*', left: { type: 'num', value: 2 }, right: { type: 'num', value: 3 } } }
```

### Built-in functions

| Function | Arguments | Result |
| --- | --- | --- |
| `sin(x)` | exactly 1 | sine, `x` in radians |
| `cos(x)` | exactly 1 | cosine, `x` in radians |
| `sqrt(x)` | exactly 1 | square root |
| `min(a, b, ...)` | 1 or more | smallest argument |
| `max(a, b, ...)` | 1 or more | largest argument |

There are no built-in constants, so pass `pi` yourself as a variable if you need it.

```js
import { calc } from './calc.mjs';

calc('sqrt(16)');                          // => 4
calc('cos(0)');                            // => 1
calc('sin(0)');                            // => 0
calc('max(3, 1, 2)');                      // => 3
calc('min(8)');                            // => 8
calc('sqrt(max(9, 16))');                  // => 4
calc('sin(x)', { x: Math.PI / 2 });        // => 1
calc('max(a, b, -a)', { a: 3, b: 1 });     // => 3
```

### User-defined functions

A `Calculator` keeps variables and function definitions between statements. `run` returns the value of an expression, or `undefined` for a definition.

```js
import { Calculator } from './calc.mjs';

const c = new Calculator({ rate: 0.5 });
c.run('area(w, h) = w * h');           // => undefined
c.run('area(3, 4)');                   // => 12
c.run('hyp(a, b) = sqrt(a^2 + b^2)');  // => undefined
c.run('hyp(3, 4)');                    // => 5
c.run('answer() = 42');                // => undefined
c.run('answer() + 1');                 // => 43
c.run('scaled(x) = x * rate');         // => undefined
c.run('scaled(10)');                   // => 5
```

Rules:

- A function body sees its own parameters plus the caller's variables. Parameters shadow variables of the same name and do not leak out of the call.
- Arguments are evaluated in the caller's scope, left to right.
- Functions are looked up when called, so a function may refer to one defined later. Defining a name again replaces the old definition.
- Built-in names cannot be redefined and parameter names must be unique.
- Argument counts are checked exactly for user functions.
- The language has no conditionals, so recursion cannot terminate; calls nested deeper than 100 raise an error instead of overflowing the stack.
- Functions and variables are separate namespaces: `f + 1` is an undefined variable even if `f` is a function.

```js
import { Calculator, parseStatement } from './calc.mjs';

parseStatement('f(x) = x*2');   // => { type: 'define', name: 'f', params: ['x'], body: { type: 'binary', op: '*', left: { type: 'var', name: 'x' }, right: { type: 'num', value: 2 } } }

const c = new Calculator({ x: 100 });
c.run('f(x) = x + 1');       // => undefined
c.run('f(1)');               // => 2
c.run('x');                  // => 100
c.run('f(x) = x * 10');      // => undefined
c.run('f(1)');               // => 10
c.run('outer(n) = later(n) + 1');   // => undefined
c.run('later(n) = n * 2');          // => undefined
c.run('outer(5)');                  // => 11
```

You can also pass functions straight to `evaluate` and `calc` as a table of `{ params, body }` (body is a parsed AST):

```js
import { calc, parse } from './calc.mjs';

calc('double(4) + 1', {}, { double: { params: ['x'], body: parse('x * 2') } });   // => 9
```

### API

| Export | Description |
| --- | --- |
| `tokenize(src)` | Returns tokens `{ type, value, pos }`, ending with an `eof` token. Types: `number`, `ident`, `op`, `lparen`, `rparen`, `comma`, `assign`, `eof`. |
| `parse(src)` | Parses an expression into an AST: `num`, `var`, `unary`, `binary` or `call` nodes. |
| `parseStatement(src)` | Like `parse`, but also accepts `f(x) = ...` and returns a `define` node. |
| `evaluate(ast, vars = {}, funcs = {}, options = {})` | Evaluates an AST. `vars` maps names to numbers; `funcs` maps names to `{ params, body }`. `{ exact: true }` switches to exact arithmetic. |
| `calc(src, vars = {}, funcs = {}, options = {})` | `parse` then `evaluate`. |
| `new Calculator(vars = {}, options = {})` | Holds `vars` and user functions; methods `run(src)` and `define(name, params, body)`. |
| `Fraction` | Exact rational number, see [Exact mode](#exact-mode). |
| `Matrix` | Exact matrix with Fraction entries, see [Matrices](#matrices). |
| `gcd`, `lcm`, `extendedGcd`, `modPow`, `modInverse`, `chineseRemainder`, `isPrime`, `nextPrime`, `primesUpTo`, `factorize`, `factorString`, `divisors`, `eulerPhi`, `factorial`, `binomial`, `fibonacci` | Integer number theory on BigInt, see [Number theory](#number-theory). |
| `continuedFraction`, `fromContinuedFraction`, `convergents`, `limitDenominator` | Continued fractions and best rational approximations of a Fraction. |
| `convert(value, from, to)` | Exact unit conversion, returns a Fraction, see [Units](#units). |
| `Quantity` | A value with dimensions; `Quantity.parse('5 km/h')`, arithmetic and `to(unit)`. |
| `describeUnit(text)` / `formatValue(fraction, unit)` | Dimensions, SI factor and offset of a unit expression; exact text formatting of a converted value. |
| `unparse(ast, options = {})` | Prints an AST (from `parse` or `parseStatement`) as source text, see [Pretty-printer](#pretty-printer). |
| `prettify(src, options = {})` | `parseStatement` then `unparse`: normalizes spacing and parentheses. |
| `differentiate(ast, variable = 'x')` | Symbolic derivative of an AST, as a simplified AST, see [Derivatives](#derivatives). |
| `derivative(src, variable = 'x', options = {})` | The same from source text to source text (`options` go to `unparse`). |
| `simplify(ast)` | Folds exact integer arithmetic and removes identity terms; returns a new AST. |
| `variables(src \| ast)` | Sorted free variable names; function names and a definition's parameters are excluded. |
| `compile(src \| ast, options = {})` | Parses once; returns `fn(vars)` with `fn.variables` and `fn.ast`. Options: `funcs`, `exact`. |
| `bisect(src, options)` / `newton(src, options)` / `findRoots(src, options)` | Numeric root finding, see [Solving equations](#solving-equations). |
| `sample(src, options)` / `table(src, options)` / `plot(src, options)` | Evaluate over an interval; print a table or an ASCII graph, see [Tables and plots](#tables-and-plots). |
| `integrate(src, { from, to })` | Definite integral by adaptive Simpson quadrature, see [Calculus](#calculus). |
| `taylor(src, options)` / `taylorSeries(ast, options)` | Taylor polynomial about a point, as text / as an AST. |
| `CalcError` | Error class for every calculator error. `err.pos` is the character position when there is one, otherwise `null`. |
| `BUILTIN_FUNCTIONS` | `['sin', 'cos', 'sqrt', 'min', 'max']` |

Passing a non-string to `tokenize`, `parse` or `calc`, or a non-object for `vars`, `funcs` or `options`, throws a `TypeError`.

### Errors

Every calculator error is a `CalcError`. Messages:

```js
import { Calculator, calc, parse, tokenize } from './calc.mjs';

calc('3 $ 4');          // throws: Unexpected character "$" at position 2
calc('1 +');            // throws: Unexpected end of input
calc('2x');             // throws: Unexpected token "x" at position 1
calc('(1 + 2');         // throws: Missing closing parenthesis for "(" at position 0
calc('max(1,)');        // throws: Unexpected token ")" at position 6
calc('1 = 2');          // throws: Unexpected token "=" at position 2
calc('1 / 0');          // throws: Division by zero
calc('x + 1');          // throws: Undefined variable "x"
calc('foo(1)');         // throws: Undefined function "foo"
calc('sin(1, 2)');      // throws: Function "sin" expects 1 argument but got 2
calc('min()');          // throws: Function "min" expects at least 1 argument but got 0
calc('sqrt(-1)');       // throws: "sqrt(-1)" does not produce a finite number
calc('10 ^ 1000');      // throws: does not produce a finite number
calc('x', { x: '5' });  // throws: Variable "x" is not a number

const c = new Calculator();
c.run('sin(x) = 1');            // throws: Cannot redefine built-in function "sin"
c.run('f(x, x) = x');           // throws: Duplicate parameter "x" in function "f"
c.run('f(1) = 2');              // throws: Invalid function definition
c.run('inc(x) = x + 1');
c.run('inc(1, 2)');             // throws: Function "inc" expects 1 argument but got 2
c.run('loop(x) = loop(x)');
c.run('loop(1)');               // throws: Maximum call depth (100) exceeded in "loop"
```

Results that are not finite (overflow, `(-8) ^ 0.5`, `sqrt(-1)`, `0 ^ -1`) are errors rather than `NaN` or `Infinity`.

## Pretty-printer

`prettify(src)` rewrites an expression or function definition in a normalized form: one space around binary operators, redundant parentheses removed, necessary ones kept. `unparse(ast)` does the same for an AST. Printing never changes the meaning: `parse(unparse(ast))` gives back an identical tree, so the value is the same too.

```js
import { calc, parse, prettify, unparse } from './calc.mjs';

prettify('1+2*3');                // => '1 + 2 * 3'
prettify('  (1+2)  *3 ');         // => '(1 + 2) * 3'
prettify('((4))');                // => '4'
prettify('(2*3)+1');              // => '2 * 3 + 1'
prettify('1-(2-3)');              // => '1 - (2 - 3)'
prettify('(1-2)-3');              // => '1 - 2 - 3'
prettify('2^(3^2)');              // => '2 ^ 3 ^ 2'
prettify('(2^3)^2');              // => '(2 ^ 3) ^ 2'
prettify('-(2^2)');               // => '-2 ^ 2'
prettify('(-2)^2');               // => '(-2) ^ 2'
prettify('3--2');                 // => '3 - -2'
prettify('max(1,2+3,x)');         // => 'max(1, 2 + 3, x)'
prettify('f(x,y)=x*y');           // => 'f(x, y) = x * y'
prettify('1 + 2 * 3', { compact: true });   // => '1+2*3'
prettify('2.50 + 1e3');           // => '2.50 + 1e3'

unparse(parse('10/(2+3)'));       // => '10 / (2 + 3)'
calc(prettify('2 * (3 + 4) ^ 2 - 1')) === calc('2 * (3 + 4) ^ 2 - 1');   // => true
```

- Number literals are printed as written, so `2.50` stays `2.50` and integers of any size keep all their digits. Hand-built number nodes (no source text) use `String(value)`, and negative ones are wrapped in parentheses.
- `{ compact: true }` removes the spaces around operators and after commas.
- A tree that cannot be printed faithfully throws a `CalcError`: an unknown node type or operator, an invalid variable, function or parameter name, or a non-finite hand-built number. A non-object `options` throws a `TypeError`. `prettify` raises the same errors as the parser for bad input.

## Derivatives

`derivative(src, variable = 'x')` differentiates an expression symbolically and returns the result as text. `differentiate(ast, variable)` does the same on an AST. Any variable other than the one you differentiate by is treated as a constant. The result is simplified, so you get `2 * x` rather than `2 * x ^ (2 - 1) * 1`.

```js
import { calc, derivative, differentiate, evaluate, parse, simplify, unparse } from './calc.mjs';

derivative('x^2');                  // => '2 * x'
derivative('x^3');                  // => '3 * x ^ 2'
derivative('3*x^3');                // => '9 * x ^ 2'
derivative('x^2 + 3*x');            // => '2 * x + 3'
derivative('x*sin(x)');             // => 'sin(x) + x * cos(x)'
derivative('1/x');                  // => '-1 / x ^ 2'
derivative('(x+1)^2');              // => '2 * (x + 1)'
derivative('sin(2*x)');             // => 'cos(2 * x) * 2'
derivative('cos(x)');               // => '-sin(x)'
derivative('sqrt(x)');              // => '1 / (2 * sqrt(x))'
derivative('x^n');                  // => 'n * x ^ (n - 1)'
derivative('x*y + y^2', 'y');       // => 'x + 2 * y'
derivative('x*y + y^2');            // => 'y'
derivative('y');                    // => '0'
derivative('x^3', 'x', { compact: true });   // => '3*x^2'
derivative(derivative('x^3'));                // => '6 * x'
derivative(derivative(derivative('x^3')));    // => '6'

evaluate(differentiate(parse('x^2 + y')), { x: 3 });   // => 6
```

Rules:

- Supported: numbers, variables, unary `+ -`, binary `+ - * / ^`, and `sin`, `cos`, `sqrt` (chain rule applies).
- `^` needs an exponent that does not contain the variable, because there is no `ln`: `x ^ n` works, `x ^ x` and `2 ^ x` are errors.
- `min`, `max` and user-defined functions are errors only when they depend on the variable; `derivative('max(y, 1) + x')` is `1`.
- The result is a normal AST, so it can be evaluated (including in [exact mode](#exact-mode)) or printed with `unparse`.

`simplify(ast)` is available on its own. It removes identity terms (`x + 0`, `x * 1`, `x ^ 1`, `0 * x`), merges signs and constant factors, and folds integer arithmetic whose result is exact. It never folds inexact results, so `1/3` and `0.1 + 0.2` are left as written. Like school algebra, it drops terms that are multiplied by zero even if they could not have been evaluated.

```js
import { parse, simplify, unparse } from './calc.mjs';

unparse(simplify(parse('x*1 + 0')));         // => 'x'
unparse(simplify(parse('2*3*4')));           // => '24'
unparse(simplify(parse('7-10')));            // => '-3'
unparse(simplify(parse('3*(4*(5*x))')));     // => '60 * x'
unparse(simplify(parse('x + -y')));          // => 'x - y'
unparse(simplify(parse('-x * y')));          // => '-(x * y)'
unparse(simplify(parse('1/3 + 0.1')));       // => '1 / 3 + 0.1'
```

Differentiating something that cannot be done throws a `CalcError`:

```js
import { CalcError, derivative } from './calc.mjs';

derivative('x^x');           // throws: Cannot differentiate "x ^ x" with respect to "x": the exponent depends on "x" (ln is not available)
derivative('max(x, 1)');     // throws: Cannot differentiate a call to "max"
derivative('x', '1x');       // throws: Invalid variable name "1x"
```

## Solving equations

`bisect`, `newton` and `findRoots` find numeric roots. The first argument is an expression (solved as `expr = 0`) or an equation with a single `=` such as `'x^2 = 2'`. Common options: `variable` (default `'x'`), `vars` (values for the other variables) and `tolerance` (default `1e-12`).

| Function | Options | Result |
| --- | --- | --- |
| `bisect(src, { from, to })` | `from`, `to` bracket the root (either order); `maxIterations` | A root in `[from, to]`. The function must change sign over the interval. |
| `newton(src, { guess })` | `guess`, `maxIterations` (default 100) | A root near the guess, found with Newton's method using the symbolic derivative from [Derivatives](#derivatives). |
| `findRoots(src, { from, to })` | `steps` (default 1000) | Every root found by scanning the interval, ascending. |

```js
import { bisect, compile, findRoots, newton, variables } from './calc.mjs';

const close = (a, b) => Math.abs(a - b) < 1e-9;

close(bisect('x^2 - 2', { from: 0, to: 2 }), Math.SQRT2);                  // => true
close(bisect('x^2 = 2', { from: 0, to: 2 }), Math.SQRT2);                  // => true
close(bisect('a*t - 6', { variable: 't', from: 0, to: 10, vars: { a: 3 } }), 2);   // => true
bisect('x - 1', { from: 1, to: 5 });                                       // => 1
close(newton('x^2 - 2', { guess: 1 }), Math.SQRT2);                        // => true
close(newton('cos(x) = x', { guess: 1 }), 0.7390851332151607);             // => true
close(newton('x^3 = a', { guess: 2, vars: { a: 27 } }), 3);                // => true
findRoots('sin(x)', { from: 1, to: 10 }).map((r) => Math.round(r / Math.PI * 1e6) / 1e6);   // => [1, 2, 3]
findRoots('x^3 - 6*x^2 + 11*x - 6', { from: 0, to: 4, steps: 100 });       // => [1, 2, 3]
findRoots('x^2 = 4', { from: -5, to: 5 });                                 // => [-2, 2]
findRoots('1/x', { from: -1, to: 1 });                                     // => []
findRoots('x^2 + 1', { from: -5, to: 5 });                                 // => []

variables('y*x + max(z, x) + sin(a)');   // => ['a', 'x', 'y', 'z']
variables('f(x) = x*k + 1');             // => ['k']

const f = compile('a*x + b');
f({ a: 2, x: 5, b: 1 });                 // => 11
f({ a: 0, x: 5, b: 7 });                 // => 7
f.variables;                             // => ['a', 'b', 'x']
```

Notes:

- `findRoots` ignores poles and points where the function cannot be evaluated (`1/x` has no root at 0), and returns `[]` when there are none.
- A root can be missed if two roots fall inside one scan interval (the sign does not change), so raise `steps` for wiggly functions.
- `newton` needs a function the derivative module can handle; for example `x ^ x` throws `Cannot differentiate ...`. It throws `The derivative is zero at x = ...` when it lands on a flat spot and `Did not converge after N iterations` when there is no root nearby.
- `bisect` throws `The function has the same sign at both ends of [a, b]` when the interval does not bracket a root.

```js
import { bisect, newton } from './calc.mjs';

bisect('x^2 + 1', { from: 0, to: 2 });     // throws: The function has the same sign at both ends of [0, 2]
newton('x^2 + 1', { guess: 0 });           // throws: The derivative is zero at x = 0
newton('x^2 + 1', { guess: 2, maxIterations: 30 });   // throws: Did not converge after 30 iterations
newton('x^x - 2', { guess: 1.5 });         // throws: Cannot differentiate
```

`compile(src)` parses once and returns a function of the variables, which is much cheaper than calling `calc` in a loop. It accepts `{ funcs }` for user-defined functions and `{ exact: true }` for Fraction results.

## Tables and plots

`sample`, `table` and `plot` evaluate an expression (text or AST) at evenly spaced points of `variable` (default `x`) from `from` to `to`. All take `from` and `to`, plus `variable` and `vars` for other variables.

| Function | Options | Result |
| --- | --- | --- |
| `sample(src, options)` | `steps` (default 100) | `steps + 1` points `{ x, y }`; `y` is `null` where the expression is undefined |
| `table(src, options)` | `steps` (default 10), `digits` (default 6) | A right-aligned text table; undefined points read `undefined` |
| `plot(src, options)` | `width` (60), `height` (20), `yMin`, `yMax` | An ASCII graph, one column per sample |

`sample`, `table`, `plot`, `bisect`, `newton` and `findRoots` also accept `funcs`, a table of user-defined functions in the same `{ params, body }` form as `evaluate` (`newton` cannot differentiate a function call that depends on the variable, but may use calls that do not).

A point is undefined when the expression cannot be evaluated there: division by zero, `sqrt` of a negative number, an overflow and so on. Values are rounded to `digits` significant digits for display only.

```js
import { parse, sample } from './calc.mjs';

sample('x^2', { from: 0, to: 2, steps: 4 });    // => [{ x: 0, y: 0 }, { x: 0.5, y: 0.25 }, { x: 1, y: 1 }, { x: 1.5, y: 2.25 }, { x: 2, y: 4 }]
sample('1/x', { from: -1, to: 1, steps: 2 });   // => [{ x: -1, y: -1 }, { x: 0, y: null }, { x: 1, y: 1 }]
sample('a*t', { variable: 't', vars: { a: 2 }, from: 0, to: 1, steps: 1 });   // => [{ x: 0, y: 0 }, { x: 1, y: 2 }]
```

Tables (the first line of each block is the call, the rest is its output):

```plot
table('x^2', { from: 0, to: 2, steps: 2 })
x | x ^ 2
--+------
0 |     0
1 |     1
2 |     4
```

```plot
table('1/x', { from: -1, to: 1, steps: 2 })
 x |     1 / x
---+----------
-1 |        -1
 0 | undefined
 1 |         1
```

In a plot `*` is the curve, `|` and `-` are the axes (drawn only where 0 is inside the range, `+` where they cross) and the last line gives the x and y ranges. The y range comes from the data unless you pass `yMin` and `yMax`; values outside an explicit range are clipped, and a constant function gets a range of one unit either side. Rows have trailing spaces trimmed. `width` and `height` must be integers from 2 to 1000.

```plot
plot('x', { from: -2, to: 2, width: 5, height: 5, yMin: -2, yMax: 2 })
  | *
  |*
--*--
 *|
* |
x: -2 .. 2   y: -2 .. 2
```

```plot
plot('x^2', { from: -2, to: 2, width: 5, height: 5 })
* | *
  |
  |
 *|*
--*--
x: -2 .. 2   y: 0 .. 4
```

```plot
plot('sin(x)', { from: 0, to: 2 * Math.PI, width: 21, height: 9 })
|   ***
|  *   *
| *     *
|*       *
*---------*---------*
|          *       *
|           *     *
|            *   *
|             ***
x: 0 .. 6.283   y: -1 .. 1
```

`plot` throws `No finite values to plot` when every column is undefined and you gave no explicit y range, and `Expected "yMin" to be less than "yMax"` for an empty range. The other options are validated like the rest of the library (`CalcError` for bad numbers, `TypeError` for a non-object `options`).

## Calculus

### Integration

`integrate(src, { from, to })` computes the definite integral of an expression (text or AST) by adaptive Simpson quadrature and returns a number. Options: `variable` (default `x`), `vars`, `funcs`, `tolerance` (absolute error target, default `1e-10`) and `maxDepth` (default 40). Bounds may be given in either order; a reversed interval negates the result and an empty one gives `0`.

```js
import { integrate } from './calc.mjs';

Math.round(integrate('x^2', { from: 0, to: 3 }) * 1e9) / 1e9;                 // => 9
Math.round(integrate('x^3 - 2*x', { from: -1, to: 2 }) * 1e9) / 1e9;          // => 0.75
Math.round(integrate('sin(x)', { from: 0, to: Math.PI }) * 1e9) / 1e9;        // => 2
Math.abs(integrate('sin(x)', { from: 0, to: 2 * Math.PI })) < 1e-9;           // => true
Math.round(integrate('x', { from: 3, to: 0 }) * 1e9) / 1e9;                   // => -4.5
Math.round(integrate('a*t', { variable: 't', vars: { a: 3 }, from: 0, to: 2 }) * 1e9) / 1e9;   // => 6
Math.abs(integrate('1/x', { from: 1, to: 2 }) - Math.LN2) < 1e-9;             // => true
Math.abs(integrate('sqrt(x)', { from: 0, to: 4 }) - 16 / 3) < 1e-9;           // => true
integrate('x^2', { from: 2, to: 2 });                                         // => 0
```

The interval is first cut into 16 panels, so symmetric integrands such as `sin` over a whole period are not mistaken for zero. The integrand must be defined everywhere it is sampled: an undefined point is an error that names where it happened, so improper integrals such as `1/x` across 0 are not supported.

```js
import { integrate } from './calc.mjs';

integrate('1/x', { from: -1, to: 1 });          // throws: Division by zero (at x = 0)
integrate('y', { from: 0, to: 1 });             // throws: Undefined variable "y" (at x = 0)
integrate('x', { from: 0, to: 1, tolerance: 0 });   // throws: Expected "tolerance" to be a positive number
```

### Taylor series

`taylor(src, options)` returns the Taylor polynomial of an expression as text; `taylorSeries(ast, options)` returns it as an AST. It is built from the symbolic derivatives: coefficient `k` is `f^(k)(at) / k!`. Options: `order` (default 5, at most 20), `at` (default 0), `variable`, `vars`, `funcs`, `exact` (default `true`) and, for `taylor`, `printOptions` (passed to `unparse`).

Coefficients are exact fractions by default, so no rounding creeps in, however large the factorials get. Zero terms are dropped, and an expansion about a point `a` is written in powers of `(x - a)`.

```js
import { Fraction, evaluate, parse, taylor, taylorSeries } from './calc.mjs';

taylor('sin(x)');                          // => 'x - x ^ 3 / 6 + x ^ 5 / 120'
taylor('cos(x)', { order: 4 });            // => '1 - x ^ 2 / 2 + x ^ 4 / 24'
taylor('sqrt(1+x)', { order: 3 });         // => '1 + x / 2 - x ^ 2 / 8 + x ^ 3 / 16'
taylor('x^3 + 2*x');                       // => '2 * x + x ^ 3'
taylor('x^2', { at: 1, order: 3 });        // => '1 + 2 * (x - 1) + (x - 1) ^ 2'
taylor('x^2', { at: -2, order: 2 });       // => '4 - 4 * (x + 2) + (x + 2) ^ 2'
taylor('x^2', { at: 0.5, order: 2 });      // => '1 / 4 + (x - 1 / 2) + (x - 1 / 2) ^ 2'
taylor('t^2', { variable: 't', order: 2 });                      // => 't ^ 2'
taylor('a*t^2 + b', { variable: 't', vars: { a: 3, b: 1 }, order: 2 });   // => '1 + 3 * t ^ 2'
taylor('sin(x)', { order: 3, printOptions: { compact: true } }); // => 'x-x^3/6'
taylor('cos(x)', { order: 20 }).endsWith('+ x ^ 20 / 2432902008176640000');   // => true

evaluate(taylorSeries(parse('sin(x)'), { order: 5 }), { x: new Fraction(1n, 10n) }, {}, { exact: true }).toString();   // => '1198001/12000000'
```

The exact mode needs derivatives that evaluate to rational numbers at the expansion point, so `sin(x)` about `1` fails; use `{ exact: false }` for floating point coefficients (rounded to 12 significant digits) instead.

```js
import { taylor } from './calc.mjs';

taylor('sin(x)', { at: 1, order: 2, exact: false });   // => '0.841470984808 + 0.540302305868 * (x - 1) - 0.420735492404 * (x - 1) ^ 2'
taylor('sin(x)', { at: 1 });          // throws: "sin(1)" has no exact rational value
taylor('x^x');                        // throws: Cannot differentiate
taylor('x', { order: 21 });           // throws: Expected "order" to be an integer from 0 to 20
```

## Matrices

`Matrix` is an immutable matrix whose entries are exact `Fraction`s, so determinants, inverses and linear solves never lose precision. Build one from nested arrays (entries may be Fractions, BigInts, finite numbers or strings such as `'1/2'`) or parse text: rows are separated by `;` or newlines, cells by spaces or commas. `toString()` prints a matrix back in the same form. Indices are zero-based.

```js
import { Matrix } from './calc.mjs';

const a = Matrix.parse('1 2; 3 4');
new Matrix([[1, '1/2'], [0.25, 3n]]).toString();   // => '1 1/2; 1/4 3'
Matrix.parse('1, 2\n3, 4').toString();             // => '1 2; 3 4'
Matrix.identity(3).toString();                     // => '1 0 0; 0 1 0; 0 0 1'
Matrix.zeros(2, 3).toString();                     // => '0 0 0; 0 0 0'
a.get(1, 0).toString();                            // => '3'
[a.rows, a.cols];                                  // => [2, 2]
a.equals(Matrix.parse('2/2 4/2; 3 8/2'));          // => true
```

| Method | Result |
| --- | --- |
| `add(m)`, `sub(m)` | entrywise sum / difference (same shape required) |
| `scale(k)`, `neg()` | every entry times a scalar / times -1 |
| `mul(m)` | matrix product (`cols` must equal `m.rows`) |
| `transpose()`, `trace()` | transpose; sum of the diagonal (square only) |
| `det()` | determinant, as a Fraction (square only) |
| `inverse()` | exact inverse; throws if the matrix is singular |
| `pow(n)` | integer power; negative powers invert first |
| `rref()` | `{ matrix, pivots }`: reduced row echelon form and the pivot column of each nonzero row |
| `rank()` | number of pivots |
| `nullspace()` | array of column matrices `x` with `A x = 0`; empty when only `x = 0` solves it |
| `solve(b)` | `X` with `A X = b` for square invertible `A`; `b` is a matrix or an array (one column) |
| `get(i, j)`, `toArray()`, `toNumbers()`, `equals(m)` | entry as a Fraction; copies of the rows; rows as plain numbers; value equality |
| `toString()`, `pretty()` | `'1 2; 3 4'`; an aligned grid, one row per line |

```js
import { Matrix } from './calc.mjs';

const a = Matrix.parse('1 2; 3 4');
const b = Matrix.parse('0 1; 1 0');
a.add(b).toString();                      // => '1 3; 4 4'
a.scale('1/2').toString();                // => '1/2 1; 3/2 2'
a.mul(b).toString();                      // => '2 1; 4 3'
Matrix.parse('1 2 3; 4 5 6').mul(Matrix.parse('1 0; 0 1; 1 1')).toString();   // => '4 5; 10 11'
Matrix.parse('1 2 3; 4 5 6').transpose().toString();                           // => '1 4; 2 5; 3 6'
a.trace().toString();                     // => '5'
a.det().toString();                       // => '-2'
Matrix.parse('2 0 1; 1 3 2; 1 1 4').det().toString();   // => '18'
a.inverse().toString();                   // => '-2 1; 3/2 -1/2'
a.mul(a.inverse()).equals(Matrix.identity(2));          // => true
Matrix.parse('1 1; 1 0').pow(10).toString();            // => '89 55; 55 34'
Matrix.parse('1 1; 1 0').pow(-1).toString();            // => '0 1; 1 -1'
Matrix.parse('1 1/2; 3 4').pretty().split('\n');        // => ['[ 1  1/2 ]', '[ 3    4 ]']
```

Exact arithmetic is the point: the Hilbert matrix, a classic ill-conditioned example for floating point, inverts without error.

```js
import { Matrix } from './calc.mjs';

const hilbert = Matrix.parse('1 1/2 1/3; 1/2 1/3 1/4; 1/3 1/4 1/5');
hilbert.det().toString();       // => '1/2160'
hilbert.inverse().toString();   // => '9 -36 30; -36 192 -180; 30 -180 180'
```

Row reduction, rank and the null space:

```js
import { Matrix } from './calc.mjs';

const a = Matrix.parse('1 2 3; 4 5 6; 7 8 9');
a.rref().matrix.toString();                 // => '1 0 -1; 0 1 2; 0 0 0'
a.rref().pivots;                            // => [0, 1]
a.rank();                                   // => 2
a.nullspace().map(String);                  // => ['1; -2; 1']
a.mul(a.nullspace()[0]).toString();         // => '0; 0; 0'
Matrix.parse('1 1 1 1').nullspace().map(String);   // => ['-1; 1; 0; 0', '-1; 0; 1; 0', '-1; 0; 0; 1']
```

Solving `A x = b`:

```js
import { Matrix } from './calc.mjs';

Matrix.parse('2 1; 1 3').solve([3, 5]).toString();                       // => '4/5; 7/5'
Matrix.parse('1 1 1; 0 2 5; 2 5 -1').solve(['6', '-4', '27']).toString();   // => '5; 3; -2'
Matrix.parse('2 1; 1 3').solve(Matrix.parse('3 1; 5 0')).toString();     // => '4/5 3/5; 7/5 -1/5'
```

Errors: wrong argument types throw `TypeError`; shape mismatches, bad indices and singular matrices throw `RangeError`; unparseable cells throw `SyntaxError`.

```js
import { Matrix } from './calc.mjs';

new Matrix([[1, 2], [3]]);                            // throws: rectangular
Matrix.parse('1 x');                                  // throws: Invalid number
Matrix.parse('1 2; 2 4').inverse();                   // throws: The matrix is singular
Matrix.parse('1 2; 2 4').solve([1, 2]);               // throws: The matrix is singular
Matrix.parse('1 2 3').det();                          // throws: The determinant needs a square matrix, got 1x3
Matrix.parse('1 2; 3 4').add(Matrix.parse('1 2 3'));  // throws: Cannot add a 2x2 and a 1x3 matrix
Matrix.parse('1 2; 3 4').get(2, 0);                   // throws: Index (2, 0) is outside a 2x2 matrix
```

## Units

`convert(value, from, to)` converts between units exactly and returns a `Fraction`. `value` may be a Fraction, BigInt, finite number (read as its shortest decimal, so `0.1` is 1/10) or string. A `Quantity` carries a value together with its dimensions and supports arithmetic.

```js
import { convert } from './calc.mjs';

convert(1, 'km', 'm').toString();                 // => '1000'
convert(1, 'in', 'm').toString();                 // => '127/5000'
convert(1, 'mi', 'km').toString();                // => '25146/15625'
convert('1/3', 'h', 'min').toString();            // => '20'
convert(0.1, 'm', 'cm').toString();               // => '10'
convert(5, 'km/h', 'm/s').toString();             // => '25/18'
convert(60, 'mph', 'km/h').toString();            // => '301752/3125'
convert(1, 'kWh', 'J').toString();                // => '3600000'
convert(1, 'atm', 'kPa').toString();              // => '4053/40'
convert(1, 'm^3', 'L').toString();                // => '1000'
convert(1, 'N', 'kg*m/s^2').toString();           // => '1'
convert(1, '1/s', 'Hz').toString();               // => '1'
```

### Unit expressions

- **Products and quotients:** `km/h`, `m/s^2`, `kg*m/s^2`, `N m` (a space multiplies). A `/` applies to the *next factor only*, so `kg/m/s` is `kg * m^-1 * s^-1`. Exponents are integers: `m^3`, `s^-1`. A leading `1` is allowed for reciprocals: `1/s`.
- **SI prefixes** work on metric units: `k`, `M`, `G`, `T`, `P`, `E`, `Z`, `Y`, `h`, `da`, `d`, `c`, `m`, `µ` (or `μ`, `u`), `n`, `p`, `f`. An exact unit name always wins over a prefix reading, so `min` is the minute (not milli-inch), `mi` the mile, `d` the day and `h` the hour; `dm`, `hm` and `dam` are decimetre, hectometre and decametre. Prefixes on non-metric units (`kft`, `mmin`) are errors.
- **Temperature:** `K`, `C` and `F` convert exactly (`100 C` is `212 F`). `C` and `F` have an offset, so they can only stand alone: `C/s` or `C^2` is an error. A `Quantity` holds the absolute temperature in kelvin.

| Dimension | Units |
| --- | --- |
| length | `m` `in` `ft` `yd` `mi` `nmi` |
| mass | `g` `lb` `oz` `t` |
| time | `s` `min` `h` `d` `wk` |
| temperature | `K` `C` `F` |
| electrical | `A` `V` `ohm` |
| derived | `L` `N` `J` `W` `Pa` `Hz` `bar` `atm` `Wh` `cal` `mph` `kn` `rad` |

Long names and aliases such as `meters`, `feet`, `inches`, `hours`, `pound`, `liter`, `celsius`, `degC` and `°C` are accepted too. Unit symbols are case-sensitive (`M` is mega, `m` milli or metre).

```js
import { convert } from './calc.mjs';

convert(100, 'C', 'F').toString();        // => '212'
convert(-40, 'C', 'F').toString();        // => '-40'
convert(0, 'C', 'K').toString();          // => '5463/20'
convert(98.6, 'F', 'C').toString();       // => '37'
convert(1, 'min', 's').toString();        // => '60'
convert(1, 'dam', 'm').toString();        // => '10'
convert(1, 'µm', 'm').toString();         // => '1/1000000'
convert(1, 'GHz', 'Hz').toString();       // => '1000000000'
convert(1, 'feet', 'inches').toString();  // => '12'
convert(1, 'kg m^2 s^-2', 'J').toString();   // => '1'
```

### Quantities

`Quantity.parse(text)` reads `"<number> <unit>"` (the number may be a fraction, decimal or use an exponent). `Quantity.of(value, unit)` builds one from a value. Internally the value is stored in SI base units (m, kg, s, K, A) along with the exponent of each, so adding needs matching dimensions while multiplying and dividing combine them.

```js
import { Quantity } from './calc.mjs';

const q = Quantity.parse;
q('5 km/h').toString();                              // => '25/18 m s^-1'
q('5 m').add(q('30 cm')).toString();                 // => '53/10 m'
q('5 m').sub(q('30 cm')).toString('cm');             // => '470 cm'
q('3 m').mul(q('4 m')).toString();                   // => '12 m^2'
q('100 m').div(q('10 s')).toString();                // => '10 m s^-1'
q('3 m').mul(2).toString();                          // => '6 m'
q('3 m').pow(2).toString();                          // => '9 m^2'
q('2 kg').mul(q('3 m/s^2')).to('N').toString();      // => '6'
q('1 N').mul(q('1 m')).to('J').toString();           // => '1'
q('100 m').div(q('9.58 s')).to('km/h').toString();   // => '18000/479'
q('20 C').toString();                                // => '5863/20 K'
q('1 km').equals(q('1000 m'));                       // => true
q('5 km').dimension;                                 // => 'm'
Quantity.of('1/2', 'h').to('min').toString();        // => '30'
```

Methods: `add`, `sub`, `mul` and `div` (by a Quantity or a scalar), `pow(n)`, `neg()`, `equals(q)`, `to(unit)` (the value in that unit, as a Fraction), `toString()` (SI base units) and `toString(unit)`.

`describeUnit(text)` returns a unit's `dimensions` as text, its SI `factor` and its `offset`, and `formatValue(fraction, unit)` writes a result for people: whole numbers and terminating decimals in full, anything else as a fraction with an approximation.

```js
import { convert, describeUnit, formatValue } from './calc.mjs';

describeUnit('N').dimensions;                        // => 'm kg s^-2'
describeUnit('kg/m/s').dimensions;                   // => 'm^-1 kg s^-1'
describeUnit('km/h').factor.toString();              // => '5/18'
describeUnit('').dimensions;                         // => 'dimensionless'
formatValue(convert(1, 'mi', 'km'), 'km');           // => '1.609344 km'
formatValue(convert('1/3', 'h', 's'), 's');          // => '1200 s'
formatValue(convert(1, 'min', 'h'), 'h');            // => '1/60 ≈ 0.0166666666667 h'
```

Errors are typed: `SyntaxError` for text that is not a quantity or unit, `RangeError` for incompatible dimensions, `TypeError` for wrong argument types.

```js
import { Quantity, convert } from './calc.mjs';

convert(1, 'm', 's');                  // throws: Cannot convert 1 m to s: dimensions m and s differ
convert(1, 'N', 'J');                  // throws: dimensions m kg s^-2 and m^2 kg s^-2 differ
convert(1, 'xyz', 'm');                // throws: Unknown unit "xyz"
convert(1, 'mmin', 'm');               // throws: Unknown unit "mmin"
convert(1, 'C/s', 'K');                // throws: Temperature scales C and F cannot be combined
Quantity.parse('km');                  // throws: Expected a number at the start of "km"
Quantity.parse('5 m').add(Quantity.parse('3 s'));   // throws: Cannot add quantities with dimensions m and s
```

## Polynomials

`Polynomial` is an immutable polynomial in one variable with exact rational coefficients (`Fraction`s, stored lowest power first, trailing zeros removed). `expand(text)` is the one-line form: it expands an expression into descending-power text.

```js
import { Polynomial, expand } from './calc.mjs';

expand('(x + 1)^3');                    // => 'x ^ 3 + 3 * x ^ 2 + 3 * x + 1'
expand('(x - 1) * (x + 1)');            // => 'x ^ 2 - 1'
expand('-(x - 2)^2');                   // => '-x ^ 2 + 4 * x - 4'
expand('0.1 * x + 0.2 * x');            // => '3 * x / 10'
expand('(x^2 + 2*x + 1) / 4');          // => 'x ^ 2 / 4 + x / 2 + 1 / 4'
expand('(t + 1)^2', 't');               // => 't ^ 2 + 2 * t + 1'
expand('(x + a)^2', 'x', { a: 3 });     // => 'x ^ 2 + 6 * x + 9'
```

Parsing accepts `+ - *`, unary minus, parentheses, `^` with a non-negative integer constant exponent (up to 1000) and `/` by a nonzero constant. Anything else (another variable that has no value, a function call, `1 / x`, `x ^ -1`, `x ^ 0.5`) throws a `CalcError`, as does a result of degree above 10000.

### Building and inspecting

```js
const p = Polynomial.parse('2*x^3 - 3*x^2 - 3*x + 2');
p.degree;                                     // => 3
p.coefficients.map(String);                   // => ['2', '-3', '-3', '2']
p.leadingCoefficient.toString();              // => '2'
p.evaluate(2).toString();                     // => '0'
p.evaluate('1/2').toString();                 // => '0'
new Polynomial([1, '1/2']).toString();        // => 'x / 2 + 1'
new Polynomial([]).degree;                    // => -Infinity
Polynomial.fromRoots([1, 2, 3]).toString();   // => 'x ^ 3 - 6 * x ^ 2 + 11 * x - 6'
Polynomial.x().pow(3).toString();             // => 'x ^ 3'
```

The constructor takes the coefficients constant term first (Fractions, BigInts, numbers or strings such as `'1/2'`). `toString(variable = 'x')` prints highest power first and parses back to the same polynomial; `toAst()` returns the same text as an expression tree for `evaluate` or `unparse`.

### Arithmetic

```js
const a = Polynomial.parse('x^2 + 1');
const b = Polynomial.parse('x - 3');
a.add(b).toString();                          // => 'x ^ 2 + x - 2'
a.sub(b).toString();                          // => 'x ^ 2 - x + 4'
a.mul(b).toString();                          // => 'x ^ 3 - 3 * x ^ 2 + x - 3'
a.neg().toString();                           // => '-x ^ 2 - 1'
a.scale('1/2').toString();                    // => 'x ^ 2 / 2 + 1 / 2'
a.pow(2).toString();                          // => 'x ^ 4 + 2 * x ^ 2 + 1'
a.compose(Polynomial.parse('x + 1')).toString();   // => 'x ^ 2 + 2 * x + 2'
a.derivative().toString();                    // => '2 * x'
a.integral().toString();                      // => 'x ^ 3 / 3 + x'
Polynomial.parse('x^3 - 2*x^2 - 4').divmod(b).quotient.toString();    // => 'x ^ 2 + x + 3'
Polynomial.parse('x^3 - 2*x^2 - 4').divmod(b).remainder.toString();   // => '5'
```

`divmod(d)` is long division: `this = quotient * d + remainder`, with the remainder of lower degree than `d`. Dividing by the zero polynomial throws `RangeError`.

### GCD, content and repeated roots

```js
const f = Polynomial.parse('x^2 - 1');
f.gcd(Polynomial.parse('x^2 + 2*x + 1')).toString();              // => 'x + 1'
Polynomial.parse('6*x + 4').content().toString();                 // => '2'
Polynomial.parse('x / 2 + 1 / 3').primitive().toString();         // => '3 * x + 2'
Polynomial.parse('(x - 1)^3 * (x + 2)').squareFree().toString();  // => 'x ^ 2 + x - 2'
```

`gcd` is monic. `content()` is the positive rational `c` for which `this / c` has coprime integer coefficients, and `primitive()` is that quotient. `squareFree()` removes repeated roots (it returns the monic product of the distinct factors).

### Rational roots and factoring

`rationalRoots()` finds every rational root with its multiplicity, using the rational root theorem with exact verification. Roots that are irrational or complex are not reported. `factorLinear()` splits the polynomial into its content, those roots and a monic remainder with no rational roots. `factorString()` prints a factored form with integer linear factors that parses back to the same polynomial.

```js
const g = Polynomial.parse('2*x^3 - 3*x^2 - 3*x + 2');
g.rationalRoots().map(({ root, multiplicity }) => `${root}^${multiplicity}`);   // => ['-1^1', '1/2^1', '2^1']
g.factorString();                                                               // => '(x + 1) * (2 * x - 1) * (x - 2)'
Polynomial.parse('x^4 - 1').factorString();                                     // => '(x + 1) * (x - 1) * (x ^ 2 + 1)'
Polynomial.parse('3*x^2 - 3').factorString();                                   // => '3 * (x + 1) * (x - 1)'
Polynomial.parse('x^2 - 2').rationalRoots().length;                             // => 0
Polynomial.parse('x^2 * (x - 1)').factorLinear().factors.map((f) => f.multiplicity);   // => [2, 1]
Polynomial.parse('6 * (x - 1)^2 * (x^2 + 1)').factorLinear().rest.toString();   // => 'x ^ 2 + 1'
Polynomial.parse(g.factorString()).equals(g);                                   // => true
new Polynomial([]).rationalRoots();   // throws: The zero polynomial has every number as a root
```

The zero polynomial throws `RangeError` from `rationalRoots`, and a polynomial whose leading and constant coefficients have too many divisors (over 200000 candidate pairs) is refused rather than searched.

In the REPL, `:expand` and `:roots` do the same (`:roots` accepts `lhs = rhs` and moves everything to one side):

```repl
> :expand (x + 1)^3 - x^3
3 * x ^ 2 + 3 * x + 1
> a = 2
a = 2
> :expand (x + a)^2
x ^ 2 + 4 * x + 4
> :roots 2*x^3 - 3*x^2 - 3*x + 2
(x + 1) * (2 * x - 1) * (x - 2)
roots: -1, 1/2, 2
> :roots (x - 1)^2 * (x^2 + 1)
(x - 1) ^ 2 * (x ^ 2 + 1)
roots: 1 (multiplicity 2)
remaining factor without rational roots: x ^ 2 + 1
> :roots x^2 = 2
x ^ 2 - 2
no rational roots
remaining factor without rational roots: x ^ 2 - 2
> :roots (u - 1) * (u + 4) ; wrt u
(u + 4) * (u - 1)
roots: -4, 1
> :expand sin(x)
error: Cannot expand a call to "sin": only polynomial expressions are supported
```

## Calendar

Date arithmetic on the proleptic Gregorian calendar, in plain integer arithmetic (no time zones, no daylight saving, no JavaScript `Date`). A date is a frozen `{ year, month, day }` with `month` from 1 to 12, and every function also accepts an ISO `"YYYY-MM-DD"` string. Years run from -999999 to 999999; an impossible date such as `2023-02-29` throws `RangeError` (or `SyntaxError` for a malformed string), with a message naming the valid range.

```js
import { parseDate, formatDate, isLeapYear, daysInMonth, daysInYear } from './calc.mjs';

formatDate(parseDate('2024-03-01'));                   // => '2024-03-01'
formatDate({ year: 5, month: 12, day: 25 });           // => '0005-12-25'
formatDate({ year: -44, month: 3, day: 15 });          // => '-000044-03-15'
parseDate('2024-03-01').month;                         // => 3
isLeapYear(1900);                                      // => false
isLeapYear(2000);                                      // => true
daysInMonth(2024, 2);                                  // => 29
daysInYear(2023);                                      // => 365
parseDate('2023-02-29');                               // throws: Expected a day from 1 to 28 for February 2023, got 29
parseDate('2024/01/01');                               // throws: expected YYYY-MM-DD
```

`formatDate` pads the year to four digits and gives years outside 0000-9999 a sign and six digits, which `parseDate` reads back.

### Day counts and weekdays

`toDays(date)` is the number of days since 1970-01-01 (negative before it) and `fromDays(n)` its inverse; every other function here is built on them, and they are exact across the whole supported range. `toJulianDay` and `fromJulianDay` give the astronomers' Julian Day Number. `dayOfWeek` returns 0 for Sunday through 6 for Saturday, `isoWeekday` 1 for Monday through 7 for Sunday, and `dayOfYear` counts from 1.

```js
import { toDays, fromDays, toJulianDay, dayOfWeek, isoWeekday, weekdayName, monthName, dayOfYear, compareDates, formatDate } from './calc.mjs';

toDays('1970-01-01');                                  // => 0
toDays('1969-12-31');                                  // => -1
toDays('2000-03-01');                                  // => 11017
formatDate(fromDays(11016));                           // => '2000-02-29'
toJulianDay('2000-01-01');                             // => 2451545
dayOfWeek('2024-03-31');                               // => 0
isoWeekday('2024-03-31');                              // => 7
weekdayName('1969-07-20');                             // => 'Sunday'
monthName(3);                                          // => 'March'
dayOfYear('2024-12-31');                               // => 366
compareDates('2024-01-01', '2024-01-02');              // => -1
```

### Adding and subtracting

```js
import { addDays, diffDays, addMonths, addYears, formatDate } from './calc.mjs';

formatDate(addDays('2024-02-28', 2));                  // => '2024-03-01'
formatDate(addDays('2024-01-01', -1));                 // => '2023-12-31'
diffDays('2024-01-01', '2024-12-31');                  // => 365
diffDays('2024-03-01', '2024-02-01');                  // => -29
formatDate(addMonths('2024-01-31', 1));                // => '2024-02-29'
formatDate(addMonths('2023-01-31', 1));                // => '2023-02-28'
formatDate(addMonths('2024-01-15', -13));              // => '2022-12-15'
formatDate(addYears('2024-02-29', 1));                 // => '2025-02-28'
addDays('2024-01-01', 1.5);                            // throws: Expected an integer number of days
```

`diffDays(a, b)` is the number of days from `a` to `b`. `addMonths` and `addYears` keep the day of the month, moving it back to the last day of the target month when it does not exist there (January 31 plus one month is the end of February). The functions take integers only.

### ISO weeks, Easter and "the n-th weekday"

`isoWeek(date)` gives the ISO 8601 `{ year, week }`, where week 1 is the week containing the year's first Thursday, so the first days of January can belong to week 52 or 53 of the previous year. `easter(year)` is Easter Sunday in the Gregorian calendar (1583 and later); it always falls between March 22 and April 25. `nthWeekday(year, month, weekday, n)` finds, for example, the fourth Thursday of November; `n = -1` means the last one, and a month with no such day throws `RangeError`.

```js
import { isoWeek, easter, nthWeekday, formatDate } from './calc.mjs';

isoWeek('2021-01-03');                                 // => { year: 2020, week: 53 }
isoWeek('2024-12-30');                                 // => { year: 2025, week: 1 }
isoWeek('2024-03-31');                                 // => { year: 2024, week: 13 }
formatDate(easter(2025));                              // => '2025-04-20'
formatDate(easter(1818));                              // => '1818-03-22'
formatDate(nthWeekday(2024, 11, 4, 4));                // => '2024-11-28'
formatDate(nthWeekday(2024, 5, 1, -1));                // => '2024-05-27'
nthWeekday(2023, 2, 4, 5);                             // throws: has no occurrence number 5 of Thursday
easter(1582);                                          // throws: from 1583
```

### Business days and ages

`businessDays(a, b, { holidays })` counts the weekdays (Monday to Friday) that are not in `holidays` from `a` up to but not including `b`, and is negative when `b` is earlier. `addBusinessDays(date, n, { holidays })` moves forward (or, for negative `n`, back) by `n` business days. `age(birth, on)` is the elapsed time in whole years, months and days, counting months the way `addMonths` does; it throws if `on` is before `birth`.

```js
import { businessDays, addBusinessDays, age, formatDate } from './calc.mjs';

businessDays('2024-03-01', '2024-03-11');              // => 6
businessDays('2024-03-11', '2024-03-01');              // => -6
businessDays('2024-03-04', '2024-03-11', { holidays: ['2024-03-05', '2024-03-08'] });   // => 3
formatDate(addBusinessDays('2024-03-08', 1));          // => '2024-03-11'
formatDate(addBusinessDays('2024-03-04', 3, { holidays: ['2024-03-05', '2024-03-08'] }));   // => '2024-03-11'
age('1990-05-17', '2024-03-01');                       // => { years: 33, months: 9, days: 13 }
age('2024-01-31', '2024-03-01');                       // => { years: 0, months: 1, days: 1 }
age('2024-01-02', '2024-01-01');                       // throws: on or after
```

### A month at a glance

`calendarMonth(year, month, { weekStart })` lays a month out like the `cal` command, as an array of lines. `weekStart` is the first day of the week: 0 for Sunday (the default) or 1 for Monday.

```js
import { calendarMonth } from './calc.mjs';

calendarMonth(2024, 2);                                // => ['   February 2024', 'Su Mo Tu We Th Fr Sa', '             1  2  3', ' 4  5  6  7  8  9 10', '11 12 13 14 15 16 17', '18 19 20 21 22 23 24', '25 26 27 28 29']
calendarMonth(2024, 9, { weekStart: 1 }).slice(0, 3);  // => ['   September 2024', 'Mo Tu We Th Fr Sa Su', '                   1']
calendarMonth(2024, 1, { weekStart: 7 });              // throws: weekStart
```

## String algorithms

Classic string algorithms, all plain JavaScript with no dependencies. The edit-distance and subsequence functions compare strings by code point (an emoji counts as one character) and also accept arrays, whose items are compared with `===`; the search functions work on strings and report ordinary string indices. A wrong argument type throws `TypeError`.

### Edit distance

`levenshtein(a, b)` is the minimum number of single-character insertions, deletions and replacements that turn `a` into `b`. With `{ maxDistance }` it returns `Infinity` instead of a distance above the limit. `hamming(a, b)` counts the differing positions of two equal-length strings, and `similarity(a, b)` is `1 - levenshtein / longer length` as an exact `Fraction`.

```js
import { levenshtein, hamming, similarity } from './calc.mjs';

levenshtein('kitten', 'sitting');                      // => 3
levenshtein('flaw', 'lawn');                           // => 2
levenshtein('', 'abc');                                // => 3
levenshtein('😀a', '😀b');                              // => 1
levenshtein([1, 2, 3], [1, 3]);                        // => 1
levenshtein('kitten', 'sitting', { maxDistance: 2 });  // => Infinity
hamming('karolin', 'kathrin');                         // => 3
similarity('kitten', 'sitting').toString();            // => '4/7'
hamming('ab', 'abc');                                  // throws: equal lengths, got 2 and 3
levenshtein(5, 'b');                                   // throws: Expected the first argument to be a string or an array
```

`editScript(a, b)` lists the actual edits, one per item: `{ op: 'match', value }`, `{ op: 'replace', from, to }`, `{ op: 'delete', value }` or `{ op: 'insert', value }`; the non-`match` edits number exactly `levenshtein(a, b)`. `applyEdits(source, ops)` replays a script, and throws `RangeError` if it does not fit the source. The table behind a script is limited to 4 million cells.

```js
import { editScript, applyEdits } from './calc.mjs';

editScript('kitten', 'sitting').map((e) => (e.op === 'replace' ? `${e.from}->${e.to}` : e.op === 'insert' ? `+${e.value}` : e.op === 'delete' ? `-${e.value}` : e.value));   // => ['k->s', 'i', 't', 't', 'e->i', 'n', '+g']
applyEdits('kitten', editScript('kitten', 'sitting'));                  // => 'sitting'
applyEdits('xyz', editScript('kitten', 'sitting'));                     // throws: does not match the source
```

### Common subsequences and substrings

`lcs(a, b)` is a longest common subsequence (items in order but not necessarily adjacent), and `longestCommonSubstring(a, b)` a longest run that appears contiguously in both (the first one by position in `a`). Both return a string for string input and an array for array input.

```js
import { lcs, longestCommonSubstring } from './calc.mjs';

lcs('AGGTAB', 'GXTXAYB');                              // => 'GTAB'
lcs('abcdef', 'acf');                                  // => 'acf'
lcs([1, 2, 3, 4], [2, 4, 5]);                          // => [2, 4]
lcs('abc', 'xyz');                                     // => ''
longestCommonSubstring('xabcdy', 'zabcdw');            // => 'abcd'
longestCommonSubstring('banana', 'ananas');            // => 'anana'
longestCommonSubstring([1, 2, 3, 4], [9, 2, 3, 8]);    // => [2, 3]
```

### Searching

`findAll(text, pattern)` returns the start index of every occurrence using the Knuth-Morris-Pratt algorithm, in time proportional to the text length. Occurrences may overlap unless you pass `{ overlap: false }`; an empty pattern throws `RangeError`. `prefixFunction(s)` is KMP's failure function (for each position, the length of the longest proper prefix that is also a suffix) and `zFunction(s)` gives, for each position, how long the string and its suffix from there agree (with `z[0]` the whole length).

```js
import { findAll, prefixFunction, zFunction } from './calc.mjs';

findAll('abababa', 'aba');                             // => [0, 2, 4]
findAll('abababa', 'aba', { overlap: false });         // => [0, 4]
findAll('hello', 'xyz');                               // => []
prefixFunction('abacaba');                             // => [0, 0, 1, 0, 1, 2, 3]
zFunction('aabxaab');                                  // => [7, 1, 0, 0, 3, 1, 0]
findAll('abc', '');                                    // throws: must not be empty
```

### Palindromes, anagrams and fuzzy matching

`longestPalindrome(s)` finds the longest palindromic substring in linear time (Manacher's algorithm; the leftmost one on ties, and any characters, including `#` and `$`, are handled). `isAnagram(a, b)` compares multisets of items and `isRotation(a, b)` checks whether `b` is a rotation of `a`. `closestMatches(word, candidates, options)` ranks candidate strings by edit distance, nearest first, keeping the input order on ties; `{ limit }` keeps the first few and `{ maxDistance }` drops anything farther.

```js
import { longestPalindrome, isAnagram, isRotation, closestMatches } from './calc.mjs';

longestPalindrome('forgeeksskeegfor');                 // => 'geeksskeeg'
longestPalindrome('babad');                            // => 'bab'
longestPalindrome('x#^$^#x');                          // => 'x#^$^#x'
isAnagram('listen', 'silent');                         // => true
isAnagram([1, 2, 2], [2, 1, 2]);                       // => true
isRotation('abcde', 'cdeab');                          // => true
isRotation('abcde', 'abced');                          // => false
closestMatches('helo', ['hello', 'help', 'world', 'hero', 'yellow']).map((m) => `${m.value}:${m.distance}`);   // => ['hello:1', 'help:1', 'hero:1', 'yellow:3', 'world:4']
closestMatches('helo', ['hello', 'help', 'world', 'hero'], { limit: 2 }).map((m) => m.value);                   // => ['hello', 'help']
closestMatches('helo', ['hello', 'help', 'world', 'hero'], { maxDistance: 1 }).map((m) => m.value);             // => ['hello', 'help', 'hero']
```

## Markov chains

`MarkovChain` is a finite Markov chain whose transition probabilities are exact `Fraction`s, so stationary distributions, absorption probabilities and expected times come out as exact fractions rather than floating-point approximations. States are strings or finite numbers.

Build one from an object of objects keyed by state name (an omitted probability is 0), or from an array of rows (the states are then `0, 1, 2, ...` unless you pass `{ states }`). Every row must sum to exactly 1 and every probability must lie between 0 and 1, otherwise `RangeError`.

```js
import { MarkovChain } from './calc.mjs';

const weather = new MarkovChain({
  sunny: { sunny: '9/10', rainy: '1/10' },
  rainy: { sunny: '1/2', rainy: '1/2' },
});
weather.states;                                        // => ['sunny', 'rainy']
weather.probability('sunny', 'rainy').toString();      // => '1/10'
weather.step('sunny').map(String);                     // => ['9/10', '1/10']
weather.step(['1/2', '1/2']).map(String);              // => ['7/10', '3/10']
weather.distributionAfter('sunny', 2).map(String);     // => ['43/50', '7/50']
weather.nStep(1).equals(weather.matrix);              // => true
new MarkovChain([[0.5, 0.4], [1, 0]]);                 // throws: sum to 9/10, not 1
weather.probability('cloudy', 'sunny');                // throws: Unknown state "cloudy"
```

- `probability(from, to)` is one transition probability.
- `step(distribution)` and `distributionAfter(distribution, n)` push a distribution forward. The distribution is a state (all the probability there), an array in `states` order, or an object of probabilities by state; it must sum to 1. The result is an array of `Fraction`s in `states` order.
- `matrix` is the transition matrix as a [`Matrix`](#matrices), and `nStep(n)` is `P^n`, computed exactly by repeated squaring.
- `sample(from, u)` returns the next state for a number `u` in `[0, 1)`, so `sample(state, Math.random())` simulates the chain; states with probability 0 are never returned.

### Structure

```js
import { MarkovChain } from './calc.mjs';

const c = new MarkovChain({
  a: { b: 1 }, b: { a: '1/2', c: '1/2' }, c: { d: 1 }, d: { e: '1/2', d: '1/2' }, e: { e: 1 },
});
c.communicatingClasses();                              // => [['a', 'b'], ['c'], ['d'], ['e']]
c.recurrentClasses();                                  // => [['e']]
c.transientStates();                                   // => ['a', 'b', 'c', 'd']
c.isAbsorbing('e');                                    // => true
c.isIrreducible();                                     // => false
new MarkovChain([[0, 1, 0], [0, 0, 1], [1, 0, 0]]).period();     // => 3
new MarkovChain([['1/2', '1/2'], [1, 0]]).isAperiodic();         // => true
c.period();                                            // throws: irreducible chains only
```

A *communicating class* is a group of states that can all reach each other. A class is *recurrent* (closed) when the chain can never leave it, and the remaining states are *transient*. `period()` is the gcd of the cycle lengths of an irreducible chain (1 means aperiodic) and throws `RangeError` for a chain that is not irreducible.

### Stationary distribution

`stationaryDistribution()` solves `pi P = pi` with `sum(pi) = 1` exactly, returning an array of `Fraction`s in `states` order. It needs exactly one closed class (otherwise the answer is not unique and it throws `RangeError`); transient states get probability 0. It exists even for periodic chains.

```js
import { MarkovChain } from './calc.mjs';

const weather = new MarkovChain({ sunny: { sunny: '9/10', rainy: '1/10' }, rainy: { sunny: '1/2', rainy: '1/2' } });
weather.stationaryDistribution().map(String);          // => ['5/6', '1/6']
new MarkovChain([['1/2', '1/2', 0], ['1/4', '1/2', '1/4'], [0, '1/2', '1/2']]).stationaryDistribution().map(String);   // => ['1/4', '1/2', '1/4']
new MarkovChain([[0, 1], [1, 0]]).stationaryDistribution().map(String);                                              // => ['1/2', '1/2']
weather.meanReturnTime('rainy').toString();            // => '6'
weather.meanReturnTime('sunny').toString();            // => '6/5'
```

For an irreducible chain the mean return time of a state is `1 / pi` of that state, which `meanReturnTime` confirms exactly (here `1 / (1/6) = 6`).

### Absorption, hitting times and probabilities

`absorption()` handles chains with absorbing states (states that never leave). It returns `{ absorbing, transient, probabilities, expectedSteps }`: `probabilities[i][j]` is the chance of ending in `absorbing[j]` starting from `transient[i]`, and `expectedSteps[i]` is the expected number of steps before absorption. It throws `RangeError` if there is no absorbing state or some transient state can never reach one.

`hittingProbability(target)` and `hittingTime(target)` take a state or an array of states and return one value per state in `states` order: the probability of ever reaching the target, and the expected number of steps to do so (0 at the target itself, and `Infinity` when reaching it is not certain).

```js
import { MarkovChain } from './calc.mjs';

const weather = new MarkovChain({ sunny: { sunny: '9/10', rainy: '1/10' }, rainy: { sunny: '1/2', rainy: '1/2' } });

// Gambler's ruin: a fair coin, a fortune from 0 to 4, absorbed at both ends.
const ruin = new MarkovChain([
  [1, 0, 0, 0, 0], ['1/2', 0, '1/2', 0, 0], [0, '1/2', 0, '1/2', 0], [0, 0, '1/2', 0, '1/2'], [0, 0, 0, 0, 1],
]);
const result = ruin.absorption();
result.absorbing;                                      // => [0, 4]
result.transient;                                      // => [1, 2, 3]
result.probabilities.map((row) => row.map(String));    // => [['3/4', '1/4'], ['1/2', '1/2'], ['1/4', '3/4']]
result.expectedSteps.map(String);                      // => ['3', '4', '3']
ruin.hittingProbability(4).map(String);                // => ['0', '1/4', '1/2', '3/4', '1']
ruin.hittingTime([0, 4]).map(String);                  // => ['0', '3', '4', '3', '0']
weather.hittingTime('rainy').map(String);              // => ['10', '0']
ruin.hittingTime(4).map(String);                       // => ['Infinity', 'Infinity', 'Infinity', 'Infinity', '0']
ruin.meanReturnTime(1);                                // => Infinity
weather.absorption();                                  // throws: no absorbing state
```

The fair gambler's ruin matches the textbook closed forms: starting with `i` out of `n`, the chance of reaching `n` is `i / n` and the expected number of rounds is `i * (n - i)`. Change the coin to a biased one (`p` instead of `1/2` for moving up) and the same functions give the exact biased answers.

## Boolean logic

Boolean expressions over named variables: parsing, evaluation, truth tables, equivalence checking and minimization. Variables are names (letters, digits and underscores, not starting with a digit); `1`/`true` and `0`/`false` are constants. Operators, from loosest to tightest:

| Operator | Meaning | Also accepted |
| --- | --- | --- |
| `<->` | if and only if (left-associative) | `<=>` |
| `->` | implies (right-associative: `a -> b -> c` is `a -> (b -> c)`) | `=>` |
| `\|` | or | `or`, `\|\|` |
| `^` | exclusive or | `xor` |
| `&` | and | `and`, `&&` |
| `!` | not | `not`, `~` |

`parseLogic(text)` returns a tree of `{ type: 'var' | 'const' | 'not' | 'and' | 'or' | 'xor' | 'implies' | 'iff' }` nodes, and `unparseLogic(tree)` prints it back with the fewest parentheses that parse to the same tree. Every function below also accepts the text directly. Malformed input throws `CalcError`, naming what was expected and where.

```js
import { parseLogic, unparseLogic, evalLogic, logicVariables } from './calc.mjs';

unparseLogic(parseLogic('a and not b or c'));          // => 'a & !b | c'
unparseLogic(parseLogic('(a | b) & c'));               // => '(a | b) & c'
unparseLogic(parseLogic('a -> (b -> c)'));             // => 'a -> b -> c'
unparseLogic(parseLogic('(a -> b) -> c'));             // => '(a -> b) -> c'
logicVariables('c & (a | c) -> b');                    // => ['c', 'a', 'b']
evalLogic('a -> b', { a: true, b: false });            // => false
evalLogic('a ^ b', { a: true, b: false });             // => true
evalLogic('a & b', { a: true });                       // throws: Undefined variable "b"
parseLogic('a &');                                     // throws: found the end of the input
parseLogic('a # b');                                   // throws: Unexpected character "#" at position 2
```

`logicVariables(expr)` lists the names in order of first appearance. `evalLogic(expr, assignment)` evaluates under `{ name: boolean }` (truthy values count as true) and throws `CalcError` for a name with no value.

### Truth tables, tautologies and equivalence

`truthTable(expr, { variables })` returns `{ variables, rows }`, each row being `{ values, result }`. Rows run in binary order with the first variable varying slowest and false before true; `variables` fixes the order (and may add variables the expression does not use). Up to 16 variables are supported. `minterms(expr)` gives the row numbers where the expression is true.

```js
import { truthTable, minterms, isTautology, isContradiction, isSatisfiable, equivalent } from './calc.mjs';

truthTable('a -> b').rows.map((r) => `${r.values.map(Number).join('')}=${Number(r.result)}`);   // => ['00=1', '01=1', '10=0', '11=1']
minterms('a ^ b');                                     // => [1, 2]
minterms('a | b', { variables: ['b', 'a'] });          // => [1, 2, 3]
isTautology('((a -> b) -> a) -> a');                   // => true
isContradiction('(a ^ b) & (a <-> b)');                // => true
isSatisfiable('a & !a');                               // => false
equivalent('!(a & b)', '!a | !b');                     // => true
equivalent('a -> b', 'b -> a');                        // => false
equivalent('a ^ b', '(a | b) & !(a & b)');             // => true
truthTable('a & b', { variables: ['a'] });             // throws: leaves out b
```

`isTautology`, `isContradiction` and `isSatisfiable` check every row; `equivalent(a, b)` compares two expressions over the union of their variables.

### Normal forms and minimization

`toDNF` and `toCNF` give the canonical forms: one product of all the variables for each true row, or one clause of all the variables for each false row. `simplifyLogic` finds a minimal sum of products with the Quine-McCluskey algorithm followed by an exact minimum cover, so the result has the fewest products and, among those, the fewest literals. Constant results print as `1` or `0`. `toDNF`, `toCNF` and `simplifyLogic` support up to 10 variables and take `{ variables }` to fix the order; products are listed starting with those that fix the leading variables.

```js
import { toDNF, toCNF, simplifyLogic } from './calc.mjs';

toDNF('a ^ b');                                        // => '(!a & b) | (a & !b)'
toCNF('a ^ b');                                        // => '(a | b) & (!a | !b)'
toCNF('a -> b');                                       // => '!a | b'
simplifyLogic('a & b | a & !b');                       // => 'a'
simplifyLogic('a | a & b');                            // => 'a'
simplifyLogic('!(a & b)');                             // => '!a | !b'
simplifyLogic('(a -> b) & (b -> a)');                  // => '!a & !b | a & b'
simplifyLogic('a & b | !a & c | b & c');               // => '!a & c | a & b'
simplifyLogic('a | !a');                               // => '1'
simplifyLogic('!a&!b&!c&!d | !a&!b&!c&d | !a&!b&c&d | !a&b&!c&d | !a&b&c&d | a&!b&c&d | a&b&c&d');   // => '!a & !b & !c | !a & d | c & d'
```

The last example is a standard four-variable Karnaugh-map problem; the third example shows the consensus term `b & c` being dropped because the other two products already cover it.

## Interval arithmetic

`Interval` is a closed interval `[lo, hi]` with exact `Fraction` endpoints. Every operation returns an interval that contains the result for every choice of numbers inside the operands, so the answers are rigorous bounds, not estimates. `Interval.from(value)` accepts an `Interval`, a number or `Fraction` (a point), a `[lo, hi]` pair, or a string such as `'[1/2, 3]'`; `lo` greater than `hi` throws `RangeError`.

```js
import { Interval } from './calc.mjs';

const a = new Interval(1, 2);
a.toString();                                      // => '[1, 2]'
Interval.parse('[0.5, 2]').toString();             // => '[1/2, 2]'
a.add([10, 20]).toString();                        // => '[11, 22]'
a.sub([10, 20]).toString();                        // => '[-19, -8]'
a.mul([-3, 4]).toString();                         // => '[-6, 8]'
new Interval(2, 4).div([1, 2]).toString();         // => '[1, 4]'
new Interval(-2, 3).pow(2).toString();             // => '[0, 9]'
new Interval(-2, 3).pow(3).toString();             // => '[-8, 27]'
new Interval(2, 3).pow(-2).toString();             // => '[1/9, 1/4]'
new Interval(-3, 2).abs().toString();              // => '[0, 3]'
new Interval(4, 9).sqrt().toString();              // => '[2, 3]'
new Interval(2, 2).sqrt(6).toString();             // => '[1414213/1000000, 707107/500000]'
a.sub(a).toString();                               // => '[-1, 1]'
new Interval(1, 2).div([-1, 1]);                   // throws: containing zero
new Interval(2, 1);                                // throws: Invalid interval
```

- `add`, `sub`, `mul`, `neg`, `abs` and `pow(n)` (any integer, negative allowed up to a magnitude of 1000) are exact. `pow` is tighter than repeated `mul` for even powers: `[-2, 3]^2` is `[0, 9]`, while `[-2, 3] * [-2, 3]` is `[-6, 9]`.
- `div` and `inverse` throw `RangeError` when the divisor contains zero.
- `sqrt(digits = 12)` needs a non-negative interval. An endpoint with a rational root is exact; otherwise it is rounded outward to `digits` decimal places, so the root is always inside.
- `contains(x)`, `overlaps(other)`, `intersect(other)` (`null` if disjoint), `hull(other)`, `equals`, `width()`, `midpoint()` and `isPoint()` do what they say.

Intervals do not remember that two occurrences of a variable are the same number, so `a.sub(a)` is `[-1, 1]` and not `[0, 0]`. This is the *dependency problem*: bounds stay correct but can be wider than the true range.

### Enclosing expressions

`enclosure(expression, vars)` evaluates an expression over intervals (the variables may be numbers, `Fraction`s, `[lo, hi]` pairs or `Interval`s) and returns an `Interval` guaranteed to contain its value for every choice of the variables in their ranges. It supports `+ - * /`, `^` with a constant integer exponent, unary minus, `sqrt`, `min` and `max`; `sin` and `cos` are not supported. A variable with no value, a division by an interval containing zero, an interval or non-integer exponent, and the square root of a negative range all throw `CalcError`.

```js
import { enclosure } from './calc.mjs';

enclosure('x + 1', { x: [1, 2] }).toString();                          // => '[2, 3]'
enclosure('x * y', { x: [1, 2], y: [-1, 3] }).toString();              // => '[-2, 6]'
enclosure('1 / x', { x: [2, 4] }).toString();                          // => '[1/4, 1/2]'
enclosure('0.1 + 0.2').toString();                                     // => '[3/10, 3/10]'
enclosure('sqrt(x) + max(x, 1)', { x: [4, 9] }).toString();            // => '[6, 12]'
enclosure('x^2 - 2*x', { x: [0, 3] }).toString();                      // => '[-6, 9]'
enclosure('(x - 1)^2 - 1', { x: [0, 3] }).toString();                  // => '[-1, 3]'
enclosure('1 / x', { x: [-1, 1] });                                    // throws: containing zero
enclosure('x + y', { x: 1 });                                          // throws: Undefined variable "y"
enclosure('sin(x)', { x: 1 });                                         // throws: only sqrt, min and max
```

The two `x^2 - 2*x` forms above show the dependency problem: both compute the same function on `[0, 3]` (whose true range is `[-1, 3]`), but writing it with one occurrence of `x` gives the exact range. Rewriting an expression so each variable appears once, or using `^` for squares, gives tighter bounds.

### Certified roots

`refineRoot(expression, variable, bracket, options)` bisects a bracket whose endpoints have opposite signs until its width is at most `tolerance` (default `1e-9`, any value `Fraction` accepts). The arithmetic is exact, so for a continuous expression the intermediate value theorem guarantees a root inside the returned interval. It throws `RangeError` when the signs at the ends agree, and returns a point interval if a midpoint or endpoint is exactly a root. `isolateRoots(expression, variable, range, options)` subdivides the range and keeps the pieces whose enclosure contains zero (merging neighbours): every real root lies in one of the returned intervals, though an interval may hold none when the enclosure is pessimistic. Both take `{ vars }` for other variables; `isolateRoots` also takes `{ depth }` (halvings, default 20, at most 60).

```js
import { refineRoot, isolateRoots } from './calc.mjs';

const root = refineRoot('x^2 - 2', 'x', [1, 2], { tolerance: '1/1000000' });
root.contains(1.41421356);                         // => true
root.width().compare('1/1000000') <= 0;            // => true
refineRoot('x - 3', 'x', [3, 10]).toString();      // => '[3, 3]'
refineRoot('x^2 - c', 'x', [0, 6], { vars: { c: 9 } }).toString();   // => '[3, 3]'
isolateRoots('x^2 - 2', 'x', [-3, 3], { depth: 10 }).map(String);    // => ['[-363/256, -723/512]', '[723/512, 363/256]']
isolateRoots('x^2 + 1', 'x', [-3, 3]);             // => []
refineRoot('x^2 + 1', 'x', [-1, 1]);               // throws: same sign at both ends
```

## Linear programming

`linprog(objective, constraints, options)` solves a linear program exactly with the two-phase simplex method over `Fraction`s, using Bland's rule so it can never cycle. It maximizes `objective . x` (or minimizes, with `{ sense: 'min' }`) subject to the constraints and `x >= 0`.

Each constraint is `{ a: [coefficients], op: '<=' | '>=' | '=', b: rightHandSide }`. Numbers, decimal strings, `'1/2'`-style strings and `Fraction`s are all accepted. The result is `{ status, value, x }`, where `status` is `'optimal'`, `'infeasible'` or `'unbounded'`; `value` (the objective at the optimum) and `x` (the variables) are exact `Fraction`s, and are `null` unless the status is `'optimal'`.

```js
import { linprog } from './calc.mjs';

const best = linprog([3, 2], [
  { a: [1, 1], op: '<=', b: 4 },
  { a: [1, 3], op: '<=', b: 6 },
  { a: [1, 0], op: '<=', b: 3 },
]);
best.status;                                        // => 'optimal'
best.value.toString();                              // => '11'
best.x.map(String);                                 // => ['3', '1']

const diet = linprog([2, 3], [{ a: [1, 1], op: '>=', b: 4 }, { a: [1, 3], op: '>=', b: 6 }], { sense: 'min' });
diet.value.toString();                              // => '9'
diet.x.map(String);                                 // => ['3', '1']

const exact = linprog([1, 1], [{ a: [3, 1], op: '<=', b: 1 }, { a: [1, 3], op: '<=', b: 1 }]);
exact.value.toString();                             // => '1/2'
exact.x.map(String);                                // => ['1/4', '1/4']

linprog([1, 1], [{ a: [1, 2], op: '=', b: 4 }, { a: [1, 0], op: '<=', b: 3 }]).value.toString();   // => '7/2'
linprog([1, 0], [{ a: [1, -1], op: '<=', b: 1 }]).status;                                       // => 'unbounded'
linprog([1], [{ a: [1], op: '<=', b: 1 }, { a: [1], op: '>=', b: 2 }]).status;                  // => 'infeasible'
linprog([1], [{ a: [1, 1], op: '<=', b: 1 }]);      // throws: 2 coefficients but there are 1 variables
```

### Free variables, degeneracy and redundancy

Variables are non-negative unless listed in `free` (an array of variable indices), which lets them take any sign. Negative right-hand sides, redundant equalities (such as a duplicated row), constraints with all-zero coefficients, and degenerate vertices are all handled: Bland's rule picks the entering and leaving variables by lowest index, so it terminates even on Beale's example, which makes the usual largest-coefficient rule cycle forever.

```js
linprog([1], [{ a: [1], op: '>=', b: -5 }], { sense: 'min', free: [0] }).value.toString();   // => '-5'

const beale = linprog([-0.75, 20, -0.5, 6], [
  { a: [0.25, -8, -1, 9], op: '<=', b: 0 },
  { a: [0.5, -12, -0.5, 3], op: '<=', b: 0 },
  { a: [0, 0, 1, 0], op: '<=', b: 1 },
], { sense: 'min' });
beale.value.toString();                             // => '-5/4'

const redundant = [{ a: [1, 2], op: '=', b: 4 }, { a: [2, 4], op: '=', b: 8 }, { a: [1, 0], op: '<=', b: 3 }];
linprog([1, 1], redundant).value.toString();        // => '7/2'
```

Problems are limited to 100 variables and 200 constraints (`RangeError` beyond that), and a malformed description throws `TypeError` (wrong shapes) or `RangeError` (a mismatched coefficient count, an unknown `op`, a `sense` other than `'max'` or `'min'`, an out-of-range `free` index). The inputs are never modified.

## Combinatorics

Lazy enumeration of arrangements and exact counting. The enumerators are generators that produce each result as a fresh array in a fixed, documented order, so they are cheap to start and safe to stop early (`permutations` of 20 items is fine as long as you do not ask for all of them). The counting functions return BigInts and accept BigInts, safe-integer numbers or digit strings.

### Enumeration

```js
import { permutations, combinations, combinationsWithReplacement, cartesianProduct, powerSet } from './calc.mjs';

[...permutations([1, 2, 3])].map((p) => p.join(''));                  // => ['123', '132', '213', '231', '312', '321']
[...permutations(['a', 'b', 'c'], 2)].map((p) => p.join(''));         // => ['ab', 'ac', 'ba', 'bc', 'ca', 'cb']
[...combinations(['a', 'b', 'c', 'd'], 2)].map((p) => p.join(''));    // => ['ab', 'ac', 'ad', 'bc', 'bd', 'cd']
[...combinationsWithReplacement([1, 2, 3], 2)].map((p) => p.join(''));   // => ['11', '12', '13', '22', '23', '33']
[...cartesianProduct([1, 2], ['a', 'b'])];                            // => [[1, 'a'], [1, 'b'], [2, 'a'], [2, 'b']]
[...powerSet([1, 2, 3])].map((s) => `{${s}}`);                        // => ['{}', '{1}', '{2}', '{3}', '{1,2}', '{1,3}', '{2,3}', '{1,2,3}']
[...permutations([1, 2], 3)];                                         // => []
[...permutations([1, 2], -1)];                                        // throws: non-negative integer
```

- `permutations(items, k = items.length)` yields ordered selections of `k` items, ordered by position (the items themselves are never compared, so any values work, and equal values are treated as different items).
- `combinations(items, k)` yields unordered selections in the original order; `combinationsWithReplacement` lets an item be chosen repeatedly.
- `cartesianProduct(...lists)` yields one item from each list, with the last list varying fastest. With no lists it yields one empty tuple; with an empty list it yields nothing.
- `powerSet(items)` yields all `2^n` subsets, smallest first.
- Asking for more items than exist (`k > n`) yields nothing, and `k = 0` yields one empty selection. A non-array or a non-integer `k` throws `TypeError` or `RangeError`.

```js
import { multisetPermutations, integerPartitions } from './calc.mjs';

[...multisetPermutations(['a', 'a', 'b'])].map((p) => p.join(''));    // => ['aab', 'aba', 'baa']
[...integerPartitions(5)].map((p) => p.join('+'));                    // => ['5', '4+1', '3+2', '3+1+1', '2+2+1', '2+1+1+1', '1+1+1+1+1']
[...integerPartitions(0)];                                            // => [[]]
```

`multisetPermutations(items)` lists each distinct ordering once when items repeat (values are matched like `Map` keys, and ordered by first appearance). `integerPartitions(n)` yields the ways to write `n` as a sum of positive integers, largest part first, in descending lexicographic order.

### Counting

```js
import { permutationCount, multinomial, stirling1, stirling2, bell, catalan, derangements, partitionCount } from './calc.mjs';

permutationCount(5, 2);                           // => 20n
permutationCount(3, 5);                           // => 0n
multinomial([2, 1, 1]);                           // => 12n
stirling2(5, 2);                                  // => 15n
stirling1(5, 2);                                  // => 50n
bell(5);                                          // => 52n
bell(25);                                         // => 4638590332229999353n
catalan(10);                                      // => 16796n
derangements(6);                                  // => 265n
partitionCount(100);                              // => 190569292n
partitionCount(1000);                             // => 24061467864032622473692149727991n
bell(5000);                                       // throws: limited to 2000
```

| Function | Counts |
| --- | --- |
| `permutationCount(n, k = n)` | ordered selections of `k` from `n`: `n! / (n - k)!` |
| `multinomial([k1, k2, ...])` | arrangements of a multiset with those multiplicities |
| `stirling2(n, k)` | ways to split `n` labelled items into `k` non-empty groups |
| `stirling1(n, k)` | (unsigned) permutations of `n` items with exactly `k` cycles |
| `bell(n)` | ways to partition `n` labelled items into groups (the sum of row `n` of `stirling2`) |
| `catalan(n)` | `C(2n, n) / (n + 1)`: balanced bracket strings, binary trees, ... |
| `derangements(n)` | permutations of `n` items with no item left in place |
| `partitionCount(n)` | integer partitions of `n` (Euler's pentagonal recurrence) |

The `O(n^2)` tables (`stirling1`, `stirling2`, `bell`) accept `n` up to 2000, and `partitionCount` up to 20000; larger values throw `RangeError`.

### Ranking permutations

`permutationRank` gives the 0-based position of a permutation of `0..n-1` in the lexicographic list of all `n!` permutations, `permutationUnrank` is its inverse, and `nextPermutation` steps to the following one. All three are exact for large `n`: the 20-item permutation at position 123456789012345678 is found without listing anything.

```js
import { permutationRank, permutationUnrank, nextPermutation } from './calc.mjs';

permutationRank([2, 0, 1]);                       // => 4n
permutationUnrank(3, 5);                          // => [2, 1, 0]
permutationUnrank(5, 0);                          // => [0, 1, 2, 3, 4]
permutationRank(permutationUnrank(20, 123456789012345678n));   // => 123456789012345678n
nextPermutation([1, 2, 3]);                       // => [1, 3, 2]
nextPermutation(['a', 'c', 'b']);                 // => ['b', 'a', 'c']
nextPermutation([3, 2, 1]);                       // => null
permutationRank([0, 0, 1]);                       // throws: permutation of 0..2
permutationUnrank(3, 6);                          // throws: below 3! = 6
```

`nextPermutation` compares items with `<` and `>` (numbers or strings), leaves its argument alone, and returns `null` after the last permutation; with repeated items it steps through the distinct arrangements. `permutationRank` and `permutationUnrank` take at most 2000 items and throw `RangeError` for an invalid permutation or a rank of `n!` or more.

## Graphs

`Graph` is a graph with exact rational edge weights. Nodes are strings or finite numbers; weights may be numbers, decimal strings, `'1/2'`-style strings or `Fraction`s, and an edge given no weight has weight 1. A graph is undirected unless created with `{ directed: true }`. Adding an edge that already exists replaces its weight (there are no parallel edges).

```js
import { Graph } from './calc.mjs';

const g = Graph.fromEdges([['a', 'b', 4], ['a', 'c', 1], ['c', 'b', 2], ['b', 'd', 5], ['c', 'd', '17/2']]);
g.nodes;                                          // => ['a', 'b', 'c', 'd']
g.neighbors('a');                                 // => ['b', 'c']
g.degree('c');                                    // => 3
g.weight('c', 'd').toString();                    // => '17/2'
g.weight('d', 'c').toString();                    // => '17/2'
g.hasEdge('b', 'a');                              // => true
g.edges.length;                                   // => 5
new Graph({ directed: true }).addEdge('a', 'b').hasEdge('b', 'a');   // => false
g.neighbors('zzz');                               // throws: Unknown node
```

Build one with `new Graph(options)` and chain `addNode(n)`, `addEdge(from, to, weight = 1)` and `removeEdge(from, to)`, or in one call with `Graph.fromEdges(list, options)` where each entry is `[from, to]` or `[from, to, weight]`. `nodes` and `neighbors(n)` come back in insertion order, `edges` lists `{ from, to, weight }` (an undirected edge appears once), and `weight(from, to)` is `undefined` when there is no edge. Unknown nodes throw `RangeError`.

### Traversal and shortest paths

```js
import { Graph } from './calc.mjs';

const g = Graph.fromEdges([['a', 'b', 4], ['a', 'c', 1], ['c', 'b', 2], ['b', 'd', 5], ['c', 'd', '17/2']]);
const tree = Graph.fromEdges([['a', 'b'], ['a', 'c'], ['b', 'd'], ['c', 'e'], ['d', 'f']]);
tree.bfs('a');                                    // => ['a', 'b', 'c', 'd', 'e', 'f']
tree.dfs('a');                                    // => ['a', 'b', 'd', 'f', 'c', 'e']

g.shortestPath('a', 'd').distance.toString();     // => '8'
g.shortestPath('a', 'd').path;                    // => ['a', 'c', 'b', 'd']
[...g.distances('a')].map(([n, d]) => `${n}=${d}`);   // => ['a=0', 'b=3', 'c=1', 'd=8']
Graph.fromEdges([['a', 'b']], { directed: true }).shortestPath('b', 'a');   // => null

const negative = Graph.fromEdges([['a', 'b', 4], ['a', 'c', 5], ['c', 'b', -3]], { directed: true });
negative.bellmanFord('a').get('b').toString();    // => '2'
negative.shortestPath('a', 'b');                  // throws: non-negative weights
```

- `bfs(start)` and `dfs(start)` return the nodes reachable from `start`, taking neighbors in insertion order.
- `shortestPath(from, to)` uses Dijkstra's algorithm and returns `{ distance, path }` with an exact `Fraction` distance, or `null` if `to` is unreachable. Ties are broken by insertion order, so the result is deterministic. `distances(from)` is a `Map` of every reachable node to its distance. Both need non-negative weights and throw `RangeError` otherwise.
- `bellmanFord(from)` returns the same kind of `Map` but allows negative weights. It throws `RangeError` if a negative cycle is reachable (an undirected edge with negative weight is one).

### Structure

```js
import { Graph } from './calc.mjs';

const g = Graph.fromEdges([['a', 'b', 4], ['a', 'c', 1], ['c', 'b', 2], ['b', 'd', 5], ['c', 'd', '17/2']]);
const deps = Graph.fromEdges([['shirt', 'tie'], ['tie', 'jacket'], ['pants', 'shoes'], ['pants', 'belt'], ['belt', 'jacket']], { directed: true });
deps.topologicalSort();                           // => ['shirt', 'pants', 'tie', 'shoes', 'belt', 'jacket']
deps.hasCycle();                                  // => false
Graph.fromEdges([['a', 'b'], ['b', 'c'], ['c', 'a']], { directed: true }).topologicalSort();   // throws: has a cycle

Graph.fromEdges([['a', 'b'], ['c', 'd'], ['d', 'e']]).addNode('lone').connectedComponents();   // => [['a', 'b'], ['c', 'd', 'e'], ['lone']]
Graph.fromEdges([['x', 'y'], ['y', 'z'], ['z', 'x'], ['z', 'w']], { directed: true }).stronglyConnectedComponents();   // => [['x', 'y', 'z'], ['w']]

const mst = g.minimumSpanningTree();
mst.edges.map((e) => `${e.from}${e.to}`);         // => ['ac', 'bc', 'bd']
mst.weight.toString();                            // => '8'
Graph.fromEdges([['a', 'b'], ['b', 'c'], ['c', 'd'], ['d', 'a']]).isBipartite();   // => true
Graph.fromEdges([['a', 'b'], ['b', 'c'], ['c', 'a']]).isBipartite();               // => false
```

- `topologicalSort()` (directed graphs) lists the nodes so every edge points forward; ties keep insertion order. It throws `RangeError` on a cycle and `TypeError` for an undirected graph. `hasCycle()` works for both kinds (a self-loop counts).
- `connectedComponents()` groups nodes joined by edges, ignoring direction, with each group in insertion order and the groups ordered by their first node. `stronglyConnectedComponents()` (directed only) groups nodes that can all reach each other, using Kosaraju's algorithm with no recursion, so large graphs are fine.
- `minimumSpanningTree()` (undirected only) uses Kruskal's algorithm and returns `{ edges, weight }`; for a disconnected graph it returns a spanning forest.
- `isBipartite()` says whether the nodes split into two groups with every edge between them (direction ignored; a self-loop rules it out).

## Geometry

Exact plane geometry with rational coordinates. A point is a `Point` (immutable, with `Fraction` coordinates `x` and `y`), and every function also accepts an `[x, y]` pair or an `{ x, y }` object whose coordinates may be numbers, strings such as `'1/2'`, or `Fractions`. A polygon is an array of points in order around its boundary; the last point connects back to the first.

```js
import { Point, orientation, cross, distance2, distance } from './calc.mjs';

new Point('1/2', 2).toString();                        // => '(1/2, 2)'
Point.from([1, 2]).add([3, 4]).toString();             // => '(4, 6)'
Point.from({ x: 1, y: 2 }).scale('1/2').toString();    // => '(1/2, 1)'
orientation([0, 0], [1, 0], [1, 1]);                   // => 1
orientation([0, 0], [1, 0], [1, -1]);                  // => -1
orientation([0, 0], [1, 1], [3, 3]);                   // => 0
cross([0, 0], [1, 0], [0, 1]).toString();              // => '1'
distance2([0, 0], [3, 4]).toString();                  // => '25'
distance([0, 0], [3, 4]);                              // => 5
Point.from([1]);                                       // throws: Expected a Point
```

`orientation(a, b, c)` is `+1` when `a -> b -> c` turns left (counter-clockwise), `-1` for a right turn and `0` when the points are collinear. `cross(o, a, b)` is the exact cross product behind it, twice the signed area of the triangle. `distance2` is the exact squared distance and `distance` its floating-point square root.

### Polygons

```js
import { signedArea, polygonArea, perimeter, centroid, isConvex, pointInPolygon } from './calc.mjs';

const square = [[0, 0], [4, 0], [4, 4], [0, 4]];
const ell = [[0, 0], [4, 0], [4, 2], [2, 2], [2, 4], [0, 4]];
signedArea(square).toString();                         // => '16'
signedArea([...square].reverse()).toString();          // => '-16'
polygonArea(ell).toString();                           // => '12'
perimeter(square);                                     // => 16
centroid(square).toString();                           // => '(2, 2)'
centroid(ell).toString();                              // => '(5/3, 5/3)'
isConvex(square);                                      // => true
isConvex(ell);                                         // => false
pointInPolygon([2, 2], square);                        // => 'inside'
pointInPolygon([4, 2], square);                        // => 'boundary'
pointInPolygon([5, 2], square);                        // => 'outside'
pointInPolygon([3, 3], ell);                           // => 'outside'
centroid([[0, 0], [1, 1], [2, 2]]);                    // throws: zero area
```

- `signedArea` is positive for counter-clockwise vertices and negative for clockwise ones (shoelace formula); `polygonArea` is its absolute value. Both are exact `Fraction`s. `perimeter` is floating point.
- `centroid` is the exact center of mass of a simple polygon and throws `RangeError` when the area is zero.
- `isConvex` is true when every turn goes the same way; collinear vertices are allowed, and an all-collinear polygon is not convex.
- `pointInPolygon` is exact, so a point on an edge or vertex reports `'boundary'`, never a rounding-dependent answer. It works for concave polygons too.

Every polygon function needs at least three points (`RangeError` otherwise) and a `TypeError` for non-arrays.

### Convex hull

`convexHull(points)` returns the hull counter-clockwise starting from the lowest-leftmost point, with duplicates and collinear points removed (Andrew's monotone chain). Fewer than three distinct points, or all-collinear input, give the distinct points or the two extremes.

```js
import { convexHull } from './calc.mjs';

convexHull([[0, 0], [2, 0], [1, 1], [4, 0], [4, 4], [0, 4], [2, 2], [4, 2]]).map(String);   // => ['(0, 0)', '(4, 0)', '(4, 4)', '(0, 4)']
convexHull([[0, 0], [1, 1], [2, 2], [3, 3]]).map(String);                                    // => ['(0, 0)', '(3, 3)']
convexHull([[1, 1], [1, 1]]).map(String);                                                    // => ['(1, 1)']
convexHull([]);                                                                              // => []
```

### Intersections and circles

```js
import { segmentIntersection, lineIntersection, circumcircle } from './calc.mjs';

String(segmentIntersection([0, 0], [4, 4], [0, 4], [4, 0]).point);       // => '(2, 2)'
segmentIntersection([0, 0], [1, 1], [3, 0], [3, 5]).type;                // => 'none'
segmentIntersection([0, 0], [4, 0], [2, 0], [6, 0]).type;                // => 'overlap'
String(segmentIntersection([0, 0], [4, 0], [2, 0], [6, 0]).from);        // => '(2, 0)'
String(lineIntersection([0, 0], [3, 1], [0, 1], [3, 0]));                // => '(3/2, 1/2)'
lineIntersection([0, 0], [1, 1], [0, 1], [1, 2]);                        // => null
String(circumcircle([0, 0], [4, 0], [0, 3]).center);                     // => '(2, 3/2)'
circumcircle([0, 0], [4, 0], [0, 3]).radius2.toString();                 // => '25/4'
circumcircle([0, 0], [1, 1], [2, 2]);                                    // throws: collinear
```

- `segmentIntersection(a, b, c, d)` returns `{ type: 'point', point }` where the segments meet (touching at an endpoint counts), `{ type: 'overlap', from, to }` for collinear segments that share a stretch, or `{ type: 'none' }`. Single-point segments are handled.
- `lineIntersection(a, b, c, d)` intersects the infinite lines through the two pairs. It returns `null` for parallel or identical lines and throws `RangeError` if either pair is a single point.
- `circumcircle(a, b, c)` gives `{ center, radius2 }`, with the exact squared radius; collinear points throw `RangeError`.

## Number formatting

Exact conversions between numbers and text: radix expansions with repeating digits, Roman numerals, English words and ordinals.

### Radix expansions

`toRadix(value, base = 10)` writes a rational number exactly in any base from 2 to 36, with the repeating digits in parentheses; `fromRadix(text, base = 10)` reads that notation back to an exact `Fraction`. `value` may be anything `Fraction.from` accepts.

```js
import { toRadix, fromRadix, Fraction } from './calc.mjs';

toRadix(Fraction.parse('1/3'));                    // => '0.(3)'
toRadix(Fraction.parse('1/6'));                    // => '0.1(6)'
toRadix(Fraction.parse('22/7'));                   // => '3.(142857)'
toRadix(Fraction.parse('-25/2'));                  // => '-12.5'
toRadix(255, 16);                                  // => 'ff'
toRadix(Fraction.parse('5/6'), 2);                 // => '0.1(10)'
toRadix(Fraction.parse('-1/10'), 2);               // => '-0.0(0011)'
fromRadix('0.(3)').toString();                     // => '1/3'
fromRadix('0.1(6)').toString();                    // => '1/6'
fromRadix('0.(9)').toString();                     // => '1'
fromRadix('-ff.8', 16).toString();                 // => '-511/2'
fromRadix('0.11(01)', 2).toString();               // => '5/6'
fromRadix('12', 2);                                // throws: Invalid digit "2" for base 2
toRadix(1, 37);                                    // throws: base from 2 to 36
```

The expansion is as short as possible: it never prints `(0)` or `(9)`. A period longer than 10000 digits (adjustable with `{ maxDigits }`) throws `RangeError`. `fromRadix` accepts an optional sign, digits (either case), an optional `.` with fixed digits and then a `(repeating)` part, and rejects anything else with `SyntaxError`.

### Roman numerals

```js
import { toRoman, fromRoman } from './calc.mjs';

toRoman(1994);                                     // => 'MCMXCIV'
toRoman(2024);                                     // => 'MMXXIV'
toRoman(3999);                                     // => 'MMMCMXCIX'
fromRoman('mcmxciv');                              // => 1994
fromRoman('XLII');                                 // => 42
fromRoman('IIII');                                 // throws: Invalid Roman numeral
toRoman(4000);                                     // throws: from 1 to 3999
```

`toRoman` takes an integer from 1 to 3999. `fromRoman` ignores case and surrounding spaces but accepts only the canonical spelling, so `IIII`, `IC` and `VX` are `SyntaxError`s.

### Words and ordinals

```js
import { toWords, toOrdinal } from './calc.mjs';

toWords(0);                                        // => 'zero'
toWords(21);                                       // => 'twenty-one'
toWords(1234);                                     // => 'one thousand two hundred thirty-four'
toWords(100005);                                   // => 'one hundred thousand five'
toWords(-7);                                       // => 'minus seven'
toWords(10n ** 33n);                               // => 'one decillion'
toOrdinal(1);                                      // => '1st'
toOrdinal(12);                                     // => '12th'
toOrdinal(22);                                     // => '22nd'
toOrdinal(113);                                    // => '113th'
toWords(10n ** 36n);                               // throws: below 10^36
```

`toWords` accepts integers of any form `number-theory` takes (numbers, BigInts, digit strings) with a magnitude below 10^36, and writes no "and" (`one hundred one`). `toOrdinal` appends `st`, `nd`, `rd` or `th`, treating 11, 12 and 13 (and 111, 112, 113 ...) as `th`.

## Probability

Discrete probabilities are exact `Fraction`s. A probability argument may be a number, a decimal string, a `'1/6'`-style string or a `Fraction`, and must be between 0 and 1 (`RangeError` otherwise). Counts must be integers (`n` is limited to 5000).

```js
import { binomialPmf, binomialCdf, hypergeometricPmf, geometricPmf, geometricCdf } from './calc.mjs';

binomialPmf(10, 3, '1/2').toString();            // => '15/128'
binomialCdf(10, 3, '1/2').toString();            // => '11/64'
binomialPmf(5, 0, 0.1).toString();               // => '59049/100000'
hypergeometricPmf(52, 4, 5, 2).toString();       // => '2162/54145'
geometricPmf(3, '1/6').toString();               // => '25/216'
geometricCdf(3, '1/6').toString();               // => '91/216'
binomialPmf(5, 1, '3/2');                        // throws: between 0 and 1
```

- `binomialPmf(n, k, p)` / `binomialCdf(n, k, p)`: successes among `n` independent trials, `P(X = k)` and `P(X <= k)`.
- `hypergeometricPmf(population, successes, draws, k)`: `k` successes when drawing without replacement. Impossible draws give 0.
- `geometricPmf(k, p)` / `geometricCdf(k, p)`: the first success happens on trial `k` (counting from 1) / by trial `k`.

### Distributions

`Distribution` is an immutable finite distribution built from `[value, probability]` pairs. Equal values are merged, zero probabilities dropped, the outcomes sorted, and the probabilities must sum to exactly 1 (`RangeError` otherwise).

```js
import { Distribution } from './calc.mjs';

const die = Distribution.die(6);
die.pmf(4).toString();                          // => '1/6'
die.cdf(3).toString();                          // => '1/2'
die.quantile('1/2').toString();                 // => '3'
die.mean().toString();                          // => '7/2'
die.variance().toString();                      // => '35/12'
die.expectation((x) => x.mul(x)).toString();    // => '91/6'
const twoDice = die.convolve(die);
twoDice.pmf(7).toString();                      // => '1/6'
twoDice.toString().slice(0, 29);                // => '2: 1/36, 3: 1/18, 4: 1/12, 5:'
die.repeat(4).mean().toString();                // => '14'
Distribution.bernoulli('1/3').repeat(6).toString() === Distribution.binomial(6, '1/3').toString();   // => true
new Distribution([[1, '1/2']]);                 // throws: sum to 1
```

| Member | Result |
| --- | --- |
| `new Distribution(pairs)` | from `[value, probability]` pairs |
| `Distribution.uniform(values)`, `.die(sides = 6)`, `.bernoulli(p)`, `.binomial(n, p)` | common distributions |
| `d.support`, `d.outcomes` | the values / the `[value, probability]` pairs |
| `d.pmf(x)`, `d.cdf(x)` | `P(X = x)` and `P(X <= x)` as `Fraction`s |
| `d.quantile(p)` | the smallest value whose cdf is at least `p` (`0 < p <= 1`) |
| `d.expectation(fn)`, `d.mean()`, `d.variance()` | exact `Fraction`s (`fn` takes and returns exact values) |
| `d.stddev()` | the standard deviation as a floating-point number |
| `d.convolve(other)`, `d.repeat(n)` | the distribution of a sum of independent copies |
| `d.sample(u)` | the outcome at `u` in `[0, 1)` as a number; pass `Math.random()` to draw a sample |

### Normal distribution

The normal functions use floating point (`mu` defaults to 0 and `sigma` to 1; `sigma` must be positive). `normalCdf` stays accurate in the far tails, so `normalCdf(-8)` is about `6.2e-16` rather than rounding to zero.

```js
import { normalPdf, normalCdf, normalQuantile } from './calc.mjs';

normalCdf(0);                                    // => 0.5
normalCdf(1.96).toFixed(6);                      // => '0.975002'
normalCdf(12, 10, 2).toFixed(6);                 // => '0.841345'
normalPdf(0).toFixed(6);                         // => '0.398942'
normalQuantile(0.975).toFixed(6);                // => '1.959964'
normalQuantile(0.975, 100, 15).toFixed(3);       // => '129.399'
normalQuantile(1);                               // throws: strictly between 0 and 1
normalCdf(1, 0, 0);                              // throws: positive
```

`normalQuantile(p)` inverts `normalCdf` by bisection, for `p` strictly between 0 and 1.

## Complex numbers

`Complex` is an immutable complex number whose real and imaginary parts are exact `Fraction`s. Operations accept a `Complex`, a number, a `Fraction` or a string such as `'1+2i'`.

```js
import { Complex, quadraticRoots, evaluateAt, Polynomial } from './calc.mjs';

const z = Complex.parse('3 + 4i');
z.toString();                              // => '3 + 4i'
Complex.parse('-2.5i').toString();         // => '-5/2i'
Complex.parse('1/2 - 3/4i').toString();    // => '1/2 - 3/4i'
z.add('1 - i').toString();                 // => '4 + 3i'
z.mul('1 - 2i').toString();                // => '11 - 2i'
z.div('3 - 4i').toString();                // => '-7/25 + 24/25i'
z.conj().toString();                       // => '3 - 4i'
z.abs2().toString();                       // => '25'
z.abs();                                   // => 5
Complex.I.pow(2).toString();               // => '-1'
Complex.parse('1 + i').pow(8).toString();  // => '16'
Complex.parse('3 + 4i').pow(-2).toString();   // => '-7/625 - 24/625i'
Complex.parse('3 + 4i').sqrt().toString();    // => '2 + i'
Complex.parse('-4').sqrt().toString();        // => '2i'
Complex.parse('2').sqrt();                    // throws: does not have rational parts
Complex.parse('3 4');                         // throws: Invalid complex number
```

Parsing takes a real part, an imaginary part written with a lowercase `i` after its number (`i` alone means 1), or both, with a sign between them; spaces are allowed around the signs. A malformed string throws `SyntaxError`. `toString()` prints in the same notation, so it parses back to the same value.

- `abs2()` is `|z|^2` as an exact `Fraction`. `abs()` and `arg()` are floating point (`arg` in radians, from -pi to pi).
- `pow(n)` takes an integer, negative allowed, up to 10000 in size. `inverse()` and `div` throw `RangeError` on zero.
- `sqrt()` returns the principal root (real part not negative). It works only when both parts of the root are rational, and otherwise throws `RangeError`.

### Quadratics and polynomials

`quadraticRoots(a, b, c)` returns both roots of `a*x^2 + b*x + c` as `Complex`es, a repeated root listed twice. It needs `a` nonzero and a discriminant that is a rational square (negative is fine, which gives a pair of conjugate roots). `evaluateAt(polynomial, z)` evaluates a [`Polynomial`](#polynomials) at a complex point, exactly.

```js
quadraticRoots(2, -3, 1).map(String);                  // => ['1/2', '1']
quadraticRoots(1, 0, 1).map(String);                   // => ['-i', 'i']
quadraticRoots(1, 2, 5).map(String);                   // => ['-1 - 2i', '-1 + 2i']
quadraticRoots(4, 4, 5).map(String);                   // => ['-1/2 - i', '-1/2 + i']
evaluateAt(Polynomial.parse('x^2 + 1'), 'i').toString();                   // => '0'
evaluateAt(Polynomial.parse('x^2 - 2*x + 5'), '1 + 2i').toString();        // => '0'
evaluateAt(Polynomial.parse('x^3'), '1 + i').toString();                   // => '-2 + 2i'
quadraticRoots(1, 0, -2);                              // throws: rational parts
quadraticRoots(0, 1, 1);                               // throws: must not be zero
```

## Regression

Relationships between two equal-length arrays, `xs` and `ys`. Every function throws `TypeError` for non-arrays or non-number entries, and `RangeError` for arrays of different lengths or fewer than two points. The floating-point functions also reject `NaN` and `Infinity`.

```js
import { covariance, correlation, linearRegression } from './calc.mjs';

covariance([1, 2, 3, 4], [2, 4, 5, 9]);                         // => 2.75
covariance([1, 2, 3, 4], [2, 4, 5, 9], { sample: true });       // => 11 / 3
correlation([1, 2, 3], [2, 4, 6]);                              // => 1
correlation([1, 2, 3], [6, 4, 2]);                              // => -1
linearRegression([0, 1, 2, 3], [1, 3, 5, 7]);                   // => { slope: 2, intercept: 1, r2: 1 }
linearRegression([1, 2, 3, 4], [2, 4, 5, 9]).slope;             // => 2.2
correlation([1, 2, 3], [4, 4, 4]);                              // throws: constant
linearRegression([2, 2, 2], [1, 2, 3]);                         // throws: every x is the same
```

`covariance` is the population covariance unless you pass `{ sample: true }` (divide by n - 1). `correlation` is Pearson's coefficient, always between -1 and 1; it is undefined, and throws, when either array is constant. `linearRegression` returns the ordinary least-squares line `y = slope * x + intercept` together with `r2`, the share of the variance of `y` the line explains (it is 1 when every `y` is equal, since the line then fits exactly). It throws when every `x` is the same.

### Exact polynomial fits

`fitPolynomial(xs, ys, degree)` solves the normal equations with `Fraction`s, so the least-squares polynomial comes back exact as a [`Polynomial`](#polynomials). Entries may be numbers (taken in their shortest decimal form), decimal strings, `'1/2'`-style strings or `Fraction`s. With `degree + 1` distinct `x` values it interpolates the points exactly. It needs at least `degree + 1` distinct `x` values and a degree from 0 to 30. `rSquared(xs, ys, polynomial)` gives the exact coefficient of determination as a `Fraction` (negative when the model is worse than the mean).

```js
import { fitPolynomial, rSquared } from './calc.mjs';

const line = fitPolynomial([0, 1, 2, 3], [1, 3, 2, 5], 1);
line.toString();                                         // => '11 * x / 10 + 11 / 10'
rSquared([0, 1, 2, 3], [1, 3, 2, 5], line).toString();   // => '121/175'
fitPolynomial([0, 1, 2], [1, 0, 3], 2).toString();       // => '2 * x ^ 2 - 3 * x + 1'
fitPolynomial([1, 2, 3, 4], [1, 2, 3, 5], 0).toString(); // => '11 / 4'
fitPolynomial([0.1, 0.2, 0.3], ['0.2', '0.4', '0.6'], 1).toString();   // => '2 * x'
fitPolynomial([1, 1, 1], [1, 2, 3], 1);                  // throws: at least 2 distinct x values
```

## Number theory

Exact integer arithmetic on BigInt. Integer arguments may be BigInts, safe-integer numbers or digit strings (`'123456789012345678901234567890'`); results are BigInts, except where noted. A non-integer or unsafe number throws `RangeError` (pass a BigInt instead), other non-integers throw `TypeError`.

```js
import { gcd, lcm, extendedGcd } from './calc.mjs';

gcd(12, 18);                                  // => 6n
gcd(12, 18, 27);                              // => 3n
gcd(0, 5);                                    // => 5n
gcd(-12, 18);                                 // => 6n
gcd(2n ** 100n, 6n ** 50n) === 2n ** 50n;     // => true
gcd('123456789012345678901234567890', '987654321098765432109876543210');   // => 9000000000900000000090n
lcm(4, 6, 10);                                // => 60n
lcm(0, 5);                                    // => 0n
extendedGcd(240, 46);                         // => { gcd: 2n, x: -9n, y: 47n }
```

`extendedGcd(a, b)` returns the Bézout coefficients: `a*x + b*y = gcd`.

### Modular arithmetic

```js
import { modPow, modInverse, chineseRemainder } from './calc.mjs';

modPow(4, 13, 497);                           // => 445n
modPow(2, 100, 1000000007);                   // => 976371285n
modPow(2, -1, 7);                             // => 4n
modInverse(3, 11);                            // => 4n
modInverse(10, 17);                           // => 12n
chineseRemainder([[2, 3], [3, 5], [2, 7]]);   // => { remainder: 23n, modulus: 105n }
chineseRemainder([[1, 4], [3, 6]]);           // => { remainder: 9n, modulus: 12n }
```

`modPow(base, exponent, modulus)` uses repeated squaring, so enormous exponents are fine; a negative exponent needs an invertible base. `chineseRemainder` solves `x ≡ r (mod m)` for every `[r, m]` pair; the moduli need not be coprime, and it throws `RangeError` when the congruences contradict each other.

### Primes and factorization

`isPrime` is a Miller-Rabin test, deterministic for every `n` below 3.3 × 10²⁴ and, above that, run with 16 fixed bases that no known composite passes. `factorize` uses trial division and Pollard's rho, so a 60-bit semiprime takes milliseconds.

```js
import { isPrime, nextPrime, primesUpTo, factorize, factorString, divisors, eulerPhi } from './calc.mjs';

isPrime(97);                                  // => true
isPrime(561);                                 // => false
isPrime(2n ** 61n - 1n);                      // => true
isPrime(2n ** 67n - 1n);                      // => false
nextPrime(100);                               // => 101n
nextPrime(1000000000n);                       // => 1000000007n
primesUpTo(30);                               // => [2, 3, 5, 7, 11, 13, 17, 19, 23, 29]
primesUpTo(100000).length;                    // => 9592
factorize(360);                               // => [[2n, 3n], [3n, 2n], [5n, 1n]]
factorize(1);                                 // => []
factorize(2n ** 67n - 1n);                    // => [[193707721n, 1n], [761838257287n, 1n]]
factorString(360);                            // => '2^3 * 3^2 * 5'
factorString((2n ** 61n - 1n) * (2n ** 31n - 1n));   // => '2147483647 * 2305843009213693951'
divisors(36);                                 // => [1n, 2n, 3n, 4n, 6n, 9n, 12n, 18n, 36n]
eulerPhi(36);                                 // => 12n
```

`primesUpTo(n)` is a sieve (n up to 10,000,000) and returns plain numbers; `factorize` returns ascending `[prime, exponent]` pairs and `[]` for 1.

### Counting

```js
import { factorial, binomial, fibonacci } from './calc.mjs';

factorial(25);                                // => 15511210043330985984000000n
binomial(52, 5);                              // => 2598960n
binomial(100, 50);                            // => 100891344545564193334812497256n
binomial(5, 6);                               // => 0n
fibonacci(90);                                // => 2880067194370816120n
fibonacci(100);                               // => 354224848179261915075n
fibonacci(1000).toString().length;            // => 209
```

`factorial` accepts `n` up to 100,000 and `fibonacci` (fast doubling) up to 1,000,000.

### Continued fractions

`continuedFraction(x)` returns the terms `[a0; a1, a2, ...]` of a rational (a Fraction, or anything `Fraction.from` accepts) as BigInts; `fromContinuedFraction` is its exact inverse, `convergents` lists the successive approximations, and `limitDenominator(x, max)` finds the closest fraction whose denominator is at most `max`.

```js
import { Fraction, continuedFraction, fromContinuedFraction, convergents, limitDenominator } from './calc.mjs';

continuedFraction(new Fraction(415n, 93n));     // => [4n, 2n, 6n, 7n]
continuedFraction('3.245');                      // => [3n, 4n, 12n, 4n]
continuedFraction(new Fraction(-7n, 3n));        // => [-3n, 1n, 2n]
fromContinuedFraction([4, 2, 6, 7]).toString();  // => '415/93'
convergents(Fraction.parse('1.6180339887')).slice(0, 7).map(String);   // => ['1', '2', '3/2', '5/3', '8/5', '13/8', '21/13']
limitDenominator(Math.PI, 10).toString();        // => '22/7'
limitDenominator(Math.PI, 100).toString();       // => '311/99'
limitDenominator(Math.PI, 1000).toString();      // => '355/113'
limitDenominator(-Math.PI, 1000).toString();     // => '-355/113'
limitDenominator(Math.SQRT2, 50).toString();     // => '41/29'
```

Every term after the first must be positive when you build a fraction from terms.

```js
import { gcd, modInverse, chineseRemainder, factorize, fromContinuedFraction } from './calc.mjs';

gcd(1.5, 3);                           // throws: safe integer
gcd('abc', 3);                         // throws: Expected value to be an integer
modInverse(2, 4);                      // throws: 2 has no inverse modulo 4 (gcd is 2)
chineseRemainder([[1, 4], [2, 6]]);    // throws: The congruences have no common solution
factorize(0);                          // throws: Expected a positive integer to factorize
fromContinuedFraction([1, 0]);         // throws: Continued fraction terms after the first must be positive
```

## Exact mode

By default arithmetic uses JavaScript numbers, so `0.1 + 0.2` is `0.30000000000000004`. Pass `{ exact: true }` to `calc`, `evaluate` or `new Calculator` to compute with exact rational numbers instead. Every result is then a `Fraction`: an immutable value with a BigInt `numerator` and `denominator`, always in lowest terms with a positive denominator.

```js
import { Calculator, Fraction, calc } from './calc.mjs';

const exact = { exact: true };
calc('0.1 + 0.2', {}, {}, exact).toString();           // => '3/10'
calc('1/3 + 1/6', {}, {}, exact).toString();           // => '1/2'
calc('1/3 * 3', {}, {}, exact).toString();             // => '1'
calc('2 ^ 100', {}, {}, exact).toString();             // => '1267650600228229401496703205376'
calc('2 ^ -3', {}, {}, exact).toString();              // => '1/8'
calc('123456789012345678901234567890 + 1', {}, {}, exact).toString();   // => '123456789012345678901234567891'
calc('sqrt(9/4)', {}, {}, exact).toString();           // => '3/2'
calc('max(1/3, 0.3, 1/4)', {}, {}, exact).toString();  // => '1/3'
calc('x + y', { x: 0.1, y: 2n }, {}, exact).toString();   // => '21/10'
calc('0.1 + 0.2');                                     // => 0.30000000000000004

const c = new Calculator({}, exact);
c.run('f(x) = x / 3');                 // => undefined
c.run('f(1) + f(2)').toString();       // => '1'
```

Rules:

- Number literals are read from their source text, so `0.1` is exactly 1/10 and integers of any size are exact. `1e3` and `2.5e-2` work too (exponents up to 10000).
- Variables can be numbers (taken at their shortest decimal form, so `0.1` is 1/10), BigInts or Fractions. In the default mode a Fraction variable is rejected.
- `+ - * /` and unary `-` are exact. Division by zero is an error.
- `^` needs an integer exponent (negative is fine, `0 ^ 0` is 1). Fractional exponents, and exponents beyond 10000 in size, are errors.
- `sqrt` succeeds only when the argument is a perfect square of a rational (`sqrt(9/4)`); `sin` and `cos` only for 0. Anything else is an error like `"sqrt(2)" has no exact rational value`. `min` and `max` are exact.

```js
import { Fraction, calc } from './calc.mjs';

const exact = { exact: true };
calc('sqrt(2)', {}, {}, exact);        // throws: "sqrt(2)" has no exact rational value
calc('sin(1)', {}, {}, exact);         // throws: "sin(1)" has no exact rational value
calc('2 ^ 0.5', {}, {}, exact);        // throws: Exact mode only supports integer exponents (got 1/2)
calc('2 ^ 10001', {}, {}, exact);      // throws: too large for exact mode (limit 10000)
calc('1 / (1/2 - 1/2)', {}, {}, exact);   // throws: Division by zero

new Fraction(6n, -4n).toString();              // => '-3/2'
Fraction.parse('2.5e-2').toString();           // => '1/40'
Fraction.from(0.1).toString();                 // => '1/10'
new Fraction(1n, 3n).add(new Fraction(1n, 6n)).toString();   // => '1/2'
new Fraction(1n, 4n).toNumber();               // => 0.25
new Fraction(1n, 3n).compare(new Fraction(1n, 2n));          // => -1
```

`Fraction` has `add`, `sub`, `mul`, `div`, `neg`, `abs`, `inverse`, `pow(integer)`, `compare`, `equals`, `sign`, `isZero`, `isInteger`, `toNumber` and `toString` (`"3/4"`, or `"3"` for whole numbers), plus the static `Fraction.from(value)` and `Fraction.parse(text)` (accepts `3/4`, `-0.5`, `.25`, `1e3`). `from` takes a Fraction, BigInt, finite number or string. Dividing by zero throws a `RangeError`.

## REPL (`repl.mjs`)

```
node tools/r13-a/repl.mjs            # floating point
node tools/r13-a/repl.mjs --exact    # exact fractions
```

| Input | Effect |
| --- | --- |
| `1 + 2 * 3` | Evaluates and prints the result |
| `x = 5` | Assigns a variable (REPL only) and prints `x = 5` |
| `f(x) = x * 2` | Defines a function and prints `defined f(x)` |
| `ans` | A variable that always holds the last result; it cannot be assigned to |
| `!!` | Re-runs the previous history entry |
| `!n` | Re-runs history entry number `n` |
| `:vars` | Lists variables (sorted, including `ans`), then functions, or `(none)` |
| `:history` | Lists previous inputs, numbered from 1; commands are not recorded |
| `:help` | Prints a summary of all of this |
| `:quit` | Exits (also `:q` and `:exit`; end of input exits too) |

### Analysis commands

The REPL also exposes the pretty-printer, derivatives, solver, tables and plots. The expression comes first, then `;`-separated clauses (the semicolon keeps clause words such as `in` or `size` from clashing with your variable names). Your variables and functions are available inside these expressions, and the numeric commands use floating point even with `--exact`.

| Command | Clauses | Output |
| --- | --- | --- |
| `:fmt <expr>` | none | the expression (or definition) in normalized form |
| `:d <expr>` | `wrt <var>` | the symbolic derivative, by `x` unless told otherwise |
| `:solve <expr or equation>` | `near <guess>` or `in <from> <to>`; `wrt <var>` | one root by Newton's method, or every root in the interval (`no roots in [a, b]` if none) |
| `:table <expr>` | `in <from> <to>`, `steps <n>`, `wrt <var>` | a table; defaults are `-10` to `10` in 10 steps |
| `:plot <expr>` | `in <from> <to>`, `size <w> <h>`, `y <min> <max>`, `wrt <var>` | an ASCII graph; defaults are `-10` to `10`, 60 x 20 |
| `:int <expr>` | `in <from> <to>` (required), `wrt <var>` | the definite integral |
| `:taylor <expr>` | `order <n>` (5), `at <point>` (0), `float`, `wrt <var>` | the Taylor polynomial; exact fractions unless `float` is given |
| `:expand <expr>` | `wrt <var>` | the expression expanded to an exact polynomial, see [Polynomials](#polynomials) |
| `:roots <expr or equation>` | `wrt <var>` | the factored form and every rational root of a polynomial |
| `:convert <number> <unit> to <unit>` | none | the exact converted value, see [Units](#units) |
| `:factor <n>`, `:prime <n>` | none | the prime factorization / whether `n` is prime (and the next prime if not) |
| `:gcd <a> <b> ...`, `:lcm <a> <b> ...` | none | the greatest common divisor / least common multiple |

These commands are not recorded in the history and do not change `ans`. Clause errors are reported as `error: ...` like any other (an unknown clause, a missing or non-numeric value, a clause given twice, `near` together with `in`).

```repl
> :fmt 1+2*(3)
1 + 2 * 3
> :d x^3
3 * x ^ 2
> :d x*y ; wrt y
x
> a = 3
a = 3
> :solve a*x = 6 ; near 1
x = 2
> f(x) = x^2 - 2
defined f(x)
> :solve f(x) = 0 ; in 0 2
x = 1.41421356237
> :solve x^2 = 4 ; in -5 5
x = -2
x = 2
> :solve x^2 + 1 ; in -5 5
no roots in [-5, 5]
> :table f(x) ; in 0 2 ; steps 2
x | f(x)
--+-----
0 |   -2
1 |   -1
2 |    2
> :plot x ; in -2 2 ; size 5 5 ; y -2 2
  | *
  |*
--*--
 *|
* |
x: -2 .. 2   y: -2 .. 2
> :int x^2 ; in 0 3
9
> :taylor sin(x)
x - x ^ 3 / 6 + x ^ 5 / 120
> :taylor x^2 ; at 1 ; order 3
1 + 2 * (x - 1) + (x - 1) ^ 2
> :taylor sin(x) ; at 1 ; order 1 ; float
0.841470984808 + 0.540302305868 * (x - 1)
> :convert 5 km to m
5000 m
> :convert 1 mile to km
1.609344 km
> :convert 100 C to F
212 F
> :convert 5 km/h to m/s
25/18 ≈ 1.38888888889 m/s
> :convert 5 m to s
error: Cannot convert 5 m to s: dimensions m and s differ
> :factor 360
360 = 2^3 * 3^2 * 5
> :factor 1267650600228229401496703205376
1267650600228229401496703205376 = 2^100
> :prime 100
100 is not prime; the next prime is 101
> :gcd 12 18 27
3
> :lcm 4 6 10
60
> :factor 0
error: Expected a positive integer to factorize
> :int x
error: Expected "in <from> <to>"
> :d x ; wrt
error: Clause "wrt" expects 1 value but got 0
> :solve x
error: Expected "near <guess>" or "in <from> <to>"
```

With `--exact` every result is a fraction in lowest terms, with the rules from [Exact mode](#exact-mode); `ans`, variables and `:vars` hold fractions too. Any other option is an error (exit code 1).

A re-run with `!!` or `!n` prints `[n] <entry>` first and is added to the history as a new entry. Results are displayed with 12 significant digits, so `0.1 + 0.2` shows `0.3`, while `ans` keeps the exact value. Errors are printed as `error: <message>` and the session carries on.

A session (lines starting with `> ` are what you type):

```repl
> 1 + 2 * 3
7
> x = 5
x = 5
> x * 2
10
> ans + 1
11
> f(x) = x ^ 2
defined f(x)
> f(4)
16
> max(1, f(3), 4)
9
> 0.1 + 0.2
0.3
> 1 / 0
error: Division by zero
> ans = 1
error: "ans" is read-only
> :vars
ans = 0.3
x = 5
f(x)
> :nope
error: unknown command ":nope" (try :help)
```

An exact-mode session (`node tools/r13-a/repl.mjs --exact`):

```repl-exact
> 0.1 + 0.2
3/10
> x = 1/3
x = 1/3
> x * 3
1
> f(n) = n ^ 2 / 4
defined f(n)
> f(3)
9/4
> sqrt(f(3))
3/2
> sqrt(2)
error: "sqrt(2)" has no exact rational value
> 2 ^ 100
1267650600228229401496703205376
> :vars
ans = 1267650600228229401496703205376
x = 1/3
f(n)
```

History:

```repl
> 2 + 3
5
> x = 4
x = 4
> !!
[2] x = 4
x = 4
> !1
[1] 2 + 3
5
> :history
1: 2 + 3
2: x = 4
3: x = 4
4: 2 + 3
> !9
error: no history entry 9
```

Results go to stdout and errors to stderr. The `> ` prompt and the banner are only printed when stdin is a terminal, so the REPL can be scripted with piped input:

```
$ printf 'x = 3\nx * x\n:quit\n' | node tools/r13-a/repl.mjs
x = 3
9
```

Once `:quit` is read, any remaining lines are ignored. The exit code is always 0.
