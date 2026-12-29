(()=>{
const d=document, ctx=()=>window.SillyTavern?.getContext()
if(d.querySelector('#shiyebook')){d.querySelector('#shiyebook').click();return}
const make=(tag,parent,label,fn)=>{
 const el=d.createElement(tag);if(label)el.textContent=label
 if(fn)el.onclick=async e=>{e.preventDefault();e.stopPropagation();try{await fn(e)}catch(err){alert('操作失败，请保留原文。'+err.message)}}
 parent.append(el);return el
}
// Only remove paired reasoning and recognisable trailing summaries. Never render untrusted markup.
function clean(raw){
 let text=raw.trim(),before
 const tokens=/<(\/?)(think|thinking|reasoning|analysis|thought|thoughts|思考|思维链)(?=[\s>])[^>]*>/gi
 const stack=[],cuts=[]
 for(const m of text.matchAll(tokens)){
  const name=m[2].toLowerCase()
  if(!m[1])stack.push([name,m.index])
  else{
   if(stack.at(-1)?.[0]!==name)return null
   const [,start]=stack.pop()
   if(!stack.length)cuts.push([start,m.index+m[0].length])
  }
 }
 if(stack.length)return null
 for(const [a,b] of cuts.reverse())text=text.slice(0,a)+text.slice(b)
 text=text.trim()
 do{
  before=text
  const tags=/<(\/?)(details?|summary|summarize|recap|总结|摘要|小结)(?=[\s>])[^>]*>/gi
  let nesting=[],start=-1
  for(const m of text.matchAll(tags)){
   const name=m[2].toLowerCase()
   if(!m[1])nesting.push([name,m.index])
   else{
    if(nesting.at(-1)?.[0]!==name){nesting=[];continue}
    const [,pos]=nesting.pop()
    if(!nesting.length&&m.index+m[0].length===text.length)start=pos
   }
  }
  if(start<0)break
  const tail=text.slice(start)
  if(/^<details?\b/i.test(tail)){
   const heading=tail.match(/<summary\b[^>]*>([\s\S]*?)<\/summary\s*>/i)?.[1]||''
   const label=(heading||tail.split('\n').find(l=>l.replace(/<[^>]*>/g,'').trim())||'').replace(/<[^>]*>/g,'').trim().slice(0,60)
   if(!/总结|小结|摘要|内容概括|剧情回顾|剧情梗概|前情提要|本轮概述|剧情概述|本轮回顾|记忆区|summary|recap/i.test(label))break
  }
  text=text.slice(0,start).trim().replace(/(?:^|\n)(?:-{3,}|\*{3,}|<hr\s*\/?>)$/i,'').trim()
 }while(text!==before)
 return text||null
}
const titleOf=text=>text.trim().split('\n')[0].slice(0,32)
function cleanedBook(b){
 const text=clean(b.text)
 if(!text)return null
 const title=b.title===titleOf(b.text)||/<(?:think|reasoning|analysis)/i.test(b.title)?titleOf(text):b.title
 return {id:b.id,title,source:b.source,time:b.time,text}
}
const pref='shiye.sync.v2',prefix='shiye_v2_',bases=new Map()
let account='',status='',busy=null,compat=false,changed=false
function previousAccount(){try{return localStorage.getItem(pref)||''}catch{return ''}}
const preference=new Promise((ok,no)=>{
 const r=indexedDB.open('shiyebook-preferences',1)
 r.onupgradeneeded=()=>r.result.createObjectStore('prefs')
 r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)
})
async function setting(value){
 const base=await preference
 return new Promise((ok,no)=>{
  const t=base.transaction('prefs',value===undefined?'readonly':'readwrite'),s=t.objectStore('prefs')
  const r=value===undefined?s.get(pref):s.put(value,pref)
  t.oncomplete=()=>ok(value===undefined?r.result??previousAccount():value)
  t.onabort=()=>no(t.error||Error('无法保存书架设置'))
 })
}
const init=setting().then(v=>{account=v}).catch(()=>{account=previousAccount()})
const signal=typeof BroadcastChannel==='function'?new BroadcastChannel('shiye-preferences'):null
if(signal)signal.onmessage=()=>{changed=true}
async function switchAccount(who){
 await setting(who);account=who;changed=false
 if(!who){status='';try{localStorage.removeItem(pref)}catch{}}
 signal?.postMessage('changed')
}
const baseFor=who=>{
 if(!bases.has(who))bases.set(who,new Promise((ok,no)=>{
 const r=indexedDB.open('shiyebook-v1'+(who?':'+who:''),1)
 r.onupgradeneeded=()=>r.result.createObjectStore('books',{keyPath:'id'})
 r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)
 }))
 return bases.get(who)
}
async function run(fn,who=account){
 const base=await baseFor(who)
 return new Promise((ok,no)=>{
 const t=base.transaction('books','readwrite'),s=t.objectStore('books')
 t.onabort=()=>no(t.error||Error('未写入'))
 try{const r=fn(s);t.oncomplete=()=>ok(r?.result)}catch(e){t.abort();no(e)}
 })
}
const valid=b=>b&&['title','source','text'].every(k=>typeof b[k]==='string')&&Number.isFinite(b.time)
const fileName=id=>prefix+id+'.txt'
const uuid=()=>crypto.randomUUID?.()||'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g,c=>{
 const n=crypto.getRandomValues(new Uint8Array(1))[0]&15;return (c==='x'?n:(n&3)|8).toString(16)
})
async function request(url,data){
 const headers=ctx()?.getRequestHeaders?.()
 if(!headers)throw Error('酒馆未就绪或缺少请求接口')
 const r=await fetch(url,{headers,method:data?'POST':'GET',body:data?JSON.stringify(data):undefined,credentials:'same-origin',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(20000)})
 if(!r.ok)throw Object.assign(Error('酒馆接口 '+url.split('/').pop().slice(0,25)+' 返回 '+r.status),{code:r.status})
 return r
}
async function identity(){
 const me=await (await request('/api/users/me')).json()
 if(!me?.handle||typeof me.handle!=='string')throw Error('无法确认酒馆账号')
 return me.handle
}
async function verifyDevice(){
 await init
 if(changed||await setting()!==account){alert('其他页面已切换书架，请刷新后重试。');return false}
 if(!account)return true
 let current
 try{current=await identity()}catch{
  return confirm('暂时无法核对酒馆账号。确认这是 '+account+' 的设备并使用本机缓存吗？恢复连接后会尝试同步到该账号。')
 }
 if(current===account)return true
 if(modal.open)modal.close()
 if(confirm('账号已变，已阻止读写。要断开旧账号的同步并切回本机书架吗？旧缓存会保留。')){
  await switchAccount('')
 }
 return false
}
function guard(who){
 if(!who||who!==account||changed)throw Error('账号或同步设置已变，请刷新')
}
async function check(who){
 guard(who)
 if(await setting()!==who||await identity()!==who)throw Error('酒馆账号已变，请关闭同步后重新开启')
 guard(who)
}
const catalogName='shiye_catalog_v1.txt',catalogPath='user/files/'+catalogName
const unavailable=e=>e.code===404||e.code===405||e.code===501
async function catalog(){
 let exists
 try{
  const result=await (await request('/api/files/verify',{urls:[catalogPath]})).json()
  exists=result[catalogPath]
  if(exists===false)return new Set()
 }catch(e){if(!unavailable(e))throw e}
 let payload
 try{payload=await (await request('/'+catalogPath)).json()}
 catch(e){if(e.code===404&&exists!==true)return new Set();throw e}
 if(payload?.version!==1||!Array.isArray(payload.ids)||!payload.ids.every(id=>typeof id==='string'&&/^[a-f0-9-]{36}$/i.test(id)))throw Error('云端书架目录格式异常，已停止覆盖')
 return new Set(payload.ids)
}
async function listing(){
 if(!compat){
  try{
   const files=await (await request('/api/files/list',{prefix})).json()
   if(!Array.isArray(files)||files.some(x=>typeof x!=='string'))throw Error('酒馆文件列表格式不兼容')
   return new Set(files.filter(x=>/^shiye_v2_[\da-f-]{36}\.txt$/i.test(x)).map(x=>x.slice(prefix.length,-4)))
  }catch(e){if(!unavailable(e))throw e;compat=true}
 }
 return catalog()
}
async function updateCatalog(who,add,remove=[]){
 if(!compat)return
 for(let attempt=0;attempt<3;attempt++){
  await check(who)
  const ids=await catalog()
  let dirty=false
  for(const id of add)if(!ids.has(id)){ids.add(id);dirty=true}
  for(const id of remove)if(ids.delete(id))dirty=true
  if(!dirty)return
  guard(who)
  const r=await (await request('/api/files/upload',{name:catalogName,data:encoded({version:1,ids:[...ids]})})).json()
  if(![catalogPath,'/'+catalogPath].includes(r.path))throw Error('酒馆目录写入路径异常')
  const saved=await catalog()
  if([...ids].every(id=>saved.has(id))&&remove.every(id=>!saved.has(id)))return
 }
 throw Error('目录发生冲突，请稍后再同步')
}
function pathFor(id,path){
 const u=new URL(path||'/user/files/'+fileName(id),location.origin)
 if(u.origin!==location.origin||!u.pathname.endsWith('/'+fileName(id))||u.search||u.hash)throw Error('文件路径不匹配')
 return u.pathname
}
async function fetchBook(id,path){
 const url=pathFor(id,path)
 const b=await (await request(url)).json()
 if(!valid(b)||b.id!==id||!b.text.trim())throw Error('云端文件格式异常')
 return {id,title:b.title,time:b.time,text:b.text,source:b.source,cloud:url}
}
function encoded(data){
 const bytes=new TextEncoder().encode(JSON.stringify(data))
 let s=''
 for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192))
 return btoa(s)
}
async function pushBook(b,who,queue){
 const {id,title,time,source,text}=b
 await check(who)
 const result=await (await request('/api/files/upload',{name:fileName(id),data:encoded({id,title,time,source,text})})).json()
 if(!result?.path)throw Error('未取得云端路径')
 const saved=await fetchBook(id,result.path)
 if(saved.text!==text||saved.title!==title)throw Error('云端回读不一致')
 guard(who)
 if(compat&&queue){queue.push(saved);return}
 await run(s=>s.put(saved),who)
}
async function syncAll(who,full){
 await check(who)
 const ids=await listing(),local=await run(s=>s.getAll(),who),byId=new Map(local.map(b=>[b.id,b]))
 const known=new Map(local.map(b=>[b.text,b]))
 let missing=0
 const added=[],stale=[]
 for(const id of ids){
  guard(who)
  const old=byId.get(id)
  if(old?.cloud&&!old.pending&&!old.missing&&!full)continue
  let remote
  try{remote=await fetchBook(id,old?.cloud)}
  catch(e){
   if(!compat||e.code!==404)throw e
   const key='user/files/'+fileName(id)
   const verified=await (await request('/api/files/verify',{urls:[key]})).json()
   if(verified[key]!==false)throw e
   stale.push(id);ids.delete(id);continue
  }
  guard(who)
  if(old&&old.text!==remote.text)throw Error('同一编号出现不同正文，已停止覆盖')
  if(old?.pending){
   if(remote.title!==old.title&&remote.title!==old.previous)throw Error('两台设备都改过标题，请先备份核对')
   if(remote.title!==old.title)await pushBook(old,who)
   else await run(s=>s.put(remote),who)
  }else{
   const other=known.get(remote.text)
   await run(s=>{if(other&&!other.cloud&&!other.pending&&other.id!==id){s.delete(other.id);byId.delete(other.id)}s.put(remote)},who)
   known.set(remote.text,remote)
  }
 }
 for(const b of local){
  if(ids.has(b.id)||!byId.has(b.id))continue
  if(b.cloud){
   missing++
   if(!b.missing)await run(s=>s.put({...b,missing:true}),who)
   continue
  }
  await pushBook(b,who,added)
 }
 if(compat&&(added.length||stale.length)){
  await updateCatalog(who,added.map(b=>b.id),stale)
  guard(who)
  await run(s=>{for(const b of added)s.put(b)},who)
 }
 guard(who)
 status=(missing?missing+' 篇云端未找到，保留本机副本':'已同步 · '+new Date().toLocaleTimeString())+(compat?' · 兼容模式':'')
}
async function sync(full=false){
 if(!account)return
 if(busy)return busy
 const who=account
 status='同步中…'
 busy=syncAll(who,full).catch(e=>{status='同步未完成 · '+e.message+'。本机副本保留，点「同步」重试。'}).finally(()=>busy=null)
 return busy
}
async function merge(data,who){
 if(!Array.isArray(data)||!data.every(valid))throw Error('文件格式不符')
 let count=0,skip=0
 await run(s=>{
  const r=s.getAll()
  r.onsuccess=()=>{
   const seen=new Set(r.result.map(b=>clean(b.text)||b.text))
   for(const b of data){
    const copy=cleanedBook(b)
    if(!copy){skip++;continue}
    if(seen.has(copy.text))continue
    seen.add(copy.text);s.add({...copy,id:uuid()});count++
   }
  }
 },who)
 return '新增 '+count+' 篇，重复 '+(data.length-skip-count)+' 篇，标签异常或空文跳过 '+skip+' 篇'
}
const host=make('div',d.body),root=host.attachShadow({mode:'open'})
make('style',root,`
dialog{background:#fcf7ed;color:#39332d;border:0;border-radius:18px;padding:0;width:min(680px,94vw);height:85dvh;margin:auto;font:15px/1.65 system-ui;box-shadow:0 14px 70px #0005}
dialog[open]{display:flex;flex-direction:column}dialog::backdrop{background:#17100c99}
header,footer{display:flex;gap:8px;align-items:center;padding:14px;flex-wrap:wrap;background:#f2e9da}
strong{flex:1;font: bold 20px serif;overflow-wrap:anywhere}
button,input{font:inherit;color:inherit;background:#fffaf2;border:1px solid #deceba;border-radius:9px;padding:6px 10px;cursor:pointer}
input{width:100%;box-sizing:border-box;cursor:text}
section{overflow:auto;padding:4px 20px 30px;flex:1;overscroll-behavior:contain}
section button{display:block;text-align:left;width:100%;margin-top:12px;padding:14px;overflow-wrap:anywhere}
button:hover{background:#e9deca}
small{display:block;color:#876449}article{white-space:pre-wrap;overflow-wrap:anywhere;font:18px/1.95 serif;padding-top:15px}
output{position:fixed;top:15%;left:50%;transform:translateX(-50%);background:#285344;color:white;padding:10px 20px;border-radius:15px;z-index:2147483647;pointer-events:none}output:empty{display:none}
mark{background:#ffda86;color:#382917}
footer{gap:6px;padding:10px 14px}footer button{font-size:14px;padding:6px 9px}
header aside{font-size:13px;color:#315747;flex-basis:100%;overflow-wrap:anywhere}
footer button:first-child{background:#305448;color:#fff}
button:disabled{opacity:.55;cursor:wait}
`)
const modal=make('dialog',root),toast=make('output',root)
let timer,q='',items=[]
function notify(msg){toast.textContent=msg;clearTimeout(timer);timer=setTimeout(()=>toast.textContent='',2600)}
function frame(title){
 modal.replaceChildren()
 const h=make('header',modal);make('strong',h,title);make('button',h,'关闭',()=>modal.close())
 const body=make('section',modal),f=make('footer',modal)
 if(!modal.open)modal.showModal()
 return [h,body,f]
}
function download(data,name){
 const a=make('a',root);a.href=URL.createObjectURL(new Blob([data],{type:'text/plain;charset=utf-8'}));a.download=name;a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}
