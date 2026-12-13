import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { CalDate, isLeapYear, daysInMonth, easter, calendarMonth } from './calc.mjs';

const D = (text) => CalDate.parse(text);
const S = String;

// ------------------------------------------------------------------ construction

test('constructor and parse build validated dates', () => {
  const d = new CalDate(2024, 2, 29);
  assert.deepEqual([d.year, d.month, d.day], [2024, 2, 29]);
  assert.equal(S(d), '2024-02-29');
  assert.equal(S(D('2024-2-9')), '2024-02-09');
  assert.equal(S(D(' 2024/03/05 ')), '2024-03-05');
  assert.equal(S(D('0099-12-31')), '0099-12-31');
  assert.ok(Object.isFrozen(d));
  assert.equal(CalDate.from(d), d);
  assert.equal(S(CalDate.from('2000-01-01')), '2000-01-01');
});

test('invalid dates are rejected with a helpful message', () => {
  assert.throws(() => D('2024-02-30'), { name: 'RangeError', message: 'Invalid date 2024-02-30: February has 29 days in 2024' });
  assert.throws(() => D('2023-02-29'), /February has 28 days in 2023/);
  assert.throws(() => D('2024-04-31'), /April has 30 days/);
  assert.throws(() => D('2024-13-01'), /month must be an integer from 1 to 12/);
  assert.throws(() => D('2024-00-10'), RangeError);
  assert.throws(() => D('0000-01-01'), /year must be an integer from 1 to 9999/);
  assert.throws(() => new CalDate(2024, 1.5, 1), RangeError);
  assert.throws(() => new CalDate(10000, 1, 1), RangeError);
  assert.throws(() => D('yesterday'), { name: 'SyntaxError', message: 'Invalid date "yesterday" (expected YYYY-MM-DD)' });
  assert.throws(() => D('2024-1/2'), SyntaxError);
  assert.throws(() => D(20240229), TypeError);
});

test('leap years and month lengths follow the Gregorian rules', () => {
  for (const [year, leap] of [[2024, true], [2023, false], [1900, false], [2000, true], [2100, false], [4, true], [400, true]]) {
    assert.equal(isLeapYear(year), leap, String(year));
  }
  assert.equal(daysInMonth(2024, 2), 29);
  assert.equal(daysInMonth(2023, 2), 28);
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((m) => daysInMonth(2023, m)), [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]);
  assert.equal(D('2024-02-29').isLeapYear, true);
  assert.throws(() => daysInMonth(2024, 0), RangeError);
  assert.throws(() => isLeapYear(0), RangeError);
});

// ----------------------------------------------------------------------- days

test('toDays counts days since 1970-01-01', () => {
  assert.equal(D('1970-01-01').toDays(), 0);
  assert.equal(D('1970-01-02').toDays(), 1);
  assert.equal(D('1969-12-31').toDays(), -1);
  assert.equal(D('2000-03-01').toDays(), 11017);
  assert.equal(D('2024-01-01').toDays(), 19723);
  assert.equal(D('2024-02-29').toDays(), 19782);
  assert.equal(D('0001-01-01').toDays(), -719162);
});

test('fromDays inverts toDays across the whole range', () => {
  const first = D('0001-01-01').toDays();
  const last = D('9999-12-31').toDays();
  for (let n = first; n <= last; n += 997) assert.equal(CalDate.fromDays(n).toDays(), n);
  assert.equal(S(CalDate.fromDays(last)), '9999-12-31');
  assert.equal(S(CalDate.fromDays(first)), '0001-01-01');
  assert.equal(S(CalDate.fromDays(0)), '1970-01-01');
  assert.throws(() => CalDate.fromDays(last + 1), /must be between 1-01-01 and 9999-12-31/);
  assert.throws(() => CalDate.fromDays(first - 1), RangeError);
  assert.throws(() => CalDate.fromDays(1.5), RangeError);
});

test('days and weekdays agree with the JavaScript Date object', () => {
  let state = 12345;
  const next = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
  for (let i = 0; i < 400; i++) {
    const year = 1 + Math.floor(next() * 9999);
    const month = 1 + Math.floor(next() * 12);
    const day = 1 + Math.floor(next() * daysInMonth(year, month));
    const d = new CalDate(year, month, day);
    const js = d.toDate();
    assert.equal(d.toDays(), Math.round(js.getTime() / 86_400_000), S(d));
    assert.equal(d.weekday, js.getUTCDay() === 0 ? 7 : js.getUTCDay(), S(d));
    assert.equal(S(CalDate.fromDate(js)), S(d));
  }
  assert.throws(() => CalDate.fromDate(new Date(NaN)), TypeError);
  assert.throws(() => CalDate.fromDate('2024-01-01'), TypeError);
});

// -------------------------------------------------------------------- weekdays

test('weekday, weekdayName and dayOfYear', () => {
  assert.equal(D('1970-01-01').weekdayName, 'Thursday');
  assert.equal(D('2000-01-01').weekdayName, 'Saturday');
  assert.equal(D('2024-02-29').weekdayName, 'Thursday');
  assert.equal(D('2024-07-04').weekday, 4);
  assert.equal(D('2023-10-01').weekday, 7);
  assert.equal(D('2024-02-29').dayOfYear, 60);
  assert.equal(D('2023-12-31').dayOfYear, 365);
  assert.equal(D('2024-12-31').dayOfYear, 366);
  assert.equal(D('2024-01-01').dayOfYear, 1);
});

