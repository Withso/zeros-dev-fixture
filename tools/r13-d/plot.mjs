// ASCII plotter: draws an expression as text.
//
//   console.log(plot("x", { from: 0, to: 4, width: 5, height: 5 }));
//
//   4 |   *
//     |  *
//     | *
//     |*
//   0 *----
//     0   4
//
// One `*` per column, the y axis (`|`) and x axis (`-`) where they fall inside the
// view, y labels at the top, bottom and axis rows, and x labels underneath.
// Points where the expression has no finite value (ln of a negative number, a
// division by zero) are left blank.

import { CalcError } from "./errors.mjs";
import { parse } from "./parser.mjs";
import { evaluate } from "./evaluator.mjs";

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;
const MAX_WIDTH = 1000;
const MAX_HEIGHT = 500;

const isFinite = (v) => typeof v === "number" && Number.isFinite(v);

function checkSize(value, name, max) {
  if (!Number.isInteger(value) || value < 2 || value > max) {
    throw new TypeError(`expected ${name} to be an integer from 2 to ${max}`);
  }
}

const label = (v) => String(Number(v.toPrecision(4)));

// Returns the plot as a string (lines joined with "\n", no trailing newline).
// Options: variable ("x"), from (-10), to (10), width (60), height (20), yMin and yMax
// (both or neither; default: fit the data), vars, funcs.
// Throws CalcError when no point has a finite value, TypeError for bad options.
export function plot(
  input,
  { variable = "x", from = -10, to = 10, width = 60, height = 20, yMin, yMax, vars = {}, funcs = {} } = {},
) {
  if (typeof variable !== "string" || !IDENTIFIER.test(variable)) {
    throw new TypeError("expected a variable name");
  }
  if (!isFinite(from) || !isFinite(to) || !(from < to)) {
    throw new TypeError("expected from and to to be finite numbers with from < to");
  }
  checkSize(width, "width", MAX_WIDTH);
  checkSize(height, "height", MAX_HEIGHT);
  const explicitRange = yMin !== undefined || yMax !== undefined;
  if (explicitRange && (!isFinite(yMin) || !isFinite(yMax) || !(yMin < yMax))) {
    throw new TypeError("expected yMin and yMax to be finite numbers with yMin < yMax, given together");
  }
  const ast = typeof input === "string" ? parse(input) : input;
  if (ast?.type === "def") throw new CalcError("Expected an expression, not a definition");

  // Sample one point per column.
  const scope = Object.assign(Object.create(null), vars);
  const ys = [];
  let firstError = null;
  for (let c = 0; c < width; c++) {
    scope[variable] = from + (c * (to - from)) / (width - 1);
    try {
      const v = evaluate(ast, scope, funcs);
      ys.push(isFinite(v) ? v : NaN);
    } catch (e) {
      if (!(e instanceof CalcError)) throw e;
      firstError ??= e.message;
      ys.push(NaN);
    }
  }
  const finite = ys.filter(Number.isFinite);
  if (finite.length === 0) {
    throw new CalcError(`Nothing to plot: ${firstError ?? "the expression has no finite values on the interval"}`);
  }

  let lo = yMin;
  let hi = yMax;
  if (!explicitRange) {
    lo = Math.min(...finite);
    hi = Math.max(...finite);
    if (lo === hi) {
      lo -= 1;
      hi += 1;
    }
  }
  const row = (y) => Math.round(((hi - y) / (hi - lo)) * (height - 1));

  const axisRow = lo <= 0 && 0 <= hi ? row(0) : -1;
  const axisCol = from <= 0 && 0 <= to ? Math.round(((0 - from) / (to - from)) * (width - 1)) : -1;
  const grid = Array.from({ length: height }, (_, r) =>
    Array.from({ length: width }, (_, c) => {
      if (r === axisRow) return c === axisCol ? "+" : "-";
      return c === axisCol ? "|" : " ";
    }),
  );
  ys.forEach((y, c) => {
    if (Number.isFinite(y) && y >= lo && y <= hi) grid[row(y)][c] = "*";
  });

  const labels = new Map([[0, label(hi)], [height - 1, label(lo)]]);
  if (axisRow >= 0 && !labels.has(axisRow)) labels.set(axisRow, "0");
  const margin = Math.max(...[...labels.values()].map((l) => l.length));
  const lines = grid.map((cells, r) => `${(labels.get(r) ?? "").padStart(margin)} ${cells.join("")}`);

  const left = label(from);
  const right = label(to);
  const gap = Math.max(1, width - left.length - right.length);
  lines.push(`${" ".repeat(margin + 1)}${left}${" ".repeat(gap)}${right}`);
  return lines.join("\n");
}
