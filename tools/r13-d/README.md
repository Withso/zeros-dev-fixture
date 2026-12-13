# r13-d

Small dependency-free JavaScript (ES modules) utilities:

| File | What it is |
| --- | --- |
| `calc.mjs` | Expression calculator library and public entry point; re-exports the modules below |
| `lexer.mjs` | `tokenize`: source text to tokens |
| `parser.mjs` | `parse`: recursive-descent parser, source or tokens to AST |
| `evaluator.mjs` | `evaluate`, `isBuiltin`: AST evaluation, built-in functions, user-defined functions |
| `derivative.mjs` | `derivative`: symbolic differentiation of an AST or expression |
| `matrix.mjs` | Exact matrix algebra: determinant, inverse, rank, row reduction, linear systems |
| `latex.mjs` | `toLatex`: LaTeX output for an AST or expression |
| `taylor.mjs` | `taylor`: Taylor polynomials of expressions |
| `plot.mjs` | `plot`: draws an expression as an ASCII graph |
| `numeric.mjs` | `findRoot` and `integrate`: root finding and definite integrals of expressions |
| `format.mjs` | `format`: pretty-printer from AST (or source) back to text with minimal parentheses |
| `rational.mjs` | `Rational`: exact fractions with BigInt numerator and denominator, used by exact mode |
| `errors.mjs` | `CalcError`, shared by the three modules above |
| `repl.mjs` | Interactive REPL built on `calc.mjs` |
| `stats.mjs` | `mean`, `median`, `mode`, `variance`, `stddev`, `percentile` for arrays of numbers |

Run the tests from the repository root:

```sh
node --test tools/r13-d/*.test.mjs
```

(On current Node versions `node --test tools/r13-d` fails because the directory is treated as a file; use the glob.)

## Calculator grammar

```
stmt       := definition | expr
definition := identifier "(" [identifier ("," identifier)*] ")" "=" expr
expr       := term (("+" | "-") term)*
term       := unary (("*" | "/") unary)*
unary      := "-" unary | power
power      := primary ("^" unary)?
primary    := number | call | identifier | "(" expr ")"
call       := identifier "(" [expr ("," expr)*] ")"
```

Lexical rules:

- **Numbers**: `42`, `3.5`, `.25`, `7.`, and scientific notation such as `1e3`, `2.5E-2`, `1e+2`.
  Things like `1.2.3`, `3x` and `2e` are errors (there is no implicit multiplication).
- **Identifiers**: a letter or `_`, then letters, digits or `_`. Names are case-sensitive.
- **Operators**: `+ - * / ^`, plus `( ) , =`. Whitespace is ignored.

Precedence, from loosest to tightest: `+ -`, then `* /`, then unary `-`, then `^`.

- `+ - * /` are left-associative: `10-3-2` is 5.
- `^` is right-associative: `2^3^2` is `2^(3^2)`, which is 512.
- Unary minus binds looser than `^`, so `-2^2` is `-(2^2)`, which is -4. A unary minus is allowed in an exponent: `2^-2` is 0.25.

```js
calc("1+2*3")        // => 7
calc("10-3-2")       // => 5
calc("(1+2)*3")      // => 9
calc("2^3^2")        // => 512
calc("-2^2")         // => -4
calc("(-2)^2")       // => 4
calc("2^-2")         // => 0.25
calc("1e3 + .5")     // => 1000.5
calc("x*x + y", { x: 3, y: 1 })  // => 10
```

## Functions

### Built-in functions

| Function | Arguments | Result |
| --- | --- | --- |
| `sin(x)` | exactly 1 | sine of `x` (radians) |
| `cos(x)` | exactly 1 | cosine of `x` (radians) |
| `sqrt(x)` | exactly 1 | square root; a negative `x` is an error |
| `exp(x)` | exactly 1 | e to the power `x` |
| `ln(x)` | exactly 1 | natural logarithm; `x` must be positive |
| `abs(x)` | exactly 1 | absolute value |
| `sign(x)` | exactly 1 | -1, 0 or 1 |
| `floor(x)`, `ceil(x)` | exactly 1 | round down, round up |
| `round(x)` | exactly 1 | nearest integer, halves away from zero |
| `mod(a, b)` | exactly 2 | remainder with the sign of `b`; `b` must not be 0 |
| `gcd(a, b, ...)`, `lcm(a, b, ...)` | 2 or more | greatest common divisor, least common multiple of integers |
| `fact(n)` | exactly 1 | factorial of an integer from 0 to 5000 |
| `choose(n, k)` | exactly 2 | binomial coefficient (0 when `k` is outside 0 to `n`), `n` from 0 to 5000 |
| `min(a, ...)` | 1 or more | smallest argument |
| `max(a, ...)` | 1 or more | largest argument |

```js
calc("sin(0)")              // => 0
calc("cos(0)")              // => 1
calc("sqrt(16)")            // => 4
calc("exp(0)")              // => 1
calc("ln(1)")               // => 0
calc("abs(-7/2)")           // => 3.5
calc("floor(-2.5)")         // => -3
calc("ceil(-2.5)")          // => -2
calc("round(2.5)")          // => 3
calc("round(-2.5)")         // => -3
calc("mod(-1, 3)")          // => 2
calc("mod(5, -3)")          // => -1
calc("gcd(12, 18, 8)")      // => 2
calc("lcm(4, 6)")           // => 12
calc("fact(10)")            // => 3628800
calc("choose(52, 5)")       // => 2598960
calc("min(4, 9, -2, 7)")    // => -2
calc("max(1, 5, 2)")        // => 5
calc("sqrt(3^2 + 4^2)")     // => 5
calc("max(a*2, b+1)", { a: 4, b: 10 })  // => 11
```

`gcd`, `lcm`, `fact` and `choose` need integer arguments and throw a `CalcError` otherwise; `fact` and `lcm` also throw
when the result is too large for a double (`fact(171)`). In exact mode every function in the table except `sin`, `cos`,
`exp` and `ln` works and is exact: `fact(25)` is `15511210043330985984000000`, with no rounding, and `floor`, `ceil`,
`round` and `mod` accept fractions (`floor(-7/2)` is `-4`, `mod(-1/3, 1)` is `2/3`).

Built-in names cannot be redefined, but they can still be used as variable names (`max + 1` with `{ max: 4 }` is 5).

### User-defined functions

A definition has the form `name(param, ...) = expression`. It stores the function and
returns `undefined`; calling it works like a built-in. Functions are stored in the
`funcs` object passed as the third argument of `calc` (or inside a `Calculator`).

```js
const funcs = {};
calc("hyp(a, b) = sqrt(a^2 + b^2)", {}, funcs)  // => undefined
calc("hyp(3, 4)", {}, funcs)                    // => 5
calc("answer() = 6*7", {}, funcs)               // => undefined
calc("answer()", {}, funcs)                     // => 42
```

Rules:

- **Scope**: parameters shadow global variables; any other global variable is still visible inside the body.
- **Late binding**: functions are looked up when called, so a function may use another one defined later.
- **Namespaces**: a variable and a function may share a name.
- **Recursion**: there are no conditionals, so recursion never terminates; calls nested more than 100 deep throw a `CalcError`.

```js
const funcs = {};
calc("scale(x) = x*k", {}, funcs);
calc("scale(3)", { k: 5 }, funcs)   // => 15
calc("scale(3)", { k: 7 }, funcs)   // => 21
calc("f(x) = x + 1", {}, funcs);
calc("f(10)", { x: 100 }, funcs)    // => 11
calc("early(x) = late(x) + 1", {}, funcs);
calc("late(x) = x*10", {}, funcs);
calc("early(2)", {}, funcs)         // => 21
```

## Errors

Problems with an expression throw a `CalcError` (a subclass of `Error`). Its `pos`
property is the character position when one applies, and the message ends with
`at position N`. Passing the wrong kind of argument to a function of the library
(for example a non-string source) throws a `TypeError`.

```js
calc("1/0")                // throws /Division by zero/
calc("x")                  // throws /Undefined variable "x"/
calc("g(1)")               // throws /Undefined function "g"/
calc("sqrt(-1)")           // throws /sqrt of a negative number/
calc("sin(1, 2)")          // throws /sin expects 1 argument but got 2/
calc("max()")              // throws /max expects at least 1 argument but got 0/
calc("2 +")                // throws /Unexpected end of input at position 3/
calc("(1")                 // throws /Expected "\)" but found end of input at position 2/
calc("1 $ 2")              // throws /Unexpected character "\$" at position 2/
calc("2e")                 // throws /Malformed number/
calc("f(x, x) = 1")        // throws /Duplicate parameter "x"/
calc("sin(x) = 1")         // throws /Cannot redefine built-in function "sin"/
calc(42)                   // throws TypeError
```

