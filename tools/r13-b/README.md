# r13-b: calculator library, REPL and stats

Plain JavaScript (ES modules, no dependencies). Needs a Node version with `node:test` (tested on Node 24).

| File | What it is |
| --- | --- |
| `calc.mjs` | Expression calculator, public entry point: re-exports the three stages below and adds `calculate` and the `Calculator` class |
| `lexer.mjs` | Stage 1: `tokenize`, plus the error base class `CalcError` and `TokenizeError` |
| `parser.mjs` | Stage 2: recursive-descent `parse` (grammar and precedence live here), `ParseError`, `MAX_DEPTH` |
| `evaluator.mjs` | Stage 3: `evaluate` (floating point or exact), the 20 built-in functions, the constants `pi`, `e` and `tau`, `EvaluationError`, `MAX_CALL_DEPTH`, `MAX_EXACT_BITS` |
| `fraction.mjs` | `Fraction`: exact rational numbers with BigInt numerator and denominator |
| `printer.mjs` | Pretty-printer: `unparse` (AST to source) and `prettyPrint` (source to normalised source) |
| `derive.mjs` | Symbolic algebra: `simplify`, `differentiate`, `derivative`, `DifferentiationError` |
| `numeric.mjs` | Numeric analysis: `compile`, `integrate`, `bisect`, `newton`, `solve`, `table`, `freeVariables`, `NumericError` |
| `matrix.mjs` | Exact matrix arithmetic: `Matrix`, `MatrixError`, `MAX_MATRIX_SIZE` |
| `polynomial.mjs` | Exact polynomials: `Polynomial`, `PolynomialError`, `MAX_POLYNOMIAL_DEGREE` |
| `complex.mjs` | Complex numbers: `Complex`, `ComplexError`, `quadraticRoots` |
| `units.mjs` | Exact unit conversion: `convert`, `convertExact`, `convertQuantity`, `parseUnit`, `UnitError` |
| `repl.mjs` | Interactive REPL over `calc.mjs` |
| `stats.mjs` | `mean`, `median`, `mode`, `variance`, `stddev`, `percentile`, `covariance`, `correlation`, `linearRegression`, `zScores` |
| `*.test.mjs` | `node:test` tests for each of the above |

Every example in this file is executed and compared against its stated result; examples written as `expression // => value` are assertions.

## Quick start

```js
import { calculate } from './calc.mjs'

calculate('1 + 2 * 3') // => 7
calculate('sqrt(x^2 + y^2)', { x: 3, y: 4 }) // => 5
```

## Grammar

```ebnf
statement  = definition | expression ;
definition = IDENT "(" [ IDENT { "," IDENT } ] ")" "=" expression ;

expression = term   { ( "+" | "-" ) term } ;
term       = unary  { ( "*" | "/" ) unary } ;
unary      = "-" unary | power ;
power      = primary [ "^" unary ] ;
primary    = NUMBER
           | IDENT "(" [ expression { "," expression } ] ")"    (* call *)
           | IDENT                                              (* variable *)
           | "(" expression ")" ;
```

Lexical rules:

- **Numbers** are `12`, `3.14`, `.5`, `5.`, and exponent forms such as `1e3`, `2.5E-2`, `1e+2`. A literal too large for a finite double (`1e999`) is a tokenizer error.
- **Identifiers** match `[A-Za-z_][A-Za-z0-9_]*`.
- **Whitespace** (spaces, tabs, newlines) separates tokens and is otherwise ignored, including between a function name and its `(`.
- **Operators and punctuation:** `+ - * / ^ ( ) , =`. Anything else is a tokenizer error.

Not supported: unary plus (`+1`), implicit multiplication (`2x`), assignment inside expressions (`x = 5`), and chained definitions. The REPL adds `x = 5` itself (see below).

### Precedence and associativity

From loosest to tightest binding:

| Level | Operators | Associativity |
| --- | --- | --- |
| 1 | `+` `-` | left |
| 2 | `*` `/` | left |
| 3 | unary `-` | prefix |
| 4 | `^` | right |

Unary minus binds *looser* than `^`, so `-2^2` is `-(2^2)`. The exponent of `^` may itself have a unary minus (`2^-1`).

```js
import { calculate } from './calc.mjs'

calculate('1 + 2 * 3') // => 7
calculate('(1 + 2) * 3') // => 9
calculate('10 - 4 - 3') // => 3
calculate('100 / 10 / 5') // => 2
calculate('2 ^ 3 ^ 2') // => 512
calculate('(2 ^ 3) ^ 2') // => 64
calculate('-2 ^ 2') // => -4
calculate('(-2) ^ 2') // => 4
calculate('2 ^ -1') // => 0.5
calculate('2 * -3') // => -6
calculate('--4') // => 4
calculate('.5 + 5. + 1e3') // => 1005.5
calculate('2.5e-1') // => 0.25
```

### Evaluation rules

- Division by zero is an error.
- Any operation whose result is not a finite number is an error: overflow (`10^400`), `0^-1`, `(-8)^0.5`, `sqrt(-1)`.
- A result of `-0` is returned as `0`.

```js
import { calculate, EvaluationError } from './calc.mjs'

calculate('1 / 0') // throws EvaluationError
calculate('10 ^ 400') // throws EvaluationError
calculate('(-8) ^ 0.5') // throws EvaluationError
calculate('0 * -1') // => 0
```

## Variables

Variables are numbers supplied by the caller. A variable that is not defined is an `EvaluationError`; inherited object properties such as `constructor` are not variables.

```js
import { calculate, EvaluationError } from './calc.mjs'

calculate('x * y', { x: 6, y: 7 }) // => 42
calculate('rate_2 * 2', { rate_2: 4 }) // => 8
calculate('x') // throws EvaluationError
calculate('constructor') // throws EvaluationError
```

### Constants

Three names are predefined: `pi` (3.14159...), `e` (2.71828...) and `tau` (`2*pi`). They are looked up after the caller's variables, so a variable or function parameter of the same name overrides them. Names are case-sensitive (`PI` is undefined). Constants are not variables: `Calculator.vars` does not list them, `freeVariables` skips them, and the exported `CONSTANTS` object holds their values. A user function may share a name with a constant.

```js
import { CONSTANTS, Calculator, EvaluationError, calculate, freeVariables, parse } from './calc.mjs'

calculate('pi') // => 3.141592653589793
calculate('e') // => 2.718281828459045
calculate('tau / 2') // => 3.141592653589793
calculate('2 * pi * r', { r: 1 }) // => 6.283185307179586
calculate('pi', { pi: 3 }) // => 3
calculate('PI') // throws EvaluationError
CONSTANTS.tau // => 6.283185307179586
freeVariables(parse('pi * r + e')) // => ['r']
new Calculator().vars // => {}
```

## Functions

### Built-in functions

| Function | Arguments | Result |
| --- | --- | --- |
| `sin(x)`, `cos(x)`, `tan(x)` | exactly 1 | trigonometry, radians |
| `asin(x)`, `acos(x)`, `atan(x)` | exactly 1 | inverse trigonometry (`asin` and `acos` need `-1 <= x <= 1`) |
| `atan2(y, x)` | exactly 2 | angle of the point `(x, y)`, in `(-pi, pi]` |
| `exp(x)` | exactly 1 | e to the power `x` |
| `ln(x)`, `log10(x)`, `log2(x)` | exactly 1 | natural, base-10 and base-2 logarithm (`x` must be positive) |
| `sqrt(x)` | exactly 1 | square root (negative input is an error) |
| `abs(x)`, `sign(x)` | exactly 1 | absolute value; `-1`, `0` or `1` |
| `floor(x)`, `ceil(x)`, `round(x)` | exactly 1 | rounding; halves round up (`round(-2.5)` is `-2`, like `Math.round`) |
| `min(a, b, ...)`, `max(a, b, ...)` | 1 or more | smallest and largest argument |
| `hypot(a, b, ...)` | 1 or more | `sqrt(a^2 + b^2 + ...)` |

Arguments are full expressions. A wrong argument count, or an unknown function name, is an `EvaluationError`, and so is any result that is not finite (`ln(0)`, `asin(2)`, `exp(1000)`). The 20 built-in names (`BUILTIN_FUNCTIONS`) cannot be redefined.