function highlight(box,str){
 const i=q?str.toLowerCase().indexOf(q.toLowerCase()):-1
 if(i<0){box.textContent=str;return}
 box.append(str.slice(0,i));const m=make('mark',box,str.slice(i,i+q.length));box.append(str.slice(i+q.length));return m
}
function read(b){
 const [h,body,f]=frame(b.title)
 h.prepend(make('button',h,'‹ 书架',shelf))
 make('small',body,b.source+' · '+new Date(b.time).toLocaleString())
 const m=highlight(make('article',body),b.text)
 if(m)requestAnimationFrame(()=>m.scrollIntoView({block:'center'}))
 make('button',f,'改标题',async()=>{
  if(busy)await busy
  const title=prompt('番外标题',b.title)?.trim()
  if(!title||title===b.title)return
  const next={...b,title}
  if(b.cloud){next.pending=true;next.previous=b.previous??b.title}
  await run(s=>s.put(next))
  await sync()
  read(await run(s=>s.get(b.id)))
 })
 make('button',f,'下载 TXT',()=>download(b.text,b.title.replace(/[\\/:*?"<>|]/g,'_').slice(0,60)+'.txt'))
 if(account)make('aside',h,status)
 make('button',f,'移出书架',async()=>{
  if(busy)await busy
  const who=account,current=await run(s=>s.get(b.id))
  if(!current)return shelf()
  const remote=who&&current.cloud&&!current.missing
  if(!confirm('从'+(remote?'当前酒馆云端和本机':'本机')+'删除书架里的《'+current.title+'》？不会修改聊天原文。'))return
  if(remote){
   await check(who)
   const ids=await listing()
   if(!ids.has(current.id))throw Error('云端目录已经变化，请刷新核对')
   await request('/api/files/delete',{path:pathFor(current.id,current.cloud).slice(1)})
   await updateCatalog(who,[],[current.id])
   if((await listing()).has(current.id))throw Error('服务器未确认删除，已保留本机副本')
  }
  await run(s=>s.delete(current.id),who);await shelf()
 })
}
async function settings(){
 const [h,body,f]=frame('云同步')
 h.prepend(make('button',h,'‹ 书架',()=>shelf(false)))
 make('p',body,(account?'同步账号 · '+account:'当前仅保存在此浏览器。')+' · v1.1.1')
 make('p',body,'打开后，新收藏的标题、正文、来源和时间会以明文存入当前酒馆服务器。管理员和共用同一账号的人可能看到。不会上传整段聊天，也不会发送给模型。')
 make('p',body,'另一台设备请登录同一台酒馆的同一账号，也开启一次。打开书架自动取回新增篇目，「同步」会重新核对标题和全部正文。')
 if(account){
  make('small',body,status)
  make('p',body,'旧版本机书架独立保留。关闭同步后返回旧书架，不删除云端文件或本机缓存。')
  make('button',f,'复制旧收藏到云端',async()=>{
   const who=account
   if(busy)await busy
   await check(who)
   const data=await run(s=>s.getAll(),'')
   if(!data.length)return alert('本机旧书架为空')
   if(!confirm('将本机旧书架的 '+data.length+' 篇清理后复制到酒馆账号 '+who+'？旧书架可能包含其他账号的收藏，请核对后再继续。'))return
   const result=await merge(data,who)
   await sync();await shelf(false);alert(result+'\n'+status)
  })
  make('button',f,'关闭同步',async()=>{
   if(busy)await busy
   await switchAccount('');await shelf(false)
  })
 }else{
  make('button',f,'开启云同步',async e=>{
   e.currentTarget.disabled=true
   try{
    const who=await identity()
    await listing()
    if(!confirm('连接酒馆账号 '+who+' 的云端书架？之后新收藏会自动上传。旧收藏需另外选择复制。'))return
    await switchAccount(who);q=''
    await shelf()
    if((await run(s=>s.count(),''))>0)alert('旧收藏还在本机。需要迁移时，点「云同步 → 复制旧收藏到云端」。')
   }catch(err){alert('无法连接云端，未上传旧收藏。请保留本机数据。\n'+err.message)}
   finally{if(!account)settings()}
  })
 }
}
async function shelf(refresh=true){
 if(!await verifyDevice())return
 if(busy)await busy
 items=(await run(s=>s.getAll())).sort((a,b)=>b.time-a.time)
 const [h,body,f]=frame('拾页  /  番外书架')
 const note=make('aside',h,account?account+' · '+(refresh?'正在检查新增收藏…':status):'仅本机 · 可在「云同步」连接当前酒馆')
 const input=make('input',h);input.placeholder='搜索标题、角色、聊天名或正文';input.value=q
 function list(){
 q=input.value.trim();body.replaceChildren();body.scrollTop=0
 const key=q.toLowerCase(),rows=items.filter(b=>[b.title,b.source,b.text].some(x=>x.toLowerCase().includes(key)))
 make('small',body,rows.length+' 篇'+(account?' · 待上传 '+items.filter(b=>!b.cloud||b.pending).length+' 篇':''))
 for(const b of rows){
 const card=make('button',body,'',()=>read(b))
 make('strong',card,b.title)
 make('small',card,(account?(b.missing?'仅本机副本 · ':!b.cloud||b.pending?'待同步 · ':''):'')+b.source+' · '+new Date(b.time).toLocaleDateString()+' · '+b.text.length+' 字符')
 const i=Math.max(0,b.text.toLowerCase().indexOf(key)-24)
 highlight(make('div',card), (i?'…':'')+b.text.slice(i,i+90)+(i+90<b.text.length?'…':''))
 }
 if(!rows.length)make('p',body,items.length?'没有找到，换个词试试。':'在聊天消息旁点「收藏」。请核对正文并备份后再处理聊天原文。')
 }
 input.oninput=list;list()
 make('button',f,'云同步',settings)
 if(account)make('button',f,'同步',async()=>{
  note.textContent='正在核对云端全部收藏…'
  if(busy)await busy
  await sync(true);if(note.isConnected&&modal.open)await shelf(false)
 })
 make('button',f,'备份全部',async()=>download(JSON.stringify((await run(s=>s.getAll())).map(({id,title,source,text,time})=>({id,title,source,text,time}))),'拾页-'+Date.now()+'.json'))
 const file=make('input',f);file.type='file';file.accept='.json';file.hidden=true
 make('button',f,'导入备份',()=>file.click())
 file.onchange=async()=>{try{
 const data=JSON.parse(await file.files[0].text())
 if(account&&!confirm('导入后将同步至酒馆账号 '+account+'，继续吗？'))return
 if(busy)await busy
 const result=await merge(data,account);q='';await shelf();alert(result)
 }catch(e){alert('导入失败 '+e.message)}}
 if(account&&refresh){
  await sync()
  if(note.isConnected&&modal.open){
   note.textContent=account+' · '+status
   items=(await run(s=>s.getAll())).sort((a,b)=>b.time-a.time)
   list()
  }
 }
}
const open=make('button',d.body,'番外架',()=>{q='';return shelf()})
open.id='shiyebook';open.style.cssText='position:fixed;right:0;bottom:28%;z-index:2147483646;background:#305448;color:#fff5df;border:1px solid #c8b89b;border-radius:12px 0 0 12px;padding:9px 6px;font:14px system-ui;cursor:pointer;writing-mode:vertical-rl;letter-spacing:3px'
function attach(row){
 const bar=row.querySelector('.mes_buttons')||row.querySelector('.mes_block')
 if(!bar)return
 const old=bar.querySelector('.shiyesave')
 if(old?.onclick)return
 old?.remove()
 const btn=make('button',bar,'收藏',async()=>{
 const c=ctx();if(!c?.chat)return notify('酒馆尚未就绪，请稍后重试');const id=row.getAttribute('mesid'),msg=c.chat[id],raw=msg?.mes
 if(!raw?.trim()||row.querySelector('textarea.edit_textarea')||(typeof c.isGenerating==='function'?c.isGenerating():c.isGenerating))return notify('请等生成或编辑结束后再收藏')
 const text=clean(raw)
 if(!text)return notify('思考标签不完整或无正文，未收藏。请检查原消息。')
 const source=[msg.name,c.chatId].filter(Boolean).join(' · ')
 const book={id:uuid(),source,text,title:titleOf(text),time:Date.now()}
 let duplicate=false
 if(!await verifyDevice())return notify('设置或账号已变，未收藏，请核对后重试')
 await run(s=>{const r=s.getAll();r.onsuccess=()=>{duplicate=r.result.some(b=>b.text===text||clean(b.text)===text);if(!duplicate)s.add(book)}})
 notify(duplicate?'相同正文已在书架里':'已收藏 · '+text.length+' 字符'+(account?' · 正在同步':''))
 if(account){
  if(busy)await busy
  await sync()
  notify(status)
 }
 })
 btn.className='shiyesave';btn.style.cssText='cursor:pointer;background:transparent;color:inherit;border:1px solid currentColor;border-radius:7px;font:13px system-ui;padding:2px 5px;white-space:nowrap'
 bar.prepend(btn)
}
function scan(){d.querySelectorAll('#chat .mes[mesid]').forEach(attach)}
let pending=false
new MutationObserver(()=>{if(!pending){pending=true;requestAnimationFrame(()=>{pending=false;scan()})}}).observe(d.querySelector('#chat')||d.body,{childList:true,subtree:true})

function entrances(){
 for(const [selector,id] of [['#extensionsMenu','shiye-wand'],['#extensions_settings2, #extensions_settings','shiye-settings']]){
 const parent=d.querySelector(selector)
 if(!parent||d.getElementById(id))continue
 const item=make('div',parent,'',()=>open.click())
 item.id=id
 item.className=id==='shiye-wand'?'list-group-item flex-container flexGap5':'menu_button menu_button_icon'
 item.style.cssText='width:fit-content;cursor:pointer;align-items:center;gap:8px'
 make('i',item).className='fa-solid fa-book-open'
 make('span',item,'拾页 · 打开番外书架')
 parent.prepend(item)
 }
}
entrances()
const menuObserver=new MutationObserver(entrances)
menuObserver.observe(d.body,{childList:true,subtree:true})
scan();notify('拾页已开启')
})()