## Library API

`calc.mjs` exports:

- `tokenize(src)`: array of tokens `{ type, value, pos }`, ending with an `end` token. Types: `num`, `ident`, `op`, `lparen`, `rparen`, `comma`, `assign`, `end`. Number tokens also carry `text`, the literal as written.
- `parse(srcOrTokens)`: AST node. Kinds: `num`, `var`, `neg`, `bin`, `call`, and `def` (a whole-statement definition).
- `evaluate(ast, vars = {}, funcs = {}, { exact = false } = {})`: number (a `Rational` in exact mode), or `undefined` for a definition.
- `calc(src, vars = {}, funcs = {}, { exact = false } = {})`: parses and evaluates in one step.
- `Calculator`: keeps `vars` and `funcs` between `run(src)` calls; `new Calculator({ exact: true })` runs in exact mode.
- `format(astOrSource, { spaces = true } = {})`: source text with the fewest parentheses (see below).
- `derivative(astOrSource, variable = "x")`: the symbolic derivative as an AST (see below).
- `findRoot(astOrSource, options)` and `integrate(astOrSource, variable, a, b, options)`: numeric root finding and integration (see below).
- `plot(astOrSource, options)`: an ASCII graph as a string (see below).
- `taylor(astOrSource, options)`: a Taylor polynomial as an AST (see below).
- `toLatex(astOrSource, { wrap })`: LaTeX math for an expression (see below).
- `matrix`: a namespace of exact matrix functions (see below).
- `convert(value, from, to, { exact })` and `units`: unit conversion (see below).
- `toBase(value, base, options)`, `fromBase(text, base, options)`, `convertBase(text, from, to)` and `bases`: number bases 2 to 36 (see below).
- `numtheory`: primes, factoring and modular arithmetic on BigInt (see below).
- `Polynomial`: exact polynomial algebra with rational coefficients (see below).
- `Complex`: exact complex numbers (see below).
- `continued`: continued fractions, best rational approximations and Pell's equation (see below).
- `Rational`, `CalcError`, and `isBuiltin(name)`.

```js
tokenize("2*x").map((t) => t.type)  // => ["num", "op", "ident", "end"]
parse("1+2")  // => { type: "bin", op: "+", left: { type: "num", value: 1 }, right: { type: "num", value: 2 } }
parse("f(x) = x*2").type            // => "def"
evaluate(parse("x+1"), { x: 2 })    // => 3
isBuiltin("max")                    // => true
isBuiltin("f")                      // => false

const c = new Calculator({ vars: { k: 2 } });
c.run("scale(x) = x*k")             // => undefined
c.run("scale(21)")                  // => 42
```

## Matrices

`matrix.mjs` (also available as the `matrix` namespace exported by `calc.mjs`) does exact linear algebra over
`Rational` numbers, so nothing is rounded and "is this zero?" is never a tolerance question. A matrix is an array of
equal-length arrays whose entries are numbers, BigInts or `Rational`s; results are fresh arrays of `Rational`s and inputs
are never modified. A number with decimals is read through its decimal form, so `0.5` is `1/2` and `0.1` is `1/10`.

| Function | Result |
| --- | --- |
| `toMatrix(rows)` | validated copy as Rationals |
| `identity(n)`, `transpose(a)` | the identity matrix, the transpose |
| `add(a, b)`, `subtract(a, b)`, `scale(a, k)`, `multiply(a, b)` | the usual operations |
| `determinant(a)`, `inverse(a)` | for square matrices |
| `rank(a)`, `rref(a)` | rank; `{ matrix, pivots }` for the reduced row echelon form |
| `solveLinear(a, b)` | the unique solution of `a x = b` as a list (`b` is a list or a one-column matrix) |
| `formatMatrix(m)`, `formatVector(v)` | `"[[1, 2], [3, 4]]"` and `"[1, 3]"` |
| `parseBrackets(text)` | splits `"[[1, 2], [3, max(4, 5)]] [6]"` into nested arrays of entry strings |

```js
const show = (m) => matrix.formatMatrix(matrix.toMatrix(m));
matrix.determinant([[1, 2], [3, 4]]).toString()                     // => "-2"
matrix.determinant([[6, 1, 1], [4, -2, 5], [2, 8, 7]]).toString()   // => "-306"
show(matrix.inverse([[1, 2], [3, 4]]))                              // => "[[-2, 1], [3/2, -1/2]]"
show(matrix.multiply([[1, 2, 3], [4, 5, 6]], [[7, 8], [9, 10], [11, 12]]))   // => "[[58, 64], [139, 154]]"
show(matrix.transpose([[1, 2, 3], [4, 5, 6]]))                     // => "[[1, 4], [2, 5], [3, 6]]"
show(matrix.scale([[1, 2], [3, 4]], new Rational(1n, 2n)))          // => "[[1/2, 1], [3/2, 2]]"
matrix.rank([[1, 2, 3], [4, 5, 6], [7, 8, 9]])                      // => 2
show(matrix.rref([[1, 2, 3], [4, 5, 6]]).matrix)                    // => "[[1, 0, -1], [0, 1, 2]]"
matrix.rref([[1, 2, 3], [4, 5, 6]]).pivots                          // => [0, 1]
matrix.formatVector(matrix.solveLinear([[2, 1], [1, 3]], [5, 10]))  // => "[1, 3]"
matrix.formatVector(matrix.solveLinear([[2, 1, -1], [-3, -1, 2], [-2, 1, 2]], [8, -11, -3]))   // => "[2, 3, -1]"
matrix.parseBrackets("[[1, 2], [3, max(4, 5)]] [6]")                // => [[["1", "2"], ["3", "max(4, 5)"]], ["6"]]
```

Exactness is what makes results such as the Hilbert matrix come out right: its 5x5 determinant is exactly
`1/266716800000`, and the inverse of the 4x4 one has the well-known integer entries.

```js
const hilbert = (n) => Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => new Rational(1n, BigInt(i + j + 1))));
matrix.determinant(hilbert(5)).toString()                           // => "1/266716800000"
matrix.formatMatrix(matrix.inverse(hilbert(4)))                     // => "[[16, -120, 240, -140], [-120, 1200, -2700, 1680], [240, -2700, 6480, -4200], [-140, 1680, -4200, 2800]]"
```

Mathematical failures throw a `RangeError` (a singular matrix, a size mismatch, a system without a unique
solution); input that is not a matrix throws a `TypeError`; `parseBrackets` throws a `SyntaxError`.

```js
matrix.inverse([[1, 2], [2, 4]])                  // throws /Matrix is singular/
matrix.determinant([[1, 2, 3], [4, 5, 6]])        // throws /must be square/
matrix.multiply([[1, 2]], [[1, 2]])               // throws /Cannot multiply a 1x2 and a 1x2 matrix/
matrix.solveLinear([[1, 2], [2, 4]], [3, 6])      // throws /no unique solution/
matrix.toMatrix([[1], [1, 2]])                    // throws TypeError
matrix.parseBrackets("[1, 2")                     // throws SyntaxError
```

In the REPL the entries are calculator expressions, always evaluated exactly (even without `--exact`), so they can use
fractions, variables and functions:

```repl
> :det [[1, 2], [3, 4]]
-2
> :inv [[1, 2], [3, 4]]
[[-2, 1], [3/2, -1/2]]
> :det [[1/2, 1/3], [1/4, 1/5]]
1/60
> :linsolve [[2, 1], [1, 3]] [5, 10]
[1, 3]
> :set k 2
k = 2
> :det [[k, 0], [0, sqrt(4)]]
4
> :mul [[1, 2], [3, 4]] [[0, 1], [1, 0]]
[[2, 1], [4, 3]]
> :inv [[1, 2], [2, 4]]
error: Matrix is singular
> :det [[sin(1)]]
error: sin is not available in exact mode
```

## Units

`units.mjs` converts between units. Every unit is stored as an exact fraction of a base unit (metre, kilogram, second,
kelvin, bit), so `convert` does its arithmetic on fractions and rounds to a double only at the end.

`convert(value, from, to, { exact = false } = {})` takes a number, BigInt or `Rational` and two unit expressions, and
returns a number (a `Rational` with `{ exact: true }`).

```js
convert(5, "km", "mi")              // => 3.1068559611866697
convert(0.1, "m", "cm")             // => 10
convert(1, "ft", "in")              // => 12
convert(1, "kWh", "J")              // => 3600000
convert(2, "h", "min")              // => 120
convert(1, "gal", "L")              // => 3.785411784
convert(100, "degC", "degF")        // => 212
convert(-40, "degF", "degC")        // => -40
convert(1, "GiB", "MB")             // => 1073.741824
String(convert(5, "km", "mi", { exact: true }))  // => "78125/25146"
```

