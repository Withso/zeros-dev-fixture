// Exact polynomials in one variable with rational coefficients.
//
//   Polynomial.parse('(x + 1) ^ 3')            expands an expression: x ^ 3 + 3 * x ^ 2 + 3 * x + 1
//   Polynomial.fromRoots([1, 2, 3])            (x - 1)(x - 2)(x - 3)
//   p.add / sub / mul / pow / divmod / compose / derivative / integral / gcd / evaluate
//   p.rationalRoots()                          every rational root with its multiplicity
//   p.factorString()                           (x - 1) * (2 * x + 1) * (x ^ 2 + 1)
//
// A Polynomial is immutable. Its coefficients are Fractions in ascending order of power, with
// trailing zeros removed, so the zero polynomial has no coefficients and degree -Infinity.

import { CalcError } from './errors.mjs';
import { Fraction } from './fraction.mjs';
import { parse } from './parser.mjs';
import { divisors } from './number-theory.mjs';

/** Largest exponent accepted by `^`, and largest degree a polynomial may reach while expanding. */
export const MAX_POWER = 1000;
export const MAX_DEGREE = 10000;
const MAX_CANDIDATES = 200000;

const NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const ZERO = new Fraction(0n);
const ONE = new Fraction(1n);

function checkName(name) {
  if (typeof name !== 'string' || !NAME_RE.test(name)) {
    throw new TypeError(`Expected a variable name, got ${JSON.stringify(name)}`);
  }
  return name;
}

function checkDegree(degree) {
  if (degree > MAX_DEGREE) throw new CalcError(`Polynomial degree ${degree} is too large (limit ${MAX_DEGREE})`);
}

function bigGcd(a, b) {
  if (a < 0n) a = -a;
  if (b < 0n) b = -b;
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}

// "3", "1 / 2" (an expression-ready fraction).
const fractionText = (f) => (f.isInteger() ? String(f.numerator) : `${f.numerator} / ${f.denominator}`);

export class Polynomial {
  /** `coefficients` lists the constant term first. Entries may be Fractions, BigInts, numbers or strings. */
  constructor(coefficients = []) {
    if (!Array.isArray(coefficients)) throw new TypeError('Expected an array of coefficients');
    const list = coefficients.map((c) => Fraction.from(c));
    while (list.length > 0 && list[list.length - 1].isZero()) list.pop();
    this.coefficients = Object.freeze(list);
    Object.freeze(this);
  }

  static constant(value) {
    return new Polynomial([value]);
  }

  /** The polynomial `x`. */
  static x() {
    return new Polynomial([0n, 1n]);
  }

  /** The monic polynomial with exactly these roots, each repeated as often as it is listed. */
  static fromRoots(roots) {
    if (!Array.isArray(roots)) throw new TypeError('Expected an array of roots');
    let result = Polynomial.constant(1n);
    for (const root of roots) result = result.mul(new Polynomial([Fraction.from(root).neg(), 1n]));
    return result;
  }

  /**
   * Expands an expression written with + - * unary minus, parentheses, `^` with a small
   * non-negative integer exponent, and division by a nonzero constant.
   * `variable` is the indeterminate; any other name must be given a value in `vars`.
   */
  static parse(text, variable = 'x', vars = {}) {
    if (typeof text !== 'string') throw new TypeError('Expected a string');
    return Polynomial.fromAst(parse(text), variable, vars);
  }

