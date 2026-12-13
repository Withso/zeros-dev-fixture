import test from 'node:test';
import assert from 'node:assert/strict';
import {
  Point, cross, orientation, distance, distance2, signedArea, polygonArea, perimeter, centroid, isConvex, convexHull,
  pointInPolygon, segmentIntersection, lineIntersection, circumcircle, Fraction,
} from './calc.mjs';

const SQUARE = [[0, 0], [4, 0], [4, 4], [0, 4]];
const pts = (list) => list.map(String);

function rng(seed) {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
}
const randomPoint = (next, range = 10) => [Math.floor(next() * (2 * range + 1)) - range, Math.floor(next() * (2 * range + 1)) - range];

test('Point.from accepts arrays, objects, strings and Points, and is immutable', () => {
  assert.equal(String(Point.from([1, 2])), '(1, 2)');
  assert.equal(String(Point.from({ x: '1/2', y: 0.25 })), '(1/2, 1/4)');
  const p = new Point(3, 4);
  assert.equal(Point.from(p), p);
  assert.throws(() => Point.from([1]), TypeError);
  assert.throws(() => Point.from(5), TypeError);
  assert.throws(() => Point.from(null), TypeError);
  assert.throws(() => { p.x = Fraction.parse('9'); }, TypeError);
});

test('Point arithmetic, comparison and equality', () => {
  const a = new Point(1, 2);
  assert.equal(String(a.add([3, 4])), '(4, 6)');
  assert.equal(String(a.sub([3, 4])), '(-2, -2)');
  assert.equal(String(a.scale('1/2')), '(1/2, 1)');
  assert.equal(a.equals([1, 2]), true);
  assert.equal(a.compare([1, 3]), -1);
  assert.equal(a.compare([0, 9]), 1);
  assert.equal(a.compare([1, 2]), 0);
});

test('cross, orientation and distances', () => {
  assert.equal(String(cross([0, 0], [1, 0], [0, 1])), '1');
  assert.equal(orientation([0, 0], [1, 0], [1, 1]), 1);
  assert.equal(orientation([0, 0], [1, 0], [1, -1]), -1);
  assert.equal(orientation([0, 0], [1, 1], [3, 3]), 0);
  assert.equal(String(distance2([0, 0], [3, 4])), '25');
  assert.equal(distance([0, 0], [3, 4]), 5);
  assert.equal(String(distance2(['1/2', 0], [0, 0])), '1/4');
});

test('signedArea is positive counter-clockwise, negative clockwise; polygonArea is absolute', () => {
  assert.equal(String(signedArea(SQUARE)), '16');
  assert.equal(String(signedArea([...SQUARE].reverse())), '-16');
  assert.equal(String(polygonArea([...SQUARE].reverse())), '16');
  assert.equal(String(polygonArea([[0, 0], [3, 0], [0, 4]])), '6');
  assert.equal(String(polygonArea([[0, 0], ['1/2', 0], [0, '1/3']])), '1/12');
});

test('area is exact for an L-shaped concave polygon and ignores the starting vertex', () => {
  const ell = [[0, 0], [4, 0], [4, 2], [2, 2], [2, 4], [0, 4]];
  assert.equal(String(polygonArea(ell)), '12');
  const rotated = [...ell.slice(2), ...ell.slice(0, 2)];
  assert.equal(String(polygonArea(rotated)), '12');
});

test('area, perimeter and centroid validate the polygon', () => {
  assert.throws(() => signedArea([[0, 0], [1, 1]]), /at least 3 points/);
  assert.throws(() => polygonArea('abc'), TypeError);
  assert.throws(() => centroid([[0, 0], [1, 1], [2, 2]]), /zero area/);
  assert.throws(() => perimeter([[0, 0]]), RangeError);
  assert.throws(() => signedArea([[0, 0], [1, 1], 'x']), TypeError);
});

test('perimeter is floating point', () => {
  assert.equal(perimeter(SQUARE), 16);
  assert.equal(perimeter([[0, 0], [3, 0], [0, 4]]), 12);
});

test('centroid is exact', () => {
  assert.equal(String(centroid(SQUARE)), '(2, 2)');
  assert.equal(String(centroid([[0, 0], [3, 0], [0, 3]])), '(1, 1)');
  assert.equal(String(centroid([[0, 0], [4, 0], [4, 2], [2, 2], [2, 4], [0, 4]])), '(5/3, 5/3)');
  assert.equal(String(centroid([...SQUARE].reverse())), '(2, 2)');
});

