import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Graph, GraphError, Fraction } from './calc.mjs';

const G = (text) => Graph.parse(text);
const S = String;

function randomGraph(seed, { directed = false, nodes = 7, density = 0.3, weights = true } = {}) {
  let state = seed;
  const next = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
  const names = Array.from({ length: nodes }, (_, i) => `n${i}`);
  const edges = [];
  for (let i = 0; i < nodes; i++) {
    for (let j = directed ? 0 : i + 1; j < nodes; j++) {
      if (i !== j && next() < density) edges.push([names[i], names[j], weights ? 1 + Math.floor(next() * 9) : 1]);
    }
  }
  return new Graph(edges, { directed, nodes: names });
}

// Floyd-Warshall over Fractions as an independent reference for shortest distances.
function floyd(g) {
  const dist = new Map();
  const get = (a, b) => dist.get(`${a}|${b}`) ?? null;
  for (const n of g.nodes) dist.set(`${n}|${n}`, new Fraction(0n));
  for (const { from, to, weight } of g.edges) {
    dist.set(`${from}|${to}`, weight);
    if (!g.directed) dist.set(`${to}|${from}`, weight);
  }
  for (const k of g.nodes) {
    for (const i of g.nodes) {
      for (const j of g.nodes) {
        const [a, b] = [get(i, k), get(k, j)];
        if (a && b && (!get(i, j) || a.add(b).cmp(get(i, j)) < 0)) dist.set(`${i}|${j}`, a.add(b));
      }
    }
  }
  return get;
}

// -------------------------------------------------------------------- parsing

test('parse reads undirected and directed edge lists', () => {
  const g = G('a-b:2, b-c:3, c-d:1/2, e');
  assert.equal(g.directed, false);
  assert.deepEqual(g.nodes, ['a', 'b', 'c', 'd', 'e']);
  assert.equal(g.edges.length, 3);
  assert.equal(S(g.weight('a', 'b')), '2');
  assert.equal(S(g.weight('b', 'a')), '2'); // symmetric
  assert.equal(S(g.weight('c', 'd')), '1/2');
  assert.equal(g.weight('a', 'c'), null);
  const d = G('x->y:0.5, y->z');
  assert.equal(d.directed, true);
  assert.equal(S(d.weight('x', 'y')), '1/2');
  assert.equal(d.weight('y', 'x'), null);
  assert.equal(S(d.weight('y', 'z')), '1'); // default weight
});

test('parse accepts newlines, spaces and mixed-case names', () => {
  const g = G('Alpha - Beta : 2\nBeta-gamma_1\n  lonely  ');
  assert.deepEqual(g.nodes, ['Alpha', 'Beta', 'gamma_1', 'lonely']);
  assert.equal(S(g.weight('Alpha', 'Beta')), '2');
  assert.equal(S(G('a-b:-3').weight('a', 'b')), '-3');
});

test('parse rejects malformed graphs', () => {
  assert.throws(() => G('a-b, a->c'), { name: 'GraphError', message: 'A graph cannot mix directed (->) and undirected (-) edges' });
  assert.throws(() => G('a-a'), /Self-loops are not supported \("a"\)/);
  assert.throws(() => G('a-b, b-a'), /Duplicate edge b-a/);
  assert.throws(() => G('a->b, a->b'), /Duplicate edge a->b/);
  assert.throws(() => G('a-b:x'), /Invalid weight "x" in "a-b:x"/);
  assert.throws(() => G('a b'), /Invalid edge "a b"/);
  assert.throws(() => G(''), /The graph is empty/);
  assert.throws(() => G('a-'), GraphError);
  assert.throws(() => G(5), TypeError);
  assert.throws(() => G('a-b,'.repeat(40000)), /longer than 100000 characters/);
});

test('the constructor validates names, shapes and sizes', () => {
  assert.throws(() => new Graph([['a b', 'c']]), /Invalid node name "a b"/);
  assert.throws(() => new Graph([['a']]), TypeError);
  assert.throws(() => new Graph('a-b'), TypeError);
  assert.throws(() => new Graph([], { nodes: Array.from({ length: 1001 }, (_, i) => `n${i}`) }), /At most 1000 nodes/);
  assert.equal(new Graph([['a', 'b']]).nodes.length, 2);
  assert.ok(Object.isFrozen(G('a-b')));
});

test('toString and toJSON describe the graph', () => {
  assert.equal(S(G('b-a:2, c-b, d')), 'b-a:2, c-b, d');
  assert.equal(S(G('x->y:1/2, z')), 'x->y:1/2, z');
  assert.deepEqual(G('a->b:3').toJSON(), { directed: true, nodes: ['a', 'b'], edges: [{ from: 'a', to: 'b', weight: '3' }] });
  assert.equal(S(G(S(G('a-b:2, b-c, d')))), 'a-b:2, b-c, d'); // round trip
});

