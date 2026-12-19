import { createMouthRenderer as createBase } from "./mouth-renderer.mjs";

// Tuned for the Psyche portrait. Do not deform unrelated character sheets.
// Lip opening, width, corner lift, fullness, upper lift, jaw excursion (source pixels).
const shapes=[
 [0,1,0,1,0,0],[0,1.008,0,.94,0,1.2],[.89,1,0,1,1,11.5],
 [.27,1.045,1.6,.97,.7,3.2],[.51,.89,0,1.04,0,6.5],
 [.16,.85,0,1.06,0,2.5],[.17,1,0,.96,1.6,1.8],[.22,.995,0,1,0,3],[0,1.04,4,1,0,0]
];

const X=356,Y=452,W=380,H=236;
const clamp=x=>Math.min(1,Math.max(0,x));
export function speechPose(level, brightness, jaw) {
  if (!(level>0)) return shapes[0];
  // Smooth acoustic estimates, not a phoneme transcript. Lower, rounder sounds
  // move the corners inward. Noisy consonants briefly narrow the opening.
  const energy=clamp(level),tone=clamp(brightness??.45);
  const mix=(a,b,f)=>a.map((v,i)=>v+(b[i]-v)*clamp(f));
  const rounded=mix(shapes[5],shapes[4],(energy-.14)/.32);
  const spread=mix(shapes[3],shapes[6],(tone-.69)/.23);
  const p=tone<.44 ? mix(shapes[7],rounded,(.44-tone)/.33)
                   : mix(shapes[7],spread,(tone-.44)/.23);
  const vowel=clamp((energy-.29)*1.55)*(1-.78*clamp((tone-.55)*2.7));
  for(let i=0;i<p.length;i++) p[i]+=(shapes[2][i]-p[i])*vowel;
  p[0]=Math.min(.79,(.09+.51*energy+.32*p[0])*clamp(energy*6));
  p[5]=Math.min(10.6,clamp(jaw)*10.6);
  return p;
}

