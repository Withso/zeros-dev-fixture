import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isLeapYear, daysInMonth, daysInYear, parseDate, formatDate, toDays, fromDays, toJulianDay, fromJulianDay, dayOfWeek, weekdayName,
  monthName, compareDates, addDays, diffDays, addMonths, addYears, dayOfYear, isoWeekday, isoWeek, easter, nthWeekday, businessDays,
  addBusinessDays, age, calendarMonth,
} from './calc.mjs';
import { MAX_YEAR, MIN_YEAR, toDate } from './calendar.mjs';

const D = (text) => parseDate(text);
const show = (date) => formatDate(date);

function rng(seed) {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
}

// An independent oracle: JavaScript's own UTC date arithmetic (valid for years 1000-9999 here).
const utcDays = (y, m, d) => Math.round(Date.UTC(y, m - 1, d) / 86400000);

test('leap years and month lengths', () => {
  assert.deepEqual([1900, 2000, 2023, 2024, 2100, 2400].map(isLeapYear), [false, true, false, true, false, true]);
  assert.equal(isLeapYear(-4), true);
  assert.equal(isLeapYear(0), true);
  assert.deepEqual([1, 2, 3, 4, 6, 9, 11, 12].map((m) => daysInMonth(2023, m)), [31, 28, 31, 30, 30, 30, 30, 31]);
  assert.equal(daysInMonth(2024, 2), 29);
  assert.equal(daysInYear(2024), 366);
  assert.equal(daysInYear(1900), 365);
  assert.throws(() => daysInMonth(2024, 13), RangeError);
  assert.throws(() => isLeapYear(2024.5), TypeError);
});

test('parseDate and formatDate round-trip, including padded and signed years', () => {
  assert.deepEqual({ ...D('2024-03-01') }, { year: 2024, month: 3, day: 1 });
  assert.equal(show(D('0042-01-09')), '0042-01-09');
  assert.equal(show({ year: 5, month: 12, day: 25 }), '0005-12-25');
  assert.equal(show({ year: -44, month: 3, day: 15 }), '-000044-03-15');
  assert.equal(show({ year: 12345, month: 1, day: 1 }), '+012345-01-01');
  assert.equal(show(D('+012345-01-01')), '+012345-01-01');
  assert.equal(show(D(' 2024-02-29 ')), '2024-02-29');
});

test('invalid dates are rejected with clear errors', () => {
  assert.throws(() => D('2023-02-29'), /Expected a day from 1 to 28 for February 2023, got 29/);
  assert.throws(() => D('2024-13-01'), RangeError);
  assert.throws(() => D('2024-00-10'), RangeError);
  assert.throws(() => D('2024-04-31'), RangeError);
  assert.throws(() => D('24-1-1'), SyntaxError);
  assert.throws(() => D('2024/01/01'), SyntaxError);
  assert.throws(() => D(20240101), TypeError);
  assert.throws(() => toDate({ year: 2024, month: 1 }), RangeError);
  assert.throws(() => toDate({ year: 2024.5, month: 1, day: 1 }), RangeError);
  assert.throws(() => toDate({ year: MAX_YEAR + 1, month: 1, day: 1 }), RangeError);
  assert.throws(() => toDate({ year: MIN_YEAR - 1, month: 1, day: 1 }), RangeError);
  assert.throws(() => toDate(null), TypeError);
});

test('toDays and fromDays: the epoch, a leap day and negative days', () => {
  assert.equal(toDays('1970-01-01'), 0);
  assert.equal(toDays('1970-01-02'), 1);
  assert.equal(toDays('1969-12-31'), -1);
  assert.equal(toDays('2000-03-01'), 11017);
  assert.equal(show(fromDays(0)), '1970-01-01');
  assert.equal(show(fromDays(-1)), '1969-12-31');
  assert.equal(show(fromDays(11016)), '2000-02-29');
  assert.throws(() => fromDays(1.5), TypeError);
});