test('isoWeek handles year boundaries and 53-week years', () => {
  const week = (text) => D(text).isoWeek();
  assert.deepEqual(week('2024-02-29'), { year: 2024, week: 9 });
  assert.deepEqual(week('2021-01-03'), { year: 2020, week: 53 });
  assert.deepEqual(week('2016-01-01'), { year: 2015, week: 53 });
  assert.deepEqual(week('2020-12-31'), { year: 2020, week: 53 });
  assert.deepEqual(week('2024-12-30'), { year: 2025, week: 1 });
  assert.deepEqual(week('2018-12-31'), { year: 2019, week: 1 });
  assert.deepEqual(week('2026-01-01'), { year: 2026, week: 1 });
  assert.deepEqual(week('2025-12-28'), { year: 2025, week: 52 });
  assert.deepEqual(week('0001-01-01'), { year: 1, week: 1 });
});

test('isoWeek matches the "week of the Thursday" definition for every day of 1990-2040', () => {
  for (let d = D('1990-01-01'); d.year < 2041; d = d.addDays(1)) {
    const thursday = d.addDays(4 - d.weekday);
    const expected = { year: thursday.year, week: Math.floor((thursday.dayOfYear - 1) / 7) + 1 };
    assert.deepEqual(d.isoWeek(), expected, S(d));
  }
});

// ------------------------------------------------------------------- arithmetic

test('addDays crosses months, years and leap days', () => {
  assert.equal(S(D('2024-02-28').addDays(1)), '2024-02-29');
  assert.equal(S(D('2023-02-28').addDays(1)), '2023-03-01');
  assert.equal(S(D('2024-12-31').addDays(1)), '2025-01-01');
  assert.equal(S(D('2024-03-01').addDays(-1)), '2024-02-29');
  assert.equal(S(D('2024-01-01').addDays(366)), '2025-01-01');
  assert.equal(S(D('2024-01-01').addDays(0)), '2024-01-01');
  assert.throws(() => D('9999-12-31').addDays(1), RangeError);
  assert.throws(() => D('2024-01-01').addDays(0.5), TypeError);
});

test('addMonths and addYears clamp to the end of the month', () => {
  assert.equal(S(D('2024-01-31').addMonths(1)), '2024-02-29');
  assert.equal(S(D('2023-01-31').addMonths(1)), '2023-02-28');
  assert.equal(S(D('2024-03-31').addMonths(-1)), '2024-02-29');
  assert.equal(S(D('2024-01-15').addMonths(12)), '2025-01-15');
  assert.equal(S(D('2024-11-30').addMonths(3)), '2025-02-28');
  assert.equal(S(D('2024-02-29').addYears(1)), '2025-02-28');
  assert.equal(S(D('2024-02-29').addYears(4)), '2028-02-29');
  assert.equal(S(D('2024-02-29').addYears(-1)), '2023-02-28');
  assert.throws(() => D('9999-12-01').addMonths(1), RangeError);
  assert.throws(() => D('2024-01-01').addYears(1.5), TypeError);
});

test('daysUntil, compare and equals', () => {
  assert.equal(D('2024-01-01').daysUntil('2024-12-25'), 359);
  assert.equal(D('2024-12-25').daysUntil('2024-01-01'), -359);
  assert.equal(D('2024-01-01').daysUntil(D('2025-01-01')), 366);
  assert.equal(D('2024-01-01').compare('2024-01-02'), -1);
  assert.equal(D('2024-01-02').compare('2024-01-01'), 1);
  assert.ok(D('2024-1-1').equals('2024-01-01'));
  assert.ok(!D('2024-01-01').equals('2024-01-02'));
});

test('addDays and daysUntil are inverse', () => {
  const start = D('1999-12-25');
  for (const n of [-40000, -366, -1, 0, 1, 59, 60, 365, 12345]) assert.equal(start.daysUntil(start.addDays(n)), n);
});

test('difference gives calendar years, months and days', () => {
  assert.deepEqual(D('2024-01-01').difference('2024-12-25'), { years: 0, months: 11, days: 24, total: 359, negative: false });
  assert.deepEqual(D('2024-12-25').difference('2024-01-01'), { years: 0, months: 11, days: 24, total: -359, negative: true });
  assert.deepEqual(D('2020-02-29').difference('2024-02-28'), { years: 3, months: 11, days: 30, total: 1460, negative: false });
  assert.deepEqual(D('2000-01-15').difference('2024-03-20'), { years: 24, months: 2, days: 5, total: 8831, negative: false });
  assert.deepEqual(D('2024-05-05').difference('2024-05-05'), { years: 0, months: 0, days: 0, total: 0, negative: false });
  assert.deepEqual(D('2024-01-31').difference('2024-03-01'), { years: 0, months: 1, days: 1, total: 30, negative: false });
});

