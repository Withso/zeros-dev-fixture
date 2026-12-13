// Small constructors for building ASTs by hand (shared by the Taylor series and polynomial printers).

export const num = (value) => ({ type: 'num', value });
export const variable = (name) => ({ type: 'var', name });
export const bin = (op, left, right) => ({ type: 'binary', op, left, right });
export const un = (op, arg) => ({ type: 'unary', op, arg });

/** An integer literal (BigInt) that stays exact however large it is: its digits ride along as `raw`. */
export function intNode(value) {
  const node = num(Number(value));
  Object.defineProperty(node, 'raw', { value: value.toString() });
  return node;
}
