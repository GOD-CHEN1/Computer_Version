import {test} from "node:test";
import assert from "node:assert/strict";
import {createUserClient} from "../../web/avatar-preview/user-ui.mjs";
import {bindKitten} from "../../web/avatar-preview/kitten.mjs";
import {canAnimateLetter} from "../../web/avatar-preview/room-layout.mjs";

function fixture(t){
 const elements=new Map();
 function el(){
  return {dataset:{},parentElement:{},classList:{toggle(){}},replaceChildren(){},remove(){},append(){},focus(){this.focused=true},
   querySelector:q,addEventListener(name,fn){this[name]=fn},setAttribute(){},
   getContext(){return {createProgram(){},createShader(){},shaderSource(){},compileShader(){},
    getShaderParameter(){return false},getShaderInfoLog(){return "test failure"}}}};
 }
 function q(id){
  if(id===".letter-wrap[open]"||id===".scenery-layer")return null;
  if(!elements.has(id))elements.set(id,el());
  return elements.get(id);
 }
 globalThis.document={...el(),body:el(),createElement:el};
 globalThis.MutationObserver=class{observe(){}disconnect(){}};
 t.after(()=>{delete globalThis.document;delete globalThis.MutationObserver});
 return q;
}
test("a fast session close cannot enable restart before the letter appears",async t=>{
 const q=fixture(t);
 let resolveGate;
 const gate={promise:new Promise(resolve=>{resolveGate=resolve}),resolve:()=>resolveGate()};
 const client=createUserClient({onEnd:()=>gate.promise});
 client.begin({session_id:"test",features:{}});
 const pending=q("#end-session").click();
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(q("#restart-session").disabled,true);
 assert.equal(q("#user-current-messages").parentElement.hidden,true);
 gate.resolve();
 await pending;
 assert.equal(q("#restart-session").disabled,false);
});
test("a kitten shader failure leaves a static pet without interrupting initialization",t=>{
 const q=fixture(t);
 const stop=bindKitten(q("#stage"),()=>"full");
 assert.equal(typeof stop,"function");
 stop();
});
test("letter respects reduced and disabled motion",()=>{
 for(const mode of ["reduce","off"])assert.equal(canAnimateLetter(mode,false),false);
 assert.equal(canAnimateLetter("system",true),false);
 assert.equal(canAnimateLetter("system",false),true);
});
