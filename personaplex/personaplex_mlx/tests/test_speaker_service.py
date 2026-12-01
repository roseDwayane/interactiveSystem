"""How speaker_service.py behaves today: messages to subscribers, its routes, and conversations."""

import asyncio
import threading

import numpy as np
import pytest
from fakes import (RATE, TIMEOUT, conversation, hear, run_conversation, scripted_service, serve, silence,
                   subscribe, tone, vector, vector_service)

SAM = {"speaker": "Sam", "score": 0.6, "best": "Sam", "scores": {"Sam": 0.6}, "voiced": 2.5, "t": 1.0}
UNSURE = {"speaker": None, "score": 0.1, "best": "Sam", "scores": {"Sam": 0.1}, "voiced": 2.5, "t": 2.0}
ENROL = "/api/speakers/enroll"


@pytest.fixture
def profiles(tmp_path):
    return tmp_path / "speakers.json"


def status(ready=True, profiles=()):
    return {"type": "status", "ready": ready, "profiles": list(profiles)}


def numbered(result, conversation_id, seq):
    return {"type": "speaker", **result, "conversationId": conversation_id, "seq": seq}


def enrol_query(name):
    # The route's default rate is 48000, which would import torch to resample.
    return {"name": name, "rate": str(RATE)}


# ---- subscribers

def test_every_subscriber_receives_a_broadcast(profiles):
    svc = scripted_service(profiles)

    async def scenario(client):
        first, _ = await subscribe(client)
        second, _ = await subscribe(client)
        await svc.broadcast({"type": "test", "name": "Zoë"})
        return await first.received(), await second.received()

    message = {"type": "test", "name": "Zoë"}
    assert serve(svc, scenario) == ([message], [message])


def test_a_new_subscriber_receives_only_the_status_when_nothing_was_heard(profiles):
    svc = scripted_service(profiles)

    async def scenario(client):
        return (await subscribe(client))[1]

    assert serve(svc, scenario) == [status()]


def test_the_status_says_whether_the_model_is_ready_and_who_is_enrolled(profiles):
    svc, _ = vector_service(profiles)
    svc.sid.enroll("Sam", tone(4), RATE)
    svc.sid.enroll("Alex", tone(4), RATE)

    async def scenario(client):
        return (await subscribe(client))[1]

    assert serve(svc, scenario) == [status(ready=False, profiles=["Sam", "Alex"])]


def test_joining_during_a_conversation_brings_the_status_then_the_latest_result(profiles):
    svc = scripted_service(profiles)

    async def scenario(client):
        async with conversation(svc, [SAM, UNSURE]):
            return (await subscribe(client))[1]

    greeting = serve(svc, scenario)
    assert greeting == [status(), numbered(UNSURE, greeting[1]["conversationId"], 2)]


def test_a_subscriber_that_cannot_be_reached_is_dropped_and_the_others_are_not(profiles):
    class Unreachable:
        attempts = 0

        async def send_str(self, _):
            self.attempts += 1
            raise ConnectionResetError

    svc, unreachable = scripted_service(profiles), Unreachable()

    async def scenario(client):
        svc.subscribers.add(unreachable)
        subscriber, _ = await subscribe(client)
        await svc.broadcast({"type": "test", "n": 1})
        await svc.broadcast({"type": "test", "n": 2})
        return await subscriber.received(), len(svc.subscribers)

    assert serve(svc, scenario) == ([{"type": "test", "n": 1}, {"type": "test", "n": 2}], 1)
    assert unreachable.attempts == 1


def test_a_subscriber_that_disconnects_is_dropped(profiles):
    svc = scripted_service(profiles)

    async def scenario(client):
        leaving, _ = await subscribe(client)
        staying, _ = await subscribe(client)
        assert len(svc.subscribers) == 2
        await leaving.ws.close()
        while len(svc.subscribers) > 1:  # the service notices just after the client has closed
            await asyncio.sleep(0)
        await svc.broadcast({"type": "test"})
        return await staying.received()

    assert serve(svc, scenario) == [{"type": "test"}]


# ---- loading the model