test('property: toDays agrees with JavaScript Date over 1000-9999, and fromDays inverts it', () => {
  const next = rng(2024);
  for (let k = 0; k < 400; k++) {
    const year = 1000 + Math.floor(next() * 9000);
    const month = 1 + Math.floor(next() * 12);
    const day = 1 + Math.floor(next() * daysInMonth(year, month));
    assert.equal(toDays({ year, month, day }), utcDays(year, month, day), `${year}-${month}-${day}`);
    assert.deepEqual({ ...fromDays(utcDays(year, month, day)) }, { year, month, day });
  }
});

test('property: fromDays is exact over a huge range, one day at a time near the edges', () => {
  for (const base of [-1_000_000, -146097, 0, 146097, 1_000_000, 100_000_000]) {
    for (let n = base; n < base + 800; n++) {
      const date = fromDays(n);
      assert.equal(toDays(date), n);
      if (n > base) assert.equal(compareDates(fromDays(n - 1), date), -1);
    }
  }
});

test('Julian day numbers', () => {
  assert.equal(toJulianDay('2000-01-01'), 2451545);
  assert.equal(toJulianDay('1970-01-01'), 2440588);
  assert.equal(toJulianDay('1858-11-17'), 2400001); // the Modified Julian Date epoch
  assert.equal(show(fromJulianDay(2451545)), '2000-01-01');
  assert.equal(show(fromJulianDay(toJulianDay('1582-10-15'))), '1582-10-15');
});

test('dayOfWeek and weekday names', () => {
  assert.equal(dayOfWeek('1970-01-01'), 4);
  assert.equal(weekdayName('1970-01-01'), 'Thursday');
  assert.equal(weekdayName('2024-03-31'), 'Sunday');
  assert.equal(weekdayName('2000-01-01'), 'Saturday');
  assert.equal(weekdayName('1969-07-20'), 'Sunday'); // the Moon landing
  assert.equal(weekdayName({ year: 1, month: 1, day: 1 }), 'Monday');
  assert.equal(monthName(3), 'March');
  assert.throws(() => monthName(0), RangeError);
});

test('property: dayOfWeek, dayOfYear and isoWeekday agree with Date', () => {
  const next = rng(7);
  for (let k = 0; k < 300; k++) {
    const year = 1600 + Math.floor(next() * 800);
    const month = 1 + Math.floor(next() * 12);
    const day = 1 + Math.floor(next() * daysInMonth(year, month));
    const reference = new Date(Date.UTC(year, month - 1, day));
    const date = { year, month, day };
    assert.equal(dayOfWeek(date), reference.getUTCDay());
    assert.equal(isoWeekday(date), reference.getUTCDay() === 0 ? 7 : reference.getUTCDay());
    assert.equal(dayOfYear(date), Math.round((reference - Date.UTC(year, 0, 1)) / 86400000) + 1);
  }
});

test('addDays, diffDays and compareDates', () => {
  assert.equal(show(addDays('2024-02-28', 2)), '2024-03-01');
  assert.equal(show(addDays('2023-02-28', 1)), '2023-03-01');
  assert.equal(show(addDays('2024-01-01', -1)), '2023-12-31');
  assert.equal(show(addDays('2024-01-01', 366)), '2025-01-01');
  assert.equal(diffDays('2024-01-01', '2024-12-31'), 365);
  assert.equal(diffDays('2024-03-01', '2024-02-01'), -29);
  assert.equal(diffDays('2000-01-01', '2000-01-01'), 0);
  assert.equal(compareDates('2024-01-01', '2024-01-02'), -1);
  assert.equal(compareDates('2024-01-02', '2024-01-01'), 1);
  assert.equal(compareDates({ year: 2024, month: 1, day: 1 }, '2024-01-01'), 0);
  assert.throws(() => addDays('2024-01-01', 1.5), TypeError);
});

test('addMonths clamps to the end of the month, and addYears handles leap days', () => {
  assert.equal(show(addMonths('2024-01-31', 1)), '2024-02-29');
  assert.equal(show(addMonths('2023-01-31', 1)), '2023-02-28');
  assert.equal(show(addMonths('2024-03-31', -1)), '2024-02-29');
  assert.equal(show(addMonths('2024-11-15', 3)), '2025-02-15');
  assert.equal(show(addMonths('2024-01-15', -13)), '2022-12-15');
  assert.equal(show(addMonths('2024-05-10', 0)), '2024-05-10');
  assert.equal(show(addYears('2024-02-29', 1)), '2025-02-28');
  assert.equal(show(addYears('2024-02-29', 4)), '2028-02-29');
  assert.equal(show(addYears('2024-02-29', -1)), '2023-02-28');
  assert.throws(() => addMonths('2024-01-01', 0.5), TypeError);
});

