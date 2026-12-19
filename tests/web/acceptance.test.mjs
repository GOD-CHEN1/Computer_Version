import test from "node:test";
import assert from "node:assert/strict";
import {recorder,metrics,stats,csv} from "../../web/avatar-preview/acceptance.mjs";
import {mount} from "../../web/avatar-preview/live-session.mjs";

test("recording opt-in, no dialogue or IDs, restart isolates turns",()=>{
  const r=recorder();
  const e={type:"text",turnId:"sensitive",text:"private"};
  r.record(e);assert.equal(r.rows.length,0);
  r.toggle();r.record(e);r.resetSession();r.record(e);
  assert.equal(r.rows.length,2);
  assert.doesNotMatch(csv(r.rows),/sensitive|private/);
  r.toggle();r.record(e);assert.equal(r.rows.length,2);
  r.clear();assert.equal(r.rows.length,0);
});
test("timing pairs only within turn and excludes manual, pre-speech and estimates",()=>{
  const r=recorder();r.toggle();
  const add=(type,extra={},turnId="t")=>r.record({type,turnId,...extra});
  add("text");add("started");add("cancel",{kind:"语音",tMs:50});
  add("mouth-closed",{frameStartMs:185,tMs:201});
  add("audio-stopped",{tMs:100,measured:true},"other");
  assert.equal(metrics(r.rows[0]).gap,null);
  add("audio-stopped",{tMs:100,measured:false});
  assert.equal(metrics(r.rows[0]).flag,"计时不足");
  add("audio-stopped",{tMs:100,measured:true});
  assert.equal(metrics(r.rows[0]).gap,101);
  assert.equal(metrics(r.rows[0]).delay,50);
  add("mouth-closed",{frameStartMs:201,tMs:221});
  assert.equal(metrics(r.rows[0]).flag,"计时超限");
  add("text",{},"b");add("cancel",{kind:"语音"},"b");
  assert.equal(metrics(r.rows[1]).voice,false);
  add("text",{},"c");add("started",{},"c");add("cancel",{kind:"手动"},"c");
  assert.equal(metrics(r.rows[2]).voice,false);
  assert.deepEqual(stats([null,1,3,2,4]),[4,2.5,4]);
  assert.deepEqual(stats(Array.from({length:20},(_,i)=>20-i)),[20,10.5,19]);
});
test("live session records normal, manual, voice, silent and disconnect separately",async t=>{
  const r=recorder();r.toggle();
  let p;
  const s=mount({session_id:"s",features:{tts:true}},()=>true,{
    onAudit:r.record,createPlayer(cb){p=cb;return {queueAudio(){},stopTurn(){},dispose(){}}}
  });
  t.after(()=>s.dispose());s.ready();
  await s.setVoice(true);
  for(const turn of ["A","B","C","D","E"]){
    const send=(type,data)=>s.applyEvent({v:1,session_id:"s",turn_id:turn,type,...data});
    if(turn==="D") await s.setVoice(false);
    if(turn==="E") await s.setVoice(true);
    send("transcript",{input_id:turn,text:"test",is_final:true});
    send("turn.state",{state:"preparing"});
    send("reply.text",{sentence_id:"1",text:"test"});
    if(turn==="D")continue;
    p.onPlayback(turn,"1","started",20);
    if(turn==="A")p.onPlayback(turn,"1","ended",30);
    if(turn==="B")s.interrupt("barge_in",undefined,"手动");
    if(turn==="C")s.interrupt("barge_in",turn);
    if(turn==="E")s.disconnect();
  }
  assert.equal(r.rows.length,5);
  assert.equal(r.rows.filter(a=>metrics(a).normal).length,1);
  assert.equal(r.rows.filter(a=>metrics(a).voice).length,1);
  assert.equal(r.rows[1].source,"手动");
  assert.equal(r.rows[3].shown,1);
  assert.equal(r.rows[4].source,"断线");
});
