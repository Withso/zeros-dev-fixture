"""Cron expression parser and next-run calculator.

Five-field expressions are evaluated as wall-clock times in an IANA timezone:

    minute hour day-of-month month day-of-week

Day-of-month and day-of-week follow the usual cron rule. When both fields are
restricted (anything other than ``*`` or ``?``), a day matches if either field
matches. Day-of-month also accepts ``L`` (last day), ``L-n`` (n days before
the last day), ``LW`` (last Monday-Friday), and ``nW`` (Monday-Friday nearest
day n, without leaving the month). Day-of-week also accepts ``dL`` (the last
``d`` of the month), ``d#n`` (the nth ``d`` of the month, n from 1 to 5), and
``L`` (Saturday). Weekday numbers stay 0 or 7 for Sunday through 6 for
Saturday. A daylight-saving gap is skipped. A repeated hour produces one run
for each real instant.
"""

from __future__ import annotations

import argparse
import calendar
import heapq
import json
import sys
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

# Longest gap between two occurrences of a satisfiable cron calendar day in
# the Gregorian calendar: 29 February on either side of a non-leap century
# (for example 2096-02-29 to 2104-02-29 is 2921 days).
MAX_GAP = timedelta(days=8 * 366 + 2)
MAX_COUNT = 10_000
# No civil timezone jumps more than a day; this bounds the DST-gap scan.
_MAX_GAP_PROBE_MINUTES = 36 * 60

ALIASES = {
    "@yearly": "0 0 1 1 *",
    "@annually": "0 0 1 1 *",
    "@monthly": "0 0 1 * *",
    "@weekly": "0 0 * * 0",
    "@daily": "0 0 * * *",
    "@midnight": "0 0 * * *",
    "@hourly": "0 * * * *",
}

MONTHS = {
    "jan": 1,
    "january": 1,
    "feb": 2,
    "february": 2,
    "mar": 3,
    "march": 3,
    "apr": 4,
    "april": 4,
    "may": 5,
    "jun": 6,
    "june": 6,
    "jul": 7,
    "july": 7,
    "aug": 8,
    "august": 8,
    "sep": 9,
    "sept": 9,
    "september": 9,
    "oct": 10,
    "october": 10,
    "nov": 11,
    "november": 11,
    "dec": 12,
    "december": 12,
}

DOWS = {
    "sun": 0,
    "sunday": 0,
    "mon": 1,
    "monday": 1,
    "tue": 2,
    "tues": 2,
    "tuesday": 2,
    "wed": 3,
    "wednesday": 3,
    "thu": 4,
    "thur": 4,
    "thurs": 4,
    "thursday": 4,
    "fri": 5,
    "friday": 5,
    "sat": 6,
    "saturday": 6,
}


class CronError(ValueError):
    """The expression, timezone, or requested schedule cannot be resolved.

    ``field`` names the cron field when the error is about one field, or
    ``expression`` when the whole line is invalid. ``reason`` is the detail
    without the field label.
    """

    def __init__(self, message: str, *, field: str | None = None, reason: str | None = None) -> None:
        super().__init__(message)
        self.field = field
        self.reason = reason


@dataclass(frozen=True)
class CronSchedule:
    """A parsed five-field cron schedule.

    ``days_of_week`` uses 0 for Sunday through 6 for Saturday. ``7`` in the
    source is normalized to Sunday.
    """

    expression: str
    normalized: str
    minutes: frozenset[int]
    hours: frozenset[int]
    days_of_month: frozenset[int]
    months: frozenset[int]
    days_of_week: frozenset[int]
    dom_unrestricted: bool
    dow_unrestricted: bool
    dom_last: bool = False
    dom_last_offsets: frozenset[int] = frozenset()
    dom_nearest_weekdays: frozenset[int] = frozenset()
    dom_last_weekday: bool = False
    dow_last: frozenset[int] = frozenset()
    dow_nth: frozenset[tuple[int, int]] = frozenset()

    def matches_day(self, day: date) -> bool:
        """Return whether ``day`` satisfies the day-of-month and weekday fields."""
        dom_ok = self._dom_matches(day)
        dow_ok = self._dow_matches(day)
        if self.dom_unrestricted and self.dow_unrestricted:
            return True
        if self.dom_unrestricted:
            return dow_ok
        if self.dow_unrestricted:
            return dom_ok
        # Both fields restricted: cron fires when either one matches.
        return dom_ok or dow_ok

    def _dom_matches(self, current: date) -> bool:
        if current.day in self.days_of_month:
            return True
        last = _days_in_month(current.year, current.month)
        if self.dom_last and current.day == last:
            return True
        if any(current.day == last - offset for offset in self.dom_last_offsets):
            return True
        if self.dom_last_weekday and current == _last_mon_fri(current.year, current.month):
            return True
        return any(
            current == _nearest_weekday(current.year, current.month, day_number)
            for day_number in self.dom_nearest_weekdays
        )

    def _dow_matches(self, current: date) -> bool:
        cron_dow = current.isoweekday() % 7
        if cron_dow in self.days_of_week:
            return True
        if cron_dow in self.dow_last and current == _last_weekday_of_month(current.year, current.month, cron_dow):
            return True
        for weekday, index in self.dow_nth:
            if weekday == cron_dow and current == _nth_weekday(current.year, current.month, weekday, index):
                return True
        return False


def parse(expression: str) -> CronSchedule:
    """Parse a five-field cron expression or a ``@`` alias."""
    raw = expression.strip()
    if not raw:
        raise CronError(
            "cron expression is empty",
            field="expression",
            reason="cron expression is empty",
        )
    lowered = raw.lower()
    if lowered == "@reboot":
        raise CronError(
            "@reboot has no calendar schedule",
            field="expression",
            reason="@reboot has no calendar schedule",
        )
    normalized = ALIASES.get(lowered, raw)
    fields = normalized.split()
    if len(fields) != 5:
        reason = (
            "expected 5 fields (minute hour day-of-month month day-of-week), "
            f"got {len(fields)}"
        )
        raise CronError(f"{reason}: {expression!r}", field="expression", reason=reason)
    minute_f, hour_f, dom_f, month_f, dow_f = fields
    dom_days, dom_last, dom_offsets, dom_nearest, dom_last_weekday = _parse_dom_field(dom_f)
    dow_days, dow_last, dow_nth = _parse_dow_field(dow_f)
    return CronSchedule(
        expression=raw,
        normalized=" ".join(fields),
        minutes=_parse_field(minute_f, kind="minute", low=0, high=59),
        hours=_parse_field(hour_f, kind="hour", low=0, high=23),
        days_of_month=dom_days,
        months=_parse_field(month_f, kind="month", low=1, high=12, names=MONTHS),
        days_of_week=dow_days,
        dom_unrestricted=_is_unrestricted(dom_f),
        dow_unrestricted=_is_unrestricted(dow_f),
        dom_last=dom_last,
        dom_last_offsets=dom_offsets,
        dom_nearest_weekdays=dom_nearest,
        dom_last_weekday=dom_last_weekday,
        dow_last=dow_last,
        dow_nth=dow_nth,
    )


def normalize(expression: str) -> str:
    """Return a canonical five-field form of ``expression``.

    Aliases expand. Names become numbers, Sunday ``7`` becomes ``0``, and
    ``?`` becomes ``*``. Lists are sorted and collapsed into ranges. ``*`` is
    used only for an unrestricted field, so a restricted every-day field such
    as ``*/1`` stays ``1-31``. Day modifiers stay in a stable order.
    """
    schedule = parse(expression)
    return " ".join(
        (
            _format_numbers(schedule.minutes, 0, 59, star_if_full=True),
            _format_numbers(schedule.hours, 0, 23, star_if_full=True),
            _format_dom(schedule),
            _format_numbers(schedule.months, 1, 12, star_if_full=True),
            _format_dow(schedule),
        )
    )


def same_schedule(left: str, right: str) -> bool:
    """Return whether ``left`` and ``right`` fire at the same instants.

    Aliases, names, Sunday ``7`` and ``0``, and ``?`` and ``*`` compare equal.
    A restricted every-day field such as ``*/1`` is not the same as ``*`` when
    the other day field is also restricted, because cron then ORs the two fields.
    """
    return _same_schedule(parse(left), parse(right))


