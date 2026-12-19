// Keep the cat on the original sofa or the sunlit room’s foreground chair.
export function bindKitten(stage, level) {
 const pref=document.querySelector('#listen-move')
 const pet=document.createElement('button')
 pet.className='room-kitten'
 pet.type='button'
 pet.hidden=true
 pet.setAttribute('aria-label','轻轻摸摸小猫')
 pet.innerHTML='<img alt="" draggable="false"><b aria-hidden="true">♥</b>'
 const image=pet.querySelector('img'), heart=pet.querySelector('b')
 let stopped=false,loaded=false,refresh=()=>{}
 const active=()=>!stopped&&!pet.hidden&&pref.checked&&level()==='full'
 function arrange(){
   const kind=stage.querySelector('.scenery-layer')?.dataset.kind
   pet.hidden=!loaded||!!(kind&&kind!=='original'&&kind!=='room')
   pet.classList.toggle('sunlit',kind==='room')
   refresh()
 }
 const observer=new MutationObserver(arrange)
 observer.observe(stage,{childList:true})
 observer.observe(document.body,{attributes:true,attributeFilter:['data-motion','data-system-motion']})
 const events=new AbortController()
 const options={signal:events.signal}
 document.addEventListener('visibilitychange',arrange,options)
 pref.addEventListener('change',arrange,options)
 pet.addEventListener('click',()=>{
   if(pet.hidden)return
   heart.getAnimations().forEach(a=>a.cancel())
   heart.animate([{opacity:0},{opacity:1,offset:.22},{opacity:0,transform:active()?'translateY(-20px)':'none'}],{duration:1050})
 },options)
 image.onload=()=>{if(!stopped){loaded=true;arrange()}}
 image.src=new URL('./kitten.png',import.meta.url).href
 stage.append(pet)
 function startMotion(){
 const cat=pet.querySelector('img'),c=document.createElement('canvas')
 c.className='purring'; c.width=600;c.height=300;c.setAttribute('aria-hidden','true')
 const gl=c.getContext('webgl',{alpha:true,premultipliedAlpha:true,antialias:true})
 if(!gl)return
 const program=gl.createProgram()
 function shader(type,code){
   const sh=gl.createShader(type);gl.shaderSource(sh,code);gl.compileShader(sh)
   if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(sh))
   gl.attachShader(program,sh)
 }
 shader(gl.VERTEX_SHADER,`
 attribute vec2 a; varying vec2 uv;
 uniform vec4 pose;
 uniform float tail;
 mat2 rotate(float t){return mat2(cos(t),sin(t),-sin(t),cos(t));}
 float soft(vec2 v){return 1.-smoothstep(0.,1.,dot(v,v));}
 void main(){
   uv=a;
   vec2 p=a*vec2(2.,1.);
   float rib=soft((p-vec2(.63,.25))/vec2(.72,.63));
   float z=sqrt(max(0.,rib));
   p.y-=.032*pose.x*rib;
   p.x-=.009*pose.x*rib;
   vec2 ear=p-vec2(1.32,.40);
   float w=smoothstep(.0,.22,-ear.y)*(1.-smoothstep(.13,.28,abs(ear.x)));
   p+=w*(rotate(-.29*pose.y)*ear-ear);
   vec2 farEar=p-vec2(1.76,.52);
   w=smoothstep(.0,.17,-farEar.y)*smoothstep(1.63,1.88,p.x);
   p+=w*(rotate(.24*pose.z)*farEar-farEar);
   float head=smoothstep(.89,1.32,p.x)*(1.-smoothstep(.67,.88,p.y));
   vec2 neck=p-vec2(1.16,.69);
   p+=head*(rotate(-.080*pose.w)*neck-neck+vec2(-.025,-.012)*pose.w);
   float tip=soft((p-vec2(1.05,.84))/vec2(.5,.16));
   p+=vec2(.022,-.033)*tail*tip;
   vec2 position=(p-vec2(1.,.5))*(1.+.008*z*pose.x);
   gl_Position=vec4(position*vec2(1.,-2.),0.,1.);
 }`)
 shader(gl.FRAGMENT_SHADER,`precision mediump float; varying vec2 uv; uniform sampler2D coat;
 void main(){gl_FragColor=texture2D(coat,uv);}`)
 gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))return
 gl.useProgram(program)
 const verts=[]
 for(let j=0;j<48;j++){
   if(j)verts.push(1,j/48,0,j/48)
   for(let i=0;i<=96;i++)verts.push(i/96,j/48,i/96,(j+1)/48)
 }
 gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer())
 gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(verts),gl.STATIC_DRAW)
 const a=gl.getAttribLocation(program,'a')
 gl.enableVertexAttribArray(a);gl.vertexAttribPointer(a,2,gl.FLOAT,false,0,0)
 gl.bindTexture(gl.TEXTURE_2D,gl.createTexture())
 gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true)
 for(const d of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,d,gl.CLAMP_TO_EDGE)
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR)
 const pose=gl.getUniformLocation(program,'pose'),tail=gl.getUniformLocation(program,'tail')
 let touched=-10000,frame=0,last=-100,ready=false
 const beat=(x,w)=>Math.exp(-(x*x)/(w*w))
 function loop(t){
   if(!active()||document.hidden||!ready)return
   frame=requestAnimationFrame(loop)
   if(t-last<30)return
   last=t
   const u=(t-touched)/1000, clock=t/1000
   const phase=(clock+.14*Math.sin(clock*1.3))%3.5/3.5
   const breath=.5-.5*Math.cos(Math.PI*Math.min(2,phase<.4?phase/.4:1+(phase-.4)/.56))
   const twitch=beat(clock%8.7-2.4,.104)+.4*beat(clock%8.7-2.71,.085)
   const near=Math.min(1,twitch+.95*beat(u-.23,.094)+.53*beat(u-.5,.088))
   const far=.83*beat(u-.39,.108)+.76*beat(clock%11.4-5.1,.13)
   const lift=beat(u-.84,u<.84?.34:.56)
   gl.uniform4f(pose,breath,near,far,lift)
   gl.uniform1f(tail,.6*beat(clock%13-7,.36)+beat(u-1.31,.28))
   gl.clear(gl.COLOR_BUFFER_BIT);gl.drawArrays(gl.TRIANGLE_STRIP,0,verts.length/2)
 }
 function sync(){
   cancelAnimationFrame(frame)
   const on=ready&&active()&&!document.hidden
   cat.style.opacity=on?'0':'1';c.style.display=on?'block':'none'
   if(on){last=-100;loop(performance.now())}
 }
 pet.addEventListener('click',()=>{if(active()&&performance.now()-touched>1830)touched=performance.now()})
 refresh=sync
 c.addEventListener('webglcontextlost',()=>{ready=false;sync()})
 cat.decode().then(()=>{
   gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,cat)
   if(stopped)return;cat.after(c);ready=true;sync()
 }).catch(()=>{ready=false;sync()})
 }
 try { startMotion() } catch { /* Keep the original image if WebGL initialization fails. */ }
 return ()=>{stopped=true;observer.disconnect();events.abort();refresh();pet.remove()}
}
