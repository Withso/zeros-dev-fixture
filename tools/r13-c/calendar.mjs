// Calendar dates in the proleptic Gregorian calendar (years 1 to 9999), computed with integers only.
//
//   CalDate.parse('2024-02-29')         new CalDate(2024, 2, 29)         immutable
//   d.toString()                        '2024-02-29'
//   d.weekday  d.weekdayName            1 (Monday) .. 7 (Sunday), 'Thursday'
//   d.dayOfYear  d.isoWeek()            60, { year: 2024, week: 9 }
//   d.addDays(n) addMonths(n) addYears(n)    month ends are clamped: Jan 31 + 1 month = Feb 29 (leap years)
//   d.toDays()  CalDate.fromDays(n)     days since 1970-01-01
//   d.daysUntil(other)  d.difference(other)  d.workdaysUntil(other)
//   isLeapYear(y)  daysInMonth(y, m)  easter(y)  calendarMonth(y, m)
//
// No time zones or clocks are involved, so every result is deterministic.
export const MIN_YEAR = 1;
export const MAX_YEAR = 9999;

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const floorDiv = (a, b) => Math.floor(a / b);
const mod = (a, b) => ((a % b) + b) % b;

export const monthNames = Object.freeze([...MONTHS]);
export const weekdayNames = Object.freeze([...WEEKDAYS]);

