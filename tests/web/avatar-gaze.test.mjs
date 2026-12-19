import assert from "node:assert/strict";
import {createSignalTracker} from "../../vision/runtime/signals.js";
import {bindGaze} from "../../web/avatar-preview/stage-actions.mjs";
let frame, now=0;
globalThis.performance={now:()=>now};
globalThis.requestAnimationFrame=f=>{frame=f;return 1};
globalThis.cancelAnimationFrame=()=>{frame=null};
const el={checked:true,addEventListener(){}};
globalThis.document={...el,querySelector:()=>el}; globalThis.window=el;
const gaze=bindGaze(el,()=>{},()=>"full");
const tracker=createSignalTracker();
gaze.camera(true);
function sample(x,y){
  tracker.push({t_ms:now,brightness:128,landmarks:x==null?null:[{x:x-.1,y:y-.14},{x:x+.1,y:y+.14}]});
  gaze.face(tracker.debug());
  for(let i=0;i<12 && frame;i++){let f=frame;frame=null;now+=32;f(now)}
  const pose=gaze.pose({state:"listening",expression:"attentive",eyeExpression:"attentive",eyelid:"open",gazeX:-1,gazeY:1});
  assert.equal(pose.eyeExpression,"neutral");assert.equal(pose.expression,"attentive");
  console.log(x,y,pose.gazeX,pose.gazeY);
  return pose;
}
assert.equal(sample(.5,.5).gazeX,0);
assert.ok(sample(.23,.5).gazeX>.8);
assert.ok(sample(.77,.5).gazeX<-.8);
assert.ok(sample(.5,.24).gazeY<-.7);
assert.ok(sample(.5,.76).gazeY>.7);
assert.ok(Math.abs(sample(null,null).gazeY)<.15);
gaze.camera(false);
assert.equal(gaze.pose({eyeExpression:"attentive"}).eyeExpression,"attentive");
