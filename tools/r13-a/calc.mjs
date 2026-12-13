// Small expression calculator. This module is the public entry point; the work
// is split across:
//   lexer.mjs      source text -> tokens        (tokenize)
//   parser.mjs     tokens -> AST                (parse, parseStatement)
//   evaluator.mjs  AST -> number                (evaluate, BUILTIN_FUNCTIONS)
//   format.mjs     AST -> source text           (unparse, prettify)
//   derivative.mjs symbolic derivatives         (differentiate, derivative, simplify)
//   solve.mjs      variables, compile, root finding (bisect, newton, findRoots)
//   plot.mjs       sample, table, plot (ASCII graphs)
//   calculus.mjs   integrate, taylor, taylorSeries
//   matrix.mjs     Matrix: exact matrices (det, inverse, rref, solve)
//   units.mjs      Quantity, convert: exact unit conversion
//   polynomial.mjs Polynomial: exact polynomial arithmetic, rational roots, factoring (expand)
//   calendar.mjs   Gregorian date arithmetic: addDays, dayOfWeek, isoWeek, easter, businessDays
//   strings.mjs    edit distance, LCS, KMP search, Z function, palindromes, fuzzy matching
//   markov.mjs     MarkovChain: exact stationary distributions, absorption, hitting times
//   logic.mjs      Boolean logic: parseLogic, truthTable, equivalent, simplifyLogic (Quine-McCluskey)
//   interval.mjs   exact Interval arithmetic, enclosure, refineRoot, isolateRoots
//   linprog.mjs    exact linear programming (two-phase simplex)
//   combinatorics.mjs permutations, combinations, partitions; Stirling, Bell, Catalan numbers; ranking
//   graph.mjs      Graph: shortest paths, spanning trees, components, topological order
//   geometry.mjs   exact plane geometry: Point, areas, convex hull, intersections, circumcircle
//   formatting.mjs toRadix/fromRadix (repeating digits), toRoman/fromRoman, toWords, toOrdinal
//   probability.mjs exact distributions (binomial, hypergeometric, Distribution) and the normal distribution
//   complex.mjs    Complex: exact complex numbers, quadraticRoots, evaluateAt
//   regression.mjs covariance, correlation, linearRegression, fitPolynomial, rSquared
//   number-theory.mjs  gcd, primes, factorize, modular arithmetic, continued fractions
//   exact.mjs      exact rational arithmetic for the evaluator (options.exact)
//   fraction.mjs   the Fraction class (BigInt numerator and denominator)
//   errors.mjs     CalcError, shared by the stages
// calc.mjs re-exports their public API and adds calc() and Calculator, which
// combine the stages.

import { CalcError } from './errors.mjs';
import { tokenize } from './lexer.mjs';
import { parse, parseStatement } from './parser.mjs';
import { BUILTIN_FUNCTIONS, evaluate, isBuiltin } from './evaluator.mjs';
import { Fraction } from './fraction.mjs';
import { prettify, unparse } from './format.mjs';
import { derivative, differentiate, simplify } from './derivative.mjs';
import { bisect, compile, findRoots, newton, variables } from './solve.mjs';
import { plot, sample, table } from './plot.mjs';
import { integrate, taylor, taylorSeries } from './calculus.mjs';
import { Matrix } from './matrix.mjs';
import { Polynomial, expand } from './polynomial.mjs';
import {
  addBusinessDays, addDays, addMonths, addYears, age, businessDays, calendarMonth, compareDates, dayOfWeek, dayOfYear, daysInMonth, daysInYear,
  diffDays, easter, formatDate, fromDays, fromJulianDay, isLeapYear, isoWeek, isoWeekday, monthName, nthWeekday, parseDate, toDays,
  toJulianDay, weekdayName,
} from './calendar.mjs';
import {
  applyEdits, closestMatches, editScript, findAll, hamming, isAnagram, isRotation, lcs, levenshtein, longestCommonSubstring,
  longestPalindrome, prefixFunction, similarity, zFunction,
} from './strings.mjs';
import { MarkovChain } from './markov.mjs';
import {
  equivalent, evalLogic, isContradiction, isSatisfiable, isTautology, logicVariables, minterms, parseLogic, simplifyLogic, toCNF, toDNF,
  truthTable, unparseLogic,
} from './logic.mjs';
import { Interval, enclosure, isolateRoots, refineRoot } from './interval.mjs';
import { linprog } from './linprog.mjs';
import {
  bell, cartesianProduct, catalan, combinations, combinationsWithReplacement, derangements, integerPartitions, multinomial,
  multisetPermutations, nextPermutation, partitionCount, permutationCount, permutationRank, permutationUnrank, permutations,
  powerSet, stirling1, stirling2,
} from './combinatorics.mjs';
import { Graph } from './graph.mjs';
import {
  Point, centroid, circumcircle, convexHull, cross, distance, distance2, isConvex, lineIntersection, orientation, perimeter,
  pointInPolygon, polygonArea, segmentIntersection, signedArea,
} from './geometry.mjs';
import { fromRadix, fromRoman, toOrdinal, toRadix, toRoman, toWords } from './formatting.mjs';
import {
  Distribution, binomialCdf, binomialPmf, geometricCdf, geometricPmf, hypergeometricPmf, normalCdf, normalPdf, normalQuantile,
} from './probability.mjs';
import { Complex, evaluateAt, quadraticRoots } from './complex.mjs';
import { correlation, covariance, fitPolynomial, linearRegression, rSquared } from './regression.mjs';
import { Quantity, convert, describeUnit, formatValue } from './units.mjs';
import {
  binomial, chineseRemainder, continuedFraction, convergents, divisors, eulerPhi, extendedGcd, factorial, factorize,
  factorString, fibonacci, fromContinuedFraction, gcd, isPrime, lcm, limitDenominator, modInverse, modPow, nextPrime,
  primesUpTo,
} from './number-theory.mjs';

