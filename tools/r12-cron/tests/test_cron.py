"""Tests for r12-cron. The parametrized schedule cases are 30 distinct expressions."""

from __future__ import annotations

import json
import subprocess
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from r12_cron import (  # noqa: E402
    CronError,
    common_runs,
    count_runs,
    explain,
    format_duration,
    is_run,
    next_runs,
    normalize,
    parse,
    previous_runs,
    run_gaps,
    runs_between,
    runs_in_month,
    runs_without,
    same_schedule,
    schedule_text,
    time_since,
    time_until,
    validate_text,
)


def _case(name, expression, tz, start, expected):
    return {
        "name": name,
        "expression": expression,
        "tz": tz,
        "start": start,
        "expected": expected,
    }


# Each case asks for the first five runs strictly after `start`.
CASES = [
    _case(
        "every_minute",
        "* * * * *",
        "UTC",
        "2026-01-01T00:00:00",
        [
            "2026-01-01T00:01:00+00:00",
            "2026-01-01T00:02:00+00:00",
            "2026-01-01T00:03:00+00:00",
            "2026-01-01T00:04:00+00:00",
            "2026-01-01T00:05:00+00:00",
        ],
    ),
    _case(
        "hourly_alias",
        "@hourly",
        "UTC",
        "2026-01-01T00:00:00",
        [
            "2026-01-01T01:00:00+00:00",
            "2026-01-01T02:00:00+00:00",
            "2026-01-01T03:00:00+00:00",
            "2026-01-01T04:00:00+00:00",
            "2026-01-01T05:00:00+00:00",
        ],
    ),
    _case(
        "daily_alias",
        "@daily",
        "UTC",
        "2026-01-01T00:00:00",
        [
            "2026-01-02T00:00:00+00:00",
            "2026-01-03T00:00:00+00:00",
            "2026-01-04T00:00:00+00:00",
            "2026-01-05T00:00:00+00:00",
            "2026-01-06T00:00:00+00:00",
        ],
    ),
    _case(
        "weekly_sunday",
        "0 0 * * 0",
        "UTC",
        "2026-01-01T00:00:00",
        [
            "2026-01-04T00:00:00+00:00",
            "2026-01-11T00:00:00+00:00",
            "2026-01-18T00:00:00+00:00",
            "2026-01-25T00:00:00+00:00",
            "2026-02-01T00:00:00+00:00",
        ],
    ),
    _case(
        "sunday_as_seven",
        "0 0 * * 7",
        "UTC",
        "2026-01-01T00:00:00",
        [
            "2026-01-04T00:00:00+00:00",
            "2026-01-11T00:00:00+00:00",
            "2026-01-18T00:00:00+00:00",
            "2026-01-25T00:00:00+00:00",
            "2026-02-01T00:00:00+00:00",
        ],
    ),
    _case(
        "monthly_first",
        "0 0 1 * *",
        "UTC",
        "2026-01-01T00:00:00",
        [
            "2026-02-01T00:00:00+00:00",
            "2026-03-01T00:00:00+00:00",
            "2026-04-01T00:00:00+00:00",
            "2026-05-01T00:00:00+00:00",
            "2026-06-01T00:00:00+00:00",
        ],
    ),
    _case(
        "yearly_alias",
        "@yearly",
        "UTC",
        "2026-01-01T00:00:00",
        [
            "2027-01-01T00:00:00+00:00",
            "2028-01-01T00:00:00+00:00",
            "2029-01-01T00:00:00+00:00",
            "2030-01-01T00:00:00+00:00",
            "2031-01-01T00:00:00+00:00",
        ],
    ),
    _case(
        "first_and_fifteenth",
        "30 4 1,15 * *",
        "UTC",
        "2026-01-01T00:00:00",
        [
            "2026-01-01T04:30:00+00:00",
            "2026-01-15T04:30:00+00:00",
            "2026-02-01T04:30:00+00:00",
            "2026-02-15T04:30:00+00:00",
            "2026-03-01T04:30:00+00:00",
        ],
    ),
    _case(
        "dom_or_dow",
        "30 4 1,15 * 5",
        "UTC",
        "2026-01-01T00:00:00",
        [
            "2026-01-01T04:30:00+00:00",
            "2026-01-02T04:30:00+00:00",
            "2026-01-09T04:30:00+00:00",
            "2026-01-15T04:30:00+00:00",
            "2026-01-16T04:30:00+00:00",
        ],
    ),
    _case(
        "every_fifteen_minutes",
        "*/15 * * * *",
        "UTC",
        "2026-01-01T00:00:00",
        [
            "2026-01-01T00:15:00+00:00",
            "2026-01-01T00:30:00+00:00",
            "2026-01-01T00:45:00+00:00",
            "2026-01-01T01:00:00+00:00",
            "2026-01-01T01:15:00+00:00",
        ],
    ),
    _case(
        "business_hours",
        "0 9-17 * * 1-5",
        "UTC",
        "2026-01-01T00:00:00",
        [
            "2026-01-01T09:00:00+00:00",
            "2026-01-01T10:00:00+00:00",
            "2026-01-01T11:00:00+00:00",
            "2026-01-01T12:00:00+00:00",
            "2026-01-01T13:00:00+00:00",
        ],
    ),
    _case(
        "weekday_midnights",
        "0 0 * * MON-FRI",
        "UTC",
        "2026-01-01T00:00:00",
        [
            "2026-01-02T00:00:00+00:00",
            "2026-01-05T00:00:00+00:00",
            "2026-01-06T00:00:00+00:00",
            "2026-01-07T00:00:00+00:00",
            "2026-01-08T00:00:00+00:00",
        ],
    ),
    _case(
        "minute_list",
        "15,45 0 * * *",
        "UTC",
        "2026-01-01T00:00:00",
        [
            "2026-01-01T00:15:00+00:00",
            "2026-01-01T00:45:00+00:00",
            "2026-01-02T00:15:00+00:00",
            "2026-01-02T00:45:00+00:00",
            "2026-01-03T00:15:00+00:00",
        ],
    ),
    _case(
        "leap_day",
        "0 0 29 2 *",
        "UTC",
        "2026-01-01T00:00:00",
        [
            "2028-02-29T00:00:00+00:00",
            "2032-02-29T00:00:00+00:00",
            "2036-02-29T00:00:00+00:00",
            "2040-02-29T00:00:00+00:00",
            "2044-02-29T00:00:00+00:00",
        ],
    ),
    _case(
        "monday_noon",
        "0 12 * * MON",
        "UTC",
        "2026-01-01T00:00:00",
        [
            "2026-01-05T12:00:00+00:00",
            "2026-01-12T12:00:00+00:00",
            "2026-01-19T12:00:00+00:00",
            "2026-01-26T12:00:00+00:00",
            "2026-02-02T12:00:00+00:00",
        ],
    ),
    _case(
        "thirty_first",
        "0 0 31 * *",
        "UTC",
        "2026-01-01T00:00:00",
        [
            "2026-01-31T00:00:00+00:00",
            "2026-03-31T00:00:00+00:00",
            "2026-05-31T00:00:00+00:00",
            "2026-07-31T00:00:00+00:00",
            "2026-08-31T00:00:00+00:00",
        ],
    ),
    _case(
        "january_and_july",
        "0 0 1 JAN,JUL *",
        "UTC",
        "2026-01-01T00:00:00",
        [
            "2026-07-01T00:00:00+00:00",
            "2027-01-01T00:00:00+00:00",
            "2027-07-01T00:00:00+00:00",
            "2028-01-01T00:00:00+00:00",
            "2028-07-01T00:00:00+00:00",
        ],
    ),
    _case(
        "every_six_hours",
        "0 */6 * * *",
        "UTC",
        "2026-01-01T00:00:00",
        [
            "2026-01-01T06:00:00+00:00",
            "2026-01-01T12:00:00+00:00",
            "2026-01-01T18:00:00+00:00",
            "2026-01-02T00:00:00+00:00",
            "2026-01-02T06:00:00+00:00",
        ],
    ),
    _case(
        "minute_range_step",
        "0-30/10 8 * * *",
        "UTC",
        "2026-01-01T00:00:00",
        [
            "2026-01-01T08:00:00+00:00",
            "2026-01-01T08:10:00+00:00",
            "2026-01-01T08:20:00+00:00",
            "2026-01-01T08:30:00+00:00",
            "2026-01-02T08:00:00+00:00",
        ],
    ),
    _case(
        "new_years_eve",
        "59 23 31 12 *",
        "UTC",
        "2026-01-01T00:00:00",
        [
            "2026-12-31T23:59:00+00:00",
            "2027-12-31T23:59:00+00:00",
            "2028-12-31T23:59:00+00:00",
            "2029-12-31T23:59:00+00:00",
            "2030-12-31T23:59:00+00:00",
        ],
    ),
    _case(
        "wrapped_hours",
        "0 22-2 * * *",
        "UTC",
        "2026-01-01T00:00:00",
        [
            "2026-01-01T01:00:00+00:00",
            "2026-01-01T02:00:00+00:00",
            "2026-01-01T22:00:00+00:00",
            "2026-01-01T23:00:00+00:00",
            "2026-01-02T00:00:00+00:00",
        ],
    ),
    _case(
        "wrapped_weekend",
        "0 0 * * FRI-MON",
        "UTC",
        "2026-01-01T00:00:00",
        [
            "2026-01-02T00:00:00+00:00",
            "2026-01-03T00:00:00+00:00",
            "2026-01-04T00:00:00+00:00",
            "2026-01-05T00:00:00+00:00",
            "2026-01-09T00:00:00+00:00",
        ],
    ),
    _case(
        "june_fifteenth",
        "0 12 15 JUN *",
        "UTC",
        "2026-01-01T00:00:00",
        [
            "2026-06-15T12:00:00+00:00",
            "2027-06-15T12:00:00+00:00",
            "2028-06-15T12:00:00+00:00",
            "2029-06-15T12:00:00+00:00",
            "2030-06-15T12:00:00+00:00",
        ],
    ),
    _case(
        "new_year_first_hour",
        "*/20 0 1 1 *",
        "UTC",
        "2026-01-01T00:00:00",
        [
            "2026-01-01T00:20:00+00:00",
            "2026-01-01T00:40:00+00:00",
            "2027-01-01T00:00:00+00:00",
            "2027-01-01T00:20:00+00:00",
            "2027-01-01T00:40:00+00:00",
        ],
    ),
    _case(
        "tokyo_weekday_evening",
        "0 22 * * 1-5",
        "Asia/Tokyo",
        "2026-01-01T00:00:00",
        [
            "2026-01-01T22:00:00+09:00",
            "2026-01-02T22:00:00+09:00",
            "2026-01-05T22:00:00+09:00",
            "2026-01-06T22:00:00+09:00",
            "2026-01-07T22:00:00+09:00",
        ],
    ),
    _case(
        "new_york_spring_gap",
        "30 2 * * *",
        "America/New_York",
        "2026-03-07T00:00:00",
        [
            "2026-03-07T02:30:00-05:00",
            "2026-03-09T02:30:00-04:00",
            "2026-03-10T02:30:00-04:00",
            "2026-03-11T02:30:00-04:00",
            "2026-03-12T02:30:00-04:00",
        ],
    ),
    _case(
        "new_york_fall_repeat",
        "30 1 * * *",
        "America/New_York",
        "2026-10-31T12:00:00",
        [
            "2026-11-01T01:30:00-04:00",
            "2026-11-01T01:30:00-05:00",
            "2026-11-02T01:30:00-05:00",
            "2026-11-03T01:30:00-05:00",
            "2026-11-04T01:30:00-05:00",
        ],
    ),
    _case(
        "london_spring_gap",
        "45 1 * * *",
        "Europe/London",
        "2026-03-28T00:00:00",
        [
            "2026-03-28T01:45:00+00:00",
            "2026-03-30T01:45:00+01:00",
            "2026-03-31T01:45:00+01:00",
            "2026-04-01T01:45:00+01:00",
            "2026-04-02T01:45:00+01:00",
        ],
    ),
    _case(
        "los_angeles_weekday_morning",
        "0 9 * * 1-5",
        "America/Los_Angeles",
        "2026-12-07T00:00:00",
        [
            "2026-12-07T09:00:00-08:00",
            "2026-12-08T09:00:00-08:00",
            "2026-12-09T09:00:00-08:00",
            "2026-12-10T09:00:00-08:00",
            "2026-12-11T09:00:00-08:00",
        ],
    ),
    _case(
        "auckland_new_year",
        "0 0 1 1 *",
        "Pacific/Auckland",
        "2026-01-01T00:00:00",
        [
            "2027-01-01T00:00:00+13:00",
            "2028-01-01T00:00:00+13:00",
            "2029-01-01T00:00:00+13:00",
            "2030-01-01T00:00:00+13:00",
            "2031-01-01T00:00:00+13:00",
        ],
    ),
]


def _stamp(moment: datetime) -> str:
    return moment.isoformat(timespec="seconds")


class ExpressionTests(unittest.TestCase):
    def test_thirty_distinct_expressions(self):
        self.assertEqual(len(CASES), 30)
        expressions = [case["expression"] for case in CASES]
        self.assertEqual(len(set(expressions)), 30)
        names = [case["name"] for case in CASES]
        self.assertEqual(len(set(names)), 30)

    def test_next_runs_for_each_expression(self):
        for case in CASES:
            with self.subTest(case=case["name"]):
                runs = next_runs(
                    case["expression"],
                    5,
                    tz=case["tz"],
                    start=datetime.fromisoformat(case["start"]),
                )
                self.assertEqual([_stamp(run) for run in runs], case["expected"])
                self.assertTrue(all(run.tzinfo is not None for run in runs))
                utcs = [run.astimezone(timezone.utc) for run in runs]
                self.assertEqual(utcs, sorted(utcs))


