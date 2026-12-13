// Polynomials in one variable with exact rational coefficients (Fractions):
// arithmetic, division with remainder, composition, derivatives, integrals, GCD
// and the rational roots, with no rounding error.
//
//   new Polynomial([2, -3, 1])           2 - 3x + x^2 (coefficients, constant term first)
//   Polynomial.parse('x^2 - 3x + 2')       also '1/2*x^2', '.5x', '-x', '4'
//   Polynomial.fromExpression('(x+1)^3')   expand a calculator expression
//   Polynomial.fromRoots([1, 2])           (x - 1)(x - 2)
//   add sub mul neg pow divmod compose evaluate derivative integral integrate gcd
//   rationalRoots()                        the rational roots, ascending
//
// Errors: a TypeError for arguments of the wrong JavaScript type, a SyntaxError
// for text that is not a polynomial, a RangeError for bad numbers, and a
// PolynomialError (a CalcError) for a mathematically impossible request:
// dividing by the zero polynomial, an expression that is not a polynomial, a
// degree above MAX_POLYNOMIAL_DEGREE, or a root search that is too large.

import { Fraction } from './fraction.mjs';
import { CalcError } from './lexer.mjs';
import { parse } from './parser.mjs';

export class PolynomialError extends CalcError {}

/** Largest degree a polynomial may have. */
export const MAX_POLYNOMIAL_DEGREE = 200;

/** `rationalRoots` gives up when the constant or leading coefficient (as an integer) is larger than this... */
const MAX_ROOT_SEARCH = 10n ** 12n;
/** ...or when there would be more candidate roots p/q than this. */
const MAX_ROOT_CANDIDATES = 50_000;

const ZERO = new Fraction(0n);
const ONE = new Fraction(1n);
const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

function checkVariable(variable) {
  if (typeof variable !== 'string' || !IDENTIFIER.test(variable)) throw new TypeError('variable must be an identifier string');
}

function toFraction(value) {
  if (!(value instanceof Fraction) && !['bigint', 'number', 'string'].includes(typeof value)) {
    throw new TypeError('Coefficients must be Fractions, BigInts, numbers or strings');
  }
  return Fraction.from(value);
}

const gcdBig = (a, b) => {
  a = a < 0n ? -a : a;
  b = b < 0n ? -b : b;
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
};

/** All positive divisors of n (a positive BigInt not above MAX_ROOT_SEARCH), by trial division. */
function divisors(n) {
  const small = [];
  const large = [];
  for (let d = 1n; d * d <= n; d++) {
    if (n % d === 0n) {
      small.push(d);
      if (d * d !== n) large.push(n / d);
    }
  }
  return [...small, ...large.reverse()];
}

export class Polynomial {
  #coefficients; // ascending powers, no trailing zeros; the zero polynomial is []

  /** @param {Array<Fraction|bigint|number|string>} coefficients constant term first; trailing zeros are dropped */
  constructor(coefficients) {
    if (!Array.isArray(coefficients)) throw new TypeError('coefficients must be an array');
    const list = coefficients.map(toFraction);
    while (list.length > 0 && list.at(-1).isZero()) list.pop();
    if (list.length > MAX_POLYNOMIAL_DEGREE + 1) {
      throw new PolynomialError(`The degree ${list.length - 1} is above the limit ${MAX_POLYNOMIAL_DEGREE}`);
    }
    this.#coefficients = Object.freeze(list);
    Object.freeze(this);
  }

  /** The polynomial `c` (a constant). */
  static constant(c) {
    return new Polynomial([c]);
  }

  /** The monic polynomial with exactly these roots (repeat a root for multiplicity). */
  static fromRoots(roots) {
    if (!Array.isArray(roots)) throw new TypeError('roots must be an array');
    return roots.reduce((p, root) => p.mul(new Polynomial([toFraction(root).neg(), ONE])), new Polynomial([ONE]));
  }

