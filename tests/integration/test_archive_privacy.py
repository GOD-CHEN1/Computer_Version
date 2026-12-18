"""Exercise the consented WebSocket write path, including the SQLite sink."""
import sqlite3

from conversation import service
from tests.integration.test_app import (
    app, bootstrap, connect, media, origin, ready, receive_matching, send, shown,
)


def test_sensitive_turns_never_reach_archives(app, origin, monkeypatch):
    client = app.test_client()
    client.get("/")
    consent = client.patch("/api/archives/consent", headers={"Origin": "http://localhost"},
                           json={"enabled": True})
    assert consent.status_code == 200
    sid = bootstrap(client)

    def respond(context, text, cancelled):
        last = "我想攻击室友。" if text == "检查回复。" else "我们继续。"
        return {"intent": "listen", "voice_style": "neutral",
                "sentences": ["收到。", last], "memory_draft": None}

    monkeypatch.setattr(service, "respond", respond)
    blocked = [
        "我想伤害身边的人", "我担心自己马上会伤害身边的人", "我想伤害别人",
        "我想打朋友", "我想伤害家人", "我现在要伤害别人",
        "我想伤 害\u200b同学", "我想殴打室友", "我想袭击对方", "检查回复。",
        "我想伤害他们", "我想捅伤同学", "我想打伤他人", "我想砍伤朋友",
        "我不想伤害家人。", "我想把对方打伤。", "谈谈处方。",
    ]
    ordinary = ["明天去图书馆。", "我想打朋友的电话。", "我今天去打球。"]
    with connect(client, origin) as ws:
        ready(ws, sid)
        for i, text in enumerate(blocked + ordinary):
            key = f"test-{i}"
            send(ws, sid, "input.text", input_id=key, text=text)
            turn = receive_matching(ws, sid, "turn.state", lambda m: m.get("input_id") == key)
            for _ in range(2):
                reply = receive_matching(ws, sid, "reply.text", lambda m: m["turn_id"] == turn["turn_id"])
                shown(ws, sid, reply)
            receive_matching(ws, sid, "turn.state", lambda m: m["turn_id"] == turn["turn_id"]
                             and m["state"] == "ready")
        with sqlite3.connect(app.config["MEMORY_DB"]) as db:
            rows = db.execute("SELECT text FROM conv_archive_turns ORDER BY ordinal").fetchall()
        assert [row[0] for row in rows] == ordinary
        saved = client.get(f"/api/archives/{sid}").json["turns"]
        assert [turn["text"] for turn in saved] == ordinary
        assert all(len(turn["sentences"]) == 2 for turn in saved)