class ScheduleSemanticsTests(unittest.TestCase):
    def test_inclusive_keeps_exact_start(self):
        start = datetime(2026, 1, 1, tzinfo=timezone.utc)
        runs = next_runs("@daily", 3, tz="UTC", start=start, inclusive=True)
        self.assertEqual(
            [_stamp(run) for run in runs],
            [
                "2026-01-01T00:00:00+00:00",
                "2026-01-02T00:00:00+00:00",
                "2026-01-03T00:00:00+00:00",
            ],
        )

    def test_inclusive_does_not_rewind_to_earlier_second(self):
        start = datetime(2026, 1, 1, 0, 0, 30, tzinfo=timezone.utc)
        runs = next_runs("* * * * *", 1, tz="UTC", start=start, inclusive=True)
        self.assertEqual(_stamp(runs[0]), "2026-01-01T00:01:00+00:00")

    def test_dom_step_is_restricted_and_ored_with_dow(self):
        # `*/1` is every day of the month, but it is not `*`, so the weekday
        # field is OR-ed with it and the schedule runs every day.
        start = datetime(2026, 1, 1, tzinfo=timezone.utc)
        runs = next_runs("0 0 */1 * MON", 4, tz="UTC", start=start)
        self.assertEqual(
            [run.date().isoformat() for run in runs],
            ["2026-01-02", "2026-01-03", "2026-01-04", "2026-01-05"],
        )

    def test_question_mark_dow_is_unrestricted(self):
        start = datetime(2026, 1, 1, tzinfo=timezone.utc)
        runs = next_runs("0 0 15 * ?", 4, tz="UTC", start=start)
        self.assertEqual(
            [run.date().isoformat() for run in runs],
            ["2026-01-15", "2026-02-15", "2026-03-15", "2026-04-15"],
        )

    def test_wrapped_months(self):
        start = datetime(2026, 1, 1, tzinfo=timezone.utc)
        runs = next_runs("0 0 1 NOV-FEB *", 5, tz="UTC", start=start)
        self.assertEqual(
            [run.date().isoformat() for run in runs],
            ["2026-02-01", "2026-11-01", "2026-12-01", "2027-01-01", "2027-02-01"],
        )

    def test_leap_day_skips_non_leap_century(self):
        start = datetime(2096, 1, 1, tzinfo=timezone.utc)
        runs = next_runs("0 0 29 FEB *", 3, tz="UTC", start=start)
        self.assertEqual(
            [run.date().isoformat() for run in runs],
            ["2096-02-29", "2104-02-29", "2108-02-29"],
        )

    def test_aliases_match_their_expansions(self):
        start = datetime(2026, 3, 1, 12, 30, tzinfo=timezone.utc)
        pairs = (
            ("@hourly", "0 * * * *"),
            ("@daily", "0 0 * * *"),
            ("@midnight", "0 0 * * *"),
            ("@weekly", "0 0 * * 0"),
            ("@monthly", "0 0 1 * *"),
            ("@yearly", "0 0 1 1 *"),
            ("@annually", "0 0 1 1 *"),
        )
        for alias, canonical in pairs:
            with self.subTest(alias=alias):
                self.assertEqual(
                    next_runs(alias, 4, tz="UTC", start=start),
                    next_runs(canonical, 4, tz="UTC", start=start),
                )

    def test_aware_start_converts_into_schedule_zone(self):
        start = datetime.fromisoformat("2026-06-15T04:00:00+00:00")
        exclusive = next_runs("0 0 * * *", 1, tz="America/New_York", start=start)
        inclusive = next_runs("0 0 * * *", 1, tz="America/New_York", start=start, inclusive=True)
        self.assertEqual(_stamp(exclusive[0]), "2026-06-16T00:00:00-04:00")
        self.assertEqual(_stamp(inclusive[0]), "2026-06-15T00:00:00-04:00")

    def test_spring_forward_skips_missing_minutes(self):
        start = datetime.fromisoformat("2026-03-08T01:59:00-05:00")
        runs = next_runs("* * * * *", 3, tz="America/New_York", start=start, inclusive=True)
        self.assertEqual(
            [_stamp(run) for run in runs],
            [
                "2026-03-08T01:59:00-05:00",
                "2026-03-08T03:00:00-04:00",
                "2026-03-08T03:01:00-04:00",
            ],
        )

    def test_fall_back_repeats_the_hour_in_order(self):
        start = datetime.fromisoformat("2026-11-01T01:00:00-04:00")
        runs = next_runs("* * * * *", 62, tz="America/New_York", start=start, inclusive=True)
        self.assertEqual(_stamp(runs[0]), "2026-11-01T01:00:00-04:00")
        self.assertEqual(_stamp(runs[59]), "2026-11-01T01:59:00-04:00")
        self.assertEqual(_stamp(runs[60]), "2026-11-01T01:00:00-05:00")
        self.assertEqual(_stamp(runs[61]), "2026-11-01T01:01:00-05:00")

    def test_second_fold_is_the_next_run_after_the_first(self):
        start = datetime.fromisoformat("2026-11-01T01:30:00-04:00")
        runs = next_runs("30 1 * * *", 2, tz="America/New_York", start=start)
        self.assertEqual(
            [_stamp(run) for run in runs],
            ["2026-11-01T01:30:00-05:00", "2026-11-02T01:30:00-05:00"],
        )

    def test_sunday_name_matches_numeric_sunday(self):
        start = datetime(2026, 1, 1, tzinfo=timezone.utc)
        self.assertEqual(
            next_runs("0 4 * * SUN", 3, tz="UTC", start=start),
            next_runs("0 4 * * 0", 3, tz="UTC", start=start),
        )

    def test_whitespace_between_fields_is_ignored(self):
        start = datetime(2026, 1, 1, tzinfo=timezone.utc)
        self.assertEqual(
            next_runs("0   0  * * *", 2, tz="UTC", start=start),
            next_runs("@daily", 2, tz="UTC", start=start),
        )


class ErrorTests(unittest.TestCase):
    def test_invalid_expressions(self):
        samples = [
            "",
            "   ",
            "* * *",
            "0 0 * * * *",
            "60 0 * * *",
            "0 24 * * *",
            "0 0 0 * *",
            "0 0 32 * *",
            "0 0 * 0 *",
            "0 0 * 13 *",
            "0 0 * * 8",
            "0 0 * * fred",
            "*/0 * * * *",
            "1-2-3 * * * *",
            "1, * * * *",
            "@reboot",
            "not a cron",
        ]
        for expression in samples:
            with self.subTest(expression=expression):
                with self.assertRaises(CronError):
                    parse(expression)

    def test_impossible_day_never_runs(self):
        start = datetime(2026, 1, 1, tzinfo=timezone.utc)
        with self.assertRaises(CronError):
            next_runs("0 0 31 2 *", 1, tz="UTC", start=start)

    def test_unknown_timezone(self):
        with self.assertRaises(CronError):
            next_runs("@daily", 1, tz="Not/AZone", start=datetime(2026, 1, 1))

    def test_count_must_be_positive(self):
        with self.assertRaises(CronError):
            next_runs("@daily", 0, tz="UTC", start=datetime(2026, 1, 1, tzinfo=timezone.utc))

    def test_zero_through_seven_is_every_weekday(self):
        schedule = parse("0 0 * * 0-7")
        self.assertEqual(schedule.days_of_week, frozenset(range(7)))