// ------------------------------------------------------------------- traversal

test('neighbors are sorted and unknown nodes are reported', () => {
  const g = G('a-c, a-b, a-d');
  assert.deepEqual(g.neighbors('a'), ['b', 'c', 'd']);
  assert.deepEqual(G('a->c, a->b').neighbors('b'), []);
  assert.ok(g.has('a'));
  assert.ok(!g.has('z'));
  assert.throws(() => g.neighbors('z'), { name: 'GraphError', message: 'Unknown node "z"' });
  assert.throws(() => g.bfs('z'), GraphError);
});

test('bfs and dfs visit in alphabetical neighbour order', () => {
  const g = G('a-b, a-c, b-d, c-d, d-e');
  assert.deepEqual(g.bfs('a'), ['a', 'b', 'c', 'd', 'e']);
  assert.deepEqual(g.dfs('a'), ['a', 'b', 'd', 'c', 'e']);
  assert.deepEqual(g.bfs('e'), ['e', 'd', 'b', 'c', 'a']);
  assert.deepEqual(G('a-b, c-d').bfs('a'), ['a', 'b']); // other components are not reached
  assert.deepEqual(G('a->b, c->a').dfs('a'), ['a', 'b']);
});

// ----------------------------------------------------------------- shortest path

test('shortestPath uses exact weights', () => {
  const g = G('a-b:2, b-c:3, a-c:10, c-d:1/2');
  const r = g.shortestPath('a', 'd');
  assert.equal(S(r.distance), '11/2');
  assert.deepEqual(r.path, ['a', 'b', 'c', 'd']);
  assert.deepEqual(g.shortestPath('a', 'a'), { distance: new Fraction(0n), path: ['a'] });
  assert.equal(G('a-b, c-d').shortestPath('a', 'd'), null);
  assert.equal(S(G('a-b:1/3, b-c:1/6').shortestPath('a', 'c').distance), '1/2');
  assert.equal(S(G('a->b:1, b->c:1, a->c:3').shortestPath('a', 'c').distance), '2');
  assert.equal(G('a->b').shortestPath('b', 'a'), null); // edges are one-way
});

test('distances lists every reachable node', () => {
  const d = G('a-b:2, b-c:3, a-c:10, e').distances('a');
  assert.deepEqual([...d].map(([k, v]) => `${k}=${v}`), ['a=0', 'b=2', 'c=5']);
  assert.throws(() => G('a-b:-1').distances('a'), { name: 'GraphError', message: 'Shortest paths need non-negative weights' });
  assert.throws(() => G('a-b').shortestPath('a', 'z'), GraphError);
});

test('shortest distances match Floyd-Warshall on random graphs', () => {
  for (const [seed, directed] of [[1, false], [2, false], [3, true], [4, true], [5, false], [6, true]]) {
    const g = randomGraph(seed, { directed, nodes: 8, density: 0.3 });
    const ref = floyd(g);
    for (const from of g.nodes) {
      const dist = g.distances(from);
      for (const to of g.nodes) {
        const expected = ref(from, to);
        assert.equal(dist.has(to) ? S(dist.get(to)) : null, expected ? S(expected) : null, `seed ${seed}: ${from} to ${to}`);
        if (expected) {
          const { path, distance } = g.shortestPath(from, to);
          assert.equal(path[0], from);
          assert.equal(path.at(-1), to);
          const total = path.slice(1).reduce((acc, node, i) => acc.add(g.weight(path[i], node)), new Fraction(0n));
          assert.equal(S(total), S(distance), 'the path really costs its distance');
        }
      }
    }
  }
});

// -------------------------------------------------------------- connectivity

test('components ignore edge direction and are ordered', () => {
  assert.deepEqual(G('c-d, a-b, e').components(), [['a', 'b'], ['c', 'd'], ['e']]);
  assert.deepEqual(G('b->a, c->b, x->y').components(), [['a', 'b', 'c'], ['x', 'y']]);
  assert.deepEqual(G('a-b, b-c, c-a').components(), [['a', 'b', 'c']]);
});

test('components agree with reachability on random graphs', () => {
  for (const seed of [11, 12, 13, 14]) {
    const g = randomGraph(seed, { nodes: 9, density: 0.15 });
    const comps = g.components();
    assert.equal(comps.flat().length, g.nodes.length);
    for (const comp of comps) assert.deepEqual([...g.bfs(comp[0])].sort(), comp);
  }
});

