const round = x => Number.isFinite(x) ? Math.round(x*10)/10 : null;
export function stats(list) {
  const a = list.filter(Number.isFinite).sort((x,y)=>x-y);
  const n = a.length;
  return n ? [n, round((a[(n-1)>>1]+a[n>>1])/2), round(a[Math.ceil(n*.95)-1])] : [0,null,null];
}
export function metrics(r) {
  const delay = r.stop != null && r.cancel != null && r.stop >= r.cancel ? round(r.stop-r.cancel) : null;
  const gap = r.stop != null && r.frame != null ? round(Math.max(Math.abs(r.frame-r.stop),Math.abs(r.closed-r.stop))) : null;
  const voice = r.source === "语音" && r.audible;
  const normal = !r.source && r.input === "语音" && r.total > 0 && r.total === r.ended && !r.failed && !r.replay;
  const flag = r.replay ? "疑似复播" : r.failed ? "语音失败" : r.source ?
    !r.audible ? "非播放中" : !r.measured || delay == null || gap == null ? "计时不足" :
    delay>300 || gap>120 ? "计时超限" : "待核实声画" :
    r.shown ? "仅字幕" : r.ended === r.total && r.total ? "播完已收句" : r.active ? "播放中" : "等待播放";
  return {delay,gap,voice,normal,flag};
}

export function recorder(update = ()=>{}) {
  const rows = [];
  const turns = new Map();
  let enabled=false, input="", session=0;
  function record(e) {
    if(!enabled)return;
    if(e.type==="input"){if(input!=="文字")input=e.kind;return;}
    const id=e.turnId;
    if(!id)return;
    let r=turns.get(id);
    if(!r && (e.type==="text" || e.type==="preparing")){
      r={no:rows.length+1,session,input:input||"其他",total:0,started:0,ended:0,shown:0,failed:0,review:"待核",at:round(performance.now())};
      input="";
      rows.push(r);turns.set(id,r);
    }
    if(!r)return;
    switch(e.type){
      case "preparing":break;
      case "text": r.total++;r.review="待核";break;
      case "started":
        if(r.source){r.replay=true;r.review="异常";}
        r.started++;r.first??=round(e.tMs);r.active=true;break;
      case "ended":r.ended++;r.last=round(e.tMs);r.active=false;break;
      case "shown":r.shown++;if(e.failed)r.failed++;r.active=false;break;
      case "cancel":
        if(r.source || (r.total && r.ended+r.shown===r.total))return;
        r.source=e.kind;r.cancel=e.tMs;r.audible=!!r.active;r.active=false;r.review="待核";break;
      case "audio-stopped":
        if(!r.source || !r.audible)return;
        r.stop=e.tMs;r.measured=!!e.measured;break;
      case "mouth-closed":if(!r.source)return;r.frame=e.frameStartMs;r.closed=e.tMs;break;
      default:return;
    }
    update();
  }
  return {rows,record,get enabled(){return enabled;},
    resetSession(){turns.clear();input="";session++;},
    toggle(){enabled=!enabled;turns.clear();input="";update();},
    clear(){rows.length=0;turns.clear();input="";update();}
  };
}
export function csv(rows) {
  const out=["序号,连接批次,输入来源,打断来源,打断时有声,收到句数,开始句数,播完句数,字幕句数,失败句数,轮次开始ms,首句首声ms,最近播完ms,取消请求ms,播放器停声ms,闭口首帧ms,闭口次帧ms,停声来源,请求至停声ms,声口时差上界ms,程序观察,人工复核"];
  for(const r of rows){
    const m=metrics(r);
    out.push([r.no,r.session,r.input,r.source,r.source?(r.audible?"是":"否"):"",r.total,r.started,r.ended,r.shown,r.failed,r.at,r.first,r.last,round(r.cancel),round(r.stop),round(r.frame),round(r.closed),r.stop==null?"":r.measured?"输出时钟":"估算",m.delay,m.gap,m.flag,r.review].join(","));
  }
  return "\uFEFF"+out.join("\r\n");
}