class CliTests(unittest.TestCase):
    def _run(self, *args: str) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            [sys.executable, "-m", "r12_cron", *args],
            cwd=ROOT,
            capture_output=True,
            text=True,
            check=False,
        )

    def test_cli_prints_iso_times(self):
        result = self._run(
            "@daily",
            "-n",
            "2",
            "--tz",
            "UTC",
            "--from",
            "2026-05-01T00:00:00Z",
            "--inclusive",
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(
            result.stdout.splitlines(),
            ["2026-05-01T00:00:00+00:00", "2026-05-02T00:00:00+00:00"],
        )

    def test_cli_reports_bad_expression(self):
        result = self._run("not-a-cron", "--tz", "UTC")
        self.assertEqual(result.returncode, 2)
        self.assertIn("expected 5 fields", result.stderr)
        self.assertEqual(result.stdout, "")

    def test_cli_reports_unknown_timezone(self):
        result = self._run("@hourly", "--tz", "Mars/Olympus")
        self.assertEqual(result.returncode, 2)
        self.assertIn("unknown timezone", result.stderr)

    def test_cli_count_flag(self):
        result = self._run(
            "0 * * * *",
            "--count",
            "3",
            "--tz",
            "UTC",
            "--from",
            "2026-01-01T00:00:00",
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(
            result.stdout.splitlines(),
            [
                "2026-01-01T01:00:00+00:00",
                "2026-01-01T02:00:00+00:00",
                "2026-01-01T03:00:00+00:00",
            ],
        )

    def test_cli_count_flag_json(self):
        result = self._run(
            "@hourly",
            "--count",
            "2",
            "--tz",
            "UTC",
            "--from",
            "2026-01-01T00:00:00",
            "--json",
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        payload = json.loads(result.stdout)
        self.assertEqual(
            payload["runs"],
            ["2026-01-01T01:00:00+00:00", "2026-01-01T02:00:00+00:00"],
        )
        self.assertEqual(len(payload["runs"]), 2)

    def test_cli_explain(self):
        result = self._run("explain", "0 9 * * 1-5")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout, "At 9:00 AM on Monday through Friday.\n")

    def test_cli_explain_shortcut_aliases(self):
        expected = {
            "@yearly": "Every year at 12:00 AM on January 1.",
            "@monthly": "Every month at 12:00 AM on the 1st.",
            "@weekly": "Every week at 12:00 AM on Sunday.",
            "@daily": "Every day at 12:00 AM.",
            "@hourly": "Every hour at minute 0.",
        }
        for expression, sentence in expected.items():
            with self.subTest(expression=expression):
                result = self._run("explain", expression)
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertEqual(result.stdout, sentence + "\n")

    def test_cli_explain_alias_json(self):
        result = self._run("explain", "@weekly", "--json")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(
            json.loads(result.stdout),
            {
                "expression": "@weekly",
                "description": "Every week at 12:00 AM on Sunday.",
            },
        )

    def test_cli_explain_rejects_bad_expression(self):
        result = self._run("explain", "@reboot")
        self.assertEqual(result.returncode, 2)
        self.assertIn("no calendar schedule", result.stderr)
        self.assertEqual(result.stdout, "")

    def test_cli_validate_reports_each_invalid_expression(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "crons.txt"
            path.write_text(INVALID_LIST, encoding="utf-8")
            result = self._run("validate", str(path))
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertEqual(result.stderr, "")
        self.assertEqual(result.stdout.splitlines(), [issue.format() for issue in validate_text(INVALID_LIST)])

    def test_cli_validate_accepts_a_clean_file(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "crons.txt"
            path.write_text("# ok\n\n@daily\n0 0 L * *\n", encoding="utf-8")
            result = self._run("validate", str(path))
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout, "")
        self.assertEqual(result.stderr, "")

    def test_cli_validate_missing_file(self):
        result = self._run("validate", "no-such-cron-list.txt")
        self.assertEqual(result.returncode, 2)
        self.assertIn("cannot read", result.stderr)
        self.assertEqual(result.stdout, "")

    def test_cli_next_json(self):
        result = self._run(
            "@daily",
            "-n",
            "2",
            "--tz",
            "UTC",
            "--from",
            "2026-05-01T00:00:00Z",
            "--inclusive",
            "--json",
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stderr, "")
        self.assertEqual(
            json.loads(result.stdout),
            {
                "expression": "@daily",
                "timezone": "UTC",
                "runs": ["2026-05-01T00:00:00+00:00", "2026-05-02T00:00:00+00:00"],
            },
        )

    def test_cli_next_json_error(self):
        result = self._run("not-a-cron", "--json", "--tz", "UTC")
        self.assertEqual(result.returncode, 2)
        self.assertEqual(result.stderr, "")
        payload = json.loads(result.stdout)
        self.assertEqual(payload["expression"], "not-a-cron")
        self.assertEqual(payload["timezone"], "UTC")
        self.assertEqual(payload["error"]["field"], "expression")
        self.assertIn("expected 5 fields", payload["error"]["reason"])

    def test_cli_next_json_unknown_timezone(self):
        result = self._run("@hourly", "--json", "--tz", "Mars/Olympus")
        self.assertEqual(result.returncode, 2)
        self.assertEqual(result.stderr, "")
        payload = json.loads(result.stdout)
        self.assertEqual(payload["error"]["field"], "timezone")
        self.assertEqual(payload["error"]["reason"], "unknown timezone: Mars/Olympus")

    def test_cli_explain_json(self):
        result = self._run("explain", "0 9 * * 1-5", "--json")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(
            json.loads(result.stdout),
            {
                "expression": "0 9 * * 1-5",
                "description": "At 9:00 AM on Monday through Friday.",
            },
        )

    def test_cli_explain_json_error(self):
        result = self._run("explain", "@reboot", "--json")
        self.assertEqual(result.returncode, 2)
        self.assertEqual(result.stderr, "")
        payload = json.loads(result.stdout)
        self.assertEqual(payload["expression"], "@reboot")
        self.assertEqual(payload["error"]["field"], "expression")
        self.assertEqual(payload["error"]["reason"], "@reboot has no calendar schedule")

    def test_cli_validate_json(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "crons.txt"
            path.write_text(INVALID_LIST, encoding="utf-8")
            result = self._run("validate", str(path), "--json")
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertEqual(result.stderr, "")
        payload = json.loads(result.stdout)
        self.assertFalse(payload["ok"])
        self.assertEqual(
            payload["errors"],
            [
                {
                    "line": issue.line,
                    "expression": issue.expression,
                    "field": issue.field,
                    "reason": issue.reason,
                }
                for issue in validate_text(INVALID_LIST)
            ],
        )

    def test_cli_validate_json_when_clean(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "crons.txt"
            path.write_text("# ok\n\n@daily\n0 0 L * *\n", encoding="utf-8")
            result = self._run("validate", "--json", str(path))
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads(result.stdout), {"ok": True, "errors": []})

    def test_cli_validate_json_missing_file(self):
        result = self._run("validate", "--json", "no-such-cron-list.txt")
        self.assertEqual(result.returncode, 2)
        self.assertEqual(result.stderr, "")
        payload = json.loads(result.stdout)
        self.assertFalse(payload["ok"])
        self.assertIn("cannot read", payload["error"])


EXPLANATIONS = (
    ("* * * * *", "Every minute."),
    ("@hourly", "Every hour at minute 0."),
    ("0 * * * *", "Every hour."),
    ("@daily", "Every day at 12:00 AM."),
    ("@midnight", "Every day at 12:00 AM."),
    ("0 0 * * *", "At 12:00 AM."),
    ("@weekly", "Every week at 12:00 AM on Sunday."),
    ("0 0 * * 0", "At 12:00 AM on Sunday."),
    ("0 0 * * 7", "At 12:00 AM on Sunday."),
    ("0 0 * * SUN", "At 12:00 AM on Sunday."),
    ("@monthly", "Every month at 12:00 AM on the 1st."),
    ("@yearly", "Every year at 12:00 AM on January 1."),
    ("@annually", "Every year at 12:00 AM on January 1."),
    ("30 4 1,15 * *", "At 4:30 AM on the 1st and 15th of the month."),
    ("30 4 1,15 * 5", "At 4:30 AM on the 1st and 15th of the month, or on Friday."),
    ("*/15 * * * *", "Every 15 minutes."),
    ("0 9-17 * * 1-5", "Every hour from 9:00 AM through 5:00 PM on Monday through Friday."),
    ("0 0 * * MON-FRI", "At 12:00 AM on Monday through Friday."),
    ("15,45 0 * * *", "At 12:15 AM and 12:45 AM."),
    ("0 0 29 2 *", "At 12:00 AM on the 29th of February."),
    ("0 12 * * MON", "At 12:00 PM on Monday."),
    ("0 0 31 * *", "At 12:00 AM on the 31st of the month."),
    ("0 0 1 JAN,JUL *", "At 12:00 AM on the 1st of the month in January and July."),
    ("0 */6 * * *", "Every 6 hours."),
    ("0-30/10 8 * * *", "At 8:00 AM, 8:10 AM, 8:20 AM, and 8:30 AM."),
    ("59 23 31 12 *", "At 11:59 PM on the 31st of December."),
    ("0 22-2 * * *", "Every hour from 10:00 PM through 2:00 AM."),
    ("0 0 * * FRI-MON", "At 12:00 AM on Friday through Monday."),
    ("0 12 15 JUN *", "At 12:00 PM on the 15th of June."),
    ("*/20 0 1 1 *", "At 12:00 AM, 12:20 AM, and 12:40 AM on the 1st of January."),
    ("0 22 * * 1-5", "At 10:00 PM on Monday through Friday."),
    ("30 2 * * *", "At 2:30 AM."),
    ("45 1 * * *", "At 1:45 AM."),
    ("0 9 * * 1-5", "At 9:00 AM on Monday through Friday."),
    ("0 0 */1 * MON", "At 12:00 AM on every day of the month, or on Monday."),
    ("0 0 15 * ?", "At 12:00 AM on the 15th of the month."),
    ("0 0 * * 0-7", "At 12:00 AM on every day of the week."),
    ("0 0 * 2 *", "At 12:00 AM in February."),
    ("0 0 1 NOV-FEB *", "At 12:00 AM on the 1st of the month in November through February."),
    ("30 9-17 * * 1-5", "At minute 30 of every hour from 9:00 AM through 5:00 PM on Monday through Friday."),
    ("15,45 * * * *", "At minutes 15 and 45 of every hour."),
    ("0 0,12 * * *", "Every 12 hours."),
    ("0 0-23/2 * * *", "Every 2 hours."),
    ("30 */6 * * *", "At minute 30 of every 6 hours."),
    ("1-59/2 * * * *", "Every 2 minutes from minute 1 through 59 of every hour."),
    ("* * * * 1-5", "Every minute on Monday through Friday."),
    ("0 */6 * * 1", "Every 6 hours on Monday."),
    ("0 22-2 * * 1-5", "Every hour from 10:00 PM through 2:00 AM on Monday through Friday."),
    ("30 4 1,15 1 5", "At 4:30 AM on the 1st and 15th of January, or on Friday in January."),
    ("0 0 * * SAT,SUN", "At 12:00 AM on Saturday and Sunday."),
)


class ExplainTests(unittest.TestCase):
    def test_explanations(self):
        self.assertGreaterEqual(len(EXPLANATIONS), 30)
        for expression, expected in EXPLANATIONS:
            with self.subTest(expression=expression):
                self.assertEqual(explain(expression), expected)

    def test_ordinals(self):
        labels = {
            1: "1st",
            2: "2nd",
            3: "3rd",
            4: "4th",
            11: "11th",
            12: "12th",
            13: "13th",
            21: "21st",
            22: "22nd",
            23: "23rd",
        }
        for day, label in labels.items():
            with self.subTest(day=day):
                self.assertEqual(
                    explain(f"0 0 {day} * *"),
                    f"At 12:00 AM on the {label} of the month.",
                )

    def test_shortcut_aliases_have_their_own_description(self):
        expected = {
            "@yearly": "Every year at 12:00 AM on January 1.",
            "@annually": "Every year at 12:00 AM on January 1.",
            "@monthly": "Every month at 12:00 AM on the 1st.",
            "@weekly": "Every week at 12:00 AM on Sunday.",
            "@daily": "Every day at 12:00 AM.",
            "@midnight": "Every day at 12:00 AM.",
            "@hourly": "Every hour at minute 0.",
        }
        for expression, sentence in expected.items():
            with self.subTest(expression=expression):
                self.assertEqual(explain(expression), sentence)
                self.assertEqual(explain(expression.upper()), sentence)
        self.assertNotEqual(explain("@daily"), explain("0 0 * * *"))
        self.assertNotEqual(explain("@hourly"), explain("0 * * * *"))

    def test_aliases_and_spellings_share_a_description(self):
        pairs = (
            ("0 0 * * 7", "0 0 * * SUN"),
            ("0   0  * * sun", "0 0 * * 0"),
            ("0 0 15 * ?", "0 0 15 * *"),
        )
        for left, right in pairs:
            with self.subTest(left=left, right=right):
                self.assertEqual(explain(left), explain(right))

    def test_schedule_cases_explain_as_sentences(self):
        for case in CASES:
            with self.subTest(case=case["name"]):
                text = explain(case["expression"])
                self.assertTrue(text.endswith("."))
                self.assertTrue(text[0].isupper())
                self.assertNotIn("  ", text)

    def test_invalid_expression(self):
        for expression in ("", "   ", "@reboot", "not a cron", "0 0 *"):
            with self.subTest(expression=expression):
                with self.assertRaises(CronError):
                    explain(expression)


def _at_midnight(dates: list[str]) -> list[str]:
    return [f"{day}T00:00:00+00:00" for day in dates]


class ModifierTests(unittest.TestCase):
    def _runs(self, expression: str, start: str, count: int = 5) -> list[str]:
        runs = next_runs(expression, count, tz="UTC", start=datetime.fromisoformat(start))
        return [_stamp(run) for run in runs]

    def test_parsed_modifier_fields(self):
        schedule = parse("0 0 15W,L-2 * 5#3,FRIL")
        self.assertEqual(schedule.days_of_month, frozenset())
        self.assertEqual(schedule.dom_nearest_weekdays, frozenset({15}))
        self.assertEqual(schedule.dom_last_offsets, frozenset({2}))
        self.assertFalse(schedule.dom_last)
        self.assertEqual(schedule.dow_nth, frozenset({(5, 3)}))
        self.assertEqual(schedule.dow_last, frozenset({5}))
        self.assertFalse(schedule.dom_unrestricted)
        self.assertFalse(schedule.dow_unrestricted)

    def test_last_day_of_month(self):
        self.assertEqual(
            self._runs("0 0 L * *", "2026-01-01T00:00:00"),
            _at_midnight(["2026-01-31", "2026-02-28", "2026-03-31", "2026-04-30", "2026-05-31"]),
        )

    def test_last_day_of_february_includes_leap_day(self):
        self.assertEqual(
            self._runs("0 0 L 2 *", "2026-01-01T00:00:00"),
            _at_midnight(["2026-02-28", "2027-02-28", "2028-02-29", "2029-02-28", "2030-02-28"]),
        )

    def test_offset_from_last_day(self):
        self.assertEqual(
            self._runs("0 0 L-3 * *", "2026-01-01T00:00:00"),
            _at_midnight(["2026-01-28", "2026-02-25", "2026-03-28", "2026-04-27", "2026-05-28"]),
        )
        self.assertEqual(
            self._runs("0 0 L-2 2 *", "2026-01-01T00:00:00", 3),
            _at_midnight(["2026-02-26", "2027-02-26", "2028-02-27"]),
        )

    def test_last_weekday_of_month(self):
        self.assertEqual(
            self._runs("0 0 LW * *", "2026-01-01T00:00:00"),
            _at_midnight(["2026-01-30", "2026-02-27", "2026-03-31", "2026-04-30", "2026-05-29"]),
        )

    def test_nearest_weekday_stays_inside_the_month(self):
        self.assertEqual(
            self._runs("0 0 1W * *", "2026-01-01T00:00:00"),
            _at_midnight(["2026-02-02", "2026-03-02", "2026-04-01", "2026-05-01", "2026-06-01"]),
        )
        # August 1 2026 is Saturday, so 1W is Monday the 3rd, not the previous Friday.
        self.assertEqual(
            self._runs("0 0 1W 8 *", "2026-01-01T00:00:00", 3),
            _at_midnight(["2026-08-03", "2027-08-02", "2028-08-01"]),
        )
        self.assertEqual(
            self._runs("0 0 15W * *", "2026-01-01T00:00:00"),
            _at_midnight(["2026-01-15", "2026-02-16", "2026-03-16", "2026-04-15", "2026-05-15"]),
        )
        # May 31 2026 is Sunday, so the nearest weekday is Friday the 29th.
        self.assertEqual(
            self._runs("0 0 31W * *", "2026-01-01T00:00:00"),
            _at_midnight(["2026-01-30", "2026-03-31", "2026-05-29", "2026-07-31", "2026-08-31"]),
        )

    def test_missing_day_never_runs(self):
        with self.assertRaises(CronError):
            next_runs("0 0 31W 2 *", 1, tz="UTC", start=datetime(2026, 1, 1, tzinfo=timezone.utc))

    def test_nth_and_last_weekday(self):
        self.assertEqual(
            self._runs("0 12 * * 5#3", "2026-01-01T00:00:00"),
            [
                "2026-01-16T12:00:00+00:00",
                "2026-02-20T12:00:00+00:00",
                "2026-03-20T12:00:00+00:00",
                "2026-04-17T12:00:00+00:00",
                "2026-05-15T12:00:00+00:00",
            ],
        )
        self.assertEqual(
            self._runs("0 0 * * 5L", "2026-01-01T00:00:00"),
            _at_midnight(["2026-01-30", "2026-02-27", "2026-03-27", "2026-04-24", "2026-05-29"]),
        )
        self.assertEqual(
            self._runs("0 0 * * 5#5", "2026-01-01T00:00:00"),
            _at_midnight(["2026-01-30", "2026-05-29", "2026-07-31", "2026-10-30", "2027-01-29"]),
        )
        self.assertEqual(
            self._runs("0 12 * * MON#1", "2026-01-01T00:00:00"),
            [
                "2026-01-05T12:00:00+00:00",
                "2026-02-02T12:00:00+00:00",
                "2026-03-02T12:00:00+00:00",
                "2026-04-06T12:00:00+00:00",
                "2026-05-04T12:00:00+00:00",
            ],
        )

    def test_dom_or_dow_modifiers(self):
        self.assertEqual(
            self._runs("0 0 L * 5", "2026-01-01T00:00:00", 6),
            _at_midnight(["2026-01-02", "2026-01-09", "2026-01-16", "2026-01-23", "2026-01-30", "2026-01-31"]),
        )
        self.assertEqual(
            self._runs("0 0 15W * 5L", "2026-01-01T00:00:00"),
            _at_midnight(["2026-01-15", "2026-01-30", "2026-02-16", "2026-02-27", "2026-03-16"]),
        )

    def test_explicit_day_combined_with_last_day(self):
        self.assertEqual(
            self._runs("0 0 1,L * *", "2026-01-01T00:00:00"),
            _at_midnight(["2026-01-31", "2026-02-01", "2026-02-28", "2026-03-01", "2026-03-31"]),
        )

    def test_modifier_time_of_day(self):
        runs = next_runs("30 4 L * *", 1, tz="UTC", start=datetime(2026, 1, 1, tzinfo=timezone.utc))
        self.assertEqual(_stamp(runs[0]), "2026-01-31T04:30:00+00:00")

    def test_spellings_match(self):
        start = datetime(2026, 1, 1, tzinfo=timezone.utc)
        pairs = (
            ("0 0 l * *", "0 0 L * *"),
            ("0 0 lw * *", "0 0 LW * *"),
            ("0 12 * * fri#3", "0 12 * * 5#3"),
            ("0 0 * * friL", "0 0 * * 5L"),
            ("0 0 * * 7#1", "0 0 * * SUN#1"),
            ("0 0 * * L", "0 0 * * 6"),
            ("0 0 L * ?", "0 0 L * *"),
        )
        for left, right in pairs:
            with self.subTest(left=left, right=right):
                self.assertEqual(
                    next_runs(left, 4, tz="UTC", start=start),
                    next_runs(right, 4, tz="UTC", start=start),
                )
                self.assertEqual(explain(left), explain(right))

    def test_modifier_explanations(self):
        cases = {
            "0 0 L * *": "At 12:00 AM on the last day of the month.",
            "0 0 L 2 *": "At 12:00 AM on the last day of February.",
            "0 0 L JAN,MAR *": "At 12:00 AM on the last day of the month in January and March.",
            "0 0 L-1 * *": "At 12:00 AM on the day before the last day of the month.",
            "0 0 L-3 * *": "At 12:00 AM on the 3rd day before the last day of the month.",
            "0 0 L-2 2 *": "At 12:00 AM on the 2nd day before the last day of February.",
            "0 0 LW * *": "At 12:00 AM on the last weekday of the month.",
            "0 0 LW 5 *": "At 12:00 AM on the last weekday of May.",
            "0 0 15W * *": "At 12:00 AM on the nearest weekday to the 15th of the month.",
            "0 0 1W 8 *": "At 12:00 AM on the nearest weekday to the 1st of August.",
            "0 0 15W JAN,JUL *": "At 12:00 AM on the nearest weekday to the 15th of the month in January and July.",
            "0 0 1W,15W * *": (
                "At 12:00 AM on the nearest weekday to the 1st of the month "
                "and the nearest weekday to the 15th of the month."
            ),
            "0 0 1,L * *": "At 12:00 AM on the 1st of the month and the last day of the month.",
            "0 12 * * 5#3": "At 12:00 PM on the third Friday of the month.",
            "0 0 * * 5L": "At 12:00 AM on the last Friday of the month.",
            "0 0 * * MON#1": "At 12:00 AM on the first Monday of the month.",
            "0 0 * 2 5#3": "At 12:00 AM on the third Friday of February.",
            "0 0 * JAN,JUN 5L": "At 12:00 AM on the last Friday of the month in January and June.",
            "0 0 * * L": "At 12:00 AM on Saturday.",
            "0 0 L * 5": "At 12:00 AM on the last day of the month, or on Friday.",
            "0 0 15W * 5L": (
                "At 12:00 AM on the nearest weekday to the 15th of the month, "
                "or on the last Friday of the month."
            ),
            "0 0 * * 5L,1L": "At 12:00 AM on the last Monday of the month and the last Friday of the month.",
            "0 12 * * 5#1,1#1": (
                "At 12:00 PM on the first Monday of the month and the first Friday of the month."
            ),
        }
        for expression, expected in cases.items():
            with self.subTest(expression=expression):
                self.assertEqual(explain(expression), expected)

    def test_invalid_modifiers(self):
        samples = (
            "0 0 W * *",
            "0 0 0W * *",
            "0 0 32W * *",
            "0 0 L-0 * *",
            "0 0 L-31 * *",
            "0 0 L- * *",
            "0 0 15W-1 * *",
            "0 0 * * 5#6",
            "0 0 * * 5#0",
            "0 0 * * #3",
            "0 0 * * 5#",
            "0 0 * * 8L",
            "0 0 * * 5##1",
            "0 0 * * FRI#",
        )
        for expression in samples:
            with self.subTest(expression=expression):
                with self.assertRaises(CronError):
                    parse(expression)


INVALID_LIST = """\
# production schedules
@daily

0 9 * * 1-5
0 0 L * *
0 12 * * 5#3
60 0 * * *
0 24 * * *
0 0 32 * *
0 0 * 13 *
0 0 * * 8
0 0 L-31 * *
0 0 * * 5#6
*/0 * * * *
* * *
@reboot
"""


class ValidateTests(unittest.TestCase):
    def test_reports_field_and_reason_for_each_invalid_line(self):
        issues = validate_text(INVALID_LIST)
        self.assertEqual(
            [(issue.line, issue.field, issue.reason, issue.expression) for issue in issues],
            [
                (7, "minute", "value 60 is outside 0-59", "60 0 * * *"),
                (8, "hour", "value 24 is outside 0-23", "0 24 * * *"),
                (9, "day-of-month", "value 32 is outside 1-31", "0 0 32 * *"),
                (10, "month", "value 13 is outside 1-12", "0 0 * 13 *"),
                (11, "day-of-week", "value 8 is outside 0-7", "0 0 * * 8"),
                (12, "day-of-month", "last-day offset 31 is outside 1-30", "0 0 L-31 * *"),
                (13, "day-of-week", "weekday occurrence 6 is outside 1-5", "0 0 * * 5#6"),
                (14, "minute", "invalid step '0'", "*/0 * * * *"),
                (
                    15,
                    "expression",
                    "expected 5 fields (minute hour day-of-month month day-of-week), got 3",
                    "* * *",
                ),
                (16, "expression", "@reboot has no calendar schedule", "@reboot"),
            ],
        )

    def test_format_includes_line_expression_field_and_reason(self):
        issue = validate_text("60 0 * * *\n")[0]
        self.assertEqual(issue.format(), "1: 60 0 * * *: minute: value 60 is outside 0-59")

    def test_blank_lines_and_comments_are_not_errors(self):
        self.assertEqual(validate_text("# only a comment\n\n   \n@hourly\n"), [])

    def test_valid_modifiers_are_accepted(self):
        self.assertEqual(validate_text("0 0 LW * *\n0 12 * * FRI#3\n0 0 15W * 5L\n"), [])


class BetweenTests(unittest.TestCase):
    def test_includes_both_endpoints(self):
        runs, truncated = runs_between(
            "@hourly",
            datetime(2026, 1, 1, 1, 0, tzinfo=timezone.utc),
            datetime(2026, 1, 1, 3, 0, tzinfo=timezone.utc),
            tz="UTC",
        )
        self.assertFalse(truncated)
        self.assertEqual(
            [_stamp(run) for run in runs],
            [
                "2026-01-01T01:00:00+00:00",
                "2026-01-01T02:00:00+00:00",
                "2026-01-01T03:00:00+00:00",
            ],
        )

    def test_excludes_runs_outside_the_window(self):
        runs, truncated = runs_between(
            "@hourly",
            datetime(2026, 1, 1, 1, 30, tzinfo=timezone.utc),
            datetime(2026, 1, 1, 2, 30, tzinfo=timezone.utc),
            tz="UTC",
        )
        self.assertFalse(truncated)
        self.assertEqual([_stamp(run) for run in runs], ["2026-01-01T02:00:00+00:00"])

    def test_empty_window(self):
        runs, truncated = runs_between(
            "@daily",
            datetime(2026, 1, 1, 1, 0, tzinfo=timezone.utc),
            datetime(2026, 1, 1, 2, 0, tzinfo=timezone.utc),
            tz="UTC",
        )
        self.assertEqual(runs, [])
        self.assertFalse(truncated)

    def test_limit_stops_early(self):
        runs, truncated = runs_between(
            "* * * * *",
            datetime(2026, 1, 1, 0, 0, tzinfo=timezone.utc),
            datetime(2026, 1, 1, 1, 0, tzinfo=timezone.utc),
            tz="UTC",
            limit=3,
        )
        self.assertTrue(truncated)
        self.assertEqual(
            [_stamp(run) for run in runs],
            [
                "2026-01-01T00:00:00+00:00",
                "2026-01-01T00:01:00+00:00",
                "2026-01-01T00:02:00+00:00",
            ],
        )

    def test_end_before_start_is_rejected(self):
        with self.assertRaises(CronError) as caught:
            runs_between(
                "@daily",
                datetime(2026, 1, 2, tzinfo=timezone.utc),
                datetime(2026, 1, 1, tzinfo=timezone.utc),
                tz="UTC",
            )
        self.assertEqual(caught.exception.field, "end")

    def test_spring_forward_skips_the_missing_hour(self):
        runs, truncated = runs_between(
            "30 2 * * *",
            datetime.fromisoformat("2026-03-07T00:00:00"),
            datetime.fromisoformat("2026-03-10T00:00:00"),
            tz="America/New_York",
        )
        self.assertFalse(truncated)
        self.assertEqual(
            [_stamp(run) for run in runs],
            ["2026-03-07T02:30:00-05:00", "2026-03-09T02:30:00-04:00"],
        )

    def test_fall_back_lists_both_occurrences(self):
        runs, truncated = runs_between(
            "30 1 * * *",
            datetime.fromisoformat("2026-11-01T00:00:00"),
            datetime.fromisoformat("2026-11-02T00:00:00"),
            tz="America/New_York",
        )
        self.assertFalse(truncated)
        self.assertEqual(
            [_stamp(run) for run in runs],
            ["2026-11-01T01:30:00-04:00", "2026-11-01T01:30:00-05:00"],
        )

    def test_end_on_the_first_fold_excludes_the_second(self):
        runs, _truncated = runs_between(
            "30 1 * * *",
            datetime.fromisoformat("2026-11-01T01:00:00-04:00"),
            datetime.fromisoformat("2026-11-01T01:30:00-04:00"),
            tz="America/New_York",
        )
        self.assertEqual([_stamp(run) for run in runs], ["2026-11-01T01:30:00-04:00"])


class BetweenCliTests(unittest.TestCase):
    def _run(self, *args: str) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            [sys.executable, "-m", "r12_cron", *args],
            cwd=ROOT,
            capture_output=True,
            text=True,
            check=False,
        )

    def test_cli_between(self):
        result = self._run(
            "between",
            "30 2 * * *",
            "--from",
            "2026-03-07T00:00:00",
            "--to",
            "2026-03-10T00:00:00",
            "--tz",
            "America/New_York",
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(
            result.stdout.splitlines(),
            ["2026-03-07T02:30:00-05:00", "2026-03-09T02:30:00-04:00"],
        )

    def test_cli_between_limit_and_json(self):
        result = self._run(
            "between",
            "* * * * *",
            "--from",
            "2026-01-01T00:00:00Z",
            "--to",
            "2026-01-01T01:00:00Z",
            "--limit",
            "2",
            "--json",
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        payload = json.loads(result.stdout)
        self.assertTrue(payload["truncated"])
        self.assertEqual(
            payload["runs"],
            ["2026-01-01T00:00:00+00:00", "2026-01-01T00:01:00+00:00"],
        )
        self.assertEqual(payload["timezone"], "UTC")

    def test_cli_between_bad_expression(self):
        result = self._run(
            "between",
            "nope",
            "--from",
            "2026-01-01T00:00:00",
            "--to",
            "2026-01-02T00:00:00",
            "--json",
        )
        self.assertEqual(result.returncode, 2)
        self.assertEqual(result.stderr, "")
        payload = json.loads(result.stdout)
        self.assertEqual(payload["error"]["field"], "expression")


class PreviousTests(unittest.TestCase):
    def test_daily_before_start_is_oldest_first(self):
        runs = previous_runs(
            "@daily",
            4,
            tz="UTC",
            start=datetime(2026, 1, 5, tzinfo=timezone.utc),
        )
        self.assertEqual(
            [_stamp(run) for run in runs],
            [
                "2026-01-01T00:00:00+00:00",
                "2026-01-02T00:00:00+00:00",
                "2026-01-03T00:00:00+00:00",
                "2026-01-04T00:00:00+00:00",
            ],
        )

    def test_inclusive_keeps_exact_start(self):
        runs = previous_runs(
            "@daily",
            2,
            tz="UTC",
            start=datetime(2026, 1, 5, tzinfo=timezone.utc),
            inclusive=True,
        )
        self.assertEqual(
            [_stamp(run) for run in runs],
            ["2026-01-04T00:00:00+00:00", "2026-01-05T00:00:00+00:00"],
        )

    def test_seconds_past_a_run_still_include_that_minute(self):
        start = datetime(2026, 1, 1, 0, 0, 30, tzinfo=timezone.utc)
        runs = previous_runs("* * * * *", 1, tz="UTC", start=start)
        self.assertEqual(_stamp(runs[0]), "2026-01-01T00:00:00+00:00")

    def test_previous_and_next_meet_around_the_start(self):
        start = datetime(2026, 6, 15, 12, 30, tzinfo=timezone.utc)
        previous = previous_runs("0 */6 * * *", 1, tz="UTC", start=start)
        upcoming = next_runs("0 */6 * * *", 1, tz="UTC", start=start)
        self.assertEqual(_stamp(previous[0]), "2026-06-15T12:00:00+00:00")
        self.assertEqual(_stamp(upcoming[0]), "2026-06-15T18:00:00+00:00")

    def test_last_day_and_nth_weekday(self):
        last_days = previous_runs(
            "0 0 L * *",
            3,
            tz="UTC",
            start=datetime(2026, 3, 1, tzinfo=timezone.utc),
        )
        self.assertEqual(
            [run.date().isoformat() for run in last_days],
            ["2025-12-31", "2026-01-31", "2026-02-28"],
        )
        fridays = previous_runs(
            "0 12 * * 5#3",
            2,
            tz="UTC",
            start=datetime(2026, 2, 1, tzinfo=timezone.utc),
        )
        self.assertEqual(
            [_stamp(run) for run in fridays],
            ["2025-12-19T12:00:00+00:00", "2026-01-16T12:00:00+00:00"],
        )

    def test_spring_forward_skips_the_missing_hour(self):
        runs = previous_runs(
            "30 2 * * *",
            3,
            tz="America/New_York",
            start=datetime.fromisoformat("2026-03-09T12:00:00"),
        )
        self.assertEqual(
            [_stamp(run) for run in runs],
            [
                "2026-03-06T02:30:00-05:00",
                "2026-03-07T02:30:00-05:00",
                "2026-03-09T02:30:00-04:00",
            ],
        )

    def test_fall_back_lists_both_occurrences_before_noon(self):
        start = datetime.fromisoformat("2026-11-02T12:00:00")
        runs = previous_runs("30 1 * * *", 4, tz="America/New_York", start=start)
        self.assertEqual(
            [_stamp(run) for run in runs],
            [
                "2026-10-31T01:30:00-04:00",
                "2026-11-01T01:30:00-04:00",
                "2026-11-01T01:30:00-05:00",
                "2026-11-02T01:30:00-05:00",
            ],
        )
        window, _truncated = runs_between(
            "30 1 * * *",
            datetime.fromisoformat("2026-10-30T00:00:00"),
            start,
            tz="America/New_York",
        )
        self.assertEqual(runs, window[-4:])

    def test_second_fold_exclusive_keeps_the_first_fold(self):
        runs = previous_runs(
            "30 1 * * *",
            2,
            tz="America/New_York",
            start=datetime.fromisoformat("2026-11-01T01:30:00-05:00"),
        )
        self.assertEqual(
            [_stamp(run) for run in runs],
            ["2026-10-31T01:30:00-04:00", "2026-11-01T01:30:00-04:00"],
        )

    def test_first_fold_exclusive_does_not_include_the_later_fold(self):
        runs = previous_runs(
            "30 1 * * *",
            1,
            tz="America/New_York",
            start=datetime.fromisoformat("2026-11-01T01:30:00-04:00"),
        )
        self.assertEqual(_stamp(runs[0]), "2026-10-31T01:30:00-04:00")

    def test_impossible_day_never_ran(self):
        with self.assertRaises(CronError):
            previous_runs("0 0 31 2 *", 1, tz="UTC", start=datetime(2026, 6, 1, tzinfo=timezone.utc))


class PreviousCliTests(unittest.TestCase):
    def _run(self, *args: str) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            [sys.executable, "-m", "r12_cron", *args],
            cwd=ROOT,
            capture_output=True,
            text=True,
            check=False,
        )

    def test_cli_previous(self):
        result = self._run(
            "previous",
            "@hourly",
            "--count",
            "3",
            "--tz",
            "UTC",
            "--from",
            "2026-01-01T03:00:00Z",
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(
            result.stdout.splitlines(),
            [
                "2026-01-01T00:00:00+00:00",
                "2026-01-01T01:00:00+00:00",
                "2026-01-01T02:00:00+00:00",
            ],
        )

    def test_cli_previous_json(self):
        result = self._run(
            "previous",
            "@daily",
            "-n",
            "2",
            "--from",
            "2026-01-03T00:00:00Z",
            "--inclusive",
            "--json",
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(
            json.loads(result.stdout),
            {
                "expression": "@daily",
                "timezone": "UTC",
                "runs": ["2026-01-02T00:00:00+00:00", "2026-01-03T00:00:00+00:00"],
            },
        )

    def test_cli_previous_bad_expression(self):
        result = self._run("previous", "nope", "--from", "2026-01-01T00:00:00", "--json")
        self.assertEqual(result.returncode, 2)
        self.assertEqual(result.stderr, "")
        payload = json.loads(result.stdout)
        self.assertEqual(payload["error"]["field"], "expression")
        self.assertEqual(payload["timezone"], "UTC")


class MatchTests(unittest.TestCase):
    def test_exact_minute_matches_and_a_later_second_does_not(self):
        self.assertTrue(is_run("@daily", datetime(2026, 1, 2), tz="UTC"))
        self.assertFalse(is_run("@daily", datetime(2026, 1, 2, 0, 0, 1), tz="UTC"))
        self.assertFalse(is_run("@daily", datetime(2026, 1, 2, 0, 1), tz="UTC"))

    def test_weekday_and_either_day_field(self):
        self.assertTrue(is_run("0 9 * * 1-5", datetime(2026, 1, 1, 9), tz="UTC"))
        self.assertFalse(is_run("0 9 * * 1-5", datetime(2026, 1, 3, 9), tz="UTC"))
        self.assertTrue(is_run("0 0 1 * 5", datetime(2026, 1, 2), tz="UTC"))
        self.assertTrue(is_run("0 0 L * *", datetime(2026, 2, 28), tz="UTC"))
        self.assertFalse(is_run("0 0 L * *", datetime(2026, 2, 27), tz="UTC"))

    def test_aware_instant_converts_into_the_schedule_zone(self):
        moment = datetime.fromisoformat("2026-01-01T14:00:00+00:00")
        self.assertTrue(is_run("0 9 * * *", moment, tz="America/New_York"))
        self.assertFalse(is_run("0 9 * * *", moment, tz="UTC"))

    def test_spring_gap_is_not_a_run(self):
        missing = datetime.fromisoformat("2026-03-08T02:30:00")
        self.assertFalse(is_run("30 2 * * *", missing, tz="America/New_York"))
        self.assertFalse(is_run("* * * * *", missing, tz="America/New_York"))
        present = datetime.fromisoformat("2026-03-08T03:30:00")
        self.assertTrue(is_run("30 3 * * *", present, tz="America/New_York"))
        self.assertFalse(is_run("30 2 * * *", present, tz="America/New_York"))

    def test_both_fall_back_folds_match_when_named(self):
        first = datetime.fromisoformat("2026-11-01T01:30:00-04:00")
        second = datetime.fromisoformat("2026-11-01T01:30:00-05:00")
        self.assertTrue(is_run("30 1 * * *", first, tz="America/New_York"))
        self.assertTrue(is_run("30 1 * * *", second, tz="America/New_York"))
        self.assertTrue(is_run("30 1 * * *", datetime(2026, 11, 1, 1, 30), tz="America/New_York"))
        self.assertFalse(is_run("30 1 * * *", datetime(2026, 11, 1, 1, 31), tz="America/New_York"))

    def test_agrees_with_an_inclusive_next_run(self):
        samples = (
            ("@daily", "UTC", "2026-01-02T00:00:00"),
            ("@daily", "UTC", "2026-01-02T00:00:01"),
            ("0 9 * * 1-5", "UTC", "2026-01-03T09:00:00"),
            ("30 2 * * *", "America/New_York", "2026-03-07T02:30:00"),
            ("30 1 * * *", "America/New_York", "2026-11-01T01:30:00-04:00"),
            ("30 1 * * *", "America/New_York", "2026-11-01T01:30:00-05:00"),
        )
        for expression, tz, stamp in samples:
            with self.subTest(expression=expression, stamp=stamp):
                moment = datetime.fromisoformat(stamp)
                upcoming = next_runs(expression, 1, tz=tz, start=moment, inclusive=True)
                if moment.tzinfo is None:
                    same = upcoming[0].replace(tzinfo=None) == moment
                else:
                    same = upcoming[0].astimezone(timezone.utc) == moment.astimezone(timezone.utc)
                self.assertEqual(is_run(expression, moment, tz=tz), same)


class MatchCliTests(unittest.TestCase):
    def _run(self, *args: str) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            [sys.executable, "-m", "r12_cron", *args],
            cwd=ROOT,
            capture_output=True,
            text=True,
            check=False,
        )

    def test_cli_match_and_miss(self):
        hit = self._run("matches", "@daily", "--at", "2026-05-01T00:00:00Z")
        self.assertEqual(hit.returncode, 0, hit.stderr)
        self.assertEqual(hit.stdout, "yes\n")
        miss = self._run("matches", "@daily", "--at", "2026-05-01T00:01:00Z")
        self.assertEqual(miss.returncode, 1, miss.stderr)
        self.assertEqual(miss.stdout, "no\n")
        self.assertEqual(miss.stderr, "")

    def test_cli_match_json(self):
        result = self._run(
            "matches",
            "0 9 * * 1-5",
            "--at",
            "2026-01-01T09:00:00",
            "--tz",
            "UTC",
            "--json",
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(
            json.loads(result.stdout),
            {
                "expression": "0 9 * * 1-5",
                "timezone": "UTC",
                "at": "2026-01-01T09:00:00",
                "matches": True,
            },
        )

    def test_cli_gap_json(self):
        result = self._run(
            "matches",
            "30 2 * * *",
            "--at",
            "2026-03-08T02:30:00",
            "--tz",
            "America/New_York",
            "--json",
        )
        self.assertEqual(result.returncode, 1, result.stderr)
        payload = json.loads(result.stdout)
        self.assertFalse(payload["matches"])
        self.assertEqual(payload["at"], "2026-03-08T02:30:00")

    def test_cli_bad_expression_and_time(self):
        bad_expr = self._run("matches", "nope", "--at", "2026-01-01T00:00:00", "--json")
        self.assertEqual(bad_expr.returncode, 2)
        self.assertEqual(bad_expr.stderr, "")
        self.assertEqual(json.loads(bad_expr.stdout)["error"]["field"], "expression")
        bad_time = self._run("matches", "@daily", "--at", "tomorrow", "--json")
        self.assertEqual(bad_time.returncode, 2)
        self.assertEqual(bad_time.stderr, "")
        payload = json.loads(bad_time.stdout)
        self.assertEqual(payload["error"]["field"], "at")
        self.assertIn("invalid time", payload["error"]["reason"])


class UntilTests(unittest.TestCase):
    def test_daily_wait_is_the_real_gap(self):
        start = datetime.fromisoformat("2026-01-01T10:30:00+00:00")
        run, delta = time_until("@daily", tz="UTC", start=start)
        self.assertEqual(run.isoformat(timespec="seconds"), "2026-01-02T00:00:00+00:00")
        self.assertEqual(delta, datetime.fromisoformat("2026-01-02T00:00:00+00:00") - start)
        self.assertEqual(format_duration(delta), "13h30m")

    def test_inclusive_exact_start_waits_zero(self):
        start = datetime(2026, 1, 1, tzinfo=timezone.utc)
        run, delta = time_until("@daily", tz="UTC", start=start, inclusive=True)
        self.assertEqual(run, start)
        self.assertEqual(delta, timedelta(0))
        self.assertEqual(format_duration(delta), "0s")

    def test_seconds_past_a_minute_wait_for_the_next_one(self):
        start = datetime(2026, 1, 1, 0, 0, 30, tzinfo=timezone.utc)
        run, delta = time_until("* * * * *", tz="UTC", start=start, inclusive=True)
        self.assertEqual(run.isoformat(timespec="seconds"), "2026-01-01T00:01:00+00:00")
        self.assertEqual(format_duration(delta), "30s")

    def test_spring_forward_wait_is_shorter_than_the_clock(self):
        start = datetime.fromisoformat("2026-03-08T01:59:00-05:00")
        run, delta = time_until("* * * * *", tz="America/New_York", start=start)
        self.assertEqual(run.isoformat(timespec="seconds"), "2026-03-08T03:00:00-04:00")
        self.assertEqual(delta, timedelta(minutes=1))
        self.assertEqual(format_duration(delta), "1m")

    def test_fall_back_second_fold_is_an_hour_later(self):
        start = datetime.fromisoformat("2026-11-01T01:30:00-04:00")
        run, delta = time_until("30 1 * * *", tz="America/New_York", start=start)
        self.assertEqual(run.isoformat(timespec="seconds"), "2026-11-01T01:30:00-05:00")
        self.assertEqual(delta, timedelta(hours=1))
        self.assertEqual(format_duration(delta), "1h")

    def test_leap_day_wait_counts_real_days(self):
        start = datetime(2027, 3, 1, tzinfo=timezone.utc)
        run, delta = time_until("0 0 29 2 *", tz="UTC", start=start)
        self.assertEqual(run.date().isoformat(), "2028-02-29")
        self.assertEqual(format_duration(delta), "365d")

    def test_duration_matches_the_next_run(self):
        start = datetime(2026, 6, 15, 12, 7, tzinfo=timezone.utc)
        run, delta = time_until("0 */6 * * *", tz="UTC", start=start)
        upcoming = next_runs("0 */6 * * *", 1, tz="UTC", start=start)
        self.assertEqual(run, upcoming[0])
        self.assertEqual(delta, upcoming[0] - start)

    def test_unknown_timezone_and_impossible_day(self):
        with self.assertRaises(CronError) as unknown:
            time_until("@daily", tz="Not/AZone", start=datetime(2026, 1, 1))
        self.assertEqual(unknown.exception.field, "timezone")
        with self.assertRaises(CronError):
            time_until("0 0 31 2 *", tz="UTC", start=datetime(2026, 1, 1, tzinfo=timezone.utc))


class UntilCliTests(unittest.TestCase):
    def _run(self, *args: str) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            [sys.executable, "-m", "r12_cron", *args],
            cwd=ROOT,
            capture_output=True,
            text=True,
            check=False,
        )

    def test_cli_until(self):
        result = self._run("until", "@daily", "--from", "2026-01-01T10:30:00Z")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout.splitlines(), ["2026-01-02T00:00:00+00:00", "13h30m"])

    def test_cli_until_json_and_spring_gap(self):
        result = self._run(
            "until",
            "* * * * *",
            "--from",
            "2026-03-08T01:59:00",
            "--tz",
            "America/New_York",
            "--json",
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(
            json.loads(result.stdout),
            {
                "expression": "* * * * *",
                "timezone": "America/New_York",
                "from": "2026-03-08T01:59:00-05:00",
                "run": "2026-03-08T03:00:00-04:00",
                "duration": "1m",
            },
        )

    def test_cli_until_bad_expression(self):
        result = self._run("until", "nope", "--from", "2026-01-01T00:00:00", "--json")
        self.assertEqual(result.returncode, 2)
        self.assertEqual(result.stderr, "")
        payload = json.loads(result.stdout)
        self.assertEqual(payload["error"]["field"], "expression")
        self.assertEqual(payload["timezone"], "UTC")


class BothTests(unittest.TestCase):
    def test_hourly_and_half_hour_meet_on_the_hour(self):
        start = datetime(2026, 1, 1, tzinfo=timezone.utc)
        runs = common_runs("0 * * * *", "*/30 * * * *", 3, tz="UTC", start=start)
        self.assertEqual(
            [_stamp(run) for run in runs],
            [
                "2026-01-01T01:00:00+00:00",
                "2026-01-01T02:00:00+00:00",
                "2026-01-01T03:00:00+00:00",
            ],
        )
        for run in runs:
            self.assertTrue(is_run("0 * * * *", run, tz="UTC"))
            self.assertTrue(is_run("*/30 * * * *", run, tz="UTC"))

    def test_identical_expressions_share_every_run(self):
        start = datetime(2026, 1, 1, tzinfo=timezone.utc)
        self.assertEqual(
            common_runs("@hourly", "0 * * * *", 4, tz="UTC", start=start),
            next_runs("@hourly", 4, tz="UTC", start=start),
        )

    def test_weekday_morning_meets_only_on_monday(self):
        start = datetime(2026, 1, 1, tzinfo=timezone.utc)
        runs = common_runs("0 9 * * 1-5", "0 9 * * MON", 2, tz="UTC", start=start)
        self.assertEqual(
            [run.date().isoformat() for run in runs],
            ["2026-01-05", "2026-01-12"],
        )

    def test_inclusive_keeps_a_shared_start(self):
        start = datetime(2026, 1, 1, 1, tzinfo=timezone.utc)
        runs = common_runs("@hourly", "0 * * * *", 1, tz="UTC", start=start, inclusive=True)
        self.assertEqual(_stamp(runs[0]), "2026-01-01T01:00:00+00:00")

    def test_disjoint_days_never_meet(self):
        with self.assertRaises(CronError) as caught:
            common_runs(
                "0 0 1 1 *",
                "0 0 2 1 *",
                1,
                tz="UTC",
                start=datetime(2026, 1, 1, tzinfo=timezone.utc),
            )
        self.assertEqual(caught.exception.field, "expression")

    def test_spring_gap_is_not_a_shared_run(self):
        start = datetime.fromisoformat("2026-03-07T00:00:00")
        runs = common_runs("30 2 * * *", "* * * * *", 3, tz="America/New_York", start=start)
        self.assertEqual(
            [_stamp(run) for run in runs],
            [
                "2026-03-07T02:30:00-05:00",
                "2026-03-09T02:30:00-04:00",
                "2026-03-10T02:30:00-04:00",
            ],
        )

    def test_fall_back_shares_both_folds(self):
        start = datetime.fromisoformat("2026-11-01T00:00:00")
        runs = common_runs("30 1 * * *", "* * * * *", 2, tz="America/New_York", start=start)
        self.assertEqual(
            [_stamp(run) for run in runs],
            ["2026-11-01T01:30:00-04:00", "2026-11-01T01:30:00-05:00"],
        )
        self.assertLess(_as_utc_stamp(runs[0]), _as_utc_stamp(runs[1]))


def _as_utc_stamp(moment: datetime) -> datetime:
    return moment.astimezone(timezone.utc)


class BothCliTests(unittest.TestCase):
    def _run(self, *args: str) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            [sys.executable, "-m", "r12_cron", *args],
            cwd=ROOT,
            capture_output=True,
            text=True,
            check=False,
        )

    def test_cli_both(self):
        result = self._run(
            "both",
            "0 * * * *",
            "*/30 * * * *",
            "-n",
            "3",
            "--from",
            "2026-01-01T00:00:00Z",
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(
            result.stdout.splitlines(),
            [
                "2026-01-01T01:00:00+00:00",
                "2026-01-01T02:00:00+00:00",
                "2026-01-01T03:00:00+00:00",
            ],
        )

    def test_cli_both_json(self):
        result = self._run(
            "both",
            "@hourly",
            "0 * * * *",
            "--count",
            "1",
            "--from",
            "2026-01-01T00:00:00Z",
            "--inclusive",
            "--json",
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(
            json.loads(result.stdout),
            {
                "expressions": ["@hourly", "0 * * * *"],
                "timezone": "UTC",
                "runs": ["2026-01-01T00:00:00+00:00"],
            },
        )

    def test_cli_both_bad_expression(self):
        result = self._run(
            "both",
            "@daily",
            "nope",
            "--from",
            "2026-01-01T00:00:00",
            "--json",
        )
        self.assertEqual(result.returncode, 2)
        self.assertEqual(result.stderr, "")
        payload = json.loads(result.stdout)
        self.assertEqual(payload["expressions"], ["@daily", "nope"])
        self.assertEqual(payload["error"]["field"], "expression")


class WithoutTests(unittest.TestCase):
    def test_weekdays_without_mondays(self):
        start = datetime(2026, 1, 1, tzinfo=timezone.utc)
        runs = runs_without("0 9 * * 1-5", "0 9 * * MON", 4, tz="UTC", start=start)
        self.assertEqual(
            [_stamp(run) for run in runs],
            [
                "2026-01-01T09:00:00+00:00",
                "2026-01-02T09:00:00+00:00",
                "2026-01-06T09:00:00+00:00",
                "2026-01-07T09:00:00+00:00",
            ],
        )
        for run in runs:
            self.assertTrue(is_run("0 9 * * 1-5", run, tz="UTC"))
            self.assertFalse(is_run("0 9 * * MON", run, tz="UTC"))

    def test_same_schedule_has_nothing_left(self):
        with self.assertRaises(CronError) as caught:
            runs_without(
                "@hourly",
                "0 * * * *",
                1,
                tz="UTC",
                start=datetime(2026, 1, 1, tzinfo=timezone.utc),
            )
        self.assertEqual(caught.exception.field, "expression")
        self.assertIn("found 0 run", str(caught.exception))

    def test_subset_never_escapes_the_wider_schedule(self):
        with self.assertRaises(CronError):
            runs_without(
                "0 9 * * MON",
                "0 9 * * 1-5",
                1,
                tz="UTC",
                start=datetime(2026, 1, 1, tzinfo=timezone.utc),
            )

    def test_inclusive_keeps_a_run_the_other_misses(self):
        start = datetime(2026, 1, 1, 9, tzinfo=timezone.utc)
        runs = runs_without("0 9 * * 1-5", "0 9 * * MON", 1, tz="UTC", start=start, inclusive=True)
        self.assertEqual(_stamp(runs[0]), "2026-01-01T09:00:00+00:00")

    def test_fall_back_skips_only_the_matching_fold(self):
        start = datetime.fromisoformat("2026-11-01T01:29:00-04:00")
        runs = runs_without("* * * * *", "30 1 * * *", 3, tz="America/New_York", start=start, inclusive=True)
        self.assertEqual(
            [_stamp(run) for run in runs],
            [
                "2026-11-01T01:29:00-04:00",
                "2026-11-01T01:31:00-04:00",
                "2026-11-01T01:32:00-04:00",
            ],
        )
        later = datetime.fromisoformat("2026-11-01T01:29:00-05:00")
        second = runs_without("* * * * *", "30 1 * * *", 3, tz="America/New_York", start=later, inclusive=True)
        self.assertEqual(
            [_stamp(run) for run in second],
            [
                "2026-11-01T01:29:00-05:00",
                "2026-11-01T01:31:00-05:00",
                "2026-11-01T01:32:00-05:00",
            ],
        )

    def test_spring_forward_drops_the_excluded_minute_after_the_gap(self):
        start = datetime.fromisoformat("2026-03-08T01:59:00-05:00")
        runs = runs_without("* * * * *", "0 3 * * *", 2, tz="America/New_York", start=start, inclusive=True)
        self.assertEqual(
            [_stamp(run) for run in runs],
            ["2026-03-08T01:59:00-05:00", "2026-03-08T03:01:00-04:00"],
        )


class WithoutCliTests(unittest.TestCase):
    def _run(self, *args: str) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            [sys.executable, "-m", "r12_cron", *args],
            cwd=ROOT,
            capture_output=True,
            text=True,
            check=False,
        )

    def test_cli_without(self):
        result = self._run(
            "without",
            "0 9 * * 1-5",
            "0 9 * * MON",
            "-n",
            "2",
            "--from",
            "2026-01-01T00:00:00Z",
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(
            result.stdout.splitlines(),
            ["2026-01-01T09:00:00+00:00", "2026-01-02T09:00:00+00:00"],
        )

    def test_cli_without_json(self):
        result = self._run(
            "without",
            "0 9 * * 1-5",
            "0 9 * * MON",
            "--count",
            "1",
            "--from",
            "2026-01-01T09:00:00Z",
            "--inclusive",
            "--json",
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(
            json.loads(result.stdout),
            {
                "expressions": ["0 9 * * 1-5", "0 9 * * MON"],
                "timezone": "UTC",
                "runs": ["2026-01-01T09:00:00+00:00"],
            },
        )

    def test_cli_without_bad_expression(self):
        result = self._run(
            "without",
            "nope",
            "@daily",
            "--from",
            "2026-01-01T00:00:00",
            "--json",
        )
        self.assertEqual(result.returncode, 2)
        self.assertEqual(result.stderr, "")
        payload = json.loads(result.stdout)
        self.assertEqual(payload["expressions"], ["nope", "@daily"])
        self.assertEqual(payload["error"]["field"], "expression")


class SinceTests(unittest.TestCase):
    def test_daily_age_is_the_real_gap(self):
        start = datetime.fromisoformat("2026-01-02T10:30:00+00:00")
        run, delta = time_since("@daily", tz="UTC", start=start)
        self.assertEqual(run.isoformat(timespec="seconds"), "2026-01-02T00:00:00+00:00")
        self.assertEqual(delta, start - run)
        self.assertEqual(format_duration(delta), "10h30m")

    def test_inclusive_exact_start_is_zero(self):
        start = datetime(2026, 1, 2, tzinfo=timezone.utc)
        run, delta = time_since("@daily", tz="UTC", start=start, inclusive=True)
        self.assertEqual(run, start)
        self.assertEqual(delta, timedelta(0))
        self.assertEqual(format_duration(delta), "0s")

    def test_seconds_past_a_minute_still_count_that_minute(self):
        start = datetime(2026, 1, 1, 0, 0, 30, tzinfo=timezone.utc)
        run, delta = time_since("* * * * *", tz="UTC", start=start)
        self.assertEqual(run.isoformat(timespec="seconds"), "2026-01-01T00:00:00+00:00")
        self.assertEqual(format_duration(delta), "30s")

    def test_spring_forward_age_is_shorter_than_the_clock(self):
        start = datetime.fromisoformat("2026-03-08T03:00:00-04:00")
        run, delta = time_since("* * * * *", tz="America/New_York", start=start)
        self.assertEqual(run.isoformat(timespec="seconds"), "2026-03-08T01:59:00-05:00")
        self.assertEqual(delta, timedelta(minutes=1))
        self.assertEqual(format_duration(delta), "1m")

    def test_first_fold_is_an_hour_before_the_second(self):
        start = datetime.fromisoformat("2026-11-01T01:30:00-05:00")
        run, delta = time_since("30 1 * * *", tz="America/New_York", start=start)
        self.assertEqual(run.isoformat(timespec="seconds"), "2026-11-01T01:30:00-04:00")
        self.assertEqual(delta, timedelta(hours=1))
        self.assertEqual(format_duration(delta), "1h")

    def test_age_matches_the_previous_run(self):
        start = datetime(2026, 6, 15, 12, 7, tzinfo=timezone.utc)
        run, delta = time_since("0 */6 * * *", tz="UTC", start=start)
        previous = previous_runs("0 */6 * * *", 1, tz="UTC", start=start)
        self.assertEqual(run, previous[0])
        self.assertEqual(delta, start - previous[0])

    def test_unknown_timezone_and_impossible_day(self):
        with self.assertRaises(CronError) as unknown:
            time_since("@daily", tz="Not/AZone", start=datetime(2026, 1, 1))
        self.assertEqual(unknown.exception.field, "timezone")
        with self.assertRaises(CronError):
            time_since("0 0 31 2 *", tz="UTC", start=datetime(2026, 6, 1, tzinfo=timezone.utc))


class SinceCliTests(unittest.TestCase):
    def _run(self, *args: str) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            [sys.executable, "-m", "r12_cron", *args],
            cwd=ROOT,
            capture_output=True,
            text=True,
            check=False,
        )

    def test_cli_since(self):
        result = self._run("since", "@daily", "--from", "2026-01-02T10:30:00Z")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout.splitlines(), ["2026-01-02T00:00:00+00:00", "10h30m"])

    def test_cli_since_json_and_spring_gap(self):
        result = self._run(
            "since",
            "* * * * *",
            "--from",
            "2026-03-08T03:00:00",
            "--tz",
            "America/New_York",
            "--json",
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(
            json.loads(result.stdout),
            {
                "expression": "* * * * *",
                "timezone": "America/New_York",
                "from": "2026-03-08T03:00:00-04:00",
                "run": "2026-03-08T01:59:00-05:00",
                "duration": "1m",
            },
        )

    def test_cli_since_bad_expression(self):
        result = self._run("since", "nope", "--from", "2026-01-02T00:00:00", "--json")
        self.assertEqual(result.returncode, 2)
        self.assertEqual(result.stderr, "")
        payload = json.loads(result.stdout)
        self.assertEqual(payload["error"]["field"], "expression")
        self.assertEqual(payload["timezone"], "UTC")


SCHEDULE_LIST = """\
# production

@daily
60 0 * * *
0 9 * * 1-5
0 0 31 2 *
"""


class ScheduleTests(unittest.TestCase):
    def test_lists_runs_and_keeps_invalid_lines(self):
        entries = schedule_text(SCHEDULE_LIST, count=1, tz="UTC", start=datetime(2026, 1, 1, tzinfo=timezone.utc))
        self.assertEqual(
            [(entry.line, entry.expression, entry.field) for entry in entries],
            [
                (3, "@daily", None),
                (4, "60 0 * * *", "minute"),
                (5, "0 9 * * 1-5", None),
                (6, "0 0 31 2 *", "expression"),
            ],
        )
        self.assertEqual(entries[0].format(), "3: @daily: 2026-01-02T00:00:00+00:00")
        self.assertEqual(entries[1].reason, "value 60 is outside 0-59")
        self.assertEqual(entries[2].format(), "5: 0 9 * * 1-5: 2026-01-01T09:00:00+00:00")
        self.assertIn("search horizon", entries[3].reason or "")

    def test_blank_lines_and_comments_are_skipped(self):
        self.assertEqual(schedule_text("# only\n\n   \n", tz="UTC", start=datetime(2026, 1, 1)), [])

    def test_two_runs_and_both_fall_back_folds(self):
        text = "@hourly\n30 1 * * *\n"
        entries = schedule_text(
            text,
            count=2,
            tz="America/New_York",
            start=datetime.fromisoformat("2026-11-01T00:00:00"),
        )
        self.assertEqual(
            [_stamp(run) for run in entries[0].runs],
            ["2026-11-01T01:00:00-04:00", "2026-11-01T01:00:00-05:00"],
        )
        self.assertEqual(
            [_stamp(run) for run in entries[1].runs],
            ["2026-11-01T01:30:00-04:00", "2026-11-01T01:30:00-05:00"],
        )

    def test_inclusive_keeps_the_start_run(self):
        entries = schedule_text(
            "@daily\n",
            tz="UTC",
            start=datetime(2026, 5, 1, tzinfo=timezone.utc),
            inclusive=True,
        )
        self.assertEqual(_stamp(entries[0].runs[0]), "2026-05-01T00:00:00+00:00")


class ScheduleCliTests(unittest.TestCase):
    def _run(self, *args: str) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            [sys.executable, "-m", "r12_cron", *args],
            cwd=ROOT,
            capture_output=True,
            text=True,
            check=False,
        )

    def test_cli_schedule_reports_each_line(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "crons.txt"
            path.write_text(SCHEDULE_LIST, encoding="utf-8")
            result = self._run("schedule", str(path), "--from", "2026-01-01T00:00:00Z")
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertEqual(result.stderr, "")
        self.assertEqual(
            result.stdout.splitlines(),
            [
                "3: @daily: 2026-01-02T00:00:00+00:00",
                "4: 60 0 * * *: minute: value 60 is outside 0-59",
                "5: 0 9 * * 1-5: 2026-01-01T09:00:00+00:00",
                entries_line(6),
            ],
        )

    def test_cli_schedule_json(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "crons.txt"
            path.write_text("# ok\n\n@daily\n", encoding="utf-8")
            result = self._run(
                "schedule",
                str(path),
                "-n",
                "2",
                "--from",
                "2026-05-01T00:00:00Z",
                "--inclusive",
                "--json",
            )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(
            json.loads(result.stdout),
            {
                "ok": True,
                "timezone": "UTC",
                "entries": [
                    {
                        "line": 3,
                        "expression": "@daily",
                        "runs": ["2026-05-01T00:00:00+00:00", "2026-05-02T00:00:00+00:00"],
                    }
                ],
            },
        )

    def test_cli_schedule_missing_file(self):
        result = self._run("schedule", "no-such-cron-list.txt", "--json")
        self.assertEqual(result.returncode, 2)
        self.assertEqual(result.stderr, "")
        payload = json.loads(result.stdout)
        self.assertFalse(payload["ok"])
        self.assertIn("cannot read", payload["error"])

    def test_cli_schedule_unknown_timezone(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "crons.txt"
            path.write_text("@daily\n", encoding="utf-8")
            result = self._run("schedule", str(path), "--tz", "Mars/Olympus", "--json")
        self.assertEqual(result.returncode, 2)
        self.assertEqual(result.stderr, "")
        payload = json.loads(result.stdout)
        self.assertEqual(payload["timezone"], "Mars/Olympus")
        self.assertEqual(payload["error"]["field"], "timezone")


def _schedule_key(schedule):
    return (
        schedule.minutes,
        schedule.hours,
        schedule.days_of_month,
        schedule.months,
        schedule.days_of_week,
        schedule.dom_unrestricted,
        schedule.dow_unrestricted,
        schedule.dom_last,
        schedule.dom_last_offsets,
        schedule.dom_nearest_weekdays,
        schedule.dom_last_weekday,
        schedule.dow_last,
        schedule.dow_nth,
    )


CANONICAL = {
    "@yearly": "0 0 1 1 *",
    "@annually": "0 0 1 1 *",
    "@monthly": "0 0 1 * *",
    "@weekly": "0 0 * * 0",
    "@daily": "0 0 * * *",
    "@midnight": "0 0 * * *",
    "@hourly": "0 * * * *",
    "0 0 * * 7": "0 0 * * 0",
    "0 0 * * SUN": "0 0 * * 0",
    "0 0 * * MON-FRI": "0 0 * * 1-5",
    "0 0 * * FRI-MON": "0 0 * * 0-1,5-6",
    "0 0 1 JAN,JUL *": "0 0 1 */6 *",
    "0 22-2 * * *": "0 0-2,22-23 * * *",
    "*/15 * * * *": "*/15 * * * *",
    "0 */6 * * *": "0 */6 * * *",
    "15,45 0 * * *": "15,45 0 * * *",
    "0-30/10 8 * * *": "0-30/10 8 * * *",
    "0 0 */1 * MON": "0 0 1-31 * 1",
    "0 0 15 * ?": "0 0 15 * *",
    "0 0 * * 0-7": "0 0 * * 0-6",
    "0 0 L * *": "0 0 L * *",
    "0 0 L-3 * *": "0 0 L-3 * *",
    "0 0 LW * *": "0 0 LW * *",
    "0 0 1W,15W * *": "0 0 1W,15W * *",
    "0 0 1,L * *": "0 0 1,L * *",
    "0 12 * * 5#3": "0 12 * * 5#3",
    "0 0 * * 5L": "0 0 * * 5L",
    "0 0 * * MON#1": "0 0 * * 1#1",
    "0 0 15W * 5L": "0 0 15W * 5L",
    "0   0  * * sun": "0 0 * * 0",
    "1-59/2 * * * *": "1-59/2 * * * *",
    "0 0,12 * * *": "0 */12 * * *",
    "0 0-23/2 * * *": "0 */2 * * *",
    "0 12 * * 5#1,1#1": "0 12 * * 1#1,5#1",
}


class NormalizeTests(unittest.TestCase):
    def test_canonical_forms(self):
        self.assertGreaterEqual(len(CANONICAL), 30)
        for expression, expected in CANONICAL.items():
            with self.subTest(expression=expression):
                self.assertEqual(normalize(expression), expected)

    def test_normalized_form_is_stable_and_equivalent(self):
        samples = [case["expression"] for case in CASES]
        samples.extend(CANONICAL)
        for expression in samples:
            with self.subTest(expression=expression):
                canonical = normalize(expression)
                self.assertEqual(normalize(canonical), canonical)
                self.assertEqual(_schedule_key(parse(expression)), _schedule_key(parse(canonical)))

    def test_normalized_expression_has_the_same_runs(self):
        start = datetime(2026, 1, 1, tzinfo=timezone.utc)
        for expression in ("@daily", "0 0 * * FRI-MON", "30 1 * * *", "0 0 L * *", "0 12 * * MON#1"):
            with self.subTest(expression=expression):
                self.assertEqual(
                    next_runs(expression, 4, tz="UTC", start=start),
                    next_runs(normalize(expression), 4, tz="UTC", start=start),
                )

    def test_invalid_expression(self):
        for expression in ("", "@reboot", "not a cron"):
            with self.subTest(expression=expression):
                with self.assertRaises(CronError):
                    normalize(expression)


class NormalizeCliTests(unittest.TestCase):
    def _run(self, *args: str) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            [sys.executable, "-m", "r12_cron", *args],
            cwd=ROOT,
            capture_output=True,
            text=True,
            check=False,
        )

    def test_cli_normalize(self):
        result = self._run("normalize", "0 0 * * SUN")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout, "0 0 * * 0\n")

    def test_cli_normalize_json(self):
        result = self._run("normalize", "@weekly", "--json")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(
            json.loads(result.stdout),
            {"expression": "@weekly", "normalized": "0 0 * * 0"},
        )

    def test_cli_normalize_rejects_reboot(self):
        result = self._run("normalize", "@reboot", "--json")
        self.assertEqual(result.returncode, 2)
        self.assertEqual(result.stderr, "")
        payload = json.loads(result.stdout)
        self.assertEqual(payload["expression"], "@reboot")
        self.assertEqual(payload["error"]["field"], "expression")


class GapTests(unittest.TestCase):
    def test_hourly_gaps_are_one_hour(self):
        start = datetime(2026, 1, 1, tzinfo=timezone.utc)
        gaps = run_gaps("@hourly", 3, tz="UTC", start=start, inclusive=True)
        self.assertEqual(
            [(run.isoformat(timespec="seconds"), format_duration(delta)) for run, delta in gaps],
            [
                ("2026-01-01T00:00:00+00:00", "1h"),
                ("2026-01-01T01:00:00+00:00", "1h"),
                ("2026-01-01T02:00:00+00:00", "1h"),
            ],
        )

    def test_spring_forward_day_is_23_hours(self):
        start = datetime.fromisoformat("2026-03-07T00:00:00")
        gaps = run_gaps("@daily", 3, tz="America/New_York", start=start, inclusive=True)
        self.assertEqual(
            [(run.isoformat(timespec="seconds"), format_duration(delta)) for run, delta in gaps],
            [
                ("2026-03-07T00:00:00-05:00", "1d"),
                ("2026-03-08T00:00:00-05:00", "23h"),
                ("2026-03-09T00:00:00-04:00", "1d"),
            ],
        )

    def test_fall_back_day_is_25_hours(self):
        start = datetime.fromisoformat("2026-10-31T00:00:00")
        gaps = run_gaps("@daily", 3, tz="America/New_York", start=start, inclusive=True)
        self.assertEqual(
            [(run.isoformat(timespec="seconds"), format_duration(delta)) for run, delta in gaps],
            [
                ("2026-10-31T00:00:00-04:00", "1d"),
                ("2026-11-01T00:00:00-04:00", "1d1h"),
                ("2026-11-02T00:00:00-05:00", "1d"),
            ],
        )

    def test_spring_gap_between_minutes_is_one_minute(self):
        start = datetime.fromisoformat("2026-03-08T01:59:00-05:00")
        gaps = run_gaps("* * * * *", 1, tz="America/New_York", start=start, inclusive=True)
        run, delta = gaps[0]
        self.assertEqual(run.isoformat(timespec="seconds"), "2026-03-08T01:59:00-05:00")
        self.assertEqual(delta, timedelta(minutes=1))
        self.assertEqual(format_duration(delta), "1m")

    def test_search_sees_both_copies_from_inside_the_hour(self):
        first = datetime.fromisoformat("2026-11-01T01:45:00-04:00")
        upcoming = next_runs("30 1 * * *", 1, tz="America/New_York", start=first)
        self.assertEqual(upcoming[0].isoformat(timespec="seconds"), "2026-11-01T01:30:00-05:00")
        second = datetime.fromisoformat("2026-11-01T01:00:00-05:00")
        earlier = previous_runs("30 1 * * *", 1, tz="America/New_York", start=second)
        self.assertEqual(earlier[0].isoformat(timespec="seconds"), "2026-11-01T01:30:00-04:00")
        minutes = previous_runs("* * * * *", 2, tz="America/New_York", start=second)
        self.assertEqual(
            [run.isoformat(timespec="seconds") for run in minutes],
            ["2026-11-01T01:58:00-04:00", "2026-11-01T01:59:00-04:00"],
        )

    def test_repeated_hour_minute_is_one_minute(self):
        start = datetime.fromisoformat("2026-11-01T01:59:00-04:00")
        gaps = run_gaps("* * * * *", 1, tz="America/New_York", start=start, inclusive=True)
        run, delta = gaps[0]
        self.assertEqual(run.isoformat(timespec="seconds"), "2026-11-01T01:59:00-04:00")
        self.assertEqual(delta, timedelta(minutes=1))
        following = next_runs("* * * * *", 1, tz="America/New_York", start=run)
        self.assertEqual(following[0].isoformat(timespec="seconds"), "2026-11-01T01:00:00-05:00")


class GapCliTests(unittest.TestCase):
    def _run(self, *args: str) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            [sys.executable, "-m", "r12_cron", *args],
            cwd=ROOT,
            capture_output=True,
            text=True,
            check=False,
        )

    def test_cli_gaps(self):
        result = self._run(
            "gaps",
            "@daily",
            "-n",
            "3",
            "--from",
            "2026-03-07T00:00:00",
            "--tz",
            "America/New_York",
            "--inclusive",
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(
            result.stdout.splitlines(),
            [
                "2026-03-07T00:00:00-05:00 1d",
                "2026-03-08T00:00:00-05:00 23h",
                "2026-03-09T00:00:00-04:00 1d",
            ],
        )

    def test_cli_gaps_json(self):
        result = self._run(
            "gaps",
            "@hourly",
            "--count",
            "1",
            "--from",
            "2026-01-01T00:00:00Z",
            "--inclusive",
            "--json",
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(
            json.loads(result.stdout),
            {
                "expression": "@hourly",
                "timezone": "UTC",
                "gaps": [{"run": "2026-01-01T00:00:00+00:00", "duration": "1h"}],
            },
        )

    def test_cli_gaps_bad_expression(self):
        result = self._run("gaps", "nope", "--from", "2026-01-01T00:00:00", "--json")
        self.assertEqual(result.returncode, 2)
        self.assertEqual(result.stderr, "")
        payload = json.loads(result.stdout)
        self.assertEqual(payload["error"]["field"], "expression")
        self.assertEqual(payload["timezone"], "UTC")


class CalendarTests(unittest.TestCase):
    def test_weekday_mornings_in_january(self):
        runs = runs_in_month("0 9 * * 1-5", 2026, 1, tz="UTC")
        days = [run.day for run in runs]
        self.assertEqual(
            days,
            [1, 2, 5, 6, 7, 8, 9, 12, 13, 14, 15, 16, 19, 20, 21, 22, 23, 26, 27, 28, 29, 30],
        )
        self.assertTrue(all(run.hour == 9 and run.minute == 0 for run in runs))
        self.assertTrue(all(run.weekday() < 5 for run in runs))

    def test_last_day_of_february_includes_the_leap_day(self):
        plain = runs_in_month("0 0 L 2 *", 2026, 2, tz="UTC")
        leap = runs_in_month("0 0 L 2 *", 2028, 2, tz="UTC")
        self.assertEqual([run.date().isoformat() for run in plain], ["2026-02-28"])
        self.assertEqual([run.date().isoformat() for run in leap], ["2028-02-29"])

    def test_february_has_no_31st(self):
        self.assertEqual(runs_in_month("0 0 31 * *", 2026, 2, tz="UTC"), [])

    def test_spring_month_skips_the_missing_hour(self):
        runs = runs_in_month("30 2 * * *", 2026, 3, tz="America/New_York")
        stamps = [run.isoformat(timespec="seconds") for run in runs]
        self.assertIn("2026-03-07T02:30:00-05:00", stamps)
        self.assertNotIn("2026-03-08T02:30:00-04:00", stamps)
        self.assertIn("2026-03-09T02:30:00-04:00", stamps)
        self.assertEqual(len(runs), 30)

    def test_fall_month_lists_both_folds_and_the_extra_hour(self):
        half = runs_in_month("30 1 * * *", 2026, 11, tz="America/New_York")
        stamps = [run.isoformat(timespec="seconds") for run in half]
        self.assertEqual(
            [stamp for stamp in stamps if stamp.startswith("2026-11-01T01:30")],
            ["2026-11-01T01:30:00-04:00", "2026-11-01T01:30:00-05:00"],
        )
        hourly = runs_in_month("@hourly", 2026, 11, tz="America/New_York")
        self.assertEqual(len(hourly), 30 * 24 + 1)

    def test_invalid_month_and_expression(self):
        with self.assertRaises(CronError) as bad_month:
            runs_in_month("@daily", 2026, 13, tz="UTC")
        self.assertEqual(bad_month.exception.field, "month")
        with self.assertRaises(CronError):
            runs_in_month("nope", 2026, 1, tz="UTC")


class CalendarCliTests(unittest.TestCase):
    def _run(self, *args: str) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            [sys.executable, "-m", "r12_cron", *args],
            cwd=ROOT,
            capture_output=True,
            text=True,
            check=False,
        )

    def test_cli_calendar(self):
        result = self._run("calendar", "0 0 L 2 *", "--month", "2028-02", "--tz", "UTC")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout, "2028-02-29T00:00:00+00:00\n")

    def test_cli_calendar_json(self):
        result = self._run("calendar", "0 0 31 * *", "--month", "2026-02", "--json")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(
            json.loads(result.stdout),
            {"expression": "0 0 31 * *", "timezone": "UTC", "month": "2026-02", "runs": []},
        )

    def test_cli_calendar_bad_month(self):
        result = self._run("calendar", "@daily", "--month", "2026-13", "--json")
        self.assertEqual(result.returncode, 2)
        self.assertEqual(result.stderr, "")
        payload = json.loads(result.stdout)
        self.assertEqual(payload["month"], "2026-13")
        self.assertEqual(payload["error"]["field"], "month")


class CountTests(unittest.TestCase):
    def test_counts_the_same_runs_a_month_lists(self):
        runs = runs_in_month("0 9 * * 1-5", 2026, 1, tz="UTC")
        total = count_runs(
            "0 9 * * 1-5",
            datetime(2026, 1, 1),
            datetime(2026, 1, 31, 23, 59),
            tz="UTC",
        )
        self.assertEqual(total, len(runs))
        self.assertEqual(total, 22)

    def test_includes_both_endpoints(self):
        total = count_runs(
            "@hourly",
            datetime(2026, 1, 1, 1, tzinfo=timezone.utc),
            datetime(2026, 1, 1, 3, tzinfo=timezone.utc),
            tz="UTC",
        )
        self.assertEqual(total, 3)

    def test_empty_window_and_missing_day(self):
        self.assertEqual(
            count_runs(
                "@daily",
                datetime(2026, 1, 1, 1, tzinfo=timezone.utc),
                datetime(2026, 1, 1, 2, tzinfo=timezone.utc),
                tz="UTC",
            ),
            0,
        )
        self.assertEqual(
            count_runs(
                "0 0 31 * *",
                datetime(2026, 2, 1),
                datetime(2026, 2, 28, 23, 59),
                tz="UTC",
            ),
            0,
        )

    def test_repeated_hour_counts_both_copies(self):
        total = count_runs(
            "* * * * *",
            datetime.fromisoformat("2026-11-01T01:00:00-04:00"),
            datetime.fromisoformat("2026-11-01T01:59:00-05:00"),
            tz="America/New_York",
        )
        self.assertEqual(total, 120)

    def test_spring_gap_is_not_counted(self):
        total = count_runs(
            "* * * * *",
            datetime.fromisoformat("2026-03-08T01:00:00-05:00"),
            datetime.fromisoformat("2026-03-08T03:00:00-04:00"),
            tz="America/New_York",
        )
        self.assertEqual(total, 61)
        skipped = count_runs(
            "30 2 * * *",
            datetime(2026, 3, 8),
            datetime(2026, 3, 8, 23, 59),
            tz="America/New_York",
        )
        self.assertEqual(skipped, 0)

    def test_end_before_start_is_rejected(self):
        with self.assertRaises(CronError) as caught:
            count_runs(
                "@daily",
                datetime(2026, 1, 2, tzinfo=timezone.utc),
                datetime(2026, 1, 1, tzinfo=timezone.utc),
                tz="UTC",
            )
        self.assertEqual(caught.exception.field, "end")


class CountCliTests(unittest.TestCase):
    def _run(self, *args: str) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            [sys.executable, "-m", "r12_cron", *args],
            cwd=ROOT,
            capture_output=True,
            text=True,
            check=False,
        )

    def test_cli_count(self):
        result = self._run(
            "count",
            "0 9 * * 1-5",
            "--from",
            "2026-01-01T00:00:00",
            "--to",
            "2026-01-31T23:59:00",
            "--tz",
            "UTC",
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout, "22\n")

    def test_cli_count_json(self):
        result = self._run(
            "count",
            "@hourly",
            "--from",
            "2026-01-01T01:00:00Z",
            "--to",
            "2026-01-01T03:00:00Z",
            "--json",
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(
            json.loads(result.stdout),
            {
                "expression": "@hourly",
                "timezone": "UTC",
                "start": "2026-01-01T01:00:00+00:00",
                "end": "2026-01-01T03:00:00+00:00",
                "count": 3,
            },
        )

    def test_cli_count_bad_expression(self):
        result = self._run(
            "count",
            "nope",
            "--from",
            "2026-01-01T00:00:00",
            "--to",
            "2026-01-02T00:00:00",
            "--json",
        )
        self.assertEqual(result.returncode, 2)
        self.assertEqual(result.stderr, "")
        payload = json.loads(result.stdout)
        self.assertEqual(payload["error"]["field"], "expression")
        self.assertEqual(payload["timezone"], "UTC")


class SameTests(unittest.TestCase):
    def test_aliases_names_and_sunday_spellings_match(self):
        pairs = (
            ("@daily", "0 0 * * *"),
            ("@midnight", "@daily"),
            ("@hourly", "0 * * * *"),
            ("@weekly", "0 0 * * 0"),
            ("@yearly", "@annually"),
            ("0 0 * * 7", "0 0 * * SUN"),
            ("0 0 * * FRI-MON", "0 0 * * 0-1,5-6"),
            ("0 0 15 * ?", "0 0 15 * *"),
            ("0   0  * * sun", "0 0 * * 0"),
            ("0 0 1 JAN,JUL *", "0 0 1 */6 *"),
            ("0 0 L * *", "0 0 l * *"),
            ("0 12 * * MON#1", "0 12 * * 1#1"),
        )
        for left, right in pairs:
            with self.subTest(left=left, right=right):
                self.assertTrue(same_schedule(left, right))
                self.assertEqual(normalize(left), normalize(right))

    def test_restricted_every_day_is_not_star_when_the_weekday_is_set(self):
        self.assertFalse(same_schedule("0 0 */1 * MON", "0 0 * * MON"))
        self.assertFalse(same_schedule("0 0 * * *", "0 0 * * 1"))
        self.assertFalse(same_schedule("0 0 L * *", "0 0 31 * *"))
        self.assertNotEqual(normalize("0 0 */1 * MON"), normalize("0 0 * * MON"))

    def test_same_result_matches_normalized_equality(self):
        samples = ("@daily", "0 22-2 * * FRI-MON", "0 0 15W * 5L", "30 4 1,15 * 5", "* * * * *")
        for left in samples:
            for right in samples:
                with self.subTest(left=left, right=right):
                    self.assertEqual(same_schedule(left, right), normalize(left) == normalize(right))


class SameCliTests(unittest.TestCase):
    def _run(self, *args: str) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            [sys.executable, "-m", "r12_cron", *args],
            cwd=ROOT,
            capture_output=True,
            text=True,
            check=False,
        )

    def test_cli_same_and_different(self):
        same = self._run("same", "@daily", "0 0 * * *")
        self.assertEqual(same.returncode, 0, same.stderr)
        self.assertEqual(same.stdout, "yes\n")
        different = self._run("same", "@daily", "@hourly")
        self.assertEqual(different.returncode, 1, different.stderr)
        self.assertEqual(different.stdout, "no\n")
        self.assertEqual(different.stderr, "")

    def test_cli_same_json(self):
        result = self._run("same", "0 0 * * 7", "0 0 * * SUN", "--json")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(
            json.loads(result.stdout),
            {"expressions": ["0 0 * * 7", "0 0 * * SUN"], "same": True},
        )

    def test_cli_same_bad_expression(self):
        result = self._run("same", "@daily", "nope", "--json")
        self.assertEqual(result.returncode, 2)
        self.assertEqual(result.stderr, "")
        payload = json.loads(result.stdout)
        self.assertEqual(payload["expressions"], ["@daily", "nope"])
        self.assertEqual(payload["error"]["field"], "expression")


def entries_line(line: int) -> str:
    entry = schedule_text("0 0 31 2 *\n", tz="UTC", start=datetime(2026, 1, 1, tzinfo=timezone.utc))[0]
    return f"{line}: 0 0 31 2 *: {entry.field}: {entry.reason}"


if __name__ == "__main__":
    unittest.main()