test('workdaysUntil counts Monday to Friday days up to the end date', () => {
  assert.equal(D('2024-01-01').workdaysUntil('2024-01-08'), 5); // Monday to Monday
  assert.equal(D('2024-01-06').workdaysUntil('2024-01-08'), 0); // Saturday, Sunday
  assert.equal(D('2024-01-08').workdaysUntil('2024-01-01'), -5);
  assert.equal(D('2024-01-01').workdaysUntil('2024-01-01'), 0);
  assert.equal(D('2024-01-01').workdaysUntil('2024-01-06'), 5);
  assert.equal(D('2024-01-01').workdaysUntil('2025-01-01'), 262);
  // Compare with a day-by-day count over many start dates and lengths.
  for (const start of ['2024-01-01', '2024-01-03', '2024-01-06', '2024-01-07']) {
    for (let n = 0; n < 30; n++) {
      const a = D(start);
      let expected = 0;
      for (let k = 0; k < n; k++) if (a.addDays(k).weekday <= 5) expected += 1;
      assert.equal(a.workdaysUntil(a.addDays(n)), expected, `${start} + ${n}`);
    }
  }
});

// ---------------------------------------------------------------- easter, month

test('easter matches the published dates', () => {
  const known = { 1818: '1818-03-22', 1943: '1943-04-25', 2000: '2000-04-23', 2019: '2019-04-21', 2024: '2024-03-31', 2025: '2025-04-20', 2038: '2038-04-25', 2285: '2285-03-22' };
  for (const [year, date] of Object.entries(known)) assert.equal(S(easter(Number(year))), date, year);
  for (let year = 1900; year <= 2100; year++) assert.equal(easter(year).weekday, 7, `Easter ${year} is a Sunday`);
  assert.throws(() => easter(0), RangeError);
});

test('calendarMonth prints a Monday-first grid', () => {
  assert.equal(
    calendarMonth(2024, 2),
    ['   February 2024', 'Mo Tu We Th Fr Sa Su', '          1  2  3  4', ' 5  6  7  8  9 10 11', '12 13 14 15 16 17 18', '19 20 21 22 23 24 25', '26 27 28 29'].join('\n'),
  );
  assert.equal(calendarMonth(2023, 10).split('\n')[2], '                   1');
  assert.equal(calendarMonth(2021, 2).split('\n').length, 6); // starts on a Monday and has 28 days: four full weeks
  assert.throws(() => calendarMonth(2024, 13), RangeError);
});

test('dates serialise to JSON as ISO text', () => {
  assert.equal(JSON.stringify({ d: D('2024-02-29') }), '{"d":"2024-02-29"}');
});

// ----------------------------------------------------------------------- REPL

const REPL = fileURLToPath(new URL('./repl.mjs', import.meta.url));
const runRepl = (...input) => {
  const r = spawnSync(process.execPath, [REPL], { input: `${input.join('\n')}\n`, encoding: 'utf8', timeout: 10_000 });
  return { code: r.status, out: r.stdout.split('\n').filter(Boolean), err: r.stderr.split('\n').filter(Boolean) };
};

test('REPL :date runs every operation', () => {
  const { code, out, err } = runRepl(
    ':date info 2024-02-29',
    ':date add 2024-01-31 1 month',
    ':date add 2024-12-31 2 weeks',
    ':date diff 2024-01-01 2024-12-25',
    ':date diff 2024-12-25 2024-01-01',
    ':date diff 2024-05-05 2024-05-05',
    ':date workdays 2024-01-01 2024-01-08',
    ':date cal 2024 2',
    ':date easter 2024',
  );
  assert.equal(code, 0);
  assert.deepEqual(err, []);
  assert.deepEqual(out, [
    'Thursday 2024-02-29, day 60 of 366, ISO week 2024-W09',
    '2024-02-29',
    '2025-01-14',
    '359 days (11 months, 24 days)',
    '-359 days (earlier by 11 months, 24 days)',
    '0 days',
    '5',
    '   February 2024',
    'Mo Tu We Th Fr Sa Su',
    '          1  2  3  4',
    ' 5  6  7  8  9 10 11',
    '12 13 14 15 16 17 18',
    '19 20 21 22 23 24 25',
    '26 27 28 29',
    '2024-03-31',
  ]);
});

test('REPL :date reports usage problems and invalid dates', () => {
  const { code, out, err } = runRepl(':date', ':date foo', ':date info', ':date info 2024-02-30', ':date add 2024-01-01 x day', ':date add 2024-01-01 1 fortnight', ':date cal 2024 13', ':date easter 0');
  assert.equal(code, 0);
  assert.deepEqual(out, []);
  assert.equal(err.length, 8);
  assert.match(err[0], /usage: :date <info\|add/);
  assert.match(err[1], /unknown date operation "foo"/);
  assert.match(err[2], /usage: :date info <date>/);
  assert.match(err[3], /February has 29 days in 2024/);
  assert.match(err[4], /"x" is not a whole number/);
  assert.match(err[5], /unknown unit "fortnight"/);
  assert.match(err[6], /month must be an integer/);
  assert.match(err[7], /year must be an integer/);
});
