"""The messages that speaker_service.py really sends have the same fields and types as the
samples that the browser tests use. Values are not compared, except for null."""

import json
from pathlib import Path

import pytest
from fakes import RATE, hear, run_conversation, serve, silence, subscribe, tone, vector, vector_service

SAMPLES = json.loads((Path(__file__).parent / "fixtures" / "speaker_messages.json").read_text())


def shape(value):
    """Replaces every value with its JSON type, so 0, 0.0, false and null all differ."""
    if isinstance(value, dict):
        return {key: shape(item) for key, item in value.items()}
    if isinstance(value, list):
        return [shape(item) for item in value]
    return type(value).__name__


@pytest.fixture(scope="module")
def sent(tmp_path_factory):
    """One message of each kind, as a subscriber receives it. All of them come from the real
    status(), poll() and poll_loop()."""
    svc, voice = vector_service(tmp_path_factory.mktemp("profiles") / "speakers.json")
    svc.sid.load_model()
    svc.ready = True

    def results():
        yield hear(svc, tone(2.5))  # noProfiles
        svc.sid.enroll("Sam", tone(4), RATE)
        voice.vector = vector(0.6)
        yield hear(svc, tone(3))  # recognised
        svc.sid.history.clear()  # so the next score is not averaged with this one
        voice.vector = vector(0.1)
        yield hear(svc, tone(3))  # unrecognised
        yield hear(svc, silence(3))  # quiet

    async def scenario(client):
        subscriber, _ = await subscribe(client)
        await run_conversation(svc, results())
        messages = await subscriber.received()
        await svc.broadcast(svc.status())
        return messages + await subscriber.received()

    kinds = ["noProfiles", "recognised", "unrecognised", "quiet", "conversationEnd", "status"]
    return dict(zip(kinds, serve(svc, scenario), strict=True))


def test_every_sample_is_compared_with_a_real_message(sent):
    assert set(sent) == set(SAMPLES["messages"])


@pytest.mark.parametrize("kind", SAMPLES["messages"])
def test_the_real_message_has_the_fields_and_types_of_the_sample(sent, kind):
    assert shape(sent[kind]) == shape(SAMPLES["messages"][kind])
    assert sent[kind]["type"] == SAMPLES["messages"][kind]["type"]


def test_a_message_without_profiles_says_so(sent):
    assert sent["noProfiles"]["no_profiles"] is True
    assert SAMPLES["messages"]["noProfiles"]["no_profiles"] is True


@pytest.mark.parametrize("kind", SAMPLES["messages"])
def test_conversation_id_and_seq_are_not_sent_yet(sent, kind):
    assert set(SAMPLES["story4Fields"]) == {"conversationId", "seq"}
    assert sent[kind].keys().isdisjoint(SAMPLES["story4Fields"])
    assert SAMPLES["messages"][kind].keys().isdisjoint(SAMPLES["story4Fields"])