```js
import { calculate, EvaluationError } from './calc.mjs'

calculate('sqrt(16)') // => 4
calculate('sin(0)') // => 0
calculate('cos(0)') // => 1
calculate('min(3, 1, 2)') // => 1
calculate('max(3, 1, 2)') // => 3
calculate('min(5)') // => 5
calculate('max(1 + 1, 2 * 3, 10 / 5)') // => 6
calculate('max(sqrt(16), min(9, 3))') // => 4
calculate('-sqrt(9) + 2 * max(1, 2)') // => 1
calculate('atan(1) * 4') // => 3.141592653589793
calculate('atan2(0, -1)') // => 3.141592653589793
calculate('log10(1000)') // => 3
calculate('log2(1024)') // => 10
calculate('ln(e ^ 3)') // => 3
calculate('exp(0)') // => 1
calculate('abs(-3) + sign(-3)') // => 2
calculate('floor(-2.5)') // => -3
calculate('ceil(-2.5)') // => -2
calculate('round(2.5)') // => 3
calculate('round(-2.5)') // => -2
calculate('hypot(3, 4)') // => 5
calculate('hypot(1, 2, 2)') // => 3
calculate('sqrt(-1)') // throws EvaluationError
calculate('ln(0)') // throws EvaluationError
calculate('asin(2)') // throws EvaluationError
calculate('min()') // throws EvaluationError
calculate('sin(1, 2)') // throws EvaluationError
calculate('atan2(1)') // throws EvaluationError
calculate('foo(1)') // throws EvaluationError
```

### User-defined functions

`name(param, ...) = expression` defines a function. A definition is a *statement*, not an expression, so it is run through a `Calculator` (or the REPL), which keeps variables and functions between calls.

- A body sees its parameters first, then the calculator's variables.
- Arguments are evaluated in the caller's scope.
- Functions are looked up when called, so a function may use one defined later.
- Redefining a user function replaces it. A function and a variable may share a name.
- There is no conditional, so recursion can never terminate. It is stopped after `MAX_CALL_DEPTH` (200) nested calls with an `EvaluationError`.

```js
import { Calculator, EvaluationError, MAX_CALL_DEPTH } from './calc.mjs'

const calc = new Calculator({ k: 3 })
calc.run('f(x) = x * k') // => undefined
calc.run('f(5)') // => 15
calc.run('hyp(a, b) = sqrt(a^2 + b^2)') // => undefined
calc.run('hyp(3, 4)') // => 5
calc.run('answer() = 42') // => undefined
calc.run('answer()') // => 42
calc.run('f(1, 2)') // throws EvaluationError
calc.run('sin(x) = x') // throws EvaluationError
calc.run('loop(x) = loop(x)') // => undefined
calc.run('loop(1)') // throws EvaluationError
MAX_CALL_DEPTH // => 200
```

Parameters shadow variables, and do not leak out of the function:

```js
import { Calculator, EvaluationError } from './calc.mjs'

const calc = new Calculator({ x: 100 })
calc.run('inc(x) = x + 1') // => undefined
calc.run('inc(1)') // => 2
calc.run('x') // => 100
calc.run('sub(a, b) = a - b') // => undefined
calc.vars.a = 1
calc.vars.b = 10
calc.run('sub(b, a)') // => 9
calc.run('later(x) = defined_below(x) + 1') // => undefined
calc.run('later(1)') // throws EvaluationError
calc.run('defined_below(x) = x * 2') // => undefined
calc.run('later(1)') // => 3
```

## Exact rational mode

By default numbers are JavaScript doubles, so `0.1 + 0.2` is `0.30000000000000004`. With `{ exact: true }` every value is a `Fraction` (a BigInt numerator and denominator in lowest terms) and results are exact:

```js
import { Fraction, calculate } from './calc.mjs'

const exact = (source, vars = {}) => String(calculate(source, vars, new Map(), { exact: true }))

calculate('0.1 + 0.2') // => 0.30000000000000004
exact('0.1 + 0.2') // => '3/10'
exact('1/3 + 1/6') // => '1/2'
exact('1/3 * 3') // => '1'
exact('0.1234567890123456789') // => '1234567890123456789/10000000000000000000'
exact('2^100') // => '1267650600228229401496703205376'
exact('(2/3)^-2') // => '9/4'
exact('sqrt(9/4)') // => '3/2'
exact('max(1/3, 0.3)') // => '1/3'
calculate('1/2', {}, new Map(), { exact: true }) instanceof Fraction // => true
```

How exact mode differs:

| Aspect | Exact mode |
| --- | --- |
| Number literals | read exactly from their text: `0.1` is 1/10, `1e-30` is 1/10^30 (the parser keeps the text when called with `{ exact: true }`; an AST without it uses the decimal the number prints as) |
| `^` | integer exponents only (negative allowed); `2^0.5` and `4^(1/2)` are errors, `2^(4/2)` is fine |
| `sqrt` | exact for perfect squares of rationals (`sqrt(9/4)`); anything else, such as `sqrt(2)` or `sqrt(-4)`, is an error |
| `abs`, `sign`, `floor`, `ceil`, `round` | exact (`round` rounds halves up: `round(-7/2)` is `-3`) |
| `hypot` | exact when the sum of squares is a perfect square of a rational (`hypot(5/13, 12/13)` is `1`); otherwise an error |
| `sin`, `cos`, `tan`, `asin`, `acos`, `atan`, `atan2`, `exp`, `ln`, `log10`, `log2` | not available (an error) |
| `pi`, `e`, `tau` | not available (irrational), unless a variable of that name supplies a value |
| `min`, `max` | compare exactly |
| Variables | `Fraction`, `BigInt` or finite number values (a number is read as the decimal it prints as: `0.1` is 1/10) |
| Size | a result whose numerator or denominator exceeds `MAX_EXACT_BITS` (50,000 bits, about 15,000 digits) is an error, so `9^9^9` fails fast instead of running away |
| Division by zero, `0^-1` | errors, as in floating-point mode (`0^0` is 1) |

```js
import { EvaluationError, calculate } from './calc.mjs'

const exact = (source, vars = {}) => String(calculate(source, vars, new Map(), { exact: true }))

exact('2^0.5') // throws EvaluationError
exact('sqrt(2)') // throws EvaluationError
exact('sin(0)') // throws EvaluationError
exact('ln(2)') // throws EvaluationError
exact('pi') // throws EvaluationError
exact('hypot(1, 1)') // throws EvaluationError
exact('floor(7/2)') // => '3'
exact('round(-7/2)') // => '-3'
exact('abs(-3/4)') // => '3/4'
exact('hypot(0.6, 0.8)') // => '1'
exact('e * 2', { e: 0.5 }) // => '1'
exact('1/0') // throws EvaluationError
exact('2^100000') // throws EvaluationError
exact('9^9^9') // throws EvaluationError
exact('2^10000').length // => 3011
exact('(-1)^1000000000001') // => '-1'
exact('x * 3', { x: 0.1 }) // => '3/10'
exact('x', { x: '1/2' }) // throws EvaluationError
```

A `Calculator` created with `{ exact: true }` keeps exact variables and functions; `run` returns a `Fraction` for expressions:

```js
import { Calculator, Fraction } from './calc.mjs'

const calc = new Calculator({}, { exact: true })
calc.run('third(x) = x / 3') // => undefined
String(calc.run('third(1) + third(2)')) // => '1'
calc.run('g(x) = x + 0.1') // => undefined
String(calc.run('g(0.2)')) // => '3/10'
calc.vars.k = new Fraction(1n, 7n)
String(calc.run('k * 7')) // => '1'
calc.exact // => true
```

### Fraction

`Fraction` is exported from `calc.mjs` and `fraction.mjs`. It is immutable (frozen); equal fractions have identical `numerator` and `denominator` (BigInts), so `assert.deepEqual` works on them.

| Member | Description |
| --- | --- |
| `new Fraction(numerator, denominator = 1n)` | both must be BigInts (`TypeError` otherwise); a zero denominator is a `RangeError` |
| `Fraction.from(value)` | from a `Fraction`, `BigInt`, finite number (read as the decimal it prints as) or string |
| `Fraction.parse(text)` | `"3/4"`, `"-6/8"`, `"0.75"`, `".5"`, `"5."`, `"1.5e-3"`; bad text is a `SyntaxError` |
| `add`, `sub`, `mul`, `div` | arithmetic with a Fraction, BigInt or number; `div` by zero is a `RangeError` |
| `neg()`, `abs()`, `reciprocal()` | |
| `pow(n)` | integer exponent (negative allowed); a non-integer exponent is a `RangeError` |
| `sqrt()` | exact root of a perfect square, else a `RangeError` |
| `compare(x)`, `equals(x)`, `sign()` | ordering: -1, 0 or 1 |
| `isInteger()`, `isZero()`, `bitLength()` | |
| `toString()`, `toNumber()` | `"3/4"` (`"5"` for an integer); the nearest double (approximately) |