def test_the_model_loads_in_the_background_and_then_the_status_is_broadcast(profiles):
    svc, _ = vector_service(profiles)
    load, may_load = svc.sid.load_model, threading.Event()

    def slow_load():
        may_load.wait(TIMEOUT)
        return load()

    svc.sid.load_model = slow_load

    async def scenario(client):
        try:
            subscriber, greeting = await subscribe(client)
            while_loading = {
                "greeting": greeting,
                "speakers": await (await client.get("/api/speakers")).json(),
            }
            # No audio: the service refuses before reading it, and aiohttp can then leave the next
            # request on this connection waiting.
            enrolment = await client.post(ENROL, params=enrol_query("Sam"))
            while_loading["enrolment"] = enrolment.status, await enrolment.json()
        finally:
            may_load.set()
        return while_loading, await subscriber.next(), await (await client.get("/api/speakers")).json()

    while_loading, message, speakers = serve(svc, scenario, all_routes=True)
    assert while_loading == {
        "greeting": [status(ready=False)],
        "speakers": {"ready": False, "profiles": []},
        "enrolment": (503, {"error": "speaker model still loading"}),
    }
    assert message == status(ready=True)
    assert speakers == {"ready": True, "profiles": []}
    assert not profiles.exists()


# ---- HTTP routes

def serve_when_ready(svc, scenario):
    """Serve every route and start `scenario(client, subscriber)` once the model has loaded."""
    async def when_ready(client):
        subscriber, greeting = await subscribe(client)
        if not greeting[-1]["ready"]:
            assert (await subscriber.next())["ready"]
        return await scenario(client, subscriber)
    return serve(svc, when_ready, all_routes=True)


def test_the_uploaded_audio_is_read_as_float32_at_the_given_rate(profiles):
    svc, _ = vector_service(profiles)
    calls = []

    def enroll(name, pcm, rate):
        calls.append((name, pcm.copy(), rate))
        return {"name": name, "seconds": 0.0, "chunks": 0, "closest_other": None}

    svc.sid.enroll = enroll
    audio = np.array([0.5, -0.25, 1.0], dtype="<f4")

    async def scenario(client, _):
        await client.post(ENROL, params={"name": "Sam", "rate": "44100"}, data=audio.tobytes())
        await client.post(ENROL, params={"name": "Alex"}, data=audio.tobytes())

    serve_when_ready(svc, scenario)
    assert [(name, rate) for name, _, rate in calls] == [("Sam", 44100), ("Alex", 48000)]
    assert all(np.array_equal(pcm, audio) for _, pcm, _ in calls)


def test_enrolling_answers_with_a_summary_and_broadcasts_the_new_status(profiles):
    svc, voice = vector_service(profiles)

    async def scenario(client, subscriber):
        replies = []
        for name, sound in [(" Sam ", tone(4)), ("Alex", tone(5.5))]:
            reply = await client.post(ENROL, params=enrol_query(name), data=sound.tobytes())
            replies.append((reply.status, await reply.json()))
            voice.vector = vector(0.6)
        return replies, await subscriber.received(), await (await client.get("/api/speakers")).json()

    replies, messages, speakers = serve_when_ready(svc, scenario)
    (sam_status, sam), (alex_status, alex) = replies
    assert (sam_status, alex_status) == (200, 200)
    assert sam == {"name": "Sam", "seconds": 4.0, "chunks": 2, "closest_other": None}
    assert alex == {"name": "Alex", "seconds": 5.5, "chunks": 3, "closest_other": ["Sam", pytest.approx(0.6)]}
    assert messages == [status(profiles=["Sam"]), status(profiles=["Sam", "Alex"])]
    assert speakers["ready"] is True
    assert [(p["name"], p["seconds"]) for p in speakers["profiles"]] == [("Sam", 4.0), ("Alex", 5.5)]
    assert all(set(p) == {"name", "seconds", "enrolled_at"} for p in speakers["profiles"])