test('stronglyConnected finds the cycles of a digraph', () => {
  assert.deepEqual(G('a->b, b->c, c->a, c->d').stronglyConnected(), [['a', 'b', 'c'], ['d']]);
  assert.deepEqual(G('a->b, b->c').stronglyConnected(), [['a'], ['b'], ['c']]);
  assert.deepEqual(G('a->b, b->a, c->d, d->c, b->c').stronglyConnected(), [['a', 'b'], ['c', 'd']]);
  assert.throws(() => G('a-b').stronglyConnected(), /need a directed graph/);
});

test('strongly connected components match mutual reachability', () => {
  for (const seed of [21, 22, 23, 24, 25]) {
    const g = randomGraph(seed, { directed: true, nodes: 8, density: 0.18, weights: false });
    const reach = (a) => new Set(g.bfs(a));
    const comps = g.stronglyConnected();
    for (const comp of comps) {
      for (const a of comp) for (const b of comp) assert.ok(reach(a).has(b) && reach(b).has(a), `${a} ${b}`);
    }
    for (const [i, c1] of comps.entries()) {
      for (const c2 of comps.slice(i + 1)) assert.ok(!(reach(c1[0]).has(c2[0]) && reach(c2[0]).has(c1[0])));
    }
  }
});

// ------------------------------------------------------------- order and cycles

test('topologicalSort returns the alphabetically smallest valid order', () => {
  assert.deepEqual(G('b->c, a->b, a->d, d->c').topologicalSort(), ['a', 'b', 'd', 'c']);
  assert.deepEqual(G('z->a, y->a').topologicalSort(), ['y', 'z', 'a']);
  assert.deepEqual(G('a->b, c').topologicalSort(), ['a', 'b', 'c']);
  assert.throws(() => G('a->b, b->a').topologicalSort(), { name: 'GraphError', message: 'The graph has a cycle, so it has no topological order' });
  assert.throws(() => G('a-b').topologicalSort(), /needs a directed graph/);
});

test('every edge goes forward in a topological order of a random DAG', () => {
  for (const seed of [31, 32, 33]) {
    const base = randomGraph(seed, { directed: true, nodes: 9, density: 0.3, weights: false });
    const dag = new Graph(base.edges.filter((e) => e.from < e.to).map((e) => [e.from, e.to]), { directed: true, nodes: base.nodes });
    const order = dag.topologicalSort();
    assert.equal(order.length, dag.nodes.length);
    for (const { from, to } of dag.edges) assert.ok(order.indexOf(from) < order.indexOf(to), `${from}->${to}`);
  }
});

test('findCycle returns a real closed walk or null', () => {
  assert.deepEqual(G('a-b, b-c, c-a').findCycle(), ['a', 'b', 'c', 'a']);
  assert.equal(G('a-b, b-c, c-d').findCycle(), null); // a tree
  assert.deepEqual(G('a->b, b->c, c->a').findCycle(), ['a', 'b', 'c', 'a']);
  assert.equal(G('a->b, b->c, a->c').findCycle(), null); // acyclic digraph with a diamond-like shortcut
  assert.deepEqual(G('a->b, b->c, c->b').findCycle(), ['b', 'c', 'b']);
  for (const seed of [41, 42, 43, 44, 45, 46]) {
    for (const directed of [false, true]) {
      const g = randomGraph(seed, { directed, nodes: 7, density: 0.12, weights: false });
      const cycle = g.findCycle();
      if (cycle) {
        assert.equal(cycle[0], cycle.at(-1));
        for (let i = 0; i + 1 < cycle.length; i++) assert.ok(g.weight(cycle[i], cycle[i + 1]) !== null, `${cycle[i]} to ${cycle[i + 1]}`);
        assert.ok(cycle.length >= (directed ? 3 : 4), 'at least a 2-cycle (directed) or a triangle (undirected)');
      } else if (directed) assert.doesNotThrow(() => g.topologicalSort());
      else assert.equal(g.edges.length, g.nodes.length - g.components().length); // a forest has n - c edges
    }
  }
});

// ------------------------------------------------------- spanning tree, colouring

test('minimumSpanningTree picks the cheapest connecting edges', () => {
  const t = G('a-b:1, b-c:2, a-c:3, c-d:4, b-d:5').minimumSpanningTree();
  assert.deepEqual(t.edges.map((e) => `${e.from}-${e.to}`), ['a-b', 'b-c', 'c-d']);
  assert.equal(S(t.weight), '7');
  assert.equal(t.trees, 1);
  const forest = G('a-b:1, c-d:2, e').minimumSpanningTree();
  assert.equal(forest.trees, 3);
  assert.equal(S(forest.weight), '3');
  assert.equal(S(G('a-b:1/2, b-c:1/3, a-c:1/6').minimumSpanningTree().weight), '1/2');
  assert.throws(() => G('a->b').minimumSpanningTree(), /needs an undirected graph/);
});

