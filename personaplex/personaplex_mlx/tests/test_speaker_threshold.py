"""When a score is high enough to name the speaker, as the real poll() decides it."""

import ast
import inspect

import numpy as np
import pytest
import speaker_service
from fakes import RATE, hear, silence, tone, vector, vector_service
from speaker_id import SpeakerIdentifier


@pytest.fixture
def listen(tmp_path):
    """Enrols Sam, then returns what the real poll() says about voices with these scores."""
    def listen(threshold, *scores):
        svc, voice = vector_service(tmp_path / "speakers.json", threshold)
        svc.sid.load_model()
        svc.sid.enroll("Sam", tone(4), RATE)
        results = []
        for score in scores:
            voice.vector = vector(score)
            results.append(hear(svc, tone(3)))
        return results
    return listen


@pytest.mark.parametrize(("threshold", "score", "speaker"), [
    (0.30, 0.32, "Sam"),
    (0.40, 0.38, None),
    (0.50, 0.50, "Sam"),  # exactly the threshold, with values that float32 stores exactly
])
def test_the_threshold_decides_whether_the_speaker_is_named(listen, threshold, score, speaker):
    [result] = listen(threshold, score)
    assert {key: result[key] for key in ("speaker", "score", "best", "scores")} == {
        "speaker": speaker, "score": score, "best": "Sam", "scores": {"Sam": score},
    }


def test_the_reported_score_is_the_average_of_the_last_four(listen):
    results = listen(0.35, 0.8, 0.2, 0.2, 0.1, 0.1)
    assert [(result["speaker"], result["score"]) for result in results] == [
        ("Sam", 0.8), ("Sam", 0.5), ("Sam", 0.4), (None, 0.325), (None, 0.15),
    ]
    assert [result["scores"]["Sam"] for result in results] == [0.8, 0.2, 0.2, 0.1, 0.1]


def test_the_closest_of_several_people_is_named(tmp_path):
    svc, voice = vector_service(tmp_path / "speakers.json")
    svc.sid.load_model()
    svc.sid.enroll("Sam", tone(4), RATE)
    voice.vector = vector(0)
    svc.sid.enroll("Alex", tone(4), RATE)

    def result():
        heard = hear(svc, tone(3))
        return {key: heard[key] for key in ("speaker", "best", "score", "scores")}

    assert result() == {"speaker": "Alex", "best": "Alex", "score": 1.0, "scores": {"Sam": 0.0, "Alex": 1.0}}

    # the name heard most often recently wins, with the average of that person's scores only
    svc.sid.reset()
    voice.vector = vector(1)
    result(), result()
    voice.vector = vector(0.6)  # closer to Alex, at 0.8
    assert result() == {"speaker": "Sam", "best": "Alex", "score": 1.0, "scores": {"Sam": 0.6, "Alex": 0.8}}


def test_silence_is_reported_once_and_only_after_someone_was_heard(tmp_path):
    svc, voice = vector_service(tmp_path / "speakers.json")
    svc.sid.load_model()
    svc.sid.enroll("Sam", tone(4), RATE)
    assert hear(svc, silence(3)) is None

    assert hear(svc, tone(3))["speaker"] == "Sam"
    quiet = hear(svc, silence(3))
    assert (quiet["speaker"], quiet["score"], quiet["voiced"]) == (None, 0.0, 0.0)
    assert hear(svc, silence(3)) is None

    # 0.5 s of speech is neither enough to recognise nor a silence
    assert hear(svc, tone(3))["speaker"] == "Sam"
    assert hear(svc, np.concatenate([silence(2.5), tone(0.5)])) is None

    # a silence also forgets the scores, so they are not averaged into the next one
    assert hear(svc, silence(3))["speaker"] is None
    voice.vector = vector(0.1)
    assert hear(svc, tone(3))["score"] == 0.1


def test_the_default_threshold_is_0_35():
    assert inspect.signature(SpeakerIdentifier).parameters["threshold"].default == 0.35


def test_the_default_threshold_on_the_command_line_is_0_35():
    # Read from the source: add_speaker_args also sets the path of the real profiles.
    source = ast.parse(inspect.getsource(speaker_service.add_speaker_args))
    defaults = [
        ast.literal_eval(keyword.value)
        for call in ast.walk(source)
        if isinstance(call, ast.Call) and call.args and ast.unparse(call.args[0]) == "'--speaker-threshold'"
        for keyword in call.keywords if keyword.arg == "default"
    ]
    assert defaults == [0.35]