@pytest.mark.parametrize(("name", "sound", "error"), [
    ("", silence(0), "name is required"),
    ("  ", silence(0), "name is required"),
    ("Sam", tone(3), "only 3.0s of speech detected; need at least 4s (speak louder or longer)"),
], ids=["no-name", "blank-name", "too-little-speech"])
def test_a_refused_enrolment_answers_400_and_changes_nothing(profiles, name, sound, error):
    svc, _ = vector_service(profiles)

    async def scenario(client, subscriber):
        reply = await client.post(ENROL, params=enrol_query(name), data=sound.tobytes())
        return reply.status, await reply.json(), await subscriber.received()

    assert serve_when_ready(svc, scenario) == (400, {"error": error}, [])
    assert not profiles.exists()


def test_a_missing_name_is_reported_even_while_the_model_is_loading(profiles):
    svc, _ = vector_service(profiles)
    may_load = threading.Event()
    svc.sid.load_model = lambda: may_load.wait(TIMEOUT) and 0.0

    async def scenario(client):
        try:
            reply = await client.post(ENROL)
            return reply.status, await reply.json()
        finally:
            may_load.set()

    assert serve(svc, scenario, all_routes=True) == (400, {"error": "name is required"})


def test_deleting_answers_200_or_404_and_broadcasts_the_status_either_way(profiles):
    svc, _ = vector_service(profiles)
    svc.sid.enroll("Zoë Q", tone(4), RATE)
    svc.sid.enroll("Alex", tone(4), RATE)

    async def scenario(client, subscriber):
        replies = []
        for _ in range(2):
            reply = await client.delete("/api/speakers/Zoë Q")
            replies.append((reply.status, await reply.json()))
        return replies, await subscriber.received()

    replies, messages = serve_when_ready(svc, scenario)
    assert replies == [(200, {"removed": True}), (404, {"removed": False})]
    assert messages == [status(profiles=["Alex"])] * 2


# ---- conversations

def test_a_conversation_broadcasts_each_new_result_and_then_that_nobody_is_speaking(profiles):
    svc = scripted_service(profiles)

    async def scenario(client):
        subscriber, _ = await subscribe(client)
        async with conversation(svc, [SAM, None, UNSURE]):
            during = await subscriber.received()
        return during, await subscriber.received()

    during, after = serve(svc, scenario)
    conversation_id = during[0]["conversationId"]
    assert during == [numbered(SAM, conversation_id, 1), numbered(UNSURE, conversation_id, 2)]
    assert [{**message, "t": None} for message in after] == [
        numbered({"speaker": None, "score": 0.0, "voiced": 0.0, "t": None}, conversation_id, 3),
    ]


def test_every_conversation_has_its_own_id_and_numbers_its_messages_from_1(profiles):
    """Also after the service restarts, so an id may not simply count the conversations."""
    async def scenario(svc, client):
        subscriber, _ = await subscribe(client)
        for results in [[SAM, UNSURE], [SAM]]:
            await run_conversation(svc, results)
        return await subscriber.received()

    messages = []
    for svc in [scripted_service(profiles), scripted_service(profiles)]:
        messages += serve(svc, lambda client, svc=svc: scenario(svc, client))
    assert [message["seq"] for message in messages] == [1, 2, 3, 1, 2] * 2
    ids = [message["conversationId"] for message in messages]
    conversations = [ids[0:3], ids[3:5], ids[5:8], ids[8:10]]
    assert [len(set(ids)) for ids in conversations] == [1, 1, 1, 1]
    assert len({ids[0] for ids in conversations}) == 4


def test_a_result_is_not_replayed_after_its_conversation_has_ended(profiles):
    svc = scripted_service(profiles)

    async def scenario(client):
        first, _ = await subscribe(client)
        async with conversation(svc, [SAM]):
            during = await first.received()
        after = await first.received()
        return during, after, (await subscribe(client))[1]

    during, after, greeting = serve(svc, scenario)
    assert [message["speaker"] for message in during] == ["Sam"]
    assert [message["speaker"] for message in after] == [None]  # the conversation has ended
    assert greeting[0] == status()

    observed = [message["speaker"] for message in greeting[1:] if message["speaker"] is not None]
    assert observed == []


