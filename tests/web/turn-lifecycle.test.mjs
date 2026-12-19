import assert from "node:assert/strict";
import { test } from "node:test";
import { mount } from "../../web/avatar-preview/live-session.mjs";

function setup({ tts = false, expressionFor } = {}) {
  let pose;
  let player;
  const stopCalls = [];
  const queued = [];
  const sent = [];
  const session = mount(
    { session_id: "session", scene_id: "default", features: { tts } },
    (message) => { sent.push(message); return true; },
    {
      createPlayer(callbacks) {
        player = callbacks;
        return {
          queueAudio(frame) { queued.push(frame); },
          stopTurn(turn) { stopCalls.push(turn); },
          stopSentence() {},
          dispose() {},
        };
      },
      onView(view) { pose = view; },
      ...(expressionFor ? { expressionFor } : {}),
    },
  );
  session.ready();
  const event = (type, fields) =>
    session.applyEvent({ v: 1, session_id: "session", type, turn_id: fields.turn_id, ...fields });
  const startReply = (turn = "T1") => {
    event("turn.state", { turn_id: turn, state: "preparing", reason: "input" });
    event("reply.text", { turn_id: turn, sentence_id: "s1", text: "我在听。", voice_style: "neutral" });
    event("reply.playback", { turn_id: turn, sentence_id: "s1", state: "started" });
  };
  return { session, event, startReply, stopCalls, queued, sent,
           player: () => player, view: () => pose };
}

test("listening for a new utterance never cancels the reply that is still playing", async (t) => {
  // 纯字幕句没有“正在播的回复”；这条守卫只在真的开启语音时才有意义。
  const { session, event, startReply, stopCalls, view } = setup({ tts: true });
  t.after(() => session.dispose());
  await session.setVoice(true);
  startReply("T1");
  event("turn.state", { turn_id: "T2", state: "listening", reason: "voice_started" });
  // 旧回复还在播时，界面不切走也不取消；等真正的 barge-in 才停声。
  assert.deepEqual(stopCalls, []);
  assert.equal(view().turn, "T1");
  assert.equal(view().state, "speaking");
  assert.equal(view().cancelled.has("T1"), false);
});

test("waiting and ready do not cancel either", (t) => {
  const { session, event, startReply, stopCalls } = setup();
  t.after(() => session.dispose());
  startReply("T1");
  event("turn.state", { turn_id: "T2", state: "waiting", reason: "silence" });
  event("turn.state", { turn_id: "T2", state: "ready", reason: "noop" });
  assert.deepEqual(stopCalls, []);
});

test("ready for another turn does not steal the caption from a playing reply", async (t) => {
  // 另一轮 ready 只是空闲回执；旧回复还有句子在队列里时不能切走视图，
  // 否则 s2 started 会被当作非当前轮丢弃，字幕停在 s1。
  const { session, event, player, view } = setup({ tts: true });
  t.after(() => session.dispose());
  await session.setVoice(true);
  event("turn.state", { turn_id: "T1", state: "preparing", reason: "input" });
  event("reply.text", { turn_id: "T1", sentence_id: "s1", text: "第一句。", voice_style: "neutral" });
  event("reply.text", { turn_id: "T1", sentence_id: "s2", text: "第二句。", voice_style: "neutral" });
  player().onPlayback("T1", "s1", "started", 1000);
  event("turn.state", { turn_id: "T2", state: "ready", reason: "noop" });
  assert.equal(view().turn, "T1");
  assert.equal(view().state, "speaking");
  assert.equal(view().playback, JSON.stringify(["T1", "s1"]));
  player().onPlayback("T1", "s1", "ended", 3000);
  player().onPlayback("T1", "s2", "started", 4000);
  assert.equal(view().turn, "T1");
  assert.equal(view().state, "speaking");
  assert.equal(view().playback, JSON.stringify(["T1", "s2"]));
  assert.equal(view().caption, "第一句。\n第二句。");
  assert.equal(view().replyProgress.caption, "第二句。");
});

test("only a new preparing turn supersedes old audio", async (t) => {
  // features.tts 只是能力声明；要真正启用语音输出，旧句才会留在播放队列里。
  const { session, event, startReply, stopCalls, view } = setup({ tts: true });
  t.after(() => session.dispose());
  await session.setVoice(true);
  startReply("T1");
  event("turn.state", { turn_id: "T2", state: "preparing", reason: "voice_input" });
  assert.deepEqual(stopCalls, ["T1"]);
  assert.equal(view().cancelled.has("T1"), true);
});

test("listening after an explicit cancel is not dropped", (t) => {
  const { session, event, stopCalls, view } = setup();
  t.after(() => session.dispose());
  event("turn.cancel", { turn_id: "T1", reason: "barge_in" });
  event("turn.state", { turn_id: "T2", state: "listening", reason: "voice_started" });
  // 显式取消本身要停掉 T1；关键是随后的 listening 不能被丢掉。
  assert.deepEqual(stopCalls, ["T1"]);
  assert.equal(view().state, "listening");
});

