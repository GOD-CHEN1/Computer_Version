const fs=require('fs'),http=require('http'),path=require('path'),{spawn}=require('child_process')
const root=path.resolve(__dirname,'../../..')
const probe=`
try{
const q=s=>document.querySelector(s),result={w:innerWidth,h:innerHeight};
let player
const sent=[]
const session=mount({session_id:"test",scene_id:"default",features:{tts:true,asr:true,vision:true,memory:true},voices:[]},msg=>{sent.push(msg);return true},{startCapture(){},createPlayer:c=>{player=c;return {dispose(){},queueAudio(){},stopTurn(){}}}})
session.ready()
function check(){
 const r=q('#interrupt').getBoundingClientRect()
 return [Math.round(r.bottom),Math.round(r.height),document.documentElement.scrollWidth>innerWidth,document.documentElement.scrollHeight>innerHeight,['#interrupt','#send-text','#conversation-input'].every(id=>{const b=q(id).getBoundingClientRect();return b.top>=0&&b.bottom<=innerHeight&&b.left>=0&&b.right<=innerWidth&&b.height>=24&&q(id).contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2))})]
}
result.initial=check()
const send=(type,props,turn='A')=>session.applyEvent({v:1,session_id:'test',type,turn_id:turn,...props})
send('transcript',{input_id:'i',text:'课堂演示'.repeat(66),is_final:true})
send('turn.state',{state:'preparing'})
for(let i=1;i<=8;i++)send('reply.text',{sentence_id:'s'+i,text:'模拟测试'.repeat(22)+i})
result.long=check()
result.characters=q('#caption')?.textContent.length
const history=q('#user-current-messages')?.closest('details')
if(!history)throw Error('missing history')
history.open=true
result.history=check()
await session.setVoice(true)
for(const turn of ['B','C']){
send('turn.state',{state:'preparing'},turn)
send('reply.text',{sentence_id:'s1',text:'测试播放'},turn)
player.onPlayback(turn,'s1','started')
const dialog=document.createElement('dialog')
dialog.innerHTML='<button>关闭</button>'
document.body.append(dialog);dialog.showModal();await Promise.resolve()
const btn=dialog.querySelector('.dialog-interrupt')
if(!btn||btn.getBoundingClientRect().height<24)throw Error('no modal stop')
document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',isComposing:true,cancelable:true}))
if(q('#interrupt').disabled)throw Error('IME interrupted')
if(turn==='B')btn.click();else document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',cancelable:true}))
dialog.close();dialog.remove()
}
result.cancels=sent.filter(e=>e.type==='turn.cancel').length
result.after=check()
parent.document.title=JSON.stringify(result)
}catch(err){parent.postMessage(String(err)+' '+err.stack,'*')}`
const page=`<!doctype html><body><pre></pre><script>
let results=[];window.onmessage=e=>{results.push(e.data);document.title=JSON.stringify(results)}
for(const [w,h] of [location.search.slice(1).split('x').map(Number)]){
const f=document.createElement('iframe');f.style='position:fixed;top:0;left:0';f.width=w;f.height=h;f.src='/web/avatar-preview/index.html?live=1&ui=user';document.body.append(f)}
</script>`
const server=http.createServer((req,res)=>{
 const u=new URL(req.url,'http://localhost').pathname
 if(u==='/favicon.ico'){res.writeHead(204);return res.end()}
 if(u==='/'){res.setHeader('Content-Type','text/html');return res.end(page)}
 const f=path.resolve(root,'.'+u)
 if(!f.startsWith(root+path.sep)||!/^\/(web\/avatar-preview|contracts|assets|vision\/runtime)\//.test(u)||!fs.existsSync(f)||!fs.statSync(f).isFile()){res.writeHead(404);return res.end()}
 res.setHeader('Content-Type',({'.js':'text/javascript','.mjs':'text/javascript','.html':'text/html','.css':'text/css','.json':'application/json','.png':'image/png'})[path.extname(f)]||'application/octet-stream')
 if(u.endsWith('/preview.mjs'))return res.end(fs.readFileSync(f,'utf8').replace('await loadAssets();','').replace('    connection.open();','    connection=undefined;').replace('  await initialize();','  await initialize();'+probe).replace('console.error(error);','parent.postMessage(String(error)+error.stack,"*");'))
 if(u.endsWith('index.html'))return res.end(fs.readFileSync(f,'utf8').replace('<head>','<head><script>onerror=(m,s,l)=>parent.postMessage(m+s+l,"*");onunhandledrejection=e=>parent.postMessage(String(e.reason),"*")</script>'))
 fs.createReadStream(f).pipe(res)
})
server.listen(0,'127.0.0.1',async()=>{
const profile=fs.mkdtempSync(path.join(require('os').tmpdir(),'avatar-test-'))
for(const size of ['360x800','1366x768','1920x1080','683x384'])await new Promise(done=>{
const child=spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',['--headless','--no-first-run','--disable-background-networking','--user-data-dir='+profile,'--virtual-time-budget=12000','--dump-dom','http://127.0.0.1:'+server.address().port+'/?'+size],{windowsHide:true})
let out='';child.stdout.on('data',b=>out+=b);child.stderr.resume()
child.on('close',()=>{
  const row=out.match(/<title>([\s\S]*?)<\/title>/)?.[1]
  console.log(row||size+' missing')
  try {
    const r=JSON.parse(row)
    if(r.w+'x'+r.h!==size||r.characters!==719||r.cancels!==2)throw Error('unexpected result')
    for(const key of ['initial','long','history','after']){
      const [bottom,height,xOverflow,yOverflow,reachable]=r[key]
      if(bottom>r.h||height<24||xOverflow||yOverflow||!reachable)throw Error(key)
    }
  }catch(e){console.error(size,e.message);process.exitCode=1}
  done()
})
})
server.close()
})