test('isConvex accepts convex shapes and rejects concave or degenerate ones', () => {
  assert.equal(isConvex(SQUARE), true);
  assert.equal(isConvex([...SQUARE].reverse()), true);
  assert.equal(isConvex([[0, 0], [2, 0], [4, 0], [4, 4], [0, 4]]), true); // a collinear vertex is allowed
  assert.equal(isConvex([[0, 0], [4, 0], [4, 2], [2, 2], [2, 4], [0, 4]]), false);
  assert.equal(isConvex([[0, 0], [1, 1], [2, 2]]), false);
});

test('convexHull drops interior and collinear points and returns a counter-clockwise ring', () => {
  const hull = convexHull([[0, 0], [2, 0], [1, 1], [4, 0], [4, 4], [0, 4], [2, 2], [4, 2]]);
  assert.deepEqual(pts(hull), ['(0, 0)', '(4, 0)', '(4, 4)', '(0, 4)']);
  assert.equal(signedArea(hull).sign(), 1);
});

test('convexHull edge cases: duplicates, few points and collinear input', () => {
  assert.deepEqual(convexHull([]), []);
  assert.deepEqual(pts(convexHull([[1, 1], [1, 1]])), ['(1, 1)']);
  assert.deepEqual(pts(convexHull([[3, 0], [0, 0]])), ['(0, 0)', '(3, 0)']);
  assert.deepEqual(pts(convexHull([[0, 0], [1, 1], [2, 2], [3, 3]])), ['(0, 0)', '(3, 3)']);
  assert.deepEqual(pts(convexHull([[0, 0], [2, 0], [0, 2], [0, 0], [2, 0]])), ['(0, 0)', '(2, 0)', '(0, 2)']);
  assert.throws(() => convexHull(7), TypeError);
});

test('property: the hull is convex and contains every input point', () => {
  const next = rng(31);
  for (let i = 0; i < 40; i++) {
    const cloud = Array.from({ length: 3 + Math.floor(next() * 20) }, () => randomPoint(next));
    const hull = convexHull(cloud);
    if (hull.length < 3) continue;
    assert.equal(isConvex(hull), true);
    assert.equal(signedArea(hull).sign(), 1);
    for (const p of cloud) assert.notEqual(pointInPolygon(p, hull), 'outside', `${p} vs hull ${pts(hull)}`);
    for (let k = 0; k < hull.length; k++) assert.notEqual(orientation(hull[k], hull[(k + 1) % hull.length], hull[(k + 2) % hull.length]), 0);
  }
});

test('property: area and centroid are invariant under translation, and area scales with the square of the factor', () => {
  const next = rng(77);
  for (let i = 0; i < 25; i++) {
    const hull = convexHull(Array.from({ length: 12 }, () => randomPoint(next)));
    if (hull.length < 3) continue;
    const shift = new Point(`${Math.floor(next() * 9) - 4}/3`, Math.floor(next() * 9) - 4);
    const moved = hull.map((p) => p.add(shift));
    assert.equal(polygonArea(moved).equals(polygonArea(hull)), true);
    assert.equal(centroid(moved).equals(centroid(hull).add(shift)), true);
    assert.equal(polygonArea(hull.map((p) => p.scale(3))).equals(polygonArea(hull).mul(9)), true);
  }
});

test('pointInPolygon: inside, boundary (edges and vertices) and outside, for convex and concave shapes', () => {
  assert.equal(pointInPolygon([2, 2], SQUARE), 'inside');
  assert.equal(pointInPolygon([4, 2], SQUARE), 'boundary');
  assert.equal(pointInPolygon([0, 0], SQUARE), 'boundary');
  assert.equal(pointInPolygon([5, 2], SQUARE), 'outside');
  assert.equal(pointInPolygon([2, '4.0001'], SQUARE), 'outside');
  const ell = [[0, 0], [4, 0], [4, 2], [2, 2], [2, 4], [0, 4]];
  assert.equal(pointInPolygon([3, 3], ell), 'outside');
  assert.equal(pointInPolygon([1, 3], ell), 'inside');
  assert.equal(pointInPolygon([3, 1], ell), 'inside');
  assert.equal(pointInPolygon([3, 2], ell), 'boundary');
});

test('pointInPolygon is exact for a point just inside a slanted edge', () => {
  const tri = [[0, 0], [3, 0], [0, 3]];
  assert.equal(pointInPolygon(['1/2', '5/2'], tri), 'boundary'); // 1/2 + 5/2 = 3 lies on the hypotenuse
  assert.equal(pointInPolygon(['1/2', '2'], tri), 'inside');
  assert.equal(pointInPolygon(['3/2', '3/2'], tri), 'boundary');
  assert.equal(pointInPolygon(['3/2', '1499/1000'], tri), 'inside');
  assert.equal(pointInPolygon(['151/100', '3/2'], tri), 'outside');
});

