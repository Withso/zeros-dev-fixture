"""Tests for the r9-cron scheduler.

Run from the repository root:

    python3 tools/r9-cron/test_cron.py
"""

from __future__ import annotations

import json
import subprocess
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

sys.path.insert(0, str(Path(__file__).resolve().parent))

from cron import (
    CronError,
    diff_runs,
    explain,
    next_runs,
    occurs_at,
    parse_cron,
    runs_between,
    validate_crontab,
)

NY = "America/New_York"

# (expression, timezone, start, expected)
# start and expected are naive wall times, or (wall, fold) during a repeated hour.
CASES = [
    (
        "* * * * *",
        NY,
        "2026-03-15T10:30:00",
        [
            "2026-03-15T10:31:00",
            "2026-03-15T10:32:00",
            "2026-03-15T10:33:00",
        ],
    ),
    (
        "0 * * * *",
        NY,
        "2026-03-15T10:30:00",
        ["2026-03-15T11:00:00", "2026-03-15T12:00:00", "2026-03-15T13:00:00"],
    ),
    (
        "30 * * * *",
        NY,
        "2026-03-15T10:30:00",
        ["2026-03-15T11:30:00", "2026-03-15T12:30:00"],
    ),
    (
        "45 10 * * *",
        NY,
        "2026-03-15T10:30:00",
        ["2026-03-15T10:45:00"],
    ),
    (
        "15 10 * * *",
        NY,
        "2026-03-15T10:30:00",
        ["2026-03-16T10:15:00"],
    ),
    (
        "0 0 * * *",
        NY,
        "2026-03-15T10:30:00",
        ["2026-03-16T00:00:00", "2026-03-17T00:00:00"],
    ),
    (
        "0 12 * * *",
        "UTC",
        "2026-03-15T10:30:00",
        ["2026-03-15T12:00:00", "2026-03-16T12:00:00"],
    ),
    (
        "0 9 * * 1-5",
        NY,
        "2026-03-15T10:30:00",
        ["2026-03-16T09:00:00", "2026-03-17T09:00:00", "2026-03-18T09:00:00"],
    ),
    (
        "*/15 9-17 * * MON-FRI",
        NY,
        "2026-03-15T10:30:00",
        [
            "2026-03-16T09:00:00",
            "2026-03-16T09:15:00",
            "2026-03-16T09:30:00",
            "2026-03-16T09:45:00",
        ],
    ),
    (
        "0 0 1 * *",
        NY,
        "2026-03-15T10:30:00",
        ["2026-04-01T00:00:00", "2026-05-01T00:00:00"],
    ),
    (
        "0 0 15 * *",
        NY,
        "2026-03-15T10:30:00",
        ["2026-04-15T00:00:00"],
    ),
    (
        "0 0 1 1 *",
        NY,
        "2026-03-15T10:30:00",
        ["2027-01-01T00:00:00"],
    ),
    (
        "0 0 * * 0",
        NY,
        "2026-03-15T10:30:00",
        ["2026-03-22T00:00:00"],
    ),
    (
        "0 0 * * 7",
        NY,
        "2026-03-15T10:30:00",
        ["2026-03-22T00:00:00"],
    ),
    (
        "30 4 1,15 * 5",
        NY,
        "2026-03-15T10:30:00",
        ["2026-03-20T04:30:00", "2026-03-27T04:30:00", "2026-04-01T04:30:00"],
    ),
    (
        "0 0 31 * *",
        NY,
        "2026-03-15T10:30:00",
        ["2026-03-31T00:00:00", "2026-05-31T00:00:00", "2026-07-31T00:00:00"],
    ),
    (
        "0 0 29 2 *",
        NY,
        "2026-03-15T10:30:00",
        ["2028-02-29T00:00:00", "2032-02-29T00:00:00"],
    ),
    (
        "0 */2 * * *",
        NY,
        "2026-03-15T10:30:00",
        ["2026-03-15T12:00:00", "2026-03-15T14:00:00", "2026-03-15T16:00:00"],
    ),
    (
        "5-50/15 * * * *",
        NY,
        "2026-03-15T10:30:00",
        ["2026-03-15T10:35:00", "2026-03-15T10:50:00", "2026-03-15T11:05:00"],
    ),
    (
        "0 9-17/2 * * 1-5",
        NY,
        "2026-03-15T10:30:00",
        ["2026-03-16T09:00:00", "2026-03-16T11:00:00", "2026-03-16T13:00:00"],
    ),
    (
        "0 0 1 JAN,JUN,DEC *",
        NY,
        "2026-03-15T10:30:00",
        ["2026-06-01T00:00:00", "2026-12-01T00:00:00", "2027-01-01T00:00:00"],
    ),
    (
        "0 0 * * mon-fri",
        NY,
        "2026-03-15T10:30:00",
        ["2026-03-16T00:00:00", "2026-03-17T00:00:00", "2026-03-18T00:00:00"],
    ),
    (
        "@hourly",
        NY,
        "2026-03-15T10:30:00",
        ["2026-03-15T11:00:00", "2026-03-15T12:00:00"],
    ),
    (
        "@daily",
        NY,
        "2026-03-15T10:30:00",
        ["2026-03-16T00:00:00", "2026-03-17T00:00:00"],
    ),
    (
        "@weekly",
        NY,
        "2026-03-15T10:30:00",
        ["2026-03-22T00:00:00", "2026-03-29T00:00:00"],
    ),
    (
        "@monthly",
        NY,
        "2026-03-15T10:30:00",
        ["2026-04-01T00:00:00", "2026-05-01T00:00:00"],
    ),
    (
        "@yearly",
        NY,
        "2026-03-15T10:30:00",
        ["2027-01-01T00:00:00"],
    ),
    (
        "15 9 * * *",
        "Asia/Kolkata",
        "2026-03-15T08:00:00",
        ["2026-03-15T09:15:00", "2026-03-16T09:15:00"],
    ),
    (
        "30 2 * * *",
        NY,
        "2026-03-08T01:15:00",
        ["2026-03-09T02:30:00", "2026-03-10T02:30:00"],
    ),
    (
        "30 1 * * *",
        NY,
        "2026-11-01T01:00:00",
        [
            "2026-11-01T01:30:00",
            ("2026-11-01T01:30:00", 1),
            "2026-11-02T01:30:00",
        ],
    ),
]


