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
        self.assert_query(
            "SELECT name WHERE city = 'New York'",
            ["name"],
            [("Grace",), ("Barbara",)],
            "people.csv",
        )

    def test_keywords_and_unquoted_columns_are_case_insensitive(self):
        self.assert_query(
            "sElEcT Age As Years fRoM people wHeRe AGE = 72 LiMiT 10",
            ["Years"],
            [("72",)],
        )

    def test_quoted_column_names_are_case_sensitive(self):
        self.assert_query(
            'SELECT "age" WHERE "age" = 33',
            ["age"],
            [("33",)],
            "people.csv",
        )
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
        self.assertEqual(
            len(self.query('SELECT name WHERE name = "name"', "people.csv").rows),
            5,
        )
        self.assert_query("SELECT name WHERE name = 'name'", ["name"], [], "people.csv")
        self.assert_query(
            "SELECT name WHERE name = '--'",
            ["name"],
            [],
            "people.csv",
        )

    def test_from_stem_filename_and_positional_file(self):
        expected = csvq.QueryResult(("name",), (("Ada",),))
        self.assertEqual(self.query("SELECT name FROM people WHERE age = 36"), expected)
        self.assertEqual(self.query("SELECT name FROM people.csv WHERE age = 36"), expected)
        self.assertEqual(self.query("SELECT name WHERE age = 36", "people.csv"), expected)
        self.assertEqual(
            self.query("SELECT name FROM people WHERE age = 36", "people.csv"),
            expected,
        )
        people = FIXTURES / "people.csv"
        scores = FIXTURES / "scores.csv"
        self.assertEqual(
            csvq.execute("SELECT name WHERE age = 36", str(people)).rows,
            (("Ada",),),
        )
        self.assertEqual(
            csvq.execute(
                "SELECT name FROM people WHERE age = 36",
                [people, scores],
            ).rows,
            (("Ada",),),
        )
        self.assertEqual(
            csvq.execute(f"SELECT name FROM '{people}' WHERE age = 36").rows,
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
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            sub = root / "sub"
            sub.mkdir()
            (root / "people.csv").write_text("name\nAda\n", encoding="utf-8")
            result = csvq.execute("SELECT name FROM '../people.csv'", cwd=sub)
            self.assertEqual(result.rows, (("Ada",),))

    def test_hyphenated_and_numeric_filenames(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "my-file.csv"
            path.write_text("name\nAda\n", encoding="utf-8")
            with self.assertRaisesRegex(csvq.QueryError, "unexpected character '-'"):
                csvq.execute("SELECT * FROM my-file.csv", cwd=tmp)
            result = csvq.execute("SELECT name FROM 'my-file.csv'", cwd=tmp)
            self.assertEqual(result.rows, (("Ada",),))
            result = csvq.execute('SELECT name FROM "my-file.csv"', cwd=tmp)
            self.assertEqual(result.rows, (("Ada",),))
            (Path(tmp) / "2024.csv").write_text("name\nAda\n", encoding="utf-8")
            result = csvq.execute("SELECT name FROM 2024", cwd=tmp)
            self.assertEqual(result.rows, (("Ada",),))

    def test_qualified_names_and_table_alias(self):
        self.assert_query(
            "SELECT people.name FROM people WHERE people.age = 36",
            ["name"],
            [("Ada",)],
        )
        self.assert_query(
            "SELECT p.name FROM people AS p WHERE p.city = 'London' ORDER BY p.age",
            ["name"],
            [("Ada",)],
        )
        self.assert_query(
            'SELECT "P".name FROM people AS P WHERE age = 36',
            ["name"],
            [("Ada",)],
        )
        with self.assertRaisesRegex(csvq.QueryError, "unknown table: p"):
            self.query('SELECT "p".name FROM people AS P')
        with self.assertRaisesRegex(csvq.QueryError, "unknown table: people"):
            self.query("SELECT people.name FROM people AS humans")
        with self.assertRaisesRegex(csvq.QueryError, "unknown column: people.nope"):
            self.query("SELECT people.nope FROM people")
        with self.assertRaisesRegex(csvq.QueryError, "alias must be a single name"):
            self.query("SELECT name AS a.b FROM people")

    def test_numeric_literal_versus_text_literal(self):
        self.assert_query(
            "SELECT code, owner WHERE code = 1 ORDER BY code",
            ["code", "owner"],
            [("01", "Ada"), ("1", "Grace")],
            "codes.csv",
        )
        self.assert_query(
            "SELECT owner WHERE code = 1 OR code = 10 ORDER BY code DESC",
            ["owner"],
            [("Alan",), ("Ada",), ("Grace",)],
            "codes.csv",
        )
        self.assert_query("SELECT owner WHERE code = '1'", ["owner"], [("Grace",)], "codes.csv")
        self.assert_query("SELECT owner WHERE code = '01'", ["owner"], [("Ada",)], "codes.csv")
        self.assert_query("SELECT id WHERE score > '9'", ["id"], [], "scores.csv")
        self.assert_query(
            "SELECT id WHERE score > 9",
            ["id"],
            [("2",), ("10",), ("3",)],
            "scores.csv",
        )
        self.assert_query("SELECT name WHERE 10 > '9'", ["name"], [
            ("Ada",), ("Grace",), ("Alan",), ("Edsger",), ("Barbara",),
        ], "people.csv")
        self.assert_query("SELECT name WHERE '10' > '9'", ["name"], [], "people.csv")
        self.assert_query("SELECT name WHERE 1 = '01'", ["name"], [
            ("Ada",), ("Grace",), ("Alan",), ("Edsger",), ("Barbara",),
        ], "people.csv")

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
        self.assert_query(
            "SELECT left WHERE left <> right",
            ["left"],
            [("10",)],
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
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "signed.csv"
            path.write_text("n\n+30\n4\n", encoding="utf-8")
            self.assertEqual(
                csvq.execute("SELECT n WHERE n = 30 ORDER BY n", path).rows,
                (("+30",),),
            )
            self.assertEqual(
                csvq.execute("SELECT n ORDER BY n", path).rows,
                (("4",), ("+30",)),
            )

    def test_constant_comparisons_and_null_literal(self):
        self.assertEqual(len(self.query("SELECT name WHERE 1 = 1", "people.csv").rows), 5)
        self.assert_query("SELECT name WHERE 1 = 'a'", ["name"], [], "people.csv")
        self.assert_query("SELECT name WHERE 1 = NULL", ["name"], [], "people.csv")
        self.assert_query("SELECT name WHERE NULL = NULL", ["name"], [], "people.csv")
        self.assertEqual(len(self.query("SELECT name WHERE NULL IS NULL", "people.csv").rows), 5)
        self.assert_query("SELECT name WHERE NOT NULL IS NULL", ["name"], [], "people.csv")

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
            "SELECT name WHERE NOT name IS NULL",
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
            "SELECT name, score WHERE score <> 10",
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
            "SELECT name WHERE city = 'London' AND age = 36 OR city = 'Manchester' AND age = 41",
            ["name"],
            [("Ada",), ("Alan",)],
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
            "SELECT name WHERE NOT NOT city = 'London'",
            ["name"],
            [("Ada",)],
            "people.csv",
        )
        self.assert_query(
            "SELECT name WHERE ((age >= 72))",
            ["name"],
            [("Edsger",)],
            "people.csv",
        )
        self.assert_query(
            "SELECT name WHERE age > (1)",
            ["name"],
            [("Ada",), ("Grace",), ("Alan",), ("Edsger",), ("Barbara",)],
            "people.csv",
        )
        self.assert_query(
            "SELECT name WHERE age >= 40 AND age <= 45",
            ["name"],
            [("Grace",), ("Alan",)],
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
            "SELECT name WHERE name LIKE 'A_a'",
            ["name"],
            [("Ada",)],
            "people.csv",
        )
        self.assert_query("SELECT name WHERE name LIKE 'A.a'", ["name"], [], "people.csv")
        self.assert_query("SELECT name WHERE name LIKE 'Ada('", ["name"], [], "people.csv")
        self.assert_query(
            "SELECT name WHERE age LIKE '3%'",
            ["name"],
            [("Ada",), ("Barbara",)],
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
        self.assert_query(
            "SELECT name WHERE comment LIKE '%break'",
            ["name"],
            [("José",)],
            "quoted.csv",
        )
        with self.assertRaisesRegex(csvq.QueryError, "LIKE requires text"):
            self.query("SELECT name WHERE 1 LIKE '1'", "people.csv")

    def test_in_list_coercion_and_null(self):
        self.assert_query(
            "SELECT name WHERE city IN ('London', 'Manchester')",
            ["name"],
            [("Ada",), ("Alan",)],
            "people.csv",
        )
        self.assert_query(
            "SELECT name WHERE city NOT IN ('London', 'Manchester')",
            ["name"],
            [("Grace",), ("Edsger",), ("Barbara",)],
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
        self.assert_query(
            "SELECT owner WHERE code IN (1)",
            ["owner"],
            [("Ada",), ("Grace",)],
            "codes.csv",
        )

    def test_where_ignores_select_aliases(self):
        self.assert_query(
            "SELECT age AS Name WHERE Name = 'Ada'",
            ["Name"],
            [("36",)],
            "people.csv",
        )
        self.assert_query(
            "SELECT city AS name WHERE name = 'Ada'",
            ["name"],
            [("London",)],
            "people.csv",
        )
        self.assert_query(
            "SELECT city AS age WHERE age = 36",
            ["age"],
            [("London",)],
            "people.csv",
        )
        with self.assertRaisesRegex(csvq.QueryError, "unknown column: person"):
            self.query("SELECT age AS person WHERE person = 'Ada'", "people.csv")
        with self.assertRaisesRegex(csvq.QueryError, "unknown column: missing"):
            self.query("SELECT name WHERE age > 1000 AND missing = 1", "people.csv")
        with self.assertRaisesRegex(csvq.QueryError, "unknown column: missing"):
            self.query("SELECT name WHERE 1 = 0 AND missing = 1", "people.csv")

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
        self.assert_query(
            "SELECT city AS age ORDER BY age",
            ["age"],
            [("Eindhoven",), ("London",), ("Manchester",), ("New York",), ("New York",)],
            "people.csv",
        )
        with self.assertRaisesRegex(csvq.QueryError, "unknown column: Age"):
            self.query('SELECT city AS age ORDER BY "Age"', "people.csv")
        self.assert_query(
            'SELECT name AS "full name" ORDER BY "full name"',
            ["full name"],
            [("Ada",), ("Alan",), ("Barbara",), ("Edsger",), ("Grace",)],
            "people.csv",
        )

    def test_order_by_can_use_a_column_that_is_not_selected(self):
        self.assert_query(
            "SELECT name ORDER BY age DESC",
            ["name"],
            [("Edsger",), ("Grace",), ("Alan",), ("Ada",), ("Barbara",)],
            "people.csv",
        )
        self.assert_query(
            "SELECT name, age AS years ORDER BY years DESC, name ASC",
            ["name", "years"],
            [
                ("Edsger", "72"),
                ("Grace", "45"),
                ("Alan", "41"),
                ("Ada", "36"),
                ("Barbara", "33"),
            ],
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
        self.assert_query(
            "SELECT id WHERE score >= 10 ORDER BY score DESC, id ASC LIMIT 3",
            ["id"],
            [("2",), ("3",), ("10",)],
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
        self.assert_query(
            "SELECT note ORDER BY note",
            ["note"],
            [("missing-name",), ("ok",), ("present",), ("",)],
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
            "SELECT name ORDER BY age DESC LIMIT 1 OFFSET 0",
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
        self.assertEqual(len(self.query("SELECT name LIMIT 100", "people.csv").rows), 5)

    def test_duplicate_output_names(self):
        with self.assertRaisesRegex(csvq.QueryError, "duplicate output column: name"):
            self.query("SELECT name, name", "people.csv")
        with self.assertRaisesRegex(csvq.QueryError, "duplicate output column: name"):
            self.query("SELECT name, age AS name", "people.csv")
        with self.assertRaisesRegex(csvq.QueryError, "duplicate output column: N"):
            self.query("SELECT name AS n, city AS N", "people.csv")
        self.assert_query(
            "SELECT name AS a, name AS b WHERE age = 36",
            ["a", "b"],
            [("Ada", "Ada")],
            "people.csv",
        )

    def test_null_and_not_columns_need_quotes_in_expressions(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "words.csv"
            path.write_text('"null","not"\nx,y\n', encoding="utf-8")
            self.assertEqual(csvq.execute('SELECT "null"', path).rows, (("x",),))
            with self.assertRaisesRegex(csvq.QueryError, "NULL is reserved"):
                csvq.execute("SELECT null", path)
            self.assertEqual(csvq.execute('SELECT "null" WHERE null IS NULL', path).rows, (("x",),))
            self.assertEqual(csvq.execute('SELECT "null" WHERE "null" IS NULL', path).rows, ())
            self.assertEqual(csvq.execute('SELECT "not"', path).rows, (("y",),))
            self.assertEqual(csvq.execute("SELECT not", path).rows, (("y",),))
            with self.assertRaisesRegex(csvq.QueryError, "expected a value"):
                csvq.execute('SELECT "not" WHERE not = \'y\'', path)
            self.assertEqual(
                csvq.execute('SELECT "not" WHERE "not" = \'y\'', path).rows,
                (("y",),),
            )

    def test_column_named_distinct_is_not_the_keyword(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "flags.csv"
            path.write_text("distinct,name\n1,Ada\n", encoding="utf-8")
            self.assertEqual(csvq.execute("SELECT distinct", path).rows, (("1",),))
            self.assertEqual(
                csvq.execute("SELECT distinct, name", path).rows,
                (("1", "Ada"),),
            )
            self.assertEqual(
                csvq.execute("SELECT distinct AS flag", path).columns,
                ("flag",),
            )
            self.assertEqual(
                csvq.execute("SELECT DISTINCT name", path).rows,
                (("Ada",),),
            )

    def test_unicode_identifier_and_case_sensitive_text_order(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "names.csv"
            path.write_text("José,name\nok,b\n,A\n,a\n", encoding="utf-8")
            result = csvq.execute("SELECT José, name ORDER BY name", path)
            self.assertEqual(result.columns, ("José", "name"))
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
            quoted = Path(tmp) / "cols.csv"
            quoted.write_text('"say ""hi""",n\nok,1\n', encoding="utf-8")
            result = csvq.execute('SELECT "say ""hi"""', quoted)
            self.assertEqual(result.columns, ('say "hi"',))
            self.assertEqual(result.rows, (("ok",),))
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

    def test_query_must_be_a_non_empty_string(self):
        with self.assertRaisesRegex(csvq.QueryError, "query must be a string"):
            csvq.execute(None, FIXTURES / "people.csv")
        with self.assertRaisesRegex(csvq.QueryError, "query is empty"):
            csvq.execute("   ", cwd=FIXTURES)
        with self.assertRaisesRegex(csvq.QueryError, "not 'ab'"):
            csvq.execute("NOPE", delimiter="ab")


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
        raw = (FIXTURES / "bom.csv").read_bytes()
        self.assertTrue(raw.startswith(b"\xef\xbb\xbf"))
        result = csvq.execute("SELECT name, city FROM 'bom.csv'", cwd=FIXTURES)
        self.assertEqual(result.columns, ("name", "city"))
        self.assertEqual(result.rows, (("Ada", "London"),))
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "crlf.csv"
            path.write_bytes(b"\xef\xbb\xbfname,age\r\nAda,36\r\n")
            self.assertEqual(csvq.execute("SELECT name", path).rows, (("Ada",),))
            self.assertEqual(csvq.execute("SELECT name", path).columns, ("name",))

    def test_headers_are_stripped_and_values_are_not(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "pad.csv"
            path.write_text('" name ",age\n" Ada ",36\n', encoding="utf-8")
            result = csvq.execute("SELECT name WHERE name = ' Ada '", path)
            self.assertEqual(result.columns, ("name",))
            self.assertEqual(result.rows, ((" Ada ",),))
            self.assertEqual(csvq.execute("SELECT name WHERE name = 'Ada'", path).rows, ())

    def test_blank_records_are_skipped_and_whitespace_is_text(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "gap.csv"
            path.write_text("\nname,age\nAda,36\n\nGrace,45\n", encoding="utf-8")
            result = csvq.execute("SELECT name", path)
            self.assertEqual(result.rows, (("Ada",), ("Grace",)))
            spaced = Path(tmp) / "space.csv"
            spaced.write_text("name\n \n\n", encoding="utf-8")
            self.assertEqual(csvq.execute("SELECT name WHERE name IS NULL", spaced).rows, ())
            self.assertEqual(csvq.execute("SELECT name WHERE name = ' '", spaced).rows, ((" ",),))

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
            self.assertEqual(csvq.render_csv(result), '"last, first",age\nAda,36\n')
        people = csvq.execute(
            "SELECT name, age, city WHERE age >= 40 ORDER BY age DESC",
            FIXTURES / "people.csv",
        )
        self.assertEqual(
            csvq.render_csv(people),
            "name,age,city\nEdsger,72,Eindhoven\nGrace,45,New York\nAlan,41,Manchester\n",
        )
        self.assertNotIn("\r", csvq.render_csv(people))
        self.assertEqual(
            csvq.render_json(csvq.execute("SELECT name WHERE age = 72", FIXTURES / "people.csv")),
            '[\n  {\n    "name": "Edsger"\n  }\n]\n',
        )

    def test_json_uses_null_for_blank_fields(self):
        result = csvq.execute("SELECT name, score, note", FIXTURES / "nulls.csv")
        payload = json.loads(csvq.render_json(result))
        self.assertEqual(payload, [
            {"name": "Ada", "score": "10", "note": None},
            {"name": "Grace", "score": None, "note": "present"},
            {"name": None, "score": "5", "note": "missing-name"},
            {"name": "Alan", "score": "3", "note": "ok"},
        ])
        self.assertIn('"score": null', csvq.render_json(result))
        text = csvq.render_json(csvq.execute(
            "SELECT city, name WHERE age = 36",
            FIXTURES / "people.csv",
        ))
        self.assertLess(text.index('"city"'), text.index('"name"'))
        self.assertEqual(json.loads(text), [{"city": "London", "name": "Ada"}])
        self.assertEqual(csvq.render_json(csvq.execute(
            "SELECT name WHERE age > 100",
            FIXTURES / "people.csv",
        )), "[]\n")
        self.assertEqual(
            csvq.render_csv(csvq.execute("SELECT name, score, note", FIXTURES / "nulls.csv")),
            "name,score,note\nAda,10,\nGrace,,present\n,5,missing-name\nAlan,3,ok\n",
        )

    def test_invalid_fixtures_and_read_errors(self):
        invalid = FIXTURES / "invalid"
        with self.assertRaisesRegex(csvq.QueryError, "empty\\.csv is empty"):
            csvq.execute("SELECT *", invalid / "empty.csv")
        with self.assertRaisesRegex(csvq.QueryError, "duplicate\\.csv:1: duplicate column name: AGE"):
            csvq.execute("SELECT *", invalid / "duplicate.csv")
        with self.assertRaisesRegex(csvq.QueryError, "ragged\\.csv:3: expected 2 fields, found 1"):
            csvq.execute("SELECT *", invalid / "ragged.csv")
        with self.assertRaisesRegex(csvq.QueryError, "unable to parse .*bad_quotes\\.csv"):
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
        with self.assertRaisesRegex(csvq.QueryError, "newline"):
            csvq.execute("SELECT *", FIXTURES / "people.csv", delimiter="\n")
        with self.assertRaisesRegex(csvq.QueryError, "single character"):
            csvq.execute("SELECT *", FIXTURES / "people.csv", delimiter="")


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
            ("SELECT name FROM 'x.csv' LIMIT +1", "LIMIT must be a non-negative integer"),
            ("SELECT name FROM 'x.csv' OFFSET 1", "found OFFSET"),
            ("SELECT name FROM 'x.csv';;", "found ;"),
            ("SELECT name FROM 'missing.csv' GROUP BY count(*)", "GROUP BY cannot contain aggregates"),
            ("SELECT name FROM 'missing.csv' UNION SELECT name", "UNION is not supported"),
            ("SELECT name FROM 'x.csv' RIGHT JOIN 'y.csv' ON name", "only INNER JOIN and LEFT JOIN are supported"),
            ("SELECT name FROM 'x.csv' FULL JOIN 'y.csv' ON name", "only INNER JOIN and LEFT JOIN are supported"),
            ("SELECT name FROM 'x.csv' JOIN 'y.csv'", "expected ON"),
            ("SELECT name FROM 'x.csv' JOIN 'y.csv' ON name > y.name", "JOIN only supports equality"),
            ("SELECT name FROM 'x.csv' JOIN 'y.csv' ON a.name", "qualify both JOIN columns"),
            (
                "SELECT name FROM 'x.csv' JOIN 'y.csv' ON name JOIN 'z.csv' ON name",
                "only one JOIN is supported",
            ),
            ("SELECT count(DISTINCT *) FROM 'x.csv'", "COUNT\\(DISTINCT \\*\\) is not supported"),
            (
                "SELECT city FROM 'x.csv' GROUP BY city ORDER BY city HAVING count(*) > 1",
                "found HAVING",
            ),
            ("SELECT sum(*) FROM 'missing.csv'", "sum\\(\\*\\) is not supported"),
            ("SELECT avg(*) FROM 'missing.csv'", "avg\\(\\*\\) is not supported"),
            ("SELECT name FROM 'missing.csv' WHERE count(*) > 1", "aggregates are not allowed in WHERE"),
            ("SELECT name FROM 'x.csv' WHERE lower(name) = 'a'", "functions are not supported"),
            ("SELECT name WHERE age = 1 FROM 'x.csv'", "found FROM"),
            ("SELECT name ORDER age", "expected BY, found age"),
            ("SELECT name -- comment", "comments are not supported"),
            ("SELECT name FROM 'x.csv' WHERE", "expected a value"),
            ("SELECT name FROM 'x.csv' WHERE name", "expected a comparison, IS NULL, LIKE, or IN"),
            ("SELECT name FROM 'x.csv' WHERE name LIKE name", "expected a string"),
            ("SELECT name FROM 'x.csv' WHERE name IN ()", "expected a literal"),
            ("SELECT name FROM 'x.csv' WHERE name IN (1,)", "expected a literal"),
            ("SELECT name FROM 'x.csv' WHERE name IN (name)", "expected a literal"),
            ('SELECT ""', "quoted identifier is empty"),
            ("SELECT name FROM ''", "FROM path is empty"),
            ("SELECT name WHERE age > @1", "unexpected character '@'"),
            ("SELECT min(*) FROM 'x.csv'", "min\\(\\*\\) is not supported"),
            ("SELECT max(*) FROM 'x.csv'", "max\\(\\*\\) is not supported"),
            ("SELECT name FROM 'x.csv' WHERE (age > 1", "expected '\\)'"),
            ("SELECT name,", "expected a value"),
        ]
        for sql, pattern in cases:
            with self.subTest(sql=sql):
                self.assert_syntax(sql, pattern)

    def test_limit_error_is_reported_before_a_missing_file(self):
        with self.assertRaisesRegex(csvq.QueryError, "LIMIT must be a non-negative integer"):
            csvq.execute("SELECT name FROM 'does-not-exist.csv' LIMIT -1")
        with self.assertRaisesRegex(csvq.QueryError, "OFFSET must be a non-negative integer"):
            csvq.execute("SELECT name FROM 'does-not-exist.csv' LIMIT 1 OFFSET -1")


class CliTests(unittest.TestCase):
    def test_version_help_and_usage(self):
        version = run_cli("--version")
        self.assertEqual(version.returncode, 0)
        self.assertEqual(version.stdout, f"csvq.py {csvq.__version__}\n")
        self.assertEqual(version.stderr, "")
        help_result = run_cli("--help")
        self.assertEqual(help_result.returncode, 0)
        self.assertIn("SELECT", help_result.stdout)
        self.assertIn("WHERE", help_result.stdout)
        self.assertIn("GROUP BY", help_result.stdout)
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
        as_json = run_cli("--json", "SELECT name WHERE city LIKE 'New%'", "people.csv", cwd=FIXTURES)
        self.assertEqual(as_json.returncode, 0, as_json.stderr)
        self.assertEqual(json.loads(as_json.stdout), [{"name": "Grace"}, {"name": "Barbara"}])
        self.assertEqual(
            as_json.stdout,
            '[\n  {\n    "name": "Grace"\n  },\n  {\n    "name": "Barbara"\n  }\n]\n',
        )
        empty = run_cli("SELECT name WHERE age > 100", "people.csv", cwd=FIXTURES)
        self.assertEqual(empty.returncode, 0, empty.stderr)
        self.assertEqual(empty.stdout, "name\n")
        empty_json = run_cli("--json", "SELECT name WHERE age > 100", "people.csv", cwd=FIXTURES)
        self.assertEqual(empty_json.stdout, "[]\n")
        roles = run_cli(
            "--delimiter", ";",
            "SELECT role WHERE name = 'Grace'",
            "semicolon.csv",
            cwd=FIXTURES,
        )
        self.assertEqual(roles.returncode, 0, roles.stderr)
        self.assertEqual(roles.stdout, "role\nscientist\n")

    def test_cli_tab_delimiter_and_unicode(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "tab.csv"
            path.write_text("name\tage\nJosé\t36\n", encoding="utf-8")
            result = run_cli("--delimiter", "\\t", "--json", "SELECT name, age", path)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(json.loads(result.stdout), [{"name": "José", "age": "36"}])
            self.assertIn("José", result.stdout)
            self.assertNotIn("\\u00e9", result.stdout)

    def test_cli_errors_have_no_traceback(self):
        result = run_cli("SELECT missing FROM people.csv", cwd=FIXTURES)
        self.assertEqual(result.returncode, 2)
        self.assertEqual(result.stdout, "")
        self.assertIn("csvq.py: error: unknown column: missing", result.stderr)
        self.assertNotIn("Traceback", result.stderr)
        bad = run_cli("--delimiter", "ab", "SELECT name FROM people.csv", cwd=FIXTURES)
        self.assertEqual(bad.returncode, 2)
        self.assertEqual(bad.stdout, "")
        self.assertIn("delimiter must be a single character", bad.stderr)

    def test_readme_style_invocation_from_repo_root(self):
        relative = (FIXTURES / "people.csv").relative_to(REPO).as_posix()
        result = run_cli(
            f"SELECT name, age, city FROM '{relative}' WHERE age >= 40 ORDER BY age DESC",
            cwd=REPO,
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(
            result.stdout,
            "name,age,city\nEdsger,72,Eindhoven\nGrace,45,New York\nAlan,41,Manchester\n",
        )
        scores = (FIXTURES / "scores.csv").relative_to(REPO).as_posix()
        ranked = run_cli(
            f"SELECT id, score FROM '{scores}' ORDER BY score DESC, id ASC LIMIT 3",
            cwd=REPO,
        )
        self.assertEqual(ranked.returncode, 0, ranked.stderr)
        self.assertEqual(ranked.stdout, "id,score\n2,10\n3,10\n10,10\n")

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
        self.assertIsInstance(payload[0]["mean"], float)
        people = self.query("SELECT sum(people.age) AS total, avg(age) AS mean FROM people")
        self.assertEqual(people.rows, (("227", "45.4"),))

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
        self.assertIsInstance(payload[0]["total"], int)

    def test_group_keys_keep_original_text(self):
        result = self.query("SELECT code, count(*) AS n GROUP BY code", "codes.csv")
        self.assertEqual(result.rows, (("01", "1"), ("1", "1"), ("10", "1")))
        self.assertEqual(result.numeric, (False, True))
        payload = json.loads(csvq.render_json(result))
        self.assertEqual(payload[0], {"code": "01", "n": 1})
        self.assertIsInstance(payload[0]["code"], str)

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
        paired = self.query(
            "SELECT label, score, count(*) AS n GROUP BY label, score",
            "scores.csv",
        )
        self.assertEqual(paired.rows, (
            ("b", "10", "1"),
            ("a", "2", "1"),
            ("c", "10", "1"),
            ("b", "1.5", "1"),
            ("a", "10", "1"),
        ))

    def test_order_by_aggregate_that_is_not_selected(self):
        result = self.query(
            "SELECT city GROUP BY city ORDER BY count(*) DESC, city",
            "people.csv",
        )
        self.assertEqual(result.columns, ("city",))
        self.assertEqual(result.numeric, (False,))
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
        self.assertEqual(empty.numeric, (True, True, True, True))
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
        self.assertEqual(labeled.numeric, (True,))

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
        with self.assertRaisesRegex(csvq.QueryError, "SELECT \\* cannot be combined with GROUP BY"):
            self.query("SELECT * ORDER BY count(*)", "people.csv")
        with self.assertRaisesRegex(
            csvq.QueryError,
            "column age cannot be used in ORDER BY without grouping or aggregating it",
        ):
            self.query("SELECT city, count(*) AS n GROUP BY city ORDER BY age", "people.csv")
        with self.assertRaisesRegex(csvq.QueryError, "duplicate GROUP BY column: city"):
            self.query("SELECT city GROUP BY city, City", "people.csv")
        with self.assertRaisesRegex(csvq.QueryError, "duplicate output column: n"):
            self.query("SELECT count(*) AS n, sum(age) AS n GROUP BY city", "people.csv")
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
        self.assertEqual(result.stderr, "")
        self.assertEqual(json.loads(result.stdout), [
            {"city": "New York", "n": 2},
            {"city": "Eindhoven", "n": 1},
            {"city": "London", "n": 1},
            {"city": "Manchester", "n": 1},
        ])
        self.assertIn('"n": 2', result.stdout)
        self.assertNotIn('"n": "2"', result.stdout)
        csv_result = run_cli(
            "SELECT city, count(*) AS n GROUP BY city ORDER BY n DESC, city LIMIT 1",
            "people.csv",
            cwd=FIXTURES,
        )
        self.assertEqual(csv_result.returncode, 0, csv_result.stderr)
        self.assertEqual(csv_result.stdout, "city,n\nNew York,2\n")
        averages = run_cli(
            "--json",
            "SELECT count(*) AS n, sum(score) AS total, avg(score) AS mean FROM scores.csv",
            cwd=FIXTURES,
        )
        self.assertEqual(averages.returncode, 0, averages.stderr)
        self.assertEqual(json.loads(averages.stdout), [{"n": 5, "total": 33.5, "mean": 6.7}])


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
        plain = self.query("SELECT name, role FROM people JOIN roles ON city")
        self.assertEqual(plain.rows, result.rows)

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
        with self.assertRaisesRegex(csvq.QueryError, "duplicate output column: city"):
            self.query("SELECT people.city, roles.city FROM people INNER JOIN roles ON city")
        with self.assertRaisesRegex(csvq.QueryError, "unknown table: nope"):
            self.query("SELECT nope.name FROM people INNER JOIN roles ON city")
        with self.assertRaisesRegex(csvq.QueryError, "one column from each table"):
            self.query("SELECT name FROM people INNER JOIN roles ON people.name = people.city")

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
        with self.assertRaisesRegex(csvq.QueryError, "must appear in the SELECT DISTINCT list"):
            self.query("SELECT DISTINCT city GROUP BY city ORDER BY count(*)", "people.csv")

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
        cli = run_cli(
            "--json",
            "SELECT city, count(*) AS n GROUP BY city HAVING n > 1",
            "people.csv",
            cwd=FIXTURES,
        )
        self.assertEqual(cli.returncode, 0, cli.stderr)
        self.assertEqual(json.loads(cli.stdout), [{"city": "New York", "n": 2}])
        self.assertIn('"n": 2', cli.stdout)


class LeftJoinTests(unittest.TestCase):
    def query(self, sql, *files, **kwargs):
        kwargs.setdefault("cwd", FIXTURES)
        return csvq.execute(sql, files, **kwargs)

    def test_left_join_keeps_unmatched_left_rows(self):
        result = self.query(
            "SELECT people.name AS person, roles.role AS job "
            "FROM people LEFT JOIN roles ON city ORDER BY person, job",
        )
        self.assertEqual(result.columns, ("person", "job"))
        self.assertEqual(result.rows, (
            ("Ada", "engineer"),
            ("Alan", ""),
            ("Barbara", "mentor"),
            ("Barbara", "scientist"),
            ("Edsger", ""),
            ("Grace", "mentor"),
            ("Grace", "scientist"),
        ))
        missing = self.query(
            "SELECT name FROM people LEFT JOIN roles ON city WHERE role IS NULL ORDER BY name",
        )
        self.assertEqual(missing.rows, (("Alan",), ("Edsger",)))
        counted = self.query(
            "SELECT count(*) AS n FROM people LEFT JOIN roles ON city",
        )
        self.assertEqual(counted.rows, (("7",),))

    def test_left_join_numeric_key_and_alias(self):
        result = self.query(
            "SELECT owner AS person, team AS color "
            "FROM codes LEFT JOIN teams ON code = id ORDER BY person, color",
        )
        self.assertEqual(result.rows, (
            ("Ada", "blue"),
            ("Ada", "red"),
            ("Alan", ""),
            ("Grace", "blue"),
            ("Grace", "red"),
        ))
        payload = json.loads(csvq.render_json(result))
        self.assertEqual(payload[2], {"person": "Alan", "color": None})

    def test_left_join_groups_blank_right_side(self):
        result = self.query(
            "SELECT role AS job, count(*) AS n FROM people "
            "LEFT JOIN roles ON city GROUP BY role ORDER BY n DESC, job",
        )
        self.assertEqual(result.rows, (
            ("mentor", "2"),
            ("scientist", "2"),
            ("", "2"),
            ("engineer", "1"),
        ))


class ExpressionTests(unittest.TestCase):
    def query(self, sql, *files, **kwargs):
        kwargs.setdefault("cwd", FIXTURES)
        return csvq.execute(sql, files, **kwargs)

    def test_min_max_and_count_distinct(self):
        result = self.query(
            "SELECT min(age) AS lo, max(age) AS hi, count(DISTINCT city) AS cities",
            "people.csv",
        )
        self.assertEqual(result.rows, (("33", "72", "4"),))
        self.assertEqual(result.numeric, (False, False, True))
        self.assertEqual(json.loads(csvq.render_json(result)), [{
            "lo": "33", "hi": "72", "cities": 4,
        }])
        scores = self.query(
            "SELECT label, min(score) AS lo, max(score) AS hi, count(DISTINCT score) AS n "
            "GROUP BY label ORDER BY label",
            "scores.csv",
        )
        self.assertEqual(scores.rows, (
            ("a", "2", "10", "2"),
            ("b", "1.5", "10", "2"),
            ("c", "10", "10", "1"),
        ))
        mixed = self.query("SELECT min(value) AS lo, max(value) AS hi", "mixed.csv")
        self.assertEqual(mixed.rows, (("1", "a"),))
        temps = self.query("SELECT min(temp) AS lo, max(temp) AS hi", "temps.csv")
        self.assertEqual(temps.rows, (("-5", "30"),))
        blanks = self.query("SELECT min(score) AS lo, max(score) AS hi", "nulls.csv")
        self.assertEqual(blanks.rows, (("3", "10"),))
        empty = self.query("SELECT min(age) AS lo, max(age) AS hi", "header_only.csv")
        self.assertEqual(empty.rows, (("", ""),))
        self.assertEqual(json.loads(csvq.render_json(empty)), [{"lo": None, "hi": None}])

    def test_arithmetic_precedence_null_and_json(self):
        result = self.query(
            "SELECT age + 1 AS next, age * 2 - 3 AS scaled WHERE name = 'Ada'",
            "people.csv",
        )
        self.assertEqual(result.columns, ("next", "scaled"))
        self.assertEqual(result.rows, (("37", "69"),))
        self.assertEqual(result.numeric, (True, True))
        self.assertEqual(json.loads(csvq.render_json(result)), [{"next": 37, "scaled": 69}])
        self.assertEqual(
            self.query("SELECT name WHERE age + 1 = 37", "people.csv").rows,
            (("Ada",),),
        )
        self.assertEqual(
            self.query("SELECT name WHERE (age + 1) > 72", "people.csv").rows,
            (("Edsger",),),
        )
        self.assertEqual(len(self.query("SELECT name WHERE age > - 1", "people.csv").rows), 5)
        self.assertEqual(
            self.query("SELECT 10 / 4 AS q, -age AS signed WHERE name = 'Ada'", "people.csv").rows,
            (("2.5", "-36"),),
        )
        grouped = self.query(
            "SELECT city, sum(age) + 1 AS total GROUP BY city ORDER BY city",
            "people.csv",
        )
        self.assertEqual(grouped.rows, (
            ("Eindhoven", "73"),
            ("London", "37"),
            ("Manchester", "42"),
            ("New York", "79"),
        ))
        self.assertEqual(grouped.numeric, (False, True))
        with self.assertRaisesRegex(csvq.QueryError, "division by zero"):
            self.query("SELECT age / 0", "people.csv")
        with self.assertRaisesRegex(csvq.QueryError, "'Ada' is not a number"):
            self.query("SELECT name + 1", "people.csv")
        with self.assertRaisesRegex(csvq.QueryError, "must appear in GROUP BY or an aggregate"):
            self.query("SELECT age + 1, count(*)", "people.csv")

    def test_string_concat_preserves_text_and_nulls(self):
        result = self.query(
            "SELECT name || ' (' || city || ')' WHERE age = 36",
            "people.csv",
        )
        self.assertEqual(result.columns, ("name || ' (' || city || ')'",))
        self.assertEqual(result.rows, (("Ada (London)",),))
        self.assertEqual(
            self.query("SELECT code || '!' AS tag WHERE owner = 'Ada'", "codes.csv").rows,
            (("01!",),),
        )
        self.assertEqual(
            self.query("SELECT name || '!' AS tag WHERE name IS NULL", "nulls.csv").rows,
            (("",),),
        )
        self.assertEqual(
            self.query(
                "SELECT (1 + 2) || 'x' AS tag",
                "people.csv",
            ).rows[0],
            ("3x",),
        )
        ordered = self.query(
            "SELECT name ORDER BY age + 1 DESC LIMIT 1",
            "people.csv",
        )
        self.assertEqual(ordered.rows, (("Edsger",),))

    def test_format_table_csv_and_json(self):
        table = run_cli(
            "--format", "table",
            "SELECT name, age WHERE age >= 72",
            "people.csv",
            cwd=FIXTURES,
        )
        self.assertEqual(table.returncode, 0, table.stderr)
        self.assertEqual(table.stdout, "name    age\n------  ---\nEdsger  72\n")
        empty = run_cli(
            "--format", "table",
            "SELECT name WHERE age > 100",
            "people.csv",
            cwd=FIXTURES,
        )
        self.assertEqual(empty.stdout, "name\n----\n")
        as_csv = run_cli(
            "--format", "csv",
            "SELECT name WHERE age >= 72",
            "people.csv",
            cwd=FIXTURES,
        )
        self.assertEqual(as_csv.stdout, "name\nEdsger\n")
        as_json = run_cli(
            "--format", "json",
            "SELECT age + 1 AS next WHERE name = 'Ada'",
            "people.csv",
            cwd=FIXTURES,
        )
        self.assertEqual(json.loads(as_json.stdout), [{"next": 37}])
        conflict = run_cli(
            "--json", "--format", "csv",
            "SELECT name FROM people.csv",
            cwd=FIXTURES,
        )
        self.assertEqual(conflict.returncode, 2)
        self.assertIn("conflicts with --format", conflict.stderr)
        self.assertEqual(conflict.stdout, "")
        bogus = run_cli("--format", "xml", "SELECT name FROM people.csv", cwd=FIXTURES)
        self.assertEqual(bogus.returncode, 2)
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "note.csv"
            path.write_text('note\n"line\nbreak"\n', encoding="utf-8")
            rendered = run_cli("--format", "table", "SELECT note", path)
            self.assertEqual(rendered.returncode, 0, rendered.stderr)
            self.assertIn("line\\nbreak", rendered.stdout)
            self.assertEqual(rendered.stdout.count("\n"), 3)


class OrderAndHeaderlessTests(unittest.TestCase):
    def test_several_sort_keys_choose_numeric_or_text(self):
        ranked = csvq.execute(
            "SELECT id, score ORDER BY score DESC, id ASC LIMIT 2 OFFSET 1",
            FIXTURES / "scores.csv",
        )
        self.assertEqual(ranked.rows, (("3", "10"), ("10", "10")))
        text = csvq.execute(
            "SELECT value ORDER BY value ASC",
            FIXTURES / "mixed.csv",
        )
        self.assertEqual(text.rows, (("1",), ("10",), ("2",), ("a",)))
        numeric = csvq.execute(
            "SELECT value WHERE value != 'a' ORDER BY value DESC",
            FIXTURES / "mixed.csv",
        )
        self.assertEqual(numeric.rows, (("10",), ("2",), ("1",)))
        signed = csvq.execute(
            "SELECT city ORDER BY temp ASC, city DESC",
            FIXTURES / "temps.csv",
        )
        self.assertEqual(signed.rows, (("Oslo",), ("Reykjavik",), ("Cairo",)))

    def test_header_less_keeps_the_first_row_and_sorts_it(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            data = root / "data.csv"
            data.write_text("10,b\n2,a\n10,a\n1,c\n", encoding="utf-8")
            result = csvq.execute(
                "SELECT c1 AS id, c2 AS tag ORDER BY c1 DESC, tag ASC LIMIT 2 OFFSET 1",
                data,
                header=False,
            )
            self.assertEqual(result.columns, ("id", "tag"))
            self.assertEqual(result.rows, (("10", "b"), ("2", "a")))
            star = csvq.execute("SELECT * LIMIT 1", data, header=False)
            self.assertEqual(star.columns, ("c1", "c2"))
            self.assertEqual(star.rows, (("10", "b"),))
            spaced = root / "spaced.csv"
            spaced.write_text("  Ada  ,36\n", encoding="utf-8")
            kept = csvq.execute("SELECT c1 WHERE c1 = '  Ada  '", spaced, header=False)
            self.assertEqual(kept.rows, (("  Ada  ",),))
            ragged = root / "ragged.csv"
            ragged.write_text("Ada,36\nGrace\n", encoding="utf-8")
            with self.assertRaisesRegex(csvq.QueryError, "ragged.csv:2: expected 2 fields, found 1"):
                csvq.execute("SELECT c1", ragged, header=False)

    def test_header_less_join_and_cli(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            people = root / "plain.csv"
            jobs = root / "jobs.csv"
            people.write_text(
                "Ada,36,London\nGrace,45,New York\nAlan,41,Manchester\n",
                encoding="utf-8",
            )
            jobs.write_text("London,engineer\n", encoding="utf-8")
            result = csvq.execute(
                "SELECT plain.c1 AS name, plain.c2 AS age, jobs.c2 AS job "
                "FROM plain LEFT JOIN jobs ON plain.c3 = jobs.c1 "
                "ORDER BY age DESC",
                header=False,
                cwd=root,
            )
            self.assertEqual(result.columns, ("name", "age", "job"))
            self.assertEqual(result.rows, (
                ("Grace", "45", ""),
                ("Alan", "41", ""),
                ("Ada", "36", "engineer"),
            ))
            cli = run_cli(
                "--header-less", "--format", "json",
                'SELECT c1 AS name, c2 AS "home city" ORDER BY name LIMIT 1',
                people,
            )
            self.assertEqual(cli.returncode, 0, cli.stderr)
            self.assertEqual(json.loads(cli.stdout), [{"name": "Ada", "home city": "36"}])
            empty = root / "empty.csv"
            empty.write_text("", encoding="utf-8")
            failed = run_cli("--header-less", "SELECT c1", empty)
            self.assertEqual(failed.returncode, 2)
            self.assertEqual(failed.stdout, "")
            self.assertIn("empty.csv is empty", failed.stderr)
        help_result = run_cli("--help")
        self.assertIn("--header-less", help_result.stdout)
        self.assertIn("ORDER BY", help_result.stdout)
        self.assertIn("LIMIT", help_result.stdout)


class WhereClauseTests(unittest.TestCase):
    def query(self, sql, *files, **kwargs):
        kwargs.setdefault("cwd", FIXTURES)
        return csvq.execute(sql, files, **kwargs)

    def test_and_or_not_like_and_in_with_parentheses(self):
        # AND binds tighter than OR, so the IN term is grouped with the age test.
        self.assertEqual(
            self.query(
                "SELECT name WHERE city LIKE 'New%' "
                "OR name IN ('Ada', 'Grace') AND age < 40",
                "people.csv",
            ).rows,
            (("Ada",), ("Grace",), ("Barbara",)),
        )
        self.assertEqual(
            self.query(
                "SELECT name WHERE (city LIKE 'New%' OR name IN ('Ada', 'Grace')) "
                "AND age < 40",
                "people.csv",
            ).rows,
            (("Ada",), ("Barbara",)),
        )
        self.assertEqual(
            self.query(
                "SELECT name WHERE NOT (city LIKE 'New%' OR name IN ('Ada', 'Alan'))",
                "people.csv",
            ).rows,
            (("Edsger",),),
        )
        self.assertEqual(
            self.query(
                "SELECT name WHERE NOT name IN ('Ada', 'Grace') AND city LIKE '%n'",
                "people.csv",
            ).rows,
            (("Edsger",),),
        )
        self.assertEqual(
            self.query(
                "SELECT name WHERE (city) LIKE 'New%' AND name NOT IN ('Grace')",
                "people.csv",
            ).rows,
            (("Barbara",),),
        )
        cli = run_cli(
            "--format", "csv",
            "SELECT name WHERE NOT (city LIKE 'New%' OR name IN ('Ada', 'Alan')) "
            "ORDER BY name",
            "people.csv",
            cwd=FIXTURES,
        )
        self.assertEqual(cli.returncode, 0, cli.stderr)
        self.assertEqual(cli.stdout, "name\nEdsger\n")


if __name__ == "__main__":
    unittest.main()
