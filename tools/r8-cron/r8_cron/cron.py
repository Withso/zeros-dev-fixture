"""Cron expression parser and next-run calculator.

Five-field expressions are evaluated as wall-clock times in an IANA timezone:

    minute hour day-of-month month day-of-week

Day-of-month and day-of-week follow the usual cron rule. When both fields are
restricted (anything other than ``*`` or ``?``), a day matches if either field
matches. A daylight-saving gap is skipped. A repeated hour produces one run
for each real instant.
"""

from __future__ import annotations

import argparse
import heapq
import sys
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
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
    """The expression, timezone, or requested schedule cannot be resolved."""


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

    def matches_day(self, day: date) -> bool:
        """Return whether ``day`` satisfies the day-of-month and weekday fields."""
        dom_ok = day.day in self.days_of_month
        dow_ok = (day.isoweekday() % 7) in self.days_of_week
        if self.dom_unrestricted and self.dow_unrestricted:
            return True
        if self.dom_unrestricted:
            return dow_ok
        if self.dow_unrestricted:
            return dom_ok
        # Both fields restricted: cron fires when either one matches.
        return dom_ok or dow_ok


def parse(expression: str) -> CronSchedule:
    """Parse a five-field cron expression or a ``@`` alias."""
    raw = expression.strip()
    if not raw:
        raise CronError("cron expression is empty")
    lowered = raw.lower()
    if lowered == "@reboot":
        raise CronError("@reboot has no calendar schedule")
    normalized = ALIASES.get(lowered, raw)
    fields = normalized.split()
    if len(fields) != 5:
        raise CronError(
            "expected 5 fields (minute hour day-of-month month day-of-week), "
            f"got {len(fields)}: {expression!r}"
        )
    minute_f, hour_f, dom_f, month_f, dow_f = fields
    return CronSchedule(
        expression=raw,
        normalized=" ".join(fields),
        minutes=_parse_field(minute_f, kind="minute", low=0, high=59),
        hours=_parse_field(hour_f, kind="hour", low=0, high=23),
        days_of_month=_parse_field(dom_f, kind="day-of-month", low=1, high=31),
        months=_parse_field(month_f, kind="month", low=1, high=12, names=MONTHS),
        days_of_week=_parse_field(dow_f, kind="day-of-week", low=0, high=7, names=DOWS, dow=True),
        dom_unrestricted=_is_unrestricted(dom_f),
        dow_unrestricted=_is_unrestricted(dow_f),
    )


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
    if isinstance(count, bool) or not isinstance(count, int):
        raise CronError("count must be an integer")
    if count < 1:
        raise CronError("count must be >= 1")
    if count > MAX_COUNT:
        raise CronError(f"count must be <= {MAX_COUNT}")

    schedule = parse(expression)
    zone = _load_zone(tz)
    if start is None:
        moment = datetime.now(zone)
    elif start.tzinfo is None:
        moment = start.replace(tzinfo=zone)
    else:
        moment = start.astimezone(zone)

    local = moment.astimezone(zone)
    cursor = datetime(local.year, local.month, local.day, local.hour, local.minute)
    try:
        limit = cursor + MAX_GAP * count
    except OverflowError:
        limit = datetime(9999, 12, 31, 23, 59)
    if limit > datetime(9999, 12, 31, 23, 59):
        limit = datetime(9999, 12, 31, 23, 59)

    # A repeated DST hour makes local time non-monotonic: the second
    # occurrence of 01:30 is after 01:59 of the first occurrence. Buffer
    # instants and release one only once the cursor's earliest possible
    # instant is later than it.
    heap: list[tuple[datetime, int, datetime]] = []
    sequence = 0
    results: list[datetime] = []

    while len(results) < count:
        match = _next_wall(schedule, cursor, limit)
        if match is None:
            break
        for instant in _wall_instants(match.year, match.month, match.day, match.hour, match.minute, zone):
            heapq.heappush(heap, (instant.astimezone(timezone.utc), sequence, instant))
            sequence += 1
        cursor = match + timedelta(minutes=1)
        _emit_ready(heap, _earliest_real_instant(cursor, zone), moment, inclusive, results, count)

    if len(results) < count:
        _emit_ready(heap, _earliest_real_instant(limit, zone), moment, inclusive, results, count)

    if len(results) < count:
        raise CronError(
            f"found {len(results)} run(s) within the search horizon for {schedule.expression!r}"
        )
    return results


def main(argv: list[str] | None = None) -> int:
    """Print the next run times, or describe an expression with ``explain``."""
    args = sys.argv[1:] if argv is None else list(argv)
    if args and args[0] == "explain":
        return _explain_command(args[1:])
    return _next_command(None if argv is None else args)


def _explain_command(argv: list[str]) -> int:
    from .explain import explain

    parser = argparse.ArgumentParser(
        prog="r8-cron explain",
        description="Describe a cron expression in English.",
    )
    parser.add_argument(
        "expression",
        help="5-field cron expression (minute hour dom month dow) or @alias",
    )
    args = parser.parse_args(argv)
    try:
        print(explain(args.expression))
    except CronError as exc:
        print(str(exc), file=sys.stderr)
        return 2
    return 0


def _next_command(argv: list[str] | None) -> int:
    """Print the next run times, one ISO-8601 timestamp per line."""
    parser = argparse.ArgumentParser(
        prog="r8-cron",
        description="Print the next N times a cron expression will run.",
        epilog=(
            "examples:\n"
            "  r8-cron '*/15 9-17 * * 1-5' -n 8 --tz America/New_York\n"
            "  r8-cron @daily --from 2026-01-01T00:00:00Z\n"
            "  r8-cron explain '0 9 * * MON-FRI'\n"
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
        print(str(exc), file=sys.stderr)
        return 2
    for run in runs:
        print(run.isoformat(timespec="seconds"))
    return 0


def _is_unrestricted(field: str) -> bool:
    return field == "*" or field == "?"


def _load_zone(tz: str | ZoneInfo) -> ZoneInfo:
    if isinstance(tz, ZoneInfo):
        return tz
    try:
        return ZoneInfo(tz)
    except ZoneInfoNotFoundError as exc:
        raise CronError(f"unknown timezone: {tz}") from exc


def _parse_start(value: str, zone: ZoneInfo) -> datetime:
    text = value.strip()
    if text.endswith(("Z", "z")):
        text = text[:-1] + "+00:00"
    if " " in text and "T" not in text:
        text = text.replace(" ", "T", 1)
    try:
        parsed = datetime.fromisoformat(text)
    except ValueError as exc:
        raise CronError(f"invalid start time: {value!r}") from exc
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
        raise CronError(f"invalid {kind} field {field!r}: {exc}") from exc
    return frozenset(values)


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
) -> None:
    """Move buffered instants that are strictly before ``watermark`` into ``results``."""
    threshold = _as_utc(watermark)
    start_utc = _as_utc(start)
    while heap and heap[0][0] < threshold and len(results) < count:
        instant_utc, _sequence, instant = heapq.heappop(heap)
        if results and instant_utc <= _as_utc(results[-1]):
            continue
        if inclusive:
            keep = instant_utc >= start_utc
        else:
            keep = instant_utc > start_utc
        if keep:
            results.append(instant)