```js
import { Fraction } from './fraction.mjs'

const half = new Fraction(2n, 4n)
half.numerator // => 1n
half.denominator // => 2n
new Fraction(1n, -2n).numerator // => -1n
String(Fraction.from(0.1)) // => '1/10'
String(Fraction.parse('1.5e-3')) // => '3/2000'
String(half.add(new Fraction(1n, 3n))) // => '5/6'
String(half.pow(-3)) // => '8'
String(new Fraction(9n, 4n).sqrt()) // => '3/2'
half.compare(new Fraction(1n, 3n)) // => 1
half.toNumber() // => 0.5
half.equals(0.5) // => true
new Fraction(1n, 0n) // throws RangeError
Fraction.parse('1/2/3') // throws SyntaxError
half.pow(0.5) // throws RangeError
```

## Pretty-printer

`prettyPrint(source, options)` parses an expression (or a function definition) and prints it again with consistent spacing and only the parentheses the grammar needs. `unparse(ast, options)` does the same for an AST. For any AST produced by `parse`, `parse(unparse(ast))` is the same AST again, with every option below.

| Option | Values | Effect |
| --- | --- | --- |
| `style` | `'minimal'` (default) | only the parentheses that are needed |
| | `'full'` | every operator expression that is an operand gets parentheses, showing exactly how it groups |
| `spaces` | `true` (default) | spaces around binary operators and `=`, and after commas |
| | `false` | compact output, such as `f(x,y)=x*y` |

Number literals are kept as written by `prettyPrint` (`0.50` stays `0.50`). `unparse` of an AST without literal text prints the number as JavaScript shows it (`0.5`, `1000`, `1e+21`); an AST from `parse(source, { exact: true })` keeps the text.

```js
import { parse, prettyPrint, unparse } from './calc.mjs'

prettyPrint('  ( ( 1+2 ) )*  3 ') // => '(1 + 2) * 3'
prettyPrint('1+(2*3)') // => '1 + 2 * 3'
prettyPrint('2*(3+4)') // => '2 * (3 + 4)'
prettyPrint('(1-2)-3') // => '1 - 2 - 3'
prettyPrint('1-(2-3)') // => '1 - (2 - 3)'
prettyPrint('2^(3^2)') // => '2 ^ 3 ^ 2'
prettyPrint('(2^3)^2') // => '(2 ^ 3) ^ 2'
prettyPrint('-(2^2)') // => '-2 ^ 2'
prettyPrint('(-2)^2') // => '(-2) ^ 2'
prettyPrint('-(-x)') // => '--x'
prettyPrint('2^(-1)') // => '2 ^ -1'
prettyPrint('max((1+2),3)') // => 'max(1 + 2, 3)'
prettyPrint('f(x,y)=x*y') // => 'f(x, y) = x * y'
prettyPrint('0.50 + 1e3') // => '0.50 + 1e3'
prettyPrint('1 + 2 * 3', { spaces: false }) // => '1+2*3'
prettyPrint('g (a) = (a+1)*2', { spaces: false }) // => 'g(a)=(a+1)*2'
prettyPrint('1 + 2 * 3', { style: 'full' }) // => '1 + (2 * 3)'
prettyPrint('1-2-3', { style: 'full' }) // => '(1 - 2) - 3'
prettyPrint('2^3^2', { style: 'full' }) // => '2 ^ (3 ^ 2)'
prettyPrint('-2^2', { style: 'full' }) // => '-(2 ^ 2)'
unparse(parse('0.50 + 1e3')) // => '0.5 + 1000'
unparse(parse('0.50 + 1e3', { exact: true })) // => '0.50 + 1e3'
```

The `'full'` style is a quick way to check how precedence and associativity apply to an expression. Errors: a syntax error in `prettyPrint` is the parser's `TokenizeError` or `ParseError`; a malformed AST, invalid options or a non-string source is a `TypeError`.

```js
import { ParseError, prettyPrint, unparse } from './calc.mjs'

prettyPrint('1 +') // throws ParseError
prettyPrint('x = 5') // throws ParseError
prettyPrint(42) // throws TypeError
unparse({ type: 'mystery' }) // throws TypeError
unparse({ type: 'num', value: 1 }, { style: 'weird' }) // throws TypeError
```

## Simplification and differentiation

`simplify(ast)` returns an equivalent, smaller AST. `differentiate(ast, variable = 'x', options)` returns the AST of the derivative, and `derivative(source, variable = 'x', options)` does it all from source text to source text (printed with the pretty-printer).

### Simplification

Simplification is exact: it folds integers only, so `0.1 + 0.2` is left alone instead of becoming `0.30000000000000004`, and a quotient that does not divide evenly stays as a fraction in lowest terms.

| Rule | Examples |
| --- | --- |
| integer folding (`+ - *`, `^` with a non-negative exponent, `/` when it reduces) | `1+2*3` is `7`, `10/4` is `5 / 2`, `2^10` is `1024` |
| identities | `x+0`, `x*1`, `x/1`, `x^1` are `x`; `x*0`, `0/x` are `0`; `x^0` is `1`; `x-x` is `0` |
| cancellation | `y+x-x` is `y`, `x-y+y` is `x` |
| signs | `--x` is `x`; `a+-b` is `a - b`; `-a+b` is `b - a`; `(-a)*b` is `-(a * b)` |
| constant factors | `x*2` is `2 * x`; `2*(3*x)` is `6 * x` |
| calls | `sqrt(16)` is `4`, `sin(0)` is `0`, `cos(0)` is `1`; arguments are simplified |

Like any algebra system it treats `x*0` as `0` even if `x` would have been an error. A division by zero is never folded (`1/0` stays `1 / 0`). The result is always something the parser would produce, so it parses back to itself, simplifying twice changes nothing, and the input AST is not modified.

```js
import { parse, simplify, unparse } from './calc.mjs'

const simp = (source) => unparse(simplify(parse(source)))

simp('1+2*3') // => '7'
simp('10/4') // => '5 / 2'
simp('0.1+0.2') // => '0.1 + 0.2'
simp('x*1 + 0*y') // => 'x'
simp('x-x') // => '0'
simp('--x') // => 'x'
simp('a+-b') // => 'a - b'
simp('x*2') // => '2 * x'
simp('2*(3*x)') // => '6 * x'
simp('y+x-x') // => 'y'
simp('sqrt(16)') // => '4'
simp('sqrt(15)') // => 'sqrt(15)'
simp('x/0') // => 'x / 0'
simp('f(x) = x*1') // => 'f(x) = x'
```

### Differentiation

Supported: numbers, variables, the constants `pi`, `e` and `tau` (derivative `0`), `+ - * /`, unary minus, every power (`x^n`, `2^x`, `e^x`, `x^x`), and `sin`, `cos`, `tan`, `asin`, `acos`, `atan`, `exp`, `ln`, `log10`, `log2`, `sqrt` and `abs` (derivative `sign(x)`), using the product, quotient, power and chain rules. A power with a constant base `a` gives `a^v * ln(a) * v'` (`e^v * v'` when the base is `e`), and one where base and exponent both involve the variable gives `u^v * (v' * ln(u) + v * u' / u)`. Every variable other than the chosen one is a constant, so partial derivatives work. Not supported, with a `DifferentiationError`: `floor`, `ceil`, `round`, `sign`, `atan2`, `hypot`, `min`, `max` and user-defined functions. A call that does not involve the variable has derivative `0` whatever it is.

Options: `simplify: false` returns the raw result of the rules instead of the simplified one; `style` and `spaces` are passed to the printer by `derivative`.

