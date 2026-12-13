import csv
import io
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


TOOL = Path(__file__).resolve().parents[1]
REPO = TOOL.parents[1]
FIXTURES = Path(__file__).resolve().parent / "fixtures"
sys.path.insert(0, str(TOOL))

import csvq


def run_cli(*args, cwd=None):
    return subprocess.run(
        [sys.executable, str(TOOL / "csvq.py"), *map(str, args)],
        cwd=cwd,
        capture_output=True,
        text=True,
        encoding="utf-8",
        check=False,
        timeout=30,
    )


class QueryTests(unittest.TestCase):
    def query(self, sql, *files, **kwargs):
        kwargs.setdefault("cwd", FIXTURES)
        return csvq.execute(sql, files, **kwargs)

    def assert_query(self, sql, columns, rows, *files, **kwargs):
        self.assertEqual(
            self.query(sql, *files, **kwargs),
            csvq.QueryResult(tuple(columns), tuple(tuple(row) for row in rows)),
        )

    def test_select_projects_renames_and_keeps_source_order(self):
        self.assert_query(
            "SELECT city, name AS person WHERE age = 36",
            ["city", "person"],
            [("London", "Ada")],
            "people.csv",
        )
        star = self.query("SELECT * LIMIT 1", "people.csv")
        self.assertEqual(star.columns, ("name", "age", "city"))
        self.assertEqual(star.rows, (("Ada", "36", "London"),))

    def test_keywords_and_unquoted_columns_are_case_insensitive(self):
        self.assert_query(
            "sElEcT Age As Years fRoM people wHeRe AGE = 72",
            ["Years"],
            [("72",)],
        )

    def test_quoted_column_names_are_case_sensitive(self):
        self.assert_query('SELECT "age" WHERE "age" = 33', ["age"], [("33",)], "people.csv")
        with self.assertRaisesRegex(csvq.QueryError, "unknown column: Age"):
            self.query('SELECT "Age"', "people.csv")
        self.assert_query(
            'SELECT "Full Name" WHERE Age >= 10',
            ["Full Name"],
            [("Ann Lee",)],
            "spaced.csv",
        )
        with self.assertRaisesRegex(csvq.QueryError, "unknown column: full name"):
            self.query('SELECT "full name"', "spaced.csv")

    def test_double_quotes_are_identifiers_not_strings(self):
        # "name" is the name column, so the comparison is true for every person.
        self.assertEqual(len(self.query('SELECT name WHERE name = "name"', "people.csv").rows), 5)
        self.assert_query("SELECT name WHERE name = 'name'", ["name"], [], "people.csv")

    def test_from_stem_filename_and_positional_file(self):
        expected = csvq.QueryResult(("name",), (("Ada",),))
        self.assertEqual(self.query("SELECT name FROM people WHERE age = 36"), expected)
        self.assertEqual(self.query("SELECT name FROM people.csv WHERE age = 36"), expected)
        self.assertEqual(self.query("SELECT name WHERE age = 36", "people.csv"), expected)
        self.assertEqual(
            self.query("SELECT name FROM people WHERE age = 36", "people.csv"),
            expected,
        )
        self.assertEqual(
            csvq.execute("SELECT name WHERE age = 36", str(FIXTURES / "people.csv")).rows,
            (("Ada",),),
        )

    def test_from_matches_a_provided_file_by_basename_only(self):
        result = csvq.execute(
            "SELECT name FROM 'nested/people.csv' WHERE age = 36",
            [FIXTURES / "people.csv"],
            cwd=FIXTURES,
        )
        self.assertEqual(result.rows, (("Ada",),))
        with self.assertRaisesRegex(csvq.QueryError, "CSV file not found"):
            csvq.execute("SELECT name FROM 'nested/people.csv'", cwd=FIXTURES)

    def test_source_resolution_errors(self):
        people = FIXTURES / "people.csv"
        scores = FIXTURES / "scores.csv"
        with self.assertRaisesRegex(csvq.QueryError, "provide a CSV file or a FROM clause"):
            csvq.execute("SELECT *")
        with self.assertRaisesRegex(csvq.QueryError, "FROM is required when more than one"):
            csvq.execute("SELECT *", [people, scores])
        with self.assertRaisesRegex(csvq.QueryError, "does not match the given files: people"):
            csvq.execute("SELECT * FROM people", [scores])
        with self.assertRaisesRegex(csvq.QueryError, "CSV path is a directory"):
            csvq.execute("SELECT *", [FIXTURES])
        with self.assertRaisesRegex(csvq.QueryError, "CSV file not found"):
            csvq.execute("SELECT name FROM 'missing.csv'", cwd=FIXTURES)
        # The same path twice is one input, not an ambiguous pair.
        result = csvq.execute("SELECT name FROM people WHERE age = 36", [people, people])
        self.assertEqual(result.rows, (("Ada",),))

    def test_ambiguous_basename(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            one = root / "one"
            two = root / "two"
            one.mkdir()
            two.mkdir()
            (one / "people.csv").write_text("name\nA\n", encoding="utf-8")
            (two / "people.csv").write_text("name\nB\n", encoding="utf-8")
            with self.assertRaisesRegex(csvq.QueryError, "ambiguous CSV source: people"):
                csvq.execute("SELECT * FROM people", [one / "people.csv", two / "people.csv"])

    def test_relative_from_path_uses_cwd(self):
        relative = (FIXTURES / "people.csv").relative_to(REPO).as_posix()
        result = csvq.execute(
            f"SELECT name FROM '{relative}' WHERE age = 36",
            cwd=REPO,
        )
        self.assertEqual(result.rows, (("Ada",),))

    def test_hyphenated_filename_must_be_quoted(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "my-file.csv"
            path.write_text("name\nAda\n", encoding="utf-8")
            with self.assertRaisesRegex(csvq.QueryError, "unexpected character '-'"):
                csvq.execute("SELECT * FROM my-file.csv", cwd=tmp)
            result = csvq.execute("SELECT name FROM 'my-file.csv'", cwd=tmp)
            self.assertEqual(result.rows, (("Ada",),))

    def test_numeric_literal_versus_text_literal(self):
        self.assert_query(
            "SELECT code, owner WHERE code = 1 ORDER BY code",
            ["code", "owner"],
            [("01", "Ada"), ("1", "Grace")],
            "codes.csv",
        )
        self.assert_query(
            "SELECT owner WHERE code = '1'",
            ["owner"],
            [("Grace",)],
            "codes.csv",
        )
        self.assert_query(
            "SELECT owner WHERE code = '01'",
            ["owner"],
            [("Ada",)],
            "codes.csv",
        )
        self.assert_query("SELECT id WHERE score > '9'", ["id"], [], "scores.csv")
        self.assert_query(
            "SELECT id WHERE score > 9",
            ["id"],
            [("2",), ("10",), ("3",)],
            "scores.csv",
        )

    def test_column_to_column_numeric_and_text(self):
        self.assert_query(
            "SELECT left, right WHERE left = right",
            ["left", "right"],
            [("01", "1"), ("10", "10"), ("a", "a"), ("1.50", "1.5")],
            "pairs.csv",
        )
        self.assert_query(
            "SELECT left, right WHERE left > right",
            ["left", "right"],
            [("10", "2")],
            "pairs.csv",
        )

    def test_signed_numbers_compare_and_sort_numerically(self):
        self.assert_query(
            "SELECT city WHERE temp < 0",
            ["city"],
            [("Reykjavik",), ("Oslo",)],
            "temps.csv",
        )
        self.assert_query(
            "SELECT city WHERE temp < 0 ORDER BY temp",
            ["city"],
            [("Oslo",), ("Reykjavik",)],
            "temps.csv",
        )
        self.assert_query(
            "SELECT city WHERE temp = -1",
            ["city"],
            [("Reykjavik",)],
            "temps.csv",
        )
        self.assert_query(
            "SELECT city ORDER BY temp DESC",
            ["city"],
            [("Cairo",), ("Reykjavik",), ("Oslo",)],
            "temps.csv",
        )

    def test_constant_comparisons(self):
        self.assertEqual(len(self.query("SELECT name WHERE 1 = 1", "people.csv").rows), 5)
        self.assert_query("SELECT name WHERE 1 = 'a'", ["name"], [], "people.csv")

    def test_blank_fields_are_null(self):
        self.assert_query("SELECT name WHERE name = ''", ["name"], [], "nulls.csv")
        self.assert_query("SELECT name WHERE name = NULL", ["name"], [], "nulls.csv")
        self.assert_query("SELECT name WHERE name IS NULL", ["name"], [("",)], "nulls.csv")
        self.assert_query("SELECT score WHERE score IS NULL", ["score"], [("",)], "nulls.csv")
        self.assert_query(
            "SELECT name WHERE name IS NOT NULL",
            ["name"],
            [("Ada",), ("Grace",), ("Alan",)],
            "nulls.csv",
        )
        self.assert_query(
            "SELECT name, score WHERE score != 10",
            ["name", "score"],
            [("", "5"), ("Alan", "3")],
            "nulls.csv",
        )
        self.assert_query(
            "SELECT name WHERE NOT (score = 10)",
            ["name"],
            [("",), ("Alan",)],
            "nulls.csv",
        )

    def test_null_unknown_does_not_pass_or(self):
        self.assert_query(
            "SELECT name WHERE score = 10 OR name = 'Alan'",
            ["name"],
            [("Ada",), ("Alan",)],
            "nulls.csv",
        )
        self.assert_query(
            "SELECT name, score WHERE score = 10 OR name IS NULL",
            ["name", "score"],
            [("Ada", "10"), ("", "5")],
            "nulls.csv",
        )
        self.assert_query(
            "SELECT name WHERE score IS NULL OR name IS NULL",
            ["name"],
            [("Grace",), ("",)],
            "nulls.csv",
        )

    def test_and_or_not_precedence_and_parentheses(self):
        self.assert_query(
            "SELECT name WHERE city = 'London' OR city = 'New York' AND age > 40",
            ["name"],
            [("Ada",), ("Grace",)],
            "people.csv",
        )
        self.assert_query(
            "SELECT name WHERE (city = 'London' OR city = 'New York') AND age > 40",
            ["name"],
            [("Grace",)],
            "people.csv",
        )
        self.assert_query(
            "SELECT name WHERE NOT city = 'London' AND age > 40",
            ["name"],
            [("Grace",), ("Alan",), ("Edsger",)],
            "people.csv",
        )
        self.assert_query(
            "SELECT name WHERE NOT (city = 'London' OR city = 'Manchester')",
            ["name"],
            [("Grace",), ("Edsger",), ("Barbara",)],
            "people.csv",
        )
        self.assert_query(
            "SELECT name WHERE ((age >= 72))",
            ["name"],
            [("Edsger",)],
            "people.csv",
        )

    def test_like_is_case_sensitive_and_null_safe(self):
        self.assert_query(
            "SELECT name WHERE city LIKE 'New%'",
            ["name"],
            [("Grace",), ("Barbara",)],
            "people.csv",
        )
        self.assert_query("SELECT name WHERE city LIKE 'new%'", ["name"], [], "people.csv")
        self.assert_query(
            "SELECT name WHERE city LIKE '%n'",
            ["name"],
            [("Ada",), ("Edsger",)],
            "people.csv",
        )
        self.assert_query(
            "SELECT name WHERE name LIKE 'A__'",
            ["name"],
            [("Ada",)],
            "people.csv",
        )
        self.assert_query(
            "SELECT name WHERE city NOT LIKE '%n'",
            ["name"],
            [("Grace",), ("Alan",), ("Barbara",)],
            "people.csv",
        )
        self.assert_query(
            "SELECT name WHERE name LIKE '%'",
            ["name"],
            [("Ada",), ("Grace",), ("Alan",)],
            "nulls.csv",
        )
        self.assert_query("SELECT name WHERE name LIKE ''", ["name"], [], "nulls.csv")
        self.assert_query(
            "SELECT name WHERE score NOT LIKE '1%'",
            ["name"],
            [("",), ("Alan",)],
            "nulls.csv",
        )

    def test_in_list_coercion_and_null(self):
        self.assert_query(
            "SELECT name WHERE city IN ('London', 'Manchester')",
            ["name"],
            [("Ada",), ("Alan",)],
            "people.csv",
        )
        self.assert_query(
            "SELECT name WHERE age IN (33, '72')",
            ["name"],
            [("Edsger",), ("Barbara",)],
            "people.csv",
        )
        self.assert_query(
            "SELECT name WHERE city IN ('London', NULL)",
            ["name"],
            [("Ada",)],
            "people.csv",
        )
        self.assert_query(
            "SELECT name WHERE city IN (NULL, 'London')",
            ["name"],
            [("Ada",)],
            "people.csv",
        )
        self.assert_query(
            "SELECT name WHERE city NOT IN ('London', NULL)",
            ["name"],
            [],
            "people.csv",
        )
        self.assert_query(
            "SELECT owner WHERE code IN ('1', '10')",
            ["owner"],
            [("Grace",), ("Alan",)],
            "codes.csv",
        )

    def test_where_ignores_select_aliases(self):
        self.assert_query(
            "SELECT age AS Name WHERE Name = 'Ada'",
            ["Name"],
            [("36",)],
            "people.csv",
        )
        with self.assertRaisesRegex(csvq.QueryError, "unknown column: person"):
            self.query("SELECT age AS person WHERE person = 'Ada'", "people.csv")
        with self.assertRaisesRegex(csvq.QueryError, "unknown column: missing"):
            self.query("SELECT name WHERE age > 1000 AND missing = 1", "people.csv")

    def test_order_by_alias_shadows_source_column(self):
        self.assert_query(
            "SELECT age AS Name ORDER BY Name",
            ["Name"],
            [("33",), ("36",), ("41",), ("45",), ("72",)],
            "people.csv",
        )
        self.assert_query(
            'SELECT age AS Name ORDER BY "name"',
            ["Name"],
            [("36",), ("41",), ("33",), ("72",), ("45",)],
            "people.csv",
        )
        self.assert_query(
            'SELECT age AS name ORDER BY "name"',
            ["name"],
            [("33",), ("36",), ("41",), ("45",), ("72",)],
            "people.csv",
        )

    def test_order_by_can_use_a_column_that_is_not_selected(self):
        self.assert_query(
            "SELECT name ORDER BY age DESC",
            ["name"],
            [("Edsger",), ("Grace",), ("Alan",), ("Ada",), ("Barbara",)],
            "people.csv",
        )

    def test_numeric_sort_ties_and_secondary_key(self):
        self.assert_query(
            "SELECT id ORDER BY id",
            ["id"],
            [("1",), ("2",), ("3",), ("4",), ("10",)],
            "scores.csv",
        )
        self.assert_query(
            "SELECT id, score ORDER BY score",
            ["id", "score"],
            [("4", "1.5"), ("1", "2"), ("2", "10"), ("10", "10"), ("3", "10")],
            "scores.csv",
        )
        self.assert_query(
            "SELECT id ORDER BY score DESC",
            ["id"],
            [("2",), ("10",), ("3",), ("1",), ("4",)],
            "scores.csv",
        )
        self.assert_query(
            "SELECT id, score ORDER BY score DESC, id ASC LIMIT 3",
            ["id", "score"],
            [("2", "10"), ("3", "10"), ("10", "10")],
            "scores.csv",
        )

    def test_mixed_column_sorts_as_text_until_filtered(self):
        self.assert_query(
            "SELECT value ORDER BY value",
            ["value"],
            [("1",), ("10",), ("2",), ("a",)],
            "mixed.csv",
        )
        self.assert_query(
            "SELECT value WHERE value != 'a' ORDER BY value",
            ["value"],
            [("1",), ("2",), ("10",)],
            "mixed.csv",
        )

    def test_nulls_sort_last_on_asc_and_first_on_desc(self):
        self.assert_query(
            "SELECT name, score ORDER BY score",
            ["name", "score"],
            [("Alan", "3"), ("", "5"), ("Ada", "10"), ("Grace", "")],
            "nulls.csv",
        )
        self.assert_query(
            "SELECT name ORDER BY score DESC",
            ["name"],
            [("Grace",), ("Ada",), ("",), ("Alan",)],
            "nulls.csv",
        )
        self.assert_query(
            "SELECT name ORDER BY name",
            ["name"],
            [("Ada",), ("Alan",), ("Grace",), ("",)],
            "nulls.csv",
        )
        self.assert_query(
            "SELECT name ORDER BY name DESC",
            ["name"],
            [("",), ("Grace",), ("Alan",), ("Ada",)],
            "nulls.csv",
        )

    def test_multi_column_text_order_limit_and_offset(self):
        self.assert_query(
            "SELECT name ORDER BY city, age DESC",
            ["name"],
            [("Edsger",), ("Ada",), ("Alan",), ("Grace",), ("Barbara",)],
            "people.csv",
        )
        self.assert_query(
            "SELECT name ORDER BY city, age DESC LIMIT 1 OFFSET 1",
            ["name"],
            [("Ada",)],
            "people.csv",
        )
        self.assert_query(
            "SELECT name ORDER BY age DESC LIMIT 1",
            ["name"],
            [("Edsger",)],
            "people.csv",
        )
        self.assert_query(
            "SELECT name ORDER BY age DESC LIMIT 1 OFFSET 1",
            ["name"],
            [("Grace",)],
            "people.csv",
        )
        self.assert_query("SELECT name LIMIT 0", ["name"], [], "people.csv")
        self.assert_query("SELECT name LIMIT 5 OFFSET 50", ["name"], [], "people.csv")
        self.assert_query("SELECT name WHERE age > 100", ["name"], [], "people.csv")

    def test_duplicate_output_names(self):
        with self.assertRaisesRegex(csvq.QueryError, "duplicate output column: name"):
            self.query("SELECT name, name", "people.csv")
        with self.assertRaisesRegex(csvq.QueryError, "duplicate output column: name"):
            self.query("SELECT name, age AS name", "people.csv")
        with self.assertRaisesRegex(csvq.QueryError, "duplicate output column: N"):
            self.query("SELECT name AS n, city AS N", "people.csv")

    def test_null_and_not_columns_need_quotes_in_expressions(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "words.csv"
            path.write_text('"null","not"\nx,y\n', encoding="utf-8")
            self.assertEqual(csvq.execute('SELECT "null"', path).rows, (("x",),))
            with self.assertRaisesRegex(csvq.QueryError, "NULL is reserved"):
                csvq.execute("SELECT null", path)
            # Unquoted NULL in WHERE is the literal, which is unknown for every row value.
            self.assertEqual(csvq.execute('SELECT "null" WHERE null IS NULL', path).rows, (("x",),))
            self.assertEqual(csvq.execute('SELECT "null" WHERE "null" IS NULL', path).rows, ())
            self.assertEqual(csvq.execute('SELECT "not"', path).rows, (("y",),))
            with self.assertRaisesRegex(csvq.QueryError, "expected a value"):
                csvq.execute("SELECT \"not\" WHERE not = 'y'", path)
            self.assertEqual(csvq.execute("SELECT \"not\" WHERE \"not\" = 'y'", path).rows, (("y",),))

    def test_unicode_identifier_and_case_sensitive_text_order(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "names.csv"
            path.write_text("José,name\nok,b\n,A\n,a\n", encoding="utf-8")
            result = csvq.execute("SELECT José, name ORDER BY name", path)
            self.assertEqual(result.columns, ("José", "name"))
            # A (U+0041) sorts before a (U+0061) before b.
            self.assertEqual(result.rows, (("", "A"), ("", "a"), ("ok", "b")))
            self.assertEqual(
                csvq.execute("SELECT name ORDER BY name", path).rows,
                (("A",), ("a",), ("b",)),
            )

    def test_exponents_stay_text(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "n.csv"
            path.write_text("n\n1\n10\n1e2\n", encoding="utf-8")
            self.assertEqual(
                csvq.execute("SELECT n ORDER BY n", path).rows,
                (("1",), ("10",), ("1e2",)),
            )
            self.assertEqual(csvq.execute("SELECT n WHERE n = 100", path).rows, ())
            self.assertEqual(csvq.execute("SELECT n WHERE n = '1e2'", path).rows, (("1e2",),))

    def test_escaped_quotes_and_multiline_string_literal(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "t.csv"
            path.write_text('name,note\nit\'s,"say ""hi"""\n', encoding="utf-8")
            result = csvq.execute("SELECT note WHERE name = 'it''s'", path)
            self.assertEqual(result.rows, (('say "hi"',),))
        self.assert_query(
            "SELECT name WHERE comment = 'line\nbreak'",
            ["name"],
            [("José",)],
            "quoted.csv",
        )

    def test_header_only_and_compact_query(self):
        self.assert_query(
            "SELECT age WHERE age > 1 ORDER BY age DESC LIMIT 10",
            ["age"],
            [],
            "header_only.csv",
        )
        self.assert_query(
            "select*from'people.csv'where age>=72",
            ["name", "age", "city"],
            [("Edsger", "72", "Eindhoven")],
        )
        folded = """
            SELECT name
            FROM people.csv
            WHERE age >= 72
            ORDER BY name;
        """
        self.assert_query(folded, ["name"], [("Edsger",)])


class CsvTests(unittest.TestCase):
    def test_quoted_fields_unicode_and_embedded_newline(self):
        result = csvq.execute("SELECT * FROM 'quoted.csv'", cwd=FIXTURES)
        self.assertEqual(result.columns, ("name", "comment"))
        self.assertEqual(result.rows[0], ("Ada Lovelace", 'She said "hello, world"'))
        self.assertEqual(result.rows[1], ("José", "line\nbreak"))
        parsed = list(csv.reader(io.StringIO(csvq.render_csv(result))))
        self.assertEqual(parsed[0], ["name", "comment"])
        self.assertEqual(parsed[1], ["Ada Lovelace", 'She said "hello, world"'])
        self.assertEqual(parsed[2], ["José", "line\nbreak"])
        rendered = csvq.render_json(result)
        self.assertIn("José", rendered)
        self.assertNotIn("\\u00e9", rendered)
        self.assertEqual(json.loads(rendered)[1]["comment"], "line\nbreak")

    def test_bom_header_and_crlf(self):
        result = csvq.execute("SELECT name, city FROM 'bom.csv'", cwd=FIXTURES)
        self.assertEqual(result.rows, (("Ada", "London"),))
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "crlf.csv"
            path.write_bytes(b"name,age\r\nAda,36\r\n")
            self.assertEqual(csvq.execute("SELECT name", path).rows, (("Ada",),))

    def test_headers_are_stripped_and_values_are_not(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "pad.csv"
            path.write_text('" name ",age\n" Ada ",36\n', encoding="utf-8")
            result = csvq.execute("SELECT name WHERE name = ' Ada '", path)
            self.assertEqual(result.columns, ("name",))
            self.assertEqual(result.rows, ((" Ada ",),))
            self.assertEqual(csvq.execute("SELECT name WHERE name = 'Ada'", path).rows, ())

    def test_blank_records_are_skipped(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "gap.csv"
            path.write_text("name,age\nAda,36\n\nGrace,45\n", encoding="utf-8")
            result = csvq.execute("SELECT name", path)
            self.assertEqual(result.rows, (("Ada",), ("Grace",)))

    def test_delimiters(self):
        result = csvq.execute(
            "SELECT role WHERE name = 'Grace'",
            FIXTURES / "semicolon.csv",
            delimiter=";",
        )
        self.assertEqual(result.rows, (("scientist",),))
        rendered = csvq.render_csv(result, delimiter=";")
        self.assertEqual(rendered, "role\nscientist\n")
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "tab.csv"
            path.write_text("name\tage\nAda\t36\n", encoding="utf-8")
            result = csvq.execute("SELECT name, age", path, delimiter="\\t")
            self.assertEqual(result.rows, (("Ada", "36"),))
            self.assertEqual(csvq.render_csv(result, "\t"), "name\tage\nAda\t36\n")
            self.assertEqual(csvq.render_csv(result, "\\t"), "name\tage\nAda\t36\n")

    def test_output_quotes_special_headers_and_preserves_text(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "comma.csv"
            path.write_text('"last, first",age\nAda,36\n', encoding="utf-8")
            result = csvq.execute("SELECT *", path)
            self.assertEqual(
                csvq.render_csv(result),
                '"last, first",age\nAda,36\n',
            )
        people = csvq.execute(
            "SELECT name, age, city WHERE age >= 40 ORDER BY age DESC",
            FIXTURES / "people.csv",
        )
        self.assertEqual(
            csvq.render_csv(people),
            "name,age,city\nEdsger,72,Eindhoven\nGrace,45,New York\nAlan,41,Manchester\n",
        )
        self.assertNotIn("\r", csvq.render_csv(people))

    def test_json_uses_null_for_blank_fields(self):
        result = csvq.execute("SELECT name, score, note", FIXTURES / "nulls.csv")
        payload = json.loads(csvq.render_json(result))
        self.assertEqual(payload[1], {"name": "Grace", "score": None, "note": "present"})
        self.assertIn('"score": null', csvq.render_json(result))
        text = csvq.render_json(csvq.execute(
            "SELECT city, name WHERE age = 36",
            FIXTURES / "people.csv",
        ))
        self.assertLess(text.index('"city"'), text.index('"name"'))
        self.assertIn('"London"', text)
        self.assertNotIn('"age": 72', text)
        self.assertEqual(json.loads(text)[0]["city"], "London")

    def test_invalid_fixtures_and_read_errors(self):
        invalid = FIXTURES / "invalid"
        with self.assertRaisesRegex(csvq.QueryError, "empty\\.csv is empty"):
            csvq.execute("SELECT *", invalid / "empty.csv")
        with self.assertRaisesRegex(csvq.QueryError, "duplicate\\.csv:1: duplicate column name: AGE"):
            csvq.execute("SELECT *", invalid / "duplicate.csv")
        with self.assertRaisesRegex(csvq.QueryError, "ragged\\.csv:3: expected 2 fields, found 1"):
            csvq.execute("SELECT *", invalid / "ragged.csv")
        with self.assertRaisesRegex(csvq.QueryError, "unable to parse .*bad_quotes\\.csv: unexpected end of data"):
            csvq.execute("SELECT *", invalid / "bad_quotes.csv")
        with self.assertRaisesRegex(csvq.QueryError, "blank_header\\.csv:1: empty column name"):
            csvq.execute("SELECT *", invalid / "blank_header.csv")
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "newline.csv").write_text("\n", encoding="utf-8")
            (root / "spaces.csv").write_text("   \n", encoding="utf-8")
            (root / "wide.csv").write_text("name,age\nAda,36,extra\n", encoding="utf-8")
            (root / "dup.csv").write_text(" Age ,age\n1,2\n", encoding="utf-8")
            (root / "bad.csv").write_bytes(b"name\n\xff\n")
            with self.assertRaisesRegex(csvq.QueryError, "newline\\.csv is empty"):
                csvq.execute("SELECT *", root / "newline.csv")
            with self.assertRaisesRegex(csvq.QueryError, "empty column name"):
                csvq.execute("SELECT *", root / "spaces.csv")
            with self.assertRaisesRegex(csvq.QueryError, "expected 2 fields, found 3"):
                csvq.execute("SELECT *", root / "wide.csv")
            with self.assertRaisesRegex(csvq.QueryError, "duplicate column name: age"):
                csvq.execute("SELECT *", root / "dup.csv")
            with self.assertRaisesRegex(csvq.QueryError, "unable to read"):
                csvq.execute("SELECT *", root / "bad.csv")

    def test_bad_delimiters(self):
        with self.assertRaisesRegex(csvq.QueryError, "not 'ab'"):
            csvq.execute("SELECT *", FIXTURES / "people.csv", delimiter="ab")
        with self.assertRaisesRegex(csvq.QueryError, "cannot be a quote"):
            csvq.execute("SELECT *", FIXTURES / "people.csv", delimiter='"')


class GroupTests(unittest.TestCase):
    def query(self, sql, *files, **kwargs):
        kwargs.setdefault("cwd", FIXTURES)
        return csvq.execute(sql, files, **kwargs)

    def test_group_by_count_preserves_first_seen_order(self):
        result = self.query("SELECT city, count(*) AS n GROUP BY city", "people.csv")
        self.assertEqual(result.columns, ("city", "n"))
        self.assertEqual(result.numeric, (False, True))
        self.assertEqual(result.rows, (
            ("London", "1"),
            ("New York", "2"),
            ("Manchester", "1"),
            ("Eindhoven", "1"),
        ))

    def test_sum_and_avg_use_decimal_values(self):
        result = self.query(
            "SELECT label, count(*) AS n, sum(score) AS total, avg(score) AS mean "
            "GROUP BY label",
            "scores.csv",
        )
        self.assertEqual(result.rows, (
            ("b", "2", "11.5", "5.75"),
            ("a", "2", "12", "6"),
            ("c", "1", "10", "10"),
        ))
        self.assertEqual(result.numeric, (False, True, True, True))
        whole = self.query(
            "SELECT count(*) AS n, sum(score) AS total, avg(score) AS mean",
            "scores.csv",
        )
        self.assertEqual(whole.rows, (("5", "33.5", "6.7"),))
        payload = json.loads(csvq.render_json(whole))
        self.assertEqual(payload, [{"n": 5, "total": 33.5, "mean": 6.7}])
        self.assertIsInstance(payload[0]["n"], int)
        self.assertIsInstance(payload[0]["total"], float)

    def test_count_skips_blanks_and_sum_of_all_nulls_is_null(self):
        result = self.query(
            "SELECT count(*) AS all_rows, count(score) AS scored, "
            "sum(score) AS total, avg(score) AS mean",
            "nulls.csv",
        )
        self.assertEqual(result.rows, (("4", "3", "18", "6"),))
        grouped = self.query(
            "SELECT name, sum(score) AS total GROUP BY name ORDER BY total",
            "nulls.csv",
        )
        self.assertEqual(grouped.rows, (
            ("Alan", "3"),
            ("", "5"),
            ("Ada", "10"),
            ("Grace", ""),
        ))
        payload = json.loads(csvq.render_json(grouped))
        self.assertEqual(payload[-1], {"name": "Grace", "total": None})
        self.assertEqual(payload[1], {"name": None, "total": 5})

    def test_group_keys_keep_original_text(self):
        result = self.query("SELECT code, count(*) AS n GROUP BY code", "codes.csv")
        self.assertEqual(result.rows, (("01", "1"), ("1", "1"), ("10", "1")))

    def test_where_then_group_order_and_limit(self):
        result = self.query(
            "SELECT city, count(*) AS n, sum(age) AS total "
            "WHERE age >= 40 GROUP BY city ORDER BY n DESC, city LIMIT 2",
            "people.csv",
        )
        self.assertEqual(result.rows, (
            ("Eindhoven", "1", "72"),
            ("Manchester", "1", "41"),
        ))

    def test_order_by_aggregate_that_is_not_selected(self):
        result = self.query(
            "SELECT city GROUP BY city ORDER BY count(*) DESC, city",
            "people.csv",
        )
        self.assertEqual(result.columns, ("city",))
        self.assertEqual(result.rows, (
            ("New York",),
            ("Eindhoven",),
            ("London",),
            ("Manchester",),
        ))

    def test_group_by_numeric_order_and_signed_average(self):
        result = self.query("SELECT id GROUP BY id ORDER BY id", "scores.csv")
        self.assertEqual(result.rows, (("1",), ("2",), ("3",), ("4",), ("10",)))
        temps = self.query(
            "SELECT count(*) AS n, sum(temp) AS total, avg(temp) AS mean",
            "temps.csv",
        )
        self.assertEqual(temps.rows, (("3", "24", "8"),))

    def test_empty_input_aggregate_and_group(self):
        empty = self.query(
            "SELECT count(*) AS n, count(age) AS ages, sum(age) AS total, avg(age) AS mean",
            "header_only.csv",
        )
        self.assertEqual(empty.rows, (("0", "0", "", ""),))
        self.assertEqual(json.loads(csvq.render_json(empty)), [{
            "n": 0, "ages": 0, "total": None, "mean": None,
        }])
        grouped = self.query("SELECT age, count(*) AS n GROUP BY age", "header_only.csv")
        self.assertEqual(grouped.columns, ("age", "n"))
        self.assertEqual(grouped.rows, ())
        self.assertEqual(csvq.render_json(grouped), "[]\n")
        filtered = self.query("SELECT count(*) AS n WHERE age > 100", "people.csv")
        self.assertEqual(filtered.rows, (("0",),))

    def test_alias_shadows_group_key_in_order_by(self):
        result = self.query(
            "SELECT count(*) AS city, city AS place GROUP BY city ORDER BY city",
            "people.csv",
        )
        # ORDER BY city follows the count alias, not the city name.
        self.assertEqual(result.columns, ("city", "place"))
        self.assertEqual(result.rows, (
            ("1", "London"),
            ("1", "Manchester"),
            ("1", "Eindhoven"),
            ("2", "New York"),
        ))
        labeled = self.query("SELECT Count(*)", "people.csv")
        self.assertEqual(labeled.columns, ("count(*)",))
        self.assertEqual(labeled.rows, (("5",),))

    def test_count_column_name_is_not_an_aggregate_without_parentheses(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "counts.csv"
            path.write_text("count,n\n2,1\n3,1\n2,4\n", encoding="utf-8")
            result = csvq.execute(
                "SELECT count, sum(n) AS total GROUP BY count ORDER BY count",
                path,
            )
            self.assertEqual(result.rows, (("2", "5"), ("3", "1")))

    def test_group_errors(self):
        with self.assertRaisesRegex(csvq.QueryError, "column name must appear in GROUP BY or an aggregate"):
            self.query("SELECT name, count(*) GROUP BY city", "people.csv")
        with self.assertRaisesRegex(csvq.QueryError, "column name must appear in GROUP BY or an aggregate"):
            self.query("SELECT name, count(*)", "people.csv")
        with self.assertRaisesRegex(csvq.QueryError, "SELECT \\* cannot be combined with GROUP BY"):
            self.query("SELECT * GROUP BY city", "people.csv")
        with self.assertRaisesRegex(
            csvq.QueryError,
            "column age cannot be used in ORDER BY without grouping or aggregating it",
        ):
            self.query("SELECT city, count(*) AS n GROUP BY city ORDER BY age", "people.csv")
        with self.assertRaisesRegex(csvq.QueryError, "duplicate GROUP BY column: city"):
            self.query("SELECT city GROUP BY city, city", "people.csv")
        with self.assertRaisesRegex(csvq.QueryError, "sum\\(city\\): 'London' is not a number"):
            self.query("SELECT sum(city)", "people.csv")
        with self.assertRaisesRegex(csvq.QueryError, "unknown column: missing"):
            self.query("SELECT sum(missing) WHERE age > 1000", "people.csv")

    def test_json_cli_group_by(self):
        result = run_cli(
            "--json",
            "SELECT city, count(*) AS n GROUP BY city ORDER BY n DESC, city",
            "people.csv",
            cwd=FIXTURES,
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads(result.stdout), [
            {"city": "New York", "n": 2},
            {"city": "Eindhoven", "n": 1},
            {"city": "London", "n": 1},
            {"city": "Manchester", "n": 1},
        ])
        self.assertIn('"n": 2', result.stdout)
        csv_result = run_cli(
            "SELECT city, count(*) AS n GROUP BY city ORDER BY n DESC, city LIMIT 1",
            "people.csv",
            cwd=FIXTURES,
        )
        self.assertEqual(csv_result.returncode, 0, csv_result.stderr)
        self.assertEqual(csv_result.stdout, "city,n\nNew York,2\n")


class JoinDistinctTests(unittest.TestCase):
    def query(self, sql, *files, **kwargs):
        kwargs.setdefault("cwd", FIXTURES)
        return csvq.execute(sql, files, **kwargs)

    def test_inner_join_on_shared_key_preserves_pair_order(self):
        result = self.query(
            "SELECT name, role FROM people INNER JOIN roles ON city",
            "people.csv",
            "roles.csv",
        )
        self.assertEqual(result.rows, (
            ("Ada", "engineer"),
            ("Grace", "scientist"),
            ("Grace", "mentor"),
            ("Barbara", "scientist"),
            ("Barbara", "mentor"),
        ))

    def test_qualified_equijoin_where_and_ambiguous_column(self):
        result = self.query(
            "SELECT people.name, roles.role FROM people.csv "
            "INNER JOIN roles.csv ON people.city = roles.city "
            "WHERE roles.role = 'scientist'",
        )
        self.assertEqual(result.rows, (
            ("Grace", "scientist"),
            ("Barbara", "scientist"),
        ))
        with self.assertRaisesRegex(csvq.QueryError, "ambiguous column: city"):
            self.query("SELECT name FROM people INNER JOIN roles ON city WHERE city = 'London'")
        with self.assertRaisesRegex(csvq.QueryError, "duplicate output column: city"):
            self.query("SELECT * FROM people INNER JOIN roles ON city")
        with self.assertRaisesRegex(csvq.QueryError, "unknown table: nope"):
            self.query("SELECT nope.name FROM people INNER JOIN roles ON city")

    def test_blank_keys_do_not_match_and_numeric_keys_do(self):
        result = self.query(
            "SELECT owner, team FROM codes INNER JOIN teams ON code = id",
        )
        self.assertEqual(result.rows, (
            ("Ada", "red"),
            ("Ada", "blue"),
            ("Grace", "red"),
            ("Grace", "blue"),
        ))
        roles = self.query("SELECT role FROM people INNER JOIN roles ON city")
        self.assertNotIn(("ghost",), roles.rows)

    def test_self_join_uses_aliases(self):
        result = self.query(
            "SELECT b.name FROM people AS a INNER JOIN people AS b "
            "ON a.city = b.city WHERE a.name = 'Grace' ORDER BY b.name",
        )
        self.assertEqual(result.rows, (("Barbara",), ("Grace",)))
        with self.assertRaisesRegex(csvq.QueryError, "joined tables have the same name: people"):
            self.query("SELECT * FROM people INNER JOIN people ON city")

    def test_having_filters_groups_and_aliases(self):
        result = self.query(
            "SELECT city, count(*) AS n, sum(age) AS total "
            "GROUP BY city HAVING count(*) > 1 AND city LIKE 'N%'",
            "people.csv",
        )
        self.assertEqual(result.rows, (("New York", "2", "78"),))
        aliased = self.query(
            "SELECT city, count(*) AS n GROUP BY city HAVING n > 1",
            "people.csv",
        )
        self.assertEqual(aliased.rows, (("New York", "2"),))
        payload = json.loads(csvq.render_json(aliased))
        self.assertEqual(payload, [{"city": "New York", "n": 2}])
        self.assertIsInstance(payload[0]["n"], int)
        empty = self.query("SELECT count(*) AS n HAVING n > 0", "header_only.csv")
        self.assertEqual(empty.columns, ("n",))
        self.assertEqual(empty.rows, ())

    def test_having_can_use_an_aggregate_that_is_not_selected(self):
        result = self.query(
            "SELECT city GROUP BY city HAVING sum(age) > 70 ORDER BY city",
            "people.csv",
        )
        self.assertEqual(result.rows, (("Eindhoven",), ("New York",)))

    def test_distinct_keeps_first_output_row(self):
        result = self.query("SELECT DISTINCT city", "people.csv")
        self.assertEqual(result.rows, (
            ("London",),
            ("New York",),
            ("Manchester",),
            ("Eindhoven",),
        ))
        ordered = self.query("SELECT DISTINCT city ORDER BY city", "people.csv")
        self.assertEqual(ordered.rows, (
            ("Eindhoven",),
            ("London",),
            ("Manchester",),
            ("New York",),
        ))
        labels = self.query("SELECT DISTINCT label ORDER BY label DESC", "scores.csv")
        self.assertEqual(labels.rows, (("c",), ("b",), ("a",)))
        with self.assertRaisesRegex(csvq.QueryError, "must appear in the SELECT DISTINCT list"):
            self.query("SELECT DISTINCT city ORDER BY age", "people.csv")

    def test_count_sum_and_avg_distinct(self):
        cities = self.query("SELECT count(DISTINCT city) AS cities", "people.csv")
        self.assertEqual(cities.columns, ("cities",))
        self.assertEqual(cities.rows, (("4",),))
        bare = self.query("SELECT count(DISTINCT city)", "people.csv")
        self.assertEqual(bare.columns, ("count(distinct city)",))
        codes = self.query(
            "SELECT count(DISTINCT code) AS codes, sum(DISTINCT code) AS total, "
            "avg(DISTINCT code) AS mean",
            "codes.csv",
        )
        # Text distinct keeps 01 and 1 apart: 1 + 1 + 10 = 12, average 4.
        self.assertEqual(codes.rows, (("3", "12", "4"),))
        self.assertEqual(json.loads(csvq.render_json(codes)), [{
            "codes": 3, "total": 12, "mean": 4,
        }])

    def test_join_then_group_and_distinct_json(self):
        result = self.query(
            "SELECT role, count(*) AS n FROM people INNER JOIN roles ON city "
            "GROUP BY role HAVING count(*) > 1 ORDER BY n DESC",
        )
        self.assertEqual(result.rows, (("scientist", "2"), ("mentor", "2")))
        payload = json.loads(csvq.render_json(result))
        self.assertEqual(payload, [
            {"role": "scientist", "n": 2},
            {"role": "mentor", "n": 2},
        ])
        distinct = self.query(
            "SELECT DISTINCT role FROM people INNER JOIN roles ON city ORDER BY role",
        )
        self.assertEqual(distinct.rows, (("engineer",), ("mentor",), ("scientist",)))

    def test_join_source_must_match_provided_files(self):
        with self.assertRaisesRegex(csvq.QueryError, "does not match the given files: roles"):
            csvq.execute(
                "SELECT name FROM people INNER JOIN roles ON city",
                [FIXTURES / "people.csv"],
                cwd=FIXTURES,
            )


class SyntaxTests(unittest.TestCase):
    def assert_syntax(self, sql, pattern):
        with self.assertRaisesRegex(csvq.QueryError, pattern):
            csvq.execute(sql, cwd=FIXTURES)

    def test_syntax_errors_do_not_require_a_file(self):
        cases = [
            ("", "query is empty"),
            ("   ", "query is empty"),
            ("SELCT *", "syntax error at position 1: expected SELECT, found SELCT"),
            ("SELECT #", "unexpected character '#' at position 8"),
            ("SELECT * FROM 'people", "unclosed string starting at position 15"),
            ('SELECT "abc', "unclosed identifier starting at position 8"),
            ("SELECT *, name FROM 'x.csv'", "SELECT \\* cannot include other columns"),
            ("SELECT name, * FROM 'x.csv'", "SELECT \\* cannot include other columns"),
            ("SELECT * AS name FROM 'x.csv'", "expected end of query, found AS"),
            ("SELECT FROM 'people.csv'", "expected end of query, found 'people.csv'"),
            ("SELECT name FROM 'x.csv' LIMIT -1", "LIMIT must be a non-negative integer"),
            ("SELECT name FROM 'missing.csv' LIMIT -1", "LIMIT must be a non-negative integer"),
            ("SELECT name FROM 'x.csv' LIMIT 1.5", "LIMIT must be a non-negative integer"),
            ("SELECT name FROM 'x.csv' OFFSET 1", "found OFFSET"),
            ("SELECT name FROM 'x.csv';;", "found ;"),
            ("SELECT name FROM 'x.csv' ORDER BY name GROUP BY name", "found GROUP"),
            ("SELECT sum(*) FROM 'x.csv'", "sum\\(\\*\\) is not supported"),
            ("SELECT avg(*) FROM 'x.csv'", "avg\\(\\*\\) is not supported"),
            ("SELECT count(DISTINCT *) FROM 'x.csv'", "COUNT\\(DISTINCT \\*\\) is not supported"),
            ("SELECT name FROM 'x.csv' WHERE count(*) > 1", "aggregates are not allowed in WHERE"),
            ("SELECT city FROM 'x.csv' GROUP BY city ORDER BY city HAVING count(*) > 1", "found HAVING"),
            ("SELECT city FROM 'x.csv' GROUP BY count(*)", "GROUP BY cannot contain aggregates"),
            ("SELECT name FROM 'x.csv' LEFT JOIN 'y.csv' ON name", "only INNER JOIN is supported"),
            ("SELECT name FROM 'x.csv' JOIN 'y.csv' ON name > y.name", "JOIN only supports equality"),
            ("SELECT name FROM 'x.csv' JOIN 'y.csv'", "expected ON"),
            ("SELECT name WHERE age = 1 FROM 'x.csv'", "found FROM"),
            ("SELECT name -- comment", "comments are not supported"),
            ("SELECT name FROM 'x.csv' WHERE", "expected a value"),
            ("SELECT name FROM 'x.csv' WHERE name", "expected a comparison, IS NULL, LIKE, or IN"),
            ("SELECT name FROM 'x.csv' WHERE name LIKE name", "expected a string"),
            ("SELECT name FROM 'x.csv' WHERE name IN ()", "expected a literal"),
            ("SELECT name FROM 'x.csv' WHERE name IN (1,)", "expected a literal"),
            ("SELECT name FROM 'x.csv' WHERE name IN (name)", "expected a literal"),
            ('SELECT ""', "quoted identifier is empty"),
            ("SELECT name FROM ''", "FROM path is empty"),
            ("SELECT name WHERE age > - 1", "unexpected character '-'"),
        ]
        for sql, pattern in cases:
            with self.subTest(sql=sql):
                self.assert_syntax(sql, pattern)

    def test_limit_error_is_reported_before_a_missing_file(self):
        with self.assertRaisesRegex(csvq.QueryError, "LIMIT must be a non-negative integer"):
            csvq.execute("SELECT name FROM 'does-not-exist.csv' LIMIT -1")


class CliTests(unittest.TestCase):
    def test_version_help_and_usage(self):
        version = run_cli("--version")
        self.assertEqual(version.returncode, 0)
        self.assertEqual(version.stdout, f"csvq.py {csvq.__version__}\n")
        self.assertEqual(version.stderr, "")
        help_result = run_cli("--help")
        self.assertEqual(help_result.returncode, 0)
        self.assertIn("ORDER BY", help_result.stdout)
        self.assertIn("LIMIT", help_result.stdout)
        missing = run_cli()
        self.assertEqual(missing.returncode, 2)
        self.assertIn("csvq.py: error:", missing.stderr)
        unknown = run_cli("--bogus")
        self.assertEqual(unknown.returncode, 2)

    def test_cli_csv_json_and_empty_result(self):
        result = run_cli(
            "SELECT name, age, city WHERE age >= 40 ORDER BY age DESC",
            "people.csv",
            cwd=FIXTURES,
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stderr, "")
        self.assertEqual(
            result.stdout,
            "name,age,city\nEdsger,72,Eindhoven\nGrace,45,New York\nAlan,41,Manchester\n",
        )
        as_json = run_cli("--json", "SELECT name WHERE age >= 72", "people.csv", cwd=FIXTURES)
        self.assertEqual(as_json.returncode, 0, as_json.stderr)
        self.assertEqual(json.loads(as_json.stdout), [{"name": "Edsger"}])
        self.assertIn('"name": "Edsger"', as_json.stdout)
        empty = run_cli("SELECT name WHERE age > 100", "people.csv", cwd=FIXTURES)
        self.assertEqual(empty.returncode, 0, empty.stderr)
        self.assertEqual(empty.stdout, "name\n")
        roles = run_cli(
            "--delimiter", ";",
            "SELECT role WHERE name = 'Grace'",
            "semicolon.csv",
            cwd=FIXTURES,
        )
        self.assertEqual(roles.returncode, 0, roles.stderr)
        self.assertEqual(roles.stdout, "role\nscientist\n")

    def test_cli_errors_have_no_traceback(self):
        result = run_cli("SELECT missing FROM people.csv", cwd=FIXTURES)
        self.assertEqual(result.returncode, 2)
        self.assertEqual(result.stdout, "")
        self.assertIn("csvq.py: error: unknown column: missing", result.stderr)
        self.assertNotIn("Traceback", result.stderr)
        bad = run_cli("--delimiter", "ab", "SELECT name FROM people.csv", cwd=FIXTURES)
        self.assertEqual(bad.returncode, 2)
        self.assertIn("delimiter must be a single character", bad.stderr)

    def test_readme_style_invocation_from_repo_root(self):
        relative = (FIXTURES / "people.csv").relative_to(REPO).as_posix()
        result = run_cli(
            f"SELECT name, age FROM '{relative}' WHERE age >= 72 ORDER BY age DESC",
            cwd=REPO,
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout, "name,age\nEdsger,72\n")

    def test_main_json_and_query_error(self):
        from contextlib import redirect_stderr, redirect_stdout

        out = io.StringIO()
        err = io.StringIO()
        with redirect_stdout(out), redirect_stderr(err):
            code = csvq.main([
                "--json",
                "SELECT name, score WHERE name = 'Grace'",
                str(FIXTURES / "nulls.csv"),
            ])
        self.assertEqual(code, 0)
        self.assertEqual(err.getvalue(), "")
        self.assertEqual(json.loads(out.getvalue()), [{"name": "Grace", "score": None}])
        err = io.StringIO()
        with redirect_stdout(io.StringIO()), redirect_stderr(err):
            code = csvq.main(["SELECT nope", str(FIXTURES / "people.csv")])
        self.assertEqual(code, 2)
        self.assertIn("unknown column: nope", err.getvalue())


if __name__ == "__main__":
    unittest.main()
