const defaults={rain:0,lake:0,quiet:36,music:0,fx:45};
const names={rain:'窗外雨声',lake:'湖边水声',quiet:'室内底声',music:'轻柔琴声',fx:'物品音效'};
const gains={rain:.72,lake:1,quiet:.62,music:.93};
export function sceneTrack(kind,weather,condition){
 if([kind,weather,condition].includes('rain'))return 'rain';
 return ['lake','dian'].includes(kind)?'lake':'quiet';
}
export function attenuation(hidden,demo,duck,state,playing){
 if(hidden||demo)return 0;
 return duck&&(playing||['speaking','listening'].includes(state))?.19:1;
}
export function bindSound(stage,notify){
 const q=s=>document.querySelector(s),panel=q('#sound-panel'),demo=q('#sound-demo'),entry=q('#sound-entry'),enable=q('#enable-sound'),status=q('#sound-state');
 const mix={...defaults},tracks={},buffers={},activeFX=new Set();
 let ctx,bus,ready,on=false,loading=false,record=false,speech=false,mode='auto',seq=0,disc=0,error='',last='',paper=false;
 const kind=()=>stage.querySelector('.scenery-layer')?.dataset.kind;
 function position(el){
  if(!el)return 0;
  const r=el.getBoundingClientRect(),b=stage.getBoundingClientRect();
  return b.width?Math.max(-.65,Math.min(.65,((r.left+r.width/2-b.left)/b.width-.5)*1.5)):0;
 }
 async function start(){
  if(!ctx){
   ctx=new AudioContext();bus=ctx.createGain();bus.gain.value=0;bus.connect(ctx.destination);
  }
  await ctx.resume();
  if(!ready)ready=Promise.all(['rain','quiet','lake','music','tea','paper','lamp'].map(async n=>{
   const path=['rain','quiet'].includes(n)?'/assets/scene/listening-room-v1/ambience/':'./sound-room/';
   const res=await fetch(new URL(path+n+'.wav',import.meta.url));
   if(!res.ok)throw Error(n);
   buffers[n]=await ctx.decodeAudioData(await res.arrayBuffer());
  })).then(()=>{
   for(const n of Object.keys(gains)){
    const src=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),pan=ctx.createStereoPanner(),g=ctx.createGain();
    src.buffer=buffers[n];src.loop=true;filter.type='lowpass';filter.frequency.value=n==='music'?3500:2250;
    g.gain.value=0;src.connect(filter).connect(pan).connect(g).connect(bus);src.start();tracks[n]={g,pan};
   }
  }).catch(e=>{ready=null;throw e});
  await ready;
 }
 function update(speed=.12){
  const factor=attenuation(document.hidden,!demo.paused,q('#auto-duck').checked,stage.dataset.state,speech);
  if(ctx){
   const now=ctx.currentTime;
   bus.gain.setTargetAtTime(factor,now,factor<1?.05:.45);
   for(const [n,{g,pan}] of Object.entries(tracks)){
    const audible=on||(n==='music'&&record);
    g.gain.setTargetAtTime(audible?mix[n]*gains[n]/100:0,now,audible?speed:.035);
    pan.pan.setTargetAtTime(n==='music'?position(q('.vinyl')):n==='rain'?-.26:0,now,.18);
   }
  }
  enable.textContent=loading?'取消加载':on?'关闭环境声':record?'停止唱片':'开启环境声';
  entry.classList.toggle('on',on||record||!demo.paused);
  const msg=error||(loading?'正在准备声音…':!demo.paused?'正在试听样音 · 实时混音已暂停':on||record?(factor<1?'背景声已降低':on?'实时混音已开启 · 点击桌面物品试听方位':'唱片播放中'):'环境声已关闭');
  if(status.textContent!==msg){status.textContent=msg;notify(on||record,msg)}
  for(const btn of panel.querySelectorAll('[data-mix]'))btn.setAttribute('aria-pressed',String(btn.dataset.mix===mode));
  for(const n in mix){q('#vol-'+n).value=mix[n];q('#out-'+n).textContent=mix[n]+'%'}
 }
 function preset(n){
  mode=n;
  const pick=n==='auto'?sceneTrack(kind(),stage.dataset.weather,stage.dataset.condition):n;
  Object.assign(mix,{rain:0,lake:0,quiet:0},{[pick]:pick==='lake'?55:36});update(.72);
 }
 function stopFX(){for(const s of activeFX)s.stop();activeFX.clear()}
 function stop(){
  seq++;disc++;on=loading=record=false;error='';demo.pause();stopFX();
  const button=q('.vinyl[aria-pressed=true]');
  if(button)button.click();
  update();
 }
 async function turnOn(){
  const id=++seq;
  demo.pause();loading=true;error='';update();
  try{await start();if(id===seq)on=true}
  catch{if(id===seq)error='声音加载失败，请重新开启。'}
  finally{if(id===seq){loading=false;update()}}
 }
 for(const n in mix){
  const l=document.createElement('label');l.className='level';l.innerHTML=names[n]+'<input id="vol-'+n+'" type="range" min="0" max="100"><output id="out-'+n+'"></output>';
  q('#levels').append(l);
  l.querySelector('input').oninput=e=>{
   demo.pause();mix[n]=+e.target.value;if(!['music','fx'].includes(n))mode='manual';
   if(n==='music'&&!mix.music&&record)q('.vinyl[aria-pressed=true]')?.click();
   update(.045);
  };
 }
 entry.hidden=false;entry.onclick=()=>panel.showModal();q('#sound-close').onclick=()=>panel.close();
 panel.addEventListener('close',()=>demo.pause());
 enable.onclick=()=>on||loading||record?stop():turnOn();q('#auto-duck').onchange=()=>update();
 q('#mix-reset').onclick=()=>{
  demo.pause();q('.vinyl[aria-pressed=true]')?.click();Object.assign(mix,defaults);q('#auto-duck').checked=true;error='';preset('auto');
 };
 for(const btn of panel.querySelectorAll('[data-mix]'))btn.onclick=()=>{demo.pause();preset(btn.dataset.mix);if(!on&&!loading)turnOn()};
 demo.onplay=demo.onpause=()=>update();
 function fx(n,el){
  const letter=el.id==='packet'&&paper;
  if(letter)paper=false;
  if((!on&&!letter)||!ctx||!buffers[n]||!demo.paused||document.hidden)return;
  const s=ctx.createBufferSource(),g=ctx.createGain(),p=ctx.createStereoPanner();s.buffer=buffers[n];g.gain.value=mix.fx*.0078;p.pan.value=letter?0:position(el);
  s.connect(p).connect(g).connect(bus);activeFX.add(s);s.onended=()=>activeFX.delete(s);s.start();
 }
 document.addEventListener('click',e=>{
  const el=e.target.closest('button,.paper-date,.broadcast');if(!el||el.disabled)return;
  if(el.matches('.tea'))fx('tea',el);
  if(el.matches('.memo,.paper-date,#packet'))fx('paper',el);
  if(el.matches('[data-tool=shade],.broadcast'))fx('lamp',el);
 },true);
 function follow(){
  const next=[stage.dataset.condition,stage.dataset.weather,kind()].join('/');
  if(next!==last){last=next;if(mode==='auto'){preset('auto');return}}
  update();
 }
 new MutationObserver(follow).observe(stage,{attributes:true,childList:true,subtree:true,attributeFilter:['data-state','data-weather','data-condition','data-kind']});
 document.addEventListener('visibilitychange',()=>{if(document.hidden){demo.pause();stopFX()}update()});
 window.addEventListener('pagehide',stop);
 q('#ambient').closest('fieldset').hidden=true;
 follow();
 return {
  finish(){paper=on;speech=false;stop();if(panel.open)panel.close()},
  async start(){const id=++disc;demo.pause();await start();if(id!==disc)return;record=true;if(!mix.music)mix.music=24;update()},
  stop(){disc++;if(record)mix.music=0;record=false;update()},
  duck(value){if(speech!==value){speech=value;update()}}
 };
}