test("first-sentence TTS failure never plays the second sentence alone", async (t) => {
  const { session, event, queued, sent } = setup({ tts: true });
  t.after(() => session.dispose());
  await session.setVoice(true);
  event("turn.state", { turn_id: "T1", state: "preparing", reason: "input" });
  event("reply.text", { turn_id: "T1", sentence_id: "s1", text: "第一句。", voice_style: "neutral" });
  event("reply.text", { turn_id: "T1", sentence_id: "s2", text: "第二句。", voice_style: "neutral" });
  event("session.error", { turn_id: "T1", sentence_id: "s1", code: "TTS_UNAVAILABLE",
                           message: "语音暂不可用，已切换到字幕。" });
  // 后句的音频即使晚到，也不能再进播放器。
  event("reply.audio", { turn_id: "T1", sentence_id: "s2", seq: 0, sample_rate: 22050,
                         codec: "pcm_s16le", data: "AAA=", is_last: true });
  assert.deepEqual(queued, []);
  assert.equal(sent.some((m) => m.type === "reply.playback" && m.state === "started"), false);
  const shown = sent.filter((m) => m.type === "reply.playback" && m.state === "shown")
                    .map((m) => m.sentence_id);
  assert.deepEqual(shown, ["s1", "s2"]);
});

test("an error for a not-yet-received sentence silences the rest of that turn", async (t) => {
  const { session, event, queued, sent, player } = setup({ tts: true });
  t.after(() => session.dispose());
  await session.setVoice(true);
  event("turn.state", { turn_id: "T1", state: "preparing", reason: "input" });
  event("reply.text", { turn_id: "T1", sentence_id: "s1", text: "第一句。", voice_style: "neutral" });
  event("reply.audio", { turn_id: "T1", sentence_id: "s1", seq: 0, sample_rate: 22050,
                         codec: "pcm_s16le", data: "AAA=", is_last: true });
  player().onPlayback("T1", "s1", "started", 100);
  player().onPlayback("T1", "s1", "ended", 200);
  // 错误先到，第二句的字幕后到：不能把它当成一条正常的有声句子。
  event("session.error", { turn_id: "T1", sentence_id: "s2", code: "TTS_UNAVAILABLE",
                           message: "语音暂不可用，已切换到字幕。" });
  event("reply.text", { turn_id: "T1", sentence_id: "s2", text: "第二句。", voice_style: "neutral" });
  event("reply.audio", { turn_id: "T1", sentence_id: "s2", seq: 0, sample_rate: 22050,
                         codec: "pcm_s16le", data: "AAA=", is_last: true });
  assert.equal(queued.length, 1);
  assert.deepEqual(sent.filter((m) => m.type === "reply.playback" && m.sentence_id === "s2")
                        .map((m) => m.state), ["shown"]);
});

test("a turn-level error without a sentence id only silences what has not started", async (t) => {
  const { session, event, queued, sent } = setup({ tts: true });
  t.after(() => session.dispose());
  await session.setVoice(true);
  event("turn.state", { turn_id: "T1", state: "preparing", reason: "input" });
  event("reply.text", { turn_id: "T1", sentence_id: "s1", text: "第一句。", voice_style: "neutral" });
  event("reply.text", { turn_id: "T1", sentence_id: "s2", text: "第二句。", voice_style: "neutral" });
  event("session.error", { turn_id: "T1", code: "TTS_UNAVAILABLE",
                           message: "语音暂不可用，已切换到字幕。" });
  assert.deepEqual(queued, []);
  const shown = sent.filter((m) => m.type === "reply.playback" && m.state === "shown")
                    .map((m) => m.sentence_id);
  assert.deepEqual(shown, ["s1", "s2"]);
});

test("mid-turn failure keeps the sentence already heard and only shows the rest", async (t) => {
  const { session, event, queued, player } = setup({ tts: true });
  t.after(() => session.dispose());
  await session.setVoice(true);
  event("turn.state", { turn_id: "T1", state: "preparing", reason: "input" });
  event("reply.text", { turn_id: "T1", sentence_id: "s1", text: "第一句。", voice_style: "neutral" });
  event("reply.text", { turn_id: "T1", sentence_id: "s2", text: "第二句。", voice_style: "neutral" });
  event("reply.audio", { turn_id: "T1", sentence_id: "s1", seq: 0, sample_rate: 22050,
                         codec: "pcm_s16le", data: "AAA=", is_last: true });
  assert.equal(queued.length, 1);
  player().onPlayback("T1", "s1", "started", 100);
  player().onPlayback("T1", "s1", "ended", 200);
  event("session.error", { turn_id: "T1", sentence_id: "s2", code: "TTS_UNAVAILABLE",
                           message: "语音暂不可用，已切换到字幕。" });
  // 第一句已经播过，不重放；第二句只显示字幕。
  assert.equal(queued.length, 1);
});

