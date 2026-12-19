import {createMouthRenderer} from "../../web/avatar-preview/natural-mouth.mjs";
import {test} from "node:test";
import assert from "node:assert/strict";
test("live portrait uses single-lip pixels without reverting to the fallback renderer", t=>{
  const image=(width,height)=>({data:new Uint8ClampedArray(width*height*4).fill(127)});
  let frames=0;
  const ctx={canvas:{width:1086,height:1448},clearRect(){},drawImage(){},save(){},restore(){},
    translate(){},scale(){},fillRect(){},createRadialGradient(){return {addColorStop(){}}},
    getImageData:(x,y,w,h)=>image(w,h),createImageData:image,putImageData(){frames++}};
  globalThis.document={createElement:()=>({getContext:()=>({...ctx})})};
  t.after(()=>delete globalThis.document);
  const renderer=createMouthRenderer(ctx,{x:449,y:475,width:191,height:138,opening_top:514,opening_bottom:557,lower_lip_bottom:584});
  renderer.rememberFace();
  const lips={},open={};
  for(const level of [.08,.65,1,0])renderer.draw(level,lips,open,lips,.4,level);
  assert.equal(frames,4);
});
