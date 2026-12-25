const push=require('web-push')
const {gunzipSync}=require('node:zlib')
const pub=require('fs').readFileSync(__dirname+'/public.txt','utf8').trim()
const {createHash}=require('node:crypto')
const hash=value=>createHash('sha256').update(value).digest('hex')
function parseSnapshot(user,row){
 const id=user.$id,p=user.prefs,c=p.ritm_digest
 const rights=['read','update','delete'].map(op=>op+'("user:'+id+'")')
 if(row.$id!==hash('digest_v2:'+id).slice(0,36)||row.$permissions?.length!==3||
    !rights.every(r=>row.$permissions.includes(r)))return
 const item=JSON.parse(row.payload)
 if(item.v!==2||!Array.isArray(item.counts)||item.stamp!==hash(JSON.stringify([id,p.ritm_v1,c.device,c.zone,c.am,c.pm,c.sub.endpoint,c.consent||''])))return
 if((p.ritm_secure||p.ritm_v1.startsWith('E1.'))&&(!c.consent||!p.ritm_v1.startsWith('E1.')||c.revision!==p.ritm_v1.split('.')[1]))return
 let previous=''
 for(const entry of item.counts){
  if(!Array.isArray(entry)||entry.length!==3)return
  const [day,left,done]=entry
  if(typeof day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(day)||day<=previous||
   ![left,done].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=1000000))return
  previous=day
 }
 return item.counts
}
async function selectSummary(user,now,endpoint,headers,request=fetch){
 const p=user.prefs,c=p?.ritm_digest
 if(!user.status||!c||!p.ritm_v1)return {}
 const hour=new Intl.DateTimeFormat('en-GB',{timeZone:c.zone,hour:'2-digit',hourCycle:'h23'}).format(now)
 if(c.am!==hour&&c.pm!==hour)return {}
 const url=endpoint+'/tablesdb/6b2aeae4002dec3202db/tables/6b2d96a50010a96ed372/rows/'+hash('digest_v2:'+user.$id).slice(0,36)
 let counts
 try{
  const response=await request(url,{headers,redirect:'error',signal:AbortSignal.timeout(3500)})
  if(response.ok)counts=parseSnapshot(user,await response.json())
 }catch{}
 // Choose one source before the single Web Push call. An empty snapshot is valid.
 return {msg:summary(p,now,counts),source:counts?'digest_v2':'profile'}
}
function summary(p,now,counts){
 const cfg=p.ritm_digest
 if(!cfg||!p.ritm_v1)return
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:cfg.zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(now).map(x=>[x.type,x.value]))
 const day=[parts.year,parts.month,parts.day].join('-')
 const time=parts.hour
 const morning=cfg.am===time
 if(!morning&&cfg.pm!==time)return
 let done=0,left=0
 if(counts||p.ritm_secure||p.ritm_v1.startsWith('E1.')){
  // The nonce changes with each encrypted revision. Ignore stale counters.
  if(!counts&&(!p.ritm_v1.startsWith('E1.')||!cfg.revision||cfg.revision!==p.ritm_v1.split('.')[1]||!Array.isArray(cfg.counts)))return
  for(const [date,pending,completed] of counts||cfg.counts){
   if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||![pending,completed].every(x=>Number.isSafeInteger(x)&&x>=0))return
   if(date<=day)left+=pending
   if(date===day)done+=completed
  }
 }else{
  const rows=JSON.parse(gunzipSync(Buffer.from(p.ritm_v1,'base64'),{maxOutputLength:4000000}))
  for(const n of rows)if(!n.deleted)for(const x of n.b){
   if(x.done){if((x.at||n.d)===day)done++}
   else if(n.d<=day)left++
  }
 }
 if(!left&&!done)return
 const body=morning?'Доброе утро! На сегодня осталось дел — '+left+'.':'Итоги дня. Выполнено '+done+' из '+(done+left)+'. Осталось — '+left+'.'
 return {body,tag:'ritm-'+day+(morning?'-am':'-pm')}
}
module.exports=async({req,res,log})=>{
 // Only the Appwrite scheduler sends pushes. A console run checks the
 // previous hourly window against current data without contacting Web Push.
 const scheduled=req.headers['x-appwrite-trigger']==='schedule'
 const now=new Date()
 if(!scheduled)now.setUTCHours(now.getUTCHours()-1)
 const pair=()=>({digest_v2:0,profile:0})
 const stats={mode:scheduled?'schedule':'preview',sources:pair(),ready:pair(),accepted:pair(),errors:pair(),sent:0,failed:0,aborted:0}
 function finish(status){
  // Fixed schema only. No raw requests, subscription data or exceptions.
  try{log('ritm-stats '+JSON.stringify(stats))}catch{}
  return res.json(stats,status,{'cache-control':'no-store'})
 }
 try{
  const env=process.env
  const headers={'X-Appwrite-Project':env.APPWRITE_FUNCTION_PROJECT_ID,'X-Appwrite-Key':req.headers['x-appwrite-key']}
  if(scheduled)push.setVapidDetails('https://otchetimillion-png.github.io/ritm-zhizni/',pub,env.VAPID_KEY)
  let cursor
  do{
   const url=new URL(env.APPWRITE_FUNCTION_API_ENDPOINT+'/users')
   if(cursor)url.searchParams.append('queries[]',JSON.stringify({method:'cursorAfter',values:[cursor]}))
   const r=await fetch(url,{headers})
   if(!r.ok)throw Error('users')
   const {users}=await r.json()
   await Promise.all(users.map(async u=>{
    if(!u.status||!u.prefs?.ritm_digest)return
    let source
    try{
     const result=await selectSummary(u,now,env.APPWRITE_FUNCTION_API_ENDPOINT,headers)
     source=result.source
     const msg=result.msg
     if(source)stats.sources[source]++
     if(!msg)return
     const sub=u.prefs.ritm_digest.sub
     const endpoint=new URL(sub.endpoint)
     if(!['https://web.push.apple.com','https://fcm.googleapis.com','https://updates.push.services.mozilla.com','https://push.services.mozilla.com'].includes(endpoint.origin)||endpoint.username||endpoint.password)throw Error('subscription')
     stats.ready[source]++
     if(!scheduled)return
     await push.sendNotification(sub,JSON.stringify(msg),{TTL:1800,timeout:6000,topic:msg.tag})
     stats.accepted[source]++
     stats.sent++
    }catch{
     stats.failed++
     if(source)stats.errors[source]++
    }
   }))
   cursor=users.length===25?users.at(-1).$id:null
  }while(cursor)
 }catch{
  stats.aborted=1
  return finish(500)
 }
 return finish(200)
}
module.exports.summary=summary
module.exports.selectSummary=selectSummary
