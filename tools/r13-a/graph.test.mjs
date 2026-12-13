import test from 'node:test';
import assert from 'node:assert/strict';
import { Graph, Fraction } from './calc.mjs';

const road = () =>
  Graph.fromEdges([['a', 'b', 4], ['a', 'c', 1], ['c', 'b', 2], ['b', 'd', 5], ['c', 'd', '17/2']]);

function rng(seed) {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
}

function randomGraph(next, { nodes = 8, density = 0.3, directed = false, dag = false, negative = false } = {}) {
  const g = new Graph({ directed });
  for (let i = 0; i < nodes; i++) g.addNode(i);
  for (let u = 0; u < nodes; u++) {
    for (let v = 0; v < nodes; v++) {
      if (u === v || ((!directed || dag) && v < u) || next() > density) continue;
      const w = Math.floor(next() * 9) + (negative ? -2 : 1);
      g.addEdge(u, v, w);
    }
  }
  return g;
}

test('building a graph: nodes, edges, weights and neighbors keep insertion order', () => {
  const g = road();
  assert.deepEqual(g.nodes, ['a', 'b', 'c', 'd']);
  assert.deepEqual(g.neighbors('a'), ['b', 'c']);
  assert.equal(g.degree('c'), 3);
  assert.equal(String(g.weight('c', 'd')), '17/2');
  assert.equal(String(g.weight('d', 'c')), '17/2'); // undirected
  assert.equal(g.weight('a', 'd'), undefined);
  assert.equal(g.hasEdge('b', 'a'), true);
  assert.equal(g.hasNode('z'), false);
  assert.equal(g.edges.length, 5);
});

test('directed graphs store edges one way, and addEdge replaces an existing weight', () => {
  const g = new Graph({ directed: true }).addEdge('a', 'b', 2);
  assert.equal(g.hasEdge('a', 'b'), true);
  assert.equal(g.hasEdge('b', 'a'), false);
  g.addEdge('a', 'b', 7);
  assert.equal(String(g.weight('a', 'b')), '7');
  assert.equal(g.edges.length, 1);
  g.removeEdge('a', 'b');
  assert.equal(g.hasEdge('a', 'b'), false);
  assert.deepEqual(g.nodes, ['a', 'b']);
});

test('the default weight is 1 and weights are exact Fractions', () => {
  const g = new Graph().addEdge(1, 2).addEdge(2, 3, 0.1).addEdge(3, 4, '1/3');
  assert.equal(String(g.weight(1, 2)), '1');
  assert.equal(String(g.weight(2, 3)), '1/10');
  assert.ok(g.weight(3, 4) instanceof Fraction);
  assert.equal(String(g.shortestPath(1, 4).distance), '43/30');
});

test('input validation', () => {
  assert.throws(() => new Graph().addNode({}), TypeError);
  assert.throws(() => new Graph().addNode(NaN), TypeError);
  assert.throws(() => new Graph().addNode(null), TypeError);
  assert.throws(() => Graph.fromEdges('ab'), TypeError);
  assert.throws(() => Graph.fromEdges([['a']]), TypeError);
  assert.throws(() => new Graph().addEdge('a', 'b', 'heavy'), SyntaxError);
  assert.throws(() => road().neighbors('zzz'), /Unknown node "zzz"/);
  assert.throws(() => road().bfs('zzz'), RangeError);
});

test('bfs visits by distance, dfs goes deep first, both in insertion order', () => {
  const g = Graph.fromEdges([['a', 'b'], ['a', 'c'], ['b', 'd'], ['c', 'e'], ['d', 'f']]);
  assert.deepEqual(g.bfs('a'), ['a', 'b', 'c', 'd', 'e', 'f']);
  assert.deepEqual(g.dfs('a'), ['a', 'b', 'd', 'f', 'c', 'e']);
  assert.deepEqual(g.bfs('f'), ['f', 'd', 'b', 'a', 'c', 'e']);
});

test('bfs and dfs reach only the start node component and handle cycles', () => {
  const g = Graph.fromEdges([['a', 'b'], ['b', 'c'], ['c', 'a'], ['x', 'y']]);
  assert.deepEqual(g.bfs('a'), ['a', 'b', 'c']);
  assert.deepEqual(g.dfs('a'), ['a', 'b', 'c']);
  assert.deepEqual(g.dfs('x'), ['x', 'y']);
  assert.deepEqual(new Graph().addNode('solo').bfs('solo'), ['solo']);
});

test('shortestPath (Dijkstra) returns the exact distance and the path', () => {
  const result = road().shortestPath('a', 'd');
  assert.equal(String(result.distance), '8');
  assert.deepEqual(result.path, ['a', 'c', 'b', 'd']);
  assert.deepEqual(road().shortestPath('a', 'a'), { distance: new Fraction(0n), path: ['a'] });
});

