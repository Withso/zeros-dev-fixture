// Exact polynomials with rational coefficients.
//
//   Polynomial.parse('(x - 1)*(x + 2)^2')   expands an expression (+ - * ^ and constants)
//   Polynomial.from([1, 0, -1])             coefficients from the constant term upwards
//   Polynomial.fromRoots([1, 2, '1/2'])     monic polynomial with those roots
//   add, sub, mul, neg, pow, divmod, mod, gcd, compose, evaluate, derivative, integral,
//   monic, rationalRoots, factor, toString, toFactoredString, equals
//
// Coefficients are Fractions (see rational.mjs), so every result is exact. The
// output of toString() uses calculator syntax ("3*x^2 - (1/2)*x + 1"), which
// Polynomial.parse reads back. Polynomials are immutable.
import { parse } from './parser.mjs';
import { Fraction } from './rational.mjs';
import { divisors, lcm } from './numtheory.mjs';

export class PolynomialError extends Error {
  constructor(message) {
    super(message);
    this.name = 'PolynomialError';
  }
}

const MAX_DEGREE = 2000;
const MAX_EXPONENT = 1000;
const ZERO = new Fraction(0n);
const ONE = new Fraction(1n);

export class Polynomial {
  constructor(coefficients = []) {
    if (!Array.isArray(coefficients)) throw new TypeError('coefficients must be an array');
    const list = coefficients.map((c) => Fraction.from(c));
    while (list.length > 0 && list.at(-1).sign === 0) list.pop();
    if (list.length > MAX_DEGREE + 1) throw new RangeError(`degree must be at most ${MAX_DEGREE}`);
    this.coefficients = Object.freeze(list);
    Object.freeze(this);
  }

  static X = new Polynomial([0, 1]);

  static from(value) {
    if (value instanceof Polynomial) return value;
    if (Array.isArray(value)) return new Polynomial(value);
    if (typeof value === 'string') return Polynomial.parse(value); // an expression, e.g. 'x - 1'
    return new Polynomial([value]); // a constant
  }

  static fromRoots(roots) {
    if (!Array.isArray(roots)) throw new TypeError('roots must be an array');
    return roots.reduce((p, r) => p.mul(new Polynomial([Fraction.from(r).neg(), ONE])), new Polynomial([1]));
  }

  // Expands an expression such as "(x - 1)*(x + 2)^2" or "x^3/2 - 1/3".
  static parse(text, variable = 'x') {
    if (typeof text !== 'string') throw new TypeError('text must be a string');
    if (typeof variable !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(variable)) {
      throw new TypeError('variable must be an identifier');
    }
    return Polynomial.fromAst(parse(text, { raw: true }), variable);
  }

  static fromAst(node, variable = 'x') {
    const go = (n) => {
      switch (n?.type) {
        case 'num':
          return new Polynomial([n.raw ?? String(n.value)]);
        case 'var':
          if (n.name !== variable) {
            throw new PolynomialError(`Unknown variable "${n.name}" (the polynomial variable is "${variable}")`);
          }
          return Polynomial.X;
        case 'unary':
          return n.op === '-' ? go(n.operand).neg() : go(n.operand);
        case 'call':
          throw new PolynomialError(`Function "${n.name}" is not allowed in a polynomial`);
        case 'def':
          throw new PolynomialError('A function definition is not a polynomial');
        case 'binary': {
          const l = go(n.left);
          const r = go(n.right);
          switch (n.op) {
            case '+': return l.add(r);
            case '-': return l.sub(r);
            case '*': return l.mul(r);
            case '/':
              if (r.degree > 0 || r.isZero) throw new PolynomialError('A polynomial can only be divided by a nonzero constant');
              return l.mul(new Polynomial([ONE.div(r.coefficients[0])]));
            case '^': {
              const e = r.degree <= 0 && !r.isZero ? r.coefficients[0] : r.isZero ? ZERO : undefined;
              if (e === undefined || !e.isInteger || e.sign < 0) {
                throw new PolynomialError('The exponent must be a non-negative integer constant');
              }
              if (e.num > BigInt(MAX_EXPONENT)) throw new PolynomialError(`The exponent must be at most ${MAX_EXPONENT}`);
              return l.pow(Number(e.num));
            }
            default:
              throw new PolynomialError(`Unknown operator "${n.op}"`);
          }
        }
        default:
          throw new TypeError('Not an AST node');
      }
    };
    return go(node);
  }