Unit expressions combine units with `*`, `/`, `^` (integer powers, `m^-1` or `m²`) and parentheses. `/` binds left to
right, so `kg/m/s` is `kg/(m*s)`. A bare `1` is allowed for reciprocals (`1/s`).

```js
convert(100, "km/h", "m/s")         // => 27.77777777777778
convert(1, "m²", "cm^2")            // => 10000
convert(1, "N", "kg*m/s^2")         // => 1
convert(1, "J/(kg*K)", "m^2/(s^2*K)")  // => 1
convert(1, "1/s", "Hz")             // => 1
```

Known units, by kind:

| Kind | Units (long names such as `meters` or `feet` also work) |
| --- | --- |
| length | `m`, `in`, `ft`, `yd`, `mi`, `nmi` |
| mass | `g`, `lb`, `oz`, `t` |
| time | `s`, `min`, `h`, `d`, `wk`; frequency `Hz` |
| temperature | `K`, `degC` (or `°C`), `degF` (or `°F`) |
| area, volume | `ha`, `acre`; `L`, `gal`, `qt`, `pt`, `cup`, `floz`, `tbsp`, `tsp` |
| speed | `kn`, `mph` |
| force, energy, power | `N`, `lbf`; `J`, `cal`, `Wh`, `BTU`; `W`, `hp` |
| pressure | `Pa`, `bar`, `atm`, `psi`, `mmHg` |
| data | `bit`, `B` |

- Metric prefixes (`T G M k h d c m u µ n p`, or `kilo`, `milli`, ...) attach to `m g s Hz K L N J cal Wh W Pa bar bit B`,
  so `km`, `mg`, `ms`, `kPa` and `kilometers` work. `bit` and `B` also take the binary prefixes `Ki Mi Gi Ti` (`GiB`).
  An exact spelling always wins over a prefix, so `min` is the minute and `mi` the mile. `kft` and `kmin` are unknown.
- `degC` and `degF` have an offset, so they can only be used on their own: `degC*m` and `degC^2` throw. `K` combines freely.
- Units of different dimensions cannot be converted. Every problem is a `CalcError`.

```js
convert(1, "m", "kg")               // throws /length and mass differ/
convert(1, "furlong", "m")          // throws /Unknown unit "furlong"/
convert(1, "degC*m", "K")           // throws /can only be used on its own/
convert(1, "m", "s^")               // throws /Expected an integer exponent/
```

`units` also has `parseUnit(text)` (an object with `dimension`, an exponent vector over length, mass, time, temperature and
data, an exact `factor` and `offset`), `dimensionName(dimension)` and `listUnits()`.

```js
units.parseUnit("km/h").dimension           // => [1, 0, -1, 0, 0]
String(units.parseUnit("in").factor)        // => "127/5000"
units.dimensionName(units.parseUnit("N").dimension)  // => "force"
units.listUnits()[0]                        // => { group: "length", units: ["m", "in", "ft", "yd", "mi", "nmi"] }
```

## Number bases

`bases.mjs` writes and reads numbers in any base from 2 to 36 (digits above 9 are the letters `a` to `z`). It works on BigInt
and `Rational`, so integers of any size and fractions such as 1/7 expand exactly.

`toBase(value, base = 10, { prefix, group, maxDigits })` takes a number, BigInt or `Rational`:

```js
toBase(255, 16)                         // => "ff"
toBase(255, 2)                          // => "11111111"
toBase(-255, 16)                        // => "-ff"
toBase(2n ** 100n, 16)                  // => "10000000000000000000000000"
toBase(2.5, 2)                          // => "10.1"
toBase(255, 16, { prefix: true })       // => "0xff"
toBase(255, 2, { group: 4 })            // => "1111_1111"
```

A fraction whose expansion never ends shows the repeating block in parentheses. A `Number` is read as its shortest decimal,
so `0.1` is the fraction 1/10, which repeats in base 2. `maxDigits` (default 64) bounds the fraction digits; a longer
expansion is cut and ends in `...`.

```js
toBase(new Rational(1n, 3n))            // => "0.(3)"
toBase(new Rational(1n, 6n))            // => "0.1(6)"
toBase(new Rational(1n, 7n))            // => "0.(142857)"
toBase(new Rational(1n, 3n), 2)         // => "0.(01)"
toBase(0.1, 2)                          // => "0.0(0011)"
toBase(new Rational(1n, 1013n), 10, { maxDigits: 8 })  // => "0.00098716..."
```

`fromBase(text, base = 10, { exact })` reads the same notation back, plus an optional sign, the matching `0b`, `0o` or `0x`
prefix, and `_` between digits. It returns a number, or a `Rational` with `{ exact: true }`. `convertBase(text, from, to)`
goes from one base to another without rounding.

```js
fromBase("ff", 16)                      // => 255
fromBase("-0x1F", 16)                   // => -31
fromBase("1111_1111", 2)                // => 255
fromBase("10.1", 2)                     // => 2.5
String(fromBase("0.(3)", 10, { exact: true }))   // => "1/3"
String(fromBase("0.(01)", 2, { exact: true }))   // => "1/3"
convertBase("ff", 16, 2)                // => "11111111"
convertBase("0.1", 3, 10)               // => "0.(3)"
```

Problems are a `CalcError`: a base outside 2 to 36 or a digit that does not fit the base. `0.(9)` is exactly 1.

```js
toBase(5, 37)                           // throws /Base must be an integer from 2 to 36/
fromBase("12", 2)                       // throws /Invalid digit "2" for base 2/
fromBase("1__0", 10)                    // throws /Misplaced "_"/
fromBase("0.()", 10)                    // throws /Empty repeating block/
```

`bases.expansion(value, base, { maxDigits })` returns the pieces `{ negative, integer, prefix, repeat, truncated }`.

```js
bases.expansion(new Rational(1n, 6n))   // => { negative: false, integer: "0", prefix: "1", repeat: "6", truncated: false }
```

## Number theory

`numtheory.mjs` (exported as `numtheory`) works on whole numbers of any size. Every function takes a number, BigInt or
whole `Rational` and returns BigInts, so nothing is rounded. A fraction or a non-number is rejected: a `CalcError`, or a
`TypeError` for a wrong type.

Primes: `isPrime(n)`, `nextPrime(n)`, `previousPrime(n)`, `primesBetween(a, b)`, `primesUpTo(n)`.

```js
numtheory.isPrime(97)                          // => true
numtheory.isPrime(2n ** 61n - 1n)              // => true
numtheory.isPrime(2n ** 67n - 1n)              // => false
numtheory.isPrime(561)                         // => false
numtheory.nextPrime(100)                       // => 101n
numtheory.previousPrime(100)                   // => 97n
numtheory.primesBetween(10, 30)                // => [11n, 13n, 17n, 19n, 23n, 29n]
numtheory.primesUpTo(20).length                // => 8
```

`isPrime` is the Miller-Rabin test with the first 13 prime bases, which is a proof for every number below
3.3 * 10^24; above that it adds 7 more bases. `primesBetween` sieves a window of at most 10^7 numbers ending at or below 10^12;
`previousPrime` throws below 3.

`factorize(n)` returns `[{ prime, exponent }]` in increasing order (`prime` is a BigInt, `exponent` a number; `[]` for 1).
It divides out small primes and then splits the rest with Pollard's rho, so a product of two 9-digit primes takes a moment.
`formatFactors` writes the result as text, and `totient(n)` and `divisors(n)` build on it.

```js
numtheory.factorize(360)                       // => [{ prime: 2n, exponent: 3 }, { prime: 3n, exponent: 2 }, { prime: 5n, exponent: 1 }]
numtheory.formatFactors(numtheory.factorize(600851475143))  // => "71 * 839 * 1471 * 6857"
numtheory.formatFactors(numtheory.factorize(2n ** 67n - 1n))  // => "193707721 * 761838257287"
numtheory.formatFactors(numtheory.factorize(1000003n ** 3n))  // => "1000003^3"
numtheory.totient(36)                          // => 12n
numtheory.divisors(12)                         // => [1n, 2n, 3n, 4n, 6n, 12n]
```

Modular arithmetic: `modPow(base, exponent, m)` (a negative exponent uses the inverse), `modInverse(a, m)`,
`extendedGcd(a, b)` (`{ gcd, x, y }` with `a*x + b*y = gcd`) and `crt(remainders, moduli)`, the Chinese remainder theorem,
which also handles moduli that share factors. Results are in `[0, m)`.

