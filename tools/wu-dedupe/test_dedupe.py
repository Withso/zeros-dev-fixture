"""Tests for the wu-dedupe line filter.

Run from the repository root:

    python3 tools/wu-dedupe/test_dedupe.py
"""

from __future__ import annotations

import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from dedupe import counted_lines, dedupe_text, unique_lines

SCRIPT = Path(__file__).resolve().parent / "dedupe.py"


class DedupeTests(unittest.TestCase):
    def test_keeps_first_occurrence_and_order(self) -> None:
        self.assertEqual(
            unique_lines(["b", "a", "b", "c", "a", "c", "d"]),
            ["b", "a", "c", "d"],
        )
        self.assertEqual(dedupe_text("b\na\nb\nc\na\nc\nd\n"), "b\na\nc\nd\n")
        self.assertEqual(dedupe_text("café\nnaïve\ncafé\n"), "café\nnaïve\n")

    def test_whitespace_case_and_blanks_are_distinct(self) -> None:
        text = "a\nA\na \n a\n\n\n \n   \n   \n"
        self.assertEqual(dedupe_text(text), "a\nA\na \n a\n\n \n   \n")

    def test_normalizes_line_endings(self) -> None:
        self.assertEqual(dedupe_text("a\r\nb\r\na\r\n"), "a\nb\n")
        self.assertEqual(dedupe_text("a\rb\ra\r"), "a\nb\n")
        self.assertEqual(dedupe_text("a\nb"), "a\nb\n")
        self.assertEqual(dedupe_text("only"), "only\n")

    def test_empty_and_all_duplicates(self) -> None:
        self.assertEqual(dedupe_text(""), "")
        self.assertEqual(unique_lines([]), [])
        self.assertEqual(dedupe_text("zzz\nzzz\nzzz"), "zzz\n")
        self.assertEqual(dedupe_text("\n\n\n"), "\n")

    def test_cli_stdin(self) -> None:
        result = subprocess.run(
            [sys.executable, str(SCRIPT)],
            input="red\nblue\nred\ngreen\nblue\n",
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout, "red\nblue\ngreen\n")
        self.assertEqual(result.stderr, "")

    def test_cli_file(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "notes.txt"
            path.write_text("one\ntwo\none\nthree\ntwo\n", encoding="utf-8")
            result = subprocess.run(
                [sys.executable, str(SCRIPT), str(path)],
                capture_output=True,
                text=True,
                check=False,
            )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout, "one\ntwo\nthree\n")
        self.assertEqual(result.stderr, "")

    def test_cli_multiple_files(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            first = root / "first.txt"
            third = root / "third.txt"
            first.write_text("a\nb\na\n", encoding="utf-8")
            third.write_text("b\nc\na\n", encoding="utf-8")
            result = subprocess.run(
                [sys.executable, str(SCRIPT), str(first), "-", str(third)],
                input="b\nz\n",
                capture_output=True,
                text=True,
                check=False,
            )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout, "a\nb\nz\nc\n")
        self.assertEqual(result.stderr, "")

    def test_cli_rejects_unreadable_input(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            missing = subprocess.run(
                [sys.executable, str(SCRIPT), str(root / "missing.txt")],
                capture_output=True,
                text=True,
                check=False,
            )
            self.assertEqual(missing.returncode, 2)
            self.assertEqual(missing.stdout, "")
            self.assertIn("error:", missing.stderr)
            self.assertIn("missing.txt", missing.stderr)

            folder = root / "subdir"
            folder.mkdir()
            directory_result = subprocess.run(
                [sys.executable, str(SCRIPT), str(folder)],
                capture_output=True,
                text=True,
                check=False,
            )
            self.assertEqual(directory_result.returncode, 2)
            self.assertEqual(directory_result.stdout, "")
            self.assertIn("error:", directory_result.stderr)

            bad = root / "bad.txt"
            bad.write_bytes(b"a\n\xff\n")
            decoded = subprocess.run(
                [sys.executable, str(SCRIPT), str(bad)],
                capture_output=True,
                text=True,
                check=False,
            )
            self.assertEqual(decoded.returncode, 2)
            self.assertEqual(decoded.stdout, "")
            self.assertIn("error:", decoded.stderr)

    def test_ignore_case_keeps_the_first_spelling(self) -> None:
        folded = unique_lines(
            ["Straße", "STRASSE", "Cafe", "CAFE", "café", "CAFÉ", "Tea"],
            ignore_case=True,
        )
        self.assertEqual(folded, ["Straße", "Cafe", "café", "Tea"])
        self.assertEqual(
            dedupe_text(
                "Straße\nSTRASSE\nCafe\nCAFE\ncafé\nCAFÉ\nTea\n",
                ignore_case=True,
            ),
            "Straße\nCafe\ncafé\nTea\n",
        )
        self.assertEqual(
            dedupe_text("Straße\nSTRASSE\nCafe\ncafé\n"),
            "Straße\nSTRASSE\nCafe\ncafé\n",
        )

    def test_ignore_case_keeps_spacing_distinct(self) -> None:
        text = "a\nA\na \n A\n\n\n \n"
        self.assertEqual(dedupe_text(text, ignore_case=True), "a\na \n A\n\n \n")
        self.assertEqual(dedupe_text(""), "")
        self.assertEqual(unique_lines([], ignore_case=True), [])

    def test_cli_ignore_case(self) -> None:
        streamed = subprocess.run(
            [sys.executable, str(SCRIPT), "--ignore-case"],
            input="Red\nblue\nRED\nBlue\ngreen\n",
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(streamed.returncode, 0, streamed.stderr)
        self.assertEqual(streamed.stdout, "Red\nblue\ngreen\n")
        self.assertEqual(streamed.stderr, "")

        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "notes.txt"
            path.write_text("One\none\nONE\nTwo\n", encoding="utf-8")
            from_file = subprocess.run(
                [sys.executable, str(SCRIPT), str(path), "-i"],
                capture_output=True,
                text=True,
                check=False,
            )
        self.assertEqual(from_file.returncode, 0, from_file.stderr)
        self.assertEqual(from_file.stdout, "One\nTwo\n")
        self.assertEqual(from_file.stderr, "")

    def test_count_keeps_first_seen_order(self) -> None:
        self.assertEqual(
            counted_lines(["b", "a", "b", "c", "a", "a"]),
            [("b", 2), ("a", 3), ("c", 1)],
        )
        self.assertEqual(
            dedupe_text("b\na\nb\nc\na\na\n", count=True),
            "2\tb\n3\ta\n1\tc\n",
        )

    def test_count_folds_case_and_keeps_spacing(self) -> None:
        text = "Straße\nSTRASSE\n\nA\na \nA\n\n"
        self.assertEqual(
            dedupe_text(text, ignore_case=True, count=True),
            "2\tStraße\n2\t\n2\tA\n1\ta \n",
        )
        self.assertEqual(dedupe_text("A\na\nA\n", count=True), "2\tA\n1\ta\n")
        self.assertEqual(dedupe_text("", count=True), "")
        self.assertEqual(counted_lines([]), [])

    def test_cli_count(self) -> None:
        streamed = subprocess.run(
            [sys.executable, str(SCRIPT), "--count"],
            input="red\nblue\nred\ngreen\nblue\n",
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(streamed.returncode, 0, streamed.stderr)
        self.assertEqual(streamed.stdout, "2\tred\n2\tblue\n1\tgreen\n")
        self.assertEqual(streamed.stderr, "")

        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "notes.txt"
            path.write_text("One\none\nONE\nTwo\n", encoding="utf-8")
            from_file = subprocess.run(
                [sys.executable, str(SCRIPT), "-c", "-i", str(path)],
                capture_output=True,
                text=True,
                check=False,
            )
        self.assertEqual(from_file.returncode, 0, from_file.stderr)
        self.assertEqual(from_file.stdout, "3\tOne\n1\tTwo\n")
        self.assertEqual(from_file.stderr, "")

    def test_ignore_blank_drops_empty_lines(self) -> None:
        self.assertEqual(
            unique_lines(["a", "", "b", "", "a", " "], ignore_blank=True),
            ["a", "b", " "],
        )
        self.assertEqual(
            dedupe_text("a\n\nb\n\na\n \n", ignore_blank=True),
            "a\nb\n \n",
        )
        self.assertEqual(dedupe_text("a\n\nb\n"), "a\n\nb\n")
        self.assertEqual(dedupe_text("\n\n\n", ignore_blank=True), "")

    def test_ignore_blank_with_count_and_case(self) -> None:
        text = "A\n\na\n \nA\n\n"
        self.assertEqual(
            dedupe_text(text, ignore_blank=True, ignore_case=True, count=True),
            "3\tA\n1\t \n",
        )
        self.assertEqual(
            dedupe_text("a\n\na\n\nb\n", ignore_blank=True, count=True),
            "2\ta\n1\tb\n",
        )
        self.assertEqual(counted_lines(["", ""], ignore_blank=True), [])

    def test_cli_ignore_blank(self) -> None:
        streamed = subprocess.run(
            [sys.executable, str(SCRIPT), "--ignore-blank"],
            input="red\n\nblue\n\nred\n \n",
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(streamed.returncode, 0, streamed.stderr)
        self.assertEqual(streamed.stdout, "red\nblue\n \n")
        self.assertEqual(streamed.stderr, "")

        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "notes.txt"
            path.write_text("\nOne\n\nOne\n \nTwo\n\n", encoding="utf-8")
            from_file = subprocess.run(
                [sys.executable, str(SCRIPT), "-b", str(path)],
                capture_output=True,
                text=True,
                check=False,
            )
        self.assertEqual(from_file.returncode, 0, from_file.stderr)
        self.assertEqual(from_file.stdout, "One\n \nTwo\n")
        self.assertEqual(from_file.stderr, "")

    def test_repeated_keeps_lines_seen_more_than_once(self) -> None:
        self.assertEqual(dedupe_text("b\na\nb\nc\na\n", repeated=True), "b\na\n")
        self.assertEqual(dedupe_text("only\n", repeated=True), "")
        self.assertEqual(dedupe_text("b\na\nb\n"), "b\na\n")

    def test_repeated_with_case_count_and_blank(self) -> None:
        text = "A\na\n \n\nB\n"
        self.assertEqual(
            dedupe_text(
                text,
                repeated=True,
                ignore_case=True,
                ignore_blank=True,
                count=True,
            ),
            "2\tA\n",
        )
        self.assertEqual(
            dedupe_text(" \n \n", repeated=True, count=True),
            "2\t \n",
        )
        self.assertEqual(dedupe_text("", repeated=True), "")

    def test_cli_repeated(self) -> None:
        streamed = subprocess.run(
            [sys.executable, str(SCRIPT), "--repeated"],
            input="red\nblue\nred\ngreen\nblue\n",
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(streamed.returncode, 0, streamed.stderr)
        self.assertEqual(streamed.stdout, "red\nblue\n")
        self.assertEqual(streamed.stderr, "")

        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "notes.txt"
            path.write_text("One\none\nTwo\n", encoding="utf-8")
            from_file = subprocess.run(
                [sys.executable, str(SCRIPT), "-d", "-i", str(path)],
                capture_output=True,
                text=True,
                check=False,
            )
        self.assertEqual(from_file.returncode, 0, from_file.stderr)
        self.assertEqual(from_file.stdout, "One\n")
        self.assertEqual(from_file.stderr, "")


if __name__ == "__main__":
    unittest.main()
