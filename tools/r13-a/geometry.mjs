// Exact plane geometry with rational coordinates.
//
//   Point.from([1, 2]) / Point.from({ x: 1, y: 2 })        every function accepts these forms
//   orientation(a, b, c)                                    +1 left turn, -1 right turn, 0 collinear
//   distance2(a, b) exact; distance(a, b) floating point
//   signedArea / polygonArea / centroid / isConvex          polygons are arrays of points, in order
//   convexHull(points)                                      counter-clockwise, no collinear points
//   pointInPolygon(p, polygon)                              'inside' | 'boundary' | 'outside'
//   segmentIntersection(a, b, c, d), lineIntersection(a, b, c, d)
//   circumcircle(a, b, c)                                   { center, radius2 }

import { Fraction } from './fraction.mjs';

const ZERO = new Fraction(0n);
const HALF = new Fraction(1n, 2n);

export class Point {
  constructor(x, y) {
    this.x = Fraction.from(x);
    this.y = Fraction.from(y);
    Object.freeze(this);
  }

  /** From a Point, an [x, y] pair or an { x, y } object. Coordinates may be numbers, strings or Fractions. */
  static from(value) {
    if (value instanceof Point) return value;
    if (Array.isArray(value) && value.length === 2) return new Point(value[0], value[1]);
    if (value !== null && typeof value === 'object' && 'x' in value && 'y' in value) return new Point(value.x, value.y);
    throw new TypeError('Expected a Point, an [x, y] pair or an { x, y } object');
  }

  add(other) {
    const o = Point.from(other);
    return new Point(this.x.add(o.x), this.y.add(o.y));
  }

  sub(other) {
    const o = Point.from(other);
    return new Point(this.x.sub(o.x), this.y.sub(o.y));
  }

  scale(k) {
    const f = Fraction.from(k);
    return new Point(this.x.mul(f), this.y.mul(f));
  }

  equals(other) {
    const o = Point.from(other);
    return this.x.equals(o.x) && this.y.equals(o.y);
  }

  /** Lexicographic order: by x, then by y. Returns -1, 0 or 1. */
  compare(other) {
    const o = Point.from(other);
    return this.x.compare(o.x) || this.y.compare(o.y);
  }

  toString() {
    return `(${this.x}, ${this.y})`;
  }
}

const cross2 = (u, v) => u.x.mul(v.y).sub(u.y.mul(v.x));

/** The cross product (a - o) x (b - o): twice the signed area of the triangle o, a, b. */
export function cross(o, a, b) {
  const p = Point.from(o);
  return cross2(Point.from(a).sub(p), Point.from(b).sub(p));
}

/** +1 if a -> b -> c turns left (counter-clockwise), -1 if it turns right, 0 if the points are collinear. */
export function orientation(a, b, c) {
  return cross(a, b, c).sign();
}

export function distance2(a, b) {
  const d = Point.from(a).sub(Point.from(b));
  return d.x.mul(d.x).add(d.y.mul(d.y));
}

export function distance(a, b) {
  return Math.sqrt(distance2(a, b).toNumber());
}

function polygonPoints(polygon, minimum = 3) {
  if (!Array.isArray(polygon)) throw new TypeError('Expected an array of points');
  if (polygon.length < minimum) throw new RangeError(`Expected at least ${minimum} points, got ${polygon.length}`);
  return polygon.map((p) => Point.from(p));
}

/** The shoelace area: positive for counter-clockwise vertices, negative for clockwise. */
export function signedArea(polygon) {
  const pts = polygonPoints(polygon);
  let twice = ZERO;
  pts.forEach((p, i) => {
    const q = pts[(i + 1) % pts.length];
    twice = twice.add(p.x.mul(q.y)).sub(q.x.mul(p.y));
  });
  return twice.mul(HALF);
}

export function polygonArea(polygon) {
  return signedArea(polygon).abs();
}

/** The sum of the side lengths, as a floating-point number. */
export function perimeter(polygon) {
  const pts = polygonPoints(polygon);
  return pts.reduce((sum, p, i) => sum + distance(p, pts[(i + 1) % pts.length]), 0);
}

/** The centroid (center of mass) of a simple polygon, exact. Throws RangeError for zero area. */
export function centroid(polygon) {
  const pts = polygonPoints(polygon);
  const area = signedArea(pts);
  if (area.isZero()) throw new RangeError('The polygon has zero area');
  let cx = ZERO;
  let cy = ZERO;
  pts.forEach((p, i) => {
    const q = pts[(i + 1) % pts.length];
    const w = p.x.mul(q.y).sub(q.x.mul(p.y));
    cx = cx.add(p.x.add(q.x).mul(w));
    cy = cy.add(p.y.add(q.y).mul(w));
  });
  const k = area.mul(6);
  return new Point(cx.div(k), cy.div(k));
}

/** True if every turn goes the same way (collinear vertices are allowed) and the polygon is not degenerate. */
export function isConvex(polygon) {
  const pts = polygonPoints(polygon);
  let direction = 0;
  for (let i = 0; i < pts.length; i++) {
    const turn = orientation(pts[i], pts[(i + 1) % pts.length], pts[(i + 2) % pts.length]);
    if (turn === 0) continue;
    if (direction === 0) direction = turn;
    else if (turn !== direction) return false;
  }
  return direction !== 0;
}

