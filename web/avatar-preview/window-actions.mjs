const clamp = x => Math.min(1, Math.max(-1,x));
export function gazeTarget(x,y,rect) {
  return {x:clamp((x-rect.left)/rect.width*2-1), y:clamp(((y-rect.top)/rect.height-.30)*2.4)};
}

export function faceTarget(frame) {
  if (!frame || frame.face===false || !(frame.faceRatio>0) || !Number.isFinite(frame.centerX) ||
      frame.quality==="unavailable" || frame.quality==="invalid") return null;
  // Camera input is unmirrored. Track face position, not the user's pupil direction.
  const axis=(v,dead,gain)=>Math.sign(v)*clamp(Math.max(0,Math.abs(v)-dead)*gain) || 0;
  return {x:axis(.5-frame.centerX,.025,5),
          y:Number.isFinite(frame.centerY) ? axis(frame.centerY-.5,.055,4.5) : 0};
}

// Position a hotspot in the visible crop, not in the uncropped image.
export function photoPoint(width,height,aspect,x,y,vertical=.5) {
  const w=Math.max(width,height*aspect), h=w/aspect;
  return [(width-w)*.5+w*x,(height-h)*vertical+h*y];
}

export function bindGaze(stage, redraw, level) {
  let camera=false;
  const follow=document.querySelector("#follow-gaze");
  let pointer, face, glance, attention, frame=0, timer=0, last=0;
  const offset={x:0,y:0,mix:0};
  const enabled=()=>follow.checked && level()!=="off" && !document.hidden;
  function schedule(){
    clearTimeout(timer);
    if(!frame)frame=requestAnimationFrame(step);
  }
  function step(now){
    frame=0;
    const target=enabled() && [glance,face,pointer,attention].find(t=>t && t.until>now);
    const speed=1-Math.exp(-Math.min(42,now-last||16)/(target?94:175));
    last=now;
    let moving=false;
    for(const k of ["x","y","mix"]){
      const next=target ? (k==="mix"?1:target[k]) : 0;
      const delta=next-offset[k];
      if(Math.abs(delta)<.015)offset[k]=next;
      else{offset[k]+=speed*delta;moving=true}
    }
    redraw();
    if(moving)schedule();
    else if(target)timer=setTimeout(schedule,Math.max(1,target.until-now+1));
  }
  function clear(){
    pointer=face=glance=attention=null;
    cancelAnimationFrame(frame);frame=0;
    clearTimeout(timer);
    offset.x=offset.y=offset.mix=0;
    redraw();
  }
  function point(e){
    if(!enabled() || stage.closest("[inert]") || document.querySelector("dialog[open]"))return;
    pointer={...gazeTarget(e.clientX,e.clientY,stage.getBoundingClientRect()),until:performance.now()+1150};
    schedule();
  }
  stage.addEventListener("pointermove",point,{passive:true});
  stage.addEventListener("pointerdown",point,{passive:true});
  stage.addEventListener("pointerleave",()=>{pointer=null;schedule()});
  document.addEventListener("visibilitychange",clear);
  window.addEventListener("blur",clear);
  follow.addEventListener("change",clear);
  document.querySelector("#motion-preset").addEventListener("change",clear);
  return {
    clear,
    center(){
      if(!enabled())return;
      pointer=null;
      glance={x:0,y:0,until:performance.now()+820};
      schedule();
    },
    attend(x,y,duration){
      if(!enabled()||level()!=="full"||camera)return;
      attention=duration ? {x,y,until:performance.now()+duration} : null;
      schedule();
    },
    camera(on){
      camera=on;
      clear();
    },
    face(snapshot){
      const next=faceTarget(snapshot);
      face=next && {...next,until:performance.now()+550};
      if(enabled())schedule();
    },
    look(element){
      if(!enabled())return;
      const r=element.getBoundingClientRect();
      glance={...gazeTarget(r.left+r.width/2,r.top+r.height/2,stage.getBoundingClientRect()),until:performance.now()+1350};
      schedule();
    },
    pose(pose){
      // Some expression sprites have baked-in eyes. Use the independent pupil
      // layer during tracking, leaving brows, blink timing and mouth intact.
      if(!enabled())return camera ? {...pose,gazeX:0,gazeY:0} : pose;
      if(!camera && !offset.mix)return pose;
      const strength=(level()==="reduce"?.45:1)*(pose.state==="speaking"?.68:1);
      const base=camera ? 0 : 1-offset.mix;
      return {...pose, eyeExpression:"neutral",
        gazeX:clamp(base*(pose.gazeX??0)+offset.x*strength),
        gazeY:clamp(base*(pose.gazeY??0)+offset.y*strength*.9)};
    }
  };
}

