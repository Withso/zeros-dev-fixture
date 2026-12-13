// Polynomials in one variable as coefficient arrays, lowest degree first:
// x^2 - 3*x + 2 is [2, -3, 1]. A polynomial never has trailing zero coefficients, and the
// zero polynomial is [0].
//
// toPolynomial expands a calculator expression (text or syntax tree). Any part of the
// expression that does not mention the variable is simply evaluated, so constants, other
// variables passed in `vars` and calls such as sqrt(4) work; only +, -, *, unary signs, division
// by a constant and powers with a small non-negative integer exponent may involve the variable.
//
// Problems with a polynomial (not a polynomial, division by zero, no convergence) throw
// PolynomialError, a CalcError; arguments of the wrong JavaScript type throw TypeError.

import { parse } from './parser.mjs';
import { evaluate } from './evaluator.mjs';
import { PolynomialError } from './errors.mjs';

const MAX_EXPONENT = 100;
const MAX_DEGREE = 200;

function trim(c) {
  let end = c.length;
  while (end > 1 && c[end - 1] === 0) end--;
  return c.slice(0, end).map((x) => x + 0); // + 0 turns -0 into 0
}

// Validates a coefficient array and returns a trimmed copy.
function coefficients(c, name = 'polynomial') {
  if (!Array.isArray(c)) throw new TypeError(`${name} must be an array of coefficients`);
  if (c.length === 0) throw new PolynomialError(`${name} must have at least one coefficient`);
  if (!c.every((x) => typeof x === 'number' && Number.isFinite(x))) throw new TypeError(`${name} coefficients must be finite numbers`);
  if (c.length > MAX_DEGREE + 1) throw new PolynomialError(`${name} has a degree above ${MAX_DEGREE}`);
  return trim(c);
}

export function polyAdd(a, b) {
  const p = coefficients(a, 'left polynomial');
  const q = coefficients(b, 'right polynomial');
  return trim(Array.from({ length: Math.max(p.length, q.length) }, (_, i) => (p[i] ?? 0) + (q[i] ?? 0)));
}

export function polySubtract(a, b) {
  const p = coefficients(a, 'left polynomial');
  const q = coefficients(b, 'right polynomial');
  return trim(Array.from({ length: Math.max(p.length, q.length) }, (_, i) => (p[i] ?? 0) - (q[i] ?? 0)));
}

export function polyMultiply(a, b) {
  const p = coefficients(a, 'left polynomial');
  const q = coefficients(b, 'right polynomial');
  if (p.length + q.length - 2 > MAX_DEGREE) throw new PolynomialError(`the product would have a degree above ${MAX_DEGREE}`);
  const result = new Array(p.length + q.length - 1).fill(0);
  p.forEach((x, i) => q.forEach((y, j) => { result[i + j] += x * y; }));
  return trim(result);
}

// Long division: a = quotient * b + remainder, with the remainder of lower degree than b.
export function polyDivide(a, b) {
  const p = coefficients(a, 'dividend');
  const q = coefficients(b, 'divisor');
  if (q.length === 1 && q[0] === 0) throw new PolynomialError('division by the zero polynomial');
  if (p.length < q.length) return { quotient: [0], remainder: p };
  const remainder = p.slice();
  const quotient = new Array(p.length - q.length + 1).fill(0);
  const lead = q[q.length - 1];
  for (let i = quotient.length - 1; i >= 0; i--) {
    const factor = remainder[i + q.length - 1] / lead;
    quotient[i] = factor;
    for (let j = 0; j < q.length; j++) remainder[i + j] -= factor * q[j];
    remainder[i + q.length - 1] = 0;
  }
  return { quotient: trim(quotient), remainder: trim(remainder.slice(0, Math.max(1, q.length - 1))) };
}

export function polyDerivative(c) {
  const p = coefficients(c);
  return p.length === 1 ? [0] : trim(p.slice(1).map((x, i) => x * (i + 1)));
}

// The antiderivative with the given constant term (default 0).
export function polyIntegral(c, constant = 0) {
  const p = coefficients(c);
  if (typeof constant !== 'number' || !Number.isFinite(constant)) throw new TypeError('constant must be a finite number');
  if (p.length > MAX_DEGREE) throw new PolynomialError(`the integral would have a degree above ${MAX_DEGREE}`);
  return trim([constant, ...p.map((x, i) => x / (i + 1))]);
}