```js
import { DifferentiationError, derivative, differentiate, evaluate, parse, unparse } from './calc.mjs'

derivative('x^3') // => '3 * x ^ 2'
derivative('3*x^2 + 2*x + 1') // => '6 * x + 2'
derivative('x*sin(x)') // => 'sin(x) + x * cos(x)'
derivative('sin(x)/x') // => '(cos(x) * x - sin(x)) / x ^ 2'
derivative('1/x') // => '-1 / x ^ 2'
derivative('x/(x+1)') // => '1 / (x + 1) ^ 2'
derivative('sqrt(x)') // => '1 / (2 * sqrt(x))'
derivative('cos(x)') // => '-sin(x)'
derivative('sin(2*x)') // => '2 * cos(2 * x)'
derivative('x^n') // => 'n * x ^ (n - 1)'
derivative('x*y', 'y') // => 'x'
derivative('a*t^2 + b*t', 't') // => 'a * (2 * t) + b'
derivative('x^3', 'x', { spaces: false }) // => '3*x^2'
derivative('x^3', 'x', { style: 'full' }) // => '3 * (x ^ 2)'
derivative('x^3', 'x', { simplify: false }) // => '3 * x ^ (3 - 1) * 1'
unparse(differentiate(differentiate(parse('x^3')))) // => '6 * x'
evaluate(differentiate(parse('x^3')), { x: 2 }) // => 12
derivative('2^x') // => '2 ^ x * ln(2)'
derivative('x^x') // => 'x ^ x * (ln(x) + 1)'
derivative('e^x') // => 'e ^ x'
derivative('exp(2*x)') // => '2 * exp(2 * x)'
derivative('ln(x)') // => '1 / x'
derivative('tan(x)') // => '1 / cos(x) ^ 2'
derivative('atan(x)') // => '1 / (1 + x ^ 2)'
derivative('abs(x)') // => 'sign(x)'
derivative('sin(pi*x)') // => 'cos(pi * x) * pi'
derivative('x^2*exp(x)') // => '2 * x * exp(x) + x ^ 2 * exp(x)'
derivative('max(x, 1)') // throws DifferentiationError
derivative('floor(x)') // throws DifferentiationError
derivative('f(y)') // => '0'
derivative('x +') // throws Error
```

`DifferentiationError` extends `CalcError`. An invalid variable name or a malformed AST is a `TypeError`; a syntax error in the source is the parser's `ParseError`.

## Numeric analysis

Floating-point tools built on the calculator language: a compiler that turns an expression into a fast JavaScript function, and an integrator, root finders and a table generator on top of it.

| Function | Description |
| --- | --- |
| `compile(source or ast, { params, vars, functions })` | a JavaScript function `(...args) => number` |
| `integrate(f, a, b, { intervals = 1000, variable, vars, functions })` | definite integral by the composite Simpson rule (exact up to cubics); `f` is a function or an expression string |
| `bisect(f, a, b, { tolerance = 1e-12, maxIterations = 200 })` | root in a bracketing interval |
| `newton(f, df, x0, { tolerance = 1e-12, maxIterations = 100 })` | root from a starting guess, given the derivative |
| `solve(source, { bracket, guess, variable, vars, functions, tolerance, maxIterations })` | root of an expression, or of an equation `lhs = rhs`; `bracket: [a, b]` uses bisection, `guess` uses Newton with the symbolic derivative (a numeric one when the expression cannot be differentiated) |
| `table(source, { from, to, step = 1, variable, vars, functions })` | rows `{ x, value }`, or `{ x, error }` where the expression fails (up to `MAX_TABLE_ROWS` = 10,000) |
| `freeVariables(ast)` | the sorted names of the variables an expression reads |

Expression-based functions work with one free variable. Pass `variable`, or leave it out and it is inferred when the expression has exactly one free variable that is not in `vars` (a constant expression uses `x`). `vars` are constants and `functions` is a `Map` of user-defined functions, as for `evaluate`.

### compile

`compile(ast, { params, vars, functions })(...args)` returns exactly what `evaluate(ast, { ...vars, [params[i]]: args[i] }, functions)` returns, and throws the same errors, but the tree is walked once, when compiling. `params` are the argument names in order (they shadow `vars`); calling with the wrong number of arguments is a `TypeError`. Errors that depend on the values (an undefined variable, a division by zero, a non-finite result) are thrown when the function runs; a definition or an unknown node type is an `EvaluationError` when compiling.

```js
import { EvaluationError, compile, evaluate, freeVariables, parse } from './calc.mjs'

const f = compile('x^2 + 1', { params: ['x'] })
f(3) // => 10
f(-2) // => 5
evaluate(parse('x^2 + 1'), { x: 3 }) // => 10
compile('a - b', { params: ['a', 'b'] })(10, 3) // => 7
compile('k * x', { params: ['x'], vars: { k: 5 } })(4) // => 20
compile('max(x, 2) + sqrt(16)', { params: ['x'] })(5) // => 9
compile('2 + 3')() // => 5
compile('1 / x', { params: ['x'] })(0) // throws EvaluationError
compile('y + 1')() // throws EvaluationError
compile('f(x) = x') // throws EvaluationError
f(1, 2) // throws TypeError
freeVariables(parse('x + y * x - a')) // => ['a', 'x', 'y']
freeVariables(parse('f(x) + max(z, 1)')) // => ['x', 'z']
```

### Integration

```js
import { NumericError, integrate } from './calc.mjs'

const round = (value) => Number(value.toFixed(9))

round(integrate('x^2', 0, 1)) // => 0.333333333
round(integrate((x) => x ** 3, 0, 1)) // => 0.25
round(integrate(Math.sin, 0, Math.PI)) // => 2
round(integrate('x^2', 3, 0)) // => -9
round(integrate('k * x', 0, 2, { vars: { k: 3 } })) // => 6
round(integrate('t^2 + x', 0, 3, { variable: 't', vars: { x: 1 } })) // => 12
integrate('x', 2, 2) // => 0
integrate('x', 0, 1, { intervals: 3 }) // throws RangeError
integrate(() => NaN, 0, 1) // throws NumericError
```

A function that returns something that is not a finite number where it is sampled is a `NumericError`; other errors from the function (or from the expression, such as a division by zero) are passed on. `intervals` must be an even integer from 2 to 10,000,000.

### Roots

`bisect` needs `f(a)` and `f(b)` of opposite signs (a root at an endpoint is returned); it stops when the interval is narrower than `tolerance` (absolute below 1, relative above) and always converges for a continuous function. `newton` is faster but can fail: a zero derivative, a step that leaves the finite numbers or no convergence within `maxIterations` is a `NumericError`.

```js
import { NumericError, bisect, newton, solve } from './calc.mjs'

const round = (value) => Number(value.toFixed(9))

round(bisect((x) => x * x - 2, 0, 2)) // => 1.414213562
round(newton((x) => x * x - 2, (x) => 2 * x, 1)) // => 1.414213562
round(solve('x^2 - 2', { bracket: [0, 2] })) // => 1.414213562
round(solve('x^2 = 2', { bracket: [0, 2] })) // => 1.414213562
round(solve('cos(x) = x', { guess: 1 })) // => 0.739085133
round(solve('x^3 = 8', { guess: 3 })) // => 2
round(solve('2*x + 1 = 3*x - 4', { bracket: [-100, 100] })) // => 5
round(solve('t^2 - 9', { bracket: [0, 5] })) // => 3
round(solve('a*x - b', { vars: { a: 3, b: 6 }, guess: 10 })) // => 2
round(solve('max(x, 0) - 2', { guess: 5 })) // => 2
solve('x^2 + 1', { bracket: [0, 2] }) // throws NumericError
solve('a*x - b', { bracket: [0, 1] }) // throws NumericError
solve('x^2 - 2') // throws TypeError
newton((x) => x * x - 2, (x) => 2 * x, 0) // throws NumericError
```

An equation is solved as `lhs - rhs = 0`; an equation with more than one `=` or an empty side is a `ParseError`.

### Tables

```js
import { table } from './calc.mjs'

table('x^2', { from: 0, to: 3 }).map((row) => row.value) // => [0, 1, 4, 9]
table('1/x', { from: -1, to: 1 }) // => [{ x: -1, value: -1 }, { x: 0, error: 'Division by zero' }, { x: 1, value: 1 }]
table('x', { from: 0, to: 0.3, step: 0.1 }).map((row) => row.x) // => [0, 0.1, 0.2, 0.3]
table('x', { from: 3, to: 0, step: -1.5 }).map((row) => row.x) // => [3, 1.5, 0]
table('k * x', { from: 1, to: 2, vars: { k: 5 } }).map((row) => row.value) // => [5, 10]
table('x', { from: 0, to: 1, step: 0 }) // throws RangeError
table('x', { from: 0, to: 1, step: -1 }) // throws RangeError
table('x', { from: 0, to: 20000 }) // throws RangeError
```

The x values are the nearest clean numbers (`0.1`, `0.2`, `0.3`, not `0.30000000000000004`).

## Matrices

`Matrix` (in `matrix.mjs`, also exported from `calc.mjs`) is an immutable rectangular grid of `Fraction`s, so everything, including determinants, inverses and linear systems, is exact. Entries may be `Fraction`s, BigInts, finite numbers (read as the decimal they print as) or strings such as `'1/2'`. At most `MAX_MATRIX_SIZE` (64) rows or columns. The REPL does not use matrices; this is a library feature.

