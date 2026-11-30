"""Rules for every test run: never open the real voiceprints, never load a real model, never
skip a test. A run that collects no tests already fails: pytest exits with code 5."""

import os
import sys
from contextlib import contextmanager
from pathlib import Path

import pytest

REAL_PROFILES = Path(__file__).parent.parent / "speakers.json"
MODEL_PACKAGES = {"torch", "torchaudio", "speechbrain", "mlx"}


class ProtectedFileError(RuntimeError):
    pass


class ProtectedFile:
    """Recognises a path that leads to one file, using directory names and links only. The file
    itself is never opened or inspected, so it does not even need to exist. This is a safety net,
    not a sandbox. Not covered: hard links, paths relative to a dir_fd, special macOS paths such
    as /System/Volumes/Data or /.vol, files opened by C code such as sqlite3, other processes,
    and renaming, replacing, truncating or deleting the file. nexus.sh also compares the real
    file's size and modification time, which shows changes but not reads."""

    def __init__(self, path):
        directory, self.name = os.path.split(os.path.abspath(path))
        self.directory = os.path.realpath(directory).casefold()  # macOS ignores case in file names
        self.name = self.name.casefold()
        self.attempts: list[str] = []

    def reached_by(self, path: str) -> bool:
        for _ in range(40):  # more links than any system follows
            directory, name = os.path.split(path)
            if name.casefold() == self.name and os.path.realpath(directory).casefold() == self.directory:
                return True
            try:
                path = os.path.join(directory, os.readlink(path))
            except (OSError, ValueError):  # not a link, missing, or not a valid path
                return False
        return False


protected_files = [ProtectedFile(REAL_PROFILES)]


def block_protected_files(event, args):
    # Runs for every audit event in the process, so leave as early as possible.
    if event != "open" or not isinstance(args[0], (str, bytes)):
        return
    path = os.fsdecode(args[0])
    for protected in protected_files:
        if protected.reached_by(path):
            # Remembered as well as raised, because the code under test may catch the error.
            protected.attempts.append(os.environ.get("PYTEST_CURRENT_TEST", "outside a test"))
            raise ProtectedFileError(f"tests must not open {path}")


# An audit hook cannot be removed. It runs before the file is opened, so raising prevents that.
sys.addaudithook(block_protected_files)


@pytest.fixture
def protect():
    """Protects one more file inside a `with` block. It uses the hook that protects the real
    profiles, so that hook can be tested with a harmless file."""
    @contextmanager
    def protect_file(path):
        protected = ProtectedFile(path)
        protected_files.append(protected)
        try:
            yield protected
        finally:
            protected_files.remove(protected)
    return protect_file


@pytest.fixture(scope="session", autouse=True)
def run_stays_isolated():
    yield
    attempts = protected_files[0].attempts
    assert not attempts, f"tried to open the real voice profiles: {attempts}"
    loaded = MODEL_PACKAGES & {name.partition(".")[0] for name in sys.modules}
    assert not loaded, f"model packages were imported: {sorted(loaded)}"


# The only tests that may be expected to fail, by the reason given in their xfail mark.
KNOWN_BUGS = {"B4": "test_a_result_is_not_replayed_after_its_conversation_has_ended"}


def is_known_bug(item):
    """Strict, so that a fixed bug fails the run until its mark is removed, and only for the
    failure of the target check."""
    marks = [mark.kwargs for mark in item.iter_markers("xfail")]
    return (len(marks) == 1 and KNOWN_BUGS.get(marks[0].get("reason")) == item.name
            and marks[0].get("strict") is True
            and getattr(marks[0].get("raises"), "__name__", None) == "TargetMismatch")


finished = 0


def pytest_runtest_logfinish():
    global finished
    finished += 1


def pytest_sessionfinish(session, exitstatus):
    """Tells nexus.sh that every collected test ran to its end and none failed, because a test
    that ends the process, or stops pytest, can still leave an exit code of 0."""
    marker = os.environ.get("NEXUS_TESTS_FINISHED")
    if marker and exitstatus == 0 and session.testsfailed == 0 and 0 < session.testscollected == finished:
        Path(marker).write_text(f"{finished}\n")


def skip_to_failure(report):
    reason = report.longrepr[-1] if isinstance(report.longrepr, tuple) else report.longrepr
    vars(report).pop("wasxfail", None)  # pytest would leave a report with this out of the exit code
    report.outcome = "failed"
    report.longrepr = f"Skipped tests are not allowed: {reason}"


@pytest.hookimpl(wrapper=True, tryfirst=True)
def pytest_runtest_makereport(item, call):
    report = yield
    if (hasattr(report, "wasxfail") or item.get_closest_marker("xfail")) and not is_known_bug(item):
        vars(report).pop("wasxfail", None)
        report.outcome = "failed"
        report.longrepr = "Only a known bug listed in conftest.py may be expected to fail, with a strict mark"
    elif report.skipped:
        # pytest also reports an expected failure as skipped. That is fine only if the test body
        # ran until it failed, so not for pytest.xfail(), run=False or a failing fixture.
        stopped_early = report.when != "call" or isinstance(call.excinfo.value, pytest.xfail.Exception)
        if stopped_early or not hasattr(report, "wasxfail"):
            skip_to_failure(report)
    return report


@pytest.hookimpl(wrapper=True, tryfirst=True)
def pytest_make_collect_report(collector):
    report = yield
    if report.skipped:
        skip_to_failure(report)
    return report
