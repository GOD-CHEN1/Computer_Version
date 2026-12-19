import test from "node:test";
import assert from "node:assert/strict";
import {composeLetter} from "../../web/avatar-preview/room-moments.mjs";
test("notes require explicit inclusion and raw conversations stay private",()=>{
 const data={turns:2,tea:true,music:true,note:"仅此便签",chat:"私密原文"};
 const a=composeLetter(data).join("");
 assert.doesNotMatch(a,/仅此便签|私密原文/);
 assert.match(a,/茶.*唱片/);
 const b=composeLetter({...data,include:true}).join("");
 assert.match(b,/仅此便签/);assert.doesNotMatch(b,/私密原文/);
});
test("ending before speaking creates a welcome card without fictitious activity",()=>{
 const a=composeLetter({turns:0,note:""}).join("");
 assert.doesNotMatch(a,/茶|唱|留给自己/);
 assert.match(a,/见面/);
});
