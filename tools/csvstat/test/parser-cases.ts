export const invalidCsvCases = [
  {
    name: "a quote inside an unquoted field",
    csv: 'a,b\n1,ba"d\n',
    diagnostic: 'Invalid CSV at line 2, record 2, field 2: Unexpected quote in an unquoted field; quote the entire field and escape embedded quotes as "".',
  },
  {
    name: "whitespace before an opening quote",
    csv: 'a,b\n1, "bad"\n',
    diagnostic: 'Invalid CSV at line 2, record 2, field 2: Unexpected quote in an unquoted field; quote the entire field and escape embedded quotes as "".',
  },
  {
    name: "text after a closing quote",
    csv: 'a,b\n1,"bad"junk\n',
    diagnostic: "Invalid CSV at line 2, record 2, field 2: Unexpected character after a closing quote; expected a comma, newline, or end of file.",
  },
  {
    name: "whitespace after a closing quote",
    csv: 'a,b\n1,"bad" \n',
    diagnostic: "Invalid CSV at line 2, record 2, field 2: Unexpected character after a closing quote; expected a comma, newline, or end of file.",
  },
  {
    name: "an unclosed quote at EOF",
    csv: 'a,b\n1,"bad',
    diagnostic: "Invalid CSV at line 2, record 2, field 2: Unclosed quoted field at end of file.",
  },
  {
    name: "an escaped quote without a closing quote at EOF",
    csv: 'a,b\n1,"bad""',
    diagnostic: "Invalid CSV at line 2, record 2, field 2: Unclosed quoted field at end of file.",
  },
  {
    name: "an unclosed CRLF multiline field",
    csv: 'a,b\r\n1,"one\r\ntwo\r\n',
    diagnostic: "Invalid CSV at line 4, record 2, field 2: Unclosed quoted field at end of file.",
  },
  {
    name: "a bad closing quote after an embedded CRLF",
    csv: 'a,b\r\n1,"one\r\ntwo"x\r\n',
    diagnostic: "Invalid CSV at line 3, record 2, field 2: Unexpected character after a closing quote; expected a comma, newline, or end of file.",
  },
  {
    name: "a malformed quote in the header",
    csv: 'a"bad,b\n1,2\n',
    diagnostic: 'Invalid CSV at line 1, record 1, field 1: Unexpected quote in an unquoted field; quote the entire field and escape embedded quotes as "".',
  },
  {
    name: "a malformed quote after a BOM, blank lines, and valid data",
    csv: '\uFEFF\r\na,b\r\n\r\n1,2\r\n3,ba"d\r\n',
    diagnostic: 'Invalid CSV at line 5, record 3, field 2: Unexpected quote in an unquoted field; quote the entire field and escape embedded quotes as "".',
  },
  {
    name: "a NUL byte after a closing quote",
    csv: 'a,b\n1,"bad"\0\n',
    diagnostic: "Invalid CSV at line 2: NUL bytes are not allowed.",
  },
  {
    name: "a missing column",
    csv: "a,b\n1\n",
    diagnostic: "Invalid CSV at line 2, record 2: Expected 2 columns from the header, found 1.",
  },
  {
    name: "an extra column",
    csv: "a,b\n1,2,3\n",
    diagnostic: "Invalid CSV at line 2, record 2: Expected 2 columns from the header, found 3.",
  },
  {
    name: "an extra trailing delimiter at EOF",
    csv: "a,b\n1,2,",
    diagnostic: "Invalid CSV at line 2, record 2: Expected 2 columns from the header, found 3.",
  },
  {
    name: "a short record after multiline CRLF data and a blank line",
    csv: 'a,b\r\n"one\r\ntwo",1\r\n\r\n2\r\n',
    diagnostic: "Invalid CSV at line 5, record 3: Expected 2 columns from the header, found 1.",
  },
  {
    name: "a short record with a comma in the quoted header",
    csv: '"a,b",c\n1\n',
    diagnostic: "Invalid CSV at line 2, record 2: Expected 2 columns from the header, found 1.",
  },
  {
    name: "a short record after a multiline CRLF header",
    csv: '"first\r\nheader",b\r\n1\r\n',
    diagnostic: "Invalid CSV at line 3, record 2: Expected 2 columns from the header, found 1.",
  },
  {
    name: "a short record after consecutive CRLF and LF blank lines",
    csv: "a,b\r\n\r\n\n1\n",
    diagnostic: "Invalid CSV at line 4, record 2: Expected 2 columns from the header, found 1.",
  },
  {
    name: "a bad quote after multiline data and mixed blank lines",
    csv: 'a,b\r\n"one\r\ntwo",1\r\n\r\n\n2,ba"d\r\n',
    diagnostic: 'Invalid CSV at line 6, record 3, field 2: Unexpected quote in an unquoted field; quote the entire field and escape embedded quotes as "".',
  },
  {
    name: "a short multiline record at EOF",
    csv: 'a,b\r\n"one\r\ntwo"',
    diagnostic: "Invalid CSV at line 3, record 2: Expected 2 columns from the header, found 1.",
  },
  {
    name: "a short record with CR-only newlines",
    csv: "a,b\r1\r",
    diagnostic: "Invalid CSV at line 2, record 2: Expected 2 columns from the header, found 1.",
  },
  {
    name: "an extra field with a one-column header",
    csv: "a\n1,2\n",
    diagnostic: "Invalid CSV at line 2, record 2: Expected 1 column from the header, found 2.",
  },
];