| Member | Result |
| --- | --- |
| `new Matrix(rows)`, `Matrix.parse('1 2; 3 4')` | from an array of arrays, or text (rows split by `;` or newlines, entries by spaces or commas) |
| `Matrix.identity(n)`, `Matrix.zeros(rows, cols = rows)` | standard matrices |
| `rows`, `cols`, `isSquare`, `get(i, j)` | shape and the (0-based) entry |
| `toArray()`, `toNumbers()`, `toString()` | arrays of `Fraction`s or numbers; text that `parse` reads back |
| `equals(other)` | same shape and values |
| `add`, `sub`, `neg` | entrywise |
| `mul(other)` | matrix product, or a scalar (`Fraction`, BigInt, number or string) times every entry |
| `transpose()`, `pow(n)` | `pow` takes an integer: `0` is the identity, a negative exponent uses the inverse |
| `trace()`, `determinant()`, `rank()`, `rref()` | `trace` and `determinant` need a square matrix; `rref` is the reduced row echelon form |
| `inverse()`, `solve(b)` | `solve` takes an array (a column) or a `Matrix` with the same number of rows and returns `x` with `this * x = b` |

Mismatched shapes, a non-square matrix where a square one is needed, and singular matrices are a `MatrixError` (a `CalcError`). The wrong JavaScript type is a `TypeError`, a bad size, index or exponent a `RangeError`, and text that is not a matrix a `SyntaxError`.

```js
import { Matrix, MatrixError } from './calc.mjs'

const A = Matrix.parse('2 1; 1 3')
String(A) // => '2 1; 1 3'
String(A.determinant()) // => '5'
String(A.inverse()) // => '3/5 -1/5; -1/5 2/5'
String(A.mul(A.inverse())) // => '1 0; 0 1'
String(A.pow(3)) // => '15 20; 20 35'
String(A.transpose().add(A)) // => '4 2; 2 6'
String(A.mul('1/2')) // => '1 1/2; 1/2 3/2'
String(A.solve([3, 5])) // => '4/5; 7/5'
String(Matrix.parse('1 1 1; 0 2 5; 2 5 -1').solve([6, -4, 27])) // => '5; 3; -2'
String(Matrix.parse('1 2 3; 4 5 6').mul(Matrix.parse('1 0; 0 1; 1 1'))) // => '4 5; 10 11'
String(Matrix.parse('1 2 3; 4 5 6; 7 8 9').determinant()) // => '0'
Matrix.parse('1 2 3; 4 5 6; 7 8 9').rank() // => 2
String(Matrix.parse('1 2 3; 4 5 6; 7 8 9').rref()) // => '1 0 -1; 0 1 2; 0 0 0'
String(Matrix.parse('1 1; 1 0').pow(10)) // => '89 55; 55 34'
String(Matrix.parse('0.1 0.2; 0.3 0.4').solve([1, 1])) // => '-10; 10'
String(Matrix.parse('1 2; 3 4').trace()) // => '5'
Matrix.parse('1 2; 3 4').toNumbers() // => [[1, 2], [3, 4]]
Matrix.parse('1 2; 2 4').inverse() // throws MatrixError
Matrix.parse('1 2').add(Matrix.parse('1; 2')) // throws MatrixError
Matrix.parse('1 2 3').determinant() // throws MatrixError
Matrix.parse('1 2; 3') // throws SyntaxError
```

Matrices are never changed by the operations; each returns a new one. Because the arithmetic is exact, laws such as `A * A.inverse() = I` and `det(AB) = det(A) det(B)` hold exactly, even for badly conditioned matrices such as the Hilbert matrix.

## Units

`units.mjs` (also exported from `calc.mjs`) converts between units with exact `Fraction` factors, so `convertExact(1, 'ft', 'in')` is exactly `12` and `0.1` inch is exactly `127/50000` metres.

A *unit expression* is unit names joined with `*` and `/` (left to right, so `kg/m*s` means `(kg/m)*s`), `^` with an integer exponent (at most 12), parentheses, and the number `1` (`1/s`). A name is a unit or an SI prefix plus a unit that takes prefixes. An exact name always wins over a prefix reading: `min` is the minute, `mi` the mile, `h` the hour and `d` the day (`hm` is hectometres, `dm` decimetres).

| Quantity | Units (those marked * take prefixes) |
| --- | --- |
| length | `m`*, `in`, `ft`, `yd`, `mi`, `nmi` |
| mass | `g`*, `lb`, `oz` |
| time | `s`*, `min`, `h`, `d`, `wk` |
| temperature | `K`*, `degC`/`°C`, `degF`/`°F` |
| volume | `L`* (or `l`), `pt`, `qt`, `gal` (US) |
| force, energy, power | `N`*, `J`*, `cal`*, `Wh`*, `W`* |
| pressure, frequency | `Pa`*, `bar`*, `atm`, `psi`, `Hz`* |

Prefixes: `n` `u` (or `µ`) `m` `c` `d` `h` `k` `M` `G` `T` (listed with their factors in `UNIT_PREFIXES`). Names are case-sensitive (`Km` is an error; `mm` is millimetres and `Mm` megametres). `K` combines with other units (`J/K`), but `degC` and `degF` have an offset and can only be used on their own.

| Function | Result |
| --- | --- |
| `convert(value, from, to)` | the converted number |
| `convertExact(value, from, to)` | the converted `Fraction`; `value` is a number (read as the decimal it prints as), string, BigInt or `Fraction` |
| `convertQuantity(text, to, { exact })` | converts a quantity text such as `'5 km'`; a `Fraction` with `exact: true` |
| `parseQuantity(text)` | `{ value, unit }`; the value is a decimal, `1e3` or `a/b` |
| `parseUnit(text)` | `{ factor, dims, offset, affine }`: the factor to SI base units (metre, kilogram, second, kelvin) and the exponents of [length, mass, time, temperature] |
| `dimensionOf(unit)` | `'length'`, `'speed'`, `'force'`, ... or a spelled-out form such as `'length^2*time^-1'` |
| `listUnits()` | the sorted unit names, without prefixes |

Converting between different dimensions, an unknown unit or a malformed unit or quantity is a `UnitError` (a `CalcError`); the wrong JavaScript type is a `TypeError`.

```js
import { UnitError, convert, convertExact, convertQuantity, dimensionOf, listUnits, parseQuantity } from './calc.mjs'

convert(1, 'ft', 'in') // => 12
convert(36, 'km/h', 'm/s') // => 10
convert(100, 'degC', 'degF') // => 212
convert(-40, 'degF', 'degC') // => -40
convert(0, 'K', 'degC') // => -273.15
convert(60, 'mi/h', 'ft/s') // => 88
convert(1, 'kWh', 'J') // => 3600000
convert(1, 'g/cm^3', 'kg/m^3') // => 1000
convert(1, 'atm', 'hPa') // => 1013.25
String(convertExact(0.1, 'in', 'm')) // => '127/50000'
String(convertExact('1/3', 'ft', 'in')) // => '4'
String(convertExact(1, 'mi', 'km')) // => '25146/15625'
convertQuantity('5 km', 'm') // => 5000
String(convertQuantity('5 km', 'mi', { exact: true })) // => '78125/25146'
parseQuantity('-2.5e1 m').unit // => 'm'
String(parseQuantity('3/4 ft').value) // => '3/4'
dimensionOf('kg*m/s^2') // => 'force'
dimensionOf('m^2/s') // => 'length^2*time^-1'
listUnits().includes('psi') // => true
convert(1, 'm', 's') // throws UnitError
convert(1, 'furlong', 'm') // throws UnitError
convert(1, 'degC/s', 'K/s') // throws UnitError
convertQuantity('5', 'm') // throws UnitError
```

The REPL has `:convert <number> <unit> to <unit>`. It prints the number to 12 significant digits, or with `--exact` the exact fraction followed by its decimal approximation:

```repl
> :convert 36 km/h to m/s
10
> :convert 5 km to mi
3.10685596119
> :convert 100 degC to degF
212
> :convert 1/3 ft to in
4
> :convert 1 m to s
Error: Cannot convert 'm' to 's' (length vs time)
```

```repl --exact
> :convert 5 km to mi
78125/25146 ≈ 3.10685596119
> :convert 1 ft to in
12
```

## Complex numbers

`Complex` (in `complex.mjs`, also exported from `calc.mjs`) is an immutable complex number with double-precision `re` and `im` parts. It is a library class; the calculator language itself has no complex values.