function speak(event, turn, sentence, style = "neutral") {
  event("reply.text", { turn_id: turn, sentence_id: sentence, text: sentence, voice_style: style });
  event("reply.audio", { turn_id: turn, sentence_id: sentence, seq: 0, sample_rate: 22050,
                         codec: "pcm_s16le", data: "AAA=", is_last: true });
}

test("each sentence binds its own expression and restores the listening face", async (t) => {
  const plans = ["relief", "concern"];
  const { session, event, player, view } = setup({ tts: true, expressionFor: () => plans.shift() ?? null });
  t.after(() => session.dispose());
  await session.setVoice(true);
  event("turn.state", { turn_id: "T1", state: "preparing", reason: "input" });
  speak(event, "T1", "s1");
  speak(event, "T1", "s2");
  assert.equal(view().expression, "thoughtful");

  player().onPlayback("T1", "s1", "started", 100);
  assert.equal(view().expression, "relief");
  player().onPlayback("T1", "s1", "ended", 200);
  assert.equal(view().state, "listening");
  assert.equal(view().expression, "attentive");

  player().onPlayback("T1", "s2", "started", 300);
  assert.equal(view().expression, "concern");
  player().onPlayback("T1", "s2", "ended", 400);
  assert.equal(view().expression, "attentive");
});

test("a speaking echo without an expression keeps the sentence's planned face", async (t) => {
  const { session, event, player, view } = setup({ tts: true, expressionFor: () => "relief" });
  t.after(() => session.dispose());
  await session.setVoice(true);
  event("turn.state", { turn_id: "T1", state: "preparing", reason: "input" });
  speak(event, "T1", "s1");
  player().onPlayback("T1", "s1", "started", 100);
  assert.equal(view().expression, "relief");
  // 服务端在 started 回执后会补发不带 expression 的 speaking 状态同步；
  // 它不能把逐句计划改回 neutral。
  event("turn.state", { turn_id: "T1", state: "speaking" });
  assert.equal(view().expression, "relief");
});

test("a turn expression in a speaking echo cannot override the playing sentence", async (t) => {
  const plans = ["relief", "concern"];
  const { session, event, player, view } = setup({ tts: true, expressionFor: () => plans.shift() ?? null });
  t.after(() => session.dispose());
  await session.setVoice(true);
  event("turn.state", { turn_id: "T1", state: "preparing", reason: "input" });
  speak(event, "T1", "s1");
  speak(event, "T1", "s2");
  player().onPlayback("T1", "s1", "started", 100);
  assert.equal(view().expression, "relief");
  // 合同允许 speaking 带整轮表情；正在播的句子仍按自己的计划。
  event("turn.state", { turn_id: "T1", state: "speaking", expression: "attentive" });
  assert.equal(view().expression, "relief");
  player().onPlayback("T1", "s1", "ended", 200);
  player().onPlayback("T1", "s2", "started", 300);
  assert.equal(view().expression, "concern");
});

test("a caption-only sentence never applies its speaking expression", async (t) => {
  const { session, event, view } = setup({ tts: true, expressionFor: () => "concern" });
  t.after(() => session.dispose());
  await session.setVoice(true);
  event("turn.state", { turn_id: "T1", state: "preparing", reason: "input" });
  event("reply.text", { turn_id: "T1", sentence_id: "s1", text: "第一句。", voice_style: "neutral" });
  event("session.error", { turn_id: "T1", sentence_id: "s1", code: "TTS_UNAVAILABLE",
                           message: "语音暂不可用，已切换到字幕。" });
  assert.equal(view().state, "listening");
  assert.equal(view().expression, "attentive");
});

test("without a visual cue the spoken face follows the voice baseline, not neutral", async (t) => {
  const { session, event, player, view } = setup({ tts: true });
  t.after(() => session.dispose());
  await session.setVoice(true);
  event("turn.state", { turn_id: "T1", state: "preparing", reason: "input" });
  speak(event, "T1", "s1", "gentle");
  player().onPlayback("T1", "s1", "started", 100);
  assert.equal(view().expression, "concern");
});

test("a server expression belongs to its own turn and never leaks forward", async (t) => {
  const { session, event, player, view } = setup({ tts: true });
  t.after(() => session.dispose());
  await session.setVoice(true);
  event("turn.state", { turn_id: "T1", state: "preparing", reason: "input", expression: "clarify" });
  speak(event, "T1", "s1");
  player().onPlayback("T1", "s1", "started", 100);
  assert.equal(view().expression, "clarify");
  player().onPlayback("T1", "s1", "ended", 200);

  event("turn.state", { turn_id: "T2", state: "preparing", reason: "input" });
  speak(event, "T2", "s2");
  player().onPlayback("T2", "s2", "started", 300);
  assert.equal(view().expression, "attentive");
});

