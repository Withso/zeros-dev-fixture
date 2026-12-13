// Error type shared by the lexer, parser and evaluator.
//
// `pos` is the character position in the source when one applies, and is also
// appended to the message ("... at position N").

export class CalcError extends Error {
  constructor(message, pos = null) {
    super(pos === null ? message : `${message} at position ${pos}`);
    this.name = "CalcError";
    this.pos = pos;
  }
}