  // The degree, or -1 for the zero polynomial.
  get degree() {
    return this.coefficients.length - 1;
  }

  get isZero() {
    return this.coefficients.length === 0;
  }

  get leading() {
    return this.isZero ? ZERO : this.coefficients.at(-1);
  }

  coefficient(i) {
    return this.coefficients[i] ?? ZERO;
  }

  neg() {
    return new Polynomial(this.coefficients.map((c) => c.neg()));
  }

  add(other) {
    const o = Polynomial.from(other);
    const n = Math.max(this.coefficients.length, o.coefficients.length);
    return new Polynomial(Array.from({ length: n }, (_, i) => this.coefficient(i).add(o.coefficient(i))));
  }

  sub(other) {
    return this.add(Polynomial.from(other).neg());
  }

  mul(other) {
    const o = Polynomial.from(other);
    if (this.isZero || o.isZero) return new Polynomial();
    if (this.degree + o.degree > MAX_DEGREE) throw new RangeError(`degree must be at most ${MAX_DEGREE}`);
    const out = Array(this.coefficients.length + o.coefficients.length - 1).fill(ZERO);
    this.coefficients.forEach((a, i) => {
      if (a.sign === 0) return;
      o.coefficients.forEach((b, j) => {
        out[i + j] = out[i + j].add(a.mul(b));
      });
    });
    return new Polynomial(out);
  }

  pow(n) {
    if (!Number.isInteger(n) || n < 0) throw new RangeError('exponent must be a non-negative integer');
    let result = new Polynomial([1]);
    let base = this;
    let e = n;
    while (e > 0) {
      if (e & 1) result = result.mul(base);
      e >>= 1;
      if (e > 0) base = base.mul(base);
    }
    return result;
  }

  // Polynomial long division: this = quotient * other + remainder, deg(remainder) < deg(other).
  divmod(other) {
    const d = Polynomial.from(other);
    if (d.isZero) throw new RangeError('Division by the zero polynomial');
    const r = [...this.coefficients];
    const q = Array(Math.max(0, r.length - d.coefficients.length + 1)).fill(ZERO);
    while (r.length >= d.coefficients.length && r.length > 0) {
      const factor = r.at(-1).div(d.leading);
      const shift = r.length - d.coefficients.length;
      q[shift] = factor;
      d.coefficients.forEach((c, i) => {
        r[shift + i] = r[shift + i].sub(factor.mul(c));
      });
      r.pop(); // the leading term cancels exactly
      while (r.length > 0 && r.at(-1).sign === 0) r.pop();
    }
    return { quotient: new Polynomial(q), remainder: new Polynomial(r) };
  }

  mod(other) {
    return this.divmod(other).remainder;
  }

  monic() {
    return this.isZero ? this : new Polynomial(this.coefficients.map((c) => c.div(this.leading)));
  }

  // Greatest common divisor over the rationals (monic; zero if both are zero).
  gcd(other) {
    let a = this;
    let b = Polynomial.from(other);
    while (!b.isZero) [a, b] = [b, a.mod(b)];
    return a.monic();
  }

  // this(other(x))
  compose(other) {
    const q = Polynomial.from(other);
    return this.coefficients.reduceRight((acc, c) => acc.mul(q).add(c), new Polynomial());
  }

  // Exact value at x (a Fraction, BigInt, number or fraction text), by Horner's rule.
  evaluate(x) {
    const v = Fraction.from(x);
    return this.coefficients.reduceRight((acc, c) => acc.mul(v).add(c), ZERO);
  }

  derivative() {
    return new Polynomial(this.coefficients.slice(1).map((c, i) => c.mul(i + 1)));
  }

  // The antiderivative with constant term 0.
  integral() {
    return new Polynomial([0, ...this.coefficients.map((c, i) => c.div(i + 1))]);
  }

