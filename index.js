(()=>{
const d=document, ctx=()=>window.SillyTavern?.getContext()
if(d.querySelector('#shiyebook')){d.querySelector('#shiyebook').click();return}
const make=(tag,parent,label,fn)=>{
 const el=d.createElement(tag);if(label)el.textContent=label
 if(fn)el.onclick=async e=>{e.preventDefault();e.stopPropagation();try{await fn(e)}catch(err){alert('操作失败，请保留原文。'+err.message)}}
 parent.append(el);return el
}
const db=new Promise((ok,no)=>{
 const r=indexedDB.open('shiyebook-v1',1)
 r.onupgradeneeded=()=>r.result.createObjectStore('books',{keyPath:'id'})
 r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)
})
async function run(fn){
 const base=await db
 return new Promise((ok,no)=>{
 const t=base.transaction('books','readwrite'),s=t.objectStore('books')
 t.onabort=()=>no(t.error||Error('未写入'))
 try{const r=fn(s);t.oncomplete=()=>ok(r?.result)}catch(e){t.abort();no(e)}
 })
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
 make('button',f,'改标题',async()=>{const title=prompt('番外标题',b.title)?.trim();if(title){await run(s=>s.put({...b,title}));read({...b,title})}})
 make('button',f,'下载 TXT',()=>download(b.text,b.title.replace(/[\\/:*?"<>|]/g,'_').slice(0,60)+'.txt'))
 make('button',f,'移出书架',async()=>{if(confirm('永久删除书架里的《'+b.title+'》？')){await run(s=>s.delete(b.id));await shelf()}})
}
async function shelf(){
 items=(await run(s=>s.getAll())).sort((a,b)=>b.time-a.time)
 const [h,body,f]=frame('拾页  /  番外书架')
 const input=make('input',h);input.placeholder='搜索标题、角色、聊天名或正文';input.value=q
 function list(){
 q=input.value.trim();body.replaceChildren();body.scrollTop=0
 const key=q.toLowerCase(),rows=items.filter(b=>[b.title,b.source,b.text].some(x=>x.toLowerCase().includes(key)))
 make('small',body,rows.length+' 篇 · 仅存于当前浏览器和站点，请定期备份')
 for(const b of rows){
 const card=make('button',body,'',()=>read(b))
 make('strong',card,b.title)
 make('small',card,b.source+' · '+new Date(b.time).toLocaleDateString()+' · '+b.text.length+' 字符')
 const i=Math.max(0,b.text.toLowerCase().indexOf(key)-24)
 highlight(make('div',card), (i?'…':'')+b.text.slice(i,i+90)+(i+90<b.text.length?'…':''))
 }
 if(!rows.length)make('p',body,items.length?'没有找到，换个词试试。':'在聊天消息旁点「收藏」，等提示已收藏后就能删除原消息了。')
 }
 input.oninput=list;list()
 make('button',f,'备份全部',async()=>download(JSON.stringify(await run(s=>s.getAll())),'拾页-'+Date.now()+'.json'))
 const file=make('input',f);file.type='file';file.accept='.json';file.hidden=true
 make('button',f,'导入备份',()=>file.click())
 file.onchange=async()=>{try{
 const data=JSON.parse(await file.files[0].text())
 if(!Array.isArray(data)||!data.every(b=>b&&['title','source','text'].every(k=>typeof b[k]==='string')&&Number.isFinite(b.time)))throw Error('文件格式不符')
 const seen=new Set((await run(s=>s.getAll())).map(b=>b.text))
 const add=data.filter(b=>!seen.has(b.text)&&seen.add(b.text))
 await run(s=>{for(const b of add)s.add({...b,id:crypto.randomUUID()})});q='';await shelf();alert('新增 '+add.length+' 篇，已跳过相同正文')
 }catch(e){alert('导入失败 '+e.message)}}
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
 const c=ctx();if(!c?.chat)return notify('酒馆尚未就绪，请稍后重试');const id=row.getAttribute('mesid'),msg=c.chat[id],text=msg?.mes
 if(!text?.trim()||row.querySelector('textarea.edit_textarea')||(typeof c.isGenerating==='function'?c.isGenerating():c.isGenerating))return notify('请等生成或编辑结束后再收藏')
 const source=[msg.name,c.chatId].filter(Boolean).join(' · ')
 const book={id:crypto.randomUUID(),source,text,title:text.trim().split('\n')[0].slice(0,32),time:Date.now()}
 let duplicate=false
 await run(s=>{const r=s.getAll();r.onsuccess=()=>{duplicate=r.result.some(b=>b.text===text);if(!duplicate)s.add(book)}})
 notify(duplicate?'相同正文已在书架里':'已收藏 · '+text.length+' 字符')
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