export function bindAcceptance() {
  const tab=document.createElement("button");
  tab.type="button";tab.dataset.inspectorTab="acceptance";tab.textContent="验收";
  tab.setAttribute("aria-controls","inspect-acceptance");tab.setAttribute("aria-pressed","false");
  document.querySelector(".inspector-tabs").append(tab);
  const panel=document.createElement("section");
  panel.id="inspect-acceptance";panel.hidden=true;panel.dataset.inspectorPanel="acceptance";
  document.querySelector(".inspector-content").append(panel);
  panel.innerHTML=`
  <style>
  .inspector-content:has(#inspect-acceptance:not([hidden])){overflow:auto;overscroll-behavior:contain}
  #inspect-acceptance{font:14px/1.55 system-ui;color:#243d35;font-variant-numeric:tabular-nums}
  #inspect-acceptance .qa-row{display:flex;gap:7px;align-items:center;flex-wrap:wrap;margin:8px 0}
  #inspect-acceptance :is(button,select){font:inherit;padding:6px 9px;min-height:36px;border-radius:9px}
  #inspect-acceptance .qa-go{background:#275b49;color:white;border:0}
  #inspect-acceptance .qa-box{padding:10px;background:#f4f6ee;border-radius:12px;border:1px solid #ced9ca;margin:8px 0}
  #inspect-acceptance .qa-card{border-top:1px solid #d6d9cc;padding:8px 0}
  #inspect-acceptance small{font-size:12px;display:block;color:#46584f}
  #inspect-acceptance strong{font-size:16px}
  #inspect-acceptance [data-alert=true]{color:#983715}
  #inspect-acceptance progress{display:block;width:100%;height:9px;accent-color:#275b49;margin:5px 0 9px}
  </style>
  <div class="qa-row"><strong>声画验收</strong><span role="status"></span></div>
  <small>开场播完后开始记录。只在本页保留计时和计数，刷新前请导出。</small>
  <div class="qa-row"><button class="qa-go">开始记录</button><button>导出 CSV</button><button>清空</button></div>
  <div class="qa-box"></div>
  <small>进度只计人工确认的语音样本。插话按麦克风确认时刻起算，晚于实际开口。闭口取两帧时差上界。估算不纳入统计，实际声音与画面仍需录屏复核。</small>
  <div class="qa-row"><b>逐轮记录</b><span class="qa-count"></span></div>
  <div class="qa-list"></div>`;
  const [toggle,download,clear]=panel.querySelectorAll("button");
  const q=s=>panel.querySelector(s);
  const mic=document.querySelector("#microphone");
  const option=document.querySelector("#microphone-option");
  const device=document.querySelector("#device-status");
  const micRow=document.createElement("div");
  micRow.className="qa-row";
  micRow.innerHTML='<button type="button">开启麦克风</button><small role="status"></small>';
  toggle.parentElement.before(micRow);
  const micButton=micRow.firstElementChild;
  function syncMic(){
    micButton.disabled=option.hidden || mic.disabled;
    micButton.textContent=mic.checked?"关闭麦克风":"开启麦克风";
    micButton.setAttribute("aria-pressed",String(mic.checked));
    micRow.lastElementChild.textContent=option.hidden?"等待连接或服务端未启用语音识别":
      mic.checked?(device.textContent.includes("麦克风已开启")?"麦克风已开启":"正在请求麦克风权限…"):
      device.textContent.includes("麦克风不可用")?"麦克风不可用，请检查浏览器授权和输入设备":"麦克风已关闭";
  }
  micButton.onclick=()=>{if(!option.hidden)mic.click();};
  const watcher=new MutationObserver(syncMic);
  watcher.observe(option,{attributes:true,subtree:true,attributeFilter:["hidden","disabled"]});
  watcher.observe(device,{childList:true,subtree:true,characterData:true});
  mic.addEventListener("change",syncMic);
  syncMic();
  const cards=new Map();
  // Keep DOM updates off the playback and cancellation paths.
  let pending=false;
  const store=recorder(()=>{
    if(pending)return;
    pending=true;
    requestAnimationFrame(()=>{pending=false;render();});
  });
  function render(){
    const rows=store.rows;
    q('[role=status]').textContent=store.enabled?"● 记录中":"未记录";
    toggle.textContent=store.enabled?"停止记录":"开始记录";
    download.disabled=clear.disabled=!rows.length;
    const normal=rows.filter(r=>metrics(r).normal),voice=rows.filter(r=>metrics(r).voice);
    const confirmed=a=>a.filter(r=>r.review==="确认").length;
    const bar=(name,a)=>`${name} <b>${confirmed(a)} / 20</b> · 候选 ${a.length}<progress aria-label="${name}" max="20" value="${confirmed(a)}"></progress>`;
    const summary=key=>{
      const [n,mid,p95]=stats(voice.filter(r=>r.measured && r.review==="确认").map(r=>metrics(r)[key]));
      return n?`中位 ${mid} · P95 ${p95} ms（${n}）`:"暂无已确认计时";
    };
    q(".qa-box").innerHTML=bar("普通接话",normal)+bar("语音打断",voice)+
      `请求至停声 · ${summary("delay")}<br>声口时差 · ${summary("gap")}<br>人工异常 ${rows.filter(r=>r.review==="异常").length} · 计时超限 ${voice.filter(r=>metrics(r).flag==="计时超限").length}`;
    q(".qa-count").textContent=rows.length?rows.length+" 轮 · 最新在前":"等待下一轮对话";
    if(!rows.length){cards.clear();q(".qa-list").replaceChildren();}
    for(const r of rows){
      let card=cards.get(r);
      if(!card){
        card=document.createElement("div");card.className="qa-card";
        card.innerHTML='<div class="qa-row"><b></b><select><option>待核</option><option>确认</option><option>异常</option><option>排除</option></select></div><div></div><small></small>';
        const select=card.querySelector("select");select.setAttribute("aria-label","第"+r.no+"轮人工复核");
        select.onchange=()=>{r.review=select.value;render();};
        q(".qa-list").prepend(card);cards.set(r,card);
      }
      const m=metrics(r);
      card.querySelector("b").textContent="#"+r.no+" · "+r.input+(r.source?" / "+r.source+"取消":"");
      card.querySelector("select").value=r.review;
      card.querySelector(".qa-row + div").textContent=m.flag+" · 播完 "+r.ended+"/"+r.total+" 句";
      card.dataset.alert=String(r.review==="异常"||m.flag==="计时超限"||!!r.failed);
      card.querySelector("small").textContent=r.source?`停声 ${m.delay??"—"} · 声口差 ${m.gap??"—"} ms ${r.measured?"输出时钟":"未测或估算"}`:"播放 "+r.started+" · 仅字幕 "+r.shown+" · 失败 "+r.failed;
    }
  }
  toggle.onclick=()=>store.toggle();
  clear.onclick=()=>{if(confirm("清空本页全部验收记录？建议先导出 CSV。"))store.clear();};
  download.onclick=()=>{
    const a=document.createElement("a");
    a.href=URL.createObjectURL(new Blob([csv(store.rows)],{type:"text/csv;charset=utf-8"}));
    a.download="声画验收-"+new Date().toISOString().replace(/[:.]/g,"-")+".csv";
    a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);
  };
  render();
  return {...store,open(){document.querySelector("#teacher-toggle").click();tab.click();}};
}