| Member | Result |
| --- | --- |
| `new Complex(re, im = 0)` | the parts must be finite numbers (`-0` becomes `0`) |
| `Complex.parse(text)`, `Complex.from(value)` | from `'3+4i'`, `'-2i'`, `'i'`, `'1.5'`, `'1e3-2.5e-1i'` (`j` works as well as `i`; spaces may surround `+`/`-` and precede the `i`), or from a number or a `Complex` |
| `Complex.polar(r, theta)` | `r * (cos theta + i sin theta)` |
| `add`, `sub`, `mul`, `div`, `neg`, `conj` | arithmetic; operands may be a `Complex`, a number or a string |
| `abs()`, `arg()` | modulus; argument in `(-pi, pi]` |
| `exp()`, `ln()`, `sqrt()` | principal values (`sqrt` has a non-negative real part) |
| `pow(w)` | an integer exponent is exact repeated multiplication (negative allowed); any other real or complex exponent is the principal `exp(w * ln z)` |
| `nthRoots(n)` | all `n` roots, the principal one first, counter-clockwise |
| `equals(other, tolerance = 0)`, `isReal()` | comparison; `equals` needs another `Complex` |
| `toString()`, `format(digits = 12)` | `toString` is the shortest text that `parse` reads back exactly; `format` rounds to `digits` significant digits and shows a part that is only rounding noise next to the other (smaller than `|z| * 10^-digits`) as 0 |
| `quadraticRoots(a, b, c)` | both roots of `a*x^2 + b*x + c` for real coefficients: two real roots in descending order, or a conjugate pair with the positive imaginary part first; computed without cancellation, so `x^2 - 1e8*x + 1` keeps its small root |

Division by zero, `ln(0)`, `0` to a negative power (or to a power whose real part is not positive) and any result that is not finite are a `ComplexError` (a `CalcError`). The wrong JavaScript type is a `TypeError`, text that is not a complex number a `SyntaxError`, and a bad `digits` or root count a `RangeError`. `0^0` is `1`.

```js
import { Complex, ComplexError, quadraticRoots } from './calc.mjs'

const z = new Complex(3, 4)
String(z) // => '3+4i'
z.abs() // => 5
String(z.conj()) // => '3-4i'
String(z.mul('1+2i')) // => '-5+10i'
String(new Complex(1, 2).div(z)) // => '0.44+0.08i'
String(new Complex(0, 1).pow(2)) // => '-1'
String(new Complex(1, 1).pow(8)) // => '16'
String(new Complex(1, 2).pow(3)) // => '-11-2i'
String(new Complex(1, 1).pow(-2)) // => '-0.5i'
String(new Complex(-4).sqrt()) // => '2i'
String(new Complex(3, 4).sqrt()) // => '2+i'
Complex.parse('-2.5i').im // => -2.5
Complex.parse(' 3 + 4 j ').re // => 3
Complex.polar(2, Math.PI / 2).format() // => '2i'
new Complex(0, Math.PI).exp().format() // => '-1'
new Complex(-1).ln().format(6) // => '3.14159i'
new Complex(0, 1).pow(new Complex(0, 1)).format(6) // => '0.20788'
new Complex(1).nthRoots(4).map((root) => root.format(6)) // => ['1', 'i', '-1', '-i']
new Complex(1, 2).equals(new Complex(1.0001, 2), 0.001) // => true
quadraticRoots(1, -3, 2).map(String) // => ['2', '1']
quadraticRoots(1, 2, 5).map(String) // => ['-1+2i', '-1-2i']
quadraticRoots(1, 0, 1).map(String) // => ['i', '-i']
new Complex(1).div(0) // throws ComplexError
new Complex(0).ln() // throws ComplexError
Complex.parse('2 3') // throws SyntaxError
quadraticRoots(0, 1, 1) // throws ComplexError
```

Floating-point rounding applies, except for integer powers and the field operations on small integer parts: `Complex.polar(1, Math.PI)` is `-1+1.2246467991473532e-16i`, which `format()` shows as `-1`.

## Polynomials

`Polynomial` (in `polynomial.mjs`, also exported from `calc.mjs`) is an immutable polynomial in one variable whose coefficients are exact `Fraction`s, so arithmetic, division, GCDs and root finding have no rounding error. Degrees are limited to `MAX_POLYNOMIAL_DEGREE` (200).

| Member | Result |
| --- | --- |
| `new Polynomial(coefficients)` | coefficients (Fraction, BigInt, number or string) with the constant term first; trailing zeros are dropped |
| `Polynomial.parse(text, variable = 'x')` | from `'x^2 - 3x + 2'`, `'1/2*x^2'`, `'.5x'`, `'-x'`, `'4'`; no exponent notation; terms with the same power add up |
| `Polynomial.fromExpression(source, variable)` | expands a calculator expression: `+ - *`, unary minus, `^` with a non-negative integer exponent, division by a non-zero number, parentheses and number literals (read exactly) |
| `Polynomial.variableOf(source)` | the variable `fromExpression` infers: the only name used, or `x` if there is none |
| `Polynomial.fromRoots(roots)`, `Polynomial.constant(c)` | the monic polynomial with those roots (repeat a root for multiplicity); a constant |
| `degree`, `leading`, `coefficient(k)`, `isZero()`, `toArray()` | the degree (`-Infinity` for the zero polynomial), the leading coefficient, the coefficient of `x^k` |
| `add`, `sub`, `mul`, `neg`, `pow(n)` | arithmetic; operands may be a `Polynomial` or a constant |
| `divmod(divisor)` | `{ quotient, remainder }` with `this = quotient * divisor + remainder` and a smaller remainder degree |
| `gcd(other)` | the monic greatest common divisor (`gcd(0, 0)` is 0) |
| `compose(other)`, `evaluate(x)` | `this(other(x))`; the exact value, a `Fraction`, at a point |
| `derivative()`, `integral()`, `integrate(a, b)` | the derivative, the antiderivative with constant term 0, the exact definite integral |
| `rationalRoots()` | the distinct rational roots, ascending (rational root theorem) |
| `equals(other)`, `toString(variable = 'x')` | comparison; `'3x^2 - 2x + 1/2'` (highest power first), which `parse` reads back |

An expression that is not a polynomial (a function call, a second variable, `1/x`, `x^0.5`, a power above the limit), division by the zero polynomial, and a root search that is too big (an integer constant or leading coefficient above 10^12, or more than 50,000 candidates `p/q`) are a `PolynomialError` (a `CalcError`). Every number is a root of the zero polynomial, so asking for its roots is also a `PolynomialError`. The wrong JavaScript type is a `TypeError`, text that is not a polynomial a `SyntaxError`.

```js
import { Fraction, Polynomial, PolynomialError } from './calc.mjs'

const p = Polynomial.parse('x^2 - 3x + 2')
String(p) // => 'x^2 - 3x + 2'
p.degree // => 2
String(p.evaluate(5)) // => '12'
String(p.evaluate('1/2')) // => '3/4'
p.rationalRoots().map(String) // => ['1', '2']
Polynomial.parse('2x^2 - 3x + 1').rationalRoots().map(String) // => ['1/2', '1']
Polynomial.parse('x^2 - 2').rationalRoots().length // => 0
String(Polynomial.fromRoots([1, 2, 3])) // => 'x^3 - 6x^2 + 11x - 6'
String(p.mul(Polynomial.parse('x + 1'))) // => 'x^3 - 2x^2 - x + 2'
String(Polynomial.parse('x + 1').pow(3)) // => 'x^3 + 3x^2 + 3x + 1'
String(p.compose(Polynomial.parse('x + 1'))) // => 'x^2 - x'
String(p.add(1).sub('1/2')) // => 'x^2 - 3x + 5/2'
String(p.derivative()) // => '2x - 3'
String(Polynomial.parse('x^3').integral()) // => '1/4*x^4'
String(Polynomial.parse('x^2').integrate(0, 3)) // => '9'
const { quotient, remainder } = Polynomial.parse('x^3 + 2x + 5').divmod(Polynomial.parse('x^2 + 1'))
String(quotient) // => 'x'
String(remainder) // => 'x + 5'
String(Polynomial.parse('x^2 - 1').gcd(Polynomial.parse('x^2 + 2x + 1'))) // => 'x + 1'
String(Polynomial.fromExpression('(x+1)^3 - x')) // => 'x^3 + 3x^2 + 2x + 1'
String(Polynomial.fromExpression('(x-1)*(x+1)')) // => 'x^2 - 1'
String(Polynomial.fromExpression('x/2 + 1/3')) // => '1/2*x + 1/3'
Polynomial.fromExpression('(t+1)^2').toString('t') // => 't^2 + 2t + 1'
Polynomial.variableOf('(a+1)^2') // => 'a'
Polynomial.parse('x - x').degree // => -Infinity
Polynomial.parse('x^2 - 3x + 2').equals(new Polynomial([2, -3, 1])) // => true
Polynomial.fromExpression('sin(x)') // throws PolynomialError
Polynomial.fromExpression('1/x') // throws PolynomialError
Polynomial.parse('x').divmod(0) // throws PolynomialError
Polynomial.parse('x^2 y') // throws SyntaxError
```

