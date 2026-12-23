// Each account has its own offline journal. Deleted IDs participate in merges.
const journal=(()=>{
 const active='ritm.active',prefix='ritm.user.'
 let uid='',rows=[],status='',timer,running=false,revision=0
 const storage=()=>uid?prefix+uid:'ritm1'
 const label=s=>{
  status=s
  document.querySelector('#localStatus').textContent=s
  const hint=document.querySelector('#syncHint')
  if(hint)hint.textContent=s
 }
 const id=()=>crypto.randomUUID()
 const value=n=>JSON.stringify([n.d,n.b])
 function merge(...sets){
  const map=new Map()
  for(const n of sets.flat()){
   const prev=map.get(n.id)
   if(!prev||prev.ts<n.ts||(prev.ts===n.ts&&JSON.stringify(n)>JSON.stringify(prev)))map.set(n.id,n)
  }
  return [...map.values()].sort((a,b)=>b.created-a.created||a.id.localeCompare(b.id))
 }
 function draw(){
  notes=structuredClone(rows.filter(n=>!n.deleted))
  render()
 }
 function switchTo(next){
  if(next===uid)return
  const data=JSON.parse(localStorage.getItem(next?prefix+next:'ritm1')||'[]')
  if(next)localStorage.setItem(active,next)
  else localStorage.removeItem(active)
  editor.close();uid=next;revision++
  if(uid){rows=data;label('');draw()}
  else{rows=[];notes=data;label('');render()}
 }
 function saveLocal(){
  if(!uid){localStorage.ritm1=JSON.stringify(notes);return}
  const before=new Map(rows.map(n=>[n.id,n]))
  const now=Date.now()
  for(const n of notes){
   if(!n.id){n.id=id();n.created=now}
   const old=before.get(n.id)
   if(!old||value(n)!==value(old))n.ts=Math.max(now,(old?.ts||0)+1)
   before.delete(n.id)
  }
  const removed=[...before.values()].map(n=>n.deleted?n:{id:n.id,created:n.created,deleted:true,ts:Math.max(now,n.ts+1)})
  rows=merge(structuredClone(notes),removed,JSON.parse(localStorage.getItem(storage())||'[]'))
  revision++
  localStorage.setItem(storage(),JSON.stringify(rows))
  label('')
  queue()
 }
 async function pack(data){
  const stream=new Blob([JSON.stringify(data)]).stream().pipeThrough(new CompressionStream('gzip'))
  const bytes=new Uint8Array(await new Response(stream).arrayBuffer())
  if(bytes.length>48000)throw Error('limit')
  return btoa(String.fromCharCode(...bytes))
 }
 async function unpack(s){
  if(!s)return []
  const bytes=Uint8Array.from(atob(s),x=>x.charCodeAt(0))
  const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
  const data=JSON.parse(await new Response(stream).text())
  if(!Array.isArray(data)||data.some(n=>typeof n.id!=='string'||!Number.isFinite(n.ts)))throw Error('format')
  entries(data.filter(n=>!n.deleted))
  return data
 }
 let api,account=''
 function queue(){clearTimeout(timer);timer=setTimeout(sync,550)}
 async function sync(){
  if(!uid||uid!==account||running||editor.open)return
  if(!navigator.onLine)return label('')

  const owner=uid,version=revision
  const stale=()=>owner!==uid||owner!==account||version!==revision||editor.open
  running=true
  try{
   const me=await api.get()
   if(stale())return
   if(me.$id!==owner)throw Error('session')
   const remote=await unpack(me.prefs.ritm_v1)
   if(stale())return
   const combined=merge(rows,remote,JSON.parse(localStorage.getItem(storage())||'[]'))
   const json=JSON.stringify(combined)
   if(json!==JSON.stringify(rows)){
    localStorage.setItem(storage(),json);rows=combined;draw()
   }
   if(json!==JSON.stringify(remote)){
    const prefs={...me.prefs,ritm_v1:await pack(combined)}
    if(stale())return
    if(new Blob([JSON.stringify(prefs)]).size>64000)throw Error('limit')
    const latest=await api.get()
    if(stale())return
    if(latest.$id!==owner)throw Error('session')
    if(JSON.stringify(latest.prefs)!==JSON.stringify(me.prefs)){queue();return}
    const result=await api.updatePrefs({prefs})
    if(result.$id!==owner||result.prefs.ritm_v1!==prefs.ritm_v1)throw Error('write')
    if(stale())return
    const check=await api.get()
    if(check.$id!==owner||check.prefs.ritm_v1!==prefs.ritm_v1){queue();return}
   }
   if(!stale())label('')
  }catch(e){
   if(!stale())label(e.message==='limit'?'Облако заполнено · Сохрани копию записей':e.code===401||e.message==='session'?'Войди заново для синхронизации':'Нет синхронизации · Записи на устройстве')
  }finally{running=false;if(version!==revision)queue()}
 }
 function connect(client,user){
  api=client;account=user?.$id||''
  if(uid!==account)switchTo(account)
  if(uid)sync()
 }
 function importGuest(){
  if(!uid||uid!==account)return
  const guest=JSON.parse(localStorage.ritm1||'[]')
  if(!guest.length)return
  if(!confirm('Перенести записи с этого устройства в текущий аккаунт Appwrite во Франкфурте? После переноса они исчезнут из гостевого режима.'))return
  try{
   const existing=entries(notes).map(value)
   const add=entries(guest).filter(n=>{
    const i=existing.indexOf(value(n))
    if(i===-1)return true
    existing.splice(i,1)
    return false
   })
   notes.unshift(...add);saveLocal()
   localStorage.removeItem('ritm1');render()
  }catch{alert('Не удалось завершить перенос. Сохрани резервную копию.')}
 }
 function paint(){
  const move=document.querySelector('#moveGuest')
  if(move)move.hidden=!uid||uid!==account||!localStorage.ritm1||localStorage.ritm1==='[]'
  const hint=document.querySelector('#syncHint')
  if(hint)hint.textContent=uid?status:'Без входа записи остаются только на устройстве. После входа их можно перенести в аккаунт Appwrite.'
 }
 try{switchTo(localStorage.getItem(active)||'')}catch{warning='Не удалось открыть локальную копию';render()}
 window.addEventListener('online',()=>account?sync():window.retryAccount?.())
 window.addEventListener('offline',()=>{if(uid)label('')})
 window.addEventListener('storage',e=>{if(e.key===active&&e.newValue!==uid)location.reload()})
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)sync()})
 editor.addEventListener('close',queue)
 setInterval(()=>{if(!document.hidden)sync()},30000)
 async function setDigest(cfg){
  for(let i=0;running&&i<100;i++)await new Promise(r=>setTimeout(r,100))
  if(running||!uid||account!==uid)throw Error("busy")
  running=true
  try{
   const me=await api.get()
   if(me.$id!==uid)throw Error("session")
   const prefs={...me.prefs}
   if(cfg)prefs.ritm_digest=cfg
   else delete prefs.ritm_digest
   if(new Blob([JSON.stringify(prefs)]).size>64000)throw Error("limit")
   const latest=await api.get()
   if(latest.$id!==uid||JSON.stringify(latest.prefs)!==JSON.stringify(me.prefs))throw Error("retry")
   return await api.updatePrefs({prefs})
  }finally{running=false;queue()}
 }
 return {setDigest,saveLocal,connect,sync,paint,importGuest}
})()