test('shortestPath returns null when unreachable and respects direction', () => {
  const g = Graph.fromEdges([['a', 'b', 1], ['b', 'c', 1]], { directed: true });
  assert.equal(g.shortestPath('c', 'a'), null);
  assert.deepEqual(g.shortestPath('a', 'c').path, ['a', 'b', 'c']);
  assert.equal(new Graph().addNode('p').addNode('q').shortestPath('p', 'q'), null);
});

test('distances lists every reachable node, and ties are broken deterministically', () => {
  const d = road().distances('a');
  assert.deepEqual([...d].map(([n, v]) => `${n}=${v}`), ['a=0', 'b=3', 'c=1', 'd=8']);
  const diamond = Graph.fromEdges([['s', 'x', 1], ['s', 'y', 1], ['x', 't', 1], ['y', 't', 1]]);
  assert.deepEqual(diamond.shortestPath('s', 't').path, ['s', 'x', 't']);
});

test('Dijkstra rejects negative weights, but Bellman-Ford handles them', () => {
  const g = Graph.fromEdges([['a', 'b', 4], ['a', 'c', 5], ['c', 'b', -3]], { directed: true });
  assert.throws(() => g.shortestPath('a', 'b'), /non-negative weights/);
  assert.equal(String(g.bellmanFord('a').get('b')), '2'); // a -> c -> b = 5 - 3 beats a -> b = 4
  assert.equal(String(g.bellmanFord('a').get('c')), '5');
});

test('bellmanFord detects a reachable negative cycle but ignores an unreachable one', () => {
  const g = Graph.fromEdges([['a', 'b', 1], ['b', 'c', -3], ['c', 'b', 1]], { directed: true });
  assert.throws(() => g.bellmanFord('a'), /negative cycle/);
  const unreachable = Graph.fromEdges([['a', 'b', 1], ['x', 'y', -3], ['y', 'x', 1]], { directed: true });
  assert.equal(String(unreachable.bellmanFord('a').get('b')), '1');
  assert.throws(() => Graph.fromEdges([['a', 'b', -1]]).bellmanFord('a'), RangeError); // undirected negative edge
});

test('property: Dijkstra agrees with Bellman-Ford on random graphs', () => {
  const next = rng(14);
  for (let i = 0; i < 30; i++) {
    const g = randomGraph(next, { directed: i % 2 === 0 });
    const dijkstra = g.distances(0);
    const bellman = g.bellmanFord(0);
    assert.deepEqual([...dijkstra].map(([n, d]) => [n, String(d)]).sort(), [...bellman].map(([n, d]) => [n, String(d)]).sort());
    for (const [node, distance] of dijkstra) {
      const { path, distance: d2 } = g.shortestPath(0, node);
      assert.equal(d2.equals(distance), true);
      const total = path.slice(1).reduce((sum, to, k) => sum.add(g.weight(path[k], to)), new Fraction(0n));
      assert.equal(total.equals(distance), true);
    }
  }
});

test('topologicalSort orders a DAG with every edge pointing forward, stably', () => {
  const dag = Graph.fromEdges([['shirt', 'tie'], ['tie', 'jacket'], ['pants', 'shoes'], ['pants', 'belt'], ['belt', 'jacket']], { directed: true });
  assert.deepEqual(dag.topologicalSort(), ['shirt', 'pants', 'tie', 'shoes', 'belt', 'jacket']);
  assert.deepEqual(new Graph({ directed: true }).topologicalSort(), []);
});

test('topologicalSort rejects cycles and undirected graphs', () => {
  const cyc = Graph.fromEdges([['a', 'b'], ['b', 'c'], ['c', 'a']], { directed: true });
  assert.throws(() => cyc.topologicalSort(), /has a cycle/);
  assert.throws(() => Graph.fromEdges([['a', 'b']]).topologicalSort(), TypeError);
});

test('property: random DAGs sort topologically, and adding a back edge creates a cycle', () => {
  const next = rng(61);
  for (let i = 0; i < 25; i++) {
    const g = randomGraph(next, { directed: true, dag: true, density: 0.25, nodes: 9 }); // edges go from lower to higher node
    const order = g.topologicalSort();
    const position = new Map(order.map((n, k) => [n, k]));
    for (const { from, to } of g.edges) assert.ok(position.get(from) < position.get(to));
    assert.equal(g.hasCycle(), false);
    const forward = g.edges[0];
    if (forward) {
      g.addEdge(forward.to, forward.from);
      assert.equal(g.hasCycle(), true);
    }
  }
});

