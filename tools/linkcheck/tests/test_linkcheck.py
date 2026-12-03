from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


TOOL_DIR = Path(__file__).resolve().parents[1]
FIXTURES = Path(__file__).resolve().parent / "fixtures"
sys.path.insert(0, str(TOOL_DIR))

import linkcheck


class LinkcheckTests(unittest.TestCase):
    def run_cli(self, *args, cwd=None):
        return subprocess.run(
            [sys.executable, str(TOOL_DIR / "linkcheck.py"), *map(str, args)],
            cwd=cwd, capture_output=True, text=True, check=False,
        )

    def test_valid_markdown_syntax_and_ignored_content(self):
        count, broken = linkcheck.scan(FIXTURES / "valid")
        self.assertEqual(count, 3)
        self.assertEqual(broken, [])

    def test_all_broken_destinations_are_reported(self):
        count, broken = linkcheck.scan(FIXTURES / "broken")
        self.assertEqual(count, 1)
        self.assertEqual(
            [link.target for link in broken],
            ["missing.md", "missing.png", "missing-reference.md",
             "missing%20file.md?raw=1#heading", "../missing-parent.md"],
        )
        self.assertTrue(all(link.source == FIXTURES / "broken/index.md" for link in broken))
        self.assertEqual(broken[3].resolved, FIXTURES / "broken/missing file.md")

    def test_github_heading_slugs_and_encoded_links(self):
        count, broken = linkcheck.scan(FIXTURES / "anchors/valid")
        self.assertEqual(count, 2)
        self.assertEqual(broken, [])

    def test_fenced_headings_are_not_anchors_and_fragments_are_case_sensitive(self):
        count, broken = linkcheck.scan(FIXTURES / "anchors/broken")
        self.assertEqual(count, 1)
        self.assertEqual(
            [link.fragment for link in broken],
            ["absent", "Existing", "absent", "ghost-backtick", "ghost-tilde",
             "ghost-long-fence", "ghost-indented", "ghost-comment", None],
        )
        self.assertEqual(broken[-1].resolved.name, "missing file.md")

    def test_encoded_paths_and_fragments_are_decoded_exactly_once(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "café %20.md").write_text("# Café\n", encoding="utf-8")
            (root / "index.md").write_text(
                "[Valid](caf%C3%A9%20%2520.md#caf%C3%A9)\n"
                "[Wrong fragment](caf%C3%A9%20%2520.md#caf%25C3%25A9)\n",
                encoding="utf-8",
            )
            count, broken = linkcheck.scan(root)
            self.assertEqual(count, 2)
            self.assertEqual(len(broken), 1)
            self.assertEqual(broken[0].resolved, root / "café %20.md")
            self.assertEqual(broken[0].fragment, "caf%C3%A9")

    def test_anchor_cli_exit_status_and_diagnostics(self):
        valid = self.run_cli(FIXTURES / "anchors/valid")
        self.assertEqual(valid.returncode, 0, valid.stderr)
        result = self.run_cli(FIXTURES / "anchors/broken")
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertIn("index.md: #absent -> missing anchor #absent in ", result.stdout)
        self.assertIn("Checked 1 Markdown files; 9 broken relative link(s).", result.stdout)

    def test_recursive_discovery_includes_hidden_and_uppercase_files(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for name in (".hidden/one.MD", "nested/two.MARKDOWN", ".git/ignored.md"):
                path = root / name
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text("[Broken](missing.md)", encoding="utf-8")
            (root / "ignored.txt").write_text("[Broken](missing.md)", encoding="utf-8")
            count, broken = linkcheck.scan(root)
            self.assertEqual(count, 2)
            self.assertEqual(len(broken), 2)

    def test_valid_cli_exit_status_and_summary(self):
        result = self.run_cli(FIXTURES / "valid")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout, "Checked 3 Markdown files; 0 broken relative link(s).\n")

    def test_broken_cli_exit_status_and_diagnostics(self):
        result = self.run_cli(FIXTURES / "broken")
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertIn("index.md: missing.md -> missing ", result.stdout)
        self.assertIn("Checked 1 Markdown files; 5 broken relative link(s).", result.stdout)
        self.assertEqual(len(result.stdout.splitlines()), 6)

    def test_default_root_is_independent_of_working_directory(self):
        with tempfile.TemporaryDirectory() as directory:
            result = self.run_cli(cwd=directory)
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertIn("tools/linkcheck/tests/fixtures/broken/index.md: missing.md", result.stdout)

    def test_missing_root_is_a_usage_error(self):
        result = self.run_cli(FIXTURES / "does-not-exist")
        self.assertEqual(result.returncode, 2)
        self.assertIn("not a directory:", result.stderr)

    def test_invalid_encoding_is_a_read_error(self):
        with tempfile.TemporaryDirectory() as directory:
            (Path(directory) / "invalid.md").write_bytes(b"\xff")
            result = self.run_cli(directory)
        self.assertEqual(result.returncode, 2)
        self.assertIn("Unable to scan", result.stderr)
        self.assertNotIn("Traceback", result.stderr)


if __name__ == "__main__":
    unittest.main()