test('isoWeek follows ISO 8601 at the year boundaries', () => {
  assert.deepEqual(isoWeek('2021-01-03'), { year: 2020, week: 53 });
  assert.deepEqual(isoWeek('2024-12-30'), { year: 2025, week: 1 });
  assert.deepEqual(isoWeek('2018-12-31'), { year: 2019, week: 1 });
  assert.deepEqual(isoWeek('2016-01-01'), { year: 2015, week: 53 });
  assert.deepEqual(isoWeek('2024-01-01'), { year: 2024, week: 1 });
  assert.deepEqual(isoWeek('2024-03-31'), { year: 2024, week: 13 });
  assert.deepEqual(isoWeek('2015-12-31'), { year: 2015, week: 53 });
});

test('property: every ISO week has seven days, Monday to Sunday, in a single week-year', () => {
  const next = rng(33);
  for (let k = 0; k < 200; k++) {
    const date = fromDays(Math.floor(next() * 40000) - 10000);
    const monday = addDays(date, 1 - isoWeekday(date));
    const label = isoWeek(monday);
    for (let i = 0; i < 7; i++) assert.deepEqual(isoWeek(addDays(monday, i)), label);
    const nextMonday = addDays(monday, 7);
    assert.ok(isoWeek(nextMonday).week === label.week + 1 || isoWeek(nextMonday).week === 1);
    assert.ok(label.week >= 1 && label.week <= 53);
  }
});

test('easter matches the known dates, including the earliest and latest possible', () => {
  const known = { 2000: '2000-04-23', 2019: '2019-04-21', 2024: '2024-03-31', 2025: '2025-04-20', 1961: '1961-04-02', 1818: '1818-03-22', 1943: '1943-04-25', 2038: '2038-04-25', 2285: '2285-03-22' };
  for (const [year, expected] of Object.entries(known)) assert.equal(show(easter(Number(year))), expected, year);
  assert.throws(() => easter(1582), /from 1583/);
  assert.throws(() => easter(2024.5), RangeError);
});

test('property: Easter is always a Sunday between March 22 and April 25', () => {
  for (let year = 1583; year <= 4000; year++) {
    const date = easter(year);
    assert.equal(dayOfWeek(date), 0, String(year));
    assert.ok(compareDates(date, { year, month: 3, day: 22 }) >= 0 && compareDates(date, { year, month: 4, day: 25 }) <= 0, String(year));
  }
});

test('nthWeekday finds the n-th or last weekday of a month', () => {
  assert.equal(show(nthWeekday(2024, 11, 4, 4)), '2024-11-28'); // US Thanksgiving: fourth Thursday of November
  assert.equal(show(nthWeekday(2024, 5, 1, -1)), '2024-05-27'); // US Memorial Day: last Monday of May
  assert.equal(show(nthWeekday(2024, 9, 1, 1)), '2024-09-02'); // US Labor Day: first Monday of September
  assert.equal(show(nthWeekday(2024, 2, 4, 5)), '2024-02-29'); // a fifth Thursday that exists
  assert.equal(show(nthWeekday(2023, 2, 3, -1)), '2023-02-22');
  assert.throws(() => nthWeekday(2023, 2, 4, 5), /has no occurrence number 5 of Thursday/);
  assert.throws(() => nthWeekday(2024, 1, 7, 1), RangeError);
  assert.throws(() => nthWeekday(2024, 1, 1, 0), RangeError);
  assert.throws(() => nthWeekday(2024, 1, 1, 6), RangeError);
});

test('businessDays counts weekdays from the start up to but not including the end', () => {
  assert.equal(businessDays('2024-03-01', '2024-03-11'), 6);
  assert.equal(businessDays('2024-03-04', '2024-03-09'), 5);
  assert.equal(businessDays('2024-03-09', '2024-03-11'), 0); // Saturday to Monday
  assert.equal(businessDays('2024-03-11', '2024-03-01'), -6);
  assert.equal(businessDays('2024-03-01', '2024-03-01'), 0);
  assert.equal(businessDays('2024-01-01', '2025-01-01'), 262);
});

