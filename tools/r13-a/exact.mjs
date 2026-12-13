// Exact-rational arithmetic backend for the evaluator (see evaluator.mjs).
// Every operation takes and returns Fractions.

import { CalcError } from './errors.mjs';
import { Fraction, MAX_EXACT_EXPONENT } from './fraction.mjs';

function isqrt(n) {
  if (n < 2n) return n;
  let x = 1n << BigInt((n.toString(2).length + 1) >> 1); // 2^ceil(bits/2) >= sqrt(n)
  for (;;) {
    const y = (x + n / x) >> 1n;
    if (y >= x) return x;
    x = y;
  }
}

function noExactValue(name, args) {
  return new CalcError(`"${name}(${args.join(', ')})" has no exact rational value`);
}

export const exactOps = {
  num(node) {
    try {
      // Prefer the literal's source text so long decimals and huge integers stay exact.
      return node.raw === undefined ? Fraction.from(node.value) : Fraction.parse(node.raw);
    } catch (error) {
      if (error instanceof RangeError) throw new CalcError(error.message);
      throw error;
    }
  },

  variable(name, value) {
    if (value instanceof Fraction) return value;
    if (typeof value === 'bigint') return new Fraction(value);
    if (typeof value === 'number' && Number.isFinite(value)) return Fraction.from(value);
    throw new CalcError(`Variable "${name}" is not a number`);
  },

  unary: (op, v) => (op === '-' ? v.neg() : v),

  binary(op, l, r) {
    switch (op) {
      case '+':
        return l.add(r);
      case '-':
        return l.sub(r);
      case '*':
        return l.mul(r);
      case '/':
        if (r.isZero()) throw new CalcError('Division by zero');
        return l.div(r);
      case '^':
        if (!r.isInteger()) throw new CalcError(`Exact mode only supports integer exponents (got ${r})`);
        if (r.numerator > BigInt(MAX_EXACT_EXPONENT) || r.numerator < -BigInt(MAX_EXACT_EXPONENT)) {
          throw new CalcError(`Exponent ${r} is too large for exact mode (limit ${MAX_EXACT_EXPONENT})`);
        }
        if (l.isZero() && r.sign() < 0) throw new CalcError('Division by zero');
        return l.pow(r.numerator);
    }
    throw new CalcError(`Unknown operator "${op}"`);
  },

  builtin(name, args) {
    switch (name) {
      case 'min':
        return args.reduce((a, b) => (b.compare(a) < 0 ? b : a));
      case 'max':
        return args.reduce((a, b) => (b.compare(a) > 0 ? b : a));
      case 'sqrt': {
        const [x] = args;
        if (x.sign() >= 0) {
          const n = isqrt(x.numerator);
          const d = isqrt(x.denominator);
          if (n * n === x.numerator && d * d === x.denominator) return new Fraction(n, d);
        }
        throw noExactValue(name, args);
      }
      case 'sin':
        if (args[0].isZero()) return new Fraction(0n);
        throw noExactValue(name, args);
      case 'cos':
        if (args[0].isZero()) return new Fraction(1n);
        throw noExactValue(name, args);
    }
    throw new CalcError(`Function "${name}" is not available in exact mode`);
  },
};
