// Graph algorithms with exact (rational) edge weights.
//
//   Graph.parse('a-b:2, b-c:3, a-c:10')    undirected;  'a->b, b->c' is directed; a bare name adds an isolated node
//   g.bfs('a')  g.dfs('a')                 visit orders (neighbours in alphabetical order)
//   g.shortestPath('a', 'c')               { distance: Fraction, path: ['a', 'b', 'c'] } or null (Dijkstra, weights >= 0)
//   g.distances('a')                       Map of node -> Fraction for every reachable node
//   g.components()  g.stronglyConnected()  connected components / strongly connected components (directed)
//   g.topologicalSort()  g.findCycle()     directed acyclic ordering / a cycle ['a', 'b', 'a'] or null
//   g.minimumSpanningTree()                Kruskal: { edges, weight, trees }
//   g.bipartition()                        [setA, setB] or null
//
// Node names are letters, digits and underscores; weights default to 1 and are Fractions,
// so distances such as 1/2 + 1/3 stay exact. Graphs are immutable.
import { Fraction } from './rational.mjs';

export class GraphError extends Error {
  constructor(message) {
    super(message);
    this.name = 'GraphError';
  }
}

export const MAX_NODES = 1000;
export const MAX_EDGES = 10_000;
export const MAX_LENGTH = 100_000;

const NAME = /^[A-Za-z0-9_]+$/;
const ONE = new Fraction(1n);
const ZERO = new Fraction(0n);
const byName = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

function checkName(name) {
  if (typeof name !== 'string' || !NAME.test(name)) throw new GraphError(`Invalid node name "${name}" (use letters, digits and underscores)`);
  return name;
}

export class Graph {
  #adj; // Map<node, Map<neighbour, Fraction>>