test('segmentIntersection: crossing, touching and missing segments', () => {
  const cross1 = segmentIntersection([0, 0], [4, 4], [0, 4], [4, 0]);
  assert.equal(cross1.type, 'point');
  assert.equal(String(cross1.point), '(2, 2)');
  assert.equal(String(segmentIntersection([0, 0], [2, 0], [1, -1], [1, 5]).point), '(1, 0)');
  assert.equal(String(segmentIntersection([0, 0], [2, 2], [2, 2], [5, 0]).point), '(2, 2)'); // touch at an endpoint
  assert.equal(segmentIntersection([0, 0], [1, 1], [3, 0], [3, 5]).type, 'none');
  assert.equal(segmentIntersection([0, 0], [4, 0], [0, 1], [4, 1]).type, 'none'); // parallel
  assert.equal(String(segmentIntersection([0, 0], [3, 1], [0, 1], [3, 0]).point), '(3/2, 1/2)');
});

test('segmentIntersection: collinear segments overlap, touch or miss', () => {
  const overlap = segmentIntersection([0, 0], [4, 0], [2, 0], [6, 0]);
  assert.equal(overlap.type, 'overlap');
  assert.deepEqual([String(overlap.from), String(overlap.to)], ['(2, 0)', '(4, 0)']);
  assert.equal(String(segmentIntersection([0, 0], [2, 0], [2, 0], [5, 0]).point), '(2, 0)');
  assert.equal(segmentIntersection([0, 0], [1, 0], [2, 0], [3, 0]).type, 'none');
  const reversed = segmentIntersection([4, 4], [0, 0], [1, 1], [3, 3]);
  assert.deepEqual([reversed.type, String(reversed.from), String(reversed.to)], ['overlap', '(1, 1)', '(3, 3)']);
});

test('segmentIntersection handles degenerate (single point) segments', () => {
  assert.equal(String(segmentIntersection([1, 1], [1, 1], [0, 0], [2, 2]).point), '(1, 1)');
  assert.equal(segmentIntersection([1, 2], [1, 2], [0, 0], [2, 2]).type, 'none');
  assert.equal(String(segmentIntersection([0, 0], [2, 2], [1, 1], [1, 1]).point), '(1, 1)');
  assert.equal(String(segmentIntersection([3, 3], [3, 3], [3, 3], [3, 3]).point), '(3, 3)');
});

test('lineIntersection finds the crossing of infinite lines, and null for parallel lines', () => {
  assert.equal(String(lineIntersection([0, 0], [1, 1], [0, 2], [2, 0])), '(1, 1)');
  assert.equal(String(lineIntersection([0, 0], [1, 0], [5, -3], [5, 9])), '(5, 0)');
  assert.equal(String(lineIntersection([0, 0], [3, 1], [0, 1], [3, 0])), '(3/2, 1/2)');
  assert.equal(lineIntersection([0, 0], [1, 1], [0, 1], [1, 2]), null);
  assert.equal(lineIntersection([0, 0], [1, 1], [2, 2], [5, 5]), null);
  assert.throws(() => lineIntersection([1, 1], [1, 1], [0, 0], [1, 0]), /two distinct points/);
});

test('circumcircle: right triangle, equilateral-ish and collinear points', () => {
  const { center, radius2 } = circumcircle([0, 0], [4, 0], [0, 3]);
  assert.equal(String(center), '(2, 3/2)');
  assert.equal(String(radius2), '25/4');
  const c2 = circumcircle([1, 0], [0, 1], [-1, 0]);
  assert.equal(String(c2.center), '(0, 0)');
  assert.equal(String(c2.radius2), '1');
  assert.throws(() => circumcircle([0, 0], [1, 1], [2, 2]), /collinear/);
});

test('property: the circumcenter is equidistant from all three points, and an intersection lies on both lines', () => {
  const next = rng(9);
  let checked = 0;
  for (let i = 0; i < 60; i++) {
    const [a, b, c, d] = Array.from({ length: 4 }, () => randomPoint(next));
    if (orientation(a, b, c) !== 0) {
      const { center, radius2 } = circumcircle(a, b, c);
      for (const p of [a, b, c]) assert.equal(distance2(center, p).equals(radius2), true);
      checked++;
    }
    if (!Point.from(a).equals(b) && !Point.from(c).equals(d)) {
      const hit = lineIntersection(a, b, c, d);
      if (hit !== null) {
        assert.equal(orientation(a, b, hit), 0);
        assert.equal(orientation(c, d, hit), 0);
        checked++;
      }
    }
  }
  assert.ok(checked > 40);
});