/** The convex hull, counter-clockwise from the lowest-leftmost point, without collinear points (Andrew's monotone chain). */
export function convexHull(points) {
  if (!Array.isArray(points)) throw new TypeError('Expected an array of points');
  const sorted = points.map((p) => Point.from(p)).sort((a, b) => a.compare(b));
  const unique = sorted.filter((p, i) => i === 0 || !p.equals(sorted[i - 1]));
  if (unique.length < 3) return unique;
  const build = (list) => {
    const chain = [];
    for (const p of list) {
      while (chain.length >= 2 && orientation(chain[chain.length - 2], chain[chain.length - 1], p) <= 0) chain.pop();
      chain.push(p);
    }
    chain.pop();
    return chain;
  };
  const hull = [...build(unique), ...build([...unique].reverse())];
  return hull.length === 0 ? [unique[0], unique[unique.length - 1]] : hull;
}

function onSegment(p, a, b) {
  return (
    orientation(a, b, p) === 0 &&
    p.x.compare(a.x.compare(b.x) < 0 ? a.x : b.x) >= 0 &&
    p.x.compare(a.x.compare(b.x) > 0 ? a.x : b.x) <= 0 &&
    p.y.compare(a.y.compare(b.y) < 0 ? a.y : b.y) >= 0 &&
    p.y.compare(a.y.compare(b.y) > 0 ? a.y : b.y) <= 0
  );
}

/** Whether p lies strictly inside, exactly on the edge of, or outside a simple polygon. */
export function pointInPolygon(p, polygon) {
  const point = Point.from(p);
  const pts = polygonPoints(polygon);
  let inside = false;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    if (onSegment(point, a, b)) return 'boundary';
    if (a.y.compare(point.y) > 0 !== b.y.compare(point.y) > 0) {
      const xCross = a.x.add(point.y.sub(a.y).mul(b.x.sub(a.x)).div(b.y.sub(a.y)));
      if (point.x.compare(xCross) < 0) inside = !inside;
    }
  }
  return inside ? 'inside' : 'outside';
}

/**
 * Where two segments meet: { type: 'point', point }, { type: 'overlap', from, to } for collinear
 * segments sharing a stretch, or { type: 'none' }. Touching at an endpoint counts.
 */
export function segmentIntersection(a, b, c, d) {
  const [p1, p2, p3, p4] = [a, b, c, d].map((p) => Point.from(p));
  const none = { type: 'none' };
  if (p1.equals(p2)) return onSegment(p1, p3, p4) ? { type: 'point', point: p1 } : none;
  if (p3.equals(p4)) return onSegment(p3, p1, p2) ? { type: 'point', point: p3 } : none;
  const r = p2.sub(p1);
  const s = p4.sub(p3);
  const denom = cross2(r, s);
  const between = p3.sub(p1);
  if (!denom.isZero()) {
    const t = cross2(between, s).div(denom);
    const u = cross2(between, r).div(denom);
    const inRange = (v) => v.sign() >= 0 && v.compare(1) <= 0;
    return inRange(t) && inRange(u) ? { type: 'point', point: p1.add(r.scale(t)) } : none;
  }
  if (!cross2(between, r).isZero()) return none; // parallel, not collinear
  const [lo1, hi1] = p1.compare(p2) <= 0 ? [p1, p2] : [p2, p1];
  const [lo2, hi2] = p3.compare(p4) <= 0 ? [p3, p4] : [p4, p3];
  const from = lo1.compare(lo2) >= 0 ? lo1 : lo2;
  const to = hi1.compare(hi2) <= 0 ? hi1 : hi2;
  const order = from.compare(to);
  if (order > 0) return none;
  return order === 0 ? { type: 'point', point: from } : { type: 'overlap', from, to };
}

/** The point where the infinite lines through (a, b) and (c, d) cross, or null if they are parallel or the same line. */
export function lineIntersection(a, b, c, d) {
  const [p1, p2, p3, p4] = [a, b, c, d].map((p) => Point.from(p));
  if (p1.equals(p2) || p3.equals(p4)) throw new RangeError('A line needs two distinct points');
  const r = p2.sub(p1);
  const s = p4.sub(p3);
  const denom = cross2(r, s);
  if (denom.isZero()) return null;
  return p1.add(r.scale(cross2(p3.sub(p1), s).div(denom)));
}

/** The circle through three points: { center, radius2 } (the squared radius, exact). Collinear points throw RangeError. */
export function circumcircle(a, b, c) {
  const [p, q, r] = [a, b, c].map((v) => Point.from(v));
  const d = p.x.mul(q.y.sub(r.y)).add(q.x.mul(r.y.sub(p.y))).add(r.x.mul(p.y.sub(q.y))).mul(2);
  if (d.isZero()) throw new RangeError('The points are collinear: no circle passes through them');
  const sq = (v) => v.x.mul(v.x).add(v.y.mul(v.y));
  const ux = sq(p).mul(q.y.sub(r.y)).add(sq(q).mul(r.y.sub(p.y))).add(sq(r).mul(p.y.sub(q.y))).div(d);
  const uy = sq(p).mul(r.x.sub(q.x)).add(sq(q).mul(p.x.sub(r.x))).add(sq(r).mul(q.x.sub(p.x))).div(d);
  const center = new Point(ux, uy);
  return { center, radius2: distance2(center, p) };
}