test('the spanning tree weight is minimal among all spanning trees', () => {
  for (const seed of [51, 52, 53]) {
    const g = randomGraph(seed, { nodes: 5, density: 0.7 });
    const t = g.minimumSpanningTree();
    if (t.trees !== 1) continue;
    let best = null;
    const edges = g.edges;
    for (let mask = 0; mask < 2 ** edges.length; mask++) {
      const chosen = edges.filter((_, i) => (mask >> i) & 1);
      if (chosen.length !== g.nodes.length - 1) continue;
      const sub = new Graph(chosen.map((e) => [e.from, e.to, e.weight]), { nodes: g.nodes });
      if (sub.components().length !== 1) continue;
      const w = chosen.reduce((a, e) => a.add(e.weight), new Fraction(0n));
      if (!best || w.cmp(best) < 0) best = w;
    }
    assert.equal(S(t.weight), S(best), `seed ${seed}`);
  }
});

test('bipartition two-colours even cycles and rejects odd ones', () => {
  assert.deepEqual(G('a-b, b-c, c-d').bipartition(), [['a', 'c'], ['b', 'd']]);
  assert.deepEqual(G('a-b, b-c, c-d, d-a').bipartition(), [['a', 'c'], ['b', 'd']]);
  assert.equal(G('a-b, b-c, c-a').bipartition(), null);
  assert.deepEqual(G('a-b, x').bipartition(), [['a', 'x'], ['b']]);
  assert.deepEqual(G('a->b, c->b').bipartition(), [['a', 'c'], ['b']]); // directions are ignored
});

// ----------------------------------------------------------------------- REPL

const REPL = fileURLToPath(new URL('./repl.mjs', import.meta.url));
const runRepl = (...input) => {
  const r = spawnSync(process.execPath, [REPL], { input: `${input.join('\n')}\n`, encoding: 'utf8', timeout: 10_000 });
  return { code: r.status, out: r.stdout.split('\n').filter(Boolean), err: r.stderr.split('\n').filter(Boolean) };
};

test('REPL :graph runs every operation', () => {
  const { code, out, err } = runRepl(
    ':graph path a-b:2, b-c:3, a-c:10, c-d:1/2 ; a d',
    ':graph path a-b, c-d ; a d',
    ':graph bfs a-b, a-c, b-d ; a',
    ':graph dfs a-b, a-c, b-d ; a',
    ':graph components a-b, c-d, e',
    ':graph scc a->b, b->c, c->a, c->d',
    ':graph topo b->c, a->b, a->d, d->c',
    ':graph mst a-b:1, b-c:2, a-c:3, d',
    ':graph cycle a-b, b-c, c-a',
    ':graph cycle a->b, b->c',
    ':graph bipartite a-b, b-c, c-d',
    ':graph bipartite a-b, b-c, c-a',
  );
  assert.equal(code, 0);
  assert.deepEqual(err, []);
  assert.deepEqual(out, [
    'a -> b -> c -> d (distance 11/2)',
    'no path from a to d',
    'a, b, c, d',
    'a, b, d, c',
    '{a, b}',
    '{c, d}',
    '{e}',
    '{a, b, c}',
    '{d}',
    'a, b, d, c',
    'a-b (1)',
    'b-c (2)',
    'total weight: 3 (a forest of 2 trees)',
    'cycle: a - b - c - a',
    'no cycle',
    'bipartite: {a, c} | {b, d}',
    'not bipartite (it has an odd cycle)',
  ]);
});

test('REPL :graph reports usage problems and graph errors', () => {
  const { code, out, err } = runRepl(':graph', ':graph foo a-b', ':graph path', ':graph path a-b ; a', ':graph path a-b ; a z', ':graph topo a->b, b->a', ':graph mst a->b', ':graph bfs a-a ; a');
  assert.equal(code, 0);
  assert.deepEqual(out, []);
  assert.equal(err.length, 8);
  assert.match(err[0], /usage: :graph <path\|bfs/);
  assert.match(err[1], /unknown graph operation "foo"/);
  assert.match(err[2], /usage: :graph path <edges> ; <from> <to>/);
  assert.match(err[3], /"path" needs 2 node names after ";"/);
  assert.match(err[4], /Unknown node "z"/);
  assert.match(err[5], /has a cycle/);
  assert.match(err[6], /needs an undirected graph/);
  assert.match(err[7], /Self-loops are not supported/);
});
