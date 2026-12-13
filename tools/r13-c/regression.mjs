// Exact least-squares regression and correlation over rational data.
//
//   fit([[1, 2], [2, 4], [3, 7]])          best-fit line (degree 1 by default)
//   fit(points, 2)                         best-fit parabola; any degree up to 20
//   fit.polynomial, fit.coefficients       the fitted Polynomial / Fractions (constant term first)
//   fit.predict(x), fit.residuals()        exact values at x / y - fit(x) for every point
//   fit.sse, fit.sst, fit.rSquared         exact error sums and coefficient of determination
//   covariance(xs, ys), correlation(xs, ys), meanOf(values)
//   parsePoints('1,2; 2,4; 3,7')           text -> array of [x, y] pairs
//
// The normal equations are solved with exact fractions (matrix.mjs), so there is no
// rounding: fitting points that lie on a line returns that line with r^2 = 1.
// Only `correlation` is approximate (it needs a square root).
import { Fraction } from './rational.mjs';
import { Matrix } from './matrix.mjs';
import { Polynomial } from './polynomial.mjs';

export class RegressionError extends Error {
  constructor(message) {
    super(message);
    this.name = 'RegressionError';
  }
}

export const MAX_POINTS = 10_000;
export const MAX_DEGREE = 20;

const ZERO = new Fraction(0n);
const sum = (values) => values.reduce((a, b) => a.add(b), ZERO);

function toFractions(values, label) {
  if (!Array.isArray(values)) throw new TypeError(`${label} must be an array`);
  return values.map((v) => Fraction.from(v));
}

function toPoints(points) {
  if (!Array.isArray(points)) throw new TypeError('points must be an array of [x, y] pairs');
  if (points.length > MAX_POINTS) throw new RangeError(`At most ${MAX_POINTS} points are supported`);
  return points.map((p) => {
    if (!Array.isArray(p) || p.length !== 2) throw new TypeError('each point must be an [x, y] pair');
    return [Fraction.from(p[0]), Fraction.from(p[1])];
  });
}

export function meanOf(values) {
  const v = toFractions(values, 'values');
  if (v.length === 0) throw new RegressionError('Cannot take the mean of no values');
  return sum(v).div(v.length);
}

function pairedSeries(xs, ys) {
  const x = toFractions(xs, 'xs');
  const y = toFractions(ys, 'ys');
  if (x.length !== y.length) throw new RegressionError(`xs has ${x.length} values but ys has ${y.length}`);
  if (x.length === 0) throw new RegressionError('At least one point is needed');
  return [x, y];
}

// Exact covariance. Population (divide by n) by default; { sample: true } divides by n - 1.
export function covariance(xs, ys, { sample = false } = {}) {
  const [x, y] = pairedSeries(xs, ys);
  const n = x.length;
  if (sample && n < 2) throw new RegressionError('The sample covariance needs at least two points');
  const mx = meanOf(x);
  const my = meanOf(y);
  return sum(x.map((v, i) => v.sub(mx).mul(y[i].sub(my)))).div(sample ? n - 1 : n);
}

// Exact squared Pearson correlation r^2 = cov^2 / (var x * var y).
export function correlationSquared(xs, ys) {
  const cov = covariance(xs, ys);
  const vx = covariance(xs, xs);
  const vy = covariance(ys, ys);
  if (vx.sign === 0 || vy.sign === 0) throw new RegressionError('The correlation is undefined when a series is constant');
  return cov.mul(cov).div(vx.mul(vy));
}

// Pearson correlation coefficient in [-1, 1] (a double; the sign follows the covariance).
export function correlation(xs, ys) {
  const r = Math.sqrt(correlationSquared(xs, ys).toNumber());
  return covariance(xs, ys).sign < 0 ? -r : r;
}

export class Fit {
  constructor(points, degree) {
    this.points = Object.freeze(points.map((p) => Object.freeze([...p])));
    this.degree = degree;
    const size = degree + 1;
    // Normal equations: (V^T V) c = V^T y with V the Vandermonde matrix.
    const power = (x, k) => x.pow(k);
    const moments = Array.from({ length: 2 * size - 1 }, (_, k) => sum(points.map(([x]) => power(x, k))));
    const gram = Array.from({ length: size }, (_, i) => Array.from({ length: size }, (_, j) => moments[i + j]));
    const rhs = Array.from({ length: size }, (_, i) => sum(points.map(([x, y]) => y.mul(power(x, i)))));
    let solution;
    try {
      solution = new Matrix(gram).solve(rhs);
    } catch (e) {
      if (e instanceof RangeError && /singular/.test(e.message)) {
        throw new RegressionError(`A degree ${degree} fit needs at least ${size} distinct x values`);
      }
      throw e;
    }
    this.coefficients = Object.freeze(Array.from({ length: size }, (_, i) => solution.get(i, 0)));
    this.polynomial = new Polynomial(this.coefficients);
    const ys = points.map(([, y]) => y);
    const my = meanOf(ys);
    this.sse = sum(points.map(([x, y]) => y.sub(this.predict(x)).pow(2)));
    this.sst = sum(ys.map((y) => y.sub(my).pow(2)));
    this.rSquared = this.sst.sign === 0 ? new Fraction(1n) : new Fraction(1n).sub(this.sse.div(this.sst));
    Object.freeze(this);
  }

  // Exact value of the fitted polynomial at x (Horner's rule).
  predict(x) {
    const v = Fraction.from(x);
    return this.coefficients.reduceRight((acc, c) => acc.mul(v).add(c), ZERO);
  }

  residuals() {
    return this.points.map(([x, y]) => y.sub(this.predict(x)));
  }

  // "y = 5/2*x - 2/3" style text in calculator syntax.
  toString() {
    return `y = ${this.polynomial.toString('x')}`;
  }

  toJSON() {
    return {
      degree: this.degree,
      equation: this.toString(),
      coefficients: this.coefficients.map(String),
      rSquared: this.rSquared.toString(),
    };
  }
}

export function fit(points, degree = 1) {
  if (!Number.isInteger(degree) || degree < 0 || degree > MAX_DEGREE) {
    throw new RangeError(`degree must be an integer from 0 to ${MAX_DEGREE}`);
  }
  const pts = toPoints(points);
  if (pts.length === 0) throw new RegressionError('At least one point is needed');
  return new Fit(pts, degree);
}

// "1,2; 2,4; 3,7", "(1, 2) (2, 4)", or one "x y" pair per line.
export function parsePoints(text) {
  if (typeof text !== 'string') throw new TypeError('text must be a string');
  const chunks = text
    .replace(/\)\s*\(/g, ';')
    .split(/[;\n]/)
    .map((c) => c.replace(/[()]/g, '').trim())
    .filter((c) => c !== '');
  if (chunks.length === 0) throw new SyntaxError('No points given');
  return chunks.map((chunk) => {
    const parts = chunk.split(/[\s,]+/).filter(Boolean);
    if (parts.length !== 2) throw new SyntaxError(`Invalid point "${chunk}" (expected "x, y")`);
    return parts.map((p) => Fraction.parse(p));
  });
}