// Horner's rule.
export function polyEvaluate(c, x) {
  const p = coefficients(c);
  if (typeof x !== 'number') throw new TypeError('x must be a number');
  return p.reduceRight((acc, coefficient) => acc * x + coefficient, 0);
}

const mentions = (node, variable) => {
  switch (node.type) {
    case 'var': return node.name === variable;
    case 'unary': return mentions(node.arg, variable);
    case 'binary': return mentions(node.left, variable) || mentions(node.right, variable);
    case 'call': return node.args.some((arg) => mentions(arg, variable));
    default: return false;
  }
};

function power(base, exponent) {
  let result = [1];
  let square = base;
  for (let e = exponent; e > 0; e >>= 1) {
    if (e & 1) result = polyMultiply(result, square);
    if (e > 1) square = polyMultiply(square, square);
  }
  return result;
}

function expand(node, variable, vars) {
  if (node.type === 'def') throw new PolynomialError('cannot expand a function definition');
  if (!mentions(node, variable)) return [evaluate(node, vars) + 0];
  switch (node.type) {
    case 'var':
      return [0, 1];
    case 'unary': {
      const arg = expand(node.arg, variable, vars);
      return node.op === '-' ? arg.map((x) => 0 - x) : arg;
    }
    case 'binary': {
      const left = expand(node.left, variable, vars);
      if (node.op === '^') {
        if (mentions(node.right, variable)) throw new PolynomialError(`not a polynomial: the exponent contains '${variable}'`);
        const exponent = evaluate(node.right, vars);
        if (!Number.isInteger(exponent) || exponent < 0) throw new PolynomialError(`not a polynomial: the exponent must be a non-negative integer, got ${exponent}`);
        if (exponent > MAX_EXPONENT) throw new PolynomialError(`exponent ${exponent} is above ${MAX_EXPONENT}`);
        return power(left, exponent);
      }
      const right = expand(node.right, variable, vars);
      if (node.op === '+') return polyAdd(left, right);
      if (node.op === '-') return polySubtract(left, right);
      if (node.op === '*') return polyMultiply(left, right);
      if (right.length > 1) throw new PolynomialError(`not a polynomial: cannot divide by an expression containing '${variable}'`);
      if (right[0] === 0) throw new PolynomialError('division by zero');
      return trim(left.map((x) => x / right[0]));
    }
    default:
      throw new PolynomialError(`not a polynomial: function '${node.name}' of '${variable}'`);
  }
}

// Expands an expression (text or syntax tree) into coefficients, lowest degree first.
// Options: { variable = 'x', vars = {} } - values for the other variables.
export function toPolynomial(source, { variable = 'x', vars = {} } = {}) {
  if (typeof variable !== 'string') throw new TypeError('variable must be a string');
  const tree = typeof source === 'string' ? parse(source) : source;
  if (tree === null || typeof tree !== 'object') throw new TypeError('source must be a string or a syntax tree');
  const result = expand(tree, variable, vars);
  if (result.length > MAX_DEGREE + 1) throw new PolynomialError(`the polynomial has a degree above ${MAX_DEGREE}`);
  return result;
}

// Source text in the calculator's canonical style: polyToString([2, -3, 1]) is 'x ^ 2 - 3 * x + 2'.
// Options: variable (default 'x') and ascending (lowest degree first, handy for series).
export function polyToString(c, { variable = 'x', ascending = false } = {}) {
  const p = coefficients(c);
  const degrees = p.map((_, degree) => degree);
  if (!ascending) degrees.reverse();
  let text = '';
  for (const degree of degrees) {
    const coefficient = p[degree];
    if (coefficient === 0 && p.length > 1) continue;
    const size = Math.abs(coefficient);
    const power = degree === 0 ? '' : degree === 1 ? variable : `${variable} ^ ${degree}`;
    const body = degree === 0 ? String(size) : size === 1 ? power : `${size} * ${power}`;
    if (text === '') text = coefficient < 0 ? `-${body}` : body;
    else text += `${coefficient < 0 ? ' - ' : ' + '}${body}`;
  }
  return text;
}

// ---- roots -------------------------------------------------------------------------------