export function isLeapYear(year) {
  checkYear(year);
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year, month) {
  checkYear(year);
  if (!Number.isInteger(month) || month < 1 || month > 12) throw new RangeError('month must be an integer from 1 to 12');
  return month === 2 ? (isLeapYear(year) ? 29 : 28) : [31, 0, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
}

function checkYear(year) {
  if (!Number.isInteger(year) || year < MIN_YEAR || year > MAX_YEAR) {
    throw new RangeError(`year must be an integer from ${MIN_YEAR} to ${MAX_YEAR}`);
  }
}

// Days since 1970-01-01 of a civil date (Howard Hinnant's algorithm).
function daysFromCivil(year, month, day) {
  const y = month <= 2 ? year - 1 : year;
  const era = floorDiv(y, 400);
  const yoe = y - era * 400;
  const doy = floorDiv(153 * (month + (month > 2 ? -3 : 9)) + 2, 5) + day - 1;
  const doe = yoe * 365 + floorDiv(yoe, 4) - floorDiv(yoe, 100) + doy;
  return era * 146097 + doe - 719468;
}

function civilFromDays(days) {
  const z = days + 719468;
  const era = floorDiv(z, 146097);
  const doe = z - era * 146097;
  const yoe = floorDiv(doe - floorDiv(doe, 1460) + floorDiv(doe, 36524) - floorDiv(doe, 146096), 365);
  const doy = doe - (365 * yoe + floorDiv(yoe, 4) - floorDiv(yoe, 100));
  const mp = floorDiv(5 * doy + 2, 153);
  const day = doy - floorDiv(153 * mp + 2, 5) + 1;
  const month = mp < 10 ? mp + 3 : mp - 9;
  return [yoe + era * 400 + (month <= 2 ? 1 : 0), month, day];
}

const MIN_DAYS = daysFromCivil(MIN_YEAR, 1, 1);
const MAX_DAYS = daysFromCivil(MAX_YEAR, 12, 31);

// ISO 8601 weeks: 53 in years whose January 1st is a Thursday (or a Wednesday in a leap year).
function weeksInYear(year) {
  const p = (y) => mod(y + floorDiv(y, 4) - floorDiv(y, 100) + floorDiv(y, 400), 7);
  return 52 + (p(year) === 4 || p(year - 1) === 3 ? 1 : 0);
}

export class CalDate {
  constructor(year, month, day) {
    checkYear(year);
    const length = daysInMonth(year, month);
    if (!Number.isInteger(day) || day < 1 || day > length) {
      throw new RangeError(`Invalid date ${year}-${String(month).padStart(2, '0')}-${day}: ${MONTHS[month - 1]} has ${length} days in ${year}`);
    }
    this.year = year;
    this.month = month;
    this.day = day;
    Object.freeze(this);
  }

  // "2024-02-29" (also "2024/2/29").
  static parse(text) {
    if (typeof text !== 'string') throw new TypeError('text must be a string');
    const m = /^\s*(\d{1,4})([-/])(\d{1,2})\2(\d{1,2})\s*$/.exec(text);
    if (!m) throw new SyntaxError(`Invalid date "${text}" (expected YYYY-MM-DD)`);
    return new CalDate(Number(m[1]), Number(m[3]), Number(m[4]));
  }

  static from(value) {
    return value instanceof CalDate ? value : CalDate.parse(value);
  }

  static fromDays(days) {
    if (!Number.isInteger(days) || days < MIN_DAYS || days > MAX_DAYS) {
      throw new RangeError(`The date must be between ${MIN_YEAR}-01-01 and ${MAX_YEAR}-12-31`);
    }
    return new CalDate(...civilFromDays(days));
  }

  // Uses the UTC fields of a JavaScript Date.
  static fromDate(date) {
    if (!(date instanceof Date) || Number.isNaN(date.getTime())) throw new TypeError('date must be a valid Date');
    return new CalDate(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
  }

  toDays() {
    return daysFromCivil(this.year, this.month, this.day);
  }

  toDate() {
    const d = new Date(0);
    d.setUTCFullYear(this.year, this.month - 1, this.day);
    return d;
  }

  // 1 = Monday ... 7 = Sunday (1970-01-01 was a Thursday).
  get weekday() {
    return mod(this.toDays() + 3, 7) + 1;
  }

  get weekdayName() {
    return WEEKDAYS[this.weekday - 1];
  }

  get dayOfYear() {
    return this.toDays() - daysFromCivil(this.year, 1, 1) + 1;
  }

  get isLeapYear() {
    return isLeapYear(this.year);
  }

  isoWeek() {
    let year = this.year;
    let week = floorDiv(this.dayOfYear - this.weekday + 10, 7);
    if (week < 1) {
      year -= 1;
      week = year < MIN_YEAR ? 52 : weeksInYear(year);
    } else if (week > weeksInYear(year)) {
      year += 1;
      week = 1;
    }
    return { year, week };
  }

  addDays(n) {
    if (!Number.isInteger(n)) throw new TypeError('days must be an integer');
    return CalDate.fromDays(this.toDays() + n);
  }

  // Month ends are clamped: 2024-01-31 plus one month is 2024-02-29.
  addMonths(n) {
    if (!Number.isInteger(n)) throw new TypeError('months must be an integer');
    const total = this.year * 12 + (this.month - 1) + n;
    const year = floorDiv(total, 12);
    const month = mod(total, 12) + 1;
    if (year < MIN_YEAR || year > MAX_YEAR) throw new RangeError(`The date must be between ${MIN_YEAR}-01-01 and ${MAX_YEAR}-12-31`);
    return new CalDate(year, month, Math.min(this.day, daysInMonth(year, month)));
  }

  addYears(n) {
    if (!Number.isInteger(n)) throw new TypeError('years must be an integer');
    return this.addMonths(n * 12);
  }

  // Whole days from this date to `other` (negative when other is earlier).
  daysUntil(other) {
    return CalDate.from(other).toDays() - this.toDays();
  }

  // Calendar difference { years, months, days, total, negative }: how long from this date to `other`.
  difference(other) {
    const o = CalDate.from(other);
    const negative = o.toDays() < this.toDays();
    const [a, b] = negative ? [o, this] : [this, o];
    let months = (b.year - a.year) * 12 + (b.month - a.month);
    if (b.day < a.day) months -= 1;
    const anchor = a.addMonths(months);
    return { years: floorDiv(months, 12), months: mod(months, 12), days: b.toDays() - anchor.toDays(), total: this.daysUntil(o), negative };
  }

  // Monday-to-Friday days from this date up to (not including) `other`; negative if other is earlier.
  workdaysUntil(other) {
    const o = CalDate.from(other);
    const sign = o.toDays() < this.toDays() ? -1 : 1;
    const [a, b] = sign === 1 ? [this, o] : [o, this];
    const n = b.toDays() - a.toDays();
    let count = floorDiv(n, 7) * 5;
    for (let k = 0, day = a.toDays() + floorDiv(n, 7) * 7; k < n % 7; k++, day++) {
      if (mod(day + 3, 7) < 5) count += 1;
    }
    return sign * count;
  }

  compare(other) {
    return Math.sign(this.toDays() - CalDate.from(other).toDays());
  }

  equals(other) {
    return this.compare(other) === 0;
  }

  toString() {
    return `${String(this.year).padStart(4, '0')}-${String(this.month).padStart(2, '0')}-${String(this.day).padStart(2, '0')}`;
  }

  toJSON() {
    return this.toString();
  }
}

// Gregorian Easter Sunday (Meeus/Jones/Butcher algorithm).
export function easter(year) {
  checkYear(year);
  const a = year % 19;
  const b = floorDiv(year, 100);
  const c = year % 100;
  const d = floorDiv(b, 4);
  const e = b % 4;
  const f = floorDiv(b + 8, 25);
  const g = floorDiv(b - f + 1, 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = floorDiv(c, 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = floorDiv(a + 11 * h + 22 * l, 451);
  const month = floorDiv(h + l - 7 * m + 114, 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new CalDate(year, month, day);
}

// A month as text, weeks starting on Monday:
//    February 2024
// Mo Tu We Th Fr Sa Su
//           1  2  3  4
export function calendarMonth(year, month) {
  const length = daysInMonth(year, month);
  const title = `${MONTHS[month - 1]} ${year}`;
  const lines = [title.padStart(Math.floor((20 + title.length) / 2)), 'Mo Tu We Th Fr Sa Su'];
  const cells = Array(new CalDate(year, month, 1).weekday - 1).fill('  ');
  for (let day = 1; day <= length; day++) cells.push(String(day).padStart(2, ' '));
  for (let i = 0; i < cells.length; i += 7) lines.push(cells.slice(i, i + 7).join(' ').trimEnd());
  return lines.join('\n');
}
