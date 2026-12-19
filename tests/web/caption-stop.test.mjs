import test from "node:test";
import assert from "node:assert/strict";
import {mount} from "../../web/avatar-preview/live-session.mjs";

function fixture(t) {
  let current, player;
  const sent = [], stopped = [];
  const session = mount({session_id:"s", features:{tts:true}}, e=>sent.push(e), {
    createPlayer(cb) {
      player = cb;
      return {queueAudio(){}, stopTurn(turn){stopped.push(turn)}, dispose(){}};
    },
    onView(v){current=v}
  });
  t.after(()=>session.dispose());
  session.ready();
  const event=(type,data={},turn="A")=>session.applyEvent({v:1,session_id:"s",turn_id:turn,type,...data});
  const prepare=turn=>event("turn.state",{state:"preparing"},turn);
  const text=(id,turn)=>event("reply.text",{sentence_id:id,text:id},turn);
  prepare("A");
  return {player,session,stopped,sent,event,prepare,text,view:()=>current};
}
test("silent sentences accumulate without duplicating history and reset at the next turn", t=>{
  const {text,view,prepare}=fixture(t);
  text("一");text("二");text("二");
  assert.equal(view().caption,"一\n二");
  assert.equal(view().replyProgress.caption,"二");
  assert.equal(view().replyProgress.status,"shown");
  prepare("B");assert.equal(view().caption,"");
  text("三","B");assert.equal(view().caption,"三");
});
test("late audio after interruption cannot restart the mouth or affect the next turn", async t=>{
  const {player,session,stopped,sent,text,view,prepare,event}=fixture(t);
  await session.setVoice(true);
  text("一");text("二");assert.equal(view().caption,"");
  player.onPlayback("A","一","started",0);
  player.onLevel("A","一",.8,80);
  assert.ok(view().mouthLevel>0);
  assert.equal(view().caption,"一");
  event("turn.state",{state:"waiting"});
  assert.ok(view().playback);
  session.interrupt();session.interrupt();
  assert.equal(view().mouthLevel,0);
  assert.deepEqual(stopped,["A"]);
  assert.equal(sent.filter(e=>e.type==="turn.cancel").length,1);
  prepare("B");text("三","B");
  player.onPlayback("A","二","started");player.onLevel("A","一",1);
  assert.equal(view().mouthLevel,0);assert.equal(view().caption,"");
  player.onPlayback("B","三","started");assert.equal(view().caption,"三");
});
test("first failure shows the entire turn and late audio cannot restart it",async t=>{
  const {player,session,text,view}=fixture(t);
  await session.setVoice(true);text("一");text("二");text("三");
  player.onError("A","一","超时");
  player.onPlayback("A","二","started");
  assert.equal(view().caption,"一\n二\n三");
  assert.equal(view().playback,null);
  assert.deepEqual(view().replyProgress.lines.map(l=>l.status),["failed","failed","failed"]);
});
test("mute retains the spoken sentence and displays the rest",async t=>{
  const {player,session,text,view}=fixture(t);
  await session.setVoice(true);text("一");text("二");
  player.onPlayback("A","一","started");
  player.onPlayback("A","一","ended");
  await session.setVoice(false);
  assert.equal(view().caption,"一\n二");
  assert.deepEqual(view().replyProgress.lines.map(l=>l.status),["ended","shown"]);
});