```js
numtheory.modPow(4, 13, 497)                   // => 445n
numtheory.modPow(2, -1, 7)                     // => 4n
numtheory.modInverse(3, 11)                    // => 4n
numtheory.extendedGcd(240, 46)                 // => { gcd: 2n, x: -9n, y: 47n }
numtheory.crt([2, 3, 2], [3, 5, 7])            // => { remainder: 23n, modulus: 105n }
numtheory.crt([1, 3], [4, 6])                  // => { remainder: 9n, modulus: 12n }
```

```js
numtheory.isPrime(7.5)                         // throws /n must be an integer but got 7.5/
numtheory.factorize(0)                         // throws /factorize expects a positive integer but got 0/
numtheory.modInverse(2, 4)                     // throws /2 has no inverse modulo 4/
numtheory.crt([1, 2], [4, 6])                  // throws /No solution/
numtheory.primesUpTo(10n ** 13n)               // throws /above 1000000000000/
```

## Polynomials

`Polynomial` (from `polynomial.mjs`) holds a polynomial in one variable with exact `Rational` coefficients. It is immutable.
`Polynomial.parse(source, variable = "x")` reads calculator syntax (numbers, the variable, `+ - *`, unary minus, division by a
non-zero constant and whole-number powers) and expands it; `new Polynomial([c0, c1, ...])` takes the coefficients from the
constant term up. `toString(variable)` writes it back in calculator syntax, highest power first, so the text can be fed to
`calc`. The zero polynomial has degree `-Infinity`.

```js
Polynomial.parse("(x + 1)^3").toString()           // => "x^3 + 3*x^2 + 3*x + 1"
Polynomial.parse("(x - 1)*(x + 2)^2").toString()   // => "x^3 + 3*x^2 - 4"
Polynomial.parse("x/2 + 0.1").toString()           // => "1/2*x + 1/10"
Polynomial.parse("t^2 - 1", "t").toString("t")     // => "t^2 - 1"
new Polynomial([1, 0, 2]).toString()               // => "2*x^2 + 1"
Polynomial.parse("x - x").degree                   // => -Infinity
Polynomial.parse("x^4 - 1").degree                 // => 4
```

Arithmetic: `add`, `sub`, `mul`, `neg`, `scale(c)`, `pow(n)`, `compose(q)` (this after substituting `q`), `derivative()`,
`integral()` (constant term 0), `evaluate(x)` (an exact `Rational`) and `equals(q)`. `divmod(d)` is long division and
`gcd(q)` returns the monic greatest common divisor.

```js
const p = Polynomial.parse("x^3 - 1");
p.divmod(Polynomial.parse("x - 1")).quotient.toString()    // => "x^2 + x + 1"
p.divmod(Polynomial.parse("x^2 + 1")).remainder.toString() // => "-x - 1"
p.gcd(Polynomial.parse("x^2 - 1")).toString()              // => "x - 1"
p.compose(Polynomial.parse("x + 1")).toString()            // => "x^3 + 3*x^2 + 3*x"
p.derivative().toString()                                  // => "3*x^2"
p.integral().toString()                                    // => "1/4*x^4 - x"
String(p.evaluate(2))                                      // => "7"
String(Polynomial.parse("x^2").evaluate(new Rational(1n, 3n)))  // => "1/9"
```

Roots:

- `rationalRoots()` lists the rational roots exactly, with multiplicities, by the rational root theorem (it throws when the
  coefficients have too many divisors to search).
- `realRoots()` returns every distinct real root as a number, in increasing order. The roots of the derivative separate those
  of the polynomial, and each gap is bisected on exact integers to about 24 digits, so it is fast and never misses a sign change.
  Two roots closer together than about 24 digits can be missed.
- `roots()` combines the two: `[{ value, exact, multiplicity }]`, where rational roots are exact `Rational`s and the others are
  numbers with their multiplicity, found with `squareFreeDecomposition()`. `squareFree()` removes repeated roots.

```js
const q = Polynomial.parse("(x - 1)*(x + 2)^2");
q.rationalRoots().map((r) => `${r.root} x${r.multiplicity}`)   // => ["-2 x2", "1 x1"]
Polynomial.parse("x^2 - 2").realRoots().map((x) => x.toFixed(6))  // => ["-1.414214", "1.414214"]
Polynomial.parse("x^3 - x").realRoots()                        // => [-1, 0, 1]
Polynomial.parse("x^2 + 1").realRoots()                        // => []
Polynomial.parse("(x^2 - 2)^2*(2*x + 1)").roots().map((r) => [r.exact, r.multiplicity])  // => [[false, 2], [true, 1], [false, 2]]
Polynomial.parse("(x - 1)^3*(x + 2)").squareFree().toString()  // => "x^2 + x - 2"
```

Anything that is not a polynomial is a `CalcError`: another variable, a function call, division by the variable, a negative or
fractional power, or a degree above 2000.

```js
Polynomial.parse("y + 1")             // throws /Expected a polynomial in x but found "y"/
Polynomial.parse("sin(x)")            // throws /call to "sin" is not allowed/
Polynomial.parse("1/x")               // throws /Cannot divide by an expression containing the variable/
Polynomial.parse("x^-1")              // throws /non-negative whole numbers/
Polynomial.parse("x").divmod(new Polynomial())  // throws /Division by zero/
```

## Complex numbers

`Complex` (from `complex.mjs`) is an immutable complex number whose real and imaginary parts are exact `Rational`s, so
`(1 + 2i)*(3 - i)` is exactly `5 + 5i`. `new Complex(re, im)` takes numbers, BigInts or Rationals;
`Complex.parse(source, vars = {})` evaluates an expression in calculator syntax where `i` is the imaginary unit and a number
glued to `i` means a product (`3i` is `(3*i)`, so `3i^2` is `-9`). Variables may be numbers, BigInts, Rationals or `Complex`
values. `toString()` writes `3 + 4i`, `-i`, `1/2 - 3/4*i` and parses back to the same value.

```js
Complex.parse("(1 + 2i)*(3 - i)").toString()       // => "5 + 5i"
Complex.parse("1/(1 + i)").toString()              // => "1/2 - 1/2*i"
Complex.parse("(1 + i)^8").toString()              // => "16"
Complex.parse("i^3").toString()                    // => "-i"
Complex.parse("0.1 + 0.2i").toString()             // => "1/10 + 1/5*i"
Complex.parse("a + b*i", { a: 1, b: 2 }).toString()  // => "1 + 2i"
new Complex(3, -4).toString()                      // => "3 - 4i"
new Complex(0, 1).pow(2).toString()                // => "-1"
```

Methods: `add`, `sub`, `mul`, `div`, `neg`, `conj`, `inverse`, `pow(n)` (a whole number from -1000 to 1000), `equals`, `isZero`
and `isReal`. `norm()` is the exact `|z|^2`. `abs()`, `arg()` (in (-pi, pi]) and `polar()` give numbers, and `toNumbers()`
returns `{ re, im }` as doubles. `sqrt()` is the principal root and stays exact when it can; otherwise it throws.

```js
const z = new Complex(3, 4);
String(z.norm())                                   // => "25"
z.abs()                                            // => 5
z.sqrt().toString()                                // => "2 + i"
z.conj().toString()                                // => "3 - 4i"
z.div(new Complex(1, 1)).toString()                // => "7/2 + 1/2*i"
Complex.parse("-4").sqrt().toString()              // => "2i"
Math.round(new Complex(0, 2).arg() * 1000)         // => 1571
new Complex(3, 4).polar().r                        // => 5
```

Expressions can call `re`, `im`, `conj`, `norm`, `abs` and `sqrt`. `abs` and `sqrt` are only allowed when the answer is exact
(`abs(3 + 4i)` is `5`, `abs(1 + i)` is an error because it is irrational; use `norm`, or the `abs()` method for a number). Exponents
must be real whole numbers. Anything else is a `CalcError`.

```js
Complex.parse("abs(3 + 4i)").toString()            // => "5"
Complex.parse("sqrt(-3 - 4i)").toString()          // => "1 - 2i"
Complex.parse("norm((3 + 4i)*(5 - 12i))").toString()  // => "4225"
Complex.parse("abs(1 + i)")           // throws /irrational/
Complex.parse("sqrt(2)")              // throws /The square root of 2 is not exact/
Complex.parse("(1 + i)^i")            // throws /An exponent must be real/
Complex.parse("1/(1 - 1)")            // throws /Division by zero/
Complex.parse("y")                    // throws /Unknown variable "y"/
```

## Continued fractions

`continued.mjs` (exported as `continued`) expands numbers as continued fractions `[a0; a1, a2, ...]`, which is also how the best
rational approximations are found. It is exact BigInt arithmetic; terms are BigInts. A `Number` is read as its shortest
decimal, like `Rational.from`, so `0.1` is the fraction 1/10 (use a `Rational` for exact control).

