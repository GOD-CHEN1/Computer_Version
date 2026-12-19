import test from "node:test";
import assert from "node:assert/strict";
import {sceneTrack,attenuation,bindSound} from "../../web/avatar-preview/sound-room.mjs";
test("自动切换场景，雨天优先，室内使用安静底声",()=>{
 assert.equal(sceneTrack("room","clear"),"quiet");
 assert.equal(sceneTrack("dian","clear"),"lake");
 assert.equal(sceneTrack("lake","clear","rain"),"rain");
 assert.equal(sceneTrack("night","rain"),"rain");
});
test("试听和隐藏时静音，讲话与实际播报降低音量，可取消",()=>{
 for(const state of ["listening","speaking"])assert.equal(attenuation(false,false,true,state,false),.19);
 assert.equal(attenuation(false,false,true,"ready",true),.19);
 assert.equal(attenuation(false,false,false,"speaking",true),1);
 assert.equal(attenuation(false,false,true,"ready",false),1);
 assert.equal(attenuation(true,false,false,"ready",false),0);
 assert.equal(attenuation(false,true,true,"speaking",true),0);
});
test("加载取消、重复开启、对话降音、试听互斥和结束会话",async t=>{
 const install=(key,value)=>{const old=Object.getOwnPropertyDescriptor(globalThis,key);Object.defineProperty(globalThis,key,{configurable:true,value});t.after(()=>old?Object.defineProperty(globalThis,key,old):delete globalThis[key])};
 const elements=new Map(),param=()=>({value:0,setTargetAtTime(v){this.value=v}});
 function el(){return Object.assign(new EventTarget(),{classList:{toggle(){}},append(){},querySelector(){return el()},querySelectorAll(){return []},closest(){return el()},setAttribute(){},getBoundingClientRect(){return {width:500,left:0}},checked:true,paused:true,pause(){this.paused=true},dataset:{state:'ready'}})}
 const q=s=>{if(s.includes('aria-pressed')||s==='.scenery-layer')return null;if(!elements.has(s))elements.set(s,el());return elements.get(s)};
 const gains=[],sources=[];
 function node(){return {connect(n){return n},frequency:param(),pan:param(),gain:param(),start(){}}}
 class Context {
  currentTime=0;
  createGain(){const n=node();gains.push(n.gain);return n}
  createBufferSource(){const n=node();sources.push(n);return n}
  createStereoPanner(){return node()}createBiquadFilter(){return node()}
  async decodeAudioData(){return {}}async resume(){}
 }
 install('AudioContext',Context);install('window',el());
 install('document',Object.assign(el(),{querySelector:q,createElement:el}));
 install('MutationObserver',class{observe(){}});
 let fail=true;
 install('fetch',async()=>({ok:!fail,arrayBuffer:async()=>new ArrayBuffer(8)}));
 const stage=el(),ctrl=bindSound(stage,()=>{}),toggle=q('#enable-sound'),demo=q('#sound-demo');
 await toggle.onclick();assert.match(q('#sound-state').textContent,/失败/);
 fail=false;
 const pending=toggle.onclick();ctrl.finish();await pending;
 assert.equal(toggle.textContent,'开启环境声');
 await toggle.onclick();assert.equal(sources.length,4);assert.ok(gains[3].value>0);
 await ctrl.start();assert.ok(gains[4].value>0);assert.equal(sources.length,4);
 ctrl.duck(true);assert.equal(gains[0].value,.19);
 demo.paused=false;demo.onplay();assert.equal(gains[0].value,0);
 demo.paused=true;demo.onpause();ctrl.duck(false);assert.equal(gains[0].value,1);
 ctrl.finish();assert.ok(gains.slice(1).every(g=>g.value===0));
});