export {
  binomial, chineseRemainder, continuedFraction, convergents, divisors, eulerPhi, extendedGcd, factorial, factorize,
  factorString, fibonacci, fromContinuedFraction, gcd, isPrime, lcm, limitDenominator, modInverse, modPow, nextPrime,
  primesUpTo,
};
export {
  addBusinessDays, addDays, addMonths, addYears, age, businessDays, calendarMonth, compareDates, dayOfWeek, dayOfYear, daysInMonth, daysInYear,
  diffDays, easter, formatDate, fromDays, fromJulianDay, isLeapYear, isoWeek, isoWeekday, monthName, nthWeekday, parseDate, toDays,
  toJulianDay, weekdayName,
};
export {
  applyEdits, closestMatches, editScript, findAll, hamming, isAnagram, isRotation, lcs, levenshtein, longestCommonSubstring,
  longestPalindrome, prefixFunction, similarity, zFunction,
};
export { MarkovChain };
export {
  equivalent, evalLogic, isContradiction, isSatisfiable, isTautology, logicVariables, minterms, parseLogic, simplifyLogic, toCNF, toDNF,
  truthTable, unparseLogic,
};
export { Interval, enclosure, isolateRoots, refineRoot };
export { linprog };
export {
  bell, cartesianProduct, catalan, combinations, combinationsWithReplacement, derangements, integerPartitions, multinomial,
  multisetPermutations, nextPermutation, partitionCount, permutationCount, permutationRank, permutationUnrank, permutations,
  powerSet, stirling1, stirling2,
};
export { Graph };
export {
  Point, centroid, circumcircle, convexHull, cross, distance, distance2, isConvex, lineIntersection, orientation, perimeter,
  pointInPolygon, polygonArea, segmentIntersection, signedArea,
};
export { fromRadix, fromRoman, toOrdinal, toRadix, toRoman, toWords };
export {
  Distribution, binomialCdf, binomialPmf, geometricCdf, geometricPmf, hypergeometricPmf, normalCdf, normalPdf, normalQuantile,
};
export { Complex, evaluateAt, quadraticRoots };
export { correlation, covariance, fitPolynomial, linearRegression, rSquared };
export { CalcError, Fraction, Matrix, Polynomial, expand, Quantity, convert, describeUnit, formatValue, tokenize, parse, parseStatement, evaluate, unparse, prettify, simplify, differentiate, derivative, variables, compile, bisect, newton, findRoots, sample, table, plot, integrate, taylor, taylorSeries, BUILTIN_FUNCTIONS };

const NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** Parses and evaluates an expression in one step. Pass { exact: true } for Fraction results. */
export function calc(src, vars = {}, funcs = {}, options = {}) {
  return evaluate(parse(src), vars, funcs, options);
}

/**
 * Holds variables and user-defined functions across statements.
 * run() returns the value of an expression, or undefined for a definition.
 * With { exact: true } every result is a Fraction.
 */
export class Calculator {
  constructor(vars = {}, options = {}) {
    if (vars === null || typeof vars !== 'object') {
      throw new TypeError('Expected variables to be an object');
    }
    if (options === null || typeof options !== 'object') {
      throw new TypeError('Expected options to be an object');
    }
    this.vars = vars;
    this.exact = Boolean(options.exact);
    this.functions = Object.create(null);
  }

  define(name, params, body) {
    if (typeof name !== 'string' || !NAME_RE.test(name)) {
      throw new CalcError(`Invalid function name ${JSON.stringify(name)}`);
    }
    if (isBuiltin(name)) {
      throw new CalcError(`Cannot redefine built-in function "${name}"`);
    }
    if (!Array.isArray(params) || params.some((p) => typeof p !== 'string' || !NAME_RE.test(p))) {
      throw new CalcError(`Invalid parameter list for function "${name}"`);
    }
    const seen = new Set();
    for (const param of params) {
      if (seen.has(param)) throw new CalcError(`Duplicate parameter "${param}" in function "${name}"`);
      seen.add(param);
    }
    this.functions[name] = { params: [...params], body };
  }

  run(src) {
    const statement = parseStatement(src);
    if (statement.type === 'define') {
      this.define(statement.name, statement.params, statement.body);
      return undefined;
    }
    return evaluate(statement, this.vars, this.functions, { exact: this.exact });
  }
}