In the REPL, `:expand` expands an expression and prints it in the expression's variable; session variables are ignored:

```repl
> :expand (x+1)^3 - x
x^3 + 3x^2 + 2x + 1
> :expand (a-1)*(a+1)
a^2 - 1
> :expand x/2 + 1/3
1/2*x + 1/3
> :expand (x+y)^2
Error: Not a polynomial in one variable: it uses x, y
> :expand sin(x)
Error: Not a polynomial: it calls sin()
```

## Library API

`calc.mjs` exports:

| Export | Description |
| --- | --- |
| `tokenize(source)` | string to an array of tokens |
| `parse(input)` | string (or token array) to an AST |
| `evaluate(ast, vars = {}, functions = new Map(), options = {})` | evaluate an expression AST; `{ exact: true }` for exact arithmetic |
| `calculate(source, vars = {}, functions = new Map(), options = {})` | `tokenize` + `parse` + `evaluate`; the source must be an expression; `{ exact: true }` for exact arithmetic |
| `Calculator` | `new Calculator(vars = {}, { exact = false } = {})`: state (`vars` object, `functions` Map), `run(source)`, `define(name, params, body)` |
| `Fraction` | exact rational numbers (see below) |
| `unparse(ast, options)`, `prettyPrint(source, options)` | the pretty-printer (see "Pretty-printer") |
| `simplify(ast)`, `differentiate(ast, variable, options)`, `derivative(source, variable, options)`, `DifferentiationError` | simplification and symbolic differentiation (see "Simplification and differentiation") |
| `compile`, `freeVariables`, `integrate`, `bisect`, `newton`, `solve`, `table`, `NumericError`, `MAX_TABLE_ROWS` | numeric analysis (see "Numeric analysis") |
| `Matrix`, `MatrixError`, `MAX_MATRIX_SIZE` | exact matrices (see "Matrices") |
| `Polynomial`, `PolynomialError`, `MAX_POLYNOMIAL_DEGREE` | exact polynomials (see "Polynomials") |
| `Complex`, `ComplexError`, `quadraticRoots` | complex numbers (see "Complex numbers") |
| `convert`, `convertExact`, `convertQuantity`, `parseQuantity`, `parseUnit`, `dimensionOf`, `listUnits`, `UNIT_PREFIXES`, `UnitError` | unit conversion (see "Units") |
| `CalcError`, `TokenizeError`, `ParseError`, `EvaluationError` | error classes |
| `BUILTIN_FUNCTIONS`, `CONSTANTS`, `MAX_DEPTH`, `MAX_CALL_DEPTH`, `MAX_EXACT_BITS` | constants |

Passing the wrong JavaScript type (for example a non-string to `tokenize`) throws a plain `TypeError`.

Import from `calc.mjs`; the stages can also be imported on their own (`lexer.mjs`, `parser.mjs`, `evaluator.mjs`) and export the same names.

### Tokens

A token is `{ type, value, text, pos, end }`. `type` is `number`, `ident`, `op`, `lparen`, `rparen`, `comma` or `equals`; `value` is a number for numbers and the text otherwise; `pos`/`end` are character offsets.

```js
import { tokenize } from './calc.mjs'

tokenize('12 + x')[0] // => { type: 'number', value: 12, text: '12', pos: 0, end: 2 }
tokenize('f(x, 2)').map((t) => t.type) // => ['ident', 'lparen', 'ident', 'comma', 'number', 'rparen']
tokenize('') // => []
```

### AST

| Node | Shape |
| --- | --- |
| number | `{ type: 'num', value }`, plus `text` (the literal as written) when parsed with `parse(source, { exact: true })` |
| variable | `{ type: 'var', name }` |
| negation | `{ type: 'unary', op: '-', arg }` |
| binary operation | `{ type: 'binary', op, left, right }` with `op` one of `+ - * / ^` |
| call | `{ type: 'call', name, args }` |
| definition | `{ type: 'def', name, params, body }` |

```js
import { parse } from './calc.mjs'

parse('1 + 2 * x') // => { type: 'binary', op: '+', left: { type: 'num', value: 1 }, right: { type: 'binary', op: '*', left: { type: 'num', value: 2 }, right: { type: 'var', name: 'x' } } }
parse('f(x, 2)') // => { type: 'call', name: 'f', args: [{ type: 'var', name: 'x' }, { type: 'num', value: 2 }] }
parse('g(a) = -a') // => { type: 'def', name: 'g', params: ['a'], body: { type: 'unary', op: '-', arg: { type: 'var', name: 'a' } } }
```

`evaluate` takes user functions as a `Map` of `name -> { params, body }` (this is what `Calculator` stores). Passing a definition node to `evaluate` is an `EvaluationError`.

```js
import { evaluate, parse } from './calc.mjs'

evaluate(parse('x + 1'), { x: 2 }) // => 3
evaluate(parse('double(4)'), {}, new Map([['double', { params: ['x'], body: parse('x * 2') }]])) // => 8
```

### Errors

All three error classes extend `CalcError` (which extends `Error`) and set `name` to the class name.

| Class | Thrown for | Has `position` |
| --- | --- | --- |
| `TokenizeError` | an unexpected character, a number literal that overflows | yes |
| `ParseError` | any syntax error: missing operand, unbalanced parentheses, bad argument or parameter lists, duplicate parameters, nesting deeper than `MAX_DEPTH` (500) | yes |
| `EvaluationError` | undefined variable or function, wrong argument count, division by zero, non-finite result, redefining a built-in, runaway recursion | no |

`position` is a character offset into the source (the end of the input for "unexpected end of input").

```js
import { ParseError, TokenizeError, MAX_DEPTH, parse, tokenize } from './calc.mjs'

tokenize('1 $ 2') // throws TokenizeError
parse('1 +') // throws ParseError
parse('(1 + 2') // throws ParseError
parse('1 2') // throws ParseError
parse('2x') // throws ParseError
parse('+1') // throws ParseError
parse('f(1,)') // throws ParseError
parse('f(x, x) = 1') // throws ParseError
parse('x = 5') // throws ParseError
MAX_DEPTH // => 500

let error
try { parse('1 + )') } catch (e) { error = e }
error instanceof ParseError // => true
error.name // => 'ParseError'
error.position // => 4
error.message // => "Unexpected ')' at position 4"
```

## REPL

```console
$ node tools/r13-b/repl.mjs
```

Options: `--exact` switches to exact fractions (see "Exact mode in the REPL" below), `--help` (or `-h`) prints usage. An unknown option prints the usage to stderr and exits with code 2.

Each line is a statement or a `:` command. Results go to stdout and errors to stderr (`Error: <message>`); after an error the REPL carries on. The prompt (`> `) and a banner are printed only when stdin and stdout are terminals, so piped input gives clean output:

```console
$ printf '1 + 2\n2 ^ 10\n' | node tools/r13-b/repl.mjs
3
1024
```

### Statements

| Input | Effect |
| --- | --- |
| `<expression>` | evaluate and print it; the result is stored in the variable `ans` |
| `<name> = <expression>` | assign a variable and print `name = value` |
| `f(x, y) = <expression>` | define a function and print `defined f(x, y)` |
| `!!` | re-run the previous history entry |
| `!<n>` | re-run history entry number `n` |

Numbers are printed with at most 12 significant digits, so `0.1 + 0.2` prints `0.3`.

### Commands

| Command | Effect |
| --- | --- |
| `:help` | show help |
| `:vars` | list variables (sorted), including `ans` |
| `:funcs` | list user-defined functions as they were written |
| `:history` | list previous inputs, numbered |
| `:fmt <expression>` | pretty-print an expression or definition with minimal parentheses; it is not evaluated or recorded |
| `:parens <expression>` | the same with every operand parenthesised, to show how it groups |
| `:simplify <expression>` | simplify an expression algebraically; it is not evaluated |
| `:diff <expression> [wrt <variable>]` | differentiate (with respect to `x` unless `wrt <variable>` is given) and print the simplified derivative |
| `:table <expression> from <a> to <b> [step <s>]` | values of the expression over a range, one `x -> value` line each |
| `:integrate <expression> from <a> to <b>` | definite integral |
| `:solve <expression or equation> between <a> and <b>` | a root in the interval (bisection) |
| `:solve <expression or equation> near <guess>` | a root near the guess (Newton) |
| `:expand <expression>` | expand a polynomial expression in one variable, e.g. `(x+1)^3` (see "Polynomials") |
| `:convert <number> <unit> to <unit>` | unit conversion (see "Units"); the value is a plain number such as `5`, `1/3` or `1e3` |
| `:quit` | leave the REPL (also `:q`, `:exit`, or end of input); later input is ignored |

