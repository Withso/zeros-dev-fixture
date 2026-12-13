// Graphs with exact rational edge weights.
//
//   const g = new Graph({ directed: false });  g.addEdge('a', 'b', 3);  Graph.fromEdges([['a', 'b', 3]])
//   g.bfs(start), g.dfs(start)                        visit orders
//   g.shortestPath(from, to)                          Dijkstra: { distance, path } or null
//   g.distances(from), g.bellmanFord(from)            distances to every reachable node (Bellman-Ford allows negative weights)
//   g.topologicalSort(), g.hasCycle()                 directed graphs
//   g.connectedComponents(), g.stronglyConnectedComponents()
//   g.minimumSpanningTree()                           Kruskal: { edges, weight }
//   g.isBipartite()
//
// Nodes are strings or numbers. Weights are Fractions (numbers, decimal strings and '1/2' strings are accepted);
// an edge without a weight has weight 1. Adding an edge that already exists replaces its weight.

import { Fraction } from './fraction.mjs';

const ZERO = new Fraction(0n);

// A binary min-heap keyed by a comparison function.
class Heap {
  constructor(compare) {
    this.compare = compare;
    this.items = [];
  }

  get size() {
    return this.items.length;
  }

  push(item) {
    const a = this.items;
    a.push(item);
    let i = a.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.compare(a[i], a[parent]) >= 0) break;
      [a[i], a[parent]] = [a[parent], a[i]];
      i = parent;
    }
  }

  pop() {
    const a = this.items;
    const top = a[0];
    const last = a.pop();
    if (a.length > 0) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && this.compare(a[l], a[m]) < 0) m = l;
        if (r < a.length && this.compare(a[r], a[m]) < 0) m = r;
        if (m === i) break;
        [a[i], a[m]] = [a[m], a[i]];
        i = m;
      }
    }
    return top;
  }
}

function checkNode(node) {
  if (typeof node !== 'string' && !(typeof node === 'number' && Number.isFinite(node))) {
    throw new TypeError(`Expected a node to be a string or a finite number, got ${String(node)}`);
  }
  return node;
}

export class Graph {
  #adj = new Map(); // node -> Map(neighbor -> Fraction weight), in insertion order

  constructor({ directed = false } = {}) {
    this.directed = Boolean(directed);
  }

  /** Builds a graph from [from, to] or [from, to, weight] entries. */
  static fromEdges(edges, options = {}) {
    if (!Array.isArray(edges)) throw new TypeError('Expected an array of edges');
    const g = new Graph(options);
    for (const edge of edges) {
      if (!Array.isArray(edge) || edge.length < 2 || edge.length > 3) throw new TypeError('Expected each edge to be [from, to] or [from, to, weight]');
      g.addEdge(...edge);
    }
    return g;
  }

