"""English descriptions of cron expressions."""

from __future__ import annotations

from .cron import CronSchedule, parse

_DOW = (
    "Sunday",
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
)
_MONTH = (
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


# Named shortcuts describe the schedule directly. ``@annually`` matches
# ``@yearly`` and ``@midnight`` matches ``@daily``.
_ALIAS_TEXT = {
    "@yearly": "Every year at 12:00 AM on January 1.",
    "@annually": "Every year at 12:00 AM on January 1.",
    "@monthly": "Every month at 12:00 AM on the 1st.",
    "@weekly": "Every week at 12:00 AM on Sunday.",
    "@daily": "Every day at 12:00 AM.",
    "@midnight": "Every day at 12:00 AM.",
    "@hourly": "Every hour at minute 0.",
}


def explain(expression: str) -> str:
    """Return a one-sentence English description of ``expression``.

    When both the day-of-month and weekday fields are restricted, the sentence
    uses "or", matching cron's rule that either field may match. The shortcuts
    ``@yearly``, ``@monthly``, ``@weekly``, ``@daily``, and ``@hourly`` use a
    fixed sentence instead of the expanded fields.
    """
    alias = _ALIAS_TEXT.get(expression.strip().lower())
    if alias is not None:
        return alias
    return _describe(parse(expression))


def _describe(schedule: CronSchedule) -> str:
    return _time_phrase(sorted(schedule.minutes), sorted(schedule.hours)) + _calendar_suffix(schedule) + "."


_NTH = ("", "first", "second", "third", "fourth", "fifth")


def _calendar_suffix(schedule: CronSchedule) -> str:
    all_months = schedule.months == frozenset(range(1, 13))
    dom = None if schedule.dom_unrestricted else _dom_clauses(schedule)
    dow = None if schedule.dow_unrestricted else _dow_clauses(schedule)
    if dom and dow:
        return f" on {dom}, or on {dow}"
    if dom:
        return f" on {dom}"
    if dow:
        return f" on {dow}"
    if not all_months:
        return f" in {_name_span(sorted(schedule.months), _MONTH, 1, 12, 'every month')}"
    return ""


def _dom_clauses(schedule: CronSchedule) -> str:
    parts: list[str] = []
    if schedule.days_of_month:
        parts.append(_dom_phrase(sorted(schedule.days_of_month), schedule.months))
    if schedule.dom_last:
        parts.append(_of_month("the last day", schedule.months))
    for offset in sorted(schedule.dom_last_offsets):
        if offset == 1:
            core = "the day before the last day"
        else:
            core = f"the {_ordinal(offset)} day before the last day"
        parts.append(_of_month(core, schedule.months))
    if schedule.dom_last_weekday:
        parts.append(_of_month("the last weekday", schedule.months))
    for day_number in sorted(schedule.dom_nearest_weekdays):
        parts.append(_nearest_weekday_phrase(day_number, schedule.months))
    return _join(parts)


def _dow_clauses(schedule: CronSchedule) -> str:
    parts: list[str] = []
    if schedule.days_of_week:
        parts.append(_dow_phrase(sorted(schedule.days_of_week), schedule.months))
    for weekday in sorted(schedule.dow_last):
        parts.append(_of_month(f"the last {_DOW[weekday]}", schedule.months))
    nth = sorted((index, weekday) for weekday, index in schedule.dow_nth)
    for index, weekday in nth:
        parts.append(_of_month(f"the {_NTH[index]} {_DOW[weekday]}", schedule.months))
    return _join(parts)


def _of_month(core: str, months: frozenset[int]) -> str:
    kind, label = _month_scope(months)
    if kind == "one":
        return f"{core} of {label}"
    if kind == "all":
        return f"{core} of the month"
    return f"{core} of the month in {label}"


def _nearest_weekday_phrase(day_number: int, months: frozenset[int]) -> str:
    kind, label = _month_scope(months)
    ordinal = _ordinal(day_number)
    if kind == "one":
        return f"the nearest weekday to the {ordinal} of {label}"
    if kind == "all":
        return f"the nearest weekday to the {ordinal} of the month"
    return f"the nearest weekday to the {ordinal} of the month in {label}"


def _month_scope(months: frozenset[int]) -> tuple[str, str]:
    if months == frozenset(range(1, 13)):
        return "all", "the month"
    names = _name_span(sorted(months), _MONTH, 1, 12, "every month")
    if len(months) == 1:
        return "one", names
    return "many", names


def _dom_phrase(days: list[int], months: frozenset[int]) -> str:
    month_names = _name_span(sorted(months), _MONTH, 1, 12, "every month")
    if len(months) == 1:
        return _days_of(days, month_names)
    if months == frozenset(range(1, 13)):
        return _days_of(days, "the month")
    if days == list(range(1, 32)):
        return f"every day of the month in {month_names}"
    return f"{_days_of(days, 'the month')} in {month_names}"


def _days_of(days: list[int], where: str) -> str:
    if days == list(range(1, 32)):
        return f"every day of {where}"
    span = _range_span(days, 1, 31)
    if span is not None:
        ordered = _expand_span(span, 1, 31)
        start, end = span
        if len(ordered) == 2:
            core = f"the {_ordinal(ordered[0])} and {_ordinal(ordered[1])}"
        else:
            core = f"the {_ordinal(start)} through the {_ordinal(end)}"
        return f"{core} of {where}"
    if len(days) == 1:
        return f"the {_ordinal(days[0])} of {where}"
    return f"the {_join([_ordinal(day) for day in days])} of {where}"


def _dow_phrase(days: list[int], months: frozenset[int]) -> str:
    base = _name_span(days, _DOW, 0, 6, "every day of the week")
    if months == frozenset(range(1, 13)):
        return base
    return f"{base} in {_name_span(sorted(months), _MONTH, 1, 12, 'every month')}"


def _time_phrase(minutes: list[int], hours: list[int]) -> str:
    every_minute = minutes == list(range(60))
    every_hour = hours == list(range(24))
    if every_minute and every_hour:
        return "Every minute"
    if every_minute:
        return _every_minute_phrase(hours)
    if len(minutes) == 1:
        return _one_minute_phrase(minutes[0], hours, every_hour)
    if every_hour:
        return _minutes_of_every_hour(minutes)
    if len(hours) == 1 and len(minutes) <= 12:
        return "At " + _join([_clock(hours[0], minute) for minute in minutes])
    if len(minutes) * len(hours) <= 8:
        times = [_clock(hour, minute) for hour in _display_order(hours, 0, 23) for minute in minutes]
        return "At " + _join(times)
    return f"At {_minute_list(minutes)} of {_hour_list(hours)}"


def _every_minute_phrase(hours: list[int]) -> str:
    if len(hours) == 1:
        hour = hours[0]
        return f"Every minute from {_clock(hour, 0)} through {_clock(hour, 59)}"
    span = _range_span(hours, 0, 23)
    if span is not None:
        start, end = span
        return f"Every minute of every hour from {_clock(start, 0)} through {_clock(end, 0)}"
    return f"Every minute of {_hour_list(hours)}"


def _one_minute_phrase(minute: int, hours: list[int], every_hour: bool) -> str:
    if every_hour:
        if minute == 0:
            return "Every hour"
        return f"At minute {minute} of every hour"
    if len(hours) == 1:
        return f"At {_clock(hours[0], minute)}"
    span = _range_span(hours, 0, 23)
    if span is not None:
        start, end = span
        if minute == 0:
            return f"Every hour from {_clock(start, 0)} through {_clock(end, 0)}"
        return f"At minute {minute} of every hour from {_clock(start, 0)} through {_clock(end, 0)}"
    step = _full_field_step(hours, 0, 23)
    if step is not None:
        if minute == 0:
            return f"Every {step} hours"
        return f"At minute {minute} of every {step} hours"
    progression = _arithmetic(hours)
    if progression is not None and len(hours) > 8:
        start, end, step = progression
        if minute == 0:
            return f"Every {step} hours from {_clock(start, 0)} through {_clock(end, 0)}"
        return (
            f"At minute {minute} of every {step} hours "
            f"from {_clock(start, 0)} through {_clock(end, 0)}"
        )
    if len(hours) <= 8:
        return "At " + _join([_clock(hour, minute) for hour in _display_order(hours, 0, 23)])
    return f"At minute {minute} of {_hour_list(hours)}"


def _minutes_of_every_hour(minutes: list[int]) -> str:
    step = _full_field_step(minutes, 0, 59)
    if step is not None:
        return f"Every {step} minutes"
    progression = _arithmetic(minutes)
    if progression is not None and len(minutes) > 8:
        start, end, step = progression
        return f"Every {step} minutes from minute {start} through {end} of every hour"
    return f"At {_minute_list(minutes)} of every hour"


def _minute_list(minutes: list[int]) -> str:
    if len(minutes) == 1:
        return f"minute {minutes[0]}"
    return "minutes " + _join([str(minute) for minute in minutes])


def _hour_list(hours: list[int]) -> str:
    if hours == list(range(24)):
        return "every hour"
    span = _range_span(hours, 0, 23)
    if span is not None:
        start, end = span
        return f"every hour from {_clock(start, 0)} through {_clock(end, 0)}"
    step = _full_field_step(hours, 0, 23)
    if step is not None:
        return f"every {step} hours"
    if len(hours) == 1:
        return f"the {_clock(hours[0], 0)} hour"
    return "hours " + _join([_clock(hour, 0) for hour in _display_order(hours, 0, 23)])


def _name_span(values: list[int], names: tuple[str, ...], low: int, high: int, every_label: str) -> str:
    if values == list(range(low, high + 1)):
        return every_label
    span = _range_span(values, low, high)
    if span is None:
        return _join([names[value] for value in values])
    ordered = _expand_span(span, low, high)
    start, end = span
    if len(ordered) == 2:
        return f"{names[ordered[0]]} and {names[ordered[1]]}"
    return f"{names[start]} through {names[end]}"


def _display_order(values: list[int], low: int, high: int) -> list[int]:
    span = _range_span(values, low, high)
    if span is None:
        return values
    return _expand_span(span, low, high)


def _range_span(values: list[int], low: int, high: int) -> tuple[int, int] | None:
    """Return the inclusive ends of one contiguous arc, or None.

    The end is less than the start when the arc wraps, as in hours 22 through 2.
    """
    if len(values) < 2 or values == list(range(low, high + 1)):
        return None
    span = high - low + 1
    pairs = list(zip(values, values[1:])) + [(values[-1], values[0] + span)]
    gaps = [right - left for left, right in pairs]
    if sum(gap == 1 for gap in gaps) != len(values) - 1:
        return None
    outside = [(left, right) for left, right in pairs if right - left != 1]
    if len(outside) != 1:
        return None
    left, right = outside[0]
    if left == values[-1]:
        return values[0], values[-1]
    start = right if right <= high else right - span
    return start, left


def _expand_span(span: tuple[int, int], low: int, high: int) -> list[int]:
    start, end = span
    if start <= end:
        return list(range(start, end + 1))
    return list(range(start, high + 1)) + list(range(low, end + 1))


def _arithmetic(values: list[int]) -> tuple[int, int, int] | None:
    if len(values) < 2:
        return None
    step = values[1] - values[0]
    if step < 1:
        return None
    if values != list(range(values[0], values[-1] + 1, step)):
        return None
    return values[0], values[-1], step


def _full_field_step(values: list[int], low: int, high: int) -> int | None:
    progression = _arithmetic(values)
    if progression is None:
        return None
    start, end, step = progression
    if start == low and end == low + step * ((high - low) // step) and step > 1:
        return step
    return None


def _clock(hour: int, minute: int) -> str:
    suffix = "AM" if hour < 12 else "PM"
    hour12 = hour % 12 or 12
    return f"{hour12}:{minute:02d} {suffix}"


def _ordinal(number: int) -> str:
    if 10 <= number % 100 <= 20:
        suffix = "th"
    else:
        suffix = {1: "st", 2: "nd", 3: "rd"}.get(number % 10, "th")
    return f"{number}{suffix}"


def _join(items: list[str]) -> str:
    if len(items) == 1:
        return items[0]
    if len(items) == 2:
        return f"{items[0]} and {items[1]}"
    return ", ".join(items[:-1]) + ", and " + items[-1]