test('businessDays and addBusinessDays honor holidays', () => {
  const holidays = ['2024-03-05', { year: 2024, month: 3, day: 8 }];
  assert.equal(businessDays('2024-03-04', '2024-03-11', { holidays }), 3);
  assert.equal(show(addBusinessDays('2024-03-04', 3)), '2024-03-07');
  assert.equal(show(addBusinessDays('2024-03-04', 3, { holidays })), '2024-03-11');
  assert.equal(show(addBusinessDays('2024-03-08', 1)), '2024-03-11'); // over the weekend
  assert.equal(show(addBusinessDays('2024-03-11', -1)), '2024-03-08');
  assert.equal(show(addBusinessDays('2024-03-09', 0)), '2024-03-09');
  assert.throws(() => businessDays('2024-03-01', '2024-03-02', { holidays: 'x' }), TypeError);
  assert.throws(() => addBusinessDays('2024-03-01', 1.5), TypeError);
});

test('property: addBusinessDays and businessDays are consistent', () => {
  const next = rng(12);
  const holidays = ['2024-03-05', '2024-03-08', '2024-04-01', '2024-05-27'];
  for (let k = 0; k < 120; k++) {
    const start = fromDays(19800 + Math.floor(next() * 200));
    const n = Math.floor(next() * 40) + 1;
    const end = addBusinessDays(start, n, { holidays });
    assert.ok(dayOfWeek(end) % 6 !== 0 && !holidays.includes(show(end)), 'lands on a business day');
    // businessDays counts [start, end): the n business days after start are (start, end], so the counts differ by the two ends.
    const startIsBusiness = dayOfWeek(start) % 6 !== 0 && !holidays.includes(show(start));
    assert.equal(businessDays(start, end, { holidays }), n - 1 + (startIsBusiness ? 1 : 0));
  }
});

test('age is exact in years, months and days', () => {
  assert.deepEqual(age('1990-05-17', '2024-03-01'), { years: 33, months: 9, days: 13 });
  assert.deepEqual(age('2000-01-01', '2000-01-01'), { years: 0, months: 0, days: 0 });
  assert.deepEqual(age('2000-02-29', '2024-02-29'), { years: 24, months: 0, days: 0 });
  assert.deepEqual(age('2024-01-31', '2024-03-01'), { years: 0, months: 1, days: 1 }); // Jan 31 + 1 month = Feb 29
  assert.deepEqual(age('1999-12-31', '2000-01-01'), { years: 0, months: 0, days: 1 });
  assert.deepEqual(age('2020-06-15', '2021-06-14'), { years: 0, months: 11, days: 30 });
  assert.throws(() => age('2024-01-02', '2024-01-01'), /on or after/);
});

test('calendarMonth lays out a month like cal, Sunday or Monday first', () => {
  assert.deepEqual(calendarMonth(2024, 2), [
    '   February 2024',
    'Su Mo Tu We Th Fr Sa',
    '             1  2  3',
    ' 4  5  6  7  8  9 10',
    '11 12 13 14 15 16 17',
    '18 19 20 21 22 23 24',
    '25 26 27 28 29',
  ]);
  assert.deepEqual(calendarMonth(2024, 9, { weekStart: 1 }), [
    '   September 2024',
    'Mo Tu We Th Fr Sa Su',
    '                   1',
    ' 2  3  4  5  6  7  8',
    ' 9 10 11 12 13 14 15',
    '16 17 18 19 20 21 22',
    '23 24 25 26 27 28 29',
    '30',
  ]);
  assert.throws(() => calendarMonth(2024, 1, { weekStart: 7 }), RangeError);
  assert.throws(() => calendarMonth(2024, 13), RangeError);
  // Feb 2021 starts on a Monday: Monday-first it is exactly four full weeks (title + header + 4 rows), Sunday-first it needs five rows.
  assert.equal(calendarMonth(2021, 2, { weekStart: 1 }).length, 6);
  assert.equal(calendarMonth(2021, 2).length, 7);
});