  static fromAst(ast, variable = 'x', vars = {}) {
    checkName(variable);
    if (vars === null || typeof vars !== 'object') throw new TypeError('Expected vars to be an object');
    const build = (node) => {
      switch (node?.type) {
        case 'num':
          return Polynomial.constant(Fraction.from(node.raw ?? node.value));
        case 'var': {
          if (node.name === variable) return Polynomial.x();
          if (Object.hasOwn(vars, node.name)) return Polynomial.constant(Fraction.from(vars[node.name]));
          throw new CalcError(`Unknown variable "${node.name}" (the polynomial variable is "${variable}")`);
        }
        case 'unary':
          return node.op === '-' ? build(node.arg).neg() : build(node.arg);
        case 'binary': {
          const left = build(node.left);
          const right = build(node.right);
          switch (node.op) {
            case '+': return left.add(right);
            case '-': return left.sub(right);
            case '*': return left.mul(right);
            case '/': {
              if (right.degree > 0) throw new CalcError('Cannot divide by a polynomial that is not constant');
              if (right.isZero()) throw new CalcError('Division by zero');
              return left.scale(right.coefficients[0].inverse());
            }
            case '^': {
              const exponent = right.degree <= 0 ? right.coefficient(0) : null;
              if (exponent === null || !exponent.isInteger() || exponent.sign() < 0) {
                throw new CalcError('The exponent must be a non-negative integer constant');
              }
              if (exponent.numerator > BigInt(MAX_POWER)) {
                throw new CalcError(`Exponent ${exponent} is too large (limit ${MAX_POWER})`);
              }
              return left.pow(Number(exponent.numerator));
            }
          }
          throw new CalcError(`Unknown operator "${node.op}"`);
        }
        case 'call':
          throw new CalcError(`Cannot expand a call to "${node.name}": only polynomial expressions are supported`);
      }
      throw new CalcError('Invalid expression tree');
    };
    return build(ast);
  }

  /** The degree; the zero polynomial has degree -Infinity. */
  get degree() {
    return this.coefficients.length === 0 ? -Infinity : this.coefficients.length - 1;
  }

  /** The coefficient of x^k (zero beyond the degree). */
  coefficient(k) {
    return this.coefficients[k] ?? ZERO;
  }

  get leadingCoefficient() {
    return this.coefficients.length === 0 ? ZERO : this.coefficients[this.coefficients.length - 1];
  }

  isZero() {
    return this.coefficients.length === 0;
  }

  equals(other) {
    return (
      other instanceof Polynomial &&
      other.coefficients.length === this.coefficients.length &&
      this.coefficients.every((c, i) => c.equals(other.coefficients[i]))
    );
  }

  neg() {
    return new Polynomial(this.coefficients.map((c) => c.neg()));
  }

  add(other) {
    const n = Math.max(this.coefficients.length, other.coefficients.length);
    return new Polynomial(Array.from({ length: n }, (_, i) => this.coefficient(i).add(other.coefficient(i))));
  }

  sub(other) {
    return this.add(other.neg());
  }

  /** Multiplies every coefficient by a rational constant. */
  scale(factor) {
    const k = Fraction.from(factor);
    return new Polynomial(this.coefficients.map((c) => c.mul(k)));
  }

  mul(other) {
    if (this.isZero() || other.isZero()) return new Polynomial([]);
    checkDegree(this.degree + other.degree);
    const out = Array.from({ length: this.coefficients.length + other.coefficients.length - 1 }, () => ZERO);
    this.coefficients.forEach((a, i) => {
      if (a.isZero()) return;
      other.coefficients.forEach((b, j) => {
        out[i + j] = out[i + j].add(a.mul(b));
      });
    });
    return new Polynomial(out);
  }

  pow(exponent) {
    if (!Number.isInteger(exponent) || exponent < 0) throw new RangeError('Expected a non-negative integer exponent');
    if (this.degree > 0) checkDegree(this.degree * exponent);
    let result = Polynomial.constant(1n);
    let base = this;
    for (let n = exponent; n > 0; n = Math.floor(n / 2)) {
      if (n % 2 === 1) result = result.mul(base);
      if (n > 1) base = base.mul(base);
    }
    return result;
  }