  // `edges` are [from, to] or [from, to, weight] triples.
  constructor(edges = [], { directed = false, nodes = [] } = {}) {
    if (!Array.isArray(edges) || !Array.isArray(nodes)) throw new TypeError('edges and nodes must be arrays');
    if (edges.length > MAX_EDGES) throw new GraphError(`At most ${MAX_EDGES} edges are supported`);
    this.directed = Boolean(directed);
    this.#adj = new Map();
    const ensure = (n) => {
      checkName(n);
      if (!this.#adj.has(n)) {
        if (this.#adj.size >= MAX_NODES) throw new GraphError(`At most ${MAX_NODES} nodes are supported`);
        this.#adj.set(n, new Map());
      }
    };
    nodes.forEach(ensure);
    const list = [];
    for (const edge of edges) {
      if (!Array.isArray(edge) || edge.length < 2 || edge.length > 3) throw new TypeError('each edge must be [from, to] or [from, to, weight]');
      const [from, to, w = ONE] = edge;
      ensure(from);
      ensure(to);
      if (from === to) throw new GraphError(`Self-loops are not supported ("${from}")`);
      if (this.#adj.get(from).has(to) || (!this.directed && this.#adj.get(to).has(from))) {
        throw new GraphError(`Duplicate edge ${from}${this.directed ? '->' : '-'}${to}`);
      }
      const weight = Fraction.from(w);
      this.#adj.get(from).set(to, weight);
      if (!this.directed) this.#adj.get(to).set(from, weight);
      list.push(Object.freeze({ from, to, weight }));
    }
    this.nodes = Object.freeze([...this.#adj.keys()].sort(byName));
    this.edges = Object.freeze(list);
    Object.freeze(this);
  }

  // "a-b:2, b-c, d" (undirected) or "a->b:1/2, b->c" (directed); items are separated by commas or newlines.
  static parse(text) {
    if (typeof text !== 'string') throw new TypeError('text must be a string');
    if (text.length > MAX_LENGTH) throw new GraphError(`Graph text is longer than ${MAX_LENGTH} characters`);
    const edges = [];
    const nodes = [];
    let arrows = 0;
    let dashes = 0;
    for (const item of text.split(/[,\n]/).map((s) => s.trim()).filter(Boolean)) {
      const m = /^(\w+)\s*(->|-)\s*(\w+)\s*(?::\s*(\S+))?$/.exec(item);
      if (m) {
        if (m[2] === '->') arrows++;
        else dashes++;
        let weight = ONE;
        if (m[4] !== undefined) {
          try {
            weight = Fraction.parse(m[4]);
          } catch {
            throw new GraphError(`Invalid weight "${m[4]}" in "${item}"`);
          }
        }
        edges.push([m[1], m[3], weight]);
      } else if (/^\w+$/.test(item)) nodes.push(item);
      else throw new GraphError(`Invalid edge "${item}" (expected a-b, a-b:weight, a->b or a node name)`);
    }
    if (arrows > 0 && dashes > 0) throw new GraphError('A graph cannot mix directed (->) and undirected (-) edges');
    if (edges.length === 0 && nodes.length === 0) throw new GraphError('The graph is empty');
    return new Graph(edges, { directed: arrows > 0, nodes });
  }

  has(node) {
    return this.#adj.has(node);
  }

  #need(node) {
    if (!this.#adj.has(node)) throw new GraphError(`Unknown node "${node}"`);
    return node;
  }

  neighbors(node) {
    return [...this.#adj.get(this.#need(node)).keys()].sort(byName);
  }

  weight(from, to) {
    return this.#adj.get(this.#need(from)).get(this.#need(to)) ?? null;
  }

  // Neighbours when edges are read in both directions (used for connectivity and bipartiteness).
  #undirectedNeighbors() {
    const map = new Map(this.nodes.map((n) => [n, new Set()]));
    for (const { from, to } of this.edges) {
      map.get(from).add(to);
      map.get(to).add(from);
    }
    return map;
  }

  bfs(start) {
    this.#need(start);
    const seen = new Set([start]);
    const order = [];
    const queue = [start];
    while (queue.length > 0) {
      const node = queue.shift();
      order.push(node);
      for (const next of this.neighbors(node)) {
        if (!seen.has(next)) {
          seen.add(next);
          queue.push(next);
        }
      }
    }
    return order;
  }

  dfs(start) {
    this.#need(start);
    const seen = new Set();
    const order = [];
    const stack = [start];
    while (stack.length > 0) {
      const node = stack.pop();
      if (seen.has(node)) continue;
      seen.add(node);
      order.push(node);
      for (const next of this.neighbors(node).reverse()) if (!seen.has(next)) stack.push(next);
    }
    return order;
  }

  // Dijkstra's algorithm; every weight must be non-negative.
  #dijkstra(from) {
    this.#need(from);
    if (this.edges.some((e) => e.weight.sign < 0)) throw new GraphError('Shortest paths need non-negative weights');
    const dist = new Map([[from, ZERO]]);
    const previous = new Map();
    const done = new Set();
    for (;;) {
      let best = null;
      for (const [node, d] of dist) {
        if (done.has(node)) continue;
        if (best === null || d.cmp(dist.get(best)) < 0 || (d.cmp(dist.get(best)) === 0 && node < best)) best = node;
      }
      if (best === null) break;
      done.add(best);
      for (const [next, w] of this.#adj.get(best)) {
        const candidate = dist.get(best).add(w);
        if (!dist.has(next) || candidate.cmp(dist.get(next)) < 0) {
          dist.set(next, candidate);
          previous.set(next, best);
        }
      }
    }
    return { dist, previous };
  }

  distances(from) {
    return this.#dijkstra(from).dist;
  }

  // { distance, path } for the cheapest route, or null when `to` cannot be reached.
  shortestPath(from, to) {
    this.#need(to);
    const { dist, previous } = this.#dijkstra(from);
    if (!dist.has(to)) return null;
    const path = [to];
    while (path[0] !== from) path.unshift(previous.get(path[0]));
    return { distance: dist.get(to), path };
  }

  // Connected components (edge directions are ignored), each sorted, ordered by first node.
  components() {
    const adjacent = this.#undirectedNeighbors();
    const seen = new Set();
    const result = [];
    for (const start of this.nodes) {
      if (seen.has(start)) continue;
      const component = [];
      const stack = [start];
      seen.add(start);
      while (stack.length > 0) {
        const node = stack.pop();
        component.push(node);
        for (const next of adjacent.get(node)) {
          if (!seen.has(next)) {
            seen.add(next);
            stack.push(next);
          }
        }
      }
      result.push(component.sort(byName));
    }
    return result;
  }

  // Tarjan's algorithm (directed graphs only).
  stronglyConnected() {
    if (!this.directed) throw new GraphError('Strongly connected components need a directed graph');
    const index = new Map();
    const low = new Map();
    const onStack = new Set();
    const stack = [];
    const result = [];
    let counter = 0;
    const visit = (node) => {
      index.set(node, counter);
      low.set(node, counter++);
      stack.push(node);
      onStack.add(node);
      for (const next of this.neighbors(node)) {
        if (!index.has(next)) {
          visit(next);
          low.set(node, Math.min(low.get(node), low.get(next)));
        } else if (onStack.has(next)) low.set(node, Math.min(low.get(node), index.get(next)));
      }
      if (low.get(node) === index.get(node)) {
        const component = [];
        let member;
        do {
          member = stack.pop();
          onStack.delete(member);
          component.push(member);
        } while (member !== node);
        result.push(component.sort(byName));
      }
    };
    for (const node of this.nodes) if (!index.has(node)) visit(node);
    return result.sort((a, b) => byName(a[0], b[0]));
  }

  // Alphabetically smallest topological order (Kahn's algorithm); throws on a cycle.
  topologicalSort() {
    if (!this.directed) throw new GraphError('A topological order needs a directed graph');
    const indegree = new Map(this.nodes.map((n) => [n, 0]));
    for (const { to } of this.edges) indegree.set(to, indegree.get(to) + 1);
    const ready = this.nodes.filter((n) => indegree.get(n) === 0);
    const order = [];
    while (ready.length > 0) {
      ready.sort(byName);
      const node = ready.shift();
      order.push(node);
      for (const next of this.neighbors(node)) {
        indegree.set(next, indegree.get(next) - 1);
        if (indegree.get(next) === 0) ready.push(next);
      }
    }
    if (order.length < this.nodes.length) throw new GraphError('The graph has a cycle, so it has no topological order');
    return order;
  }

  // A cycle as ['a', 'b', 'c', 'a'], or null for a forest / acyclic digraph.
  findCycle() {
    const state = new Map(); // 1 = on the current path, 2 = finished
    const path = [];
    let found = null;
    const visit = (node, parent) => {
      state.set(node, 1);
      path.push(node);
      for (const next of this.neighbors(node)) {
        if (found) return;
        if (!this.directed && next === parent) continue;
        if (state.get(next) === 1) {
          found = [...path.slice(path.indexOf(next)), next];
          return;
        }
        if (!state.has(next)) visit(next, node);
      }
      if (!found) {
        path.pop();
        state.set(node, 2);
      }
    };
    for (const node of this.nodes) {
      if (found) break;
      if (!state.has(node)) visit(node, null);
    }
    return found;
  }

  // Kruskal's algorithm on an undirected graph; `trees` is the number of components spanned.
  minimumSpanningTree() {
    if (this.directed) throw new GraphError('A spanning tree needs an undirected graph');
    const parent = new Map(this.nodes.map((n) => [n, n]));
    const find = (n) => {
      while (parent.get(n) !== n) {
        parent.set(n, parent.get(parent.get(n)));
        n = parent.get(n);
      }
      return n;
    };
    const sorted = this.edges
      .map(({ from, to, weight }) => ({ from: from < to ? from : to, to: from < to ? to : from, weight }))
      .sort((a, b) => a.weight.cmp(b.weight) || byName(a.from, b.from) || byName(a.to, b.to));
    const chosen = [];
    let total = ZERO;
    for (const edge of sorted) {
      const [a, b] = [find(edge.from), find(edge.to)];
      if (a === b) continue;
      parent.set(a, b);
      chosen.push(edge);
      total = total.add(edge.weight);
    }
    return { edges: chosen, weight: total, trees: this.nodes.length - chosen.length };
  }

  // Two-colouring of the graph (edge directions ignored): [setA, setB], or null if an odd cycle exists.
  bipartition() {
    const adjacent = this.#undirectedNeighbors();
    const colour = new Map();
    for (const start of this.nodes) {
      if (colour.has(start)) continue;
      colour.set(start, 0);
      const queue = [start];
      while (queue.length > 0) {
        const node = queue.shift();
        for (const next of [...adjacent.get(node)].sort(byName)) {
          if (!colour.has(next)) {
            colour.set(next, 1 - colour.get(node));
            queue.push(next);
          } else if (colour.get(next) === colour.get(node)) return null;
        }
      }
    }
    return [0, 1].map((c) => this.nodes.filter((n) => colour.get(n) === c));
  }

  toString() {
    const arrow = this.directed ? '->' : '-';
    const used = new Set();
    const parts = this.edges.map(({ from, to, weight }) => {
      used.add(from).add(to);
      return `${from}${arrow}${to}${weight.equals(1) ? '' : `:${weight}`}`;
    });
    return [...parts, ...this.nodes.filter((n) => !used.has(n))].join(', ');
  }

  toJSON() {
    return { directed: this.directed, nodes: [...this.nodes], edges: this.edges.map((e) => ({ from: e.from, to: e.to, weight: e.weight.toString() })) };
  }
}
