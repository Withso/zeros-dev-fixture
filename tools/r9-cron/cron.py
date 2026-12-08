#!/usr/bin/env python3
"""Parse 5-field cron expressions and print the next run times.

A run is the instant the wall clock in --tz matches the expression, at
second 0. The start time is exclusive. When both day-of-month and
day-of-week are restricted (anything other than *), a date matches if
either field matches, which is the usual cron rule.

``r9-cron explain`` describes an expression in English. ``r9-cron validate``
checks a user crontab file and reports errors with line numbers.
``r9-cron diff`` lists run times that belong to one expression but not
another over a date range. ``r9-cron next --json`` prints upcoming runs
as a JSON array. ``r9-cron between`` lists every run in a date range, up
to ``--limit``. Daylight-saving gaps are skipped. When clocks fall back,
a wall time that occurs twice can produce two runs.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

_HORIZON = timedelta(days=366 * 40)
_MAX_DIFF = timedelta(days=366)
_DEFAULT_LIMIT = 100
_MAX_LIMIT = 100_000
_ALIASES = {
    "@yearly": "0 0 1 1 *",
    "@annually": "0 0 1 1 *",
    "@monthly": "0 0 1 * *",
    "@weekly": "0 0 * * 0",
    "@daily": "0 0 * * *",
    "@midnight": "0 0 * * *",
    "@hourly": "0 * * * *",
}
_MONTHS = {
    "JAN": 1,
    "FEB": 2,
    "MAR": 3,
    "APR": 4,
    "MAY": 5,
    "JUN": 6,
    "JUL": 7,
    "AUG": 8,
    "SEP": 9,
    "OCT": 10,
    "NOV": 11,
    "DEC": 12,
}
_WEEKDAYS = {
    "SUN": 0,
    "MON": 1,
    "TUE": 2,
    "WED": 3,
    "THU": 4,
    "FRI": 5,
    "SAT": 6,
}
_ALL_MINUTES = frozenset(range(60))
_ALL_HOURS = frozenset(range(24))
_ALL_DAYS = frozenset(range(1, 32))
_ALL_MONTHS = frozenset(range(1, 13))
_ALL_WEEKDAYS = frozenset(range(7))
_DOW_NAMES = (
    "Sunday",
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
)
_ENV_LINE = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*[ \t]*=[ \t]*.*$")
_MONTH_NAMES = (
    "",
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
)


class CronError(ValueError):
    """The expression, timezone, or requested schedule cannot be evaluated."""


@dataclass(frozen=True)
class CrontabProblem:
    """One invalid line in a user crontab. ``line`` is 1-based."""

    line: int
    message: str

    def __str__(self) -> str:
        return f"line {self.line}: {self.message}"


@dataclass(frozen=True)
class CronSchedule:
    """A parsed cron expression. Values are the numbers that field accepts."""

    minutes: frozenset[int]
    hours: frozenset[int]
    days_of_month: frozenset[int]
    months: frozenset[int]
    days_of_week: frozenset[int]
    dom_star: bool
    dow_star: bool
    expression: str

    def __str__(self) -> str:
        return self.expression


def parse_cron(expression: str) -> CronSchedule:
    """Parse a 5-field cron expression or a @alias."""
    if not isinstance(expression, str) or not expression.strip():
        raise CronError("cron expression must be a non-empty string")
    text = re.sub(r"\s*,\s*", ",", expression.strip())
    key = text.lower()
    if key == "@reboot":
        raise CronError("@reboot has no calendar time")
    if key.startswith("@") and key not in _ALIASES:
        raise CronError(f"unknown alias {text!r}")
    body = _ALIASES.get(key, text)
    fields = body.split()
    if len(fields) != 5:
        raise CronError(
            "expected 5 fields (minute hour day-of-month month day-of-week), "
            f"got {len(fields)} in {expression!r}"
        )
    minutes, _ = _parse_field(fields[0], "minute", 0, 59)
    hours, _ = _parse_field(fields[1], "hour", 0, 23)
    days, dom_star = _parse_field(fields[2], "day-of-month", 1, 31)
    months, _ = _parse_field(fields[3], "month", 1, 12, _MONTHS)
    weekdays, dow_star = _parse_field(
        fields[4], "day-of-week", 0, 6, _WEEKDAYS, sunday_seven=True
    )
    return CronSchedule(
        minutes=minutes,
        hours=hours,
        days_of_month=days,
        months=months,
        days_of_week=weekdays,
        dom_star=dom_star,
        dow_star=dow_star,
        expression=expression.strip(),
    )


def occurs_at(schedule: CronSchedule, moment: datetime) -> bool:
    """Return whether this aware instant is a fire time of the schedule.

    The wall-clock fields of ``moment`` are used as they stand, so pass a
    datetime already converted to the schedule's timezone.
    """
    if moment.tzinfo is None:
        raise CronError("occurs_at requires a timezone-aware datetime")
    if moment.second != 0 or moment.microsecond != 0:
        return False
    if moment.minute not in schedule.minutes or moment.hour not in schedule.hours:
        return False
    if moment.month not in schedule.months:
        return False
    return _day_matches(schedule, moment.date())


def next_runs(
    expression: str,
    *,
    count: int = 5,
    tz: str | ZoneInfo = "UTC",
    start: datetime | None = None,
) -> list[datetime]:
    """Return the next ``count`` run times strictly after ``start``.

    ``start`` defaults to the current time. A naive ``start`` is read in
    ``tz``. An aware ``start`` is an absolute instant; the expression is
    still evaluated in ``tz``. Results are timezone-aware and located in ``tz``.
    """
    if type(count) is not int or count < 1:
        raise CronError("count must be a positive integer")
    schedule = parse_cron(expression)
    zone = _zone(tz)
    moment = _coerce_start(start, zone)
    runs: list[datetime] = []
    cursor = moment
    for _ in range(count):
        cursor = _next_after(schedule, cursor, zone)
        runs.append(cursor)
    return runs


def _parse_field(
    field: str,
    name: str,
    lo: int,
    hi: int,
    names: dict[str, int] | None = None,
    *,
    sunday_seven: bool = False,
) -> tuple[frozenset[int], bool]:
    raw = field.strip().upper()
    if not raw:
        raise CronError(f"empty {name} field")
    star = raw == "*"
    values: set[int] = set()
    for part in raw.split(","):
        if not part:
            raise CronError(f"empty entry in {name} field {field!r}")
        if part.count("/") > 1:
            raise CronError(f"invalid step in {name} field {part!r}")
        step = 1
        base = part
        if "/" in part:
            base, step_text = part.split("/", 1)
            if not step_text.isdigit() or int(step_text) < 1:
                raise CronError(f"invalid step {step_text!r} in {name} field")
            step = int(step_text)
        upper = hi + 1 if sunday_seven else hi
        if base == "*":
            start, end = lo, hi
        elif "-" in base:
            left, right = base.split("-", 1)
            start = _token(left, name, lo, upper, names)
            end = _token(right, name, lo, upper, names)
        else:
            start = _token(base, name, lo, upper, names)
            # "5/10" means 5, 15, 25, ... through the top of the field.
            end = hi if "/" in part else start
        if start > end:
            raise CronError(f"{name} range {start}-{end} is reversed")
        for value in range(start, end + 1, step):
            if sunday_seven and value == 7:
                value = 0
            if not lo <= value <= hi:
                raise CronError(f"{name} value {value} is outside {lo}-{hi}")
            values.add(value)
    if not values:
        raise CronError(f"{name} field {field!r} matches nothing")
    return frozenset(values), star


def _token(
    token: str,
    name: str,
    lo: int,
    hi: int,
    names: dict[str, int] | None,
) -> int:
    if not token:
        raise CronError(f"invalid {name} value {token!r}")
    if names is not None and token in names:
        return names[token]
    if not token.isdigit():
        raise CronError(f"invalid {name} value {token!r}")
    value = int(token)
    if not lo <= value <= hi:
        raise CronError(f"{name} value {value} is outside {lo}-{hi}")
    return value


def _day_matches(schedule: CronSchedule, day: date) -> bool:
    dom_ok = day.day in schedule.days_of_month
    dow_ok = _cron_weekday(day) in schedule.days_of_week
    if schedule.dom_star and schedule.dow_star:
        return True
    if schedule.dom_star:
        return dow_ok
    if schedule.dow_star:
        return dom_ok
    # Cron runs when either restricted field matches.
    return dom_ok or dow_ok


def _cron_weekday(day: date) -> int:
    """Sunday=0 ... Saturday=6, matching cron rather than datetime.weekday."""
    return (day.weekday() + 1) % 7


def _zone(tz: str | ZoneInfo) -> ZoneInfo:
    if isinstance(tz, ZoneInfo):
        return tz
    if not isinstance(tz, str) or not tz.strip():
        raise CronError("tz must be an IANA timezone name")
    try:
        return ZoneInfo(tz)
    except ZoneInfoNotFoundError as exc:
        raise CronError(f"unknown timezone {tz!r}") from exc


def _coerce_start(start: datetime | None, zone: ZoneInfo) -> datetime:
    if start is None:
        return datetime.now(zone)
    if not isinstance(start, datetime):
        raise CronError("start must be a datetime")
    if start.tzinfo is None:
        return start.replace(tzinfo=zone)
    return start.astimezone(zone)


def shift(moment: datetime, delta: timedelta) -> datetime:
    """Add ``delta`` in absolute time and keep ``moment``'s timezone.

    Adding a timedelta directly to an aware datetime moves the wall clock
    and can skip the hour that repeats when daylight-saving time ends.
    """
    zone = moment.tzinfo
    if zone is None:
        raise CronError("internal: expected an aware datetime")
    return (_as_utc(moment) + delta).astimezone(zone)


def _as_utc(moment: datetime) -> datetime:
    return moment.astimezone(timezone.utc)


def _is_before(left: datetime, right: datetime) -> bool:
    """Absolute order. Same-zone ``<`` compares the wall clock and ignores fold."""
    return _as_utc(left) < _as_utc(right)


def _is_after(left: datetime, right: datetime) -> bool:
    return _as_utc(left) > _as_utc(right)


def _abs_between(later: datetime, earlier: datetime) -> timedelta:
    """Absolute ``later - earlier``. Same-zone subtraction is wall time."""
    return _as_utc(later) - _as_utc(earlier)


def _next_minute(moment: datetime, zone: ZoneInfo) -> datetime:
    """First minute boundary strictly after ``moment``."""
    local = moment.astimezone(zone).replace(second=0, microsecond=0)
    return shift(local, timedelta(minutes=1))


def _next_after(schedule: CronSchedule, after: datetime, zone: ZoneInfo) -> datetime:
    cursor = _next_minute(after, zone)
    deadline = shift(after, _HORIZON)
    steps = 0
    while not _is_after(cursor, deadline):
        steps += 1
        if steps > 10000:
            break
        local = cursor.astimezone(zone)
        if local.second != 0 or local.microsecond != 0:
            advanced = _next_minute(local, zone)
            cursor = advanced if _is_after(advanced, cursor) else shift(cursor, timedelta(minutes=1))
            continue
        if occurs_at(schedule, local):
            return local

        naive = datetime(local.year, local.month, local.day, local.hour, local.minute)
        match = _next_civil(schedule, naive)
        hits = [item for item in _resolve(match, zone) if _is_after(item, cursor)]
        if not hits:
            jumped = _first_existing_after(match, zone, cursor)
            cursor = jumped if _is_after(jumped, cursor) else shift(cursor, timedelta(minutes=1))
            continue

        earliest = min(hits, key=lambda item: item.timestamp())
        hidden = _hidden_fallback_run(schedule, cursor, earliest, zone)
        if hidden is not None:
            return hidden
        if _is_after(earliest, cursor) and occurs_at(schedule, earliest):
            return earliest
        cursor = shift(cursor, timedelta(minutes=1))
    raise CronError(
        f"no run of {schedule.expression!r} within 40 years after {after.isoformat()}"
    )


def _next_civil(schedule: CronSchedule, cur: datetime) -> datetime:
    """Soonest naive wall time at or after ``cur`` matching the fields.

    This ignores daylight-saving gaps. The caller resolves the wall time
    to a real instant.
    """
    cur = datetime(cur.year, cur.month, cur.day, cur.hour, cur.minute)
    limit = cur + _HORIZON
    minutes = sorted(schedule.minutes)
    hours = sorted(schedule.hours)
    previous: datetime | None = None
    while cur <= limit:
        if previous is not None and cur <= previous:
            raise CronError(f"internal error searching {schedule.expression!r}")
        previous = cur
        if cur.month not in schedule.months:
            cur = _first_of_next_month(cur, schedule.months)
            continue
        if not _day_matches(schedule, cur.date()):
            cur = (cur + timedelta(days=1)).replace(hour=0, minute=0)
            continue
        if cur.hour not in schedule.hours:
            later_hours = [hour for hour in hours if hour > cur.hour]
            if later_hours:
                cur = cur.replace(hour=later_hours[0], minute=0)
            else:
                cur = (cur + timedelta(days=1)).replace(hour=0, minute=0)
            continue
        if cur.minute not in schedule.minutes:
            later_minutes = [minute for minute in minutes if minute > cur.minute]
            if later_minutes:
                return cur.replace(minute=later_minutes[0])
            cur = (cur + timedelta(hours=1)).replace(minute=0)
            continue
        return cur
    raise CronError(
        f"no run of {schedule.expression!r} within 40 years of {cur.isoformat(sep=' ')}"
    )


def _first_of_next_month(cur: datetime, months: frozenset[int]) -> datetime:
    year, month = cur.year, cur.month
    for _ in range(12 * 41):
        if month == 12:
            year += 1
            month = 1
        else:
            month += 1
        if month in months:
            return datetime(year, month, 1)
    raise CronError("no matching month")


def _resolve(naive: datetime, zone: ZoneInfo) -> list[datetime]:
    """Real instants whose wall clock is ``naive``.

    Empty when the wall time falls in a daylight-saving gap. Two instants
    when it falls in a repeated hour. ``fold=0`` is the earlier one.
    """
    found: list[datetime] = []
    seen: set[float] = set()
    for fold in (0, 1):
        candidate = datetime(
            naive.year,
            naive.month,
            naive.day,
            naive.hour,
            naive.minute,
            tzinfo=zone,
            fold=fold,
        )
        back = candidate.astimezone(timezone.utc).astimezone(zone)
        same_wall = (
            back.year,
            back.month,
            back.day,
            back.hour,
            back.minute,
            back.fold,
        ) == (naive.year, naive.month, naive.day, naive.hour, naive.minute, fold)
        if not same_wall:
            continue
        stamp = candidate.timestamp()
        if stamp in seen:
            continue
        seen.add(stamp)
        found.append(candidate)
    found.sort(key=lambda item: item.timestamp())
    return found


def _first_existing_after(naive: datetime, zone: ZoneInfo, cursor: datetime) -> datetime:
    """First real instant after a wall time that does not exist (a DST gap)."""
    probe = naive
    for _ in range(240):
        probe += timedelta(minutes=1)
        hits = [item for item in _resolve(probe, zone) if _is_after(item, cursor)]
        if hits:
            return min(hits, key=lambda item: item.timestamp())
    return shift(cursor, timedelta(minutes=1))


def _hidden_fallback_run(
    schedule: CronSchedule,
    cursor: datetime,
    earliest: datetime,
    zone: ZoneInfo,
) -> datetime | None:
    """A run inside a repeated hour that civil order would otherwise skip.

    Only the nearest fallback can hold that run. A later one is after the
    next ordinary civil match in ``earliest``.
    """
    window = _fallback_window(cursor, earliest, zone)
    if window is None:
        return None
    origin, span = window
    walk = origin if _is_after(origin, cursor) else shift(cursor, timedelta(minutes=1))
    limit = shift(origin, timedelta(minutes=span))
    while _is_before(walk, limit) and _is_before(walk, earliest):
        local = walk.astimezone(zone)
        if local.second == 0 and local.microsecond == 0 and occurs_at(schedule, local):
            return local
        walk = shift(walk, timedelta(minutes=1))
    return None


def _fallback_window(
    start: datetime, end: datetime, zone: ZoneInfo
) -> tuple[datetime, int] | None:
    """Cover the repeated local hour if the UTC offset drops in ``(start, end]``.

    Samples are six hours apart. The repeated period begins at the drop and
    can extend past the sample that first sees the new offset, so the span
    includes that extra shift as well.
    """
    start = start.astimezone(zone)
    end = end.astimezone(zone)
    if not _is_before(start, end):
        return None
    step = timedelta(hours=6)
    prev = start
    prev_off = start.utcoffset()
    if prev_off is None:
        raise CronError("timezone has no UTC offset")
    moment = start
    while _is_before(moment, end):
        remain = _abs_between(end, moment)
        nxt = shift(moment, step if remain > step else remain)
        if _is_after(nxt, end):
            nxt = end
        if not _is_after(nxt, moment):
            break
        off = nxt.utcoffset()
        if off is None:
            raise CronError("timezone has no UTC offset")
        if off < prev_off:
            extra = int((prev_off - off).total_seconds() // 60)
            span = int(_abs_between(nxt, prev).total_seconds() // 60) + extra + 1
            return prev, min(span, 48 * 60)
        prev, prev_off, moment = nxt, off, nxt
    return None


def explain(expression: str) -> str:
    """Describe a cron expression in one English sentence.

    When both day-of-month and day-of-week are restricted, the sentence
    says the run happens on either field. Aliases keep their name as a prefix.
    """
    schedule = parse_cron(expression)
    sentence = _finish(_explain_body(schedule))
    key = re.sub(r"\s*,\s*", ",", expression.strip()).lower()
    if key in _ALIASES:
        return f"{expression.strip()}: {sentence}"
    return sentence


def _explain_body(schedule: CronSchedule) -> str:
    time = _time_phrase(schedule.minutes, schedule.hours)
    when = _date_phrase(schedule)
    if when:
        return f"{time} {when}"
    if time.startswith("every ") or " of every hour" in time:
        return time
    return f"{time} every day"


def _time_phrase(minutes: frozenset[int], hours: frozenset[int]) -> str:
    if minutes == _ALL_MINUTES and hours == _ALL_HOURS:
        return "every minute"
    if minutes == _ALL_MINUTES:
        return "every minute of " + _hour_coverage(hours)

    minute_step = _full_step(minutes, 0, 59)
    if minute_step is not None and hours == _ALL_HOURS:
        if minute_step == 1:
            return "every minute"
        return f"every {minute_step} minutes"

    hour_step = _full_step(hours, 0, 23)
    if minutes == frozenset({0}) and hour_step is not None:
        if hour_step == 1:
            return "every hour"
        return f"every {hour_step} hours"

    if len(hours) == 1:
        hour = _only(hours)
        ordered = sorted(minutes)
        if len(ordered) == 1:
            return "at " + _clock(hour, ordered[0])
        if len(ordered) <= 8:
            return "at " + _join_and([_clock(hour, minute) for minute in ordered])
        return f"at {_minute_list(minutes)} of the {_clock(hour, 0)} hour"

    if len(minutes) == 1 and hours != _ALL_HOURS:
        minute = _only(minutes)
        span = _bounded_step(hours)
        if span is not None and len(hours) >= 3:
            start, end, step = span
            if step == 1:
                return (
                    f"at minute {minute} of each hour from "
                    f"{_clock(start, 0)} through {_clock(end, 0)}"
                )
            return (
                f"at minute {minute} of every {step} hours from "
                f"{_clock(start, 0)} through {_clock(end, 0)}"
            )
        clocks = [_clock(hour, minute) for hour in sorted(hours)]
        return "at " + _join_and(clocks)

    if hours == _ALL_HOURS:
        return f"at {_minute_list(minutes)} of every hour"

    span = _bounded_step(hours)
    if span is not None and span[2] == 1:
        start, end, _step = span
        return (
            f"at {_minute_list(minutes)} of each hour from "
            f"{_clock(start, 0)} through {_clock(end, 0)}"
        )
    return f"at {_minute_list(minutes)} of {_hour_coverage(hours)}"


def _date_phrase(schedule: CronSchedule) -> str:
    all_months = schedule.months == _ALL_MONTHS
    weekday = None if schedule.dow_star else _dow_phrase(schedule.days_of_week)
    if schedule.dom_star and schedule.dow_star:
        if all_months:
            return ""
        return "every day in " + _month_list(schedule.months)
    if schedule.dom_star:
        phrase = f"on {weekday}"
        if not all_months:
            phrase += " in " + _month_list(schedule.months)
        return phrase
    day = _dom_phrase(schedule.days_of_month, schedule.months)
    if schedule.dow_star:
        return day
    return f"{day}, or on {weekday}"


def _dom_phrase(days: frozenset[int], months: frozenset[int]) -> str:
    if days == _ALL_DAYS:
        if months == _ALL_MONTHS:
            return "on every day of the month"
        return "every day in " + _month_list(months)
    where = "every month" if months == _ALL_MONTHS else _month_list(months)
    return f"on {_dom_days(days)} of {where}"


def _dom_days(days: frozenset[int]) -> str:
    ordered = sorted(days)
    if len(ordered) == 1:
        return f"the {_ordinal(ordered[0])}"
    span = _bounded_step(days)
    if span is not None and span[2] == 1:
        start, end, _step = span
        if end == start + 1:
            return f"the {_ordinal(start)} and the {_ordinal(end)}"
        return f"the {_ordinal(start)} through the {_ordinal(end)}"
    return _join_and([f"the {_ordinal(day)}" for day in ordered])


def _dow_phrase(days: frozenset[int]) -> str:
    if days == _ALL_WEEKDAYS:
        return "every day of the week"
    parts: list[str] = []
    for start, end in _circular_runs(days, 7):
        if start == end:
            parts.append(_DOW_NAMES[start])
            continue
        length = (end - start) % 7 + 1
        if length == 2:
            parts.append(f"{_DOW_NAMES[start]} and {_DOW_NAMES[end]}")
        else:
            parts.append(f"{_DOW_NAMES[start]} through {_DOW_NAMES[end]}")
    return _join_and(parts)


def _hour_coverage(hours: frozenset[int]) -> str:
    span = _bounded_step(hours)
    if span is not None and span[2] == 1 and len(hours) >= 2:
        return f"each hour from {_clock(span[0], 0)} through {_clock(span[1], 0)}"
    if len(hours) == 1:
        return f"the {_clock(_only(hours), 0)} hour"
    labels = [_clock(hour, 0) for hour in sorted(hours)]
    noun = "hour" if len(labels) == 1 else "hours"
    return f"{noun} {_join_and(labels)}"


def _minute_list(minutes: frozenset[int]) -> str:
    labels = [str(minute) for minute in sorted(minutes)]
    if len(labels) == 1:
        return f"minute {labels[0]}"
    return "minutes " + _join_and(labels)


def _month_list(months: frozenset[int]) -> str:
    return _join_and([_MONTH_NAMES[month] for month in sorted(months)])


def _full_step(values: frozenset[int], lo: int, hi: int) -> int | None:
    """Return N when ``values`` is exactly ``range(lo, hi + 1, N)``."""
    ordered = sorted(values)
    if len(ordered) < 2 or ordered[0] != lo:
        return None
    step = ordered[1] - ordered[0]
    if step < 1 or ordered != list(range(lo, hi + 1, step)):
        return None
    return step


def _bounded_step(values: frozenset[int]) -> tuple[int, int, int] | None:
    """Return ``(start, end, step)`` for a real range, not a two-point gap."""
    ordered = sorted(values)
    if len(ordered) < 2:
        return None
    step = ordered[1] - ordered[0]
    if step < 1 or ordered != list(range(ordered[0], ordered[-1] + 1, step)):
        return None
    if len(ordered) == 2 and step != 1:
        return None
    return ordered[0], ordered[-1], step


def _circular_runs(values: frozenset[int], modulus: int) -> list[tuple[int, int]]:
    present = set(values)
    if not present:
        return []
    if len(present) == modulus:
        return [(0, modulus - 1)]
    starts = [
        value
        for value in range(modulus)
        if value in present and (value - 1) % modulus not in present
    ]
    runs: list[tuple[int, int]] = []
    for start in starts:
        end = start
        while (end + 1) % modulus in present:
            end = (end + 1) % modulus
            if end == start:
                break
        runs.append((start, end))
    return runs


def _clock(hour: int, minute: int) -> str:
    return f"{hour:02d}:{minute:02d}"


def _ordinal(number: int) -> str:
    if 10 <= number % 100 <= 20:
        suffix = "th"
    else:
        suffix = {1: "st", 2: "nd", 3: "rd"}.get(number % 10, "th")
    return f"{number}{suffix}"


def _join_and(parts: list[str]) -> str:
    if not parts:
        return ""
    if len(parts) == 1:
        return parts[0]
    if len(parts) == 2:
        return f"{parts[0]} and {parts[1]}"
    return ", ".join(parts[:-1]) + ", and " + parts[-1]


def _only(values: frozenset[int]) -> int:
    return next(iter(values))


def _finish(body: str) -> str:
    text = " ".join(body.split())
    return text[:1].upper() + text[1:] + "."


def _parse_cli_time(text: str, zone: ZoneInfo) -> datetime:
    raw = text.strip()
    if raw.endswith(("Z", "z")):
        raw = raw[:-1] + "+00:00"
    try:
        parsed = datetime.fromisoformat(raw)
    except ValueError as exc:
        raise CronError(f"invalid --from time {text!r}") from exc
    if parsed.tzinfo is None:
        return parsed.replace(tzinfo=zone)
    return parsed


def validate_crontab(source: str) -> list[CrontabProblem]:
    """Check a user crontab and return every invalid line.

    Blank lines and ``#`` comments are ignored. ``NAME=value`` assignments
    are accepted. Each job is a 5-field schedule or a ``@alias``, including
    ``@reboot``, followed by a command. This is the user crontab layout,
    with no username column.
    """
    if not isinstance(source, str):
        raise CronError("crontab source must be a string")
    problems: list[CrontabProblem] = []
    for number, raw in enumerate(source.splitlines(), start=1):
        message = _validate_crontab_line(raw)
        if message is not None:
            problems.append(CrontabProblem(number, message))
    return problems


def _validate_crontab_line(raw: str) -> str | None:
    line = raw.strip()
    if not line or line.startswith("#"):
        return None
    if _ENV_LINE.fullmatch(line):
        return None
    token = line.split(None, 1)[0]
    if "=" in token:
        name = token.split("=", 1)[0]
        if name:
            return f"invalid environment variable name {name!r}"
        return "invalid environment assignment"
    if token.startswith("@"):
        return _validate_alias_job(line)
    return _validate_scheduled_job(line)


def _validate_alias_job(line: str) -> str | None:
    pieces = line.split(None, 1)
    alias = pieces[0]
    command = pieces[1].strip() if len(pieces) > 1 else ""
    if alias.lower() != "@reboot":
        try:
            parse_cron(alias)
        except CronError as exc:
            return str(exc)
    if not command:
        return "missing command"
    return None


def _validate_scheduled_job(line: str) -> str | None:
    parts = line.split()
    schedule = " ".join(parts[:5]) if len(parts) >= 5 else line
    try:
        parse_cron(schedule)
    except CronError as exc:
        return str(exc)
    if len(parts) < 6:
        return "missing command"
    return None


@dataclass(frozen=True)
class RunDiff:
    """Run times present in one schedule but not the other, in order."""

    only_left: tuple[datetime, ...]
    only_right: tuple[datetime, ...]


def diff_runs(
    left: str,
    right: str,
    *,
    start: datetime,
    end: datetime,
    tz: str | ZoneInfo = "UTC",
) -> RunDiff:
    """Compare two expressions over the half-open range ``[start, end)``.

    Both schedules are evaluated in ``tz``. A naive bound is read in that
    zone. The range may be at most 366 days, and ``end`` must be after
    ``start``. A run at exactly ``start`` is included. A run at exactly
    ``end`` is not.
    """
    zone = _zone(tz)
    start_at = _bound(start, zone, "--from")
    end_at = _bound(end, zone, "--to")
    if not _is_before(start_at, end_at):
        raise CronError("--to must be after --from")
    if _abs_between(end_at, start_at) > _MAX_DIFF:
        raise CronError("date range must be 366 days or less")
    left_runs = _runs_in_range(left, start_at, end_at, zone)
    right_runs = _runs_in_range(right, start_at, end_at, zone)
    left_by_time = {item.timestamp(): item for item in left_runs}
    right_by_time = {item.timestamp(): item for item in right_runs}
    only_left = tuple(
        left_by_time[stamp]
        for stamp in sorted(left_by_time)
        if stamp not in right_by_time
    )
    only_right = tuple(
        right_by_time[stamp]
        for stamp in sorted(right_by_time)
        if stamp not in left_by_time
    )
    return RunDiff(only_left, only_right)


def runs_between(
    expression: str,
    *,
    start: datetime,
    end: datetime,
    tz: str | ZoneInfo = "UTC",
    limit: int = _DEFAULT_LIMIT,
) -> list[datetime]:
    """Return runs in the half-open range ``[start, end)``, at most ``limit``.

    The bounds match ``diff_runs``: a run at ``start`` is included and a run
    at ``end`` is not. A naive bound is read in ``tz``. The range may be at
    most 366 days.
    """
    if type(limit) is not int or limit < 1 or limit > _MAX_LIMIT:
        raise CronError(f"--limit must be an integer from 1 to {_MAX_LIMIT}")
    zone = _zone(tz)
    start_at = _bound(start, zone, "--from")
    end_at = _bound(end, zone, "--to")
    if not _is_before(start_at, end_at):
        raise CronError("--to must be after --from")
    if _abs_between(end_at, start_at) > _MAX_DIFF:
        raise CronError("date range must be 366 days or less")
    return _runs_in_range(expression, start_at, end_at, zone, limit)


def _runs_in_range(
    expression: str,
    start: datetime,
    end: datetime,
    zone: ZoneInfo,
    limit: int | None = None,
) -> list[datetime]:
    schedule = parse_cron(expression)
    # next_after is exclusive, so step back one microsecond to keep a run
    # that lands exactly on start.
    cursor = shift(start, timedelta(microseconds=-1))
    found: list[datetime] = []
    while limit is None or len(found) < limit:
        try:
            nxt = _next_after(schedule, cursor, zone)
        except CronError as exc:
            if "within 40 years" not in str(exc):
                raise
            break
        if not _is_after(nxt, cursor):
            raise CronError(f"internal error searching {expression!r}")
        if not _is_before(nxt, end):
            break
        found.append(nxt)
        cursor = nxt
    return found


def _bound(value: datetime, zone: ZoneInfo, flag: str) -> datetime:
    if not isinstance(value, datetime):
        raise CronError(f"{flag} must be a datetime")
    if value.tzinfo is None:
        return value.replace(tzinfo=zone)
    return value.astimezone(zone)


def _format_runs(runs: list[datetime], *, as_json: bool) -> str:
    stamps = [run.isoformat(timespec="seconds") for run in runs]
    if as_json:
        return json.dumps(stamps) + "\n"
    return "".join(f"{stamp}\n" for stamp in stamps)


def _format_diff(result: RunDiff) -> str:
    lines = ["only left:"]
    lines.extend(item.isoformat(timespec="seconds") for item in result.only_left)
    lines.append("only right:")
    lines.extend(item.isoformat(timespec="seconds") for item in result.only_right)
    return "\n".join(lines) + "\n"


def main(argv: list[str] | None = None) -> int:
    args = list(sys.argv[1:] if argv is None else argv)
    if args and args[0] == "next":
        return _next_main(args[1:])
    if args and args[0] == "explain":
        return _explain_main(args[1:])
    if args and args[0] == "validate":
        return _validate_main(args[1:])
    if args and args[0] == "diff":
        return _diff_main(args[1:])
    if args and args[0] == "between":
        return _between_main(args[1:])
    return _schedule_main(args)


def _schedule_main(argv: list[str]) -> int:
    return _upcoming_main(argv, prog="r9-cron")


def _next_main(argv: list[str]) -> int:
    return _upcoming_main(argv, prog="r9-cron next")


def _upcoming_main(argv: list[str], *, prog: str) -> int:
    parser = argparse.ArgumentParser(
        prog=prog,
        description=(
            "Print the next N times a cron expression runs. "
            "Times are interpreted and printed in --tz. "
            "Use explain, validate, diff, or between for the other commands."
        ),
        epilog=(
            "examples:\n"
            "  r9-cron '*/15 9-17 * * 1-5' -n 5 --tz America/New_York\n"
            "  r9-cron next '0 12 * * *' -n 2 --from 2026-03-15T10:30:00 --json\n"
            "  r9-cron between '0 0 * * *' --from 2026-03-15T00:00:00 --to 2026-03-18T00:00:00 --limit 10\n"
            "  r9-cron explain '0 9 * * MON-FRI'\n"
            "  r9-cron validate crontab\n"
            "  r9-cron diff '0 9 * * 1-5' '0 9 * * *' --from 2026-03-14T00:00:00 --to 2026-03-21T00:00:00 --tz UTC\n"
            "  r9-cron @daily -n 3 --tz UTC --from 2026-03-15T10:30:00\n"
        ),
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument(
        "expression",
        nargs="+",
        help="5-field cron expression, or @hourly @daily @weekly @monthly @yearly",
    )
    parser.add_argument(
        "-n",
        "--count",
        type=int,
        default=5,
        help="how many upcoming runs to print (default: 5)",
    )
    parser.add_argument(
        "--tz",
        default="UTC",
        help="IANA timezone the expression is evaluated in (default: UTC)",
    )
    parser.add_argument(
        "--from",
        dest="start",
        default=None,
        help="exclusive ISO-8601 start. Naive values are read in --tz. Default: now",
    )
    parser.add_argument(
        "--json",
        action="store_true",
        help="print a JSON array of ISO-8601 times",
    )
    args = parser.parse_args(argv)
    expression = " ".join(args.expression)
    try:
        zone = _zone(args.tz)
        start = None if args.start is None else _parse_cli_time(args.start, zone)
        runs = next_runs(expression, count=args.count, tz=zone, start=start)
    except CronError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2
    sys.stdout.write(_format_runs(runs, as_json=args.json))
    return 0


def _between_main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(
        prog="r9-cron between",
        description=(
            "List run times in the half-open range [from, to). "
            "Stops after --limit runs."
        ),
    )
    parser.add_argument(
        "expression",
        nargs="+",
        help="5-field cron expression, or @hourly @daily @weekly @monthly @yearly",
    )
    parser.add_argument(
        "--from",
        dest="start",
        required=True,
        help="inclusive ISO-8601 start. Naive values are read in --tz",
    )
    parser.add_argument(
        "--to",
        dest="end",
        required=True,
        help="exclusive ISO-8601 end. Naive values are read in --tz",
    )
    parser.add_argument(
        "--tz",
        default="UTC",
        help="IANA timezone the expression is evaluated in (default: UTC)",
    )
    parser.add_argument(
        "--limit",
        type=int,
        default=_DEFAULT_LIMIT,
        help=f"maximum number of runs to print (default: {_DEFAULT_LIMIT})",
    )
    args = parser.parse_args(argv)
    try:
        zone = _zone(args.tz)
        runs = runs_between(
            " ".join(args.expression),
            start=_parse_cli_time(args.start, zone),
            end=_parse_cli_time(args.end, zone),
            tz=zone,
            limit=args.limit,
        )
    except CronError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2
    sys.stdout.write(_format_runs(runs, as_json=False))
    return 0


def _diff_main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(
        prog="r9-cron diff",
        description=(
            "Compare two cron expressions over a half-open range [from, to). "
            "Prints run times that occur in one expression but not the other. "
            "Exits 1 when they differ."
        ),
    )
    parser.add_argument("left", help="first cron expression")
    parser.add_argument("right", help="second cron expression")
    parser.add_argument(
        "--from",
        dest="start",
        required=True,
        help="inclusive ISO-8601 start. Naive values are read in --tz",
    )
    parser.add_argument(
        "--to",
        dest="end",
        required=True,
        help="exclusive ISO-8601 end. Naive values are read in --tz",
    )
    parser.add_argument(
        "--tz",
        default="UTC",
        help="IANA timezone both expressions are evaluated in (default: UTC)",
    )
    args = parser.parse_args(argv)
    try:
        zone = _zone(args.tz)
        result = diff_runs(
            args.left,
            args.right,
            start=_parse_cli_time(args.start, zone),
            end=_parse_cli_time(args.end, zone),
            tz=zone,
        )
    except CronError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2
    sys.stdout.write(_format_diff(result))
    return 1 if result.only_left or result.only_right else 0


def _validate_main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(
        prog="r9-cron validate",
        description=(
            "Check a user crontab line by line. "
            "Prints 'line N: message' for each problem and exits 1 when any are found."
        ),
    )
    parser.add_argument("file", help="crontab path, or - to read stdin")
    args = parser.parse_args(argv)
    try:
        if args.file == "-":
            source = sys.stdin.read()
        else:
            source = Path(args.file).read_text(encoding="utf-8")
    except (OSError, UnicodeError) as exc:
        print(f"error: cannot read {args.file}: {exc}", file=sys.stderr)
        return 2
    try:
        problems = validate_crontab(source)
    except CronError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2
    for problem in problems:
        print(problem)
    return 1 if problems else 0


def _explain_main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(
        prog="r9-cron explain",
        description="Describe a cron expression in English.",
    )
    parser.add_argument(
        "expression",
        nargs="+",
        help="5-field cron expression, or @hourly @daily @weekly @monthly @yearly",
    )
    args = parser.parse_args(argv)
    try:
        print(explain(" ".join(args.expression)))
    except CronError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