def test_the_result_is_already_gone_when_the_end_of_the_conversation_is_sent(profiles):
    svc = scripted_service(profiles)
    sending, last = svc.broadcast, []

    async def broadcast(message):
        last.append(svc.last)
        await sending(message)

    svc.broadcast = broadcast

    async def scenario(_):
        await run_conversation(svc, [SAM])

    serve(svc, scenario)
    assert [message and message["speaker"] for message in last] == ["Sam", None]


def test_a_conversation_that_ends_keeps_the_latest_result_of_another_one(profiles):
    """This only checks what is cleared. Overlapping conversations still share their audio (B7)."""
    svc = scripted_service(profiles)

    async def scenario(client):
        async with conversation(svc, [SAM]):
            async with conversation(svc):  # the other one, without any results
                before = svc.last
            joined = (await subscribe(client))[1]
        return before, joined, (await subscribe(client))[1]

    before, during, after = serve(svc, scenario)
    assert before["speaker"] == "Sam"
    assert during == [status(), before]
    assert after == [status()]


def test_a_conversation_that_is_cancelled_also_clears_its_result(profiles):
    svc = scripted_service(profiles)
    svc.sid.poll = lambda: SAM

    async def scenario(client):
        subscriber, _ = await subscribe(client)
        running = asyncio.create_task(svc.poll_loop(asyncio.Event()))
        assert (await subscriber.next())["speaker"] == "Sam"
        running.cancel()
        with pytest.raises(asyncio.CancelledError):
            await running
        return (await subscribe(client))[1]

    assert serve(svc, scenario) == [status()]


def test_nothing_is_recognised_until_the_model_is_ready(profiles):
    svc = scripted_service(profiles)
    svc.ready = False
    polls = []
    svc.sid.poll = lambda: polls.append("poll")

    class StopAfterTwoRounds:
        rounds = 0

        def is_set(self):
            self.rounds += 1
            return self.rounds > 2

    async def scenario(client):
        subscriber, _ = await subscribe(client)
        await svc.poll_loop(StopAfterTwoRounds())
        return await subscriber.received()

    assert [message["speaker"] for message in serve(svc, scenario)] == [None]
    assert polls == []


def test_a_conversation_does_not_use_what_was_heard_before_it(profiles):
    svc, _ = vector_service(profiles)
    svc.sid.load_model()
    svc.ready = True
    svc.sid.enroll("Sam", tone(4), RATE)
    assert hear(svc, tone(2.5))["speaker"] == "Sam"

    async def scenario(client):
        subscriber, _ = await subscribe(client)
        # 1 s is too little to recognise alone, but not together with the 2.5 s from before.
        await run_conversation(svc, (hear(svc, sound) for sound in [tone(1), tone(1)]))
        return await subscriber.received()

    assert [(message["speaker"], message["voiced"]) for message in serve(svc, scenario)] == [("Sam", 2.0), (None, 0.0)]


def test_a_conversation_does_not_average_in_earlier_scores(profiles):
    svc, voice = vector_service(profiles)
    svc.sid.load_model()
    svc.ready = True
    svc.sid.enroll("Sam", tone(4), RATE)
    assert hear(svc, tone(2.5))["score"] == 1.0
    voice.vector = vector(0.1)  # averaged with the 1.0 from before, this would still name Sam

    async def scenario(client):
        subscriber, _ = await subscribe(client)
        await run_conversation(svc, (hear(svc, sound) for sound in [tone(2.5)]))
        return await subscriber.received()

    result, _ = serve(svc, scenario)
    assert (result["speaker"], result["score"]) == (None, 0.1)


# ---- feed

def test_feed_keeps_the_last_three_seconds(profiles):
    svc, _ = vector_service(profiles)
    svc.feed(silence(1), RATE)
    svc.feed(tone(2), RATE)
    assert np.array_equal(svc.sid.buf, np.concatenate([silence(1), tone(2)]))
    svc.feed(tone(0.5), RATE)
    assert np.array_equal(svc.sid.buf, np.concatenate([silence(0.5), tone(2), tone(0.5)]))


def test_feed_ignores_empty_audio(profiles):
    svc, _ = vector_service(profiles)
    svc.sid.feed = lambda *_: pytest.fail("empty audio was passed on")
    svc.feed(np.zeros(0, dtype=np.float32), 24000)
