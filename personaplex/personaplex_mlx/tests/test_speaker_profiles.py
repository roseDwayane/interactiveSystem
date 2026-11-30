"""Saved voice profiles: the hook that guards the real ones, and the behaviour of
speaker_id.py with made-up vectors in a temporary directory."""

import json
import os
import time

import numpy as np
import pytest
from conftest import ProtectedFileError
from fakes import RATE, hear, silence, tone, vector, vector_service

# Different ways to write the path of speakers.json, given the directory that holds it.
SPELLINGS = {
    "str": lambda home: str(home / "speakers.json"),
    "pathlib": lambda home: home / "speakers.json",
    "bytes": lambda home: os.fsencode(home / "speakers.json"),
    "relative": lambda home: "speakers.json",
    "dot": lambda home: "./speakers.json",
    "parent": lambda home: f"{home}/sub/../speakers.json",
    "parent-of-linked-dir": lambda home: f"{home.parent}/linked-sub/../speakers.json",
    "linked-dir": lambda home: home.parent / "linked-home" / "speakers.json",
    "link": lambda home: home.parent / "link.json",
    "link-to-link": lambda home: home.parent / "link-to-link.json",
    "other-case": lambda home: home / "Speakers.JSON",
}
OPENERS = {
    "open-read": lambda path: open(path),
    "open-write": lambda path: open(path, "w"),
    "os.open": lambda path: os.open(path, os.O_RDONLY),
}


# ---- the hook that guards the real profiles

@pytest.fixture
def home(tmp_path, monkeypatch):
    home = tmp_path / "home"
    (home / "sub").mkdir(parents=True)
    (home / "speakers.json").write_text("decoy")
    (home / "other.json").write_text("other")
    (tmp_path / "linked-home").symlink_to(home)
    (tmp_path / "linked-sub").symlink_to(home / "sub")
    (tmp_path / "link.json").symlink_to("home/speakers.json")
    (tmp_path / "link-to-link.json").symlink_to("link.json")
    monkeypatch.chdir(home)
    return home


@pytest.mark.parametrize("opener", OPENERS.values(), ids=OPENERS.keys())
@pytest.mark.parametrize("spelling", SPELLINGS.values(), ids=SPELLINGS.keys())
def test_a_protected_file_cannot_be_opened(home, protect, spelling, opener):
    with protect(home / "speakers.json") as protected:
        with pytest.raises(ProtectedFileError):
            opener(spelling(home))
    assert len(protected.attempts) == 1
    assert (home / "speakers.json").read_text() == "decoy"  # stopped before "w" could empty it


def test_other_files_can_still_be_opened(home, protect):
    (home / "sub" / "speakers.json").write_text("same name, other directory")
    with protect(home / "speakers.json") as protected:
        assert (home / "other.json").read_text() == "other"
        assert (home / "sub" / "speakers.json").read_text() == "same name, other directory"
        with pytest.raises(FileNotFoundError):
            open(home / "missing.json")
    assert protected.attempts == []


# ---- enrolling

@pytest.fixture
def profiles(tmp_path):
    return tmp_path / "speakers.json"


@pytest.mark.parametrize(("sound", "seconds", "chunks"), [
    (tone(4), 4.0, [2, 2]),
    (tone(5), 5.0, [2, 2]),
    (tone(5.5), 5.5, [2, 2, 1.5]),
    (np.concatenate([silence(1), tone(2), silence(3), tone(2)]), 4.0, [2, 2]),
], ids=["shortest", "1s-left-over", "more-than-1s-left-over", "with-pauses"])
def test_speech_is_split_into_two_second_chunks(profiles, sound, seconds, chunks):
    svc, voice = vector_service(profiles)
    assert svc.sid.enroll("Sam", sound, RATE) == {
        "name": "Sam", "seconds": seconds, "chunks": len(chunks), "closest_other": None,
    }
    assert voice.heard == chunks


def test_the_saved_vector_is_the_average_of_the_chunks_scaled_to_length_one(profiles):
    svc, _ = vector_service(profiles)
    chunk_vectors = iter([vector(1), vector(0)])
    svc.sid.embed = lambda _: next(chunk_vectors)
    svc.sid.enroll("Sam", tone(4), RATE)
    assert json.loads(profiles.read_text())["Sam"]["embedding"] == pytest.approx([0.5 ** 0.5] * 2)


def test_too_little_speech_is_refused_and_keeps_the_earlier_profile(profiles):
    svc, voice = vector_service(profiles)
    too_little = np.concatenate([tone(3), silence(5)])
    with pytest.raises(ValueError, match=r"only 3\.0s of speech detected; need at least 4s"):
        svc.sid.enroll("Sam", too_little, RATE)
    assert svc.sid.profiles == {}
    assert not profiles.exists()

    svc.sid.enroll("Sam", tone(4), RATE)
    before = profiles.read_bytes()
    voice.vector = vector(0)
    with pytest.raises(ValueError):
        svc.sid.enroll("Sam", too_little, RATE)
    assert svc.sid.profiles["Sam"].tolist() == [1, 0]
    assert profiles.read_bytes() == before