test("cancel clears the sentence plan and a late start cannot revive it", async (t) => {
  let local = "relief";
  const { session, event, player, view } = setup({ tts: true, expressionFor: () => local });
  t.after(() => session.dispose());
  await session.setVoice(true);
  event("turn.state", { turn_id: "T1", state: "preparing", reason: "input" });
  speak(event, "T1", "s1");
  player().onPlayback("T1", "s1", "started", 100);
  assert.equal(view().expression, "relief");

  event("turn.cancel", { turn_id: "T1", reason: "barge_in" });
  assert.equal(view().state, "interrupted");
  local = null;
  player().onPlayback("T1", "s1", "started", 200);
  assert.equal(view().expression, "interrupted");

  event("turn.state", { turn_id: "T2", state: "preparing", reason: "input" });
  speak(event, "T2", "s2");
  player().onPlayback("T2", "s2", "started", 300);
  assert.equal(view().expression, "attentive");
});

test("reconnect drops expression plans and returns to a neutral face", async (t) => {
  let local = "relief";
  const { session, event, player, view } = setup({ tts: true, expressionFor: () => local });
  t.after(() => session.dispose());
  await session.setVoice(true);
  event("turn.state", { turn_id: "T1", state: "preparing", reason: "input" });
  speak(event, "T1", "s1");
  player().onPlayback("T1", "s1", "started", 100);
  assert.equal(view().expression, "relief");

  session.disconnect();
  assert.equal(view().state, "ready");
  assert.equal(view().expression, "neutral");
  local = null;
  session.ready();
  event("turn.state", { turn_id: "T2", state: "preparing", reason: "input" });
  speak(event, "T2", "s2");
  player().onPlayback("T2", "s2", "started", 300);
  assert.equal(view().expression, "attentive");
});

test("a session-wide AUDIO_GAP notice never silences later audio", async (t) => {
  const { session, event, queued, view } = setup({ tts: true });
  t.after(() => session.dispose());
  await session.setVoice(true);
  // 上行丢块（AUDIO_GAP）只重置该段 ASR，不是 TTS 输出故障；提示后必须继续出声。
  assert.doesNotThrow(() => event("session.error", {
    code: "AUDIO_GAP", message: "音频序号不连续，已重新开始这一段，请再说一次。",
  }));
  assert.match(view().notice, /音频序号不连续/);
  event("turn.state", { turn_id: "T2", state: "preparing", reason: "input" });
  event("reply.text", { turn_id: "T2", sentence_id: "s1", text: "你好。", voice_style: "neutral" });
  event("reply.audio", { turn_id: "T2", sentence_id: "s1", seq: 0, sample_rate: 22050,
                         codec: "pcm_s16le", data: "AAA=", is_last: true });
  assert.equal(queued.length, 1);
});

test("a sentence-only TTS error degrades that turn, not the whole connection", async (t) => {
  const { session, event, queued, sent } = setup({ tts: true });
  t.after(() => session.dispose());
  await session.setVoice(true);
  event("turn.state", { turn_id: "T1", state: "preparing", reason: "input" });
  event("reply.text", { turn_id: "T1", sentence_id: "s1", text: "第一句。", voice_style: "neutral" });
  event("reply.text", { turn_id: "T1", sentence_id: "s2", text: "第二句。", voice_style: "neutral" });
  // 合同允许只带 sentence_id：按句子找到所属回合，只降级这一轮。
  event("session.error", { sentence_id: "s1", code: "TTS_UNAVAILABLE",
                           message: "语音暂不可用，已切换到字幕。" });
  event("reply.audio", { turn_id: "T1", sentence_id: "s2", seq: 0, sample_rate: 22050,
                         codec: "pcm_s16le", data: "AAA=", is_last: true });
  assert.deepEqual(queued, []);
  const shown = sent.filter((m) => m.type === "reply.playback" && m.state === "shown")
                    .map((m) => m.sentence_id);
  assert.deepEqual(shown, ["s1", "s2"]);
  // 下一轮不受影响。
  event("turn.state", { turn_id: "T2", state: "preparing", reason: "input" });
  event("reply.text", { turn_id: "T2", sentence_id: "s1", text: "第三句。", voice_style: "neutral" });
  event("reply.audio", { turn_id: "T2", sentence_id: "s1", seq: 0, sample_rate: 22050,
                         codec: "pcm_s16le", data: "AAA=", is_last: true });
  assert.equal(queued.length, 1);
});
