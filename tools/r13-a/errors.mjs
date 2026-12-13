// Error type shared by the lexer, parser and evaluator.

export class CalcError extends Error {
  constructor(message, pos = null) {
    super(message);
    this.name = 'CalcError';
    this.pos = pos;
  }
}