def test_closest_other_is_the_most_similar_other_person(profiles):
    svc, voice = vector_service(profiles)

    def closest_other(name, score):
        voice.vector = vector(score)
        return svc.sid.enroll(name, tone(4), RATE)["closest_other"]

    assert closest_other("Sam", 1) is None
    assert closest_other("Alex", 0.6) == ("Sam", pytest.approx(0.6))
    assert closest_other("Kim", 0.8) == ("Alex", pytest.approx(0.96))
    assert closest_other("Sam", 1) == ("Kim", pytest.approx(0.8))  # not Sam's own earlier profile


def test_enrolling_the_same_name_again_replaces_the_profile(profiles):
    svc, voice = vector_service(profiles)
    svc.sid.enroll("Sam", tone(4), RATE)
    voice.vector = vector(0)
    svc.sid.enroll("Sam", tone(6), RATE)
    saved = json.loads(profiles.read_text())
    assert list(saved) == ["Sam"]
    assert (saved["Sam"]["embedding"], saved["Sam"]["seconds"]) == ([0, 1], 6.0)


# ---- deleting and reloading

def test_deleting_removes_one_person_from_memory_and_from_the_file(profiles):
    svc, _ = vector_service(profiles)
    svc.sid.enroll("Sam", tone(4), RATE)
    svc.sid.enroll("Alex", tone(4), RATE)
    alex = json.loads(profiles.read_text())["Alex"]

    assert svc.sid.remove("Sam") is True
    assert list(svc.sid.profiles) == ["Alex"]
    assert json.loads(profiles.read_text()) == {"Alex": alex}

    assert svc.sid.remove("Sam") is False
    assert json.loads(profiles.read_text()) == {"Alex": alex}

    assert svc.sid.remove("Alex") is True
    assert json.loads(profiles.read_text()) == {}


def test_a_restarted_service_still_knows_the_people_who_were_enrolled(profiles):
    before, voice = vector_service(profiles)
    before.sid.enroll("Sam", tone(4), RATE)
    voice.vector = vector(0.2)
    before.sid.enroll("Alex", tone(4), RATE)

    after, voice = vector_service(profiles)
    after.sid.load_model()
    assert after.status()["profiles"] == ["Sam", "Alex"]
    assert after.sid.list_profiles() == before.sid.list_profiles()
    assert hear(after, tone(3))["scores"] == {"Sam": 1.0, "Alex": 0.2}


# ---- file format: files saved by earlier versions must keep working

SAVED = """{
 "Zo\\u00eb": {
  "embedding": [
   1.0,
   0.0
  ],
  "seconds": 4.0,
  "enrolled_at": "%s"
 }
}"""


def test_the_saved_file_has_exactly_this_format(profiles):
    svc, _ = vector_service(profiles)
    svc.sid.enroll("Zoë", tone(4), RATE)
    enrolled_at = svc.sid.list_profiles()[0]["enrolled_at"]
    assert time.strftime("%Y-%m-%d %H:%M", time.strptime(enrolled_at, "%Y-%m-%d %H:%M")) == enrolled_at
    assert profiles.read_text() == SAVED % enrolled_at


def unit_vector(seed):
    """A made-up vector of the length the real model produces."""
    values = np.random.default_rng(seed).normal(size=192).astype(np.float32)
    return values / np.linalg.norm(values)


def test_an_existing_file_loads_and_survives_changes_to_other_people(profiles):
    sam = unit_vector(1)
    existing = json.dumps({
        "Sam": {"embedding": sam.tolist(), "seconds": 9.5, "enrolled_at": "2026-01-02 03:04"},
        "Zoë": {"embedding": unit_vector(2).tolist(), "note": "a field this version does not know"},
    }, indent=1)
    profiles.write_text(existing)

    svc, voice = vector_service(profiles)
    svc.sid.load_model()
    assert svc.sid.list_profiles() == [
        {"name": "Sam", "seconds": 9.5, "enrolled_at": "2026-01-02 03:04"},
        {"name": "Zoë", "seconds": None, "enrolled_at": None},
    ]
    voice.vector = sam
    result = hear(svc, tone(3))
    assert (result["speaker"], result["score"]) == ("Sam", 1.0)

    svc.sid.enroll("Alex", tone(4), RATE)
    assert list(json.loads(profiles.read_text())) == ["Sam", "Zoë", "Alex"]
    svc.sid.remove("Alex")
    assert profiles.read_text() == existing  # saving again changed nothing, not even a digit