```js
const { continuedFraction, fromContinuedFraction, convergents, formatContinuedFraction } = continued;
formatContinuedFraction(continuedFraction(new Rational(355n, 113n)))   // => "[3; 7, 16]"
formatContinuedFraction(continuedFraction(new Rational(-7n, 3n)))      // => "[-3; 1, 2]"
formatContinuedFraction(continuedFraction(0.1))                        // => "[0; 10]"
formatContinuedFraction(continuedFraction(3.14159))                    // => "[3; 7, 15, 1, 25, 1, 7, 4]"
String(fromContinuedFraction([3, 7, 16]))                              // => "355/113"
convergents(new Rational(415n, 93n)).join(" ")                         // => "4 9/2 58/13 415/93"
convergents(Math.PI, { count: 5 }).join(" ")                           // => "3 22/7 333/106 355/113 103993/33102"
```

The expansion is canonical (the last term is above 1), and the first term is the floor, so a negative number has a negative first
term and positive others. `continuedFraction(value, { maxTerms })` throws when the expansion is longer than `maxTerms`
(default 1000); with `truncate: true` it stops after `maxTerms` terms instead. `convergents(valueOrTerms, { count })` returns
the successive convergents `h/k`, each closer to the value than the last and alternating below and above it.

`bestApproximation(value, maxDenominator)` returns the fraction nearest to `value` whose denominator is at most
`maxDenominator`, including the semiconvergents between convergents; an exact tie goes to the convergent.

```js
String(continued.bestApproximation(Math.PI, 1000))                     // => "355/113"
String(continued.bestApproximation(Math.PI, 10))                       // => "22/7"
String(continued.bestApproximation(Math.PI, 6))                        // => "19/6"
String(continued.bestApproximation(-Math.PI, 100))                     // => "-311/99"
String(continued.bestApproximation(0.3333, 10))                        // => "1/3"
```

Square roots of non-squares have periodic expansions. `sqrtContinuedFraction(n)` returns `{ a0, period }`, and `pell(n)` uses
the period to find the smallest positive solution of Pell's equation `x^2 - n*y^2 = 1` (a perfect square has none).
`eContinuedFraction(count)` gives the first terms of `e`. `parseContinuedFraction("[3; 7, 15, 1]")` reads the bracket notation.

```js
continued.formatContinuedFraction(continued.sqrtContinuedFraction(14))   // => "[3; (1, 2, 1, 6)]"
continued.formatContinuedFraction(continued.sqrtContinuedFraction(2))    // => "[1; (2)]"
continued.pell(13)                                                       // => { x: 649n, y: 180n }
continued.pell(61)                                                       // => { x: 1766319049n, y: 226153980n }
continued.formatContinuedFraction(continued.eContinuedFraction(9))       // => "[2; 1, 2, 1, 1, 4, 1, 1, 6]"
continued.parseContinuedFraction("[3; 7, 15, 1]")                        // => [3n, 7n, 15n, 1n]
```

Problems are a `CalcError`: a term below 1 (after the first), a non-integer, an empty list, a denominator bound below 1, or a
perfect square for `pell`.

```js
continued.fromContinuedFraction([1, 0])    // throws /Term 1 must be at least 1 but got 0/
continued.pell(4)                          // throws /perfect square/
continued.bestApproximation(1.5, 0)        // throws /at least 1/
continued.parseContinuedFraction("[1; x]") // throws /Invalid term "x"/
```

## LaTeX output

`toLatex(expr)` turns an expression (source text or AST) into LaTeX math.

- `a/b` becomes `\frac{a}{b}`, powers use braces (`x^{2}`, `2^{3^{2}}`), `sqrt(x)` becomes `\sqrt{x}` and `exp(x)` becomes `e^{x}`.
- `sin`, `cos`, `ln`, `min`, `max` and `gcd` become `\sin`, `\cos`, `\ln`, `\min`, `\max` and `\gcd`, followed by `\left(...\right)`;
  `round`, `sign`, `mod` and `lcm` use `\operatorname{...}`.
- `abs(x)` becomes `\left|x\right|`, `floor` and `ceil` become `\lfloor ... \rfloor` and `\lceil ... \rceil`, `fact(n)` becomes `n!`
  and `choose(n, k)` becomes `\binom{n}{k}`.
- Greek names (`pi`, `alpha`, `Gamma`, ...) become Greek letters; `x_1` becomes `x_{1}`; longer names use `\mathrm{...}`.
- A product is written without a sign when that is unambiguous (`2x`, `x y`) and with `\cdot` when the right factor starts
  with a digit (`2 \cdot 3`, `x \cdot 2`).
- Parentheses appear only where the tree needs them, so the result depends on the structure and not on how the source
  was written. Numbers in scientific notation become `1 \times 10^{21}`; the output never contains a raw `*`, `/` or `^`.

```js
toLatex("a+b-c")                              // => "a + b - c"
toLatex("a-(b-c)")                            // => "a - \\left(b - c\\right)"
toLatex("2*x")                                // => "2x"
toLatex("x*2")                                // => "x \\cdot 2"
toLatex("(a+b)*c")                            // => "\\left(a + b\\right) c"
toLatex("1/(x+1)")                            // => "\\frac{1}{x + 1}"
toLatex("2^3^2")                              // => "2^{3^{2}}"
toLatex("(2^3)^2")                            // => "\\left(2^{3}\\right)^{2}"
toLatex("-(a+b)")                             // => "-\\left(a + b\\right)"
toLatex("sqrt(x+1)")                          // => "\\sqrt{x + 1}"
toLatex("abs(x - 1)")                         // => "\\left|x - 1\\right|"
toLatex("choose(n, k)")                       // => "\\binom{n}{k}"
toLatex("fact(n)/(fact(k)*fact(n-k))")        // => "\\frac{n!}{k! \\left(n - k\\right)!}"
toLatex("exp(-x)")                            // => "e^{-x}"
toLatex("2*pi*r")                             // => "2\\pi r"
toLatex("area(r) = pi*r^2")                   // => "\\mathrm{area}\\left(r\\right) = \\pi r^{2}"
toLatex("(-b + sqrt(b^2 - 4*a*c))/(2*a)")     // => "\\frac{-b + \\sqrt{b^{2} - 4a c}}{2a}"
toLatex(taylor("sin(x)", { order: 5 }))       // => "x - \\frac{x^{3}}{6} + \\frac{x^{5}}{120}"
toLatex("x+1", { wrap: "inline" })            // => "$x + 1$"
toLatex("x+1", { wrap: "display" })           // => "\\[ x + 1 \\]"
toLatex(parse("1e3", { exact: true }))        // => "1 \\times 10^{3}"
```

`wrap` is `"inline"` (`$...$`) or `"display"` (`\[ ... \]`); any other value throws a `TypeError`, as does an invalid AST.
In an AST parsed with `{ exact: true }` numbers keep their written form (`0.10`, `1e3`). In the REPL, `:latex EXPR`
prints the LaTeX without evaluating the expression:

```repl
> :latex (-b + sqrt(b^2 - 4*a*c))/(2*a)
\frac{-b + \sqrt{b^{2} - 4a c}}{2a}
> :latex f(x) = x^2/2
f\left(x\right) = \frac{x^{2}}{2}
> :latex pi*r^2
\pi r^{2}
```

## Taylor series

`taylor(expr, options)` returns the Taylor polynomial around a point as an AST (use `format` for text). The
k-th coefficient is `f^(k)(point) / k!`, found by differentiating symbolically and evaluating at the point.
Evaluation is exact when the expression allows it; otherwise it is done in floating point and every value that
is a simple fraction is recognized as one (with `Rational.approximate`), so `sin(x)` gives `x^3/6` rather than
`0.1666...`. Other values print as decimals rounded to 12 significant digits, and floating-point values below
1e-12 count as zero.

```js
const t = (src, options) => format(taylor(src, options));
t("sin(x)", { order: 7 })                    // => "x - x^3/6 + x^5/120 - x^7/5040"
t("cos(x)", { order: 4 })                    // => "1 - x^2/2 + x^4/24"
t("exp(x)", { order: 4 })                    // => "1 + x + x^2/2 + x^3/6 + x^4/24"
t("ln(1+x)", { order: 4 })                   // => "x - x^2/2 + x^3/3 - x^4/4"
t("sqrt(1+x)", { order: 3 })                 // => "1 + x/2 - x^2/8 + x^3/16"
t("1/(1-x)", { order: 4 })                   // => "1 + x + x^2 + x^3 + x^4"
t("1/x", { point: 2, order: 3 })             // => "1/2 - (x - 2)/4 + (x - 2)^2/8 - (x - 2)^3/16"
t("x^2", { point: -1, order: 2 })            // => "1 - 2*(x + 1) + (x + 1)^2"
t("exp(x)", { point: 1, order: 1 })          // => "2.71828182846 + 2.71828182846*(x - 1)"
t("x^3 - 2*x + 5", { order: 20 })            // => "5 - 2*x + x^3"
t("a*x^2", { order: 2, vars: { a: 3 } })     // => "3*x^2"
calc(t("sin(x)", { order: 9 }), { x: 0.7 }).toFixed(7)   // => "0.6442177"
```

