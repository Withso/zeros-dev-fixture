# r13-e

Small, dependency-free JavaScript (ES modules, Node's built-in test runner).

| File | What it is |
| --- | --- |
| `calc.mjs` | Expression calculator library; the public entry point (`tokenize`, `parse`, `evaluate`, `calculate`, error classes) |
| `lexer.mjs` | Tokenizer used by `calc.mjs` |
| `parser.mjs` | Recursive-descent parser used by `calc.mjs` (the grammar is documented at its top) |
| `evaluator.mjs` | Evaluator, built-in functions and user-defined functions used by `calc.mjs` |
| `errors.mjs` | `CalcError`, `TokenizeError`, `ParseError`, `EvaluationError` shared by the modules |
| `repl.mjs` | Interactive REPL over `calc.mjs` |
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
node tools/r13-e/repl.mjs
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
| `:history` | list the lines entered, numbered from 1 |
| `!N` | re-run history entry `N` (printed as `> <line>`) |
| `!!` | re-run the previous entry |
| `:quit`, `:q`, `:exit` | leave the REPL (Ctrl-D also works) |

Results are rounded to 12 significant digits, so `0.1 + 0.2` prints `0.3`. In a terminal the arrow keys also recall earlier lines.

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
