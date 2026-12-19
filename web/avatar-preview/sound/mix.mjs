const q=s=>document.querySelector(s),stage=q('#stage'),panel=q('#sound-panel'),demo=q('#sound-demo'),entry=q('#sound-entry'),enable=q('#enable-sound'),status=q('#sound-state');
const initial={rain:36,lake:0,quiet:0,music:0,fx:45},mix={...initial},names={rain:'窗外雨声',lake:'湖边水声',quiet:'室内底声',music:'轻柔琴声',fx:'物品音效'};
const gains={rain:.72,lake:1,quiet:.62,music:.93,fx:.78};
let ctx,bus,ready,on=false,mode='rain',vinyl=false,last='',seq=0;
const loops={},buffers={};
function position(el){if(!el)return 0;const r=el.getBoundingClientRect(),b=stage.getBoundingClientRect();return Math.max(-.65,Math.min(.65,((r.left+r.width/2-b.left)/b.width-.5)*1.5))||0}
async function start(){
 if(!ctx){
  ctx=new AudioContext();bus=ctx.createGain();bus.gain.value=0;bus.connect(ctx.destination);
 }
 await ctx.resume();
 if(!ready)ready=Promise.all(['rain','quiet','lake','music','tea','paper','lamp'].map(async n=>{
  const path=['rain','quiet'].includes(n)?'/assets/scene/listening-room-v1/ambience/':'./sound/';
  const res=await fetch(path+n+'.wav');if(!res.ok)throw Error(n);
  buffers[n]=await ctx.decodeAudioData(await res.arrayBuffer());
 })).then(()=>{
  for(const n of ['rain','lake','quiet','music']){
   const src=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),pan=ctx.createStereoPanner(),g=ctx.createGain();
   src.buffer=buffers[n];src.loop=true;filter.type='lowpass';filter.frequency.value=n==='music'?3500:2250;
   g.gain.value=0;src.connect(filter).connect(pan).connect(g).connect(bus);src.start();loops[n]={g,pan}
  }
 }).catch(e=>{ready=null;throw e});
 await ready;
}
function update(speed=.12){
 const low=q('#auto-duck').checked&&(['speaking','listening'].includes(stage.dataset.state));
 const silent=!demo.paused||document.hidden;
 if(ctx){
  bus.gain.setTargetAtTime(silent?0:low?.19:1,ctx.currentTime,low||silent?.055:.45);
  for(const [n,{g,pan}] of Object.entries(loops)){
   const value=n==='music'?(on||vinyl?mix.music:0):on?mix[n]:0;
   g.gain.setTargetAtTime(value*gains[n]/100,ctx.currentTime,speed);
   pan.pan.setTargetAtTime(n==='music'?position(q('.vinyl')):n==='rain'?-.26:0,ctx.currentTime,.18);
  }
 }
 enable.textContent=on?'关闭环境声':'开启环境声';
 entry.classList.toggle('on',on||vinyl||!demo.paused);
 status.textContent=!demo.paused?'正在试听样音 · 实时混音已暂停':on||vinyl?(low?'正在对话 · 背景声已降低':on?'实时混音已开启 · 点击桌面物品试听方位':'唱片播放中'):'环境声已关闭';
 for(const btn of panel.querySelectorAll('[data-mix]'))btn.setAttribute('aria-pressed',String(btn.dataset.mix===mode));
 for(const n in mix){q('#vol-'+n).value=mix[n];q('#out-'+n).textContent=mix[n]+'%'}
}
function preset(n){
 mode=n;
 const kind=q('.scenery-layer')?.dataset.kind;
 const pick=n==='auto'?(stage.dataset.weather==='rain'||stage.dataset.condition==='rain'||kind==='rain'?'rain':['lake','dian'].includes(kind)?'lake':'quiet'):n;
 Object.assign(mix,{rain:0,lake:0,quiet:0},{[pick]:pick==='lake'?55:36});update(.72)
}
async function turn(value){
 const id=++seq;
 if(!value){on=false;vinyl=false;if(q('.vinyl[aria-pressed=true]'))q('.vinyl').click();update();return}
 demo.pause();status.textContent='正在准备声音…';
 try{await start();if(id===seq){on=true;update()}}catch{status.textContent='加载失败，请重新开启。'}
}
for(const n in mix){
 const l=document.createElement('label');l.className='level';l.innerHTML=names[n]+'<input id="vol-'+n+'" type="range" min="0" max="100"><output id="out-'+n+'"></output>';
 q('#levels').append(l);
 l.querySelector('input').oninput=e=>{mix[n]=+e.target.value;if(!['music','fx'].includes(n))mode='manual';update(.045)}
}
entry.onclick=()=>panel.showModal();q('#sound-close').onclick=()=>panel.close();
enable.onclick=()=>turn(!on);q('#auto-duck').onchange=()=>update();
q('#mix-reset').onclick=()=>{Object.assign(mix,initial);mode='rain';q('#auto-duck').checked=true;update()};
for(const btn of panel.querySelectorAll('[data-mix]'))btn.onclick=()=>{preset(btn.dataset.mix);if(!on)turn(true);else demo.pause()};
demo.onplay=demo.onpause=()=>update();
function fx(n,el){
 if(!on||!ctx||!buffers[n]||!demo.paused)return;
 const s=ctx.createBufferSource(),g=ctx.createGain(),p=ctx.createStereoPanner();s.buffer=buffers[n];g.gain.value=mix.fx*.0078;p.pan.value=position(el);s.connect(p).connect(g).connect(bus);s.start();
}
document.addEventListener('click',e=>{
 const el=e.target.closest('button,.paper-date,.broadcast');if(!el)return;
 if(el.matches('.tea'))fx('tea',el);
 if(el.matches('.memo,.paper-date,#packet'))fx('paper',el.id==='packet'?null:el);
 if(el.matches('[data-tool=shade],.broadcast'))fx('lamp',el);
},true);
let recordSeq=0;
window.previewRecord={async start(){const id=++recordSeq;demo.pause();await start();if(id!==recordSeq)return;vinyl=true;if(!mix.music)mix.music=24;update()},stop(){recordSeq++;if(vinyl)mix.music=0;vinyl=false;update()},duck(){},finish(){demo.pause();seq++;on=false;update()}};
function follow(){
 const signature=[stage.dataset.condition,stage.dataset.weather,q('.scenery-layer')?.dataset.kind].join('/');
 if(signature!==last){last=signature;if(mode==='auto')preset('auto')}
 update()
}
new MutationObserver(follow).observe(stage,{attributes:true,childList:true,subtree:true,attributeFilter:['data-state','data-weather','data-condition','data-kind']});
document.addEventListener('visibilitychange',()=>{if(document.hidden)demo.pause();update()});
window.addEventListener('pagehide',()=>{demo.pause();ctx?.suspend()});
q('#ambient').closest('fieldset').hidden=true;
update();
if(new URLSearchParams(location.search).has('listen'))panel.showModal();