const cmul = ([a, b], [c, d]) => [a * c - b * d, a * d + b * c];
const csub = ([a, b], [c, d]) => [a - c, b - d];
const cdiv = ([a, b], [c, d]) => {
  const m = c * c + d * d;
  return [(a * c + b * d) / m, (b * c - a * d) / m];
};
const cabs = ([a, b]) => Math.hypot(a, b);

function cEvaluate(c, z) {
  let acc = [0, 0];
  for (let i = c.length - 1; i >= 0; i--) {
    acc = cmul(acc, z);
    acc[0] += c[i];
  }
  return acc;
}

// Durand-Kerner iteration on the monic polynomial, then Newton steps to polish each root.
function iterate(p) {
  const n = p.length - 1;
  const lead = p[n];
  const monic = p.map((x) => x / lead);
  const radius = Math.max(Math.abs(monic[0]) ** (1 / n), 1e-3);
  let roots = Array.from({ length: n }, (_, k) => {
    const angle = (2 * Math.PI * k) / n + 0.4;
    return [radius * Math.cos(angle), radius * Math.sin(angle)];
  });
  let settled = false;
  for (let step = 0; step < 1000 && !settled; step++) {
    let change = 0;
    roots = roots.map((z, i) => {
      let denominator = [1, 0];
      roots.forEach((w, j) => { if (j !== i) denominator = cmul(denominator, csub(z, w)); });
      const next = csub(z, cdiv(cEvaluate(monic, z), denominator));
      change = Math.max(change, cabs(csub(next, z)));
      return next;
    });
    settled = change <= 1e-14 * Math.max(1, radius);
  }
  // Repeated roots stop improving long before the step size reaches rounding level, so what
  // counts is a tiny residual relative to the size of the terms.
  const residualSmall = roots.every((z) => {
    const scale = monic.reduce((sum, x, i) => sum + Math.abs(x) * cabs(z) ** i, 0);
    return cabs(cEvaluate(monic, z)) <= 1e-9 * scale;
  });
  if (!residualSmall) throw new PolynomialError('the root search did not converge');
  const derivative = polyDerivative(monic);
  return roots.map((z) => {
    for (let step = 0; step < 5; step++) {
      const slope = cEvaluate(derivative, z);
      if (cabs(slope) < 1e-12) break;
      const next = csub(z, cdiv(cEvaluate(monic, z), slope));
      if (cabs(csub(next, z)) > 1e-6 * Math.max(1, cabs(z))) break; // a multiple root: Newton would wander
      z = next;
    }
    return z;
  });
}

// Every root of a polynomial, repeated by multiplicity, as { re, im } sorted by re then im.
// A part that is within rounding noise of zero relative to the other part is returned as 0. A root of
// multiplicity m is only accurate to about the m-th root of the machine epsilon (1e-5 for a
// triple root), and may then come back with a tiny imaginary part.
export function polyRoots(c) {
  const p = coefficients(c);
  if (p.length === 1) {
    if (p[0] === 0) throw new PolynomialError('every number is a root of the zero polynomial');
    return [];
  }
  let zeros = 0;
  while (p[zeros] === 0) zeros++;
  const q = p.slice(zeros);
  const found = Array.from({ length: zeros }, () => [0, 0]);
  if (q.length === 2) {
    found.push([-q[0] / q[1], 0]);
  } else if (q.length === 3) {
    const [c0, b, a] = [q[0], q[1], q[2]];
    const disc = b * b - 4 * a * c0;
    if (disc >= 0) {
      const t = -(b + Math.sign(b || 1) * Math.sqrt(disc)) / 2;
      found.push([t / a, 0], [t === 0 ? 0 : c0 / t, 0]);
    } else {
      found.push([-b / (2 * a), Math.sqrt(-disc) / (2 * Math.abs(a))], [-b / (2 * a), -Math.sqrt(-disc) / (2 * Math.abs(a))]);
    }
  } else if (q.length > 3) {
    found.push(...iterate(q));
  }
  return found
    .map(([re, im]) => ({
      re: Math.abs(re) <= 1e-9 * Math.max(1, Math.abs(im)) ? 0 : re,
      im: Math.abs(im) <= 1e-9 * Math.max(1, Math.abs(re)) ? 0 : im,
    }))
    .sort((x, y) => x.re - y.re || x.im - y.im);
}
