import json
import subprocess

import pytest

import check_clean
from conftest import FIXTURES, WATER

COMMENT = json.loads((FIXTURES / "release.json").read_text())["comments"]


def git(repo, *args):
    who = ["-c", "user.name=t", "-c", "user.email=t@example.test", "-c", "commit.gpgsign=false"]
    subprocess.run(["git", *who, *args], cwd=repo, check=True, capture_output=True)


@pytest.fixture
def repo(tmp_path):
    folder = tmp_path / "repo"
    folder.mkdir()
    git(folder, "init", "-q", "-b", "main")
    (folder / "a.md").write_text("Plain notes.\n")
    git(folder, "add", ".")
    git(folder, "commit", "-qm", "start")
    git(folder, "checkout", "-qb", "work")
    return folder


@pytest.fixture
def check(repo, released, capsys):
    def run(*extra):
        args = ["--repo", repo, "--base", "main", "--snapshot", released, "--path", "."]
        code = check_clean.main([str(a) for a in [*args, *extra]])
        return code, capsys.readouterr().out

    return run


def a_comment(released) -> str:
    rows = check_clean.load_rows(released, WATER)
    text = max(rows.canonical_text.dropna(), key=lambda t: len(t.split()))
    return " ".join(check_clean.words(text)[: check_clean.WORDS])


def test_a_clean_branch_passes(repo, check):
    (repo / "b.md").write_text(f"What we did with {WATER}, in our own words.\n")
    code, out = check()
    assert code == 0 and out.startswith("clean")


def test_a_comments_words_fail_even_split_over_lines(repo, check, released):
    quote = a_comment(released)
    half = len(quote) // 2
    cut = quote.index(" ", half)
    (repo / "b.md").write_text(f"{quote[:cut]}\n{quote[cut + 1 :]}\n")
    code, out = check()
    assert code == 1 and "b.md:2: 8 words in a row from a comment" in out
    assert quote not in out


def test_what_a_later_commit_removed_is_still_found(repo, check, released):
    (repo / "b.md").write_text(a_comment(released) + "\n")
    git(repo, "add", ".")
    git(repo, "commit", "-qm", "oops")
    (repo / "b.md").write_text("gone\n")
    git(repo, "commit", "-qam", "fix")
    assert check()[0] == 1


def test_contact_details_and_data_files_fail_and_examples_do_not(repo, check):
    (repo / "b.md").write_text("Write to pat@example.test or call 555-010-1234.\n")
    assert check()[0] == 0
    address = "pat" + "@" + "toyrivers.net"
    (repo / "b.md").write_text(f"Write to {address}.\n")
    code, out = check()
    assert code == 1 and "b.md:1: email" in out and address not in out
    (repo / "b.md").write_text("ok\n")
    (repo / "c.parquet").write_text("x")
    assert "c.parquet: a data file" in check()[1]


def test_a_senders_name_fails(repo, check, monkeypatch):
    monkeypatch.setattr(check_clean, "names_by_record", lambda rows: {"R-1": {"Pat Q. Sample"}})
    (repo / "b.md").write_text("Pat Q. Sample wrote to us.\n")
    code, out = check()
    assert code == 1 and "name of a commenter" in out and "Sample" not in out


def test_without_the_snapshot_it_does_not_pass_by_accident(repo, check, tmp_path):
    assert check("--snapshot", tmp_path / "none")[0] == 2
    code, out = check("--snapshot", tmp_path / "none", "--patterns-only")
    assert code == 0 and "not checked: DOCKET text" in out


def test_a_data_folder_git_would_accept_is_reported(repo):
    (repo / "data" / "letters").mkdir(parents=True)
    assert check_clean.not_ignored([repo / "data"], repo)
    (repo / ".gitignore").write_text("data/\n")
    assert check_clean.not_ignored([repo / "data"], repo) == []