test('hasCycle for undirected graphs: trees, cycles, self-loops and parallel components', () => {
  assert.equal(Graph.fromEdges([['a', 'b'], ['b', 'c'], ['b', 'd']]).hasCycle(), false);
  assert.equal(Graph.fromEdges([['a', 'b'], ['b', 'c'], ['c', 'a']]).hasCycle(), true);
  assert.equal(Graph.fromEdges([['a', 'b'], ['x', 'y'], ['y', 'z'], ['z', 'x']]).hasCycle(), true);
  assert.equal(new Graph().addEdge('a', 'a').hasCycle(), true);
  assert.equal(new Graph({ directed: true }).addEdge('a', 'a').hasCycle(), true);
  assert.equal(new Graph().addNode('a').hasCycle(), false);
});

test('connectedComponents groups nodes and ignores edge direction', () => {
  const g = Graph.fromEdges([['a', 'b'], ['c', 'd'], ['d', 'e']]).addNode('lone');
  assert.deepEqual(g.connectedComponents(), [['a', 'b'], ['c', 'd', 'e'], ['lone']]);
  const directed = Graph.fromEdges([['a', 'b'], ['c', 'b']], { directed: true });
  assert.deepEqual(directed.connectedComponents(), [['a', 'b', 'c']]);
});

test('stronglyConnectedComponents finds the cycles of a directed graph', () => {
  const g = Graph.fromEdges([['x', 'y'], ['y', 'z'], ['z', 'x'], ['z', 'w'], ['w', 'v'], ['v', 'w']], { directed: true });
  assert.deepEqual(g.stronglyConnectedComponents(), [['x', 'y', 'z'], ['w', 'v']]);
  assert.deepEqual(Graph.fromEdges([['a', 'b'], ['b', 'c']], { directed: true }).stronglyConnectedComponents(), [['a'], ['b'], ['c']]);
  assert.throws(() => new Graph().stronglyConnectedComponents(), TypeError);
});

test('property: two nodes share a strongly connected component exactly when each reaches the other', () => {
  const next = rng(88);
  for (let i = 0; i < 20; i++) {
    const g = randomGraph(next, { directed: true, density: 0.2, nodes: 7 });
    for (const [u, v] of [[0, 1], [2, 5], [3, 4]]) g.addEdge(v, u); // add back edges so cycles exist
    const reach = new Map(g.nodes.map((n) => [n, new Set(g.bfs(n))]));
    const groupOf = new Map();
    g.stronglyConnectedComponents().forEach((group, k) => group.forEach((n) => groupOf.set(n, k)));
    for (const a of g.nodes) for (const b of g.nodes) assert.equal(groupOf.get(a) === groupOf.get(b), reach.get(a).has(b) && reach.get(b).has(a));
  }
});

test('minimumSpanningTree (Kruskal) is exact and handles forests', () => {
  const mst = road().minimumSpanningTree();
  assert.deepEqual(mst.edges.map((e) => `${e.from}${e.to}`), ['ac', 'bc', 'bd']);
  assert.equal(String(mst.weight), '8');
  const forest = Graph.fromEdges([['a', 'b', 1], ['b', 'c', 2], ['a', 'c', 3], ['x', 'y', '1/2']]).minimumSpanningTree();
  assert.equal(String(forest.weight), '7/2');
  assert.equal(forest.edges.length, 3);
  assert.throws(() => new Graph({ directed: true }).minimumSpanningTree(), TypeError);
});

test('property: the spanning tree weight equals the brute-force minimum on small connected graphs', () => {
  const next = rng(5);
  let compared = 0;
  for (let i = 0; i < 25; i++) {
    const g = randomGraph(next, { nodes: 6, density: 0.6 });
    if (g.connectedComponents().length !== 1) continue;
    const edges = g.edges;
    let best = null;
    for (let mask = 0; mask < 1 << edges.length; mask++) {
      const chosen = edges.filter((_, k) => (mask >> k) & 1);
      if (chosen.length !== g.nodes.length - 1) continue;
      const tree = Graph.fromEdges(chosen.map((e) => [e.from, e.to, e.weight]));
      for (const n of g.nodes) tree.addNode(n);
      if (tree.connectedComponents().length !== 1) continue;
      const weight = chosen.reduce((sum, e) => sum.add(e.weight), new Fraction(0n));
      if (best === null || weight.compare(best) < 0) best = weight;
    }
    assert.equal(g.minimumSpanningTree().weight.equals(best), true);
    compared++;
  }
  assert.ok(compared >= 5);
});

test('isBipartite: even cycles and trees yes, odd cycles and self-loops no', () => {
  assert.equal(Graph.fromEdges([['a', 'b'], ['b', 'c'], ['c', 'd'], ['d', 'a']]).isBipartite(), true);
  assert.equal(Graph.fromEdges([['a', 'b'], ['b', 'c'], ['c', 'a']]).isBipartite(), false);
  assert.equal(Graph.fromEdges([['a', 'b'], ['a', 'c'], ['x', 'y']]).isBipartite(), true);
  assert.equal(new Graph().addEdge('a', 'a').isBipartite(), false);
  assert.equal(new Graph().isBipartite(), true);
});