export function createMouthRenderer(face,motion) {
  const base=createBase(face,motion);
  if (!base || motion.x!==449 || motion.y!==475 || motion.opening_top!==514 ||
      face.canvas.width<X+W || face.canvas.height<Y+H || !face.createImageData) return base;
  const buffer=document.createElement("canvas");
  buffer.width=X+W; buffer.height=Y+H;
  const surface=buffer.getContext("2d",{willReadFrequently:true});
  if (!surface) return base;
  const renderer=createBase(surface,motion);
  const out=face.createImageData(W,H);
  const frames=[];
  let lastClosed,lastWide,invalid=true,disabled=false;
  function prepare(i,closed,wide) {
    if(frames[i]) return;
    renderer.draw(i/30,closed,wide,closed);
    frames[i]=surface.getImageData(X,Y,W,H).data;
  }
  const ease=u=>u<=0?0:u>=1?1:u*u*(3-2*u);
  const col=Array.from({length:W},(_,x)=>{
   const dx=x-190,ax=Math.abs(dx);
   return {dx,lip:ease((110-ax)/59),bone:ease((187-ax)/143),side:ease((ax-40)/85)}
  });
  let inner;
  function singleLip([gap,width,lift,full,upper,travel],wide){
    if(!inner){
      surface.clearRect(X,Y,W,H);
      surface.drawImage(wide,X,Y,W,H,X,Y,W,H);
      inner=surface.getImageData(X,Y,W,H).data;
    }
    const rest=frames[0],dest=out.data,row=W*4;
    dest.set(rest);
    const seams=[59,59,61,62,61,62,63,62,61,61,61,58,58];
    const aperture=gap*23; width=1+(width-1)*.82-.048*ease(gap/.28);
    for(let y=15;y<228;y++){
      const band=ease((y-15)/33)*ease((142-y)/49);
      const jaw=travel*.75*ease((y-67)/62)*ease((226-y)/70);
      for(let x=6;x<W-6;x++){
        const {dx,lip,bone}=col[x],w=band*lip;
        const sx=x+dx*(1/width-1)*w;
        const d=sx-190,r=Math.abs(d),i=Math.min(11,Math.max(0,Math.floor((d+60)/10)));
        const seam=seams[i]+(seams[i+1]-seams[i])*ease((d+60)/10-i);
        const arc=Math.max(0,1-(r/53)**2);
        const height=aperture*arc;
        // Keep the corners loose. Flatten the smile arc as the jaw opens.
        const relax=ease(gap/.36);
        const top=seam+(62-seam)*.80*relax*w + 2.2*relax*(1-arc)*w
          -lift*.26*(1-arc)*w-(upper*.6+aperture*.19)*arc;
        const bottom=top+height;
        const offset=y-top;
        const down=ease((y-95)/58);
        const delta=y<top?seam-top:seam-bottom+2.3*relax*arc*ease((y-bottom)/13);
        const sy=y+delta*ease((y-15)/34)*(1-down)+(y<(top+bottom)*.5?y-top:y-bottom)*(1/full-1)*w-jaw*bone;
        const inside=height>0?ease((offset+.8)/1.6)*ease((bottom-y+.8)/1.6)*ease(height/2):0;
        const fy=inside?seam:sy;
        const ix=Math.floor(sx),iy=Math.floor(fy),u=sx-ix,v=fy-iy;
        const src=(iy*W+ix)*4,dst=(y*W+x)*4;
        const s=inside?clamp(offset/height):0;
        const tx=Math.round(190+d*.78);
        const ty=62+Math.min(22,offset*1.45)+Math.max(0,r-26)*.4;
        // Upper incisors stay anchored to the skull while the lips move over them.
        const side=x-190, ar=Math.abs(side);
        const edge=64.85-.0028*ar*ar+.25*Math.sin(.23*side);
        const teeth=ease((edge-y+1.0)/2.1)*ease((33-ar)/11)
          *ease((height-3.1)/6.3)*ease((bottom-y-1)/3.1);
        const shade=(.74+.26*ease(offset/3.8))*(1-.21*(ar/34)**2);
        const sample=190+side*.94,ixT=Math.floor(sample),fx=sample-ixT;
        const rowT=clamp((y-58)/7)*6+54,iyT=Math.floor(rowT),fyT=rowT-iyT;
        const toothBase=(iyT*W+ixT)*4;
        const base=(Math.floor(ty)*W+tx)*4,frac=ty-Math.floor(ty);
        for(let k=0;k<3;k++){
          const j=src+k;
          const color=(rest[j]*(1-u)+rest[j+4]*u)*(1-v)+(rest[j+row]*(1-u)+rest[j+row+4]*u)*v;
          if(!inside){dest[dst+k]=color;continue}
          const cavity=inner[base+k]*(1-frac)+inner[base+row+k]*frac;
          const jT=toothBase+k;
          const detail=(inner[jT]*(1-fx)+inner[jT+4]*fx)*(1-fyT)+(inner[jT+row]*(1-fx)+inner[jT+row+4]*fx)*fyT;
          const enamel=(detail*.66+[211,196,180][k]*.34)*shade;
          const value=cavity+(enamel-cavity)*teeth;
          dest[dst+k]=color+(value-color)*inside*(.90+.10*Math.sin(Math.PI*s));
        }
      }
    }
    face.putImageData(out,X,Y);
  }

  return {
    rememberFace(){
      base.rememberFace();
      invalid=true;
    },
    draw(level,closed,wide,fallback,tone,jaw){
      if (disabled || !closed || !wide) {
        if (frames[0]) face.putImageData(new ImageData(frames[0],W,H),X,Y);
        return base.draw(level,closed,wide,fallback);
      }
      try {
        if(invalid || closed!==lastClosed || wide!==lastWide){
          surface.clearRect(X,Y,W,H);
          surface.drawImage(face.canvas,X,Y,W,H,X,Y,W,H);
          renderer.rememberFace();
          frames.length=0; inner=null;
          lastClosed=closed;lastWide=wide;invalid=false;
          prepare(0,closed,wide);
        }
        if(!(level>0)){
          out.data.set(frames[0]);face.putImageData(out,X,Y);
          return;
        }
        const params=speechPose(level,tone,jaw??level);
        params[5]*=.80;
        singleLip(params,wide);
      } catch(error) {
        disabled=true;
        console.warn("口型渲染已切回基础模式",error);
        base.draw(level,closed,wide,fallback);
      }
    }
  };
}
