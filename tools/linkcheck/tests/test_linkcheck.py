import json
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
            cwd=cwd, capture_output=True, text=True, check=False, timeout=30,
        )

    def test_valid_markdown_syntax_and_ignored_content(self):
        count, broken = linkcheck.scan(FIXTURES / "valid")
        self.assertEqual(count, 3)
        self.assertEqual(broken, [])

    def parsing_fixture_targets(self, name):
        source = FIXTURES / "parsing/passing" / name
        parser = linkcheck.MarkdownIt("commonmark")
        return list(linkcheck.link_targets(parser.parse(source.read_text(encoding="utf-8"))))

    def test_multiline_links_images_and_container_blocks(self):
        self.assertEqual(self.parsing_fixture_targets("multiline.md"), [
            "../../valid/target.md#heading", "../../valid/assets/icon.svg",
            "../assets/file(one(two)).txt", "../../valid/assets/space%20name.txt",
        ])

    def test_reference_labels_definitions_and_reference_images(self):
        self.assertEqual(self.parsing_fixture_targets("references.md"), [
            "../../valid/assets/space%20name.txt", "../../valid/target.md#heading",
            "../assets/file(one(two)).txt", "../../valid/assets/space%20name.txt",
            "../../valid/assets/icon.svg", "../../valid/assets/space%20name.txt",
            "../../valid/assets/icon.svg",
        ])

    def test_escaped_punctuation_and_nested_parentheses(self):
        self.assertEqual(self.parsing_fixture_targets("escaped.md"), [
            "../assets/file(one(two)).txt", "../assets/file(one(two)).txt",
            "../assets/brackets%5Bone%5D!.txt", "../assets/file(one(two)).txt",
            "../../valid/target.md",
        ])

    def test_image_alt_text_is_not_checked_as_links_or_images(self):
        self.assertEqual(self.parsing_fixture_targets("images.md"), [
            "../../valid/assets/icon.svg", "../../valid/target.md#heading",
            "../../valid/assets/icon.svg", "../../valid/assets/icon.svg",
        ])

    def test_complex_parsing_fixtures_through_cli(self):
        valid = self.run_cli("--json", FIXTURES / "parsing/passing")
        self.assertEqual(valid.returncode, 0, valid.stdout + valid.stderr)
        self.assertEqual(json.loads(valid.stdout), {
            "checked_files": 4, "broken_links": [], "errors": [],
            "summary": {"scanned_files": 4, "broken_links": 0},
        })
        result = self.run_cli("--json", FIXTURES / "parsing/broken")
        self.assertEqual(result.returncode, 1, result.stderr)
        report = json.loads(result.stdout)
        self.assertEqual(report["checked_files"], 1)
        self.assertEqual(report["errors"], [])
        self.assertEqual([link["target"] for link in report["broken_links"]], [
            "missing-multiline.md", "missing-reference(one(two)).md",
            "missing-collapsed.md", "missing-shortcut.md", "missing!file(one).md",
            "missing(one(two(three))).md", "missing-image(one(two)).svg",
            "missing-reference-image.svg", "missing-wrapper.md", "missing-thumbnail.svg",
            "#missing-anchor",
        ])
        self.assertTrue(all(link["source"] == "index.md" for link in report["broken_links"]))
        self.assertEqual(report["broken_links"][-1]["kind"], "missing_anchor")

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
        self.assertIn("index.md:3: #absent -> missing anchor #absent in ", result.stdout)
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
        self.assertIn("index.md:3: missing.md -> missing file missing.md", result.stdout)
        self.assertIn("Checked 1 Markdown files; 5 broken relative link(s).", result.stdout)
        self.assertEqual(len(result.stdout.splitlines()), 6)

    def test_default_root_is_independent_of_working_directory(self):
        with tempfile.TemporaryDirectory() as directory:
            result = self.run_cli(cwd=directory)
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertIn("tools/linkcheck/tests/fixtures/broken/index.md:3: missing.md", result.stdout)

    def test_missing_root_is_a_usage_error(self):
        result = self.run_cli(FIXTURES / "does-not-exist")
        self.assertEqual(result.returncode, 2)
        self.assertIn("not a Markdown file or directory:", result.stderr)

    def test_invalid_encoding_is_a_read_error(self):
        with tempfile.TemporaryDirectory() as directory:
            (Path(directory) / "invalid.md").write_bytes(b"\xff")
            result = self.run_cli(directory)
        self.assertEqual(result.returncode, 2)
        self.assertIn("Unable to scan", result.stderr)
        self.assertIn("invalid.md", result.stderr)
        self.assertNotIn("Traceback", result.stderr)

    def test_json_success_and_broken_link_exit_codes(self):
        valid = self.run_cli("--json", FIXTURES / "valid")
        self.assertEqual(valid.returncode, 0, valid.stderr)
        self.assertEqual(valid.stderr, "")
        self.assertEqual(json.loads(valid.stdout), {
            "checked_files": 3, "broken_links": [], "errors": [],
            "summary": {"scanned_files": 3, "broken_links": 0},
        })
        broken = self.run_cli("--json", FIXTURES / "anchors/broken")
        self.assertEqual(broken.returncode, 1, broken.stderr)
        report = json.loads(broken.stdout)
        self.assertEqual(report["checked_files"], 1)
        self.assertEqual(report["errors"], [])
        self.assertEqual(len(report["broken_links"]), 9)
        self.assertEqual(report["broken_links"][0], {
            "source": "index.md", "target": "#absent", "resolved": "index.md",
            "fragment": "absent", "kind": "missing_anchor",
            "line": 3, "suggestion": None,
        })
        self.assertEqual(report["broken_links"][-1], {
            "source": "index.md", "target": "missing%20file.md#absent",
            "resolved": "missing file.md", "fragment": None, "kind": "missing_file",
            "line": 3, "suggestion": None,
        })

    def test_output_is_deterministic_across_creation_order_and_checkout_paths(self):
        reports = []
        with tempfile.TemporaryDirectory() as directory:
            names = ["z.md", "docs/a.md"]
            for index, order in enumerate((names, list(reversed(names)))):
                root = Path(directory) / str(index)
                for name in order:
                    path = root / name
                    path.parent.mkdir(parents=True, exist_ok=True)
                    path.write_text("[First](z-missing.md) [Second](a-missing.md)", encoding="utf-8")
                result = self.run_cli("--json", root)
                self.assertEqual(result.returncode, 1, result.stderr)
                self.assertEqual(result.stderr, "")
                reports.append(result.stdout)
                self.assertEqual(result.stdout, self.run_cli("--json", root).stdout)
                text = self.run_cli(root)
                self.assertEqual(text.stdout, self.run_cli(root).stdout)
        self.assertEqual(reports[0], reports[1])
        links = json.loads(reports[0])["broken_links"]
        self.assertEqual([link["source"] for link in links], ["docs/a.md"] * 2 + ["z.md"] * 2)
        self.assertEqual([link["target"] for link in links], ["z-missing.md", "a-missing.md"] * 2)

    def test_single_file_target_and_repeatable_file_directory_filters(self):
        result = self.run_cli("--json", FIXTURES / "valid/index.md")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads(result.stdout)["checked_files"], 1)
        result = self.run_cli(
            "--json", FIXTURES, "--include", "valid/", "--include", "broken/index.md",
            "--exclude", "broken/", "--exclude", "nested/",
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads(result.stdout)["checked_files"], 4)
        # A slash-qualified pattern is relative to the selected root.
        result = self.run_cli("--json", FIXTURES, "--include", "valid/*.md", "--exclude", "index.md")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads(result.stdout)["checked_files"], 1)

    def test_ignored_and_excluded_directories_are_pruned_before_reading(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for name in (".git", ".hg", ".svn", ".venv", "venv", "node_modules",
                         "__pycache__", "nested/node_modules", "custom-output"):
                path = root / name / "invalid.md"
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(b"\xff")
            (root / "visible.md").write_text("# Visible", encoding="utf-8")
            (root / ".hidden.md").write_text("# Hidden", encoding="utf-8")
            result = self.run_cli("--json", root, "--include", "*.md", "--exclude", "custom-output/")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads(result.stdout), {
            "checked_files": 2, "broken_links": [], "errors": [],
            "summary": {"scanned_files": 2, "broken_links": 0},
        })

    def test_filters_do_not_disable_destination_anchor_validation(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "docs").mkdir()
            (root / "docs/target.md").write_text("# Present\n[Ignored](missing.md)", encoding="utf-8")
            (root / "index.md").write_text(
                "[Valid](docs/target.md#present) [Broken](docs/target.md#absent)", encoding="utf-8",
            )
            result = self.run_cli("--json", root, "--include", "index.md", "--exclude", "docs/")
        self.assertEqual(result.returncode, 1, result.stderr)
        report = json.loads(result.stdout)
        self.assertEqual(report["checked_files"], 1)
        self.assertEqual(len(report["broken_links"]), 1)
        self.assertEqual(report["broken_links"][0]["target"], "docs/target.md#absent")

    def test_normalized_excludes_preserve_paths_with_duplicate_filenames(self):
        for pattern in ("./broken//./index.md", "broken/unused/../index.md",
                        "broken\\index.md", "/broken/index.md"):
            with self.subTest(pattern=pattern):
                result = self.run_cli(
                    "--json", FIXTURES, "--include", "broken/index.md",
                    "--include", "anchors/broken/index.md", "--exclude", pattern,
                )
                self.assertEqual(result.returncode, 1, result.stderr)
                report = json.loads(result.stdout)
                self.assertEqual(report["checked_files"], 1)
                self.assertEqual(len(report["broken_links"]), 9)
                self.assertEqual({link["source"] for link in report["broken_links"]},
                                 {"anchors/broken/index.md"})

    def test_root_anchored_and_basename_excludes_have_distinct_scopes(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "nested").mkdir()
            for name in ("README.md", "nested/README.md"):
                (root / name).write_text("[Broken](missing.md)", encoding="utf-8")
            for pattern in ("./README.md", "/README.md", ".\\README.md"):
                with self.subTest(pattern=pattern):
                    result = self.run_cli("--json", root, "--exclude", pattern)
                    self.assertEqual(result.returncode, 1, result.stderr)
                    report = json.loads(result.stdout)
                    self.assertEqual(report["checked_files"], 1)
                    self.assertEqual(report["broken_links"][0]["source"], "nested/README.md")
            for pattern in ("README.md", "."):
                result = self.run_cli("--json", root, "--exclude", pattern)
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertEqual(json.loads(result.stdout)["checked_files"], 0)
            # A trailing slash must not exclude a file with the same name.
            result = self.run_cli("--json", root, "--exclude", "./README.md/")
            self.assertEqual(result.returncode, 1, result.stderr)
            self.assertEqual(json.loads(result.stdout)["checked_files"], 2)

    def test_generated_directory_ignores_apply_at_any_depth(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for name in ("build", "dist", "target", "vendor", "coverage", ".cache", ".next",
                         ".nuxt", ".output", ".svelte-kit", ".pytest_cache", ".mypy_cache",
                         ".ruff_cache", ".tox", ".nox"):
                for parent in (root, root / "nested"):
                    path = parent / name / "invalid.md"
                    path.parent.mkdir(parents=True, exist_ok=True)
                    path.write_bytes(b"\xff")
            for name in ("build.md", "builder/README.md", "dist-docs/README.md"):
                path = root / name
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text("# Source documentation", encoding="utf-8")
            result = self.run_cli("--json", root, "--include", "*")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads(result.stdout), {
            "checked_files": 3, "broken_links": [], "errors": [],
            "summary": {"scanned_files": 3, "broken_links": 0},
        })

    def test_duplicate_filenames_keep_separate_anchors_and_relative_paths(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "one").mkdir()
            (root / "two").mkdir()
            (root / "one/README.md").write_text(
                "# One\n[Peer](../two/./README.md#two)", encoding="utf-8",
            )
            (root / "two/README.md").write_text(
                "# Two\n[Local](../two/README.md#two) [Wrong](./README.md#one)", encoding="utf-8",
            )
            result = self.run_cli("--json", root)
        self.assertEqual(result.returncode, 1, result.stderr)
        report = json.loads(result.stdout)
        self.assertEqual(report["checked_files"], 2)
        self.assertEqual(report["broken_links"], [{
            "source": "two/README.md", "target": "./README.md#one", "resolved": "two/README.md",
            "fragment": "one", "kind": "missing_anchor",
            "line": 2, "suggestion": None,
        }])

    def test_explicit_html_anchors_ignore_code_comments_and_image_alt_text(self):
        source = FIXTURES / "anchors/valid/Heading guide #1?.MD"
        _, anchors = linkcheck.load_document(source, linkcheck.MarkdownIt("commonmark"), {})
        self.assertTrue({"manual-anchor", "legacy-anchor", "entity&anchor", "quoted>anchor",
                         "inline-anchor"}.issubset(anchors))
        self.assertTrue({"code-only", "comment-only", "alt-only"}.isdisjoint(anchors))

    def test_diagnostics_locate_reference_usage_and_suggest_similar_anchors(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "index.md").write_text(
                '# Existing\n\n[Reference][missing]\n\n[Typo](#Existing)\n\n'
                '[missing]: absent.md\n', encoding="utf-8",
            )
            result = self.run_cli("--json", root)
            text = self.run_cli(root)
        self.assertEqual(result.returncode, 1, result.stderr)
        report = json.loads(result.stdout)
        self.assertEqual([link["line"] for link in report["broken_links"]], [3, 5])
        self.assertIsNone(report["broken_links"][0]["suggestion"])
        self.assertEqual(report["broken_links"][1]["suggestion"], "existing")
        self.assertIn("index.md:3: absent.md -> missing file absent.md", text.stdout)
        self.assertIn("index.md:5: #Existing -> missing anchor #Existing in index.md; "
                      "did you mean #existing?", text.stdout)

    def test_multiline_diagnostic_line_is_start_of_containing_block(self):
        source = FIXTURES / "parsing/broken/index.md"
        broken = list(linkcheck.check_file(source, linkcheck.MarkdownIt("commonmark")))
        self.assertTrue(broken)
        self.assertEqual({link.line for link in broken}, {3})

    def test_directory_symlinks_are_not_scanned_but_link_destinations_are_checked(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory) / "repo"
            external = Path(directory) / "external"
            root.mkdir()
            external.mkdir()
            (external / "invalid.md").write_bytes(b"\xff")
            (external / "target.md").write_text("# External", encoding="utf-8")
            (root / "linked").symlink_to(external, target_is_directory=True)
            (root / "loop").symlink_to(root, target_is_directory=True)
            (root / "README.md").write_text("[Valid](linked/target.md#external)", encoding="utf-8")
            result = self.run_cli("--json", root)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads(result.stdout)["checked_files"], 1)

    def test_file_symlink_uses_alias_location_in_directory_and_single_file_scans(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "source").mkdir()
            (root / "docs").mkdir()
            (root / "source/original.md").write_text("[Local](target.md#local)", encoding="utf-8")
            (root / "source/target.md").write_text("# Physical", encoding="utf-8")
            (root / "docs/target.md").write_text("# Local", encoding="utf-8")
            alias = root / "docs/alias.md"
            alias.symlink_to("../source/original.md")
            for target, count in ((root / "docs", 2), (alias, 1)):
                with self.subTest(target=target):
                    result = self.run_cli("--json", target)
                    self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
                    self.assertEqual(json.loads(result.stdout)["checked_files"], count)
            result = self.run_cli("--json", alias, "--exclude", "./alias.md")
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(json.loads(result.stdout)["checked_files"], 0)

    def test_broken_and_cyclic_symlink_destinations_are_broken_links(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "dangling.txt").symlink_to("missing.txt")
            (root / "cycle.txt").symlink_to("cycle.txt")
            (root / "index.md").write_text(
                "[Dangling](dangling.txt) [Cycle](cycle.txt)", encoding="utf-8",
            )
            result = self.run_cli("--json", root)
        self.assertEqual(result.returncode, 1, result.stderr)
        report = json.loads(result.stdout)
        self.assertEqual([link["resolved"] for link in report["broken_links"]],
                         ["dangling.txt", "cycle.txt"])

    def test_unreadable_symlink_sources_return_error_without_traceback(self):
        for destination in ("missing.md", "alias.md"):
            with self.subTest(destination=destination), tempfile.TemporaryDirectory() as directory:
                root = Path(directory)
                alias = root / "alias.md"
                alias.symlink_to(destination)
                for target in (root, alias):
                    result = self.run_cli("--json", target)
                    self.assertEqual(result.returncode, 2)
                    self.assertEqual(result.stderr, "")
                    self.assertEqual(len(json.loads(result.stdout)["errors"]), 1)

    def test_invalid_exclude_patterns_return_error(self):
        for pattern in ("", "../README.md", "docs/../../README.md"):
            with self.subTest(pattern=pattern):
                result = self.run_cli("--json", FIXTURES, "--exclude", pattern)
                self.assertEqual(result.returncode, 2)
                self.assertEqual(len(json.loads(result.stdout)["errors"]), 1)

    def test_empty_filter_selection_is_successful(self):
        for args in (("--include", "nothing/*.md"), ("--exclude", "*")):
            with self.subTest(args=args):
                result = self.run_cli("--json", FIXTURES, *args)
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertEqual(json.loads(result.stdout), {
                    "checked_files": 0, "broken_links": [], "errors": [],
                    "summary": {"scanned_files": 0, "broken_links": 0},
                })

    def test_json_usage_and_read_errors_exit_two(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "invalid.md").write_bytes(b"\xff")
            (root / "not-markdown.txt").write_text("text", encoding="utf-8")
            for args in ((root / "missing",), (root / "not-markdown.txt",), (root,),
                         ("--unknown-option",), ("--include",)):
                with self.subTest(args=args):
                    result = self.run_cli("--json", *args)
                    self.assertEqual(result.returncode, 2)
                    self.assertEqual(result.stderr, "")
                    report = json.loads(result.stdout)
                    self.assertIsNone(report["checked_files"])
                    self.assertEqual(report["broken_links"], [])
                    self.assertEqual(len(report["errors"]), 1)

    def test_summary_and_verbose_trace_preserve_both_formats_and_exit_codes(self):
        cases = [
            (FIXTURES / "valid", (), 0, 3, 0,
             [("index.md", 0), ("nested/page.markdown", 0), ("target.md", 0)]),
            (FIXTURES / "broken", (), 1, 1, 5, [("index.md", 5)]),
            (FIXTURES / "anchors/broken", (), 1, 1, 9, [("index.md", 9)]),
            (FIXTURES / "valid/target.md", (), 0, 1, 0, [("target.md", 0)]),
            (FIXTURES / "valid", ("--exclude", "*"), 0, 0, 0, []),
        ]
        for root, filters, status, files, broken, trace in cases:
            for output_format in ((), ("--json",)):
                with self.subTest(root=root, filters=filters, format=output_format):
                    quiet = self.run_cli(root, *filters, *output_format)
                    verbose = self.run_cli(root, *filters, *output_format, "--verbose")
                    self.assertEqual(quiet.returncode, status, quiet.stderr)
                    self.assertEqual(verbose.returncode, status, verbose.stderr)
                    self.assertEqual(quiet.stdout, verbose.stdout)
                    self.assertEqual(quiet.stderr, "")
                    self.assertEqual(verbose.stderr, "".join(
                        f"[scan] {source}: {count} broken link(s)\n" for source, count in trace
                    ))
                    if output_format:
                        report = json.loads(verbose.stdout)
                        self.assertEqual(report["summary"], {
                            "scanned_files": files, "broken_links": broken,
                        })
                        self.assertEqual(report["checked_files"], files)
                        self.assertEqual(len(report["broken_links"]), broken)
                        self.assertEqual(report["errors"], [])
                    else:
                        self.assertEqual(verbose.stdout.splitlines()[-1],
                                         f"Checked {files} Markdown files; {broken} broken relative link(s).")

    def test_summary_counts_occurrences_and_only_selected_source_files(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "ignored").mkdir()
            (root / "ignored/target.md").write_text("# Existing", encoding="utf-8")
            (root / "index.md").write_text(
                "[Valid](ignored/target.md#existing) [Broken](ignored/target.md#absent)\n"
                "[Duplicate one](missing.md) [Duplicate two](missing.md)", encoding="utf-8",
            )
            for output_format in ((), ("--json",)):
                with self.subTest(format=output_format):
                    result = self.run_cli(root, "--exclude", "ignored/", "-v", *output_format)
                    self.assertEqual(result.returncode, 1, result.stderr)
                    self.assertEqual(result.stderr, "[scan] index.md: 3 broken link(s)\n")
                    if output_format:
                        self.assertEqual(json.loads(result.stdout)["summary"], {
                            "scanned_files": 1, "broken_links": 3,
                        })
                    else:
                        self.assertIn("Checked 1 Markdown files; 3 broken relative link(s).", result.stdout)

    def test_verbose_read_failure_keeps_unknown_totals_and_exit_two(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "a.md").write_text("[Broken](missing.md)", encoding="utf-8")
            (root / "z-invalid.md").write_bytes(b"\xff")
            for output_format in ((), ("--json",)):
                with self.subTest(format=output_format):
                    quiet = self.run_cli(root, *output_format)
                    verbose = self.run_cli(root, *output_format, "--verbose")
                    self.assertEqual(quiet.returncode, 2)
                    self.assertEqual(verbose.returncode, 2)
                    self.assertEqual(quiet.stdout, verbose.stdout)
                    self.assertEqual(verbose.stderr,
                                     "[scan] a.md: 1 broken link(s)\n"
                                     "[scan] z-invalid.md: scan failed\n" + quiet.stderr)
                    if output_format:
                        report = json.loads(verbose.stdout)
                        self.assertEqual(report["summary"], {"scanned_files": None, "broken_links": None})
                        self.assertIsNone(report["checked_files"])
                        self.assertEqual(report["broken_links"], [])
                        self.assertEqual(len(report["errors"]), 1)
                    else:
                        self.assertEqual(verbose.stdout, "")
                        self.assertIn("Unable to scan", verbose.stderr)

    def test_verbose_usage_errors_preserve_exit_two_without_scan_trace(self):
        for output_format in ((), ("--json",)):
            for args in ((FIXTURES / "missing",), ("--unknown-option",), ("--exclude",)):
                with self.subTest(format=output_format, args=args):
                    result = self.run_cli("--verbose", *output_format, *args)
                    self.assertEqual(result.returncode, 2)
                    self.assertNotIn("[scan]", result.stderr)
                    if output_format:
                        report = json.loads(result.stdout)
                        self.assertEqual(report["summary"], {"scanned_files": None, "broken_links": None})
                        self.assertEqual(len(report["errors"]), 1)
                        self.assertEqual(result.stderr, "")
                    else:
                        self.assertEqual(result.stdout, "")
                        self.assertIn("error:", result.stderr)


if __name__ == "__main__":
    unittest.main()
