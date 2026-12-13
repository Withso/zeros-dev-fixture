// Error classes shared by the lexer, parser and evaluator.

export class CalcError extends Error {
  constructor(message, pos) {
    super(pos === undefined ? message : `${message} at position ${pos}`);
    this.name = new.target.name;
    this.pos = pos;
  }
}
export class TokenizeError extends CalcError {}
export class ParseError extends CalcError {}
export class EvaluationError extends CalcError {}
export class DifferentiationError extends CalcError {}
export class NumericError extends CalcError {}
export class UnitError extends CalcError {}
export class MatrixError extends CalcError {}
export class NumberTheoryError extends CalcError {}
export class BaseError extends CalcError {}
export class PolynomialError extends CalcError {}
export class RegressionError extends CalcError {}