export function bindStageActions(stage,redraw,level){
  const gaze=bindGaze(stage,redraw,level);
  const tv=stage.querySelector(".broadcast"), date=stage.querySelector(".paper-date");
  const controls=document.createElement("div");
  controls.className="object-controls";
  const effect=document.createElement("div");
  effect.className="object-effect";
  effect.setAttribute("aria-hidden","true");
  const note=document.createElement("div");
  note.className="object-note";note.setAttribute("role","status");
  const calendar=document.createElement("dialog");
  calendar.className="month-card";
  calendar.setAttribute("aria-label","当地月历");
  calendar.innerHTML='<form method="dialog"><strong></strong><button aria-label="关闭月历">×</button></form><div class="dates"></div>';
  document.body.append(calendar);
  stage.append(controls,effect,note);
  let noteTimer,fxTimer,scene;
  function show(text){
    clearTimeout(noteTimer);note.textContent=text;
    noteTimer=setTimeout(()=>note.textContent="",2100);
  }
  function accessible(el,label,action){
    el.setAttribute("role","button");
    el.tabIndex=0;
    el.title=label;
    el.setAttribute("aria-label",label);
    el.addEventListener("keydown",e=>{
      if(e.key==="Enter"||e.key===" "){e.preventDefault();if(!e.repeat)el.click()}
    });
    el.addEventListener("click",()=>{gaze.look(el);action()});
  }
  function power(on){
    tv.classList.toggle("screen-off",!on);
    tv.setAttribute("aria-pressed",String(on));
    tv.title=on?"关闭电视":"打开电视";
    tv.setAttribute("aria-label",tv.title);
  }
  accessible(tv,"关闭电视",()=>{
    if(stage.dataset.setting==="outside")return;
    power(tv.classList.contains("screen-off"));
    show(tv.classList.contains("screen-off")?"电视已关闭 · 再点亮屏":"电视已打开");
  });
  tv.setAttribute("aria-pressed","true");
  accessible(date,"翻看本月日历",()=>{
    const year=Number(date.dataset.year)||new Date().getFullYear();
    const month=parseInt(date.querySelector(".cal-month").textContent,10);
    const day=Number(date.querySelector(".cal-number").textContent);
    if(!month||!day)return;
    calendar.querySelector("strong").textContent=year+" 年 "+month+" 月";
    const grid=calendar.querySelector(".dates");grid.replaceChildren();
    const count=new Date(year,month,0).getDate(),first=(new Date(year,month-1,1).getDay()+6)%7;
    for(const label of [..."一二三四五六日",...Array(first).fill(""),...Array.from({length:count},(_,i)=>i+1)]){
      const cell=document.createElement("span"); cell.textContent=label;
      if(label===day)cell.setAttribute("aria-current","date");
      grid.append(cell);
    }
    calendar.showModal();
  });
  calendar.addEventListener("click",e=>{if(e.target===calendar)calendar.close()});
  function flash(type,x,y){
    clearTimeout(fxTimer);effect.replaceChildren();
    if(level()!=="full")return;
    effect.dataset.effect=type;
    effect.style.left=x+"px";effect.style.top=y+"px";
    for(let i=0;i<7;i++){
      const bit=document.createElement("i");
      bit.style.setProperty("--i",i);
      bit.style.setProperty("--dx",(i%2?-1:1)*(i+1)*5+"px");
      effect.append(bit);
    }
    fxTimer=setTimeout(()=>effect.replaceChildren(),1800);
  }
  function hotspot(type,label,x,y){
    const btn=document.createElement("button");
    btn.type="button";btn.className="scene-spot";
    if(type==="shade"){
      btn.dataset.tool=type;
      btn.innerHTML='<span aria-hidden="true"></span>';
    }
    btn.setAttribute("aria-label",label);
    if(!btn.dataset.tool)btn.title=label;
    btn.style.left=x+"px";btn.style.top=y+"px";
    if(type==="shade")btn.setAttribute("aria-pressed",String(!stage.classList.contains("shade")));
    btn.onclick=()=>{
      gaze.look(btn);
      if(type==="shade"){
        const dim=stage.classList.toggle("shade");
        btn.setAttribute("aria-pressed",String(!dim));
        return;
      }
      flash(type,x,y);
      show({ripple:"湖面泛起涟漪",star:"一颗流星划过",leaf:"风吹落了树叶"}[type]);
    };
    controls.append(btn);
  }
  function layout(){
    const layer=stage.querySelector(".scenery-layer");
    const kind=layer?.dataset.kind||"original";
    const outdoor=kind!=="original"&&kind!=="room";
    if(scene!==layer){
      scene=layer;
      stage.classList.remove("shade");effect.replaceChildren();note.textContent="";
      if(calendar.open)calendar.close();
      power(true);
      if(outdoor){
        tv.removeAttribute("role");tv.removeAttribute("aria-pressed");
        tv.removeAttribute("aria-label");tv.removeAttribute("tabindex");tv.removeAttribute("title");
      } else {tv.setAttribute("role","button");tv.tabIndex=0}
    }
    controls.replaceChildren();
    const w=stage.clientWidth,h=stage.clientHeight;
    if(!w||!h)return;
    const img=layer?.querySelector("img");
    function place(type,label,u,v){
      let [x,y]=img?photoPoint(w,h,img.naturalWidth/img.naturalHeight,u,v,kind==="dian"?.53:.5):[u*w,v*h];
      if(!outdoor){
        const size=Math.min(h*.205,w*.128);
        x=w*(kind==="room"?.815:.87);
        y=Math.max(h*.285,44+size*.71);
        hotspot(type,label,x,y);
        const prop=controls.lastChild;
        prop.style.setProperty("--prop-size",size+"px");
        return;
      }
      if(x<17||x>w-17||y<35||y>h-19)return; x=x<w/2?Math.min(x,w*.25-20):Math.max(x,w*.75+20);
      const bounds=stage.getBoundingClientRect();
      for(const el of [stage.querySelector(".dayline"),stage.querySelector(".stage-status"),stage.querySelector(".scenery-badge")]){
        if(!el)continue;
        const r=el.getBoundingClientRect();
        if(x>=r.left-bounds.left-22 && x<=r.right-bounds.left+22 && y>=r.top-bounds.top-22 && y<=r.bottom-bounds.top+22){
          return;
        }
      }
      hotspot(type,label,x,y);
    }
    if(!outdoor){
      place("shade","调节灯光",0,0);
    }else if(kind==="dian"||kind==="lake"){
      const y=kind==="dian"?.78:.85;
      place("ripple","轻点湖面",.78,Math.min(y,.5+.32*h/(w/(img.naturalWidth/img.naturalHeight))));
    }else if(kind==="forest"||kind==="fog"){
      place("leaf","轻触树枝",.78,.45);
    }else if(kind==="night"){
      place("star","划过一颗流星",.76,.43);
    }
  }
  new MutationObserver(layout).observe(stage,{childList:true});
  new ResizeObserver(layout).observe(stage);
  layout();
  return gaze;
}
