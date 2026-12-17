import { createPlayer as createBrowserPlayer } from "./player.mjs";
import { applyFrame, createReplay } from "./replay.mjs";

const keyOf = (turn, sentence) => JSON.stringify([turn, sentence]);
const playbackTimeout = 3000;
const EXPRESSIONS = new Set([
  "neutral", "attentive", "concern", "thoughtful", "clarify", "relief", "interrupted",
]);
// 说话时沿用的是“倾听”的那张脸，而不是回到空白；真正的计划在每条字幕入队时
// 按 sentence_id 锁定。voice_style 是没有视觉线索时的安全基线。
const VOICE_EXPRESSIONS = {
  neutral: "attentive", gentle: "concern", practice: "attentive", check_in: "clarify",
};
const expressionOf = (value) => (EXPRESSIONS.has(value) ? value : null);
const MOUTH_ATTACK_MS = 22;
const MOUTH_RELEASE_MS = 45;
const MOUTH_SILENT_LEVEL = 0.025;
const MOUTH_FULL_OPEN_LEVEL = 0.70;
const MOUTH_STEPS = 32;

export function mount(bootstrap, send, {
  createPlayer = createBrowserPlayer,
  onView = () => {},
  onEvent = () => {},
  onTiming = () => {},
  expressionFor = () => null,
} = {}) {
  const view = createReplay();
  const queue = new Map();
  const receivedText = new Set();
  const spoken = new Set();
  const receipts = new Set();
  // 整轮语音降级过的回合：之后才到达的字幕只能显示，不能再单独出声。
  const degraded = new Set();
  let audioOutput = false;
  let voiceId = bootstrap.voice ?? null;
  let connected = false;
  let disposed = false;
  let voiceRequest = 0;
  let timeout;
  let mouth = "closed";
  let mouthLevel = 0;
  let smoothedLevel = 0;
  let levelAt = 0;
  let transcript = "";
  let sceneBase = bootstrap.scene_id;
  let sceneTurn;
  let sceneLocked = false;
  // 服务端只给整轮状态；表情计划按句锁定，轮次一变就作废，防止跨轮残留。
  let turnExpression;
  let turnExpressionTurn;
  view.scene = sceneBase;

  const player = createPlayer({ onPlayback, onLevel, onError: fallback, onTiming });
  const head = () => queue.values().next().value;
  const publish = (change) => onView({ ...view, mouth, mouthLevel, transcript, connected }, change);
  const reduce = (message) => applyFrame(view, { message });
  // 这些集合只增不删会随 30 分钟长会话单调增长；重连时整段连接状态已作废。
  function resetConnectionState() {
    receivedText.clear();
    spoken.clear();
    receipts.clear();
    degraded.clear();
    view.cancelled.clear();
  }
  const message = (type, fields) => ({ ...fields, v: 1, type, session_id: bootstrap.session_id });
  const emit = (type, fields) => connected && !disposed && send(message(type, fields)) !== false;
  const readyFields = () => ({ audio_output: audioOutput, ...(voiceId ? { voice: voiceId } : {}) });

  function receipt(turn, sentence, state, time = performance.now()) {
    const token = JSON.stringify([turn, sentence, state]);
    if (receipts.has(token)) return;
    receipts.add(token);
    emit("reply.playback", { turn_id: turn, sentence_id: sentence, state, t_ms: Math.max(0, Math.round(time)) });
  }

  function localExpression() {
    try {
      return expressionOf(expressionFor());
    } catch {
      return null;
    }
  }

  function sentenceExpression(turn, voiceStyle) {
    // 优先级：此刻用户脸上的本地反射 > 本轮服务端表情 > 语调基线。
    return localExpression()
      ?? (turn === turnExpressionTurn ? turnExpression : null)
      ?? expressionOf(VOICE_EXPRESSIONS[voiceStyle])
      ?? "attentive";
  }

  function complete(entry, state, time) {
    queue.delete(entry.key);
    clearTimeout(timeout);
    mouth = "closed";
    mouthLevel = 0;
    reduce(message("reply.playback", { turn_id: entry.turn, sentence_id: entry.sentence, state }));
    view.playback = null;
    view.sentences.delete(entry.key);
    publish();
    receipt(entry.turn, entry.sentence, state, time);
    pump();
  }

  function onPlayback(turn, sentence, state, time = performance.now()) {
    if (disposed) return;
    const key = keyOf(turn, sentence);
    if (state === "cancelled") {
      if (spoken.delete(key)) receipt(turn, sentence, state, time);
      return;
    }
    const entry = head();
    if (entry?.key !== key || view.cancelled.has(turn)) return;
    if (state === "started") {
      spoken.add(key);
      mouth = "slightly_open";
      mouthLevel = smoothedLevel = 0.08;
      levelAt = time;
      reduce(message("reply.playback", { turn_id: turn, sentence_id: sentence, state }));
      // 同一句的字幕、口型和表情：只在真正开始出声时切换。
      if (entry.expression) view.expression = entry.expression;
      publish();
      receipt(turn, sentence, state, time);
    } else if (state === "ended") {
      spoken.delete(key);
      complete(entry, state, time);
    }
  }

  function onLevel(turn, sentence, value, time = performance.now()) {
    if (disposed || view.playback !== keyOf(turn, sentence)) return;
    const level = Math.max(0, Math.min(1, Number(value) || 0));
    const elapsed = Math.max(0, time - levelAt);
    const response = level > smoothedLevel ? MOUTH_ATTACK_MS : MOUTH_RELEASE_MS;
    smoothedLevel = level + (smoothedLevel - level) * Math.exp(-elapsed / response);
    levelAt = time;

    // 分开进入和退出的阈值，避免音量在边界小幅波动时来回切换嘴型。
    const wideThreshold = mouth === "wide" ? 0.38 : 0.50;
    const openThreshold = mouth === "closed" ? 0.05 : MOUTH_SILENT_LEVEL;
    let next = "closed";
    if (smoothedLevel >= wideThreshold) next = "wide";
    else if (smoothedLevel >= openThreshold) next = "slightly_open";
    const normalized = Math.min(1, (smoothedLevel - MOUTH_SILENT_LEVEL) / (MOUTH_FULL_OPEN_LEVEL - MOUTH_SILENT_LEVEL));
    const opening = next === "closed" ? 0 : Math.max(1, Math.round(normalized * MOUTH_STEPS)) / MOUTH_STEPS;
    if (mouth === next && mouthLevel === opening) return;
    mouth = next;
    mouthLevel = opening;
    publish("mouth");
  }

  function fallback(turn, sentence, reason) {
    // 失败消息可能先于该句的 reply.text 到达；先记在轮上，后到的句子也只能
    // 显示字幕。已经播出的句子保留进度，绝不跳过失败句去单独播放后一句。
    if (!turn) {
      view.notice = reason;
      return;
    }
    degraded.add(turn);
    const entry = queue.get(keyOf(turn, sentence));
    if (!entry) return;
    entry.fallback = reason;
    let after = false;
    for (const other of queue.values()) {
      if (other.key === entry.key) {
        after = true;
        continue;
      }
      if (after && other.turn === turn && !other.fallback) other.fallback = reason;
    }
    if (entry === head()) pump();
  }

  function degradeTurn(turn, reason) {
    // 没有 turn_id 的整轮错误：只能提示，不能把整条连接降级。
    if (!turn) {
      view.notice = reason;
      return;
    }
    // 没有 sentence_id 的整轮错误：正在播的那句保留，其余未开始的都转字幕。
    degraded.add(turn);
    const playing = view.playback;
    for (const [key, entry] of queue) {
      if (entry.turn === turn && !entry.fallback && key !== playing) entry.fallback = reason;
    }
    const entry = head();
    if (entry && entry.turn === turn && entry.fallback) pump();
  }

  function pump() {
    clearTimeout(timeout);
    if (!connected || disposed) return;
    const entry = head();
    if (!entry) return;
    if (!entry.voice || entry.fallback) {
      if (entry.fallback) {
        view.notice = entry.fallback;
        if (player.stopSentence) player.stopSentence(entry.turn, entry.sentence);
        else player.stopTurn(entry.turn);
      }
      complete(entry, "shown");
      return;
    }
    try {
      while (head() === entry && entry.frames.length) player.queueAudio(entry.frames.shift());
    } catch {
      fallback(entry.turn, entry.sentence, "语音播放失败，已显示字幕。");
      return;
    }
    if (head() === entry && !entry.final) {
      timeout = setTimeout(
        () => fallback(entry.turn, entry.sentence, "语音等待超时，已显示字幕。"),
        playbackTimeout,
      );
    }
  }

  function cancelTurn(turn, reason, notify) {
    if (!turn || view.cancelled.has(turn)) return "already_cancelled";
    const result = reduce(message("turn.cancel", { turn_id: turn, reason }));
    const changedHead = head()?.turn === turn;
    for (const [key, entry] of queue) {
      if (entry.turn !== turn) continue;
      queue.delete(key);
      view.sentences.delete(key);
    }
    if (view.turn === turn) {
      mouth = "closed";
      mouthLevel = 0;
    }
    if (turnExpressionTurn === turn) {
      turnExpression = turnExpressionTurn = undefined;
    }
    if (sceneTurn === turn) {
      sceneTurn = undefined;
      if (!sceneLocked) view.scene = sceneBase;
    }
    player.stopTurn(turn);
    publish();
    if (notify) emit("turn.cancel", { turn_id: turn, reason });
    if (changedHead) pump();
    return result;
  }

  function applyEvent(event) {
    if (disposed || !connected || event.v !== 1 || event.session_id !== bootstrap.session_id) return;
    if (event.type === "turn.cancel") {
      const result = cancelTurn(event.turn_id, event.reason, false);
      onEvent(event, result);
      return;
    }
    const turn = event.turn_id;
    const key = keyOf(turn, event.sentence_id);
    if (view.cancelled.has(turn) && event.type === "session.error") {
      onEvent(event, "drop_cancelled");
      return;
    }
    if (event.type === "scene.set" && sceneLocked) {
      if (!turn) sceneBase = event.scene_id;
      onEvent(event, "scene_locked");
      return;
    }
    if (event.type === "turn.state" && !view.cancelled.has(turn)) {
      if (event.state === "preparing" && turn !== view.turn) {
        // 只有“新一轮开始生成”才允许顶掉旧回合；listening/waiting/ready/closing
        // 可能是同一段话或用户刚开口，绝不能因此取消正在播放的回复。
        if (head()?.turn === view.turn) cancelTurn(view.turn, "next_turn", false);
        turnExpression = turnExpressionTurn = undefined;
        view.notice = "";
      }
      // 服务端偶尔会带整轮表情（例如用户刚有新鲜视觉线索）。它只属于该轮，
      // 进入下一轮时已经清空；客户端本地的逐句计划仍然优先。
      const declared = expressionOf(event.expression);
      if (declared) {
        turnExpression = declared;
        turnExpressionTurn = turn;
      }
    }
    if (event.type === "reply.text" && receivedText.has(key)) return;
    const result = reduce(event);
    onEvent(event, result);
    if (result !== "handle") return;

    // 合同允许 turn.state speaking 带整轮表情；但正在播的那句已经锁定
    // 逐句计划，不能被整轮声明中途改脸。声明的表情仍然记在 turnExpression，
    // 供之后入队的句子使用。
    if (event.type === "turn.state" && event.state === "speaking"
        && expressionOf(event.expression)) {
      const entry = head();
      if (entry?.expression && view.playback === keyOf(entry.turn, entry.sentence)) {
        view.expression = entry.expression;
      }
    }

    switch (event.type) {
      case "reply.text": {
        receivedText.add(key);
        const wasEmpty = queue.size === 0;
        queue.set(key, {
          key, turn, sentence: event.sentence_id, voice: audioOutput, nextSeq: 0, frames: [],
          // 表情计划随这句话入队锁定；没有出声（shown/取消）就不会启用。
          expression: sentenceExpression(turn, event.voice_style),
          fallback: degraded.has(turn) ? "语音暂不可用，已切换到字幕。" : undefined,
        });
        if (wasEmpty) pump();
        break;
      }
      case "reply.audio": {
        const entry = queue.get(key);
        if (!entry?.voice || entry.fallback || entry.final || event.seq < entry.nextSeq) return;
        if (event.seq !== entry.nextSeq || (entry.rate && entry.rate !== event.sample_rate)) {
          fallback(turn, event.sentence_id, "语音块不完整，已显示字幕。");
          return;
        }
        entry.nextSeq += 1;
        entry.rate = event.sample_rate;
        entry.final = event.is_last;
        entry.frames.push(event);
        if (entry === head()) pump();
        return;
      }
      case "session.error": {
        if (event.code === "AUDIO_GAP") {
          // 上行音频丢块只重置该段 ASR；提示“再说一次”，下行语音继续正常播放。
          view.notice = event.message || "音频序号不连续，已重新开始这一段，请再说一次。";
          break;
        }
        if (event.code !== "TTS_UNAVAILABLE") break;
        const reason = event.message || "语音暂不可用，已切换到字幕。";
        const sentence = event.sentence_id;
        // 合同允许 turn_id 与 sentence_id 独立省略；只带句子时按当前队列定位
        // 所属回合，不能把整条连接降级（句子 ID 只在回合内唯一）。
        const owner = turn
          || [...queue.values()].find((entry) => entry.sentence === sentence)?.turn;
        if (owner && sentence) fallback(owner, sentence, reason);
        else if (owner) degradeTurn(owner, reason);
        else view.notice = reason;
        break;
      }
      case "transcript":
        transcript = event.text;
        break;
      case "scene.set":
        sceneTurn = turn;
        if (!turn) sceneBase = event.scene_id;
        break;
    }
    publish();
  }

  function interrupt(reason = "barge_in", turn = getActiveTurn()) {
    if (turn === view.turn) cancelTurn(turn, reason, true);
  }

  function getActiveTurn() {
    return head()?.turn ?? (view.state === "preparing" ? view.turn : null);
  }

  function disconnect() {
    connected = false;
    for (const turn of new Set([view.turn, ...Array.from(queue.values(), (entry) => entry.turn)])) {
      cancelTurn(turn, "connection_closed", false);
    }
    view.state = "ready";
    view.expression = "neutral";
    turnExpression = turnExpressionTurn = undefined;
    resetConnectionState();
    publish();
  }

  return {
    applyEvent, disconnect, interrupt, getActiveTurn, emit,
    ready() {
      connected = true;
      resetConnectionState();
      emit("session.ready", readyFields());
      publish();
    },
    async setVoice(value) {
      if (value && !bootstrap.features.tts) return false;
      const request = ++voiceRequest;
      if (value) {
        try {
          await player.enable?.();
        } catch {
          if (disposed || request !== voiceRequest) return audioOutput;
          view.notice = "浏览器暂时无法播放语音，已启用字幕。";
          publish();
          return false;
        }
      }
      if (disposed || request !== voiceRequest) return audioOutput;
      audioOutput = value;
      emit("session.ready", readyFields());
      if (!value && head()?.voice) {
        for (const entry of queue.values()) if (entry.voice) entry.fallback = "对白已静音，已显示字幕。";
        pump();
      }
      return audioOutput;
    },
    setVoiceId(value) {
      if (!bootstrap.features.tts) return;
      voiceId = value || null;
      emit("session.ready", readyFields());
    },
    setSceneLock(value) { sceneLocked = value; },
    dispose() {
      if (disposed) return;
      disposed = true;
      clearTimeout(timeout);
      player.dispose();
    },
  };
}
