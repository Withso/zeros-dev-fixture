# r13-b: calculator library, REPL and stats

Plain JavaScript (ES modules, no dependencies). Needs a Node version with `node:test` (tested on Node 24).

| File | What it is |
| --- | --- |
| `calc.mjs` | Expression calculator, public entry point: re-exports the three stages below and adds `calculate` and the `Calculator` class |
| `lexer.mjs` | Stage 1: `tokenize`, plus the error base class `CalcError` and `TokenizeError` |
| `parser.mjs` | Stage 2: recursive-descent `parse` (grammar and precedence live here), `ParseError`, `MAX_DEPTH` |
| `evaluator.mjs` | Stage 3: `evaluate`, built-in functions, `EvaluationError`, `MAX_CALL_DEPTH` |
| `repl.mjs` | Interactive REPL over `calc.mjs` |
| `stats.mjs` | `mean`, `median`, `mode`, `variance`, `stddev`, `percentile` |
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

## Functions

### Built-in functions

| Function | Arguments | Result |
| --- | --- | --- |
| `sin(x)` | exactly 1 | sine, radians |
| `cos(x)` | exactly 1 | cosine, radians |
| `sqrt(x)` | exactly 1 | square root (negative input is an error) |
| `min(a, b, ...)` | 1 or more | smallest argument |
| `max(a, b, ...)` | 1 or more | largest argument |

Arguments are full expressions. A wrong argument count, or an unknown function name, is an `EvaluationError`. The built-in names cannot be redefined.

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
calculate('sqrt(-1)') // throws EvaluationError
calculate('min()') // throws EvaluationError
calculate('sin(1, 2)') // throws EvaluationError
calculate('tan(1)') // throws EvaluationError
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

## Library API

`calc.mjs` exports:

| Export | Description |
| --- | --- |
| `tokenize(source)` | string to an array of tokens |
| `parse(input)` | string (or token array) to an AST |
| `evaluate(ast, vars = {}, functions = new Map())` | evaluate an expression AST |
| `calculate(source, vars = {}, functions = new Map())` | `tokenize` + `parse` + `evaluate`; the source must be an expression |
| `Calculator` | state (`vars` object, `functions` Map), `run(source)`, `define(name, params, body)` |
| `CalcError`, `TokenizeError`, `ParseError`, `EvaluationError` | error classes |
| `BUILTIN_FUNCTIONS`, `MAX_DEPTH`, `MAX_CALL_DEPTH` | constants |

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
| number | `{ type: 'num', value }` |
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

`:quit` ends the session; anything after it is ignored:

```repl
> 1 + 1
2
> :quit
> 99
```

## stats.mjs

`mean`, `median`, `mode`, `variance`, `stddev` and `percentile` take an array of finite numbers; anything else (a non-array, an empty array, a non-number or non-finite element) throws a `TypeError`.

- `mode` returns an array of all most-frequent values, ascending.
- `variance` and `stddev` are population statistics by default; pass `{ sample: true }` for n − 1 (needs at least two values).
- `percentile(values, p)` interpolates linearly between ranks for `0 <= p <= 100` (so `percentile(v, 50)` equals `median(v)`); `p` outside that range is a `RangeError`.

```js
import { mean, median, mode, variance, stddev, percentile } from './stats.mjs'

mean([1, 2, 3, 4]) // => 2.5
median([3, 1, 2]) // => 2
median([4, 1, 3, 2]) // => 2.5
mode([1, 2, 2, 3]) // => [2]
mode([3, 1, 3, 1, 2]) // => [1, 3]
variance([2, 4, 4, 4, 5, 5, 7, 9]) // => 4
variance([1, 2, 3, 4], { sample: true }) // => 5 / 3
stddev([2, 4, 4, 4, 5, 5, 7, 9]) // => 2
percentile([1, 2, 3, 4], 25) // => 1.75
mean([]) // throws TypeError
percentile([1, 2], 101) // throws RangeError
```

## Running the tests

```sh
node --test tools/r13-b/*.test.mjs
```

Use the glob form: on Node 24, `node --test tools/r13-b` (a bare directory) fails with "Cannot find module". The REPL tests start `repl.mjs` in a child process and feed it through piped stdin.