  // All rational roots with multiplicities, ascending: [{ root: Fraction, multiplicity }].
  rationalRoots() {
    if (this.isZero) throw new PolynomialError('The zero polynomial has every number as a root');
    const found = [];
    let p = this;
    let zeros = 0;
    while (p.coefficient(zeros).sign === 0) zeros++;
    if (zeros > 0) {
      found.push({ root: ZERO, multiplicity: zeros });
      p = new Polynomial(p.coefficients.slice(zeros));
    }
    if (p.degree >= 1) {
      // Rational root theorem on the integer polynomial: root = +-a/b with a | constant term, b | leading term.
      const scale = lcm(...p.coefficients.map((c) => c.den));
      const ints = p.coefficients.map((c) => (c.num * scale) / c.den);
      const abs = (n) => (n < 0n ? -n : n);
      const seen = new Set();
      for (const a of divisors(abs(ints[0]))) {
        for (const b of divisors(abs(ints.at(-1)))) {
          for (const sign of [1n, -1n]) {
            const candidate = new Fraction(sign * a, b);
            const key = candidate.toString();
            if (seen.has(key)) continue;
            seen.add(key);
            if (p.evaluate(candidate).sign !== 0) continue;
            const linear = new Polynomial([candidate.neg(), ONE]);
            let multiplicity = 0;
            for (;;) {
              const { quotient, remainder } = p.divmod(linear);
              if (!remainder.isZero) break;
              p = quotient;
              multiplicity++;
            }
            found.push({ root: candidate, multiplicity });
          }
        }
      }
    }
    return found.sort((x, y) => x.root.cmp(y.root));
  }

  // content * product of factors^multiplicity: every linear factor with a rational root,
  // plus (when its degree is above 0) one monic cofactor that has no rational roots. The
  // cofactor may still split into higher-degree pieces (x^4 + 4 = (x^2+2x+2)(x^2-2x+2)).
  factor() {
    if (this.isZero) throw new PolynomialError('The zero polynomial cannot be factored');
    const content = this.leading;
    let rest = this.monic();
    const factors = [];
    for (const { root, multiplicity } of this.rationalRoots()) {
      const poly = new Polynomial([root.neg(), ONE]);
      factors.push({ poly, multiplicity });
      rest = rest.divmod(poly.pow(multiplicity)).quotient;
    }
    if (rest.degree > 0) factors.push({ poly: rest, multiplicity: 1 });
    return { content, factors };
  }

  toFactoredString(variable = 'x') {
    const { content, factors } = this.factor();
    const parts = factors.map(({ poly, multiplicity }) => {
      const text = poly.toString(variable);
      return multiplicity > 1 ? `(${text})^${multiplicity}` : `(${text})`;
    });
    if (factors.length === 0) return content.toString();
    if (content.equals(1) && parts.length === 1 && factors[0].multiplicity === 1) return factors[0].poly.toString(variable);
    const prefix = content.equals(1) ? '' : content.equals(-1) ? '-' : `${content.isInteger ? content : `(${content})`}*`;
    return prefix + parts.join('*');
  }

  equals(other) {
    const o = Polynomial.from(other);
    return this.coefficients.length === o.coefficients.length && this.coefficients.every((c, i) => c.equals(o.coefficients[i]));
  }

  // "x^3 - 2*x + (1/2)", highest power first; parseable by Polynomial.parse.
  toString(variable = 'x') {
    if (this.isZero) return '0';
    let out = '';
    for (let i = this.degree; i >= 0; i--) {
      const c = this.coefficients[i];
      if (c.sign === 0) continue;
      const magnitude = c.abs();
      const power = i === 0 ? '' : i === 1 ? variable : `${variable}^${i}`;
      let body;
      if (i === 0) body = magnitude.toString();
      else if (magnitude.equals(1)) body = power;
      else body = `${magnitude.isInteger ? magnitude : `(${magnitude})`}*${power}`;
      out += out === '' ? (c.sign < 0 ? '-' : '') + body : ` ${c.sign < 0 ? '-' : '+'} ${body}`;
    }
    return out;
  }

  toJSON() {
    return this.coefficients.map(String);
  }
}
