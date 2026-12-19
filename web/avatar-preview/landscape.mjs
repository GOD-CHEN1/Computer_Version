import {cityScene, names, choosePhoto} from "./scenery.mjs";

import {inferScene, sampleFrame} from "./places365.mjs";
const stage=document.querySelector("#stage");
const city=document.querySelector("#day-city-input");
const clock=new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Shanghai",hour:"2-digit",hourCycle:"h23"});
const room=stage.querySelector(".stage-room");
const panel=document.createElement("dialog");
panel.className="scenery-choice";
panel.setAttribute("aria-labelledby","scenery-title");
panel.innerHTML=`
  <div class="view-strip"><img alt=""></div>
  <div class="choice-body">
    <h2 id="scenery-title">用摄像头为你搭配背景吗？</h2>
    <p>允许后，摄像头会短暂开启，在本机取一帧判断室内或室外。页面不展示、不保存或上传取景画面。对话摄像头单独控制。</p>
    <button type="button" class="capture-view">允许取景</button>
    <button type="button" class="local-view"></button>
    <details class="pick-photo"><summary>手选实拍背景 · 14 张</summary><div></div></details>
    <button type="button" class="keep-room">使用原来的房间</button>
    <small style="display:block;text-align:center;color:#576556">滇池摄影 © <a href="https://commons.wikimedia.org/wiki/File:20260222_Kunming_Dianchi_Lake,_looking_at_the_West_Mountain_from_the_East_Bank.jpg" target="_blank" rel="noreferrer">Ngguls</a> · <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer">CC BY-SA 4.0</a> · 其余来自 Unsplash</small>
  </div>`;