  /**
   * Parse '3x^2 - 2x + 1/2', 'x^2-1', '-x', '2*x', '0.5x', '7'. A coefficient is
   * a decimal or `a/b` (no exponent notation); `variable` names the unknown ('x').
   * Spaces may surround operators and follow a coefficient; terms with the same
   * power add up.
   */
  static parse(text, variable = 'x') {
    if (typeof text !== 'string') throw new TypeError('text must be a string');
    checkVariable(variable);
    const s = text.trim().replace(/\s*([+\-*/^])\s*/g, '$1').replace(new RegExp(String.raw`(\d)\s+(?=${variable}\b)`, 'g'), '$1');
    if (s === '') throw new SyntaxError('Empty polynomial');
    const term = new RegExp(
      String.raw`([+-])?(?:(\d+\.?\d*|\.\d+)(?:/(\d+))?)?(?:(\*)?(${variable})(?:\^(\d+))?)?`,
      'y',
    );
    const sums = new Map();
    let position = 0;
    let first = true;
    while (position < s.length) {
      term.lastIndex = position;
      const m = term.exec(s);
      const [whole, sign, number, denominator, star, name, power] = m;
      const valid =
        whole !== '' &&
        (number !== undefined || name !== undefined) &&
        (star === undefined || (number !== undefined && name !== undefined)) &&
        (sign !== undefined || first) &&
        (denominator === undefined || number !== undefined);
      if (!valid) throw new SyntaxError(`Invalid polynomial '${text}' near '${s.slice(position)}'`);
      let coefficient = number === undefined ? ONE : Fraction.parse(number);
      if (denominator !== undefined) coefficient = coefficient.div(Fraction.parse(denominator));
      if (sign === '-') coefficient = coefficient.neg();
      const exponent = name === undefined ? 0 : power === undefined ? 1 : Number(power);
      if (exponent > MAX_POLYNOMIAL_DEGREE) throw new PolynomialError(`The degree ${exponent} is above the limit ${MAX_POLYNOMIAL_DEGREE}`);
      sums.set(exponent, (sums.get(exponent) ?? ZERO).add(coefficient));
      position += whole.length;
      first = false;
    }
    const list = Array.from({ length: Math.max(...sums.keys()) + 1 }, (_, k) => sums.get(k) ?? ZERO);
    return new Polynomial(list);
  }

  /**
   * Expand a calculator expression into a polynomial: `+ - *`, unary minus,
   * `^` with a non-negative integer exponent, division by a non-zero number,
   * parentheses, number literals (read exactly) and one variable. `variable`
   * defaults to the only name used in the expression (or 'x' if there is none).
   * Function calls, other variables and a non-integer power are a PolynomialError.
   */
  static fromExpression(source, variable) {
    if (typeof source !== 'string') throw new TypeError('source must be a string');
    const ast = parse(source, { exact: true });
    const names = Polynomial.#namesIn(ast);
    if (variable === undefined) {
      variable = Polynomial.#soleName(names);
    } else {
      checkVariable(variable);
      for (const name of names) {
        if (name !== variable) throw new PolynomialError(`Not a polynomial in ${variable}: it uses ${name}`);
      }
    }

    const constantOf = (p, what) => {
      if (p.degree > 0) throw new PolynomialError(`Not a polynomial: ${what} contains ${variable}`);
      return p.coefficient(0);
    };
    const expand = (node) => {
      switch (node.type) {
        case 'num':
          return Polynomial.constant(Fraction.parse(node.text));
        case 'var':
          return new Polynomial([ZERO, ONE]);
        case 'unary':
          return expand(node.arg).neg();
        case 'binary': {
          const left = expand(node.left);
          const right = expand(node.right);
          if (node.op === '+') return left.add(right);
          if (node.op === '-') return left.sub(right);
          if (node.op === '*') return left.mul(right);
          if (node.op === '/') {
            const divisor = constantOf(right, 'a divisor');
            if (divisor.isZero()) throw new PolynomialError('Division by zero');
            return left.mul(ONE.div(divisor));
          }
          const exponent = constantOf(right, 'an exponent');
          if (!exponent.isInteger() || exponent.sign() < 0) {
            throw new PolynomialError(`Not a polynomial: the exponent ${exponent} is not a non-negative integer`);
          }
          return left.pow(Number(exponent.numerator));
        }
        default:
          throw new PolynomialError('Not a polynomial');
      }
    };
    return expand(ast);
  }

