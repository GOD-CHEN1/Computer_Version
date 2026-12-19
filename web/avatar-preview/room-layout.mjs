export function canAnimateLetter(mode, reduced){
 return mode!=="off" && mode!=="reduce" && !reduced;
}
export function bindRoomLayout(userMode){
const sheet=document.createElement('link');sheet.rel='stylesheet';sheet.href=new URL('./sound-room/room.css',import.meta.url);document.head.append(sheet);
const $=s=>document.querySelector(s),toggle=$('#immersive-toggle');
function mode(on){
 document.body.classList.toggle('immersive',on);
 toggle.textContent=on?'退出沉浸':'沉浸';
 toggle.setAttribute('aria-pressed',String(on));
}
toggle.hidden=!userMode;mode(userMode);
toggle.onclick=async()=>{
 const on=!document.body.classList.contains('immersive');
 mode(on);
 try{if(on)await document.documentElement.requestFullscreen();else if(document.fullscreenElement)await document.exitFullscreen()}catch{}
};
document.addEventListener('fullscreenchange',()=>mode(!!document.fullscreenElement));
function enhance(){
 const desk=$('.tea-desk');
 if(userMode&&desk&&!desk.querySelector('.seal')){
 const seal=document.createElement('button');
 seal.type='button';seal.className='seal';seal.setAttribute('aria-label','结束并收信');
 seal.onclick=()=>{const end=$('#end-session');if(end&&!end.disabled)end.click();else seal.setAttribute('aria-label','等待会话连接')};
 desk.append(seal);
 }
 const dialog=$('.letter-wrap[open]:not([data-wrapped])');
 if(!dialog)return;
 dialog.dataset.wrapped='1';dialog.classList.add('sealed');
 const wrap=document.createElement('div');wrap.className='cover';
 wrap.innerHTML='<button type="button" id="packet" aria-label="拆开回信"><i>Psyche</i><b>P</b></button><span>有一封给你的信，轻触拆开</span>';
 dialog.append(wrap);
 const btn=wrap.querySelector('button');btn.focus();
 btn.onclick=()=>{btn.disabled=true;btn.classList.add('open');setTimeout(()=>{
 if(!dialog.open)return;wrap.remove();dialog.classList.remove('sealed');dialog.querySelector('button').focus({preventScroll:true});
 },canAnimateLetter(document.body.dataset.motion,matchMedia('(prefers-reduced-motion:reduce)').matches)?1100:0)};
}
new MutationObserver(enhance).observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['open']});
enhance();
const stageNode=$('#stage');
let clockNode;
const fitClock=()=>{
 if(!clockNode||!clockNode.offsetWidth)return;
 const room=stageNode.querySelector('.tea-desk.other-side:not([hidden])');
 const scale=Math.min(1,stageNode.clientWidth*(room?.20:.235)/clockNode.offsetWidth,
 stageNode.clientHeight*.48/clockNode.offsetHeight);
 clockNode.style.setProperty('--fit-day',String(scale));
};
const clockSize=new ResizeObserver(fitClock);
clockSize.observe(stageNode);
function watchClock(){
 const next=stageNode.querySelector('.dayline');
 if(next!==clockNode){
  if(clockNode)clockSize.unobserve(clockNode);
  clockNode=next;
  if(next)clockSize.observe(next);
 }
 fitClock();
}
new MutationObserver(watchClock).observe(stageNode,{childList:true,subtree:true,attributes:true,attributeFilter:['class','hidden']});
watchClock();

}