def wall(tz: str, text: str | tuple[str, int], fold: int = 0) -> datetime:
    """Build an aware datetime and reject wall times that do not exist."""
    if isinstance(text, tuple):
        text, fold = text
    base = datetime.fromisoformat(text)
    if base.tzinfo is not None:
        raise AssertionError(f"pass a naive wall time, got {text}")
    moment = base.replace(tzinfo=ZoneInfo(tz), fold=fold)
    back = moment.astimezone(timezone.utc).astimezone(moment.tzinfo)
    got = (back.year, back.month, back.day, back.hour, back.minute, back.fold)
    expected = (moment.year, moment.month, moment.day, moment.hour, moment.minute, fold)
    if got != expected:
        raise AssertionError(f"{text} fold={fold} does not exist in {tz}: {back.isoformat()}")
    return moment


def _utc_shift(moment: datetime, minutes: int) -> datetime:
    return (moment.astimezone(timezone.utc) + timedelta(minutes=minutes)).astimezone(moment.tzinfo)


def brute_runs(expression: str, start: datetime, tz: str, horizon: timedelta) -> list[datetime]:
    """Minute-by-minute reference. Steps in UTC so a repeated hour is visited twice."""
    zone = ZoneInfo(tz)
    schedule = parse_cron(expression)
    if start.tzinfo is None:
        start = start.replace(tzinfo=zone)
    else:
        start = start.astimezone(zone)
    floored = start.replace(second=0, microsecond=0)
    cursor = _utc_shift(floored, 1)
    end = _utc_shift(start, int(horizon.total_seconds() // 60))
    found: list[datetime] = []
    while cursor < end:
        local = cursor.astimezone(zone)
        if occurs_at(schedule, local):
            found.append(local)
        cursor = _utc_shift(cursor, 1)
    return found


class CronTests(unittest.TestCase):
    maxDiff = None

    def test_thirty_distinct_expressions(self) -> None:
        expressions = [case[0] for case in CASES]
        self.assertEqual(len(expressions), 30)
        self.assertEqual(len(set(expressions)), 30)
        for expression, tz, start_text, expected_text in CASES:
            with self.subTest(expression=expression, tz=tz):
                start = wall(tz, start_text)
                expected = [wall(tz, item) for item in expected_text]
                got = next_runs(expression, count=len(expected), tz=tz, start=start)
                self.assertEqual(
                    [item.isoformat(timespec="seconds") for item in got],
                    [item.isoformat(timespec="seconds") for item in expected],
                )
                self.assertEqual(
                    [item.timestamp() for item in got],
                    [item.timestamp() for item in expected],
                )
                self.assertGreater(got[0].timestamp(), start.timestamp())
                stamps = [item.timestamp() for item in got]
                self.assertEqual(stamps, sorted(set(stamps)))

    def test_parse_fields_names_steps_and_stars(self) -> None:
        schedule = parse_cron("*/15 0,12 1,15 JAN MON")
        self.assertEqual(schedule.minutes, frozenset({0, 15, 30, 45}))
        self.assertEqual(schedule.hours, frozenset({0, 12}))
        self.assertEqual(schedule.days_of_month, frozenset({1, 15}))
        self.assertEqual(schedule.months, frozenset({1}))
        self.assertEqual(schedule.days_of_week, frozenset({1}))
        self.assertFalse(schedule.dom_star)
        self.assertFalse(schedule.dow_star)
        self.assertEqual(parse_cron("0 0 1 JAN-DEC/3 *").months, frozenset({1, 4, 7, 10}))
        self.assertTrue(parse_cron("* * * * *").dom_star)
        self.assertTrue(parse_cron("* * * * *").dow_star)
        self.assertFalse(parse_cron("* * */1 * *").dom_star)
        self.assertEqual(parse_cron("0 0 * * 0,7").days_of_week, frozenset({0}))
        self.assertEqual(parse_cron("0 0 * * 5-7").days_of_week, frozenset({5, 6, 0}))

    def test_dom_and_dow_use_or_when_both_are_restricted(self) -> None:
        # 1-31 is every calendar day but not "*", so Sunday still matches.
        tz = NY
        start = wall(tz, "2026-03-14T23:00:00")
        got = next_runs("0 0 1-31 * 1", count=2, tz=tz, start=start)
        self.assertEqual(
            [item.isoformat(timespec="seconds") for item in got],
            ["2026-03-15T00:00:00-04:00", "2026-03-16T00:00:00-04:00"],
        )

    def test_start_on_a_run_is_exclusive(self) -> None:
        tz = NY
        start = wall(tz, "2026-03-15T12:00:00")
        got = next_runs("0 12 * * *", count=1, tz=tz, start=start)
        self.assertEqual(got[0].isoformat(timespec="seconds"), "2026-03-16T12:00:00-04:00")

    def test_naive_start_uses_schedule_timezone(self) -> None:
        got = next_runs(
            "0 15 * * *",
            count=1,
            tz="Asia/Tokyo",
            start=datetime(2026, 3, 15, 10, 30),
        )
        self.assertEqual(got[0].isoformat(timespec="seconds"), "2026-03-15T15:00:00+09:00")

    def test_aware_start_is_an_absolute_instant(self) -> None:
        start = datetime(2026, 3, 15, 15, 0, tzinfo=timezone.utc)
        got = next_runs("0 12 * * *", count=1, tz=NY, start=start)
        self.assertEqual(got[0].isoformat(timespec="seconds"), "2026-03-15T12:00:00-04:00")

    def test_aliases_match_expanded_expressions(self) -> None:
        start = wall(NY, "2026-03-15T10:30:00")
        pairs = {
            "@hourly": "0 * * * *",
            "@daily": "0 0 * * *",
            "@midnight": "0 0 * * *",
            "@weekly": "0 0 * * 0",
            "@monthly": "0 0 1 * *",
            "@yearly": "0 0 1 1 *",
            "@annually": "0 0 1 1 *",
        }
        for alias, expanded in pairs.items():
            with self.subTest(alias=alias):
                self.assertEqual(
                    next_runs(alias, count=3, tz=NY, start=start),
                    next_runs(expanded, count=3, tz=NY, start=start),
                )

    def test_comma_spaces_are_ignored(self) -> None:
        start = wall(NY, "2026-03-15T10:30:00")
        spaced = next_runs("30 4 1, 15 * FRI", count=3, tz=NY, start=start)
        tight = next_runs("30 4 1,15 * 5", count=3, tz=NY, start=start)
        self.assertEqual(spaced, tight)

    def test_sunday_seven_range_includes_friday_through_sunday(self) -> None:
        got = next_runs(
            "0 0 * * 5-7",
            count=3,
            tz=NY,
            start=wall(NY, "2026-03-15T10:30:00"),
        )
        self.assertEqual(
            [item.isoformat(timespec="seconds") for item in got],
            [
                "2026-03-20T00:00:00-04:00",
                "2026-03-21T00:00:00-04:00",
                "2026-03-22T00:00:00-04:00",
            ],
        )

    def test_chatham_keeps_45_minute_offset(self) -> None:
        tz = "Pacific/Chatham"
        start = wall(tz, "2026-06-15T08:00:00")
        got = next_runs("30 8 * * *", count=1, tz=tz, start=start)
        self.assertEqual(got[0].isoformat(timespec="seconds"), "2026-06-15T08:30:00+12:45")
        self.assertEqual(got[0].utcoffset(), start.utcoffset())

    def test_spring_forward_skips_missing_hour(self) -> None:
        start = datetime.fromisoformat("2026-03-08T01:58:00-05:00")
        got = next_runs("* * * * *", count=4, tz=NY, start=start)
        self.assertEqual(
            [item.isoformat(timespec="seconds") for item in got],
            [
                "2026-03-08T01:59:00-05:00",
                "2026-03-08T03:00:00-04:00",
                "2026-03-08T03:01:00-04:00",
                "2026-03-08T03:02:00-04:00",
            ],
        )
        skipped = next_runs("0 2 * * *", count=1, tz=NY, start=wall(NY, "2026-03-08T01:00:00"))
        self.assertEqual(skipped[0].isoformat(timespec="seconds"), "2026-03-09T02:00:00-04:00")
        kept = next_runs("0 3 * * *", count=1, tz=NY, start=wall(NY, "2026-03-08T01:00:00"))
        self.assertEqual(kept[0].isoformat(timespec="seconds"), "2026-03-08T03:00:00-04:00")

    def test_fall_back_repeats_the_hour(self) -> None:
        start = datetime.fromisoformat("2026-11-01T01:58:00-04:00")
        got = next_runs("* * * * *", count=4, tz=NY, start=start)
        self.assertEqual(
            [item.isoformat(timespec="seconds") for item in got],
            [
                "2026-11-01T01:59:00-04:00",
                "2026-11-01T01:00:00-05:00",
                "2026-11-01T01:01:00-05:00",
                "2026-11-01T01:02:00-05:00",
            ],
        )
        after_first = datetime.fromisoformat("2026-11-01T01:45:00-04:00")
        repeated = next_runs("30 1 * * *", count=2, tz=NY, start=after_first)
        self.assertEqual(
            [item.isoformat(timespec="seconds") for item in repeated],
            ["2026-11-01T01:30:00-05:00", "2026-11-02T01:30:00-05:00"],
        )
        inside = wall(NY, ("2026-11-01T01:15:00", 1))
        later = next_runs("30 1 * * *", count=1, tz=NY, start=inside)
        self.assertEqual(later[0].isoformat(timespec="seconds"), "2026-11-01T01:30:00-05:00")

    def test_sydney_and_lord_howe_transitions(self) -> None:
        sydney = "Australia/Sydney"
        fall = next_runs(
            "30 2 * * *",
            count=2,
            tz=sydney,
            start=wall(sydney, "2026-04-05T01:00:00"),
        )
        self.assertEqual(
            [item.isoformat(timespec="seconds") for item in fall],
            ["2026-04-05T02:30:00+11:00", "2026-04-05T02:30:00+10:00"],
        )
        spring = next_runs(
            "30 2 * * *",
            count=1,
            tz=sydney,
            start=wall(sydney, "2026-10-04T01:00:00"),
        )
        self.assertEqual(spring[0].isoformat(timespec="seconds"), "2026-10-05T02:30:00+11:00")

        howe = "Australia/Lord_Howe"
        short = next_runs(
            "45 1 * * *",
            count=2,
            tz=howe,
            start=wall(howe, "2026-04-05T01:00:00"),
        )
        self.assertEqual(
            [item.isoformat(timespec="seconds") for item in short],
            ["2026-04-05T01:45:00+11:00", "2026-04-05T01:45:00+10:30"],
        )

    def test_matches_minute_walk_across_dst_and_odd_offsets(self) -> None:
        windows = [
            (NY, "2026-03-08T00:30:00", 6),
            (NY, "2026-11-01T00:30:00", 6),
            ("Australia/Sydney", "2026-04-05T01:00:00", 6),
            ("Australia/Sydney", "2026-10-04T00:30:00", 6),
            ("Australia/Lord_Howe", "2026-04-05T01:00:00", 4),
            ("Australia/Lord_Howe", "2026-10-04T01:00:00", 4),
            ("Asia/Kolkata", "2026-03-15T09:00:00", 6),
            ("UTC", "2026-03-15T00:00:00", 6),
            ("Pacific/Chatham", "2026-06-15T08:00:00", 3),
        ]
        expressions = [
            "* * * * *",
            "0 * * * *",
            "30 1 * * *",
            "0,30 2 * * *",
            "15 1-3 * * *",
            "0 0 * * *",
            "*/10 0-4 * * *",
            "45 1 * * *",
        ]
        for tz, start_text, hours in windows:
            start = wall(tz, start_text)
            horizon = timedelta(hours=hours)
            for expression in expressions:
                with self.subTest(expression=expression, tz=tz, start=start_text):
                    expected = brute_runs(expression, start, tz, horizon)
                    got = next_runs(expression, count=len(expected) or 1, tz=tz, start=start)
                    if not expected:
                        horizon_end = _utc_shift(start, hours * 60)
                        self.assertGreater(got[0].timestamp(), horizon_end.timestamp())
                        continue
                    self.assertEqual(
                        [item.isoformat(timespec="seconds") for item in got],
                        [item.isoformat(timespec="seconds") for item in expected],
                    )

    def test_invalid_expressions_timezones_and_counts(self) -> None:
        invalid = [
            "",
            "   ",
            "* * *",
            "* * * * * *",
            "60 * * * *",
            "0 24 * * *",
            "0 0 0 * *",
            "0 0 32 * *",
            "0 0 * 0 *",
            "0 0 * 13 *",
            "0 0 * * 8",
            "*/0 * * * *",
            "1-10/0 * * * *",
            "5-1 * * * *",
            "@reboot",
            "@whenever",
            "0 0 * * SUNDAY",
            "0 0 * FOO *",
            "not a cron",
            "0 0 * * FRI-MON",
        ]
        for expression in invalid:
            with self.subTest(expression=expression):
                with self.assertRaises(CronError):
                    parse_cron(expression)
        with self.assertRaises(CronError):
            next_runs("0 0 * * *", count=0, tz="UTC")
        with self.assertRaises(CronError):
            next_runs("0 0 * * *", count=1, tz="Not/AZone", start=datetime(2026, 1, 1))
        with self.assertRaises(CronError):
            next_runs(
                "0 0 31 2 *",
                count=1,
                tz="UTC",
                start=datetime(2026, 1, 1, tzinfo=timezone.utc),
            )

    def test_explain_describes_expressions_in_english(self) -> None:
        cases = [
            ("* * * * *", "Every minute."),
            ("0 * * * *", "Every hour."),
            ("*/15 * * * *", "Every 15 minutes."),
            ("0 */2 * * *", "Every 2 hours."),
            ("0 */12 * * *", "Every 12 hours."),
            ("0 0 * * *", "At 00:00 every day."),
            ("30 4 * * *", "At 04:30 every day."),
            ("30 * * * *", "At minute 30 of every hour."),
            ("30 0,12 * * *", "At 00:30 and 12:30 every day."),
            ("5-50/15 * * * *", "At minutes 5, 20, 35, and 50 of every hour."),
            ("*/15 9 * * *", "At 09:00, 09:15, 09:30, and 09:45 every day."),
            ("0 9 * * 1-5", "At 09:00 on Monday through Friday."),
            ("0 9 * * MON-FRI", "At 09:00 on Monday through Friday."),
            ("0 9 * * mon-fri", "At 09:00 on Monday through Friday."),
            (
                "*/15 9-17 * * MON-FRI",
                "At minutes 0, 15, 30, and 45 of each hour from 09:00 through 17:00 "
                "on Monday through Friday.",
            ),
            (
                "0 9-17/2 * * 1-5",
                "At minute 0 of every 2 hours from 09:00 through 17:00 "
                "on Monday through Friday.",
            ),
            (
                "* 9-17 * * 1-5",
                "Every minute of each hour from 09:00 through 17:00 on Monday through Friday.",
            ),
            ("0 0 1 * *", "At 00:00 on the 1st of every month."),
            ("0 0 11 * *", "At 00:00 on the 11th of every month."),
            ("0 0 12 * *", "At 00:00 on the 12th of every month."),
            ("0 0 13 * *", "At 00:00 on the 13th of every month."),
            ("0 0 21 * *", "At 00:00 on the 21st of every month."),
            ("0 0 22 * *", "At 00:00 on the 22nd of every month."),
            ("0 0 23 * *", "At 00:00 on the 23rd of every month."),
            ("0 0 1-15 * *", "At 00:00 on the 1st through the 15th of every month."),
            (
                "0 0 1 JAN,JUN,DEC *",
                "At 00:00 on the 1st of January, June, and December.",
            ),
            ("0 0 29 2 *", "At 00:00 on the 29th of February."),
            ("0 0 31 * *", "At 00:00 on the 31st of every month."),
            ("0 0 * * 0", "At 00:00 on Sunday."),
            ("0 0 * * 7", "At 00:00 on Sunday."),
            ("0 0 * * 5-7", "At 00:00 on Friday through Sunday."),
            ("0 0 * * 1,3,5", "At 00:00 on Monday, Wednesday, and Friday."),
            (
                "0 0 * JAN,JUN,DEC *",
                "At 00:00 every day in January, June, and December.",
            ),
            (
                "30 4 1,15 * 5",
                "At 04:30 on the 1st and the 15th of every month, or on Friday.",
            ),
            (
                "30 4 1,15 JAN 5",
                "At 04:30 on the 1st and the 15th of January, or on Friday.",
            ),
            (
                "0 0 15 * 0",
                "At 00:00 on the 15th of every month, or on Sunday.",
            ),
            (
                "0 0 1-31 * 1",
                "At 00:00 on every day of the month, or on Monday.",
            ),
            ("@hourly", "@hourly: Every hour."),
            ("@daily", "@daily: At 00:00 every day."),
            ("@midnight", "@midnight: At 00:00 every day."),
            ("@weekly", "@weekly: At 00:00 on Sunday."),
            ("@monthly", "@monthly: At 00:00 on the 1st of every month."),
            ("@yearly", "@yearly: At 00:00 on the 1st of January."),
            ("@annually", "@annually: At 00:00 on the 1st of January."),
        ]
        self.assertGreaterEqual(len(cases), 30)
        for expression, sentence in cases:
            with self.subTest(expression=expression):
                self.assertEqual(explain(expression), sentence)

    def test_alias_explanation_matches_its_expansion(self) -> None:
        pairs = {
            "@hourly": "0 * * * *",
            "@daily": "0 0 * * *",
            "@midnight": "0 0 * * *",
            "@weekly": "0 0 * * 0",
            "@monthly": "0 0 1 * *",
            "@yearly": "0 0 1 1 *",
            "@annually": "0 0 1 1 *",
        }
        for alias, expanded in pairs.items():
            with self.subTest(alias=alias):
                prefix, separator, sentence = explain(alias).partition(": ")
                self.assertEqual(prefix, alias)
                self.assertEqual(separator, ": ")
                self.assertEqual(sentence, explain(expanded))

    def test_explain_rejects_invalid_expressions(self) -> None:
        for expression in ("", "@reboot", "60 * * * *", "not a cron"):
            with self.subTest(expression=expression):
                with self.assertRaises(CronError):
                    explain(expression)

    def test_explain_cli(self) -> None:
        script = Path(__file__).resolve().parent / "cron.py"
        ok = subprocess.run(
            [sys.executable, str(script), "explain", "0", "9", "*", "*", "1-5"],
            check=False,
            capture_output=True,
            text=True,
        )
        self.assertEqual(ok.returncode, 0, ok.stderr)
        self.assertEqual(ok.stdout.strip(), "At 09:00 on Monday through Friday.")

        named = subprocess.run(
            [sys.executable, str(script), "explain", "30 4 1,15 * FRI"],
            check=False,
            capture_output=True,
            text=True,
        )
        self.assertEqual(named.returncode, 0, named.stderr)
        self.assertEqual(
            named.stdout.strip(),
            "At 04:30 on the 1st and the 15th of every month, or on Friday.",
        )

        bad = subprocess.run(
            [sys.executable, str(script), "explain", "@reboot"],
            check=False,
            capture_output=True,
            text=True,
        )
        self.assertEqual(bad.returncode, 2)
        self.assertIn("error:", bad.stderr)

    def test_validate_accepts_a_user_crontab(self) -> None:
        source = """\
# nightly jobs
SHELL=/bin/sh
PATH = /usr/bin:/bin

MAILTO=
MAILTO=ops@example.com

0 2 * * * /usr/bin/backup --full
0 0 * * MON /usr/bin/weekly
@daily /usr/bin/report
@reboot /usr/local/bin/start-agent
@Reboot /usr/local/bin/start-agent
"""
        self.assertEqual(validate_crontab(source), [])

    def test_validate_reports_errors_with_line_numbers(self) -> None:
        source = """\
# header

0 2 * * * /usr/bin/backup
60 1 * * * /bin/bad-minute
0 9 * * *
@reboot
not a job
@hourly /bin/ok

7 * * * echo hi
@nope /bin/true
BAD-NAME=x
"""
        problems = validate_crontab(source)
        self.assertEqual(
            [(item.line, item.message) for item in problems],
            [
                (4, "minute value 60 is outside 0-59"),
                (5, "missing command"),
                (6, "missing command"),
                (
                    7,
                    "expected 5 fields (minute hour day-of-month month day-of-week), "
                    "got 3 in 'not a job'",
                ),
                (10, "invalid day-of-week value 'ECHO'"),
                (11, "unknown alias '@nope'"),
                (12, "invalid environment variable name 'BAD-NAME'"),
            ],
        )
        self.assertEqual(
            [str(item) for item in problems],
            [f"line {line}: {message}" for line, message in (
                (4, "minute value 60 is outside 0-59"),
                (5, "missing command"),
                (6, "missing command"),
                (
                    7,
                    "expected 5 fields (minute hour day-of-month month day-of-week), "
                    "got 3 in 'not a job'",
                ),
                (10, "invalid day-of-week value 'ECHO'"),
                (11, "unknown alias '@nope'"),
                (12, "invalid environment variable name 'BAD-NAME'"),
            )],
        )

    def test_validate_cli_reports_line_numbers(self) -> None:
        script = Path(__file__).resolve().parent / "cron.py"
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "crontab"
            path.write_text(
                "0 0 * * * /bin/ok\n70 * * * * /bin/bad\n@daily\n",
                encoding="utf-8",
            )
            bad = subprocess.run(
                [sys.executable, str(script), "validate", str(path)],
                check=False,
                capture_output=True,
                text=True,
            )
            self.assertEqual(bad.returncode, 1, bad.stderr)
            self.assertEqual(
                bad.stdout,
                "line 2: minute value 70 is outside 0-59\nline 3: missing command\n",
            )
            self.assertEqual(bad.stderr, "")

            path.write_text("# ok\n\n@hourly /bin/true\n", encoding="utf-8")
            good = subprocess.run(
                [sys.executable, str(script), "validate", str(path)],
                check=False,
                capture_output=True,
                text=True,
            )
            self.assertEqual(good.returncode, 0, good.stderr)
            self.assertEqual(good.stdout, "")

        missing = subprocess.run(
            [sys.executable, str(script), "validate", "no-such-crontab"],
            check=False,
            capture_output=True,
            text=True,
        )
        self.assertEqual(missing.returncode, 2)
        self.assertIn("error: cannot read", missing.stderr)

        stdin = subprocess.run(
            [sys.executable, str(script), "validate", "-"],
            check=False,
            capture_output=True,
            text=True,
            input="0 0 * * *\n",
        )
        self.assertEqual(stdin.returncode, 1)
        self.assertEqual(stdin.stdout, "line 1: missing command\n")

    def test_diff_lists_runs_unique_to_each_expression(self) -> None:
        start = datetime(2026, 3, 14, tzinfo=timezone.utc)
        end = datetime(2026, 3, 21, tzinfo=timezone.utc)
        result = diff_runs("0 9 * * 1-5", "0 9 * * *", start=start, end=end, tz="UTC")
        self.assertEqual(result.only_left, ())
        self.assertEqual(
            [item.isoformat(timespec="seconds") for item in result.only_right],
            ["2026-03-14T09:00:00+00:00", "2026-03-15T09:00:00+00:00"],
        )

        hours = diff_runs(
            "0 * * * *",
            "0 */2 * * *",
            start=datetime(2026, 3, 15, 10, tzinfo=timezone.utc),
            end=datetime(2026, 3, 15, 14, tzinfo=timezone.utc),
            tz="UTC",
        )
        self.assertEqual(
            [item.isoformat(timespec="seconds") for item in hours.only_left],
            ["2026-03-15T11:00:00+00:00", "2026-03-15T13:00:00+00:00"],
        )
        self.assertEqual(hours.only_right, ())

    def test_diff_range_includes_start_and_excludes_end(self) -> None:
        included = diff_runs(
            "0 0 * * *",
            "0 0 * * 1",
            start=datetime(2026, 3, 16, tzinfo=timezone.utc),
            end=datetime(2026, 3, 17, tzinfo=timezone.utc),
            tz="UTC",
        )
        self.assertEqual(included.only_left, ())
        self.assertEqual(included.only_right, ())

        excluded = diff_runs(
            "0 0 * * *",
            "0 0 * * 1",
            start=datetime(2026, 3, 15, tzinfo=timezone.utc),
            end=datetime(2026, 3, 16, tzinfo=timezone.utc),
            tz="UTC",
        )
        self.assertEqual(
            [item.isoformat(timespec="seconds") for item in excluded.only_left],
            ["2026-03-15T00:00:00+00:00"],
        )
        self.assertEqual(excluded.only_right, ())

    def test_diff_keeps_both_instants_of_a_repeated_hour(self) -> None:
        result = diff_runs(
            "30 1 * * *",
            "30 2 * * *",
            start=datetime(2026, 11, 1, tzinfo=ZoneInfo(NY)),
            end=datetime(2026, 11, 2, tzinfo=ZoneInfo(NY)),
            tz=NY,
        )
        self.assertEqual(
            [item.isoformat(timespec="seconds") for item in result.only_left],
            ["2026-11-01T01:30:00-04:00", "2026-11-01T01:30:00-05:00"],
        )
        self.assertEqual(
            [item.isoformat(timespec="seconds") for item in result.only_right],
            ["2026-11-01T02:30:00-05:00"],
        )

    def test_diff_rejects_bad_ranges_and_expressions(self) -> None:
        start = datetime(2026, 1, 1, tzinfo=timezone.utc)
        with self.assertRaises(CronError):
            diff_runs("@daily", "@hourly", start=start, end=start, tz="UTC")
        with self.assertRaises(CronError):
            diff_runs(
                "@daily",
                "@hourly",
                start=start,
                end=start + timedelta(days=366, seconds=1),
                tz="UTC",
            )
        with self.assertRaises(CronError):
            diff_runs("nope", "@daily", start=start, end=start + timedelta(days=1), tz="UTC")
        same = diff_runs(
            "@daily",
            "0 0 * * *",
            start=start,
            end=start + timedelta(days=3),
            tz="UTC",
        )
        self.assertEqual(same.only_left, ())
        self.assertEqual(same.only_right, ())

    def test_diff_cli_prints_unique_runs(self) -> None:
        script = Path(__file__).resolve().parent / "cron.py"
        different = subprocess.run(
            [
                sys.executable,
                str(script),
                "diff",
                "0 * * * *",
                "0 */2 * * *",
                "--from",
                "2026-03-15T10:00:00",
                "--to",
                "2026-03-15T14:00:00",
                "--tz",
                "UTC",
            ],
            check=False,
            capture_output=True,
            text=True,
        )
        self.assertEqual(different.returncode, 1, different.stderr)
        self.assertEqual(
            different.stdout,
            "\n".join(
                [
                    "only left:",
                    "2026-03-15T11:00:00+00:00",
                    "2026-03-15T13:00:00+00:00",
                    "only right:",
                    "",
                ]
            ),
        )

        same = subprocess.run(
            [
                sys.executable,
                str(script),
                "diff",
                "@daily",
                "@midnight",
                "--from",
                "2026-03-15T00:00:00Z",
                "--to",
                "2026-03-17T00:00:00Z",
            ],
            check=False,
            capture_output=True,
            text=True,
        )
        self.assertEqual(same.returncode, 0, same.stderr)
        self.assertEqual(same.stdout, "only left:\nonly right:\n")

    def test_runs_between_lists_the_range_and_honors_limit(self) -> None:
        start = datetime(2026, 3, 15, tzinfo=timezone.utc)
        end = datetime(2026, 3, 18, tzinfo=timezone.utc)
        runs = runs_between("0 0 * * *", start=start, end=end, tz="UTC")
        self.assertEqual(
            [item.isoformat(timespec="seconds") for item in runs],
            [
                "2026-03-15T00:00:00+00:00",
                "2026-03-16T00:00:00+00:00",
                "2026-03-17T00:00:00+00:00",
            ],
        )
        limited = runs_between("0 0 * * *", start=start, end=end, tz="UTC", limit=2)
        self.assertEqual(
            [item.isoformat(timespec="seconds") for item in limited],
            ["2026-03-15T00:00:00+00:00", "2026-03-16T00:00:00+00:00"],
        )
        repeated = runs_between(
            "30 1 * * *",
            start=datetime(2026, 11, 1, tzinfo=ZoneInfo(NY)),
            end=datetime(2026, 11, 2, tzinfo=ZoneInfo(NY)),
            tz=NY,
        )
        self.assertEqual(
            [item.isoformat(timespec="seconds") for item in repeated],
            ["2026-11-01T01:30:00-04:00", "2026-11-01T01:30:00-05:00"],
        )
        self.assertEqual(
            runs_between(
                "0 0 31 2 *",
                start=datetime(2026, 3, 1, tzinfo=timezone.utc),
                end=datetime(2026, 4, 1, tzinfo=timezone.utc),
                tz="UTC",
            ),
            [],
        )
        with self.assertRaises(CronError):
            runs_between("@daily", start=start, end=start, tz="UTC")
        with self.assertRaises(CronError):
            runs_between("@daily", start=start, end=end, tz="UTC", limit=0)

    def test_next_json_and_between_cli(self) -> None:
        script = Path(__file__).resolve().parent / "cron.py"
        as_json = subprocess.run(
            [
                sys.executable,
                str(script),
                "next",
                "--json",
                "0",
                "12",
                "*",
                "*",
                "*",
                "-n",
                "2",
                "--tz",
                "UTC",
                "--from",
                "2026-03-15T10:30:00",
            ],
            check=False,
            capture_output=True,
            text=True,
        )
        self.assertEqual(as_json.returncode, 0, as_json.stderr)
        self.assertEqual(
            json.loads(as_json.stdout),
            ["2026-03-15T12:00:00+00:00", "2026-03-16T12:00:00+00:00"],
        )
        self.assertEqual(
            as_json.stdout,
            '["2026-03-15T12:00:00+00:00", "2026-03-16T12:00:00+00:00"]\n',
        )

        plain = subprocess.run(
            [
                sys.executable,
                str(script),
                "next",
                "0 12 * * *",
                "-n",
                "2",
                "--tz",
                "UTC",
                "--from",
                "2026-03-15T10:30:00",
            ],
            check=False,
            capture_output=True,
            text=True,
        )
        self.assertEqual(plain.returncode, 0, plain.stderr)
        self.assertEqual(
            plain.stdout,
            "2026-03-15T12:00:00+00:00\n2026-03-16T12:00:00+00:00\n",
        )

        between = subprocess.run(
            [
                sys.executable,
                str(script),
                "between",
                "0 0 * * *",
                "--from",
                "2026-03-15T00:00:00",
                "--to",
                "2026-03-18T00:00:00",
                "--limit",
                "2",
                "--tz",
                "UTC",
            ],
            check=False,
            capture_output=True,
            text=True,
        )
        self.assertEqual(between.returncode, 0, between.stderr)
        self.assertEqual(
            between.stdout,
            "2026-03-15T00:00:00+00:00\n2026-03-16T00:00:00+00:00\n",
        )

        capped = subprocess.run(
            [
                sys.executable,
                str(script),
                "between",
                "@hourly",
                "--from",
                "2026-03-15T10:00:00",
                "--to",
                "2026-03-15T14:00:00",
            ],
            check=False,
            capture_output=True,
            text=True,
        )
        self.assertEqual(capped.returncode, 0, capped.stderr)
        self.assertEqual(
            capped.stdout.splitlines(),
            [
                "2026-03-15T10:00:00+00:00",
                "2026-03-15T11:00:00+00:00",
                "2026-03-15T12:00:00+00:00",
                "2026-03-15T13:00:00+00:00",
            ],
        )

    def test_cli_prints_runs_and_rejects_bad_input(self) -> None:
        script = Path(__file__).resolve().parent / "cron.py"
        ok = subprocess.run(
            [
                sys.executable,
                str(script),
                "0",
                "12",
                "*",
                "*",
                "*",
                "-n",
                "2",
                "--tz",
                "UTC",
                "--from",
                "2026-03-15T10:30:00",
            ],
            check=False,
            capture_output=True,
            text=True,
        )
        self.assertEqual(ok.returncode, 0, ok.stderr)
        self.assertEqual(
            ok.stdout.splitlines(),
            ["2026-03-15T12:00:00+00:00", "2026-03-16T12:00:00+00:00"],
        )

        zoned = subprocess.run(
            [
                sys.executable,
                str(script),
                "--tz",
                "America/New_York",
                "--from",
                "2026-03-15T15:00:00Z",
                "-n",
                "1",
                "0 12 * * *",
            ],
            check=False,
            capture_output=True,
            text=True,
        )
        self.assertEqual(zoned.returncode, 0, zoned.stderr)
        self.assertEqual(zoned.stdout.strip(), "2026-03-15T12:00:00-04:00")

        tokyo = subprocess.run(
            [
                sys.executable,
                str(script),
                "--tz",
                "Asia/Tokyo",
                "--from",
                "2026-03-15T10:30:00",
                "-n",
                "1",
                "0 15 * * *",
            ],
            check=False,
            capture_output=True,
            text=True,
        )
        self.assertEqual(tokyo.returncode, 0, tokyo.stderr)
        self.assertEqual(tokyo.stdout.strip(), "2026-03-15T15:00:00+09:00")

        bad = subprocess.run(
            [sys.executable, str(script), "61 * * * *", "-n", "1"],
            check=False,
            capture_output=True,
            text=True,
        )
        self.assertEqual(bad.returncode, 2)
        self.assertIn("error:", bad.stderr)

        missing_zone = subprocess.run(
            [sys.executable, str(script), "--tz", "Mars/Olympus", "@daily"],
            check=False,
            capture_output=True,
            text=True,
        )
        self.assertEqual(missing_zone.returncode, 2)
        self.assertIn("unknown timezone", missing_zone.stderr)


if __name__ == "__main__":
    unittest.main()