  /** Long division: this = quotient * divisor + remainder, with remainder of lower degree than divisor. */
  divmod(divisor) {
    if (divisor.isZero()) throw new RangeError('Cannot divide a polynomial by zero');
    const lead = divisor.leadingCoefficient;
    const dd = divisor.degree;
    let remainder = this.coefficients.slice();
    const quotient = Array.from({ length: Math.max(this.coefficients.length - dd, 0) }, () => ZERO);
    for (let k = remainder.length - 1; k >= dd; k--) {
      if (remainder[k].isZero()) continue;
      const q = remainder[k].div(lead);
      quotient[k - dd] = q;
      divisor.coefficients.forEach((c, i) => {
        remainder[k - dd + i] = remainder[k - dd + i].sub(q.mul(c));
      });
    }
    return { quotient: new Polynomial(quotient), remainder: new Polynomial(remainder) };
  }

  /** this(other(x)). */
  compose(other) {
    let result = new Polynomial([]);
    for (let i = this.coefficients.length - 1; i >= 0; i--) {
      result = result.mul(other).add(Polynomial.constant(this.coefficients[i]));
    }
    return result;
  }

  /** The exact value at x (a Fraction, BigInt, number or string), by Horner's rule. */
  evaluate(x) {
    const point = Fraction.from(x);
    let result = ZERO;
    for (let i = this.coefficients.length - 1; i >= 0; i--) result = result.mul(point).add(this.coefficients[i]);
    return result;
  }

  derivative() {
    return new Polynomial(this.coefficients.slice(1).map((c, i) => c.mul(BigInt(i + 1))));
  }

  /** The antiderivative with constant term zero. */
  integral() {
    return new Polynomial([0n, ...this.coefficients.map((c, i) => c.div(new Fraction(BigInt(i + 1))))]);
  }

  /** Divides by the leading coefficient so the leading coefficient is 1 (zero stays zero). */
  monic() {
    return this.isZero() ? this : this.scale(this.leadingCoefficient.inverse());
  }

  /** The greatest common divisor, normalized to be monic (zero when both are zero). */
  gcd(other) {
    let a = this;
    let b = other;
    while (!b.isZero()) [a, b] = [b, a.divmod(b).remainder];
    return a.monic();
  }

  /**
   * The positive rational c such that this / c has coprime integer coefficients
   * (gcd of the numerators over the lcm of the denominators). Zero for the zero polynomial.
   */
  content() {
    if (this.isZero()) return ZERO;
    let g = 0n;
    let l = 1n;
    for (const c of this.coefficients) {
      g = bigGcd(g, c.numerator);
      l = (l / bigGcd(l, c.denominator)) * c.denominator;
    }
    return new Fraction(g, l);
  }

  /** this divided by its content: integer coefficients with no common factor. */
  primitive() {
    return this.isZero() ? this : this.scale(this.content().inverse());
  }

  /** The monic product of the distinct irreducible factors, each taken once (removes repeated roots). */
  squareFree() {
    if (this.isZero()) return this;
    return this.divmod(this.gcd(this.derivative())).quotient.monic();
  }

  /**
   * Every rational root as { root: Fraction, multiplicity }, ascending, found with the rational root
   * theorem and verified exactly. Roots that are irrational or complex are not reported.
   */
  rationalRoots() {
    if (this.isZero()) throw new RangeError('The zero polynomial has every number as a root');
    const roots = [];
    let zeros = 0;
    while (this.coefficients[zeros].isZero()) zeros++;
    if (zeros > 0) roots.push({ root: ZERO, multiplicity: zeros });
    let current = new Polynomial(this.coefficients.slice(zeros)).primitive();
    if (current.degree > 0) {
      const lowest = current.coefficients[0].numerator;
      const highest = current.leadingCoefficient.numerator;
      const ps = divisors(lowest < 0n ? -lowest : lowest);
      const qs = divisors(highest < 0n ? -highest : highest);
      if (ps.length * qs.length > MAX_CANDIDATES) {
        throw new RangeError('Too many candidate roots to test: the leading and constant coefficients have too many divisors');
      }
      const candidates = [];
      for (const p of ps) {
        for (const q of qs) {
          if (bigGcd(p, q) !== 1n) continue;
          candidates.push(new Fraction(p, q), new Fraction(-p, q));
        }
      }
      candidates.sort((a, b) => a.compare(b));
      for (const root of candidates) {
        if (current.degree < 1) break;
        let multiplicity = 0;
        const linear = new Polynomial([root.neg(), 1n]);
        while (current.degree >= 1 && current.evaluate(root).isZero()) {
          current = current.divmod(linear).quotient;
          multiplicity++;
        }
        if (multiplicity > 0) roots.push({ root, multiplicity });
      }
    }
    return roots.sort((a, b) => a.root.compare(b.root));
  }

