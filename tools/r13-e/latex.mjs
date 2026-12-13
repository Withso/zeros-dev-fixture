// LaTeX output: turns a syntax tree into LaTeX math source.
//
//   x^2 / (y + 1)      \frac{x^{2}}{y + 1}
//   2 * sin(x) ^ 2     2\sin^{2}\left(x\right)
//   sqrt(a + b) * pi   \sqrt{a + b} \cdot \pi
//
// Divisions become \frac and exponents get braces, so neither needs parentheses around its
// operands. Elsewhere parentheses mirror printer.mjs (only where the grouping matters).
// Multiplication is \cdot, except that a plain number directly before a letter, function or
// parenthesized group is written by juxtaposition: 2x, -3x, 2\sin\left(x\right).

const GREEK = new Set([
  'alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta', 'eta', 'theta', 'iota', 'kappa', 'lambda', 'mu',
  'nu', 'xi', 'pi', 'rho', 'sigma', 'tau', 'upsilon', 'phi', 'chi', 'psi', 'omega',
  'Gamma', 'Delta', 'Theta', 'Lambda', 'Xi', 'Pi', 'Sigma', 'Phi', 'Psi', 'Omega',
]);

// Functions LaTeX has a command for (sqrt is handled separately).
const NAMED_FUNCTIONS = new Set(['sin', 'cos', 'min', 'max']);
const TRIG = new Set(['sin', 'cos']);

// Binding strength, matching printer.mjs; a \frac is a self-contained block, so it counts as an atom.
const UNARY = 3;
const POWER = 4;
const ATOM = 5;
const BINARY = { '+': 1, '-': 1, '*': 2 };

const isNegativeNumber = (node) => node.text === undefined && (node.value < 0 || Object.is(node.value, -0));

function strength(node) {
  switch (node?.type) {
    case 'num':
      if (isNegativeNumber(node)) return UNARY;
      return texNumber(node).includes('\\times') ? BINARY['*'] : ATOM; // 1 \times 10^{3} acts like a product
    case 'var':
    case 'call':
      return ATOM;
    case 'unary':
      return UNARY;
    case 'binary':
      if (node.op === '^') return POWER;
      if (node.op === '/') return ATOM;
      if (Object.hasOwn(BINARY, node.op)) return BINARY[node.op];
      throw new TypeError(`unknown operator '${node.op}'`);
    default:
      throw new TypeError('invalid AST node');
  }
}

function texName(name) {
  if (typeof name !== 'string') throw new TypeError('name must be a string');
  if (GREEK.has(name)) return `\\${name}`;
  if (/^[A-Za-z]$/.test(name)) return name;
  const subscripted = /^([A-Za-z])_?(\d+)$/.exec(name);
  if (subscripted) return `${subscripted[1]}_{${subscripted[2]}}`;
  return `\\mathrm{${name.replace(/_/g, '\\_')}}`;
}

function texNumber(node) {
  let text = node.text;
  if (text === undefined) {
    if (typeof node.value !== 'number' || !Number.isFinite(node.value)) {
      throw new TypeError('num node needs a finite number value');
    }
    text = Object.is(node.value, -0) ? '-0' : String(node.value);
  }
  const scientific = /^(.*?)[eE]([+-]?\d+)$/.exec(text);
  return scientific ? `${scientific[1]} \\times 10^{${Number(scientific[2])}}` : text;
}

const PLAIN_NUMBER = /^\d*\.?\d+$|^\d+\.$/;
// What may follow a number without a \cdot: a letter, a command other than \frac, or a group.
const JUXTAPOSABLE = /^(?:[A-Za-z]|\\left\(|\(|\\(?!frac\b|times\b)[A-Za-z]+)/;

function print(node, style) {
  const wrap = (child, needsParens) => (needsParens ? `${style.open}${print(child, style)}${style.close}` : print(child, style));
  switch (node?.type) {
    case 'num':
      return texNumber(node);
    case 'var':
      return texName(node.name);
    case 'call': {
      const args = node.args.map((arg) => print(arg, style)).join(', ');
      if (node.name === 'sqrt' && node.args.length === 1) return `\\sqrt{${args}}`;
      const head = NAMED_FUNCTIONS.has(node.name) ? `\\${node.name}` : texName(node.name);
      return `${head}${style.open}${args}${style.close}`;
    }
    case 'unary':
      return `${node.op}${wrap(node.arg, strength(node.arg) <= UNARY)}`;
    case 'binary': {
      const { op, left, right } = node;
      if (op === '/') return `\\frac{${print(left, style)}}{${print(right, style)}}`;
      if (op === '^') {
        const exponent = print(right, style);
        // sin^2(x) style for trig functions, unless the exponent is a sign (sin^-1 reads as arcsin)
        if (left.type === 'call' && TRIG.has(left.name) && left.args.length === 1 && strength(right) > UNARY) {
          return `\\${left.name}^{${exponent}}${style.open}${print(left.args[0], style)}${style.close}`;
        }
        const baseText = print(left, style);
        const atomicBase = left.type === 'var' || left.type === 'call' || (left.type === 'num' && !isNegativeNumber(left) && !baseText.includes('\\times'));
        return `${atomicBase ? baseText : `${style.open}${baseText}${style.close}`}^{${exponent}}`;
      }
      const own = strength(node);
      const l = wrap(left, strength(left) < own);
      const r = wrap(right, strength(right) <= own);
      if (op === '*') {
        // a plain number (optionally negated) directly before a letter, command or group
        const coefficient = left.type === 'unary' && left.op === '-' ? left.arg : left;
        const implicit =
          style.implicit && right.type !== 'num' && coefficient.type === 'num' && !isNegativeNumber(coefficient) && PLAIN_NUMBER.test(l.replace(/^-/, '')) && JUXTAPOSABLE.test(r);
        return implicit ? `${l}${r}` : `${l} \\cdot ${r}`;
      }
      return `${l} ${op} ${r}`;
    }
    case 'def':
      return `${texName(node.name)}${style.open}${node.params.map(texName).join(', ')}${style.close} = ${print(node.body, style)}`;
    default:
      throw new TypeError('invalid AST node');
  }
}

// toLatex(tree, { autoSize = true, implicit = true }): LaTeX for a tree. autoSize uses
// \left( \right) instead of plain parentheses; implicit controls the 2x style of products.
export function toLatex(node, { autoSize = true, implicit = true } = {}) {
  return print(node, {
    open: autoSize ? '\\left(' : '(',
    close: autoSize ? '\\right)' : ')',
    implicit,
  });
}