document.body.append(panel);
const cover=document.createElement("div");
cover.className="scenery-loading";
cover.innerHTML='<i aria-hidden="true"></i><span role="status"></span><button type="button">跳过取景</button>';
cover.hidden=true;
const badge=document.createElement("button");
badge.type="button";
badge.className="scenery-badge";
badge.title="切换背景";
badge.setAttribute("aria-haspopup","dialog");
badge.textContent="切换背景";
stage.append(cover,badge);
const skip=cover.querySelector("button");
let cancelCapture;
const message=cover.querySelector("span");
const status=document.createElement("div");
status.className="scenery-note";
status.setAttribute("role","status");
stage.append(status);
let mode="original", match, generation=0, active, shown, noteTimer;
const place=()=>city.value.trim()||document.querySelector("#day-city")?.textContent?.trim()||"昆明";
const hour=()=>Number(clock.format(new Date()));
function current(){
  const style=cityScene(place(),hour());
  if(stage.dataset.period)style.light=stage.dataset.period;
  return style;
}
const condition=()=>stage.dataset.condition||"clear";
let manual;
const photoUrl=key=>new URL("./photos/"+key+".jpg",import.meta.url).href;
for(const [key,name] of Object.entries(names)){
  const button=document.createElement("button");
  button.type="button";
  const thumb=new Image();
  thumb.loading="lazy";
  thumb.alt="";
  thumb.src=photoUrl(key);
  button.append(thumb,name);
  button.onclick=()=>{manual=key;generate("manual")};
  panel.querySelector(".pick-photo div").append(button);
}
function openChoice(){
  panel.querySelector(".local-view").textContent="不用摄像头，按"+place()+"当地时间与天气配景";
  panel.querySelector(".view-strip img").src=photoUrl(choosePhoto(current(),place(),condition()));
  panel.querySelector("details").open=false;
  panel.showModal();
}
function notify(text){
  clearTimeout(noteTimer);
  status.textContent=text;
  noteTimer=setTimeout(()=>status.textContent="",5500);
}
function release(){
  cancelCapture?.();
  cancelCapture=null;
  active?.getTracks().forEach(track=>track.stop());
  active=null;
}
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function capture(id){
  const video=document.createElement("video");
  video.muted=true;video.playsInline=true;
  let timeout, expired=false;
  const cancelled=new Promise(resolve=>{cancelCapture=()=>resolve(null)});
  async function read(){
    const live=document.querySelector("#observation-video")?.srcObject?.getVideoTracks().find(t=>t.readyState==="live");
    if(!live && !navigator.mediaDevices?.getUserMedia)throw new DOMException("Camera unavailable","NotSupportedError");
    const stream=live ? new MediaStream([live.clone()]) :
      await navigator.mediaDevices.getUserMedia({video:{width:{ideal:640},height:{ideal:480}},audio:false});
    if(id!==generation || expired){stream.getTracks().forEach(t=>t.stop());return null}
    active=stream;
    stream.getVideoTracks()[0].onended=()=>{if(id===generation)cancelCapture?.()};
    // This video never enters the document. The browser handles permission and its camera indicator.
    message.textContent="正在本机匹配环境…";
    video.srcObject=stream;
    await video.play();
    if(expired||id!==generation||!video.videoWidth||!video.videoHeight)return null;
    // Let exposure settle before sampling. A cancelled request cannot read a late frame.
    await delay(400);
    if(expired || id!==generation || stream.getVideoTracks()[0]?.readyState==="ended") return null;
    return sampleFrame(video);
  }
  try{
    return await Promise.race([cancelled,new Promise(resolve=>{timeout=setTimeout(()=>resolve(null),30000)}),read()]);
  }finally{
    expired=true;
    clearTimeout(timeout);
    if(id===generation)release();
    video.srcObject=null;
  }
}
function finish(){
  cover.hidden=true;
  stage.removeAttribute("aria-busy");
  badge.disabled=false;
  if(pending){pending=false;queueMicrotask(()=>stage.dispatchEvent(new Event("climate-change")))}
}
async function generate(source,quick=false){
  const id=++generation;
  release();
  panel.close();
  if(source==="original"){
    stage.dataset.setting="inside";
    mode=source; match=null; shown?.remove(); shown=null;
    badge.title="切换背景";
    badge.textContent="原室 · 切换背景";finish();return;
  }
  badge.disabled=true;
  stage.setAttribute("aria-busy","true");
  cover.hidden=false;
  skip.hidden=source!=="capture";
  let reason="";
  if(source==="capture"){
    stage.scrollIntoView({block:"nearest"});
    message.textContent="正在请求摄像头权限…";
    let frame, result;
    try{frame=await capture(id)}
    catch(e){reason=({NotAllowedError:"摄像头权限被拒绝，请在地址栏允许后重试",NotFoundError:"未找到摄像头",NotReadableError:"摄像头被占用或无法读取",NotSupportedError:"此浏览器不支持摄像头"})[e.name]||"摄像头不可用"}
    if(id!==generation){frame?.fill(0);return}
    if(frame){
      message.textContent="正在为你搭配背景…";
      let deadline;
      try{
        result=await Promise.race([inferScene(frame),new Promise((_,reject)=>{
          deadline=setTimeout(()=>reject(Error("Scene timeout")),20000);
        })]);
      }catch{reason="场景模型暂不可用"}
      finally{clearTimeout(deadline)}
    }
    if(id!==generation)return;
    match=result && result.environment!=="unknown" ? result : null;
    source=match?"camera":"city";
    if(!match&&!reason)reason=frame?"场景不明确":"未取得清晰画面";
  }
  skip.hidden=true;
  mode=source;
  if(source!=="camera")match=null;
  const style=match?{...match,light:current().light}:current();

  const key=mode==="manual"?manual:choosePhoto(style,match?"":place(),condition());
  const label=names[key];
  const prefix=match?(match.environment==="inside"?"室内":"室外"):mode==="manual"?"实拍":key==="dian"?"昆明":"时段配景";
  message.textContent="正在载入实拍背景 · "+label+"…";
  const layer=document.createElement("div");
  layer.className="scenery-layer";
  layer.setAttribute("aria-hidden","true");
  const image=new Image();
  image.alt="";
  image.src=photoUrl(key);
  layer.append(image);
  try{
    await image.decode();
    layer.dataset.light=style.light;

    layer.dataset.kind=key;
    const drift=document.createElement("i");
    layer.append(drift);
    if(!quick)await delay(480);
    if(id!==generation)return;
    room.before(layer);
    shown?.remove();
    shown=layer;
    stage.dataset.setting=key==="room"?"inside":"outside";
    badge.title=match?"Places365 · "+match.top+" · 切换背景":"切换背景";
    badge.textContent=prefix+" · "+label+" ↻";
    if(reason)notify(reason+"，已使用"+place()+"的时段配景");
  } catch{
    if(id===generation)notify("照片加载失败，保留当前画面");
  } finally{if(id===generation)finish()}
}
badge.onclick=openChoice;
stage.addEventListener("choose-photo", ({detail}) => {
  if (!Object.hasOwn(names, detail) || !cover.hidden) return;
  manual = detail;
  generate("manual");
});
panel.querySelector(".capture-view").onclick=()=>generate("capture");
panel.querySelector(".local-view").onclick=skip.onclick=()=>generate("city");
panel.querySelector(".keep-room").onclick=()=>generate("original");
panel.oncancel=e=>{e.preventDefault();generate("city")};
let pending=false;
stage.addEventListener("climate-change",()=>{
  if(panel.open){
    panel.querySelector(".view-strip img").src=photoUrl(choosePhoto(current(),place(),condition()));
  }
  if(!cover.hidden){pending=true;return}
  if(mode==="city"||mode==="camera"&&match?.kind!=="room")generate(mode,true);
});
window.addEventListener("pagehide",()=>{generation++;release();finish()});
if(new URLSearchParams(location.search).get("live")==="1")openChoice();