  addNode(node) {
    checkNode(node);
    if (!this.#adj.has(node)) this.#adj.set(node, new Map());
    return this;
  }

  addEdge(from, to, weight = 1) {
    this.addNode(from);
    this.addNode(to);
    const w = Fraction.from(weight);
    this.#adj.get(from).set(to, w);
    if (!this.directed) this.#adj.get(to).set(from, w);
    return this;
  }

  removeEdge(from, to) {
    this.#adj.get(from)?.delete(to);
    if (!this.directed) this.#adj.get(to)?.delete(from);
    return this;
  }

  hasNode(node) {
    return this.#adj.has(node);
  }

  hasEdge(from, to) {
    return this.#adj.get(from)?.has(to) ?? false;
  }

  /** The weight of the edge, or undefined if there is none. */
  weight(from, to) {
    return this.#adj.get(from)?.get(to);
  }

  get nodes() {
    return [...this.#adj.keys()];
  }

  /** Every edge as { from, to, weight }; an undirected edge appears once. */
  get edges() {
    const order = new Map(this.nodes.map((n, i) => [n, i]));
    const out = [];
    for (const [from, neighbors] of this.#adj) {
      for (const [to, weight] of neighbors) {
        if (this.directed || order.get(from) <= order.get(to)) out.push({ from, to, weight });
      }
    }
    return out;
  }

  /** The nodes reachable by one edge (for a directed graph, edges leaving the node). */
  neighbors(node) {
    this.#require(node);
    return [...this.#adj.get(node).keys()];
  }

  /** The number of edges at a node (leaving it, for a directed graph; a self-loop counts once). */
  degree(node) {
    return this.neighbors(node).length;
  }

  #require(node) {
    if (!this.#adj.has(node)) throw new RangeError(`Unknown node ${JSON.stringify(node)}`);
  }

  /** Nodes in breadth-first order from `start`. */
  bfs(start) {
    this.#require(start);
    const seen = new Set([start]);
    const order = [];
    const queue = [start];
    for (let head = 0; head < queue.length; head++) {
      const node = queue[head];
      order.push(node);
      for (const next of this.#adj.get(node).keys()) {
        if (!seen.has(next)) {
          seen.add(next);
          queue.push(next);
        }
      }
    }
    return order;
  }

  /** Nodes in depth-first (preorder) order from `start`, taking neighbors in insertion order. */
  dfs(start) {
    this.#require(start);
    const seen = new Set();
    const order = [];
    const stack = [start];
    while (stack.length > 0) {
      const node = stack.pop();
      if (seen.has(node)) continue;
      seen.add(node);
      order.push(node);
      const next = [...this.#adj.get(node).keys()];
      for (let i = next.length - 1; i >= 0; i--) if (!seen.has(next[i])) stack.push(next[i]);
    }
    return order;
  }

  /** Dijkstra from `from`: a Map of node -> exact distance for every reachable node. Weights must be non-negative. */
  distances(from) {
    return this.#dijkstra(from).dist;
  }

  /** The cheapest path: { distance, path } or null when `to` is unreachable. */
  shortestPath(from, to) {
    this.#require(to);
    const { dist, previous } = this.#dijkstra(from);
    if (!dist.has(to)) return null;
    const path = [to];
    while (path[path.length - 1] !== from) path.push(previous.get(path[path.length - 1]));
    return { distance: dist.get(to), path: path.reverse() };
  }

  #dijkstra(from) {
    this.#require(from);
    for (const { weight } of this.edges) {
      if (weight.sign() < 0) throw new RangeError('Dijkstra needs non-negative weights (use bellmanFord for negative ones)');
    }
    const index = new Map(this.nodes.map((n, i) => [n, i]));
    const dist = new Map();
    const previous = new Map();
    const done = new Set();
    const heap = new Heap((a, b) => a.d.compare(b.d) || index.get(a.node) - index.get(b.node));
    dist.set(from, ZERO);
    heap.push({ node: from, d: ZERO });
    while (heap.size > 0) {
      const { node, d } = heap.pop();
      if (done.has(node)) continue;
      done.add(node);
      for (const [next, weight] of this.#adj.get(node)) {
        const candidate = d.add(weight);
        if (!dist.has(next) || candidate.compare(dist.get(next)) < 0) {
          dist.set(next, candidate);
          previous.set(next, node);
          heap.push({ node: next, d: candidate });
        }
      }
    }
    return { dist, previous };
  }

  /** Bellman-Ford from `from`: distances with negative weights allowed; throws RangeError on a reachable negative cycle. */
  bellmanFord(from) {
    this.#require(from);
    const dist = new Map([[from, ZERO]]);
    const arcs = [];
    for (const [u, neighbors] of this.#adj) for (const [v, w] of neighbors) arcs.push([u, v, w]);
    const relax = () => {
      let changed = false;
      for (const [u, v, w] of arcs) {
        if (!dist.has(u)) continue;
        const candidate = dist.get(u).add(w);
        if (!dist.has(v) || candidate.compare(dist.get(v)) < 0) {
          dist.set(v, candidate);
          changed = true;
        }
      }
      return changed;
    };
    for (let i = 1; i < this.#adj.size; i++) if (!relax()) return dist;
    if (relax()) throw new RangeError('The graph has a negative cycle reachable from the start node');
    return dist;
  }

  /** The nodes of a directed acyclic graph with every edge pointing forward (stable: ties keep insertion order). */
  topologicalSort() {
    if (!this.directed) throw new TypeError('A topological order needs a directed graph');
    const incoming = new Map(this.nodes.map((n) => [n, 0]));
    for (const neighbors of this.#adj.values()) for (const to of neighbors.keys()) incoming.set(to, incoming.get(to) + 1);
    const ready = this.nodes.filter((n) => incoming.get(n) === 0);
    const order = [];
    for (let head = 0; head < ready.length; head++) {
      const node = ready[head];
      order.push(node);
      for (const to of this.#adj.get(node).keys()) {
        incoming.set(to, incoming.get(to) - 1);
        if (incoming.get(to) === 0) ready.push(to);
      }
    }
    if (order.length !== this.#adj.size) throw new RangeError('The graph has a cycle, so it has no topological order');
    return order;
  }

  /** Whether the graph contains a cycle (a self-loop counts; for an undirected graph, a back edge other than the one just used). */
  hasCycle() {
    if (this.directed) {
      try {
        this.topologicalSort();
        return false;
      } catch {
        return true;
      }
    }
    const seen = new Set();
    for (const root of this.#adj.keys()) {
      if (seen.has(root)) continue;
      seen.add(root);
      const stack = [[root, null]];
      while (stack.length > 0) {
        const [node, parent] = stack.pop();
        for (const next of this.#adj.get(node).keys()) {
          if (next === node) return true;
          if (next === parent) continue;
          if (seen.has(next)) return true;
          seen.add(next);
          stack.push([next, node]);
        }
      }
    }
    return false;
  }

  /** Groups of nodes joined by edges (ignoring direction), each in insertion order, groups ordered by first node. */
  connectedComponents() {
    const undirected = new Map(this.nodes.map((n) => [n, new Set()]));
    for (const [from, neighbors] of this.#adj) {
      for (const to of neighbors.keys()) {
        undirected.get(from).add(to);
        undirected.get(to).add(from);
      }
    }
    const index = new Map(this.nodes.map((n, i) => [n, i]));
    const seen = new Set();
    const groups = [];
    for (const root of this.nodes) {
      if (seen.has(root)) continue;
      const group = [];
      const stack = [root];
      seen.add(root);
      while (stack.length > 0) {
        const node = stack.pop();
        group.push(node);
        for (const next of undirected.get(node)) {
          if (!seen.has(next)) {
            seen.add(next);
            stack.push(next);
          }
        }
      }
      groups.push(group.sort((a, b) => index.get(a) - index.get(b)));
    }
    return groups;
  }

  /** The strongly connected components of a directed graph (Kosaraju), ordered by their first node. */
  stronglyConnectedComponents() {
    if (!this.directed) throw new TypeError('Strongly connected components need a directed graph');
    const index = new Map(this.nodes.map((n, i) => [n, i]));
    const finish = [];
    const seen = new Set();
    for (const root of this.nodes) {
      if (seen.has(root)) continue;
      seen.add(root);
      const stack = [[root, this.#adj.get(root).keys()]];
      while (stack.length > 0) {
        const [node, iterator] = stack[stack.length - 1];
        const step = iterator.next();
        if (step.done) {
          finish.push(node);
          stack.pop();
        } else if (!seen.has(step.value)) {
          seen.add(step.value);
          stack.push([step.value, this.#adj.get(step.value).keys()]);
        }
      }
    }
    const reverse = new Map(this.nodes.map((n) => [n, []]));
    for (const [from, neighbors] of this.#adj) for (const to of neighbors.keys()) reverse.get(to).push(from);
    const assigned = new Set();
    const groups = [];
    for (let i = finish.length - 1; i >= 0; i--) {
      if (assigned.has(finish[i])) continue;
      const group = [];
      const stack = [finish[i]];
      assigned.add(finish[i]);
      while (stack.length > 0) {
        const node = stack.pop();
        group.push(node);
        for (const prev of reverse.get(node)) {
          if (!assigned.has(prev)) {
            assigned.add(prev);
            stack.push(prev);
          }
        }
      }
      groups.push(group.sort((a, b) => index.get(a) - index.get(b)));
    }
    return groups.sort((a, b) => index.get(a[0]) - index.get(b[0]));
  }

  /** Kruskal's minimum spanning tree (a forest if the graph is disconnected): { edges, weight }. Undirected graphs only. */
  minimumSpanningTree() {
    if (this.directed) throw new TypeError('A minimum spanning tree needs an undirected graph');
    const parent = new Map(this.nodes.map((n) => [n, n]));
    const find = (n) => {
      while (parent.get(n) !== n) {
        parent.set(n, parent.get(parent.get(n)));
        n = parent.get(n);
      }
      return n;
    };
    const sorted = this.edges.map((e, i) => ({ ...e, i })).sort((a, b) => a.weight.compare(b.weight) || a.i - b.i);
    const chosen = [];
    let total = ZERO;
    for (const { from, to, weight } of sorted) {
      const a = find(from);
      const b = find(to);
      if (a === b) continue;
      parent.set(a, b);
      chosen.push({ from, to, weight });
      total = total.add(weight);
    }
    return { edges: chosen, weight: total };
  }

  /** Whether the nodes can be split into two groups with every edge between the groups (ignoring direction). */
  isBipartite() {
    const color = new Map();
    const undirected = new Map(this.nodes.map((n) => [n, new Set()]));
    for (const [from, neighbors] of this.#adj) {
      for (const to of neighbors.keys()) {
        undirected.get(from).add(to);
        undirected.get(to).add(from);
      }
    }
    for (const root of this.nodes) {
      if (color.has(root)) continue;
      color.set(root, 0);
      const queue = [root];
      for (let head = 0; head < queue.length; head++) {
        const node = queue[head];
        for (const next of undirected.get(node)) {
          if (next === node) return false;
          if (!color.has(next)) {
            color.set(next, 1 - color.get(node));
            queue.push(next);
          } else if (color.get(next) === color.get(node)) return false;
        }
      }
    }
    return true;
  }
}