An unknown command is an error. In a terminal, the up and down arrow keys also recall earlier lines.

### Example sessions

In these transcripts, lines starting with `> ` are typed input and everything else is output (stdout and stderr together).

Expressions, variables and `ans`:

```repl
> 1 + 2 * 3
7
> x = 4
x = 4
> x ^ 2 + 1
17
> ans * 2
34
> 0.1 + 0.2
0.3
```

Functions:

```repl
> hyp(a, b) = sqrt(a^2 + b^2)
defined hyp(a, b)
> hyp(3, 4)
5
> max(hyp(6, 8), 7)
10
> :funcs
hyp(a, b) = sqrt(a^2 + b^2)
```

Errors do not end the session:

```repl
> 1 / 0
Error: Division by zero
> 2 +
Error: Unexpected end of input
> sqrt(-1)
Error: sqrt() does not produce a finite number
> nope + 1
Error: Undefined variable 'nope'
> :frobnicate
Error: Unknown command ':frobnicate'; type :help for a list of commands
> 3 + 4
7
```

History. Commands (lines starting with `:`) are not recorded; failed inputs are. A recalled line is echoed, then run:

```repl
> x = 2
x = 2
> x * 10
20
> !!
x * 10
20
> !1
x = 2
x = 2
> :history
1: x = 2
2: x * 10
3: x * 10
4: x = 2
> :vars
ans = 20
x = 2
> !9
Error: No history entry 9
```

`:fmt` and `:parens` only print; they do not evaluate (so `:fmt 1/0` is not an error), define or record anything. Number literals are kept as written:

```repl
> :fmt  ( ( 1+2 ) )*  3
(1 + 2) * 3
> :fmt 2^(3^2)
2 ^ 3 ^ 2
> :parens 1-2-3
(1 - 2) - 3
> :parens -2^2
-(2 ^ 2)
> :fmt f(x)=x*2
f(x) = x * 2
> :fmt 0.50 * 1/0
0.50 * 1 / 0
> :vars
(no variables)
```

`:simplify` and `:diff` work on the expression symbolically and, like `:fmt`, do not evaluate, define or record anything (variables you assigned are not substituted):

```repl
> :simplify 2*(3*x)+0
6 * x
> :diff x^3 + 2*x
3 * x ^ 2 + 2
> :diff sin(x)/x
(cos(x) * x - sin(x)) / x ^ 2
> :diff x^2*y wrt y
x ^ 2
> :diff x^x
x ^ x * (ln(x) + 1)
> :diff floor(x)
Error: Cannot differentiate floor(): supported functions are sin, cos, tan, asin, acos, atan, exp, ln, log10, log2, sqrt, abs
> :diff
Error: Usage: :diff <expression> [wrt <variable>]
```

`:table`, `:integrate` and `:solve` use floating point (also with `--exact`, where exact session variables are converted to numbers) and work on one free variable, inferred from the expression: session variables and functions count as known, so with `a = 3` the expression `a*x - 6` is a function of `x`. Bounds and the guess may be expressions. Like the other `:` commands they do not change the session:

```repl
> :table x^2 from 0 to 3
0 -> 0
1 -> 1
2 -> 4
3 -> 9
> :table 1/x from -1 to 1
-1 -> -1
0 -> Error: Division by zero
1 -> 1
> :integrate x^2 from 0 to 1
0.333333333333
> :solve x^2 - 2 between 0 and 2
1.41421356237
> :solve cos(x) = x near 1
0.739085133215
> a = 3
a = 3
> :solve a*x - 6 between 0 and 10
2
> f(x) = x^2
defined f(x)
> :integrate f(x) from 0 to 3
9
> :solve f(x) = 16 between 0 and 10
4
> :solve x^2 + 1 between 0 and 2
Error: f(0) and f(2) have the same sign, so [0, 2] does not bracket a root
> :table x from 0 to 1 step 0
Error: step must not be 0
```

`:quit` ends the session; anything after it is ignored:

```repl
> 1 + 1
2
> :quit
> 99
```

### Exact mode in the REPL

`node tools/r13-b/repl.mjs --exact` evaluates everything with exact fractions. Integers print as they are; any other result is followed by its decimal approximation (12 significant digits). Variables, `ans` and user functions all stay exact:

```console
$ printf '0.1 + 0.2\n1/3\n' | node tools/r13-b/repl.mjs --exact
3/10 ≈ 0.3
1/3 ≈ 0.333333333333
```

```repl --exact
> x = 1/3
x = 1/3 ≈ 0.333333333333
> x * 3
1
> 0.1 + 0.2
3/10 ≈ 0.3
> f(t) = t / 7
defined f(t)
> f(1) + f(6)
1
> 2 ^ 0.5
Error: Exponent 1/2 is not an integer (exact mode supports integer exponents only)
> sqrt(2)
Error: sqrt(2) is not a rational number
> sin(1)
Error: sin() is not available in exact mode
> pi
Error: pi is not available in exact mode (it is irrational)
> floor(7/2)
3
> :vars
ans = 3
x = 1/3 ≈ 0.333333333333
```

## stats.mjs

`mean`, `median`, `mode`, `variance`, `stddev`, `percentile`, `zScores` and the paired functions below take arrays of finite numbers; anything else (a non-array, an empty array, a non-number or non-finite element) throws a `TypeError`.

- `mode` returns an array of all most-frequent values, ascending.
- `variance` and `stddev` are population statistics by default; pass `{ sample: true }` for n − 1 (needs at least two values).
- `percentile(values, p)` interpolates linearly between ranks for `0 <= p <= 100` (so `percentile(v, 50)` equals `median(v)`); `p` outside that range is a `RangeError`.
- `covariance(xs, ys)` (population, or `{ sample: true }`), `correlation(xs, ys)` (Pearson, from -1 to 1) and `linearRegression(xs, ys)` take two arrays of the same length; a length mismatch is a `RangeError`. `linearRegression` returns `{ slope, intercept, r2 }` for the least-squares line `y = slope * x + intercept`; `r2` is the share of the variance of `ys` the line explains (`1` is a perfect fit).
- `zScores(values)` gives each value's distance from the mean in standard deviations (population statistics, or `{ sample: true }`).
- Results that do not exist are a `RangeError`: the correlation or z-scores of constant data, and a regression when all `xs` are equal.

```js
import { mean, median, mode, variance, stddev, percentile, covariance, correlation, linearRegression, zScores } from './stats.mjs'

mean([1, 2, 3, 4]) // => 2.5
median([3, 1, 2]) // => 2
median([4, 1, 3, 2]) // => 2.5
mode([1, 2, 2, 3]) // => [2]
mode([3, 1, 3, 1, 2]) // => [1, 3]
variance([2, 4, 4, 4, 5, 5, 7, 9]) // => 4
variance([1, 2, 3, 4], { sample: true }) // => 5 / 3
stddev([2, 4, 4, 4, 5, 5, 7, 9]) // => 2
percentile([1, 2, 3, 4], 25) // => 1.75
covariance([1, 2, 3, 4], [2, 4, 6, 9]) // => 2.875
correlation([1, 2, 3], [2, 4, 6]) // => 1
correlation([1, 2, 3], [6, 4, 2]) // => -1
linearRegression([1, 2, 3, 4], [3, 5, 7, 9]) // => { slope: 2, intercept: 1, r2: 1 }
zScores([2, 4, 4, 4, 5, 5, 7, 9]) // => [-1.5, -0.5, -0.5, -0.5, 0, 0, 1, 2]
correlation([1, 1, 1], [1, 2, 3]) // throws RangeError
linearRegression([2, 2], [1, 2]) // throws RangeError
covariance([1, 2], [1]) // throws RangeError
mean([]) // throws TypeError
percentile([1, 2], 101) // throws RangeError
```

## Running the tests

```sh
node --test tools/r13-b/*.test.mjs
```

Use the glob form: on Node 24, `node --test tools/r13-b` (a bare directory) fails with "Cannot find module". The REPL tests start `repl.mjs` in a child process and feed it through piped stdin.