  /** The names an expression AST uses; a PolynomialError for a definition or a function call. */
  static #namesIn(ast) {
    if (ast.type === 'def') throw new PolynomialError('A function definition is not an expression');
    const names = new Set();
    (function collect(node) {
      if (node.type === 'var') names.add(node.name);
      else if (node.type === 'unary') collect(node.arg);
      else if (node.type === 'binary') {
        collect(node.left);
        collect(node.right);
      } else if (node.type === 'call') throw new PolynomialError(`Not a polynomial: it calls ${node.name}()`);
    })(ast);
    return names;
  }

  static #soleName(names) {
    if (names.size > 1) throw new PolynomialError(`Not a polynomial in one variable: it uses ${[...names].sort().join(', ')}`);
    return [...names][0] ?? 'x';
  }

  /** The variable `fromExpression` would use for this expression: its only name, or 'x' if it has none. */
  static variableOf(source) {
    if (typeof source !== 'string') throw new TypeError('source must be a string');
    return Polynomial.#soleName(Polynomial.#namesIn(parse(source, { exact: true })));
  }

  /** The degree; the zero polynomial has degree -Infinity. */
  get degree() {
    return this.#coefficients.length === 0 ? -Infinity : this.#coefficients.length - 1;
  }

  isZero() {
    return this.#coefficients.length === 0;
  }

  /** The leading coefficient (0 for the zero polynomial). */
  get leading() {
    return this.#coefficients.at(-1) ?? ZERO;
  }

  /** The coefficient of x^k (0 above the degree). */
  coefficient(k) {
    if (!Number.isInteger(k) || k < 0) throw new RangeError('k must be a non-negative integer');
    return this.#coefficients[k] ?? ZERO;
  }

  /** A fresh array of coefficients as Fractions, constant term first. */
  toArray() {
    return [...this.#coefficients];
  }

  equals(other) {
    return (
      other instanceof Polynomial &&
      this.#coefficients.length === other.#coefficients.length &&
      this.#coefficients.every((c, i) => c.equals(other.#coefficients[i]))
    );
  }

  static #need(value) {
    if (value instanceof Polynomial) return value;
    return Polynomial.constant(toFraction(value));
  }

  add(other) {
    const q = Polynomial.#need(other);
    const n = Math.max(this.#coefficients.length, q.#coefficients.length);
    return new Polynomial(Array.from({ length: n }, (_, i) => this.coefficient(i).add(q.coefficient(i))));
  }

  sub(other) {
    return this.add(Polynomial.#need(other).neg());
  }

  neg() {
    return new Polynomial(this.#coefficients.map((c) => c.neg()));
  }

  /** Product with a Polynomial or a constant (Fraction, BigInt, number or string). */
  mul(other) {
    const q = Polynomial.#need(other);
    if (this.isZero() || q.isZero()) return new Polynomial([]);
    const degree = this.degree + q.degree;
    if (degree > MAX_POLYNOMIAL_DEGREE) throw new PolynomialError(`The degree ${degree} is above the limit ${MAX_POLYNOMIAL_DEGREE}`);
    const result = Array.from({ length: degree + 1 }, () => ZERO);
    this.#coefficients.forEach((a, i) => {
      q.#coefficients.forEach((b, j) => {
        result[i + j] = result[i + j].add(a.mul(b));
      });
    });
    return new Polynomial(result);
  }

  /** A non-negative integer power; `pow(0)` is 1 (also for the zero polynomial). */
  pow(n) {
    if (!Number.isSafeInteger(n) || n < 0) throw new RangeError('The exponent must be a non-negative integer');
    if (n === 0) return new Polynomial([ONE]);
    if (this.isZero()) return this;
    if (this.degree === 0) return Polynomial.constant(this.coefficient(0).pow(n)); // cheap for huge n
    if (this.degree * n > MAX_POLYNOMIAL_DEGREE) {
      throw new PolynomialError(`The degree ${this.degree * n} is above the limit ${MAX_POLYNOMIAL_DEGREE}`);
    }
    let result = new Polynomial([ONE]);
    let base = this;
    for (let k = n; k > 0; k = Math.floor(k / 2)) {
      if (k % 2 === 1) result = result.mul(base);
      if (k > 1) base = base.mul(base);
    }
    return result;
  }

  /** Division with remainder: `this = quotient * divisor + remainder`, with deg remainder < deg divisor. */
  divmod(divisor) {
    const d = Polynomial.#need(divisor);
    if (d.isZero()) throw new PolynomialError('Division by the zero polynomial');
    const remainder = this.toArray();
    const quotient = Array.from({ length: Math.max(0, this.degree - d.degree + 1) }, () => ZERO);
    for (let k = remainder.length - 1; k >= d.degree; k--) {
      if (remainder[k].isZero()) continue;
      const factor = remainder[k].div(d.leading);
      quotient[k - d.degree] = factor;
      for (let j = 0; j <= d.degree; j++) {
        remainder[k - d.degree + j] = remainder[k - d.degree + j].sub(factor.mul(d.coefficient(j)));
      }
    }
    return { quotient: new Polynomial(quotient), remainder: new Polynomial(remainder) };
  }

  /** `this(other(x))`: `other` is a Polynomial or a constant. */
  compose(other) {
    const q = Polynomial.#need(other);
    return this.#coefficients.reduceRight((result, c) => result.mul(q).add(c), new Polynomial([]));
  }

  /** The value at `x` (a Fraction, BigInt, number or string), exactly, as a Fraction (Horner's rule). */
  evaluate(x) {
    const point = toFraction(x);
    return this.#coefficients.reduceRight((sum, c) => sum.mul(point).add(c), ZERO);
  }

  derivative() {
    return new Polynomial(this.#coefficients.slice(1).map((c, i) => c.mul(new Fraction(BigInt(i + 1)))));
  }

  /** The antiderivative with constant term 0. */
  integral() {
    return new Polynomial([ZERO, ...this.#coefficients.map((c, i) => c.div(new Fraction(BigInt(i + 1))))]);
  }

  /** The exact definite integral from `a` to `b` (Fraction-convertible). */
  integrate(a, b) {
    const antiderivative = this.integral();
    return antiderivative.evaluate(b).sub(antiderivative.evaluate(a));
  }

  /** The monic greatest common divisor; `gcd(0, 0)` is 0. */
  gcd(other) {
    let a = Polynomial.#need(other);
    let b = this;
    while (!b.isZero()) [a, b] = [b, a.divmod(b).remainder];
    return a.isZero() ? a : a.mul(ONE.div(a.leading));
  }

  /**
   * The distinct rational roots, ascending (the rational root theorem). Throws a
   * PolynomialError for the zero polynomial (every number is a root), and when
   * the search is too big: the integer constant or leading coefficient exceeds
   * 10^12, or there would be more than 50,000 candidates p/q.
   */
  rationalRoots() {
    if (this.isZero()) throw new PolynomialError('Every number is a root of the zero polynomial');
    const roots = [];
    let list = this.toArray();
    if (list[0].isZero()) {
      roots.push(ZERO);
      list = list.slice(list.findIndex((c) => !c.isZero()));
    }
    if (list.length > 1) {
      // Scale to integer coefficients.
      let scale = 1n;
      for (const c of list) scale = (scale * c.denominator) / gcdBig(scale, c.denominator);
      const integers = list.map((c) => (c.numerator * scale) / c.denominator);
      const constant = integers[0] < 0n ? -integers[0] : integers[0];
      const lead = integers.at(-1) < 0n ? -integers.at(-1) : integers.at(-1);
      if (constant > MAX_ROOT_SEARCH || lead > MAX_ROOT_SEARCH) {
        throw new PolynomialError('The coefficients are too large to search for rational roots');
      }
      const numerators = divisors(constant);
      const denominators = divisors(lead);
      if (numerators.length * denominators.length > MAX_ROOT_CANDIDATES) {
        throw new PolynomialError('There are too many candidates to search for rational roots');
      }
      const stripped = new Polynomial(list);
      const seen = new Set();
      for (const p of numerators) {
        for (const q of denominators) {
          for (const candidate of [new Fraction(p, q), new Fraction(-p, q)]) {
            const key = String(candidate);
            if (seen.has(key)) continue;
            seen.add(key);
            if (stripped.evaluate(candidate).isZero()) roots.push(candidate);
          }
        }
      }
    }
    return roots.sort((a, b) => a.compare(b));
  }

  /** '3x^2 - 2x + 1/2': terms from the highest power down; `parse` reads it back. */
  toString(variable = 'x') {
    checkVariable(variable);
    if (this.isZero()) return '0';
    let text = '';
    for (let k = this.degree; k >= 0; k--) {
      const c = this.coefficient(k);
      if (c.isZero()) continue;
      const magnitude = c.abs();
      const power = k === 0 ? '' : k === 1 ? variable : `${variable}^${k}`;
      let body;
      if (k === 0) body = String(magnitude);
      else if (magnitude.equals(ONE)) body = power;
      else body = `${magnitude}${magnitude.isInteger() ? '' : '*'}${power}`;
      text += text === '' ? `${c.sign() < 0 ? '-' : ''}${body}` : ` ${c.sign() < 0 ? '-' : '+'} ${body}`;
    }
    return text;
  }
}
