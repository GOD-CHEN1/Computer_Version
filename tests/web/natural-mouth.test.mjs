import assert from "node:assert/strict";
import test from "node:test";
import { mount } from "../../web/avatar-preview/live-session.mjs";
import { speechPose } from "../../web/avatar-preview/natural-mouth.mjs";

test("lip width tracks tone at fixed energy and jaw follows independently", () => {
  const rounded = speechPose(.4,.08,.24);
  const spread = speechPose(.4,.68,.24);
  assert.ok(rounded[1] < spread[1]);
  assert.equal(rounded[5],spread[5]);
  assert.ok(speechPose(.4,.08,.7)[5] > rounded[5]);
  assert.equal(speechPose(0,.5,.9)[5],0);
  for (let i=0;i<=100;i++) {
    const pose = speechPose(i/100,1-i/100,i/100);
    assert.ok(pose.every(Number.isFinite));
    assert.ok(pose[0]>=0 && pose[0]<=.79);
  }
});

for (const action of ["interrupt","mute","end"]) {
  test("jaw resets on " + action + " and ignores late audio", async t => {
    let callbacks,pose;
    const session=mount({session_id:"s",scene_id:"default",features:{tts:true}},()=>true,{
      createPlayer(options) {
        callbacks=options;
        return {queueAudio(){},stopTurn(){},dispose(){}};
      },
      onView(view){pose=view;}
    });
    t.after(()=>session.dispose());
    session.ready();
    await session.setVoice(true);
    function event(type,data){
      session.applyEvent({v:1,session_id:"s",turn_id:"t",sentence_id:"n",type,...data});
    }
    event("turn.state",{state:"preparing",reason:"input"});
    event("reply.text",{text:"你好",voice_style:"neutral"});
    event("reply.audio",{seq:0,is_last:true,sample_rate:24000,codec:"pcm_s16le",data:"AAA="});
    callbacks.onPlayback("t","n","started",1000);
    callbacks.onLevel("t","n",.65,1020,.12);
    assert.ok(pose.jawLevel>0 && pose.mouthTone<.45);
    if(action==="interrupt") session.interrupt();
    if(action==="mute") await session.setVoice(false);
    if(action==="end") callbacks.onPlayback("t","n","ended",1100);
    callbacks.onLevel("t","n",.95,1130,.9);
    assert.equal(pose.mouth,"closed");
    assert.equal(pose.jawLevel,0);
    assert.equal(pose.mouthTone,.45);
  });
}
