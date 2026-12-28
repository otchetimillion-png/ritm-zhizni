// Fixed categories only. No raw exceptions, URLs, identifiers or message bodies.
;(()=>{
 const codes=new Set(['save','quota','backup','sync','cloud','auth','push','digest','runtime','asset','worker','erase','audit','stall'])
 const day=()=>Math.floor(Date.now()/86400000)
 const route='/tablesdb/6b2aeae4002dec3202db/tables/6b2d8f0700111527574c/rows/'
 let session=null,timer,initial=true
 const early=new Set()
 function schedule(delay=2500){
  if(!session||session.busy||timer||!navigator.onLine)return
  timer=setTimeout(()=>{timer=null;flush()},delay)
 }
 function note(code){
  if(!codes.has(code))return
  if(!session){
   if(navigator.onLine&&(code==='auth'||(initial&&['asset','worker','runtime'].includes(code))))early.add(code)
   return
  }
  if(session.pending[code]===day()||session.sent[code]===day())return
  session.pending[code]=day()
  schedule()
 }
 function connect(api,owner){
  if(owner&&session?.owner===owner)return
  clearTimeout(timer);timer=null
  if(session)early.clear()
  initial=false
  session=null
  if(!owner||!api?.client||!window.crypto?.subtle)return
  session={owner,client:api.client,pending:{seen:day()},sent:{},delay:30000}
  for(const code of early)note(code)
  early.clear()
  schedule()
 }
 function clean(raw){
  const events={}
  try{
   const data=JSON.parse(raw)
   if(data.v===1)for(const k of [...codes,'seen']){
    const d=data[k]
    if(Number.isInteger(d)&&d<=day()&&d>day()-7)events[k]=d
   }
  }catch{}
  return events
 }
 async function flush(){
  const s=session
  if(!s||s.busy||!navigator.onLine)return
  s.busy=true
  let delay=2500
  try{
   const {client,owner}=s
   const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('migration_v2:'+owner))
   const id=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('').slice(0,36)
   async function call(method,body){
    if(s!==session||localStorage.getItem('ritm.active')!==owner||!navigator.onLine)throw Error()
    const result=await client.call(method,new URL(client.config.endpoint+route+id),
     {'X-Appwrite-Project':client.config.project,accept:'application/json','content-type':'application/json'},body)
    if(s!==session||result?.$id!==id||result.$permissions?.length!==2||
       !['read','update'].every(op=>result.$permissions.includes(op+'("user:'+owner+'")')))throw Error()
    return result
   }
   const row=await call('get',{})
   s.pending.seen=day()
   const old=clean(row.health),batch=clean(JSON.stringify({v:1,...s.pending}))
   const next={...old}
   for(const [k,d] of Object.entries(batch))next[k]=Math.max(d,old[k]||0)
   if(Object.keys(batch).some(k=>next[k]!==old[k])){
    const health=JSON.stringify({v:1,...next})
    if((await call('patch',{data:{health}})).health!==health)throw Error()
   }
   s.sent=next
   for(const [k,d] of Object.entries(s.pending))if(d<=next[k]||d<=day()-7)delete s.pending[k]
   s.delay=30000
  }catch{
   // No recursive reporting when telemetry itself is unavailable.
   delay=s.delay;s.delay=Math.min(delay*2,900000)
  }finally{
   s.busy=false
   if(s===session&&Object.keys(s.pending).length)schedule(delay)
  }
 }
 window.ritmHealth={note,connect}
 window.addEventListener('online',()=>schedule())
 window.addEventListener('error',e=>{
  if(e.target===window)note('runtime')
  else if(e.target?.tagName==='SCRIPT'&&navigator.onLine)note('asset')
 },true)
 window.addEventListener('unhandledrejection',()=>note('runtime'))
 let last=performance.now()
 document.addEventListener('visibilitychange',()=>{last=performance.now()})
 setInterval(()=>{
  const now=performance.now()
  if(document.visibilityState==='visible'&&now-last>15000&&now-last<60000)note('stall')
  last=now
  if(session&&session.sent.seen!==day()&&!session.pending.seen){session.pending.seen=day();schedule()}
 },5000)
})()