Options: `variable` (default `"x"`), `point` (0), `order` (5, from 0 to 20), `vars` and `funcs`. Terms with a zero
coefficient are left out, and a polynomial stops at its own degree. Expressions that cannot be differentiated
(`min`, `max`, user-defined functions) or are not defined at the point (`ln(x)` at 0, `1/x` at 0) throw a
`CalcError`; bad options throw a `TypeError`.

```js
taylor("ln(x)")                  // throws /ln of a non-positive number/
taylor("min(x, 1)")              // throws /Cannot differentiate a call to "min"/
taylor("x", { order: 21 })       // throws TypeError
```

In the REPL, `:taylor NAME POINT ORDER EXPR` prints the polynomial; the point is a number literal:

```repl
> :taylor x 0 5 sin(x)
x - x^3/6 + x^5/120
> :taylor x 2 3 1/x
1/2 - (x - 2)/4 + (x - 2)^2/8 - (x - 2)^3/16
> :set a 3
a = 3
> :taylor x 0 2 a*x^2
3*x^2
> :taylor x 0 3 ln(x)
error: ln of a non-positive number
```

## Plotting

`plot(expr, options)` draws an expression as text: one `*` per column, the y axis (`|`) and x axis (`-`, with
`+` where they cross) wherever zero falls inside the view, y labels on the top, bottom and zero rows, and x
labels underneath. Labels are rounded to four significant digits, and the result is a string without a
trailing newline.

```js
const lines = (options, src = "x") => plot(src, options).split("\n");
lines({ from: 0, to: 4, width: 5, height: 5 })  // => ["4 |   *", "  |  * ", "  | *  ", "  |*   ", "0 *----", "  0   4"]
lines({ from: -2, to: 2, width: 9, height: 5 }, "x^2")  // => ["4 *   |   *", "      |    ", "   *  |  * ", "    * | *  ", "0 ---***---", "  -2      2"]
lines().length                          // => 21
lines({ width: 30, height: 8 }).length  // => 9
```

Options: `variable` (default `"x"`), `from` and `to` (default -10 and 10), `width` (default 60, 2 to 1000),
`height` (default 20, 2 to 500), `yMin` and `yMax` (give both or neither; the default fits the data, and points
outside an explicit range are not drawn), `vars` and `funcs`.

Points where the expression is undefined (`ln` of a negative number, a division by zero) are left blank. If no
point has a finite value, `plot` throws a `CalcError` that says why; bad options throw a `TypeError`.

```js
plot("ln(x)", { from: -2, to: 2, width: 5, height: 5 }).split("*").length - 1   // => 2
plot("y + x")                       // throws /Nothing to plot: Undefined variable "y"/
plot("exp(1000 + x)")               // throws /Nothing to plot: the expression has no finite values/
plot("x", { from: 2, to: 1 })       // throws TypeError
plot("x", { yMin: 0 })              // throws TypeError
```

In the REPL, `:plot NAME [A, B] EXPR` draws a 60 by 20 graph; the bounds are expressions, so `pi`, variables and
calls work (`:plot x [-pi, pi] sin(x)`).

## Roots and integrals

`numeric.mjs` works on expressions with one unknown. Both functions evaluate in floating point (even next to
exact mode), accept source text or an AST, and take `vars` and `funcs` like `calc` does.

### `findRoot(expr, options)`

Give exactly one of `guess` or `bracket`:

- **`guess`** starts Newton's method, using the symbolic derivative (or a finite difference for expressions that
  cannot be differentiated, such as ones using `min` or `max`).
- **`bracket: [a, b]`** runs bisection; the expression must change sign between the ends.

Other options: `variable` (default `"x"`), `vars`, `funcs`, `tolerance` (relative; default 1e-12 for Newton and
1e-15 for bisection) and `maxIterations` (default 100).

```js
findRoot("x^3 - x - 2", { bracket: [1, 2] }).toFixed(10)   // => "1.5213797068"
findRoot("cos(x) - x", { guess: 1 }).toFixed(10)           // => "0.7390851332"
findRoot("x^2 - c", { guess: 1, vars: { c: 9 } }).toFixed(10)   // => "3.0000000000"
findRoot("t^3 - 8", { variable: "t", guess: 1 }).toFixed(10)    // => "2.0000000000"
findRoot("x - 5", { guess: 5 })                            // => 5
const funcs = {};
calc("f(x) = x^2 + 1", {}, funcs);
findRoot("f(x) - 10", { guess: 1, funcs }).toFixed(10)     // => "3.0000000000"
```

It throws a `CalcError` when it cannot find a root: a zero derivative, no convergence, a non-finite value, no sign
change on the bracket, or a sign change that is really a pole (`1/x` on `[-1, 2]`). Bad options throw a `TypeError`.

```js
findRoot("x^2 + 1", { guess: 0 })               // throws /Derivative is zero at x = 0/
findRoot("x^2 + 1", { bracket: [-1, 1] })       // throws /does not change sign/
findRoot("1/x", { bracket: [-1, 2] })           // throws /discontinuity/
findRoot("x", {})                               // throws TypeError
```

### `integrate(expr, variable, a, b, options)`

Adaptive Simpson quadrature. Bounds may be in either order (the sign follows). Options: `vars`, `funcs`,
`tolerance` (default 1e-10) and `maxEvaluations` (default 200000).

```js
integrate("x^2", "x", 0, 3).toFixed(9)                   // => "9.000000000"
integrate("sin(x)", "x", 0, Math.PI).toFixed(9)          // => "2.000000000"
integrate("1/x", "x", 1, Math.E).toFixed(9)              // => "1.000000000"
integrate("x^2", "x", 3, 0).toFixed(9)                   // => "-9.000000000"
integrate("a*t^2 + b", "t", 0, 1, { vars: { a: 3, b: 2 } }).toFixed(9)   // => "3.000000000"
integrate("x^2", "x", 2, 2)                              // => 0
```

Singularities fail loudly rather than return a wrong number, and improper integrals are not supported:

```js
integrate("1/x", "x", -1, 1)                                  // throws /Division by zero/
integrate("ln(x)", "x", 0, 1)                                 // throws /ln of a non-positive number/
integrate("x^2", "x", 0, 3, { maxEvaluations: 10 })           // throws /did not converge within 10 evaluations/
```

In the REPL, the bracket form takes bounds that are expressions (`pi`, variables, `max(2, 3)`), and a guess is a
number literal, so the expression may start with anything:

```repl
> :solve x 1 x^2-2
1.41421356237
> :solve x [0, 3] x^2-2
1.41421356237
> :solve x 1 2*x-3
1.5
> :int x [0, pi] sin(x)
2
> :set k 3
k = 3
> :int t [0, k] t
4.5
> :solve x [1, 2] x^2+1
error: The expression does not change sign on the bracket
```

## Differentiation

`derivative(astOrSource, variable = "x")` differentiates symbolically and returns a new AST; pass it to
`format` for text. It handles `+ - * /`, `^` (constant, variable and mixed exponents), unary minus, and
`sin`, `cos`, `sqrt`, `exp`, `ln` and `abs` with the chain rule (the derivative of `abs(u)` is `u'*sign(u)`). Variables other than the one differentiated against
are constants. Results are simplified as they are built: `0` and `1` terms and factors vanish, numbers are
folded, and `x/x` is 1.

```js
format(derivative("x^3"))                    // => "3*x^2"
format(derivative("x^2*sin(x)"))             // => "2*x*sin(x) + x^2*cos(x)"
format(derivative("1/x"))                    // => "-1/x^2"
format(derivative("sin(2*x)"))               // => "2*cos(2*x)"
format(derivative("sqrt(x^2+1)"))            // => "2*x/(2*sqrt(x^2 + 1))"
format(derivative("ln(x^2+1)"))              // => "2*x/(x^2 + 1)"
format(derivative("2^x"))                    // => "2^x*ln(2)"
format(derivative("x^x"))                    // => "x^x*(ln(x) + 1)"
format(derivative("x*y", "y"))               // => "x"
format(derivative("abs(x^2 - 1)"))           // => "2*x*sign(x^2 - 1)"
format(derivative(derivative("x^3")))        // => "6*x"
calc(format(derivative("x^2")), { x: 5 })    // => 10
```