  /**
   * Splits off the rational roots: this = content * product((x - root)^multiplicity) * rest, where
   * content is the leading coefficient and rest is monic with no rational roots (1 if none remain).
   */
  factorLinear() {
    const factors = this.rationalRoots();
    let rest = this;
    for (const { root, multiplicity } of factors) {
      rest = rest.divmod(new Polynomial([root.neg(), 1n]).pow(multiplicity)).quotient;
    }
    return { content: this.leadingCoefficient, factors, rest: rest.monic() };
  }

  /**
   * A factored form as expression text, e.g. "2 * (x - 1) * (x ^ 2 + 1)". Linear factors have integer
   * coefficients, and the text parses back (Polynomial.parse) to this polynomial.
   */
  factorString(variable = 'x') {
    checkName(variable);
    if (this.isZero()) return '0';
    const { content, factors, rest } = this.factorLinear();
    const parts = []; // { text, power } with text unparenthesized
    let constant = content;
    for (const { root, multiplicity } of factors) {
      // x - p/q  =  (q x - p) / q: keep the integer factor and move 1/q into the constant.
      const linear = new Polynomial([-root.numerator, root.denominator]);
      constant = constant.div(new Fraction(root.denominator).pow(multiplicity));
      parts.push({ text: linear.toString(variable), power: multiplicity });
    }
    if (rest.degree > 0) {
      // Print the rest with integer coefficients too, again moving the scale into the constant.
      constant = constant.mul(rest.content());
      parts.push({ text: rest.primitive().toString(variable), power: 1 });
    }
    if (parts.length === 0) return fractionText(constant);
    const alone = parts.length === 1 && constant.equals(ONE) && parts[0].power === 1;
    const render = ({ text, power }) => {
      const wrapped = text.includes(' ') && !alone ? `(${text})` : text;
      return power === 1 ? wrapped : `${wrapped} ^ ${power}`;
    };
    const body = parts.map(render).join(' * ');
    if (constant.equals(ONE)) return body;
    if (constant.equals(ONE.neg())) return `-${body}`;
    const head = constant.isInteger() ? String(constant.numerator) : `(${fractionText(constant)})`;
    return `${head} * ${body}`;
  }

  /** Highest power first, e.g. "x ^ 2 / 4 + x / 2 + 1 / 4". The result parses back to the same polynomial. */
  toString(variable = 'x') {
    checkName(variable);
    if (this.isZero()) return '0';
    let text = '';
    for (let k = this.coefficients.length - 1; k >= 0; k--) {
      const c = this.coefficients[k];
      if (c.isZero()) continue;
      const a = c.abs();
      const v = k === 1 ? variable : `${variable} ^ ${k}`;
      let term;
      if (k === 0) term = fractionText(a);
      else if (a.equals(ONE)) term = v;
      else if (a.isInteger()) term = `${a.numerator} * ${v}`;
      else if (a.numerator === 1n) term = `${v} / ${a.denominator}`;
      else term = `${a.numerator} * ${v} / ${a.denominator}`;
      if (text === '') text = c.sign() < 0 ? `-${term}` : term;
      else text += c.sign() < 0 ? ` - ${term}` : ` + ${term}`;
    }
    return text;
  }

  /** The AST of toString(), usable with evaluate() and unparse(). */
  toAst(variable = 'x') {
    return parse(this.toString(variable));
  }
}

/** Expands a polynomial expression to descending-power text, e.g. expand("(x + 1) ^ 2") is "x ^ 2 + 2 * x + 1". */
export function expand(text, variable = 'x', vars = {}) {
  return Polynomial.parse(text, variable, vars).toString(variable);
}
