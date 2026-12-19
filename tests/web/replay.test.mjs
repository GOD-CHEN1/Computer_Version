import assert from "node:assert/strict";
import { test } from "node:test";
import { applyFrame, createReplay } from "../../web/avatar-preview/replay.mjs";

const frame = (type, fields) => ({ message: { type, ...fields } });

test("a speaking echo without an expression keeps the current face", (t) => {
  const view = createReplay();
  applyFrame(view, frame("turn.state", { turn_id: "T1", state: "preparing", expression: "concern" }));
  applyFrame(view, frame("reply.text", { turn_id: "T1", sentence_id: "s1", text: "我在听。" }));
  applyFrame(view, frame("reply.playback", { turn_id: "T1", sentence_id: "s1", state: "started" }));
  applyFrame(view, frame("turn.state", { turn_id: "T1", state: "speaking", expression: "concern" }));
  assert.equal(view.expression, "concern");
  // 服务端在 started 回执之后会补发一条不带 expression 的 speaking 同步；
  // 它不能把已经定下的表情改回 neutral。
  applyFrame(view, frame("turn.state", { turn_id: "T1", state: "speaking" }));
  assert.equal(view.state, "speaking");
  assert.equal(view.expression, "concern");
});

test("a shown sentence no longer blocks the next turn's listening state", (t) => {
  const view = createReplay();
  applyFrame(view, frame("turn.state", { turn_id: "T1", state: "preparing" }));
  applyFrame(view, frame("reply.text", { turn_id: "T1", sentence_id: "s1", text: "我在听。" }));
  // 纯字幕句：不经过 started，直接 shown。
  applyFrame(view, frame("reply.playback", { turn_id: "T1", sentence_id: "s1", state: "shown" }));
  assert.equal(view.sentences.size, 0);
  applyFrame(view, frame("turn.state", { turn_id: "T2", state: "listening" }));
  assert.equal(view.turn, "T2");
  assert.equal(view.state, "listening");
});

test("an ended sentence no longer blocks the next turn's listening state", (t) => {
  const view = createReplay();
  applyFrame(view, frame("turn.state", { turn_id: "T1", state: "preparing" }));
  applyFrame(view, frame("reply.text", { turn_id: "T1", sentence_id: "s1", text: "我在听。" }));
  applyFrame(view, frame("reply.playback", { turn_id: "T1", sentence_id: "s1", state: "started" }));
  applyFrame(view, frame("reply.playback", { turn_id: "T1", sentence_id: "s1", state: "ended" }));
  assert.equal(view.sentences.size, 0);
  assert.equal(view.playback, null);
  applyFrame(view, frame("turn.state", { turn_id: "T2", state: "listening" }));
  assert.equal(view.turn, "T2");
});

test("a shown receipt after started clears playback and lets the next turn listen", (t) => {
  const view = createReplay();
  applyFrame(view, frame("turn.state", { turn_id: "T1", state: "preparing" }));
  applyFrame(view, frame("reply.text", { turn_id: "T1", sentence_id: "s1", text: "我在听。" }));
  applyFrame(view, frame("reply.playback", { turn_id: "T1", sentence_id: "s1", state: "started" }));
  // 降级到字幕：同一条句子先 started 再 shown，不会有 ended。
  applyFrame(view, frame("reply.playback", { turn_id: "T1", sentence_id: "s1", state: "shown" }));
  assert.equal(view.playback, null);
  applyFrame(view, frame("turn.state", { turn_id: "T1", state: "ready" }));
  applyFrame(view, frame("turn.state", { turn_id: "T2", state: "listening" }));
  assert.equal(view.turn, "T2");
  assert.equal(view.state, "listening");
});

test("an ended receipt clears its plan even after the next turn began preparing", (t) => {
  const view = createReplay();
  applyFrame(view, frame("turn.state", { turn_id: "T1", state: "preparing" }));
  applyFrame(view, frame("reply.text", { turn_id: "T1", sentence_id: "s1", text: "我在听。" }));
  applyFrame(view, frame("reply.playback", { turn_id: "T1", sentence_id: "s1", state: "started" }));
  applyFrame(view, frame("turn.state", { turn_id: "T2", state: "preparing" }));
  applyFrame(view, frame("reply.playback", { turn_id: "T1", sentence_id: "s1", state: "ended" }));
  assert.equal(view.sentences.size, 0);
  applyFrame(view, frame("turn.state", { turn_id: "T2", state: "listening" }));
  assert.equal(view.turn, "T2");
  assert.equal(view.state, "listening");
});

test("an ended receipt without started does not leave a permanent plan", (t) => {
  const view = createReplay();
  applyFrame(view, frame("turn.state", { turn_id: "T1", state: "preparing" }));
  applyFrame(view, frame("reply.text", { turn_id: "T1", sentence_id: "s1", text: "我在听。" }));
  applyFrame(view, frame("reply.playback", { turn_id: "T1", sentence_id: "s1", state: "ended" }));
  assert.equal(view.sentences.size, 0);
  applyFrame(view, frame("turn.state", { turn_id: "T1", state: "ready" }));
  applyFrame(view, frame("turn.state", { turn_id: "T2", state: "listening" }));
  assert.equal(view.turn, "T2");
});

test("a late started after shown cannot revive an empty playback", (t) => {
  const view = createReplay();
  applyFrame(view, frame("turn.state", { turn_id: "T1", state: "preparing" }));
  applyFrame(view, frame("reply.text", { turn_id: "T1", sentence_id: "s1", text: "我在听。" }));
  applyFrame(view, frame("reply.playback", { turn_id: "T1", sentence_id: "s1", state: "shown" }));
  applyFrame(view, frame("reply.playback", { turn_id: "T1", sentence_id: "s1", state: "started" }));
  assert.equal(view.playback, null);
  applyFrame(view, frame("turn.state", { turn_id: "T2", state: "listening" }));
  assert.equal(view.turn, "T2");
});

test("a cancelled turn clears its sentence plan so later turns are not blocked", (t) => {
  const view = createReplay();
  applyFrame(view, frame("turn.state", { turn_id: "T1", state: "preparing" }));
  applyFrame(view, frame("reply.text", { turn_id: "T1", sentence_id: "s1", text: "我在听。" }));
  applyFrame(view, frame("reply.playback", { turn_id: "T1", sentence_id: "s1", state: "started" }));
  applyFrame(view, frame("turn.cancel", { turn_id: "T1" }));
  assert.equal(view.sentences.size, 0);
  assert.equal(view.state, "interrupted");
  applyFrame(view, frame("turn.state", { turn_id: "T2", state: "listening" }));
  assert.equal(view.turn, "T2");
  assert.equal(view.state, "listening");
});