`min`, `max`, user-defined functions and definitions cannot be differentiated and throw a `CalcError`
(a call that does not involve the variable is just a constant, so `f(y)` differentiates to `0`). A variable
name that is not an identifier throws a `TypeError`.

```js
derivative("max(x, 1)")   // throws /Cannot differentiate a call to "max"/
derivative("f(x) = x")    // throws /Cannot differentiate a definition/
derivative("x", "1x")     // throws TypeError
```

In the REPL, `:diff NAME EXPR` prints the derivative:

```repl
> :diff x x^2*sin(x)
2*x*sin(x) + x^2*cos(x)
> :diff y x*y + y^2
x + 2*y
> :diff x ln(x) + 1/x
1/x - 1/x^2
> :diff x 1/0*x
1/0
```

## Pretty-printer

`format` turns an AST (or a source string) back into text, normalizing whitespace and removing parentheses
that the grammar makes redundant. Parentheses that matter are kept, so the output always parses back to the
same tree: `parse(format(ast))` equals `ast`.

```js
format("((1+2))*(3)")                     // => "(1 + 2)*3"
format("2^(3^2)")                         // => "2^3^2"
format("(2^3)^2")                         // => "(2^3)^2"
format("a-(b-c)")                         // => "a - (b - c)"
format("(a-b)-c")                         // => "a - b - c"
format("-(2^2)")                          // => "-2^2"
format("(-2)^2")                          // => "(-2)^2"
format("max((1+2), (3))")                 // => "max(1 + 2, 3)"
format("f(x,y)=x*y")                      // => "f(x, y) = x*y"
format("1 + 2 * 3", { spaces: false })    // => "1+2*3"
format(parse("0.10 + 1e3", { exact: true }))  // => "0.10 + 1e3"
format("0.10 + 1e3")                      // => "0.1 + 1000"
```

Style: spaces around `+` and `-`, none around `*`, `/` and `^`, and one space after commas;
`{ spaces: false }` removes all of them. Numbers print in canonical form (`1e3` becomes `1000`), except
in an AST parsed with `{ exact: true }`, which keeps each literal as written. Invalid input throws a
`TypeError`.

In the REPL, `:fmt EXPR` prints an expression this way without evaluating it:

```repl
> :fmt ((1+2))*(3)
(1 + 2)*3
> :fmt 2^(3^2)
2^3^2
> :fmt f(x,y)=x*y
f(x, y) = x*y
> :fmt 1/0 + unknown(x)
1/0 + unknown(x)
```

## Exact mode

Floating point cannot represent `0.1` or `1/3` exactly. Pass `{ exact: true }` and arithmetic is done on
`Rational` values (BigInt numerator and denominator, always in lowest terms) instead:

```js
const exact = (src, vars = {}, funcs = {}) => calc(src, vars, funcs, { exact: true }).toString();
calc("0.1 + 0.2")                                    // => 0.30000000000000004
exact("0.1 + 0.2")                                   // => "3/10"
exact("1/3 + 1/6")                                   // => "1/2"
exact("1/3*3")                                       // => "1"
exact("2^-3")                                        // => "1/8"
exact("(2/3)^3")                                     // => "8/27"
exact("123456789012345678901234567890 + 1")          // => "123456789012345678901234567891"
exact("sqrt(16/9)")                                  // => "4/3"
exact("max(1/3, 0.3, 1/4)")                          // => "1/3"
exact("fact(25)")                                    // => "15511210043330985984000000"
exact("choose(100, 50)")                             // => "100891344545564193334812497256"
exact("floor(-7/2)")                                 // => "-4"
exact("round(5/2)")                                  // => "3"
exact("mod(-1/3, 1)")                                // => "2/3"
exact("x*3", { x: 0.1 })                             // => "3/10"
```

Differences from the default mode:

- **Literals** are read from their source text, so decimals and integers of any length are exact.
- **Variables** may be `Rational`s, BigInts or finite numbers. A non-integer number is read as its shortest decimal form, so `0.1` is `1/10`.
- **Exponents** must be integers (negative ones invert), and `|exponent|` is limited to 10000.
- **`sqrt`** works only when the result is rational, and **`sin`, `cos`, `exp` and `ln`** are unavailable (the integer and rounding functions work exactly).
- **Results** are `Rational` objects; use `toString()` (`"7/2"`, or `"3"` for integers) or `toNumber()`.

```js
const exact = (src, vars = {}) => calc(src, vars, {}, { exact: true });
exact("sqrt(2)")        // throws /sqrt\(2\) is not rational/
exact("sin(0)")         // throws /sin is not available in exact mode/
exact("2^0.5")          // throws /integer/
exact("2^100000")       // throws /too large/
exact("1/0")            // throws /Division by zero/
exact("x", { x: "1" })  // throws /not an exact number/
```

`Rational.approximate(x, { maxDenominator = 10000, tolerance = 1e-12 })` finds the simple fraction equal to a
number, or `null`: `0.16666666666666666` is `1/6`, but `Math.PI` is `null`.

`Rational` can also be used directly (it is exported from `calc.mjs` and `rational.mjs`):

```js
const third = new Rational(1n, 3n);
third.add(new Rational(1n, 6n)).toString()   // => "1/2"
Rational.parse("0.125").toString()           // => "1/8"
Rational.from(0.1).toString()                // => "1/10"
third.compare(0.5)                           // => -1
new Rational(9n, 4n).sqrt().toString()       // => "3/2"
new Rational(2n).sqrt()                      // => null
Rational.approximate(0.16666666666666666).toString()  // => "1/6"
Rational.approximate(Math.PI)                // => null
third.toNumber()                             // => 1 / 3
```

Methods: `add`, `sub`, `mul`, `div`, `neg`, `pow`, `compare`, `equals`, `sqrt` (exact root or `null`),
`isInteger`, `toNumber`, `toString`, and the `sign` getter. Division by zero and impossible
exponents throw `RangeError`; bad input text throws `SyntaxError`; wrong types throw `TypeError`.

## REPL

```sh
node tools/r13-d/repl.mjs            # floating point
node tools/r13-d/repl.mjs --exact    # exact fractions
```

Type an expression or a definition per line. Commands:

