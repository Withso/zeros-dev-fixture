// Calendar arithmetic on the proleptic Gregorian calendar, without time zones or JavaScript's Date.
//
// A date is { year, month, day } (month 1-12); every function also accepts an ISO "YYYY-MM-DD" string.
//
//   addDays('2024-02-28', 2)          { year: 2024, month: 3, day: 1 }
//   dayOfWeek('2024-03-31')           0 (Sunday)  ...  6 (Saturday)
//   isoWeek('2021-01-03')             { year: 2020, week: 53 }
//   easter(2025)                      { year: 2025, month: 4, day: 20 }
//   nthWeekday(2024, 11, 4, 4)        the fourth Thursday of November 2024
//   businessDays(a, b, { holidays })  weekdays in [a, b)

export const MIN_YEAR = -999999;
export const MAX_YEAR = 999999;
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const mod = (a, b) => ((a % b) + b) % b;

export function isLeapYear(year) {
  if (!Number.isInteger(year)) throw new TypeError('Expected an integer year');
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year, month) {
  if (!Number.isInteger(month) || month < 1 || month > 12) throw new RangeError(`Expected a month from 1 to 12, got ${String(month)}`);
  return month === 2 ? (isLeapYear(year) ? 29 : 28) : [4, 6, 9, 11].includes(month) ? 30 : 31;
}

export function daysInYear(year) {
  return isLeapYear(year) ? 366 : 365;
}

const make = (year, month, day) => Object.freeze({ year, month, day });

/** Parses "YYYY-MM-DD" (a leading + or - and 6 digits are allowed for years outside 0000-9999). */
export function parseDate(text) {
  if (typeof text !== 'string') throw new TypeError('Expected a string');
  const m = /^([+-]\d{6}|\d{4})-(\d{2})-(\d{2})$/.exec(text.trim());
  if (m === null) throw new SyntaxError(`Invalid date ${JSON.stringify(text)}: expected YYYY-MM-DD`);
  return toDate({ year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) });
}

/** Validates a date (an object or an ISO string) and returns it as a frozen { year, month, day }. */
export function toDate(value) {
  if (typeof value === 'string') return parseDate(value);
  if (value === null || typeof value !== 'object') throw new TypeError('Expected a date: { year, month, day } or "YYYY-MM-DD"');
  const { year, month, day } = value;
  if (!Number.isInteger(year) || year < MIN_YEAR || year > MAX_YEAR) throw new RangeError(`Expected a year from ${MIN_YEAR} to ${MAX_YEAR}, got ${String(year)}`);
  if (!Number.isInteger(month) || month < 1 || month > 12) throw new RangeError(`Expected a month from 1 to 12, got ${String(month)}`);
  if (!Number.isInteger(day) || day < 1 || day > daysInMonth(year, month)) {
    throw new RangeError(`Expected a day from 1 to ${daysInMonth(year, month)} for ${MONTHS[month - 1]} ${year}, got ${String(day)}`);
  }
  return make(year, month, day);
}

