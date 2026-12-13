# r13-e

Small, dependency-free JavaScript (ES modules, Node's built-in test runner).

| File | What it is |
| --- | --- |
| `calc.mjs` | Expression calculator library; the public entry point (`tokenize`, `parse`, `evaluate`, `calculate`, error classes) |
| `lexer.mjs` | Tokenizer used by `calc.mjs` |
| `parser.mjs` | Recursive-descent parser used by `calc.mjs` (the grammar is documented at its top) |
| `evaluator.mjs` | Evaluator, built-in functions and user-defined functions used by `calc.mjs` |
| `taylor.mjs` | `taylor`: Taylor series of an expression as polynomial coefficients, computed on truncated power series |
| `ode.mjs` | `solveOde`: numerical solutions of differential equations and systems (adaptive RK45 or fixed RK4) |
| `regression.mjs` | `covariance`, `correlation`, `linearRegression`, `polyFit`, `rSquared`: least-squares fits of data points |
| `polynomial.mjs` | `toPolynomial`, `polyMultiply`, `polyDivide`, `polyRoots`, ...: polynomials as coefficient arrays, with real and complex roots |
| `bases.mjs` | `toBase`, `fromBase`, `parseInteger`, `bitAnd`, `shiftLeft`, `popcount`, ...: number bases, two's complement and bitwise operations with BigInt |
| `numtheory.mjs` | `gcd`, `lcm`, `factorial`, `binomial`, `fibonacci`, `modPow`, `isPrime`, `primeFactors`, ...: exact integer number theory with BigInt |
| `matrix.mjs` | `parseMatrix`, `determinant`, `inverse`, `solveLinear`, `rank`, ...: matrices as arrays of rows |
| `units.mjs` | `convert`, `convertQuantity`, `parseUnit`, `dimensions`, `compatible`, `unitCatalog`: unit conversion with SI and binary prefixes |
| `plot.mjs` | `plot`: ASCII graphs of one or more expressions |
| `numeric.mjs` | `integrate`, `findRoot`, `findRoots`: numerical integration and root finding |
| `latex.mjs` | `toLatex`: syntax trees to LaTeX math source |
| `calculus.mjs` | `simplify` and `differentiate`: symbolic simplification and derivatives of syntax trees |
| `printer.mjs` | Pretty-printer: `unparse` turns a syntax tree back into canonical source text |
| `fraction.mjs` | `Fraction`: exact rational numbers with BigInt numerator and denominator, used by exact mode |
| `errors.mjs` | `CalcError`, `TokenizeError`, `ParseError`, `EvaluationError` and the other error classes shared by the modules |
| `repl.mjs` | Interactive REPL over `calc.mjs` (`--exact` for fraction arithmetic) |
| `stats.mjs` | `mean`, `median`, `mode`, `variance`, `stddev`, `percentile` for arrays of numbers |
| `*.test.mjs` | `node:test` suites for each of the above |

Run the tests from the repository root:

```sh
node --test tools/r13-e/*.test.mjs
```

(On recent Node versions `node --test tools/r13-e` does not work: a directory argument is treated as a module to load, so pass the files or a glob.)

## The calculator language

### Grammar

```
statement  := definition | expr
definition := IDENT '(' (IDENT (',' IDENT)*)? ')' '=' expr
expr       := term (('+' | '-') term)*
term       := unary (('*' | '/') unary)*
unary      := ('-' | '+') unary | power
power      := primary ('^' unary)?
primary    := NUMBER
            | IDENT '(' (expr (',' expr)*)? ')'      function call
            | IDENT                                  variable
            | '(' expr ')'
```

Precedence, from loosest to tightest binding:

| Level | Operators | Associativity |
| --- | --- | --- |
| 1 | `+` `-` | left |
| 2 | `*` `/` | left |
| 3 | unary `-` `+` | prefix |
| 4 | `^` | right |
| 5 | numbers, variables, calls, `( )` | |

Because unary minus binds more loosely than `^`, `-2 ^ 2` is `-(2 ^ 2)`. The exponent of `^` may itself carry a unary sign, so `2 ^ -2` works. `^` is right-associative: `2 ^ 3 ^ 2` is `2 ^ (3 ^ 2)`.

Lexical rules:

- Numbers: `42`, `3.14`, `.5`, `2.`, and exponents such as `1e3` or `2.5E-2`.
- Identifiers: a letter or `_`, then letters, digits or `_`. Names are case-sensitive.
- Whitespace between tokens is ignored.
- There is no implicit multiplication (`2x` and `(1)(2)` are errors), no modulo, and no built-in constants. Pass constants such as `pi` as variables.
- A name followed by `(` is a function call, even across whitespace. A bare name is a variable. Functions and variables are separate namespaces.

### Using the library

```js
import { calculate } from './calc.mjs';

calculate('1 + 2 * 3')                      // => 7
calculate('(1 + 2) * 3')                    // => 9
calculate('7 - 2 - 1')                      // => 4
calculate('100 / 10 / 5')                   // => 2
calculate('2 ^ 3 ^ 2')                      // => 512
calculate('-2 ^ 2')                         // => -4
calculate('2 ^ -2')                         // => 0.25
calculate('1e3 + .5')                       // => 1000.5
calculate('x * 2 + y', { x: 20, y: 2 })     // => 42
calculate('sin(pi / 2)', { pi: Math.PI })   // => 1
```

`calculate(src, vars = {}, functions = new Map())` is `evaluate(parse(src), vars, functions)`. Variables are read only from the own properties of `vars`, and every value must be a number.

Results are never `-0`. Division by zero, and powers or built-ins with no real result (`(-1) ^ 0.5`, `sqrt(-1)`), throw instead of returning `Infinity` or `NaN`.

### Built-in functions

| Function | Arguments | Result |
| --- | --- | --- |
| `sin(x)` | exactly 1 | sine, `x` in radians |
| `cos(x)` | exactly 1 | cosine, `x` in radians |
| `sqrt(x)` | exactly 1 | square root; negative `x` is an error |
| `min(a, b, ...)` | 1 or more | smallest argument |
| `max(a, b, ...)` | 1 or more | largest argument |

```js
import { calculate } from './calc.mjs';

calculate('sin(0)')                          // => 0
calculate('cos(0)')                          // => 1
calculate('sqrt(16)')                        // => 4
calculate('min(4, 2, 9)')                    // => 2
calculate('max(1, 5, 3, 8, 2, 7)')           // => 8
calculate('max(sqrt(16), min(10, 20)) - cos(0)')  // => 9
calculate('max(min, 2)', { min: 5 })         // => 5
```

The last line shows that a variable may share a name with a function.

### User-defined functions

Define a function with `name(params) = expression`. Definitions are stored in a `Map` that you pass as the third argument, so they persist across calls only when you reuse the same `Map`. Evaluating a definition returns `undefined`.

```js
import { calculate } from './calc.mjs';

const functions = new Map();
calculate('f(x) = x*2', {}, functions)           // => undefined
calculate('f(21)', {}, functions)                // => 42
calculate('hyp(a, b) = sqrt(a^2 + b^2)', {}, functions)  // => undefined
calculate('hyp(3, 4)', {}, functions)            // => 5
calculate('inc(x) = f(x) + 1', {}, functions)    // => undefined
calculate('inc(5)', {}, functions)               // => 11
calculate('k() = 7', {}, functions)              // => undefined
calculate('k() + 1', {}, functions)              // => 8
calculate('scale(x) = x * factor', {}, functions)   // => undefined
calculate('scale(2)', { factor: 3 }, functions)  // => 6
calculate('f(x) = x + 100', {}, functions)       // => undefined
calculate('f(1)', {}, functions)                 // => 101
```

Rules:

- Parameters shadow global variables of the same name; any other variable in the body is looked up when the function is called.
- Functions are resolved at call time, so a body may refer to a function defined later.
- Redefining a user function replaces it. Built-in functions cannot be redefined.
- Argument counts are checked exactly.
- The language has no conditionals, so recursion never terminates. Calls nested more than 100 deep throw an `EvaluationError` instead of overflowing the stack.

### Exact mode

Pass `{ exact: true }` as the fourth argument of `calculate` (or as the last argument of `parse` and `evaluate`) to compute with exact fractions instead of floating-point numbers. The result is a `Fraction`: a BigInt numerator and denominator in lowest terms, with `toString()` giving `3/10`, or just `7` for whole numbers.

```js
import { calculate } from './calc.mjs';

const exact = { exact: true };
calculate('0.1 + 0.2')                              // => 0.30000000000000004
String(calculate('0.1 + 0.2', {}, undefined, exact))   // => '3/10'
String(calculate('1/3 + 1/6', {}, undefined, exact))   // => '1/2'
String(calculate('7 / 2 * 2', {}, undefined, exact))   // => '7'
String(calculate('12345678901234567890 + 1', {}, undefined, exact))   // => '12345678901234567891'
String(calculate('0.1234567890123456789 * 10 ^ 19', {}, undefined, exact))   // => '1234567890123456789'
String(calculate('2.5e-2', {}, undefined, exact))   // => '1/40'
String(calculate('2 ^ 100', {}, undefined, exact))   // => '1267650600228229401496703205376'
String(calculate('2 ^ -2', {}, undefined, exact))   // => '1/4'
String(calculate('(2/3) ^ 3', {}, undefined, exact))   // => '8/27'
```

Operators, precedence, variables, calls and user-defined functions behave as in float mode, with these differences:

- Number literals are read from their source text, so every digit counts. (A tree produced by a non-exact `parse` has no source text, so exact evaluation falls back to the number's shortest decimal form.)
- Variable values may be a `Fraction`, a `BigInt` or a finite number; a number is converted through its shortest decimal form, so `0.1` means `1/10`. Anything else, including strings and `NaN`, is an error.
- `^` takes an integer exponent, or a fractional one only when the result is exact: `4 ^ 0.5` is `2` and `8 ^ (2/3)` is `4`, but `2 ^ 0.5` is an error. Exponents above 10000 in size, and results larger than about a million bits, are rejected.
- `sqrt` works only for perfect squares (of integers and fractions alike); `min` and `max` compare exactly.
- `sin` and `cos` are not available.
- Anything with no exact answer throws an `EvaluationError` instead of rounding.

```js
import { calculate, parse, Fraction } from './calc.mjs';

const exact = { exact: true };
String(calculate('sqrt(9/4)', {}, undefined, exact))   // => '3/2'
String(calculate('max(1/3, 1/4)', {}, undefined, exact))   // => '1/3'
String(calculate('x + y', { x: 0.1, y: 3n }, undefined, exact))   // => '31/10'
calculate('2 ^ 0.5', {}, undefined, exact)   // throws EvaluationError: 2 ^ (1/2) is not a rational number
calculate('sqrt(2)', {}, undefined, exact)   // throws EvaluationError: sqrt(2) is not a rational number
calculate('sin(1)', {}, undefined, exact)   // throws EvaluationError: sin is not available in exact mode
calculate('1 / (1/2 - 1/2)', {}, undefined, exact)   // throws EvaluationError: division by zero
parse('0.5', exact)   // => { type: 'num', value: 0.5, text: '0.5' }
```

`Fraction` is exported too and can be used on its own. Its methods are `add`, `sub`, `mul`, `div`, `neg`, `pow`, `sqrt`, `cmp`, `equals`, `isInteger`, `toNumber` and `toString`, plus `Fraction.from(value)` for BigInts, finite numbers and strings such as `'3/4'`, `'-0.25'` and `'1e3'`. Instances are immutable. Operations with no exact answer throw `FractionError` (a `RangeError`); `Fraction.from` throws a `TypeError` for values it cannot read.

```js
import { Fraction } from './calc.mjs';

Fraction.from('1/3').add('1/6').toString()   // => '1/2'
Fraction.from(0.1).toString()   // => '1/10'
new Fraction(6n, -8n).toString()   // => '-3/4'
Fraction.from('4/9').pow('1/2').toString()   // => '2/3'
Fraction.from('1/3').toNumber()   // => 0.3333333333333333
Fraction.from('1/3').cmp('1/2')   // => -1
Fraction.from('1/0')   // throws FractionError: denominator must not be zero
```

### Pretty-printer

`format(src, options)` parses an expression or function definition and prints it back in canonical form: single spaces around operators, and only the parentheses that change the meaning. `unparse(tree, options)` does the same for a syntax tree you already have.

```js
import { format, unparse, parse } from './calc.mjs';

format('  1+2   *3 ')               // => '1 + 2 * 3'
format('((1+2))*(3)')               // => '(1 + 2) * 3'
format('(1-2)-3')                   // => '1 - 2 - 3'
format('1-(2-3)')                   // => '1 - (2 - 3)'
format('2^(3^2)')                   // => '2 ^ 3 ^ 2'
format('(2^3)^2')                   // => '(2 ^ 3) ^ 2'
format('-(2^2)')                    // => '-2 ^ 2'
format('(-2)^2')                    // => '(-2) ^ 2'
format('2*(-3)')                    // => '2 * -3'
format('- -3')                      // => '-(-3)'
format('max((1+2),(3*4))')          // => 'max(1 + 2, 3 * 4)'
format('f( x ,y )=(x*y)+1')         // => 'f(x, y) = x * y + 1'
format('1 + 2 * 3', { spaces: false })           // => '1+2*3'
format('f(x, y) = (x + y) * 2', { spaces: false })   // => 'f(x,y)=(x+y)*2'
format('2.50 + 1e3')                // => '2.5 + 1000'
format('2.50 + 1e3', { exact: true })   // => '2.50 + 1e3'
unparse(parse('(1+2)*3'))           // => '(1 + 2) * 3'
```

The output always parses back to the same tree, and formatting twice changes nothing. Numbers are printed in their shortest form, so `2.50` becomes `2.5`; pass `{ exact: true }` to keep each literal's original text. A unary sign applied directly to another is parenthesized for readability (`-(-3)`). Bad input throws the same `TokenizeError` and `ParseError` as `parse`, and `unparse` throws a `TypeError` for a malformed tree.

### Simplification and derivatives

`simplify(tree)` folds constants exactly (with `Fraction`s) and applies algebraic identities. `differentiate(tree, variable = 'x')` returns the simplified derivative as a tree, and `derivative(src, variable = 'x', options)` does the same from text to text. All of them work on the parser's own tree shape, so `unparse` prints the result and `parse` reads it back to the same tree.

```js
import { derivative, differentiate, simplify, unparse, parse } from './calc.mjs';

unparse(simplify(parse('1 + 2 * 3')))       // => '7'
unparse(simplify(parse('0.1 + 0.2')))       // => '0.3'
unparse(simplify(parse('x * 1 + 0')))       // => 'x'
unparse(simplify(parse('3 * (2 * x)')))     // => '6 * x'
unparse(simplify(parse('x - -y')))          // => 'x + y'
unparse(simplify(parse('1 / 3 + 1 / 6')))   // => '0.5'
unparse(simplify(parse('1 / 0')))           // => '1 / 0'

derivative('x^2')                           // => '2 * x'
derivative('3*x^2 + 2*x + 1')               // => '6 * x + 2'
derivative('x * sin(x)')                    // => 'sin(x) + x * cos(x)'
derivative('sin(x) / x')                    // => '(cos(x) * x - sin(x)) / x ^ 2'
derivative('sin(2*x)')                      // => '2 * cos(2 * x)'
derivative('sqrt(x)')                       // => '1 / (2 * sqrt(x))'
derivative('x^-1')                          // => '-x ^ -2'
derivative('x*y + y^3', 'y')                // => 'x + 3 * y ^ 2'
derivative('y^2')                           // => '0'
derivative('3*x^2 + 2*x + 1', 'x', { spaces: false })   // => '6*x+2'
unparse(differentiate(parse('x^3'), 'x'))   // => '3 * x ^ 2'
```

Simplification rules: `x + 0`, `x - 0`, `x * 1`, `x / 1`, `x ^ 1` become `x`; `x * 0`, `0 / x` become `0`; `x ^ 0` and `1 ^ x` become `1`; double negation cancels; `a + -b` becomes `a - b`; constants move to the left of a product and merge (`(x * 3) * 2` is `6 * x`); anything built only from numbers is folded exactly. Results that are not finite decimals stay as a ratio of integers (`1 / 3`), and things with no exact value (`1 / 0`, `2 ^ 0.5`, `sin(0)`) are left alone. Number literals parsed in float mode have already been rounded to doubles; parse with `{ exact: true }` to keep every digit of a long literal.

Derivatives cover `+ - * /`, unary signs, `^` with an exponent that does not contain the variable, and `sin`, `cos` and `sqrt`. Any other variable is a constant, as is any function call that does not mention the variable. Everything else that depends on the variable throws a `DifferentiationError` (a `CalcError`): `min`, `max`, user-defined functions, wrong argument counts, and exponents containing the variable (`x ^ x`, `2 ^ x`, which would need a logarithm).

```js
import { derivative } from './calc.mjs';

derivative('x ^ x')              // throws DifferentiationError: cannot differentiate a power with 'x' in the exponent
derivative('min(x, 1)')          // throws DifferentiationError: cannot differentiate function 'min'
derivative('sin(x, 1)')          // throws DifferentiationError: sin expects 1 argument but got 2
derivative('f(x) = x ^ 2')       // throws DifferentiationError: cannot differentiate a function definition
derivative('x^2', '1x')          // throws TypeError: variable must be an identifier name
```

### LaTeX output

`latex(src, options)` parses an expression or function definition and returns LaTeX math source; `toLatex(tree, options)` does the same for a syntax tree.

```js
import { latex, toLatex, derivative, parse } from './calc.mjs';

latex('x^2 / (y + 1)')            // => '\\frac{x^{2}}{y + 1}'
latex('1/2 + 3/4')                // => '\\frac{1}{2} + \\frac{3}{4}'
latex('2^3^2')                    // => '2^{3^{2}}'
latex('(x + 1)^2')                // => '\\left(x + 1\\right)^{2}'
latex('2*x')                      // => '2x'
latex('2*x^2 + 3*x')              // => '2x^{2} + 3x'
latex('x*y')                      // => 'x \\cdot y'
latex('2*3')                      // => '2 \\cdot 3'
latex('sqrt(a^2 + b^2)')          // => '\\sqrt{a^{2} + b^{2}}'
latex('sin(x)^2 + cos(x)^2')      // => '\\sin^{2}\\left(x\\right) + \\cos^{2}\\left(x\\right)'
latex('2*pi*r')                   // => '2\\pi \\cdot r'
latex('x1 + rate')                // => 'x_{1} + \\mathrm{rate}'
latex('1e21 * x')                 // => '1 \\times 10^{21} \\cdot x'
latex('f(x, y) = x*y + 1')        // => 'f\\left(x, y\\right) = x \\cdot y + 1'
latex('(1+2)*3', { autoSize: false })   // => '(1 + 2) \\cdot 3'
latex('2*x', { implicit: false })       // => '2 \\cdot x'
latex(derivative('sin(x)/x'))           // => '\\frac{\\cos\\left(x\\right) \\cdot x - \\sin\\left(x\\right)}{x^{2}}'
toLatex(parse('a/b'))                   // => '\\frac{a}{b}'
```

How things are written:

- **Division** is always `\frac{...}{...}`, and **exponents** always get braces, so neither needs parentheses around its operands. Elsewhere parentheses appear only where grouping matters, exactly as in `format`. They are `\left( \right)` by default, or plain `( )` with `{ autoSize: false }`.
- **Multiplication** is `\cdot`, except that a plain number (or a negated one) directly before a letter, function or parenthesized group is juxtaposed: `2x`, `-3x`, `2\sin\left(x\right)`. Pass `{ implicit: false }` to always use `\cdot`. A number before a fraction or another number always keeps `\cdot`.
- **Names:** Greek letter names (`alpha`, `pi`, `Gamma`, ...) become commands, other single letters stay as they are, a letter followed by digits is subscripted (`x1` and `x_2` become `x_{1}` and `x_{2}`), and anything else is wrapped in `\mathrm{...}`.
- **Functions:** `sqrt` is `\sqrt{...}`, and `sin`, `cos`, `min`, `max` use their LaTeX commands. A power of sin or cos is written `\sin^{2}\left(x\right)`, except with a sign exponent, where `\sin\left(x\right)^{-1}` avoids reading as arcsin.
- **Numbers** are printed in their shortest form, with exponent forms as `1 \times 10^{21}` (parenthesized inside products and powers). Pass `{ exact: true }` to keep each literal as written.

The output is checked in the tests two ways: braces and `\left`/`\right` are balanced, and reading the LaTeX back into calculator syntax gives the same value as the original expression.

### Numerical integration and root finding

These work on an expression (a string or a syntax tree) in one variable, `x` unless you pass `{ variable }`. Other variables come from `options.vars` (an object of numbers) and user-defined functions from `options.functions` (the same `Map` you give `calculate`). They always run in float mode.

```js
import { integrate, findRoot, findRoots } from './calc.mjs';

const round = (n) => Number(n.toFixed(9)) + 0;
round(integrate('x^2', 0, 3))                        // => 9
round(integrate('sin(x)', 0, Math.PI))               // => 2
round(integrate('1 / x', 1, 2))                      // => 0.693147181
round(integrate('sqrt(x)', 0, 4))                    // => 5.333333333
round(integrate('x^2', 3, 0))                        // => -9
round(integrate('a * t^2', 0, 3, { variable: 't', vars: { a: 2 } }))   // => 18
round(findRoot('x^2 - 2', { guess: 1 }))             // => 1.414213562
round(findRoot('cos(x) = x', { guess: 1 }))          // => 0.739085133
round(findRoot('x^3 - x - 2', { from: 1, to: 2 }))   // => 1.521379707
round(findRoot('2*x + 1 = 0'))                       // => -0.5
findRoots('x^3 - x', { from: -2, to: 2 }).map(round)               // => [ -1, 0, 1 ]
findRoots('sin(x)', { from: 0, to: 10 }).map(round)                // => [ 0, 3.141592654, 6.283185307, 9.424777961 ]
findRoots('x^2 + 1', { from: -3, to: 3 })                          // => []
```

**`integrate(expr, from, to, options)`** uses adaptive Simpson's rule, starting from eight panels so a symmetric start cannot hide an oscillation. Reversed bounds negate the result and equal bounds give `0`. Options: `tolerance` (default `1e-10`) and `maxEvaluations` (default `100000`), plus `variable`, `vars` and `functions`.

**`findRoot(expr, options)`** finds one root. `expr` may be an equation such as `'cos(x) = x'`, which means `cos(x) - x`.

- With `{ guess }` (default `0`) it runs Newton's method, using the exact symbolic derivative from `differentiate` and falling back to a central difference when the expression cannot be differentiated (`min`, `max`, user-defined functions).
- With `{ from, to }` it searches that interval, which must contain a sign change. It uses Newton steps safeguarded by bisection, so it always converges there.
- Other options: `tolerance` (default `1e-12`), `maxIterations` (default `200`), `variable`, `vars`, `functions`.

**`findRoots(expr, options)`** returns every root in `[from, to]` as an ascending array: it samples `samples` steps (default `200`), refines each sign change, ignores sign changes across poles such as `1 / x` at `0`, and skips stretches where the expression is undefined. A root where the curve only touches zero is found only if a sample lands on it; make `samples` even to hit the midpoint.

Problems the numerics cannot solve throw `NumericError` (a `CalcError`): a value that is not finite, no sign change, a zero derivative, no convergence, or an integrand too irregular for the evaluation budget. Evaluation errors (division by zero, an undefined variable) propagate unchanged. Invalid bounds, tolerances or options throw `TypeError` or `RangeError`.

```js
import { integrate, findRoot } from './calc.mjs';

findRoot('x^2 + 1', { from: -1, to: 1 })         // throws NumericError: no sign change on [-1, 1]
findRoot('x^2 - 4')                              // throws NumericError: the derivative is zero at x = 0; try another guess
integrate('sin(1000000 * x)', 0, 1000)           // throws NumericError: integrand is too irregular: evaluation limit reached
integrate('1 / x', -1, 1)                        // throws EvaluationError: division by zero
findRoot('x', { from: 2, to: 1 })                // throws RangeError: from must be less than to
```

### ASCII plots

`plot(expressions, options)` returns a text graph of one expression, or an array of expressions (strings or syntax trees), in a single variable (`x` unless you pass `{ variable }`). Each expression is sampled once per column, drawn with its own mark (`*`, `o`, `x`, `#`, `@`, then repeating), and steep stretches are filled in so the curve stays connected. The axes run through zero when zero is in range, the left labels give the top and bottom of the y range, the line below gives the x range, and a legend line is added when there is more than one expression.

```js
import { plot } from './calc.mjs';

plot('x', { from: 0, to: 4, width: 5, height: 5 }).split('\n')   // => [ '4 |   *', '  |  *', '  | *', '  |*', '0 *----', '  0   4' ]
plot('-x', { from: -2, to: 2, width: 5, height: 5 }).split('\n')   // => [ ' 2 * |', '    *|', '   --*--', '     |*', '-2   | *', '   -2  2' ]
plot('3', { from: 0, to: 4, width: 5, height: 5, axes: false }).split('\n')   // => [ '4', '', '  *****', '', '2', '  0   4' ]
plot(['x', 'x^2'], { from: 0, to: 2, width: 9, height: 5 }).split('\n').at(-1)   // => '  * x   o x^2'
plot(['x', 'x^2'], { from: 0, to: 2, width: 9, height: 5, marks: ['A', 'B'] }).split('\n').at(-1)   // => '  A x   B x^2'
plot('a * t', { variable: 't', vars: { a: 2 }, from: 0, to: 1, width: 5, height: 5 }) === plot('2 * x', { from: 0, to: 1, width: 5, height: 5 })   // => true
```

In the REPL, `:plot x^2 from -3 to 3` draws a 60-by-16 graph:

```sh
$ printf ':plot x^2 from -3 to 3\n' | node tools/r13-e/repl.mjs
       9 *                             |                            *
          *                            |                           *
           *                           |                          *
            *                          |                         *
             *                         |                        *
              **                       |                      **
                *                      |                     *
                 *                     |                    *
                  **                   |                  **
                    *                  |                 *
                     **                |               **
                       **              |             **
                         **            |           **
                           ***         |        ***
                              ****     |    ****
0.002585                          **********
         -3                                                         3
```

Several expressions are separated by `;`, and variables you have assigned act as constants:

```sh
$ printf ':plot sin(x); cos(x) from -6 to 6\n' | node tools/r13-e/repl.mjs
  0.999 o    ****                   oooo    ****                   o
         o  *    *                 o  | o  *    *                 o
          o*      *               o   |  o*      *               o
          *o       *             o    |  *o       *             o
         *  o       *           o     | *  o      *            o
        *    o      *          o      |*   o       *          o
             o       *         o      *     o       *        o
        ------o-------*-------o-------*------o------*--------o------
              o       *      o       *|      o       *      o
               o       *     o      * |       o       *     o
                o       *   o       * |        o      *    o       *
                 o      *  o       *  |        o       *  o       *
                 o       * o      *   |         o       *o       *
                  o       o      *    |          o       o      *
                   oo   oo *    *     |           oo   oo *    *
-0.9999              ooo    ****      |             ooo    ****
        -6                                                         6
        * sin(x)   o cos(x)
```

Options: `from` and `to` (default `-10` and `10`), `width` and `height` (default `60` and `20`, each an integer from 2 to 500), `yMin` and `yMax` (default: fitted to the samples), `axes` (default `true`), `marks`, `vars`, `functions` and `variable`.

- A point is left as a gap where the expression is undefined (`sqrt` of a negative, division by zero), not finite, or outside a fixed `yMin` / `yMax`. Poles such as `1 / x` flatten an automatic y range, so give `yMin` and `yMax` for them; with a fixed range the curve is not bridged across the pole.
- A constant expression is drawn in a range of one either side of it.
- An undefined variable or function throws `EvaluationError` instead of drawing an empty plot, `NumericError` is thrown when the expression is undefined everywhere in the range or is a function definition, and bad options throw `TypeError` or `RangeError`.

### Unit conversion

`convert(value, from, to)` converts a number between units. A unit is a name such as `km`, or an expression built from names with `*`, `/`, `^` (integer exponents only, at most 20 in size), parentheses and the number `1`: `kg*m/s^2`, `W/(m*K)`, `1/s`. The text is read by the calculator's own parser, so `/` and `*` associate left to right: `W/m*K` means `(W/m)*K`. Anything else (`2*m`, `m+m`, `m^2.5`) is a `UnitError`. Spaces around the text are ignored, and a space between two names is not a product (write `kg*m`).

```js
import { convert, convertQuantity } from './calc.mjs';

convert(1, 'mi', 'km')   // => 1.609344
convert(60, 'mi/h', 'm/s')   // => 26.8224
convert(1, 'KiB', 'B')   // => 1024
convert(1, 'kB', 'B')   // => 1000
convert(1, 'hp', 'W')   // => 745.6998715822702
convertQuantity('5 km to mi')   // => { value: 3.1068559611866697, unit: 'mi' }
convertQuantity('5 min to s')   // => { value: 300, unit: 's' }
```

`convertQuantity(text)` reads `<number> <unit> to <unit>` and returns `{ value, unit }` with the target unit as written.

Names are case-sensitive and follow the usual symbols: `m in ft yd mi nmi`, `ha acre`, `L gal qt pt cup floz tbsp tsp`, `g lb oz tonne`, `s min h day week yr`, `K degC degF` (also `C` and `F`), `A mol`, `bit B`, `rad deg turn`, `mph kn`, `N lbf`, `Pa bar atm psi mmHg torr`, `J cal Wh eV BTU`, `W hp`, `Hz V ohm`, plus a few spelled-out aliases (`inch`, `foot`, `hr`, `byte`, `knot`, `l`). `unitCatalog()` lists them all by kind. The imperial and US customary units are the ones defined exactly in SI terms (`gal` is the US gallon, `cup` the US cup, `yr` the 365.25-day Julian year, `cal` the thermochemical calorie).

Units marked as taking SI prefixes accept `Y Z E P T G M k h da d c m u n p y`, so `km`, `mL`, `GHz`, `ug`, `kWh` and `mmol` all work, and `bit` and `B` also take the binary prefixes `Ki Mi Gi Ti Pi Ei` (`KiB` is 1024 bytes, `kB` is 1000). A name that is itself a unit always wins over a prefix reading, so `min` is the minute (not milli-inch), `mi` is the mile, `ha` the hectare, `Pa` the pascal, `pt` the pint and `h` the hour. Only units that are marked take prefixes: `kin` and `mmin` are unknown.

Temperatures convert as offset scales when a unit stands alone: `convert(100, 'C', 'F')` is `212` and `convert(0, 'C', 'K')` is `273.15`. Inside a product, quotient or power a degree is an interval instead, so `W/degC` and `W/K` are the same unit and `J/degF` is 1.8 times `J/K`. Temperatures below absolute zero are rejected.

```js
import { convert, parseUnit, dimensions, compatible } from './calc.mjs';

convert(100, 'C', 'F')   // => 212
convert(0, 'C', 'K')   // => 273.15
convert(1, 'W/degC', 'W/K')   // => 1
parseUnit('km')   // => { factor: 1000, dims: { length: 1 }, affine: null }
parseUnit('degF')   // => { factor: 0.5555555555555556, dims: { temperature: 1 }, affine: 'F' }
dimensions('N')   // => { length: 1, mass: 1, time: -2 }
dimensions('W/(m*K)')   // => { length: 1, mass: 1, time: -3, temperature: -1 }
compatible('J', 'N*m')   // => true
compatible('J', 'N')   // => false
```

`parseUnit(text)` gives the factor to SI base units (metre, kilogram, second, kelvin, ampere, mole, bit), the non-zero base-dimension exponents, and `affine` (`'C'`, `'F'` or `null`, set only for a lone Celsius or Fahrenheit unit). `dimensions` and `compatible` build on it. Angles are dimensionless, so `rad`, `deg` and `1` are all compatible.

Problems throw `UnitError` (a `CalcError`): an unknown unit, incompatible dimensions, a malformed unit expression, or a temperature below absolute zero. A value that is not a finite number, or a unit or text that is not a string, throws `TypeError`. Syntax errors inside a unit expression (`m*`, `(m`) are the usual `ParseError` or `TokenizeError`.

```js
import { convert, parseUnit, convertQuantity } from './calc.mjs';

convert(1, 'm', 's')   // throws UnitError: cannot convert 'm' to 's': incompatible dimensions (length vs time)
convert(1, 'furlong', 'm')   // throws UnitError: unknown unit 'furlong'
convert(1, 'KM', 'm')   // throws UnitError: unknown unit 'KM'
convert(-300, 'C', 'K')   // throws UnitError: -300 C is below absolute zero
parseUnit('m^2.5')   // throws UnitError: unit exponents must be integers
parseUnit('2*m')   // throws UnitError: only the number 1 may appear in a unit, not 2
convertQuantity('km to mi')   // throws UnitError: expected "<number> <unit> to <unit>", for example "5 km to mi"
```

### Taylor series

`taylor(expression, options)` returns the Taylor polynomial of an expression as coefficients, lowest degree first, ready for `polyEvaluate`, `polyToString` and `polyRoots`. Options: `at` (the expansion point, default `0`), `order` (the highest power, 0 to 100, default `5`), `variable` (default `x`), `vars` and `functions` for other variables and user-defined functions, and `centered`. Trailing zero coefficients are dropped, so `cos(x)` of order 5 has five coefficients.

The series is computed by evaluating the expression on truncated power series, not by differentiating it, so even order 100 is fast and expressions do not grow with the order. The variable may appear in `+`, `-`, `*`, `/`, unary signs, powers with a constant exponent (integer or not), `sin`, `cos` and `sqrt`, nested freely. Any part that does not mention the variable is simply evaluated, so constants, other variables and any function, including user-defined ones, may appear there.

```js
import { taylor } from './calc.mjs';

taylor('sin(x)', { order: 7 }).map((v) => Math.round(v * 1e6) / 1e6)   // => [ 0, 1, 0, -0.166667, 0, 0.008333, 0, -0.000198 ]
taylor('1 / (1 - x)', { order: 5 })   // => [ 1, 1, 1, 1, 1, 1 ]
taylor('(1 + x)^5', { order: 8 })   // => [ 1, 5, 10, 10, 5, 1 ]
taylor('(1 + x)^-2', { order: 4 })   // => [ 1, -2, 3, -4, 5 ]
taylor('sqrt(1 + x)', { order: 5 }).map((v) => Math.round(v * 1e6) / 1e6)   // => [ 1, 0.5, -0.125, 0.0625, -0.039062, 0.027344 ]
taylor('a * x + b', { vars: { a: 2, b: 1 } })   // => [ 1, 2 ]
```

Around another point `at`, the result is by default the polynomial in `x` itself, so `polyEvaluate(series, x)` approximates the function near `at`. With `centered: true` you get the coefficients of the powers of `(x - at)`, the usual form of the series.

```js
import { taylor, polyEvaluate, polyToString } from './calc.mjs';

taylor('1 / x', { at: 1, order: 3 })   // => [ 4, -6, 4, -1 ]
taylor('1 / x', { at: 1, order: 3, centered: true })   // => [ 1, -1, 1, -1 ]
polyToString(taylor('cos(x)', { order: 4 }).map((v) => Math.round(v * 1e6) / 1e6), { ascending: true })   // => '1 - 0.5 * x ^ 2 + 0.041667 * x ^ 4'
Math.abs(polyEvaluate(taylor('sin(x)', { order: 9 }), 1) - Math.sin(1)) < 1e-6   // => true
```

How well the polynomial approximates the function depends on the radius of convergence: `sqrt(1 + x^2)` and `1 / (1 + x^2)` have singularities at `+i` and `-i`, so near `x = 0.6` they need around 40 terms for 1e-9, while `sin` needs 13 for `x = 1`.

Bad arguments throw `TypeError` (a non-finite `at`, a non-integer `order`, a bad `variable`) or `RangeError` (an `order` outside 0 to 100). Throwing `NumericError` (a `CalcError`) are expressions the method cannot expand (a power whose exponent contains the variable, any other function of the variable, a function definition) and points where the expression is not analytic: a division by zero, including removable ones such as `sin(x) / x` at 0 (a limit is not computed), and `sqrt(x)` or `x ^ 0.5` at 0. A square root or power of a negative number is an `EvaluationError`, as are errors in the constant parts, such as an undefined variable.

```js
import { taylor } from './calc.mjs';

taylor('1 / x')   // throws NumericError: division by zero at x = 0 (removable singularities such as sin(x) / x are not supported)
taylor('sqrt(x)')   // throws NumericError: sqrt(0) is not analytic at x = 0
taylor('sqrt(x)', { at: -1 })   // throws EvaluationError: sqrt(-1) is not a real number
taylor('x^x')   // throws NumericError: cannot expand a power whose exponent contains 'x'
taylor('min(x, 1)')   // throws NumericError: cannot expand function 'min' of 'x'; only sin, cos and sqrt are supported
taylor('x', { order: 101 })   // throws RangeError: order must be between 0 and 100
taylor('a * x')   // throws EvaluationError: undefined variable 'a'
```

### Differential equations

`solveOde(equations, options)` solves `y' = f(x, y)` numerically. `equations` is the right-hand side of each derivative, an expression string or syntax tree, or an array of them for a system. The unknown is called `y` for a single equation and `y1`, `y2`, ... for a system (`names` changes that), the independent variable is `x` (`variable` changes that), and other variables and user-defined functions come from `vars` and `functions`. The options `to` and `y0` (the starting value, or an array of them for a system) are required; `from` defaults to `0`.

The result is an array of points `{ x, y }`, starting with `{ x: from, y: y0 }` and ending exactly at `to`. `y` is a number for a single equation and an array for a system, the same shape as you passed in. Integration may run backwards (`to < from`). By default every accepted step of an adaptive Dormand-Prince 5(4) method is returned, which is the cheapest way to a final value; `samples: n` returns `n + 1` evenly spaced points instead (the adaptive method still works in between), and `step: h` runs classical fixed-step RK4 in equal steps of at most `h`.

```js
import { solveOde } from './calc.mjs';

solveOde('y', { to: 1, y0: 1, samples: 4 }).map(({ x, y }) => ({ x, y: Math.round(y * 1e6) / 1e6 }))   // => [ { x: 0, y: 1 }, { x: 0.25, y: 1.284025 }, { x: 0.5, y: 1.648721 }, { x: 0.75, y: 2.117 }, { x: 1, y: 2.718282 } ]
solveOde(['y2', '-y1'], { to: 3, y0: [0, 1], samples: 3 }).map(({ x, y }) => ({ x, y: y.map((v) => Math.round(v * 1e6) / 1e6) }))   // => [ { x: 0, y: [ 0, 1 ] }, { x: 1, y: [ 0.841471, 0.540302 ] }, { x: 2, y: [ 0.909297, -0.416147 ] }, { x: 3, y: [ 0.14112, -0.989992 ] } ]
solveOde('-k * y', { to: 1, y0: 3, vars: { k: 2 }, samples: 1 }).map(({ x, y }) => ({ x, y: Math.round(y * 1e6) / 1e6 }))   // => [ { x: 0, y: 3 }, { x: 1, y: 0.406006 } ]
solveOde('y', { from: 1, to: 0, y0: Math.E, samples: 1 }).map(({ x, y }) => ({ x, y: Math.round(y * 1e6) / 1e6 }))   // => [ { x: 1, y: 2.718282 }, { x: 0, y: 1 } ]
Math.round(solveOde('y', { to: 1, y0: 1 }).at(-1).y * 1e6) / 1e6   // => 2.718282
solveOde('y', { from: 3, to: 3, y0: 2 })   // => [ { x: 3, y: 2 } ]
```

The system above is the harmonic oscillator `y1' = y2`, `y2' = -y1`, whose solution is `y1 = sin x`, `y2 = cos x`. `tolerance` (default `1e-8`) is the local error allowed per step, scaled by `1 + |y|`; the final value is typically accurate to a few times that. Fixed steps trade the guarantee for predictability: the error of `step` shrinks about 16 times when you halve it.

```js
import { solveOde } from './calc.mjs';

solveOde('y', { to: 1, y0: 1, step: 0.3 }).map(({ x, y }) => ({ x, y: Math.round(y * 1e6) / 1e6 }))   // => [ { x: 0, y: 1 }, { x: 0.25, y: 1.284017 }, { x: 0.5, y: 1.648699 }, { x: 0.75, y: 2.116958 }, { x: 1, y: 2.71821 } ]
```

(`step: 0.3` over `[0, 1]` takes `ceil(1 / 0.3) = 4` equal steps of `0.25`.) Bad arguments throw `TypeError` or `RangeError`: a missing `to` or `y0`, a `y0` of the wrong shape, a non-positive `tolerance`, `step`, `samples` or `maxSteps`, or `step` and `samples` together. A solution that cannot be computed throws `NumericError`: a non-finite derivative or value (a blow-up), the step size collapsing, or more than `maxSteps` (default 100000) steps. Evaluation errors and syntax errors in the equations propagate unchanged.

```js
import { solveOde } from './calc.mjs';

solveOde('y^2', { to: 2, y0: 1 })   // throws NumericError: derivative is not finite at x = 1.0000000017761004
solveOde('y', { to: 1, y0: 1, maxSteps: 3 })   // throws NumericError: more than 3 steps were needed
solveOde('1 / y', { to: 1, y0: 0 })   // throws EvaluationError: division by zero
solveOde('y', { y0: 1 })   // throws TypeError: to is required
solveOde('y', { to: 1, y0: [1] })   // throws TypeError: y0 must be a number for a single equation
solveOde('y', { to: 1, y0: 1, tolerance: 0 })   // throws RangeError: tolerance must be a positive number
solveOde('y', { to: 1, y0: 1, step: 0.1, samples: 5 })   // throws RangeError: step and samples cannot be used together
```

### Regression

`regression.mjs` works on data points given as two arrays of finite numbers, `xs` and `ys` of the same length. `covariance(xs, ys)` is the population covariance, or the sample one (divided by `n - 1`) with `{ sample: true }`, matching `variance` in `stats.mjs`. `correlation(xs, ys)` is Pearson's coefficient from -1 to 1. `linearRegression(xs, ys)` returns the best-fit line as `{ slope, intercept, r2 }`.

```js
import { covariance, correlation, linearRegression } from './calc.mjs';

covariance([1, 2, 3, 4, 5], [1, 2, 3, 4, 5])   // => 2
covariance([1, 2, 3, 4, 5], [1, 2, 3, 4, 5], { sample: true })   // => 2.5
correlation([1, 2, 3, 4, 5], [2, 4, 6, 8, 10])   // => 1
correlation([1, 2, 3, 4, 5], [5, 4, 3, 2, 1])   // => -1
correlation([1, 2, 3, 4, 5], [1, 3, 2, 5, 4])   // => 0.8
linearRegression([1, 2, 3, 4, 5], [3, 5, 7, 9, 11])   // => { slope: 2, intercept: 1, r2: 1 }
linearRegression([1, 2, 3, 4, 5], [2.1, 3.9, 6.2, 7.8, 10.1])   // => { slope: 1.9899999999999998, intercept: 0.0500000000000016, r2: 0.9973053289009771 }
```

`polyFit(xs, ys, degree = 1)` fits a polynomial of degree 0 to 10 by least squares and returns `{ coefficients, r2 }`, with the coefficients lowest degree first so they work directly with `polyEvaluate`, `polyToString` and `polyRoots`. It needs at least `degree + 1` different x values; with exactly that many the polynomial passes through every point. The fit is computed by QR factorization on x values rescaled to [-1, 1], so offsets such as years near 2000 do not hurt the accuracy. The coefficients carry floating-point noise: a term that should be exactly zero may come back as something like `1e-16`, and the library does not guess which small terms to drop. `rSquared(xs, ys, coefficients)` is the coefficient of determination of any polynomial against the data: 1 for a perfect fit, 0 for no better than the mean, and negative for a worse one.

```js
import { polyFit, polyToString, rSquared } from './calc.mjs';

polyFit([1, 2, 3, 4, 5], [3, 5, 7, 9, 11]).coefficients.map((x) => Math.round(x * 1e9) / 1e9)   // => [ 1, 2 ]
polyFit([1, 2, 3, 4, 5], [1, 4, 9, 16, 25], 2).r2   // => 1
polyToString(polyFit([1, 2, 3, 4, 5], [1, 4, 9, 16, 25], 2).coefficients.map((x) => Math.round(x * 1e9) / 1e9))   // => 'x ^ 2'
rSquared([1, 2, 3, 4, 5], [3, 5, 7, 9, 11], [1, 2])   // => 1
rSquared([1, 2, 3, 4, 5], [1, 2, 3, 4, 5], [3])   // => 0
```

Arguments that are not arrays of finite numbers, or a degree that is not an integer, throw `TypeError`. Data that cannot be fitted throws `RegressionError`, a `CalcError`: different lengths, too few points, too few different x values for the degree, a degree outside 0 to 10, and a correlation or line fit where the x values (or, for a correlation, the y values) are all equal.

```js
import { correlation, linearRegression, polyFit } from './calc.mjs';

correlation([1, 1], [1, 2])   // throws RegressionError: cannot correlate: the x values are all equal
linearRegression([2, 2, 2], [1, 2, 3])   // throws RegressionError: cannot fit a line: the x values are all equal
linearRegression([1, 2], [1])   // throws RegressionError: xs has 2 values but ys has 1
polyFit([1, 2], [1, 2], 2)   // throws RegressionError: a degree 2 fit needs at least 3 different x values, got 2
polyFit([1, 2, 3, 4, 5], [1, 2, 3, 4, 5], 11)   // throws RegressionError: degree must be between 0 and 10, got 11
polyFit([1, 2, 3, 4, 5], [1, 2, 3, 4, 5], 1.5)   // throws TypeError: degree must be an integer
```

### Polynomials

`polynomial.mjs` works on polynomials in one variable stored as coefficient arrays, lowest degree first: `x^2 - 3*x + 2` is `[2, -3, 1]`. There are never trailing zero coefficients, and the zero polynomial is `[0]`. `toPolynomial(source, { variable = 'x', vars = {} })` expands an expression (text or a syntax tree). Anything that does not mention the variable is simply evaluated, so constants, other variables from `vars` and calls such as `sqrt(4)` all work; the variable itself may only appear in `+`, `-`, `*`, unary signs, division by a constant, and powers with a non-negative integer exponent of at most 100. The calculator has no implicit multiplication, so write `3*x`, not `3x`.

```js
import { toPolynomial, polyToString, polyEvaluate } from './calc.mjs';

toPolynomial('x^2 - 3*x + 2')   // => [ 2, -3, 1 ]
toPolynomial('(x + 1)^3')   // => [ 1, 3, 3, 1 ]
toPolynomial('a*x^2 + sqrt(4)', { vars: { a: 3 } })   // => [ 2, 0, 3 ]
toPolynomial('t^2 + 1', { variable: 't' })   // => [ 1, 0, 1 ]
toPolynomial('x - x')   // => [ 0 ]
polyToString([2, -3, 1])   // => 'x ^ 2 - 3 * x + 2'
polyToString([-1, 0, 0, 2.5])   // => '2.5 * x ^ 3 - 1'
polyToString([2, -3, 1], { ascending: true })   // => '2 - 3 * x + x ^ 2'
polyEvaluate([2, -3, 1], 5)   // => 12
```

`polyToString(coefficients, { variable, ascending })` prints the canonical style used by the pretty-printer, highest degree first or, with `ascending: true`, lowest degree first (handy for series), and the text parses back to the same coefficients. `polyEvaluate` uses Horner's rule.

Arithmetic on coefficient arrays: `polyAdd`, `polySubtract`, `polyMultiply` (degrees above 200 are refused), `polyDivide` (long division, returning `{ quotient, remainder }` with the remainder of lower degree than the divisor), `polyDerivative`, and `polyIntegral(coefficients, constant = 0)`. The functions never modify their arguments.

```js
import { polyAdd, polySubtract, polyMultiply, polyDivide, polyDerivative, polyIntegral } from './calc.mjs';

polyAdd([1, 2], [3, 4, 5])   // => [ 4, 6, 5 ]
polySubtract([1, 2, 3], [1, 2, 3])   // => [ 0 ]
polyMultiply([1, 1], [-1, 1])   // => [ -1, 0, 1 ]
polyDivide([1, 0, 1], [1, 1])   // => { quotient: [ -1, 1 ], remainder: [ 2 ] }
polyDerivative([2, -3, 1])   // => [ -3, 2 ]
polyIntegral([2, -3, 1])   // => [ 0, 2, -1.5, 0.3333333333333333 ]
polyIntegral([1], 4)   // => [ 4, 1 ]
```

`polyRoots(coefficients)` returns every root, repeated by multiplicity, as `{ re, im }` objects sorted by real part and then imaginary part. Linear and quadratic polynomials use closed forms, roots at zero are found exactly, and higher degrees use Durand-Kerner iteration followed by Newton polishing. A part that is within rounding noise of zero relative to the other part is returned as `0`. Distinct roots are accurate to near machine precision; a root of multiplicity `m` is only accurate to about the `m`-th root of the machine epsilon (around 1e-5 for a triple root) and may come back with a tiny imaginary part. A non-zero constant has no roots (`[]`).

```js
import { polyRoots } from './calc.mjs';

polyRoots([2, -3, 1])   // => [ { re: 1, im: 0 }, { re: 2, im: 0 } ]
polyRoots([1, 0, 1])   // => [ { re: 0, im: -1 }, { re: 0, im: 1 } ]
polyRoots([5, 2, 1])   // => [ { re: -1, im: -2 }, { re: -1, im: 2 } ]
polyRoots([-1, 0, 0, 0, 1])   // => [ { re: -1, im: 0 }, { re: 0, im: -1 }, { re: 0, im: 1 }, { re: 1, im: 0 } ]
polyRoots([0, 0, 1, -3])   // => [ { re: 0, im: 0 }, { re: 0, im: 0 }, { re: 0.3333333333333333, im: 0 } ]
polyRoots([5])   // => []
```

An expression that is not a polynomial, a division by zero, the zero polynomial's roots, or a search that fails to converge throw `PolynomialError`, a `CalcError`. Syntax errors and an undefined variable in a constant part keep their usual `ParseError` and `EvaluationError`, and coefficient arrays that are not arrays of finite numbers throw `TypeError`.

```js
import { toPolynomial, polyDivide, polyRoots } from './calc.mjs';

toPolynomial('sin(x)')   // throws PolynomialError: not a polynomial: function 'sin' of 'x'
toPolynomial('x^x')   // throws PolynomialError: not a polynomial: the exponent contains 'x'
toPolynomial('x^-1')   // throws PolynomialError: not a polynomial: the exponent must be a non-negative integer, got -1
toPolynomial('1 / x')   // throws PolynomialError: not a polynomial: cannot divide by an expression containing 'x'
toPolynomial('x^101')   // throws PolynomialError: exponent 101 is above 100
toPolynomial('a * x')   // throws EvaluationError: undefined variable 'a'
polyDivide([1, 2], [0])   // throws PolynomialError: division by the zero polynomial
polyRoots([0])   // throws PolynomialError: every number is a root of the zero polynomial
```

### Number bases and bitwise operations

`bases.mjs` converts integers between bases and does bit arithmetic on exact integers. Like the number-theory functions it accepts numbers (safe integers) or BigInts and returns BigInts, except `toBase`, which returns text.

`toBase(n, base = 10, options)` writes `n` in a base from 2 to 36. Options: `prefix` (add `0b`, `0o` or `0x`; bases 2, 8 and 16 only), `uppercase`, `width` (zero-pad the digits) and `group` (put `_` between groups of that many digits, counted from the right). `fromBase(text, base)` reads text back: a sign, the matching prefix, digits in either case, and `_` between digits. `parseInteger(text)` picks the base from a `0x`, `0b` or `0o` prefix and reads plain digits as decimal, so `007` is 7.

```js
import { toBase, fromBase, parseInteger } from './calc.mjs';

toBase(255, 2)   // => '11111111'
toBase(255, 16, { prefix: true })   // => '0xff'
toBase(0xdeadbeef, 16, { prefix: true, uppercase: true, group: 4 })   // => '0xDEAD_BEEF'
toBase(5, 2, { width: 8 })   // => '00000101'
toBase(1234567, 10, { group: 3 })   // => '1_234_567'
toBase(-255, 16)   // => '-ff'
fromBase('ff', 16)   // => 255n
fromBase('-1_0000', 2)   // => -16n
fromBase('z', 36)   // => 35n
parseInteger('0xff')   // => 255n
parseInteger('-0b1010')   // => -10n
parseInteger('1_000')   // => 1000n
```

The bitwise operators `bitAnd`, `bitOr`, `bitXor`, `bitNot`, `shiftLeft` and `shiftRight` follow BigInt semantics: a negative number behaves as a two's-complement number of unlimited width, so `bitAnd(-1, 255)` is `255n` and `bitNot(5)` is `-6n`. For a fixed width, `toUnsigned(n, bits)` wraps `n` into `0 .. 2^bits - 1` and `toSigned(n, bits)` reads it back as a signed value (`bits` from 1 to 1024), and `bitNot(n, bits)` gives the complement within that width. `shiftRight` is arithmetic: it rounds toward minus infinity, and a shift count is limited to 0 through 100000. `popcount(n)` counts the 1 bits and `bitLength(n)` the bits needed (0 for 0), both for non-negative `n`.

```js
import { toBase, toUnsigned, toSigned, bitAnd, bitOr, bitXor, bitNot, shiftLeft, shiftRight, popcount, bitLength } from './calc.mjs';

bitAnd(12, 10)   // => 8n
bitOr(12, 10)   // => 14n
bitXor(12, 10)   // => 6n
bitAnd(-1, 255)   // => 255n
bitNot(5)   // => -6n
bitNot(5, 8)   // => 250n
shiftLeft(1, 10)   // => 1024n
shiftRight(-5, 1)   // => -3n
toUnsigned(-1, 8)   // => 255n
toSigned(255, 8)   // => -1n
toBase(toUnsigned(-2, 16), 16, { prefix: true })   // => '0xfffe'
popcount(255)   // => 8n
bitLength(256)   // => 9n
```

Arguments of the wrong JavaScript type, or a non-integer number, throw `TypeError`. Text that is not a number in the base (`2` in binary, a stray `_`, no digits), a base outside 2 to 36, an unsupported width or shift count, and a negative argument to `popcount` or `bitLength` throw `BaseError`, a `CalcError`.

```js
import { fromBase, toBase, parseInteger, popcount, shiftLeft, toUnsigned } from './calc.mjs';

fromBase('2', 2)   // throws BaseError: '2' is not a digit in base 2
toBase(10, 1)   // throws BaseError: base must be between 2 and 36, got 1
toBase(10, 10, { prefix: true })   // throws BaseError: there is no prefix for base 10; prefixes exist for 2, 8 and 16
parseInteger('0x')   // throws BaseError: no digits in '0x'
popcount(-1)   // throws BaseError: n must not be negative, got -1
shiftLeft(1, -1)   // throws BaseError: shift count must be between 0 and 100000, got -1
toUnsigned(1, 0)   // throws BaseError: bits must be between 1 and 1024, got 0
```

### Number theory

`numtheory.mjs` works on exact integers. Every function accepts a number (a safe integer) or a BigInt and returns a BigInt, so results are never rounded; use a BigInt (`2n ** 64n`) or digits in the REPL for anything beyond 2^53.

```js
import { gcd, lcm, factorial, binomial, fibonacci, modPow, modInverse, eulerPhi, primesUpTo } from './calc.mjs';

gcd(12, 18, 30)   // => 6n
lcm(4, 6, 10)   // => 60n
factorial(25)   // => 15511210043330985984000000n
binomial(52, 5)   // => 2598960n
fibonacci(90)   // => 2880067194370816120n
modPow(2, 100, 1000000007)   // => 976371285n
modInverse(3, 11)   // => 4n
eulerPhi(36)   // => 12n
primesUpTo(30).join(' ')   // => '2 3 5 7 11 13 17 19 23 29'
```

`gcd` and `lcm` take one or more arguments and ignore signs (`gcd(0, 0)` is `0n`, and any `lcm` with a zero is `0n`). `factorial(n)` is limited to `n <= 5000`, `binomial(n, k)` to `n <= 10000` (it is `0n` when `k` is outside `0..n`), `fibonacci(n)` (with `F(0) = 0`) to `n <= 100000`, and `primesUpTo(n)` to `n <= 1000000`. `modPow(base, exponent, modulus)` takes a non-negative exponent and a positive modulus and returns a value in `[0, modulus)`, also for negative bases; `modInverse` throws when there is no inverse.

Primality and factoring work for `0 <= n < 2^64`. `isPrime` uses Miller-Rabin with the first twelve primes as witnesses, which is deterministic far beyond that range (Carmichael numbers and strong pseudoprimes are rejected), and `primeFactors` uses trial division followed by Pollard's rho, so even a product of two 32-bit primes takes a fraction of a second. `primeFactors(n)` returns `{ prime, exponent }` pairs in increasing order (an empty array for 1), `nextPrime(n)` the smallest prime above `n` (the result must stay below 2^64), and `eulerPhi(n)` the totient.

```js
import { isPrime, nextPrime, primeFactors } from './calc.mjs';

isPrime(2n ** 61n - 1n)   // => true
isPrime(561)   // => false
nextPrime(100)   // => 101n
primeFactors(360)   // => [ { prime: 2n, exponent: 3 }, { prime: 3n, exponent: 2 }, { prime: 5n, exponent: 1 } ]
primeFactors(2n ** 32n + 1n)   // => [ { prime: 641n, exponent: 1 }, { prime: 6700417n, exponent: 1 } ]
```

Arguments that are not integers (a string, `2.5`, `NaN`) throw `TypeError`. A value a function does not support (negative, over a limit above, no modular inverse, a number beyond the safe integer range) throws `NumberTheoryError`, a `CalcError`.

```js
import { factorial, modInverse, isPrime, gcd } from './calc.mjs';

factorial(-1)   // throws NumberTheoryError: n must be at least 0, got -1
factorial(5001)   // throws NumberTheoryError: n must be at most 5000, got 5001
modInverse(4, 8)   // throws NumberTheoryError: 4 has no inverse modulo 8
isPrime(2n ** 64n)   // throws NumberTheoryError: n must be at most 18446744073709551615, got 18446744073709551616
gcd(2 ** 60, 4)   // throws NumberTheoryError: argument 1 is too large for a number; pass a BigInt
```

### Matrices

A matrix is an array of rows of finite numbers (`[[1, 2], [3, 4]]`), non-empty and rectangular, at most 200 by 200. `parseMatrix(text)` reads the text form `[1, 2; 3, 4]`: entries are separated by commas and rows by semicolons, and each entry is a calculator expression, so pass `{ vars, functions }` to use variables. `formatMatrix(m)` prints right-aligned columns, one row per line, rounded to 12 significant digits (`{ precision }` changes that); `{ inline: true }` gives the `[1, 2; 3, 4]` form back.

```js
import { parseMatrix, formatMatrix, determinant, inverse, matrixMultiply, solveLinear, rank, transpose } from './calc.mjs';

parseMatrix('[1, 2; 3, 4]')   // => [ [ 1, 2 ], [ 3, 4 ] ]
parseMatrix('[x, 2*x; sqrt(16), min(1, 2)]', { vars: { x: 3 } })   // => [ [ 3, 6 ], [ 4, 1 ] ]
transpose([[1, 2, 3], [4, 5, 6]])   // => [ [ 1, 4 ], [ 2, 5 ], [ 3, 6 ] ]
matrixMultiply([[1, 2], [3, 4]], [[5, 6], [7, 8]])   // => [ [ 19, 22 ], [ 43, 50 ] ]
determinant([[1, 2], [3, 4]])   // => -2
determinant([[6, 1, 1], [4, -2, 5], [2, 8, 7]])   // => -306
rank([[1, 2, 3], [4, 5, 6], [7, 8, 9]])   // => 2
formatMatrix(inverse([[1, 2], [3, 4]])).split('\n')   // => [ '|  -2     1 |', '| 1.5  -0.5 |' ]
formatMatrix([[1, 2], [3, 4]], { inline: true })   // => '[1, 2; 3, 4]'
solveLinear([[2, 1], [1, 3]], [3, 5])   // => [ 0.8, 1.4 ]
```

Also available: `identityMatrix(n)` and `matrixAdd(a, b)`. `solveLinear(A, b)` solves `A x = b` for a vector or a one-column matrix and returns an array. `determinant` of an integer matrix is computed exactly (Bareiss, with BigInt) as long as the result is a safe integer; other matrices use elimination with partial pivoting. A matrix is singular when a pivot is smaller than 1e-12 times the largest absolute entry; `inverse` and `solveLinear` then throw, `determinant` returns `0` and `rank` counts only the usable pivots. The functions never modify their arguments.

Shape and singularity problems throw `MatrixError` (a `CalcError`); entries or arguments of the wrong JavaScript type throw `TypeError`, and a bad entry expression throws the usual `ParseError` or `EvaluationError`.

```js
import { parseMatrix, inverse, determinant, matrixMultiply } from './calc.mjs';

inverse([[1, 2], [2, 4]])   // throws MatrixError: matrix is singular
determinant([[1, 2, 3], [4, 5, 6]])   // throws MatrixError: matrix must be square, but it is 2x3
parseMatrix('[1, 2; 3]')   // throws MatrixError: matrix rows must all have the same length
parseMatrix('1, 2')   // throws MatrixError: expected a matrix such as "[1, 2; 3, 4]", got "1, 2"
matrixMultiply([[1, 2]], [[1, 2]])   // throws MatrixError: cannot multiply a 1x2 matrix by a 1x2 matrix
```

### Tokens and syntax trees

`tokenize(src)` returns tokens of the form `{ type, value, pos }` and always ends with an `eof` token. Types are `number`, `ident`, `op`, `lparen`, `rparen`, `comma`, `eq` and `eof`.

`parse(input)` accepts a string or a token array and returns a syntax tree of `num`, `var`, `unary`, `binary`, `call` and (top level only) `def` nodes. `evaluate(tree, vars, functions)` runs it.

```js
import { tokenize, parse } from './calc.mjs';

tokenize('2*x')   // => [ { type: 'number', value: 2, pos: 0 }, { type: 'op', value: '*', pos: 1 }, { type: 'ident', value: 'x', pos: 2 }, { type: 'eof', value: null, pos: 3 } ]
parse('1 + 2 * x')   // => { type: 'binary', op: '+', left: { type: 'num', value: 1 }, right: { type: 'binary', op: '*', left: { type: 'num', value: 2 }, right: { type: 'var', name: 'x' } } }
parse('-sin(x)')   // => { type: 'unary', op: '-', arg: { type: 'call', name: 'sin', args: [ { type: 'var', name: 'x' } ] } }
parse('f(a, b) = a + b')   // => { type: 'def', name: 'f', params: [ 'a', 'b' ], body: { type: 'binary', op: '+', left: { type: 'var', name: 'a' }, right: { type: 'var', name: 'b' } } }
```

### Errors

Every error thrown for bad expressions extends `CalcError` (which extends `Error`) and carries a `pos` when a position applies. Passing arguments of the wrong JavaScript type (for example a non-string to `tokenize`) throws a plain `TypeError`.

| Class | Thrown when |
| --- | --- |
| `TokenizeError` | an unexpected character, or a number that overflows |
| `ParseError` | the syntax is wrong: dangling operators, unbalanced parentheses, bad definitions, nesting deeper than 200 levels |
| `EvaluationError` | undefined variable or function, wrong argument count, division by zero, no real result, recursion too deep, redefining a built-in |
| `DifferentiationError` | `derivative` / `differentiate` met something it cannot differentiate |
| `NumericError` | `integrate` / `findRoot` / `findRoots` / `solveOde` / `taylor` could not produce a result: non-finite value, no sign change, no convergence, a blow-up, too many steps, or a point where a series does not exist |
| `UnitError` | `convert` / `convertQuantity` / `parseUnit` met an unknown unit, incompatible dimensions, a malformed unit expression or a temperature below absolute zero |
| `MatrixError` | a matrix that is empty, ragged, the wrong shape for the operation, or singular, or text that is not a matrix |
| `NumberTheoryError` | a number-theory function got a value it does not support: negative, over a limit, a number beyond the safe integer range, or no modular inverse |
| `BaseError` | a `bases.mjs` function got text that is not a number in the base, a base, width or shift count out of range, or a negative argument where none is allowed |
| `PolynomialError` | an expression that is not a polynomial, division by the zero polynomial, roots of the zero polynomial, or a root search that did not converge |
| `RegressionError` | data that cannot be fitted or correlated: different lengths, too few points or different x values, a constant series, or a degree out of range |

```js
import { tokenize, parse, calculate } from './calc.mjs';

tokenize('1 $ 2')                // throws TokenizeError: unexpected character '$' at position 2
parse('1 +')                     // throws ParseError: unexpected end of input at position 3
parse('(1 + 2')                  // throws ParseError: expected ')' but found end of input at position 6
parse('2x')                      // throws ParseError: unexpected 'x' at position 1
parse('f(x, x) = 1')             // throws ParseError: duplicate parameter 'x' at position 5
parse('f(1) = 2')                // throws ParseError: invalid function definition: parameters must be plain identifiers at position 5
calculate('y + 1')               // throws EvaluationError: undefined variable 'y'
calculate('foo(1)')              // throws EvaluationError: undefined function 'foo'
calculate('sin(1, 2)')           // throws EvaluationError: sin expects 1 argument but got 2
calculate('min()')               // throws EvaluationError: min expects at least 1 argument but got 0
calculate('1 / 0')               // throws EvaluationError: division by zero
calculate('sqrt(-1)')            // throws EvaluationError: sqrt(-1) is not a real number
calculate('sin(x) = 2')          // throws EvaluationError: cannot redefine built-in function 'sin'
```

## The REPL

```sh
node tools/r13-e/repl.mjs            # floating-point arithmetic
node tools/r13-e/repl.mjs --exact    # exact fractions (see Exact mode above)
```

Type an expression and press Enter. Variables, functions and history last for the session.

| Input | Effect |
| --- | --- |
| `1 + 2 * 3` | evaluate and print the result |
| `x = 5` | assign a variable and print `x = 5` |
| `f(x) = x * 2` | define a function and print `defined f(x)` |
| `ans` | the previous result (updated after every successful expression or assignment) |
| `:help` | show usage |
| `:vars` | list variables (sorted) and user-defined functions |
| `:fmt EXPR` | print `EXPR` in canonical form (see Pretty-printer) without evaluating it or changing any state |
| `:integrate EXPR from A to B` | numeric definite integral over `x` (see Numerical integration and root finding); bounds may be expressions |
| `:solve EQ` | one numeric root in `x` by Newton from 0; `:solve EQ near G` starts from `G`, and `:solve EQ from A to B` lists every root in `[A, B]` |
| `:plot EXPR [; EXPR2 ...] [from A to B]` | ASCII graph in `x` (default range -10 to 10), 60 by 16 characters; assigned variables act as constants |
| `:convert N UNIT to UNIT` | convert a quantity between units (see Unit conversion); the result is rounded to 12 significant digits and printed with the target unit |
| `:units` | list the known units by kind; `*` marks those that take SI prefixes |
| `:taylor EXPR [at A] [order N]` | Taylor series of `EXPR` in `x` around `A` (default 0) up to order `N` (default 5), lowest power first, in powers of `(x - A)` (see Taylor series) |
| `:ode EXPR [; EXPR2 ...] from A to B with y = V [, y2 = V2 ...] [samples N]` | solve `y' = EXPR` (or a system) numerically and print the solution at `N` evenly spaced steps (default 5); the names in `with` are the unknowns (see Differential equations) |
| `:fit XS ; YS [degree N]` | least-squares polynomial through the points (default degree 1); prints `y = ...` and `R^2 = ...` (see Regression) |
| `:corr XS ; YS` | correlation coefficient of two lists of numbers |
| `:poly EXPR` | expand `EXPR` as a polynomial in `x` and print it in canonical form (see Polynomials); assigned variables act as constants |
| `:roots EXPR` | every root of the polynomial `EXPR` in `x`, complex ones as `a + bi`, comma-separated |
| `:polydiv A by B` | divide polynomial `A` by `B`; prints the quotient and the remainder |
| `:hex N`, `:bin N`, `:oct N`, `:dec N` | show an integer in another base (`:hex 255` prints `0xff`); `N` is a `0x`, `0b` or `0o` literal, digits or an expression (see Number bases and bitwise operations) |
| `:factor N` | prime factorization, e.g. `2^3 * 3^2 * 5`; `N` is digits, a `0x`/`0b`/`0o` literal or an expression, below 2^64 (see Number theory) |
| `:prime N` | say whether `N` is prime |
| `:gcd A, B, ...`, `:lcm A, B, ...` | greatest common divisor / least common multiple; arguments separated by commas or spaces |
| `:det M`, `:rank M`, `:inv M`, `:transpose M` | matrix operations on a literal such as `[1, 2; 3, 4]` (see Matrices) |
| `:mul A * B` | multiply two matrices |
| `:linsolve A = b` | solve `A x = b` for a column `b` such as `[3; 5]` |
| `:latex EXPR` | print `EXPR` as LaTeX (see LaTeX output) |
| `:simplify EXPR` | print `EXPR` simplified (see Simplification and derivatives) |
| `:diff EXPR` | print the derivative of `EXPR` with respect to `x`; `:diff EXPR wrt y` uses another variable |
| `:history` | list the lines entered, numbered from 1 |
| `!N` | re-run history entry `N` (printed as `> <line>`) |
| `!!` | re-run the previous entry |
| `:quit`, `:q`, `:exit` | leave the REPL (Ctrl-D also works) |

Results are rounded to 12 significant digits, so `0.1 + 0.2` prints `0.3`. With `--exact` nothing is rounded: results print as fractions and `0.1 + 0.2` is `3/10`. Variables, `ans`, `:vars` and functions all use exact values in that mode, and `sin`, `cos` and inexact roots report an error. An unrecognised argument prints a usage line to stderr and exits with status 2. In a terminal the arrow keys also recall earlier lines.

A terminal session (prompts and banner appear only when stdin is a terminal):

```text
calc REPL. Type :help for commands, :quit to exit.
> 1 + 2 * 3
7
> x = 5
x = 5
> f(x) = x * 2
defined f(x)
> f(x)
10
> ans + 1
11
> sqrt(-1)
error: sqrt(-1) is not a real number
> :vars
ans = 11
x = 5
f(x) = x * 2
> !1
> 1 + 2 * 3
7
> :quit
```

### Scripting

When stdin is piped there is no banner and no prompt, so stdout holds only results. Errors go to stderr as `error: ...` and never end the session; the exit status is 0 after `:quit` or end of input.

```sh
$ printf '1 + 1\n\n2 + 2\nmax(3, 9, 4)\n' | node tools/r13-e/repl.mjs
2
4
9
```

```sh
$ printf 'x = 4\nx * 2.5\nans + x\n' | node tools/r13-e/repl.mjs
x = 4
10
14
```

```sh
$ printf 'f(x) = x*2\ng(a, b) = sqrt(a^2 + b^2)\nf(21)\ng(3, 4)\n:vars\n' | node tools/r13-e/repl.mjs
defined f(x)
defined g(a, b)
42
5
ans = 5
f(x) = x*2
g(a, b) = sqrt(a^2 + b^2)
```

```sh
$ printf '1 + 2\n2 * 5\n!2\n!!\n:history\n' | node tools/r13-e/repl.mjs
3
10
> 2 * 5
10
> 2 * 5
10
  1  1 + 2
  2  2 * 5
  3  2 * 5
  4  2 * 5
  5  :history
```

```sh
$ printf '1 +\n2 + 2\n1 / 0\nnope + 1\n:nope\n!9\n5 + 5\n' | node tools/r13-e/repl.mjs 2>&1
error: unexpected end of input at position 3
4
error: division by zero
error: undefined variable 'nope'
error: unknown command ':nope' (try :help)
error: no history entry !9
10
```

```sh
$ printf '1 + 1\n:quit\n2 + 2\n' | node tools/r13-e/repl.mjs
2
```

### Exact mode from the command line

```sh
$ printf '1/3 + 1/6\n0.1 + 0.2\nx = 2/3\nx * 3\nans / 4\n2^100\n' | node tools/r13-e/repl.mjs --exact
1/2
3/10
x = 2/3
2
1/2
1267650600228229401496703205376
```

```sh
$ printf 'f(a) = a^2\nf(2/3)\nsqrt(9/4)\nsqrt(2)\nsin(1)\n1/0\n:vars\n' | node tools/r13-e/repl.mjs --exact 2>&1
defined f(a)
4/9
3/2
error: sqrt(2) is not a rational number
error: sin is not available in exact mode
error: division by zero
ans = 3/2
f(a) = a^2
```

```sh
$ node tools/r13-e/repl.mjs --bogus 2>&1; echo "exit status $?"
unknown argument '--bogus'
usage: node repl.mjs [--exact]
exit status 2
```

### Formatting from the REPL

```sh
$ printf ':fmt ((1+2))*(3)\n:fmt f( x )=(x*2)\n:fmt 2^(3^2)\n:fmt -(2^2)\n:fmt 1 +\n' | node tools/r13-e/repl.mjs 2>&1
(1 + 2) * 3
f(x) = x * 2
2 ^ 3 ^ 2
-2 ^ 2
error: unexpected end of input at position 3
```

### Simplifying and differentiating from the REPL

```sh
$ printf ':diff x^2 * sin(x)\n:diff x*y wrt y\n:diff 3*x^2+2*x+1\n:simplify 2*(3*x)+0\n:simplify 1/3+1/6\n:diff x^x\n' | node tools/r13-e/repl.mjs 2>&1
2 * x * sin(x) + x ^ 2 * cos(x)
x
6 * x + 2
6 * x
0.5
error: cannot differentiate a power with 'x' in the exponent
```

### LaTeX from the REPL

```sh
$ printf ':latex x^2 / (y + 1)\n:latex 2*sin(x)^2\n:latex area(r) = pi*r^2\n:latex 1 +\n' | node tools/r13-e/repl.mjs 2>&1
\frac{x^{2}}{y + 1}
2\sin^{2}\left(x\right)
\mathrm{area}\left(r\right) = \pi \cdot r^{2}
error: unexpected end of input at position 3
```

### Integrating and solving from the REPL

Variables you have assigned act as constants, and results are rounded to 12 significant digits (also in `--exact` mode, where the numeric commands convert fractions to numbers).

```sh
$ printf 'a = 2\n:integrate a*x from 0 to 3\n:solve a*x = 6 near 1\n:solve x^3 - x from -2 to 2\n:solve cos(x) = x\n:solve x^2 + 1 from -3 to 3\n:solve x^2 - 4\n' | node tools/r13-e/repl.mjs 2>&1
a = 2
9
3
-1, 0, 1
0.739085133215
(no roots found)
error: the derivative is zero at x = 0; try another guess
```

### Converting units from the REPL

`:convert` takes a plain number (not an expression), the unit to convert from, `to`, and the unit to convert to; it always works in floating point, also with `--exact`. It does not change `ans` or the variables.

```sh
$ printf ':convert 5 km to mi\n:convert 60 mi/h to m/s\n:convert 100 C to F\n:convert 1 W/degC to W/K\n:convert 5 kg to m\n:convert 5 furlong to m\n' | node tools/r13-e/repl.mjs 2>&1
3.10685596119 mi
26.8224 m/s
212 F
1 W/K
error: cannot convert 'kg' to 'm': incompatible dimensions (mass vs length)
error: unknown unit 'furlong'
```

`:units` prints one line per kind of unit:

```sh
$ printf ':units\n' | node tools/r13-e/repl.mjs | head -n 3
length: m*, in, ft, yd, mi, nmi
area: ha, acre
volume: L*, gal, qt, pt, cup, floz, tbsp, tsp
```

### Matrices from the REPL

Matrix literals use the `[1, 2; 3, 4]` form. Entries are expressions, assigned variables act as constants (also in `--exact` mode, where matrix arithmetic is still floating point), and results are rounded to 12 significant digits. The commands do not change `ans`.

```sh
$ printf ':det [1, 2; 3, 4]\n:inv [1, 2; 3, 4]\nk = 2\n:mul [1, 2; 3, 4] * [k; 1]\n:linsolve [2, 1; 1, 3] = [3; 5]\n:transpose [1, 2, 3; 4, 5, 6]\n:rank [1, 2; 2, 4]\n:inv [1, 2; 2, 4]\n:det [1, 2; 3, 4; 5, 6]\n' | node tools/r13-e/repl.mjs 2>&1
-2
|  -2     1 |
| 1.5  -0.5 |
k = 2
|  4 |
| 10 |
| 0.8 |
| 1.4 |
| 1  4 |
| 2  5 |
| 3  6 |
1
error: matrix is singular
error: matrix must be square, but it is 3x2
```

### Number theory from the REPL

Arguments are digits of any size or an expression that evaluates to a safe integer, so assigned variables work (also in `--exact` mode). The commands do not change `ans`.

```sh
$ printf 'n = 18\n:factor 360\n:factor 2^32 + 1\n:factor 18446744073709551557\n:prime n + 1\n:prime 100\n:gcd 12, n, 30\n:lcm 4 6 10\n:factor 0\n:factor 2.5\n' | node tools/r13-e/repl.mjs 2>&1
n = 18
2^3 * 3^2 * 5
641 * 6700417
18446744073709551557
19 is prime
100 is not prime
6
60
error: n must be at least 1, got 0
error: '2.5' is not an integer
```

### Number bases from the REPL

Each command prints one integer in a base: `:hex`, `:bin` and `:oct` add the `0x`, `0b` or `0o` prefix and `:dec` prints plain digits. The argument is digits of any size (with optional `_` separators), a prefixed literal, or an expression that evaluates to a safe integer, so assigned variables work (also in `--exact` mode). The commands do not change `ans`.

```sh
$ printf 'k = 3\n:hex 255\n:bin k * 5\n:oct 8\n:dec 0xff\n:dec -0b1010\n:hex 2^40\n:hex 18446744073709551616\n:dec 0b2\n:hex 1.5\n' | node tools/r13-e/repl.mjs 2>&1
k = 3
0xff
0b1111
0o10
255
-10
0x10000000000
0x10000000000000000
error: '2' is not a digit in base 2
error: '1.5' is not an integer
```

### Polynomials from the REPL

The expressions are polynomials in `x`; assigned variables act as constants (also in `--exact` mode, where the arithmetic is still floating point), and results are rounded to 12 significant digits. The commands do not change `ans`.

```sh
$ printf 'k = 3\n:poly (x+1)^3\n:poly k*x^2 - k\n:roots x^2 - 3*x + 2\n:roots x^2 + 1\n:roots x^2 + 2*x + 5\n:roots x^4 - 1\n:roots 5\n:polydiv x^2 + 1 by x + 1\n:poly sin(x)\n:roots 0\n' | node tools/r13-e/repl.mjs 2>&1
k = 3
x ^ 3 + 3 * x ^ 2 + 3 * x + 1
3 * x ^ 2 - 3
1, 2
-i, i
-1 - 2i, -1 + 2i
-1, -i, i, 1
(no roots)
quotient: x - 1
remainder: 2
error: not a polynomial: function 'sin' of 'x'
error: every number is a root of the zero polynomial
```

### Fitting data from the REPL

The two lists are separated by `;`, and their entries by commas; entries are expressions, so assigned variables work (also in `--exact` mode, where the fit is still floating point). `:fit` ends with `degree N` for a higher-degree fit. Results are rounded to 12 significant digits and a fitted coefficient smaller than 1e-10 of the largest one prints as zero, so an exact fit of a lower-degree curve prints cleanly. The commands do not change `ans`.

```sh
$ printf 'k = 2\n:fit 1, 2, 3, 4, 5 ; 3, 5, 7, 9, 11\n:fit 1, 2, 3, 4, 5 ; 1, 4, 9, 16, 25 degree 2\n:fit 1, 2, 3, 4, 5 ; 2.1, 3.9, 6.2, 7.8, 10.1\n:fit 1, 2, 3 ; k, 2*k, 3*k\n:corr 1, 2, 3, 4, 5 ; 1, 3, 2, 5, 4\n:fit 1, 1 ; 1, 2\n:corr 1, 2 ; 1\n' | node tools/r13-e/repl.mjs 2>&1
k = 2
y = 2 * x + 1
R^2 = 1
y = x ^ 2
R^2 = 1
y = 1.99 * x + 0.05
R^2 = 0.997305328901
y = 2 * x
R^2 = 1
0.8
error: a degree 1 fit needs at least 2 different x values, got 1
error: xs has 2 values but ys has 1
```

### Differential equations from the REPL

`:ode` takes one right-hand side, or several separated by `;` for a system, then `from A to B` (expressions, so assigned variables work) and `with` followed by one `name = value` per equation; the names become the unknowns and the independent variable is `x`. An optional trailing `samples N` sets how many steps to print (default 5). Values print with 8 significant digits, which is what the default tolerance supports. The commands do not change `ans`.

```sh
$ printf ':ode y from 0 to 1 with y = 1 samples 2\n:ode y2; -y1 from 0 to 3 with y1 = 0, y2 = 1 samples 3\nk = 2\n:ode -k*y from 0 to 1 with y = 3 samples 1\n:ode y from 1 to 0 with y = 2.718281828 samples 1\n:ode y from 0 to 1 with y = 1, z = 2\n:ode y^2 from 0 to 2 with y = 1\n' | node tools/r13-e/repl.mjs 2>&1
x = 0: y = 1
x = 0.5: y = 1.6487213
x = 1: y = 2.7182818
x = 0: y1 = 0, y2 = 1
x = 1: y1 = 0.84147098, y2 = 0.5403023
x = 2: y1 = 0.90929742, y2 = -0.41614684
x = 3: y1 = 0.14112001, y2 = -0.98999249
k = 2
x = 0: y = 3
x = 1: y = 0.40600585
x = 1: y = 2.7182818
x = 0: y = 1
error: 1 equation but 2 initial values
error: derivative is not finite at x = 1.00000000171404
```

### Taylor series from the REPL

`:taylor` prints the series lowest power first, in powers of `(x - A)` when an expansion point is given, with the coefficients rounded to 12 significant digits (those below 1e-10 of the largest print as 0). The point `A` is an expression, so assigned variables work (also in `--exact` mode, where the series is still computed in floating point). The command does not change `ans`.

```sh
$ printf ':taylor sin(x) order 7\n:taylor cos(x)\n:taylor 1/x at 1 order 3\n:taylor 1/x at -2 order 2\n:taylor sqrt(1 + x) order 4\n:taylor 1/x\n:taylor x^x\n' | node tools/r13-e/repl.mjs 2>&1
x - 0.166666666667 * x ^ 3 + 0.00833333333333 * x ^ 5 - 0.000198412698413 * x ^ 7
1 - 0.5 * x ^ 2 + 0.0416666666667 * x ^ 4
1 - (x - 1) + (x - 1) ^ 2 - (x - 1) ^ 3
-0.5 - 0.25 * (x + 2) - 0.125 * (x + 2) ^ 2
1 + 0.5 * x - 0.125 * x ^ 2 + 0.0625 * x ^ 3 - 0.0390625 * x ^ 4
error: division by zero at x = 0 (removable singularities such as sin(x) / x are not supported)
error: cannot expand a power whose exponent contains 'x'
```