| Command | Effect |
| --- | --- |
| `:help` | show help |
| `:vars` | list variables, sorted by name |
| `:funcs` | list user-defined functions with their parameters |
| `:set NAME EXPR` | set a variable to the value of an expression |
| `:fmt EXPR` | print an expression with minimal parentheses, without evaluating it |
| `:diff NAME EXPR` | print the derivative of an expression with respect to `NAME`, without evaluating it |
| `:solve NAME GUESS EXPR` | find a root of `EXPR` near `GUESS` (Newton's method) |
| `:solve NAME [A, B] EXPR` | find a root of `EXPR` between `A` and `B` (bisection) |
| `:int NAME [A, B] EXPR` | integrate `EXPR` over `NAME` from `A` to `B` |
| `:plot NAME [A, B] EXPR` | draw `EXPR` over `NAME` from `A` to `B` as a 60 by 20 ASCII graph |
| `:taylor NAME POINT ORDER EXPR` | print the Taylor polynomial of `EXPR` around `POINT`, up to degree `ORDER` |
| `:convert VALUE FROM to TO` | convert between units, e.g. `:convert 5 km to mi`; `VALUE` is an expression and units contain no spaces |
| `:units` | list the known units by kind |
| `:cf EXPR`, `:cf EXPR, N` | continued fraction of a value, optionally cut after `N` terms |
| `:convergents EXPR`, `:convergents EXPR, N` | the convergents of a value (the first `N` of them) |
| `:approx EXPR, D` | the best fraction with denominator at most `D`, and its error |
| `:cfsqrt N`, `:pell N` | the periodic expansion of `sqrt(N)`; the smallest `x`, `y` with `x^2 - N*y^2 = 1` |
| `:complex EXPR` | evaluate with the imaginary unit `i`, exactly, e.g. `:complex (1 + 2i)*(3 - i)` |
| `:polar EXPR` | modulus and argument (radians and degrees) of a complex value |
| `:expand NAME EXPR` | expand a polynomial in `NAME` into a sum of powers, e.g. `:expand x (x + 1)^3` |
| `:roots NAME EXPR` | list the real roots of a polynomial; rational roots are exact fractions in `--exact` mode |
| `:polydiv NAME A, B`, `:polygcd NAME A, B` | quotient and remainder of `A / B`, and their monic gcd |
| `:factor N`, `:isprime N`, `:nextprime N`, `:prevprime N`, `:totient N`, `:divisors N` | whole-number arithmetic on an expression, e.g. `:factor 360` |
| `:primes N`, `:primes A, B` | list the primes up to `N`, or from `A` to `B` |
| `:modpow B, E, M`, `:modinv A, M` | `B^E mod M`, and the inverse of `A` mod `M` |
| `:base BASE EXPR` | write a value in base 2 to 36, e.g. `:base 2 10`; with `--exact`, `:base 3 1/3` prints `0.1` |
| `:hex EXPR`, `:bin EXPR`, `:oct EXPR` | write a value in base 16, 2 or 8 with a `0x`, `0b` or `0o` prefix |
| `:frombase BASE TEXT` | read `TEXT` in a base, e.g. `:frombase 16 ff`; a repeating block is written `0.(01)` |
| `:latex EXPR` | print an expression as LaTeX, without evaluating it |
| `:det M`, `:inv M`, `:rank M`, `:transpose M`, `:rref M` | matrix operations, e.g. `:det [[1, 2], [3, 4]]` |
| `:add M N`, `:sub M N`, `:mul M N` | matrix sum, difference and product |
| `:linsolve M V` | solve `M x = V`, e.g. `:linsolve [[2, 1], [1, 3]] [5, 10]` |
| `:history` | list previous inputs, numbered from 1 |
| `!!` | re-run the previous input (the line is echoed as `> <line>`) |
| `!N` | re-run input number `N` from `:history` |
| `:quit` | leave; `:q`, `:exit` and end of input work too |

Details:

- `pi`, `e` and `ans` (the last numeric result) are predefined variables. With `--exact`, only `ans` is predefined (`pi` and `e` are irrational).
- Results are rounded to 12 significant digits, so `0.1 + 0.2` prints `0.3`. With `--exact` they print as exact fractions such as `3/10`.
- An unknown option prints a usage line to stderr and exits with status 2.
- Results go to stdout and errors go to stderr as `error: <message>`; an error does not end the session or change the exit code.
- When stdin is a terminal the REPL prints a banner and a `> ` prompt and supports line editing and arrow-key history. When stdin is piped it prints only results, which makes it scriptable.

In the transcripts below, lines starting with `> ` are what you type (the prompt is omitted from
real output when piped); the other lines are the output.

```repl
> 1 + 2*3
7
> 0.1 + 0.2
0.3
> :set r 2
r = 2
> pi * r^2
12.5663706144
> ans / 2
6.28318530718
```

```repl
> f(x) = x*2
defined f(x)
> g(a, b) = f(a) + b
defined g(a, b)
> g(10, 1)
21
> :funcs
f(x)
g(a, b)
> 1/0
error: Division by zero
> sqrt(-4)
error: sqrt of a negative number
> :vars
ans = 21
e = 2.71828182846
pi = 3.14159265359
```

```repl
> 2+2
4
> 10*10
100
> !!
> 10*10
100
> :history
  1  2+2
  2  10*10
  3  10*10
  4  :history
> :quit
```

With `--exact`:

```repl-exact
> 1/3 + 1/6
1/2
> 0.1 + 0.2
3/10
> :set x 0.75
x = 3/4
> x * 4
3
> ans / 3
1
> sqrt(2)
error: sqrt(2) is not rational, so it is not available in exact mode
```

Unit conversion works in both modes; with `--exact` the answer is a fraction:

```repl
> :convert 26.2 mi to km
42.1648128
> :set h 2
h = 2
> :convert h*30 min to s
3600
> :convert 72 degF to degC
22.2222222222
> :convert 1 m to kg
error: Cannot convert m to kg: length and mass differ
> :units
length: m, in, ft, yd, mi, nmi
mass: g, lb, oz, t
time: s, min, h, d, wk
frequency: Hz
temperature: K, degC, degF
area: ha, acre
volume: L, gal, qt, pt, cup, floz, tbsp, tsp
speed: kn, mph
force: N, lbf
energy: J, cal, Wh, BTU
power: W, hp
pressure: Pa, bar, atm, psi, mmHg
data: bit, B
```

```repl-exact
> :convert 72 degF to degC
200/9
> :convert 5 km to mi
78125/25146
```

Number bases (the value may be any expression):

```repl
> :hex 48879
0xbeef
> :bin 5 + 2
0b111
> :base 2 0.1
0.0(0011)
> :base 36 123456789
21i3v9
> :frombase 2 1111_1111
255
> :frombase 16 ff.8
255.5
> :base 1 5
error: Base must be an integer from 2 to 36 but got 1
```

Continued fractions (a double such as `22/7` in float mode is read as the simple fraction it is within 1e-12 of, otherwise as its
shortest decimal):

```repl
> :cf 355/113
[3; 7, 16]
> :cf pi, 6
[3; 7, 15, 1, 292, 1]
> :convergents pi, 5
3 22/7 333/106 355/113 103993/33102
> :approx pi, 1000
355/113 (error 2.66764189301e-7)
> :approx 1/3, 10
1/3 (exact)
> :cfsqrt 14
[3; (1, 2, 1, 6)]
> :pell 61
x = 1766319049, y = 226153980
> :pell 4
error: x^2 - 4*y^2 = 1 has no solution in positive integers (4 is a perfect square)
```

```repl-exact
> :cf 415/93
[4; 2, 6, 7]
> :approx 10/7, 3
3/2 (error 0.0714285714286)
```

Complex numbers (variables are read as their shortest decimal, so `pi` is not exact):

```repl
> :complex (1 + 2i)*(3 - i)
5 + 5i
> :complex sqrt(-4)
2i
> :complex 1/(1 + i)
1/2 - 1/2*i
> :set k 2
k = 2
> :complex 3i^2 + k
-7
> :polar 3 + 4i
r = 5, theta = 0.927295218002 rad = 53.1301023542 deg
> :polar 1 + i
r = 1.41421356237, theta = 0.785398163397 rad = 45 deg
> :complex sqrt(2)
error: The square root of 2 is not exact
```

Polynomials:

```repl
> :expand x (x - 1)*(x + 2)^2
x^3 + 3*x^2 - 4
> :roots x x^3 + 3*x^2 - 4
-2 (multiplicity 2)
1
> :roots x x^2 - 2
-1.41421356237
1.41421356237
> :roots x x^2 + 1
no real roots
> :polydiv x x^3 - 1, x - 1
quotient: x^2 + x + 1, remainder: 0
> :polygcd x x^3 - 1, x^2 - 1
x - 1
> :expand x sin(x)
error: Not a polynomial: the call to "sin" is not allowed
```

```repl-exact
> :roots x 6*x^2 - x - 1
-1/3
1/2
> :expand x 0.5*x + 1/3
1/2*x + 1/3
```

Number theory. In the float REPL a number above 2^53 is already rounded, so use `--exact` for big values:

```repl
> :factor 360
360 = 2^3 * 3^2 * 5
> :isprime 97
true
> :primes 10, 30
11 13 17 19 23 29
> :nextprime 1000
1009
> :totient 36
12
> :divisors 12
1 2 3 4 6 12
> :modpow 4, 13, 497
445
> :modinv 3, 11
4
> :modinv 2, 4
error: 2 has no inverse modulo 4 (gcd is 2)
> :factor 7/2
error: value must be an integer but got 3.5
```

```repl-exact
> :isprime 2^61 - 1
true
> :factor 2^67 - 1
147573952589676412927 = 193707721 * 761838257287
> :modpow 2, 10^18, 10^9 + 7
719476260
```

```repl-exact
> :base 3 1/3
0.1
> :base 10 1/7
0.(142857)
> :bin 1/3
0b0.(01)
> :frombase 2 0.(01)
1/3
```

Piped use:

```sh
printf '1+2\nsqrt(16)\nf(x) = x^2\nf(7)\n' | node tools/r13-d/repl.mjs
```

```text
3
4
defined f(x)
49
```

```sh
printf '1/3+1/6\n2^-3\n' | node tools/r13-d/repl.mjs --exact
```

```text
1/2
1/8
```

## Statistics (`stats.mjs`)

All functions take an array of numbers and throw `RangeError` for an empty array and
`TypeError` for a non-array or a non-number element (including `NaN`).

```js
mean([1, 2, 3, 4])                       // => 2.5
median([4, 1, 3, 2])                     // => 2.5
mode([3, 1, 3, 1, 2])                    // => [1, 3]
variance([2, 4, 4, 4, 5, 5, 7, 9])       // => 4
stddev([2, 4, 4, 4, 5, 5, 7, 9])         // => 2
percentile([10, 20], 25)                 // => 12.5
```

- `mode` returns an ascending array of the most frequent value(s).
- `variance` and `stddev` are population statistics (they divide by n).
- `percentile(values, p)` takes `p` from 0 to 100 and interpolates linearly between closest ranks; `p` outside that range throws `RangeError`.