def _format_numbers(values: frozenset[int], low: int, high: int, *, star_if_full: bool) -> str:
    ordered = sorted(values)
    if ordered == list(range(low, high + 1)):
        return "*" if star_if_full else f"{low}-{high}"
    if len(ordered) == 1:
        return str(ordered[0])
    step = ordered[1] - ordered[0]
    if step > 0 and ordered == list(range(ordered[0], ordered[-1] + 1, step)):
        if ordered[0] == low and ordered[-1] == low + step * ((high - low) // step) and step > 1:
            return f"*/{step}"
        if step == 1:
            return f"{ordered[0]}-{ordered[-1]}"
        if len(ordered) == 2:
            return f"{ordered[0]},{ordered[1]}"
        return f"{ordered[0]}-{ordered[-1]}/{step}"
    parts: list[str] = []
    start = previous = ordered[0]
    for value in ordered[1:]:
        if value == previous + 1:
            previous = value
            continue
        parts.append(str(start) if start == previous else f"{start}-{previous}")
        start = previous = value
    parts.append(str(start) if start == previous else f"{start}-{previous}")
    return ",".join(parts)


def _format_dom(schedule: CronSchedule) -> str:
    if schedule.dom_unrestricted:
        return "*"
    parts: list[str] = []
    if schedule.days_of_month:
        parts.append(_format_numbers(schedule.days_of_month, 1, 31, star_if_full=False))
    if schedule.dom_last:
        parts.append("L")
    for offset in sorted(schedule.dom_last_offsets):
        parts.append(f"L-{offset}")
    if schedule.dom_last_weekday:
        parts.append("LW")
    for day_number in sorted(schedule.dom_nearest_weekdays):
        parts.append(f"{day_number}W")
    return ",".join(parts)


def _format_dow(schedule: CronSchedule) -> str:
    if schedule.dow_unrestricted:
        return "*"
    parts: list[str] = []
    if schedule.days_of_week:
        parts.append(_format_numbers(schedule.days_of_week, 0, 6, star_if_full=False))
    for weekday in sorted(schedule.dow_last):
        parts.append(f"{weekday}L")
    for weekday, index in sorted(schedule.dow_nth):
        parts.append(f"{weekday}#{index}")
    return ",".join(parts)


def next_runs(
    expression: str,
    count: int,
    tz: str | ZoneInfo = "UTC",
    start: datetime | None = None,
    inclusive: bool = False,
) -> list[datetime]:
    """Return the next ``count`` run times of ``expression`` in ``tz``.

    ``start`` defaults to the current time. A naive ``start`` is read in
    ``tz``; an aware ``start`` is converted to ``tz``. Runs at exactly
    ``start`` are included only when ``inclusive`` is true. Each result is
    timezone-aware.
    """
    _check_count(count)
    schedule = parse(expression)
    zone = _load_zone(tz)
    moment = _moment_in_zone(start, zone)
    runs = _collect_runs(schedule, zone, moment, inclusive=inclusive, count=count, end=None)
    if len(runs) < count:
        raise _labeled(
            f"found {len(runs)} run(s) within the search horizon for {schedule.expression!r}",
            "expression",
        )
    return runs


def runs_between(
    expression: str,
    start: datetime,
    end: datetime,
    tz: str | ZoneInfo = "UTC",
    limit: int = 100,
) -> tuple[list[datetime], bool]:
    """Return runs from ``start`` through ``end``, and whether ``limit`` cut the list short.

    Both endpoints are inclusive. A naive timestamp is read in ``tz``. The
    result uses the same daylight-saving rules as ``next_runs``: a missing
    civil time is skipped, and a repeated hour contributes one run per real
    instant.
    """
    _check_count(limit, field="limit")
    schedule = parse(expression)
    zone = _load_zone(tz)
    start_at = _moment_in_zone(start, zone)
    end_at = _moment_in_zone(end, zone)
    if _as_utc(end_at) < _as_utc(start_at):
        raise _labeled("end is before start", "end")
    found = _collect_runs(
        schedule,
        zone,
        start_at,
        inclusive=True,
        count=limit + 1,
        end=end_at,
    )
    truncated = len(found) > limit
    return found[:limit], truncated


# A month holds at most 31 days plus the extra hour when clocks fall back.
_MONTH_RUN_CAP = 32 * 24 * 60


def runs_in_month(
    expression: str,
    year: int,
    month: int,
    tz: str | ZoneInfo = "UTC",
) -> list[datetime]:
    """Return every run of ``expression`` during ``year``-``month`` in ``tz``.

    The window is the local month, from 00:00 on the first through 23:59 on
    the last day, both inclusive. A daylight-saving gap is skipped. A repeated
    hour contributes one run per real instant. An empty month returns an empty
    list.
    """
    if isinstance(year, bool) or not isinstance(year, int) or not 1 <= year <= 9999:
        raise _labeled("year must be from 1 through 9999", "year")
    if isinstance(month, bool) or not isinstance(month, int) or not 1 <= month <= 12:
        raise _labeled("month must be from 1 through 12", "month")
    schedule = parse(expression)
    zone = _load_zone(tz)
    last_day = calendar.monthrange(year, month)[1]
    start_at = _moment_in_zone(datetime(year, month, 1), zone)
    end_at = _moment_in_zone(datetime(year, month, last_day, 23, 59), zone)
    found = _collect_runs(
        schedule,
        zone,
        start_at,
        inclusive=True,
        count=_MONTH_RUN_CAP,
        end=end_at,
    )
    if len(found) >= _MONTH_RUN_CAP:
        raise _labeled(
            f"found at least {_MONTH_RUN_CAP} runs in {year:04d}-{month:02d} for {expression!r}",
            "expression",
        )
    return found


_COUNT_BATCH = 10_000


def count_runs(
    expression: str,
    start: datetime,
    end: datetime,
    tz: str | ZoneInfo = "UTC",
) -> int:
    """Return how many times ``expression`` runs from ``start`` through ``end``.

    Both endpoints are inclusive. A naive timestamp is read in ``tz``. A
    daylight-saving gap is skipped, and a repeated hour contributes one run
    per real instant.
    """
    schedule = parse(expression)
    zone = _load_zone(tz)
    start_at = _moment_in_zone(start, zone)
    end_at = _moment_in_zone(end, zone)
    if _as_utc(end_at) < _as_utc(start_at):
        raise _labeled("end is before start", "end")
    total = 0
    cursor = start_at
    inclusive = True
    while True:
        batch = _collect_runs(
            schedule,
            zone,
            cursor,
            inclusive=inclusive,
            count=_COUNT_BATCH,
            end=end_at,
        )
        total += len(batch)
        if len(batch) < _COUNT_BATCH:
            return total
        cursor = batch[-1]
        inclusive = False


def previous_runs(
    expression: str,
    count: int,
    tz: str | ZoneInfo = "UTC",
    start: datetime | None = None,
    inclusive: bool = False,
) -> list[datetime]:
    """Return the previous ``count`` run times of ``expression`` in ``tz``.

    Results are chronological, oldest first. ``start`` defaults to the current
    time. A naive ``start`` is read in ``tz``; an aware ``start`` is converted
    to ``tz``. The run at exactly ``start`` is included only when ``inclusive``
    is true. A daylight-saving gap is skipped, and a repeated hour contributes
    one run per real instant.
    """
    _check_count(count)
    schedule = parse(expression)
    zone = _load_zone(tz)
    moment = _moment_in_zone(start, zone)
    local = moment.astimezone(zone)
    cursor = datetime(local.year, local.month, local.day, local.hour, local.minute)
    floor = datetime(1, 1, 1, 0, 0)
    try:
        limit = cursor - MAX_GAP * count
    except OverflowError:
        limit = floor
    if limit < floor:
        limit = floor

    cutoff = _as_utc(moment)
    found_rev: list[datetime] = []
    # First copies of later minutes in a repeated hour are still in the past
    # once the clock is on the second copy. The backward wall scan never
    # visits those later minutes, so gather them before the scan.
    folded = _first_folds_after_cursor(schedule, zone, moment, inclusive)
    while len(found_rev) < count:
        match = _prev_wall(schedule, cursor, limit)
        if match is None:
            break
        instants = _wall_instants(match.year, match.month, match.day, match.hour, match.minute, zone)
        eligible = [
            instant
            for instant in instants
            if (_as_utc(instant) <= cutoff if inclusive else _as_utc(instant) < cutoff)
        ]
        for instant in reversed(eligible):
            if found_rev and _as_utc(instant) >= _as_utc(found_rev[-1]):
                continue
            found_rev.append(instant)
            if len(found_rev) == count:
                break
        if match <= limit:
            break
        try:
            cursor = match - timedelta(minutes=1)
        except OverflowError:
            break
    merged = _unique_by_instant(found_rev + folded)
    if len(merged) < count:
        raise _labeled(
            f"found {len(merged)} run(s) within the search horizon for {schedule.expression!r}",
            "expression",
        )
    return merged[-count:]


def is_run(expression: str, moment: datetime, tz: str | ZoneInfo = "UTC") -> bool:
    """Return whether ``moment`` is an exact run of ``expression`` in ``tz``.

    A run is the instant a scheduled minute begins. A naive ``moment`` is read
    as a civil time in ``tz`` and matches when that clock minute exists and is
    scheduled, including both folds of a repeated hour. An aware ``moment`` is
    converted to ``tz`` and matches only that instant. A daylight-saving gap
    does not match, and a time with a non-zero second does not match.
    """
    schedule = parse(expression)
    zone = _load_zone(tz)
    if moment.tzinfo is None:
        if moment.second or moment.microsecond:
            return False
        instants = _wall_instants(moment.year, moment.month, moment.day, moment.hour, moment.minute, zone)
        if not instants:
            return False
        local = instants[0]
    else:
        local = moment.astimezone(zone)
        if local.second or local.microsecond:
            return False
        instants = _wall_instants(local.year, local.month, local.day, local.hour, local.minute, zone)
        target = _as_utc(local)
        if not any(_as_utc(instant) == target for instant in instants):
            return False
    return (
        local.month in schedule.months
        and schedule.matches_day(local.date())
        and local.hour in schedule.hours
        and local.minute in schedule.minutes
    )


def time_until(
    expression: str,
    tz: str | ZoneInfo = "UTC",
    start: datetime | None = None,
    inclusive: bool = False,
) -> tuple[datetime, timedelta]:
    """Return the next run and the real time from ``start`` until that run.

    ``start`` defaults to the current time. A naive ``start`` is read in
    ``tz``; an aware ``start`` is converted to ``tz``. The duration is absolute
    time, so a daylight-saving spring-forward is shorter than the civil clock
    and a repeated hour is longer. The run at exactly ``start`` is used only
    when ``inclusive`` is true, and then the duration is zero.
    """
    zone = _load_zone(tz)
    moment = _moment_in_zone(start, zone)
    run = next_runs(expression, 1, tz=zone, start=moment, inclusive=inclusive)[0]
    # Same-zone subtraction ignores fold, so both copies of a repeated hour
    # would look simultaneous. The gap is the difference of absolute instants.
    return run, _as_utc(run) - _as_utc(moment)


def time_since(
    expression: str,
    tz: str | ZoneInfo = "UTC",
    start: datetime | None = None,
    inclusive: bool = False,
) -> tuple[datetime, timedelta]:
    """Return the previous run and the real time from that run until ``start``.

    ``start`` defaults to the current time. A naive ``start`` is read in
    ``tz``; an aware ``start`` is converted to ``tz``. The duration is absolute
    time, so a daylight-saving spring-forward is shorter than the civil clock
    and the later copy of a repeated hour is a full hour after the earlier one.
    The run at exactly ``start`` is used only when ``inclusive`` is true, and
    then the duration is zero.
    """
    zone = _load_zone(tz)
    moment = _moment_in_zone(start, zone)
    run = previous_runs(expression, 1, tz=zone, start=moment, inclusive=inclusive)[0]
    return run, _as_utc(moment) - _as_utc(run)


def run_gaps(
    expression: str,
    count: int,
    tz: str | ZoneInfo = "UTC",
    start: datetime | None = None,
    inclusive: bool = False,
) -> list[tuple[datetime, timedelta]]:
    """Return ``count`` runs and the real time from each run to the next one.

    ``start`` defaults to the current time. A naive ``start`` is read in
    ``tz``. The run at exactly ``start`` is included only when ``inclusive``
    is true. Each duration is absolute time, so a day that contains a
    daylight-saving spring-forward is 23 hours and a day that contains a
    fall-back is 25 hours. The minute across a spring-forward gap is one
    minute long.
    """
    _check_count(count)
    zone = _load_zone(tz)
    moment = _moment_in_zone(start, zone)
    runs = next_runs(expression, count + 1, tz=zone, start=moment, inclusive=inclusive)
    return [(runs[index], _as_utc(runs[index + 1]) - _as_utc(runs[index])) for index in range(count)]


def common_runs(
    left: str,
    right: str,
    count: int,
    tz: str | ZoneInfo = "UTC",
    start: datetime | None = None,
    inclusive: bool = False,
) -> list[datetime]:
    """Return the next ``count`` instants when ``left`` and ``right`` both run.

    ``start`` defaults to the current time. A naive ``start`` is read in
    ``tz``. A run at exactly ``start`` is included only when ``inclusive`` is
    true. Ordering uses absolute time, so both copies of a repeated hour can
    be shared runs, and a daylight-saving gap is absent from both sides.
    """
    _check_count(count)
    parse(left)
    parse(right)
    zone = _load_zone(tz)
    moment = _moment_in_zone(start, zone)
    try:
        horizon = _as_utc(moment) + MAX_GAP * count
    except OverflowError:
        horizon = datetime(9999, 12, 31, 23, 59, tzinfo=timezone.utc)

    def step_to(expression: str, current: datetime, target: datetime) -> datetime:
        """Next run of ``expression`` at or after ``target``, strictly after ``current``."""
        found = next_runs(expression, 1, tz=zone, start=target, inclusive=True)[0]
        if _as_utc(found) <= _as_utc(current):
            found = next_runs(expression, 1, tz=zone, start=current, inclusive=False)[0]
        return found

    left_run = next_runs(left, 1, tz=zone, start=moment, inclusive=inclusive)[0]
    right_run = next_runs(right, 1, tz=zone, start=moment, inclusive=inclusive)[0]
    found: list[datetime] = []
    while len(found) < count:
        left_utc = _as_utc(left_run)
        right_utc = _as_utc(right_run)
        if left_utc > horizon or right_utc > horizon:
            break
        if left_utc == right_utc:
            found.append(left_run)
            left_run = next_runs(left, 1, tz=zone, start=left_run, inclusive=False)[0]
            right_run = next_runs(right, 1, tz=zone, start=right_run, inclusive=False)[0]
        elif left_utc < right_utc:
            left_run = step_to(left, left_run, right_run)
        else:
            right_run = step_to(right, right_run, left_run)
    if len(found) < count:
        raise _labeled(
            f"found {len(found)} common run(s) within the search horizon for {left!r} and {right!r}",
            "expression",
        )
    return found


def runs_without(
    left: str,
    right: str,
    count: int,
    tz: str | ZoneInfo = "UTC",
    start: datetime | None = None,
    inclusive: bool = False,
) -> list[datetime]:
    """Return the next ``count`` runs of ``left`` that ``right`` does not also match.

    ``start`` defaults to the current time. A naive ``start`` is read in
    ``tz``. A run at exactly ``start`` is included only when ``inclusive`` is
    true. A daylight-saving gap is not a run of either expression. Both copies
    of a repeated hour are considered separately.
    """
    _check_count(count)
    left_schedule = parse(left)
    right_schedule = parse(right)
    if _same_schedule(left_schedule, right_schedule):
        raise _labeled(
            f"found 0 run(s) of {left!r} outside {right!r}",
            "expression",
        )
    zone = _load_zone(tz)
    moment = _moment_in_zone(start, zone)
    try:
        horizon = _as_utc(moment) + MAX_GAP * count
    except OverflowError:
        horizon = datetime(9999, 12, 31, 23, 59, tzinfo=timezone.utc)

    found: list[datetime] = []
    cursor = moment
    include = inclusive
    while len(found) < count:
        run = next_runs(left, 1, tz=zone, start=cursor, inclusive=include)[0]
        if _as_utc(run) > horizon:
            break
        if not is_run(right, run, tz=zone):
            found.append(run)
        cursor = run
        include = False
    if len(found) < count:
        raise _labeled(
            f"found {len(found)} run(s) of {left!r} outside {right!r}",
            "expression",
        )
    return found


def _same_schedule(left: CronSchedule, right: CronSchedule) -> bool:
    """Return whether two schedules fire at the same instants."""
    return (
        left.minutes == right.minutes
        and left.hours == right.hours
        and left.days_of_month == right.days_of_month
        and left.months == right.months
        and left.days_of_week == right.days_of_week
        and left.dom_unrestricted == right.dom_unrestricted
        and left.dow_unrestricted == right.dow_unrestricted
        and left.dom_last == right.dom_last
        and left.dom_last_offsets == right.dom_last_offsets
        and left.dom_nearest_weekdays == right.dom_nearest_weekdays
        and left.dom_last_weekday == right.dom_last_weekday
        and left.dow_last == right.dow_last
        and left.dow_nth == right.dow_nth
    )


def format_duration(delta: timedelta) -> str:
    """Format ``delta`` as a compact ``1d2h3m4s`` span.

    Zero components are left out. A zero span is ``0s``. A fractional second
    stays on the seconds component.
    """
    if delta.days < 0 or delta.seconds < 0 or delta.microseconds < 0:
        raise CronError("duration is negative", field="duration", reason="duration is negative")
    days, rem = divmod(delta.days * 86400 + delta.seconds, 86400)
    hours, rem = divmod(rem, 3600)
    minutes, seconds = divmod(rem, 60)
    chunks: list[str] = []
    if days:
        chunks.append(f"{days}d")
    if hours:
        chunks.append(f"{hours}h")
    if minutes:
        chunks.append(f"{minutes}m")
    if seconds or delta.microseconds or not chunks:
        if delta.microseconds:
            chunks.append(f"{seconds}.{delta.microseconds:06d}s")
        else:
            chunks.append(f"{seconds}s")
    return "".join(chunks)


def _check_count(count: int, field: str = "count") -> None:
    if isinstance(count, bool) or not isinstance(count, int):
        raise _labeled(f"{field} must be an integer", field)
    if count < 1:
        raise _labeled(f"{field} must be >= 1", field)
    if count > MAX_COUNT:
        raise _labeled(f"{field} must be <= {MAX_COUNT}", field)


def _moment_in_zone(moment: datetime | None, zone: ZoneInfo) -> datetime:
    if moment is None:
        return datetime.now(zone)
    if moment.tzinfo is None:
        return moment.replace(tzinfo=zone)
    return moment.astimezone(zone)


def _collect_runs(
    schedule: CronSchedule,
    zone: ZoneInfo,
    moment: datetime,
    *,
    inclusive: bool,
    count: int,
    end: datetime | None,
) -> list[datetime]:
    """Return up to ``count`` runs, optionally stopping after ``end`` (inclusive)."""
    local = moment.astimezone(zone)
    cursor = datetime(local.year, local.month, local.day, local.hour, local.minute)
    if end is None:
        try:
            horizon = cursor + MAX_GAP * count
        except OverflowError:
            horizon = datetime(9999, 12, 31, 23, 59)
    else:
        # Two days past the end still covers the second copy of a repeated hour.
        end_local = end.astimezone(zone).replace(tzinfo=None)
        try:
            horizon = end_local + timedelta(days=2)
        except OverflowError:
            horizon = datetime(9999, 12, 31, 23, 59)
    cap = datetime(9999, 12, 31, 23, 59)
    if horizon > cap:
        horizon = cap

    # A repeated DST hour makes local time non-monotonic: the second
    # occurrence of 01:30 is after 01:59 of the first occurrence. Buffer
    # instants and release one only once the cursor's earliest possible
    # instant is later than it.
    heap: list[tuple[datetime, int, datetime]] = []
    sequence = 0
    results: list[datetime] = []
    end_utc = None if end is None else _as_utc(end)
    # Second copies of earlier minutes are still ahead while the clock is on
    # the first copy of a repeated hour. The forward scan starts at the current
    # minute, so seed those copies before it walks on.
    for instant in _second_folds_before_cursor(schedule, zone, moment):
        heapq.heappush(heap, (_as_utc(instant), sequence, instant))
        sequence += 1

    while len(results) < count:
        match = _next_wall(schedule, cursor, horizon)
        if match is None:
            break
        for instant in _wall_instants(match.year, match.month, match.day, match.hour, match.minute, zone):
            heapq.heappush(heap, (instant.astimezone(timezone.utc), sequence, instant))
            sequence += 1
        cursor = match + timedelta(minutes=1)
        if _emit_ready(heap, _earliest_real_instant(cursor, zone), moment, inclusive, results, count, end_utc):
            return results

    if len(results) < count:
        _emit_ready(heap, _earliest_real_instant(horizon, zone), moment, inclusive, results, count, end_utc)
    return results


def main(argv: list[str] | None = None) -> int:
    """Print run times, shared runs, the wait until the next one, test one instant, explain, validate, or list a range."""
    args = sys.argv[1:] if argv is None else list(argv)
    if args and args[0] == "explain":
        return _explain_command(args[1:])
    if args and args[0] == "normalize":
        return _normalize_command(args[1:])
    if args and args[0] == "same":
        return _same_command(args[1:])
    if args and args[0] == "validate":
        return _validate_command(args[1:])
    if args and args[0] == "schedule":
        return _schedule_command(args[1:])
    if args and args[0] == "between":
        return _between_command(args[1:])
    if args and args[0] == "previous":
        return _previous_command(args[1:])
    if args and args[0] == "matches":
        return _matches_command(args[1:])
    if args and args[0] == "until":
        return _until_command(args[1:])
    if args and args[0] == "gaps":
        return _gaps_command(args[1:])
    if args and args[0] == "calendar":
        return _calendar_command(args[1:])
    if args and args[0] == "count":
        return _count_command(args[1:])
    if args and args[0] == "since":
        return _since_command(args[1:])
    if args and args[0] == "both":
        return _both_command(args[1:])
    if args and args[0] == "without":
        return _without_command(args[1:])
    return _next_command(args)


def _same_command(argv: list[str]) -> int:
    """Print whether two expressions fire at the same instants. Exit 0 or 1."""
    parser = argparse.ArgumentParser(
        prog="r12-cron same",
        description="Report whether two cron expressions have the same schedule.",
    )
    parser.add_argument("left", help="first 5-field cron expression or @alias")
    parser.add_argument("right", help="second 5-field cron expression or @alias")
    _add_json_option(parser)
    args = parser.parse_args(argv)
    try:
        same = same_schedule(args.left, args.right)
    except CronError as exc:
        _emit_error(
            exc,
            json_output=args.json,
            payload={"expressions": [args.left, args.right]},
        )
        return 2
    if args.json:
        _print_json({"expressions": [args.left, args.right], "same": same})
    else:
        print("yes" if same else "no")
    return 0 if same else 1


def _normalize_command(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(
        prog="r12-cron normalize",
        description="Print a canonical five-field form of a cron expression.",
    )
    parser.add_argument(
        "expression",
        help="5-field cron expression (minute hour dom month dow) or @alias",
    )
    _add_json_option(parser)
    args = parser.parse_args(argv)
    try:
        canonical = normalize(args.expression)
    except CronError as exc:
        _emit_error(exc, json_output=args.json, payload={"expression": args.expression})
        return 2
    if args.json:
        _print_json({"expression": args.expression, "normalized": canonical})
    else:
        print(canonical)
    return 0


def _explain_command(argv: list[str]) -> int:
    from .explain import explain

    parser = argparse.ArgumentParser(
        prog="r12-cron explain",
        description="Describe a cron expression in English.",
    )
    parser.add_argument(
        "expression",
        help="5-field cron expression (minute hour dom month dow) or @alias",
    )
    _add_json_option(parser)
    args = parser.parse_args(argv)
    try:
        description = explain(args.expression)
    except CronError as exc:
        _emit_error(exc, json_output=args.json, payload={"expression": args.expression})
        return 2
    if args.json:
        _print_json({"expression": args.expression, "description": description})
    else:
        print(description)
    return 0


@dataclass(frozen=True)
class ValidationIssue:
    """One expression from a file that ``parse`` rejected."""

    line: int
    expression: str
    field: str
    reason: str

    def format(self) -> str:
        return f"{self.line}: {self.expression}: {self.field}: {self.reason}"


def validate_text(text: str) -> list[ValidationIssue]:
    """Return a ``ValidationIssue`` for each invalid expression in ``text``.

    Blank lines and lines whose first non-whitespace character is ``#`` are
    skipped. Line numbers match the file, counting those skipped lines.
    """
    issues: list[ValidationIssue] = []
    for number, raw_line in enumerate(text.splitlines(), start=1):
        expression = raw_line.strip()
        if not expression or expression.startswith("#"):
            continue
        try:
            parse(expression)
        except CronError as exc:
            issues.append(
                ValidationIssue(
                    line=number,
                    expression=expression,
                    field=exc.field or "expression",
                    reason=exc.reason or str(exc),
                )
            )
    return issues


def _validate_command(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(
        prog="r12-cron validate",
        description="Check cron expressions in a file, one per line.",
    )
    parser.add_argument(
        "path",
        help="file of expressions; blank lines and # comments are ignored",
    )
    _add_json_option(parser)
    args = parser.parse_args(argv)
    try:
        text = Path(args.path).read_text(encoding="utf-8")
    except (OSError, UnicodeError) as exc:
        message = f"cannot read {args.path}: {exc}"
        if args.json:
            _print_json({"ok": False, "error": message})
        else:
            print(message, file=sys.stderr)
        return 2
    issues = validate_text(text)
    if args.json:
        _print_json(
            {
                "ok": not issues,
                "errors": [
                    {
                        "line": issue.line,
                        "expression": issue.expression,
                        "field": issue.field,
                        "reason": issue.reason,
                    }
                    for issue in issues
                ],
            }
        )
    else:
        for issue in issues:
            print(issue.format())
    return 1 if issues else 0


@dataclass(frozen=True)
class ScheduleEntry:
    """One expression from a file, with its next runs or the reason it failed."""

    line: int
    expression: str
    runs: tuple[datetime, ...] = ()
    field: str | None = None
    reason: str | None = None

    def format(self) -> str:
        if self.field is not None:
            return f"{self.line}: {self.expression}: {self.field}: {self.reason}"
        stamps = ", ".join(run.isoformat(timespec="seconds") for run in self.runs)
        return f"{self.line}: {self.expression}: {stamps}"


def schedule_text(
    text: str,
    count: int = 1,
    tz: str | ZoneInfo = "UTC",
    start: datetime | None = None,
    inclusive: bool = False,
) -> list[ScheduleEntry]:
    """Return the next ``count`` runs of each expression in ``text``.

    Blank lines and lines whose first non-whitespace character is ``#`` are
    skipped. Line numbers match the file. A line that ``parse`` or the run
    search rejects is an entry with ``field`` and ``reason`` instead of runs.
    """
    _check_count(count)
    zone = _load_zone(tz)
    moment = _moment_in_zone(start, zone)
    entries: list[ScheduleEntry] = []
    for number, raw_line in enumerate(text.splitlines(), start=1):
        expression = raw_line.strip()
        if not expression or expression.startswith("#"):
            continue
        try:
            runs = next_runs(expression, count, tz=zone, start=moment, inclusive=inclusive)
        except CronError as exc:
            entries.append(
                ScheduleEntry(
                    line=number,
                    expression=expression,
                    field=exc.field or "expression",
                    reason=exc.reason or str(exc),
                )
            )
        else:
            entries.append(ScheduleEntry(line=number, expression=expression, runs=tuple(runs)))
    return entries


def _schedule_command(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(
        prog="r12-cron schedule",
        description="Print the next runs of each cron expression in a file.",
    )
    parser.add_argument(
        "path",
        help="file of expressions; blank lines and # comments are ignored",
    )
    parser.add_argument(
        "-n",
        "--count",
        type=int,
        default=1,
        help="how many run times to print for each expression (default: 1)",
    )
    parser.add_argument(
        "--tz",
        default="UTC",
        help="IANA timezone the expressions and a naive --from use (default: UTC)",
    )
    parser.add_argument(
        "--from",
        dest="start",
        help="start instant; naive values are read in --tz (default: now)",
    )
    parser.add_argument(
        "--inclusive",
        action="store_true",
        help="include the start instant when it is itself a run",
    )
    _add_json_option(parser)
    args = parser.parse_args(argv)
    try:
        text = Path(args.path).read_text(encoding="utf-8")
    except (OSError, UnicodeError) as exc:
        message = f"cannot read {args.path}: {exc}"
        if args.json:
            _print_json({"ok": False, "error": message})
        else:
            print(message, file=sys.stderr)
        return 2
    try:
        zone = _load_zone(args.tz)
        moment = _parse_start(args.start, zone) if args.start is not None else datetime.now(zone)
        entries = schedule_text(
            text,
            count=args.count,
            tz=zone,
            start=moment,
            inclusive=args.inclusive,
        )
    except CronError as exc:
        _emit_error(exc, json_output=args.json, payload={"timezone": args.tz})
        return 2
    failed = any(entry.field is not None for entry in entries)
    if args.json:
        _print_json(
            {
                "ok": not failed,
                "timezone": args.tz,
                "entries": [
                    {
                        "line": entry.line,
                        "expression": entry.expression,
                        **(
                            {"error": {"field": entry.field, "reason": entry.reason}}
                            if entry.field is not None
                            else {"runs": [run.isoformat(timespec="seconds") for run in entry.runs]}
                        ),
                    }
                    for entry in entries
                ],
            }
        )
    else:
        for entry in entries:
            print(entry.format())
    return 1 if failed else 0


def _between_command(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(
        prog="r12-cron between",
        description="List every run of a cron expression between two timestamps.",
    )
    parser.add_argument(
        "expression",
        help="5-field cron expression (minute hour dom month dow) or @alias",
    )
    parser.add_argument("--from", dest="start", required=True, help="first timestamp, inclusive")
    parser.add_argument("--to", dest="end", required=True, help="last timestamp, inclusive")
    parser.add_argument(
        "--tz",
        default="UTC",
        help="IANA timezone the expression and naive timestamps use (default: UTC)",
    )
    parser.add_argument(
        "--limit",
        type=int,
        default=100,
        help="maximum number of runs to print (default: 100)",
    )
    _add_json_option(parser)
    args = parser.parse_args(argv)
    try:
        zone = _load_zone(args.tz)
        start = _parse_start(args.start, zone)
        end = _parse_start(args.end, zone)
        runs, truncated = runs_between(args.expression, start, end, tz=zone, limit=args.limit)
    except CronError as exc:
        _emit_error(
            exc,
            json_output=args.json,
            payload={
                "expression": args.expression,
                "timezone": args.tz,
                "start": args.start,
                "end": args.end,
            },
        )
        return 2
    stamps = [run.isoformat(timespec="seconds") for run in runs]
    if args.json:
        _print_json(
            {
                "expression": args.expression,
                "timezone": args.tz,
                "start": start.isoformat(timespec="seconds"),
                "end": end.isoformat(timespec="seconds"),
                "truncated": truncated,
                "runs": stamps,
            }
        )
    else:
        for stamp in stamps:
            print(stamp)
    return 0


def _previous_command(argv: list[str]) -> int:
    """Print the previous run times, oldest first, one ISO-8601 timestamp per line."""
    parser = argparse.ArgumentParser(
        prog="r12-cron previous",
        description="Print the previous N times a cron expression ran.",
    )
    parser.add_argument(
        "expression",
        help="5-field cron expression (minute hour dom month dow) or @alias",
    )
    parser.add_argument(
        "-n",
        "--count",
        type=int,
        default=5,
        help="how many run times to print (default: 5)",
    )
    parser.add_argument(
        "--tz",
        default="UTC",
        help="IANA timezone the expression is evaluated in (default: UTC)",
    )
    parser.add_argument(
        "--from",
        dest="start",
        help="start instant; naive values are read in --tz (default: now)",
    )
    parser.add_argument(
        "--inclusive",
        action="store_true",
        help="include the start instant when it is itself a run time",
    )
    _add_json_option(parser)
    args = parser.parse_args(argv)
    try:
        zone = _load_zone(args.tz)
        moment = _parse_start(args.start, zone) if args.start is not None else datetime.now(zone)
        runs = previous_runs(
            args.expression,
            args.count,
            tz=zone,
            start=moment,
            inclusive=args.inclusive,
        )
    except CronError as exc:
        _emit_error(
            exc,
            json_output=args.json,
            payload={"expression": args.expression, "timezone": args.tz},
        )
        return 2
    stamps = [run.isoformat(timespec="seconds") for run in runs]
    if args.json:
        _print_json({"expression": args.expression, "timezone": args.tz, "runs": stamps})
    else:
        for stamp in stamps:
            print(stamp)
    return 0


def _matches_command(argv: list[str]) -> int:
    """Print whether a timestamp is an exact run. Exit 0 for yes and 1 for no."""
    parser = argparse.ArgumentParser(
        prog="r12-cron matches",
        description="Report whether a timestamp is an exact cron run.",
    )
    parser.add_argument(
        "expression",
        help="5-field cron expression (minute hour dom month dow) or @alias",
    )
    parser.add_argument("--at", required=True, help="timestamp to test; naive values are read in --tz")
    parser.add_argument(
        "--tz",
        default="UTC",
        help="IANA timezone the expression and a naive timestamp use (default: UTC)",
    )
    _add_json_option(parser)
    args = parser.parse_args(argv)
    try:
        zone = _load_zone(args.tz)
        moment = _parse_user_time(args.at)
        if moment.tzinfo is not None:
            moment = moment.astimezone(zone)
        hit = is_run(args.expression, moment, tz=zone)
    except CronError as exc:
        _emit_error(
            exc,
            json_output=args.json,
            payload={"expression": args.expression, "timezone": args.tz, "at": args.at},
        )
        return 2
    stamp = moment.isoformat(timespec="seconds")
    if args.json:
        _print_json(
            {
                "expression": args.expression,
                "timezone": args.tz,
                "at": stamp,
                "matches": hit,
            }
        )
    else:
        print("yes" if hit else "no")
    return 0 if hit else 1


def _both_command(argv: list[str]) -> int:
    """Print instants when two cron expressions both run."""
    parser = argparse.ArgumentParser(
        prog="r12-cron both",
        description="Print the next N instants when two cron expressions both run.",
    )
    parser.add_argument("left", help="first 5-field cron expression or @alias")
    parser.add_argument("right", help="second 5-field cron expression or @alias")
    parser.add_argument(
        "-n",
        "--count",
        type=int,
        default=5,
        help="how many shared run times to print (default: 5)",
    )
    parser.add_argument(
        "--tz",
        default="UTC",
        help="IANA timezone both expressions are evaluated in (default: UTC)",
    )
    parser.add_argument(
        "--from",
        dest="start",
        help="start instant; naive values are read in --tz (default: now)",
    )
    parser.add_argument(
        "--inclusive",
        action="store_true",
        help="include the start instant when both expressions run then",
    )
    _add_json_option(parser)
    args = parser.parse_args(argv)
    try:
        zone = _load_zone(args.tz)
        moment = _parse_start(args.start, zone) if args.start is not None else datetime.now(zone)
        runs = common_runs(
            args.left,
            args.right,
            args.count,
            tz=zone,
            start=moment,
            inclusive=args.inclusive,
        )
    except CronError as exc:
        _emit_error(
            exc,
            json_output=args.json,
            payload={"expressions": [args.left, args.right], "timezone": args.tz},
        )
        return 2
    stamps = [run.isoformat(timespec="seconds") for run in runs]
    if args.json:
        _print_json(
            {
                "expressions": [args.left, args.right],
                "timezone": args.tz,
                "runs": stamps,
            }
        )
    else:
        for stamp in stamps:
            print(stamp)
    return 0


def _without_command(argv: list[str]) -> int:
    """Print runs of the first expression that the second does not also match."""
    parser = argparse.ArgumentParser(
        prog="r12-cron without",
        description="Print runs of one cron expression that another does not match.",
    )
    parser.add_argument("left", help="expression whose runs are listed")
    parser.add_argument("right", help="expression whose runs are removed")
    parser.add_argument(
        "-n",
        "--count",
        type=int,
        default=5,
        help="how many run times to print (default: 5)",
    )
    parser.add_argument(
        "--tz",
        default="UTC",
        help="IANA timezone both expressions are evaluated in (default: UTC)",
    )
    parser.add_argument(
        "--from",
        dest="start",
        help="start instant; naive values are read in --tz (default: now)",
    )
    parser.add_argument(
        "--inclusive",
        action="store_true",
        help="include the start instant when only the first expression runs then",
    )
    _add_json_option(parser)
    args = parser.parse_args(argv)
    try:
        zone = _load_zone(args.tz)
        moment = _parse_start(args.start, zone) if args.start is not None else datetime.now(zone)
        runs = runs_without(
            args.left,
            args.right,
            args.count,
            tz=zone,
            start=moment,
            inclusive=args.inclusive,
        )
    except CronError as exc:
        _emit_error(
            exc,
            json_output=args.json,
            payload={"expressions": [args.left, args.right], "timezone": args.tz},
        )
        return 2
    stamps = [run.isoformat(timespec="seconds") for run in runs]
    if args.json:
        _print_json(
            {
                "expressions": [args.left, args.right],
                "timezone": args.tz,
                "runs": stamps,
            }
        )
    else:
        for stamp in stamps:
            print(stamp)
    return 0


def _parse_month(value: str) -> tuple[int, int]:
    text = value.strip()
    year_text, separator, month_text = text.partition("-")
    if separator != "-" or len(year_text) != 4 or len(month_text) != 2 or not year_text.isdigit() or not month_text.isdigit():
        raise _labeled(f"invalid month: {value!r}", "month")
    year, month = int(year_text), int(month_text)
    if not 1 <= year <= 9999 or not 1 <= month <= 12:
        raise _labeled(f"invalid month: {value!r}", "month")
    return year, month


def _count_command(argv: list[str]) -> int:
    """Print how many times an expression runs between two timestamps."""
    parser = argparse.ArgumentParser(
        prog="r12-cron count",
        description="Count the runs of a cron expression between two timestamps.",
    )
    parser.add_argument(
        "expression",
        help="5-field cron expression (minute hour dom month dow) or @alias",
    )
    parser.add_argument("--from", dest="start", required=True, help="first timestamp, inclusive")
    parser.add_argument("--to", dest="end", required=True, help="last timestamp, inclusive")
    parser.add_argument(
        "--tz",
        default="UTC",
        help="IANA timezone the expression and naive timestamps use (default: UTC)",
    )
    _add_json_option(parser)
    args = parser.parse_args(argv)
    try:
        zone = _load_zone(args.tz)
        start = _parse_start(args.start, zone)
        end = _parse_start(args.end, zone)
        total = count_runs(args.expression, start, end, tz=zone)
    except CronError as exc:
        _emit_error(
            exc,
            json_output=args.json,
            payload={
                "expression": args.expression,
                "timezone": args.tz,
                "start": args.start,
                "end": args.end,
            },
        )
        return 2
    if args.json:
        _print_json(
            {
                "expression": args.expression,
                "timezone": args.tz,
                "start": start.isoformat(timespec="seconds"),
                "end": end.isoformat(timespec="seconds"),
                "count": total,
            }
        )
    else:
        print(total)
    return 0


def _calendar_command(argv: list[str]) -> int:
    """Print every run of an expression during one calendar month."""
    parser = argparse.ArgumentParser(
        prog="r12-cron calendar",
        description="Print every run of a cron expression during one month.",
    )
    parser.add_argument(
        "expression",
        help="5-field cron expression (minute hour dom month dow) or @alias",
    )
    parser.add_argument("--month", required=True, help="calendar month as YYYY-MM")
    parser.add_argument(
        "--tz",
        default="UTC",
        help="IANA timezone the expression is evaluated in (default: UTC)",
    )
    _add_json_option(parser)
    args = parser.parse_args(argv)
    try:
        year, month = _parse_month(args.month)
        runs = runs_in_month(args.expression, year, month, tz=args.tz)
    except CronError as exc:
        _emit_error(
            exc,
            json_output=args.json,
            payload={"expression": args.expression, "timezone": args.tz, "month": args.month},
        )
        return 2
    stamps = [run.isoformat(timespec="seconds") for run in runs]
    if args.json:
        _print_json(
            {
                "expression": args.expression,
                "timezone": args.tz,
                "month": f"{year:04d}-{month:02d}",
                "runs": stamps,
            }
        )
    else:
        for stamp in stamps:
            print(stamp)
    return 0


def _gaps_command(argv: list[str]) -> int:
    """Print runs and the real time from each one to the next."""
    parser = argparse.ArgumentParser(
        prog="r12-cron gaps",
        description="Print the next N runs and the real time until the run after each one.",
    )
    parser.add_argument(
        "expression",
        help="5-field cron expression (minute hour dom month dow) or @alias",
    )
    parser.add_argument(
        "-n",
        "--count",
        type=int,
        default=5,
        help="how many gaps to print (default: 5)",
    )
    parser.add_argument(
        "--tz",
        default="UTC",
        help="IANA timezone the expression and a naive --from use (default: UTC)",
    )
    parser.add_argument(
        "--from",
        dest="start",
        help="start instant; naive values are read in --tz (default: now)",
    )
    parser.add_argument(
        "--inclusive",
        action="store_true",
        help="include the start instant when it is itself a run",
    )
    _add_json_option(parser)
    args = parser.parse_args(argv)
    try:
        zone = _load_zone(args.tz)
        moment = _parse_start(args.start, zone) if args.start is not None else datetime.now(zone)
        gaps = run_gaps(
            args.expression,
            args.count,
            tz=zone,
            start=moment,
            inclusive=args.inclusive,
        )
    except CronError as exc:
        _emit_error(
            exc,
            json_output=args.json,
            payload={"expression": args.expression, "timezone": args.tz},
        )
        return 2
    rows = [
        {"run": run.isoformat(timespec="seconds"), "duration": format_duration(delta)}
        for run, delta in gaps
    ]
    if args.json:
        _print_json({"expression": args.expression, "timezone": args.tz, "gaps": rows})
    else:
        for row in rows:
            print(f"{row['run']} {row['duration']}")
    return 0


def _since_command(argv: list[str]) -> int:
    """Print the previous run and the real time since it."""
    parser = argparse.ArgumentParser(
        prog="r12-cron since",
        description="Print the previous run of a cron expression and how long ago it was.",
    )
    parser.add_argument(
        "expression",
        help="5-field cron expression (minute hour dom month dow) or @alias",
    )
    parser.add_argument(
        "--tz",
        default="UTC",
        help="IANA timezone the expression and a naive --from use (default: UTC)",
    )
    parser.add_argument(
        "--from",
        dest="start",
        help="start instant; naive values are read in --tz (default: now)",
    )
    parser.add_argument(
        "--inclusive",
        action="store_true",
        help="a start instant that is itself a run has an age of 0s",
    )
    _add_json_option(parser)
    args = parser.parse_args(argv)
    try:
        zone = _load_zone(args.tz)
        moment = _parse_start(args.start, zone) if args.start is not None else datetime.now(zone)
        run, delta = time_since(args.expression, tz=zone, start=moment, inclusive=args.inclusive)
    except CronError as exc:
        _emit_error(
            exc,
            json_output=args.json,
            payload={"expression": args.expression, "timezone": args.tz},
        )
        return 2
    stamp = run.isoformat(timespec="seconds")
    age = format_duration(delta)
    if args.json:
        _print_json(
            {
                "expression": args.expression,
                "timezone": args.tz,
                "from": moment.isoformat(timespec="seconds"),
                "run": stamp,
                "duration": age,
            }
        )
    else:
        print(stamp)
        print(age)
    return 0


def _until_command(argv: list[str]) -> int:
    """Print the next run and the real time remaining until it."""
    parser = argparse.ArgumentParser(
        prog="r12-cron until",
        description="Print the next run of a cron expression and how long until it.",
    )
    parser.add_argument(
        "expression",
        help="5-field cron expression (minute hour dom month dow) or @alias",
    )
    parser.add_argument(
        "--tz",
        default="UTC",
        help="IANA timezone the expression and a naive --from use (default: UTC)",
    )
    parser.add_argument(
        "--from",
        dest="start",
        help="start instant; naive values are read in --tz (default: now)",
    )
    parser.add_argument(
        "--inclusive",
        action="store_true",
        help="a start instant that is itself a run has a wait of 0s",
    )
    _add_json_option(parser)
    args = parser.parse_args(argv)
    try:
        zone = _load_zone(args.tz)
        moment = _parse_start(args.start, zone) if args.start is not None else datetime.now(zone)
        run, delta = time_until(args.expression, tz=zone, start=moment, inclusive=args.inclusive)
    except CronError as exc:
        _emit_error(
            exc,
            json_output=args.json,
            payload={"expression": args.expression, "timezone": args.tz},
        )
        return 2
    stamp = run.isoformat(timespec="seconds")
    remaining = format_duration(delta)
    if args.json:
        _print_json(
            {
                "expression": args.expression,
                "timezone": args.tz,
                "from": moment.isoformat(timespec="seconds"),
                "run": stamp,
                "duration": remaining,
            }
        )
    else:
        print(stamp)
        print(remaining)
    return 0


def _parse_user_time(value: str) -> datetime:
    """Parse a timestamp, leaving it naive when the text has no offset."""
    text = value.strip()
    if text.endswith(("Z", "z")):
        text = text[:-1] + "+00:00"
    if " " in text and "T" not in text:
        text = text.replace(" ", "T", 1)
    try:
        return datetime.fromisoformat(text)
    except ValueError as exc:
        raise _labeled(f"invalid time: {value!r}", "at") from exc


def _next_command(argv: list[str]) -> int:
    """Print the next run times, one ISO-8601 timestamp per line."""
    parser = argparse.ArgumentParser(
        prog="r12-cron",
        description="Print the next N times a cron expression will run.",
        epilog=(
            "examples:\n"
            "  r12-cron '*/15 9-17 * * 1-5' --count 8 --tz America/New_York\n"
            "  r12-cron @daily --from 2026-01-01T00:00:00Z\n"
            "  r12-cron explain '0 9 * * MON-FRI'\n"
            "  r12-cron normalize '0 0 * * SUN'\n"
            "  r12-cron same @daily '0 0 * * *'\n"
            "  r12-cron validate cron-list.txt\n"
            "  r12-cron schedule cron-list.txt --from 2026-01-01T00:00:00Z\n"
            "  r12-cron between '30 2 * * *' --from 2026-03-07T00:00:00 --to 2026-03-10T00:00:00 --tz America/New_York\n"
            "  r12-cron previous @daily --count 3 --from 2026-01-05T00:00:00Z\n"
            "  r12-cron matches '0 9 * * 1-5' --at 2026-01-01T09:00:00 --tz UTC\n"
            "  r12-cron until @daily --from 2026-01-01T10:30:00Z\n"
            "  r12-cron gaps @daily -n 3 --from 2026-03-07T00:00:00 --tz America/New_York --inclusive\n"
            "  r12-cron calendar '0 9 * * 1-5' --month 2026-01 --tz UTC\n"
            "  r12-cron count '0 9 * * 1-5' --from 2026-01-01T00:00:00 --to 2026-01-31T23:59:00 --tz UTC\n"
            "  r12-cron since @daily --from 2026-01-02T10:30:00Z\n"
            "  r12-cron both '0 * * * *' '*/30 * * * *' -n 3 --from 2026-01-01T00:00:00Z\n"
            "  r12-cron without '0 9 * * 1-5' '0 9 * * MON' -n 4 --from 2026-01-01T00:00:00Z\n"
            "  r12-cron @daily -n 2 --from 2026-01-01T00:00:00Z --json\n"
        ),
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument(
        "expression",
        help="5-field cron expression (minute hour dom month dow) or @alias",
    )
    parser.add_argument(
        "-n",
        "--count",
        type=int,
        default=5,
        help="how many run times to print (default: 5)",
    )
    parser.add_argument(
        "--tz",
        default="UTC",
        help="IANA timezone the expression is evaluated in (default: UTC)",
    )
    parser.add_argument(
        "--from",
        dest="start",
        help="start instant; naive values are read in --tz (default: now)",
    )
    parser.add_argument(
        "--inclusive",
        action="store_true",
        help="include the start instant when it is itself a run time",
    )
    _add_json_option(parser)
    args = parser.parse_args(argv)
    try:
        zone = _load_zone(args.tz)
        moment = _parse_start(args.start, zone) if args.start is not None else datetime.now(zone)
        runs = next_runs(
            args.expression,
            args.count,
            tz=zone,
            start=moment,
            inclusive=args.inclusive,
        )
    except CronError as exc:
        _emit_error(
            exc,
            json_output=args.json,
            payload={"expression": args.expression, "timezone": args.tz},
        )
        return 2
    stamps = [run.isoformat(timespec="seconds") for run in runs]
    if args.json:
        _print_json({"expression": args.expression, "timezone": args.tz, "runs": stamps})
    else:
        for stamp in stamps:
            print(stamp)
    return 0


def _add_json_option(parser: argparse.ArgumentParser) -> None:
    parser.add_argument("--json", action="store_true", help="print JSON instead of plain text")


def _print_json(payload: object) -> None:
    print(json.dumps(payload, indent=2, ensure_ascii=False))


def _emit_error(exc: CronError, *, json_output: bool, payload: dict[str, object]) -> None:
    if not json_output:
        print(str(exc), file=sys.stderr)
        return
    body = dict(payload)
    body["error"] = {
        "field": exc.field or "expression",
        "reason": exc.reason or str(exc),
    }
    _print_json(body)


def _labeled(message: str, field: str) -> CronError:
    return CronError(message, field=field, reason=message)


def _is_unrestricted(field: str) -> bool:
    return field == "*" or field == "?"


def _parse_dom_field(field: str) -> tuple[frozenset[int], bool, frozenset[int], frozenset[int], bool]:
    """Return explicit days, ``L``, ``L-n`` offsets, ``nW`` days, and ``LW``."""
    if _is_unrestricted(field):
        return frozenset(range(1, 32)), False, frozenset(), frozenset(), False
    try:
        days: set[int] = set()
        last = False
        offsets: set[int] = set()
        nearest: set[int] = set()
        last_weekday = False
        for part in field.split(","):
            if part == "":
                raise CronError("empty list entry")
            token = part.lower()
            if token == "l":
                last = True
            elif token == "lw":
                last_weekday = True
            elif token.startswith("l-"):
                offset_text = token[2:]
                if not offset_text.isdigit():
                    raise CronError(f"invalid last-day offset {part!r}")
                offset = int(offset_text)
                if not 1 <= offset <= 30:
                    raise CronError(f"last-day offset {offset} is outside 1-30")
                offsets.add(offset)
            elif token.endswith("w") and token[:-1].isdigit():
                day_number = int(token[:-1])
                if not 1 <= day_number <= 31:
                    raise CronError(f"weekday target {day_number} is outside 1-31")
                nearest.add(day_number)
            else:
                days.update(_parse_part(part, 1, 31, None, dow=False))
        if not days and not last and not offsets and not nearest and not last_weekday:
            raise CronError("empty field")
    except CronError as exc:
        raise _invalid_field("day-of-month", field, exc) from exc
    return frozenset(days), last, frozenset(offsets), frozenset(nearest), last_weekday


def _parse_dow_field(field: str) -> tuple[frozenset[int], frozenset[int], frozenset[tuple[int, int]]]:
    """Return weekdays, last-of-month weekdays (``dL``), and nth weekdays (``d#n``).

    A bare ``L`` means Saturday, matching the usual cron reading of ``L`` alone.
    """
    if _is_unrestricted(field):
        return frozenset(range(7)), frozenset(), frozenset()
    try:
        days: set[int] = set()
        last: set[int] = set()
        nth: set[tuple[int, int]] = set()
        for part in field.split(","):
            if part == "":
                raise CronError("empty list entry")
            token = part.lower()
            if token == "l":
                days.add(6)
            elif "#" in part:
                left, right = part.split("#", 1)
                if right == "" or not right.isdigit() or "#" in right:
                    raise CronError(f"invalid nth weekday {part!r}")
                index = int(right)
                if not 1 <= index <= 5:
                    raise CronError(f"weekday occurrence {index} is outside 1-5")
                nth.add((_parse_dow_value(left), index))
            elif len(part) > 1 and token.endswith("l") and _is_plain_dow_token(part[:-1]):
                last.add(_parse_dow_value(part[:-1]))
            else:
                days.update(_parse_part(part, 0, 7, DOWS, dow=True))
        if not days and not last and not nth:
            raise CronError("empty field")
    except CronError as exc:
        raise _invalid_field("day-of-week", field, exc) from exc
    return frozenset(days), frozenset(last), frozenset(nth)


def _parse_dow_value(token: str) -> int:
    if token == "":
        raise CronError("missing weekday")
    value = _parse_token(token, 0, 7, DOWS)
    return 0 if value == 7 else value


def _is_plain_dow_token(token: str) -> bool:
    key = token.lower()
    if key in DOWS:
        return True
    return key.isdigit() and 0 <= int(key) <= 7


def _days_in_month(year: int, month: int) -> int:
    return calendar.monthrange(year, month)[1]


def _nearest_weekday(year: int, month: int, day_number: int) -> date | None:
    """Monday-Friday nearest ``day_number``, staying inside the month.

    Saturday moves to Friday, or to Monday the 3rd when the day is the 1st.
    Sunday moves to Monday, or to Friday when the day is the last of the month.
    """
    last = _days_in_month(year, month)
    if day_number > last:
        return None
    target = date(year, month, day_number)
    weekday = target.weekday()
    if weekday <= 4:
        return target
    if weekday == 5:
        return date(year, month, 3 if day_number == 1 else day_number - 1)
    if day_number == last:
        return date(year, month, day_number - 2)
    return date(year, month, day_number + 1)


def _last_mon_fri(year: int, month: int) -> date:
    last = _days_in_month(year, month)
    weekday = date(year, month, last).weekday()
    if weekday == 5:
        last -= 1
    elif weekday == 6:
        last -= 2
    return date(year, month, last)


def _nth_weekday(year: int, month: int, cron_dow: int, index: int) -> date | None:
    first_dow = date(year, month, 1).isoweekday() % 7
    day_number = 1 + (cron_dow - first_dow) % 7 + (index - 1) * 7
    if day_number > _days_in_month(year, month):
        return None
    return date(year, month, day_number)


def _last_weekday_of_month(year: int, month: int, cron_dow: int) -> date:
    last = _days_in_month(year, month)
    last_dow = date(year, month, last).isoweekday() % 7
    return date(year, month, last - (last_dow - cron_dow) % 7)


def _load_zone(tz: str | ZoneInfo) -> ZoneInfo:
    if isinstance(tz, ZoneInfo):
        return tz
    try:
        return ZoneInfo(tz)
    except ZoneInfoNotFoundError as exc:
        raise _labeled(f"unknown timezone: {tz}", "timezone") from exc


def _parse_start(value: str, zone: ZoneInfo) -> datetime:
    text = value.strip()
    if text.endswith(("Z", "z")):
        text = text[:-1] + "+00:00"
    if " " in text and "T" not in text:
        text = text.replace(" ", "T", 1)
    try:
        parsed = datetime.fromisoformat(text)
    except ValueError as exc:
        raise _labeled(f"invalid start time: {value!r}", "start") from exc
    if parsed.tzinfo is None:
        return parsed.replace(tzinfo=zone)
    return parsed.astimezone(zone)


def _parse_field(
    field: str,
    *,
    kind: str,
    low: int,
    high: int,
    names: dict[str, int] | None = None,
    dow: bool = False,
) -> frozenset[int]:
    try:
        values: set[int] = set()
        for part in field.split(","):
            if part == "":
                raise CronError("empty list entry")
            values.update(_parse_part(part, low, high, names, dow=dow))
        if not values:
            raise CronError("empty field")
    except CronError as exc:
        raise _invalid_field(kind, field, exc) from exc
    return frozenset(values)


def _invalid_field(kind: str, field: str, exc: CronError) -> CronError:
    reason = exc.reason or str(exc)
    return CronError(f"invalid {kind} field {field!r}: {reason}", field=kind, reason=reason)


def _parse_part(
    part: str,
    low: int,
    high: int,
    names: dict[str, int] | None,
    *,
    dow: bool,
) -> set[int]:
    step = 1
    has_step = False
    if "/" in part:
        base, step_text = part.split("/", 1)
        if not step_text.isdigit() or int(step_text) < 1:
            raise CronError(f"invalid step {step_text!r}")
        step = int(step_text)
        has_step = True
    else:
        base = part
    if base == "":
        raise CronError("missing range")

    token_high = 7 if dow else high
    if base in {"*", "?"}:
        upper = 6 if dow else high
        lower = 0 if dow else low
        return set(range(lower, upper + 1, step))

    if "-" in base:
        left, right = base.split("-", 1)
        if left == "" or right == "" or "-" in right:
            raise CronError(f"invalid range {base!r}")
        start = _parse_token(left, low, token_high, names)
        end = _parse_token(right, low, token_high, names)
        if dow:
            return _expand_dow(start, end, step, single=False)
        return _expand_range(start, end, step, low, high)

    start = _parse_token(base, low, token_high, names)
    if dow:
        if not has_step:
            return _expand_dow(start, start, 1, single=True)
        if start == 7:
            start = 0
        return _expand_dow(start, 6, step, single=False)
    if not has_step:
        return {start}
    return _expand_range(start, high, step, low, high)


def _parse_token(token: str, low: int, high: int, names: dict[str, int] | None) -> int:
    key = token.lower()
    if names is not None and key in names:
        return names[key]
    if not token.isdigit():
        raise CronError(f"invalid value {token!r}")
    value = int(token)
    if value < low or value > high:
        raise CronError(f"value {token} is outside {low}-{high}")
    return value


def _expand_range(start: int, end: int, step: int, low: int, high: int) -> set[int]:
    if start < low or start > high or end < low or end > high:
        raise CronError(f"value outside {low}-{high}")
    if start <= end:
        return set(range(start, end + 1, step))
    # Wrapped range, for example hours 22-2 or months NOV-FEB.
    span = list(range(start, high + 1)) + list(range(low, end + 1))
    return set(span[::step])


def _expand_dow(start: int, end: int, step: int, *, single: bool) -> set[int]:
    """Expand a day-of-week value. 7 is Sunday, and 0-7 means every day."""
    if single:
        if start == 7:
            return {0}
        if not 0 <= start <= 6:
            raise CronError(f"value {start} is outside 0-7")
        return {start}
    # "7-7" is Sunday only. "0-7" and "5-7" run through Sunday at the end of the week.
    if start == 7 and end == 7:
        return {0}
    if start == 7:
        start = 0
    if end == 7:
        if not 0 <= start <= 6:
            raise CronError(f"value {start} is outside 0-7")
        return {0 if value == 7 else value for value in range(start, 8, step)}
    if not 0 <= start <= 6 or not 0 <= end <= 6:
        raise CronError("value is outside 0-7")
    if start <= end:
        return set(range(start, end + 1, step))
    span = list(range(start, 7)) + list(range(0, end + 1))
    return set(span[::step])


def _next_higher(values: frozenset[int], current: int) -> int | None:
    higher = [value for value in values if value > current]
    if not higher:
        return None
    return min(higher)


def _prev_lower(values: frozenset[int], current: int) -> int | None:
    lower = [value for value in values if value < current]
    if not lower:
        return None
    return max(lower)


def _prev_matching_month(cur: datetime, months: frozenset[int]) -> datetime:
    year = cur.year
    month = cur.month
    for _ in range(12):
        month -= 1
        if month == 0:
            month = 12
            year -= 1
            if year < 1:
                raise CronError("search reached the year 1 limit")
        if month in months:
            last = _days_in_month(year, month)
            return datetime(year, month, last, 23, 59)
    raise CronError("cron expression has no valid month")


def _end_of_previous_day(cur: datetime) -> datetime:
    try:
        midnight = cur.replace(hour=0, minute=0, second=0, microsecond=0)
        return (midnight - timedelta(days=1)).replace(hour=23, minute=59)
    except OverflowError as exc:
        raise CronError("search reached the year 1 limit") from exc


def _retreat(previous: datetime, current: datetime) -> datetime:
    if current >= previous:
        raise CronError("internal error: schedule search did not retreat")
    return current


def _prev_wall(schedule: CronSchedule, start: datetime, limit: datetime) -> datetime | None:
    """Return the latest matching naive wall-clock minute in ``[limit, start]``."""
    cur = start
    while cur >= limit:
        previous = cur
        if cur.month not in schedule.months:
            cur = _retreat(previous, _prev_matching_month(cur, schedule.months))
            continue
        if not schedule.matches_day(cur.date()):
            cur = _retreat(previous, _end_of_previous_day(cur))
            continue
        if cur.hour not in schedule.hours:
            hour = _prev_lower(schedule.hours, cur.hour)
            if hour is None:
                cur = _retreat(previous, _end_of_previous_day(cur))
            else:
                cur = _retreat(previous, cur.replace(hour=hour, minute=max(schedule.minutes), second=0, microsecond=0))
            continue
        if cur.minute not in schedule.minutes:
            minute = _prev_lower(schedule.minutes, cur.minute)
            if minute is None:
                hour = _prev_lower(schedule.hours, cur.hour)
                if hour is None:
                    cur = _retreat(previous, _end_of_previous_day(cur))
                else:
                    cur = _retreat(
                        previous,
                        cur.replace(hour=hour, minute=max(schedule.minutes), second=0, microsecond=0),
                    )
            else:
                cur = _retreat(previous, cur.replace(minute=minute, second=0, microsecond=0))
            continue
        return cur.replace(second=0, microsecond=0)
    return None


def _next_matching_month(cur: datetime, months: frozenset[int]) -> datetime:
    year = cur.year
    month = cur.month
    for _ in range(12):
        month += 1
        if month == 13:
            month = 1
            year += 1
        if month in months:
            return datetime(year, month, 1)
    raise CronError("cron expression has no valid month")


def _advance(previous: datetime, current: datetime) -> datetime:
    if current <= previous:
        raise CronError("internal error: schedule search did not advance")
    return current


def _next_wall(schedule: CronSchedule, start: datetime, limit: datetime) -> datetime | None:
    """Return the next matching naive wall-clock minute in ``[start, limit)``."""
    cur = start
    while cur < limit:
        previous = cur
        if cur.month not in schedule.months:
            cur = _advance(previous, _next_matching_month(cur, schedule.months))
            continue
        if not schedule.matches_day(cur.date()):
            cur = _advance(previous, (cur + timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0))
            continue
        if cur.hour not in schedule.hours:
            hour = _next_higher(schedule.hours, cur.hour)
            if hour is None:
                cur = _advance(previous, (cur + timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0))
            else:
                cur = _advance(previous, cur.replace(hour=hour, minute=0, second=0, microsecond=0))
            continue
        if cur.minute not in schedule.minutes:
            minute = _next_higher(schedule.minutes, cur.minute)
            if minute is None:
                cur = _advance(
                    previous,
                    (cur + timedelta(hours=1)).replace(minute=0, second=0, microsecond=0),
                )
            else:
                cur = _advance(previous, cur.replace(minute=minute, second=0, microsecond=0))
            continue
        return cur
    return None


def _wall_instants(
    year: int,
    month: int,
    day: int,
    hour: int,
    minute: int,
    zone: ZoneInfo,
) -> list[datetime]:
    """Real instants for a civil minute, or none when that minute is skipped.

    Ambiguous minutes (the hour repeated when clocks fall back) return both
    folds, earlier one first. Unambiguous minutes return one instant.
    """
    found: list[datetime] = []
    seen: set[datetime] = set()
    wanted = (year, month, day, hour, minute, 0, 0)
    for fold in (0, 1):
        local = datetime(year, month, day, hour, minute, tzinfo=zone, fold=fold)
        utc = local.astimezone(timezone.utc)
        back = utc.astimezone(zone)
        observed = (back.year, back.month, back.day, back.hour, back.minute, back.second, back.microsecond)
        if observed != wanted or back.fold != fold or utc in seen:
            continue
        seen.add(utc)
        found.append(local)
    found.sort(key=lambda item: item.astimezone(timezone.utc))
    return found


def _second_fold_boundary(zone: ZoneInfo, year: int, month: int, day: int, hour: int) -> datetime | None:
    """Earliest instant of the second copy of ``hour``, if that hour repeats."""
    at_zero = _wall_instants(year, month, day, hour, 0, zone)
    if len(at_zero) >= 2:
        return at_zero[-1]
    earliest: datetime | None = None
    for minute in range(1, 60):
        instants = _wall_instants(year, month, day, hour, minute, zone)
        if len(instants) < 2:
            continue
        if earliest is None or _as_utc(instants[-1]) < _as_utc(earliest):
            earliest = instants[-1]
    return earliest


def _hour_is_scheduled(schedule: CronSchedule, local: datetime) -> bool:
    return (
        local.month in schedule.months
        and local.hour in schedule.hours
        and schedule.matches_day(local.date())
    )


def _second_folds_before_cursor(schedule: CronSchedule, zone: ZoneInfo, moment: datetime) -> list[datetime]:
    """Second copies of earlier minutes in this hour that are still after ``moment``."""
    local = moment.astimezone(zone)
    if local.minute == 0 or not _hour_is_scheduled(schedule, local):
        return []
    boundary = _second_fold_boundary(zone, local.year, local.month, local.day, local.hour)
    if boundary is None or _as_utc(moment) >= _as_utc(boundary):
        return []
    cutoff = _as_utc(moment)
    found: list[datetime] = []
    for minute in range(local.minute):
        if minute not in schedule.minutes:
            continue
        instants = _wall_instants(local.year, local.month, local.day, local.hour, minute, zone)
        if len(instants) < 2 or _as_utc(instants[-1]) <= cutoff:
            continue
        found.append(instants[-1])
    return found


def _first_folds_after_cursor(
    schedule: CronSchedule,
    zone: ZoneInfo,
    moment: datetime,
    inclusive: bool,
) -> list[datetime]:
    """First copies of later minutes in this hour that are still before ``moment``."""
    local = moment.astimezone(zone)
    if local.minute >= 59 or not _hour_is_scheduled(schedule, local):
        return []
    boundary = _second_fold_boundary(zone, local.year, local.month, local.day, local.hour)
    if boundary is None or _as_utc(moment) < _as_utc(boundary):
        return []
    cutoff = _as_utc(moment)
    found: list[datetime] = []
    for minute in range(local.minute + 1, 60):
        if minute not in schedule.minutes:
            continue
        instants = _wall_instants(local.year, local.month, local.day, local.hour, minute, zone)
        if not instants:
            continue
        utc = _as_utc(instants[0])
        if utc < cutoff or (inclusive and utc == cutoff):
            found.append(instants[0])
    return found


def _unique_by_instant(instants: list[datetime]) -> list[datetime]:
    """Return ``instants`` in absolute order without duplicate instants."""
    ordered = sorted(instants, key=_as_utc)
    unique: list[datetime] = []
    for instant in ordered:
        if unique and _as_utc(instant) == _as_utc(unique[-1]):
            continue
        unique.append(instant)
    return unique


def _earliest_real_instant(wall: datetime, zone: ZoneInfo) -> datetime:
    """Earliest real instant whose local time is at or after naive ``wall``."""
    probe = wall
    for _ in range(_MAX_GAP_PROBE_MINUTES):
        instants = _wall_instants(probe.year, probe.month, probe.day, probe.hour, probe.minute, zone)
        if instants:
            return min(instants, key=lambda item: item.astimezone(timezone.utc))
        try:
            probe += timedelta(minutes=1)
        except OverflowError as exc:
            raise CronError("search reached the year 9999 limit") from exc
    raise CronError(f"could not resolve a local time at or after {wall.isoformat()} in {zone.key}")


def _as_utc(moment: datetime) -> datetime:
    """Absolute instant.

    ``datetime`` comparison treats the two folds of an ambiguous local time as
    equal, so ordering and the inclusive/exclusive cutoff go through UTC.
    """
    return moment.astimezone(timezone.utc)


def _emit_ready(
    heap: list[tuple[datetime, int, datetime]],
    watermark: datetime,
    start: datetime,
    inclusive: bool,
    results: list[datetime],
    count: int,
    end_utc: datetime | None = None,
) -> bool:
    """Move buffered instants that are strictly before ``watermark`` into ``results``.

    Return true when an instant falls after ``end_utc`` and the search can stop.
    """
    threshold = _as_utc(watermark)
    start_utc = _as_utc(start)
    while heap and heap[0][0] < threshold and len(results) < count:
        instant_utc, _sequence, instant = heapq.heappop(heap)
        if results and instant_utc <= _as_utc(results[-1]):
            continue
        if end_utc is not None and instant_utc > end_utc:
            return True
        if inclusive:
            keep = instant_utc >= start_utc
        else:
            keep = instant_utc > start_utc
        if keep:
            results.append(instant)
    return False