/** "YYYY-MM-DD" (years outside 0-9999 get a sign and six digits). */
export function formatDate(value) {
  const { year, month, day } = toDate(value);
  const y = year >= 0 && year <= 9999 ? String(year).padStart(4, '0') : `${year < 0 ? '-' : '+'}${String(Math.abs(year)).padStart(6, '0')}`;
  return `${y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** The number of days since 1970-01-01 (negative before it). */
export function toDays(value) {
  const { year, month, day } = toDate(value);
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

/** The date `days` days after 1970-01-01. */
export function fromDays(days) {
  if (!Number.isInteger(days)) throw new TypeError('Expected an integer number of days');
  const z = days + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const day = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const month = mp + (mp < 10 ? 3 : -9);
  return toDate({ year: yoe + era * 400 + (month <= 2 ? 1 : 0), month, day });
}

/** The Julian Day Number: the count of days since noon on 4713-11-24 BC (Gregorian), the usual astronomers' day count. */
export function toJulianDay(value) {
  return toDays(value) + 2440588;
}

export function fromJulianDay(jdn) {
  return fromDays(jdn - 2440588);
}

/** 0 for Sunday through 6 for Saturday. */
export function dayOfWeek(value) {
  return mod(toDays(value) + 4, 7);
}

export function weekdayName(value) {
  return WEEKDAYS[dayOfWeek(value)];
}

export function monthName(month) {
  if (!Number.isInteger(month) || month < 1 || month > 12) throw new RangeError(`Expected a month from 1 to 12, got ${String(month)}`);
  return MONTHS[month - 1];
}

/** -1, 0 or 1 as a is before, the same as, or after b. */
export function compareDates(a, b) {
  return Math.sign(toDays(a) - toDays(b));
}

export function addDays(value, n) {
  if (!Number.isInteger(n)) throw new TypeError('Expected an integer number of days');
  return fromDays(toDays(value) + n);
}

/** The number of days from a to b (negative if b is earlier). */
export function diffDays(a, b) {
  return toDays(b) - toDays(a);
}

/** Adds months; a day that does not exist in the target month is moved back to its last day (Jan 31 + 1 month = Feb 28 or 29). */
export function addMonths(value, n) {
  if (!Number.isInteger(n)) throw new TypeError('Expected an integer number of months');
  const { year, month, day } = toDate(value);
  const total = year * 12 + (month - 1) + n;
  const newYear = Math.floor(total / 12);
  const newMonth = mod(total, 12) + 1;
  return toDate({ year: newYear, month: newMonth, day: Math.min(day, daysInMonth(newYear, newMonth)) });
}

export function addYears(value, n) {
  if (!Number.isInteger(n)) throw new TypeError('Expected an integer number of years');
  return addMonths(value, 12 * n);
}

/** 1 for January 1st through 365 or 366. */
export function dayOfYear(value) {
  const date = toDate(value);
  return diffDays({ year: date.year, month: 1, day: 1 }, date) + 1;
}

/** 1 for Monday through 7 for Sunday (ISO 8601). */
export function isoWeekday(value) {
  return mod(dayOfWeek(value) + 6, 7) + 1;
}

/** The ISO 8601 week: { year, week }, where week 1 is the week containing the year's first Thursday. */
export function isoWeek(value) {
  const date = toDate(value);
  const thursday = addDays(date, 4 - isoWeekday(date));
  return { year: thursday.year, week: Math.floor((dayOfYear(thursday) - 1) / 7) + 1 };
}

/** The date of Easter Sunday in the Gregorian calendar (years 1583 and later). */
export function easter(year) {
  if (!Number.isInteger(year) || year < 1583 || year > MAX_YEAR) throw new RangeError(`Expected a Gregorian year from 1583 to ${MAX_YEAR}, got ${String(year)}`);
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return toDate({ year, month, day });
}

/**
 * The n-th given weekday of a month (weekday 0 = Sunday ... 6 = Saturday): nthWeekday(2024, 11, 4, 4) is the fourth
 * Thursday of November 2024. n = -1 means the last one. Throws RangeError if the month has no such day.
 */
export function nthWeekday(year, month, weekday, n) {
  if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6) throw new RangeError('Expected a weekday from 0 (Sunday) to 6 (Saturday)');
  if (!Number.isInteger(n) || n === 0 || n < -1 || n > 5) throw new RangeError('Expected n from 1 to 5, or -1 for the last');
  const length = daysInMonth(year, month);
  if (n === -1) {
    const last = toDate({ year, month, day: length });
    return addDays(last, -mod(dayOfWeek(last) - weekday, 7));
  }
  const first = toDate({ year, month, day: 1 });
  const day = 1 + mod(weekday - dayOfWeek(first), 7) + 7 * (n - 1);
  if (day > length) throw new RangeError(`${MONTHS[month - 1]} ${year} has no occurrence number ${n} of ${WEEKDAYS[weekday]}`);
  return toDate({ year, month, day });
}

function holidaySet(holidays) {
  if (!Array.isArray(holidays)) throw new TypeError('Expected holidays to be an array of dates');
  return new Set(holidays.map((h) => toDays(h)));
}

const isBusinessDay = (days, holidays) => {
  const weekday = mod(days + 4, 7);
  return weekday !== 0 && weekday !== 6 && !holidays.has(days);
};

/** The number of business days (Monday to Friday, not in `holidays`) from a up to but not including b; negative if b is earlier. */
export function businessDays(a, b, { holidays = [] } = {}) {
  const skip = holidaySet(holidays);
  let from = toDays(a);
  let to = toDays(b);
  const sign = from <= to ? 1 : -1;
  if (sign < 0) [from, to] = [to, from];
  let count = 0;
  for (let d = from; d < to; d++) if (isBusinessDay(d, skip)) count++;
  return sign * count;
}

/** The date n business days after (or, if n is negative, before) the given date. */
export function addBusinessDays(value, n, { holidays = [] } = {}) {
  if (!Number.isInteger(n)) throw new TypeError('Expected an integer number of business days');
  const skip = holidaySet(holidays);
  let days = toDays(value);
  const step = n < 0 ? -1 : 1;
  for (let left = Math.abs(n); left > 0;) {
    days += step;
    if (isBusinessDay(days, skip)) left--;
  }
  return fromDays(days);
}

/** The elapsed time from `birth` to `on` as whole { years, months, days } (the months are counted with addMonths' clamping). */
export function age(birth, on) {
  const from = toDate(birth);
  const to = toDate(on);
  if (compareDates(from, to) > 0) throw new RangeError('Expected the second date to be on or after the first');
  let months = (to.year - from.year) * 12 + (to.month - from.month);
  if (compareDates(addMonths(from, months), to) > 0) months--;
  return { years: Math.floor(months / 12), months: months % 12, days: diffDays(addMonths(from, months), to) };
}

/** A month laid out like the `cal` command, as an array of lines. `weekStart` is the first weekday (0 = Sunday, 1 = Monday). */
export function calendarMonth(year, month, { weekStart = 0 } = {}) {
  if (!Number.isInteger(weekStart) || weekStart < 0 || weekStart > 6) throw new RangeError('Expected weekStart from 0 to 6');
  const length = daysInMonth(year, month);
  const first = mod(dayOfWeek({ year, month, day: 1 }) - weekStart, 7);
  const title = `${MONTHS[month - 1]} ${year}`;
  const width = 20;
  const lines = [title.padStart(Math.floor((width + title.length) / 2)).trimEnd()];
  lines.push(Array.from({ length: 7 }, (_, i) => WEEKDAYS[(weekStart + i) % 7].slice(0, 2)).join(' '));
  let row = new Array(first).fill('  ');
  for (let day = 1; day <= length; day++) {
    row.push(String(day).padStart(2));
    if (row.length === 7) {
      lines.push(row.join(' '));
      row = [];
    }
  }
  if (row.length > 0) lines.push(row.join(' '));
  return lines;
}
