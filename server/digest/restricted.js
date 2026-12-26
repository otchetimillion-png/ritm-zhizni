// Standalone deployment. Only uses rows.read. No profile or journal requests.
const push=require('web-push')
const {createHash}=require('node:crypto')
const pub=require('node:fs').readFileSync(__dirname+'/public.txt','utf8').trim()
const path='/tablesdb/6b2aeae4002dec3202db/tables/6b2d96a50010a96ed372/rows'
const hosts=new Set(['https://web.push.apple.com','https://fcm.googleapis.com','https://updates.push.services.mozilla.com','https://push.services.mozilla.com'])
function route(row){
 const rights=row.$permissions
 const owner=rights?.find(s=>s.startsWith('read('))?.match(/^read\("user:([a-zA-Z0-9._-]{1,36})"\)$/)?.[1]
 if(!owner||rights.length!==3||!['read','update','delete'].every(op=>rights.includes(op+'("user:'+owner+'")')))return
 if(row.$id!==createHash('sha256').update('digest_v2:'+owner).digest('hex').slice(0,36))return
 const {v,schedule,counts,delivery}=JSON.parse(row.payload)
 if(v!==2||!schedule||!Array.isArray(counts)||!delivery?.keys)return
 const {am,pm,zone}=schedule
 if(![am,pm].every(h=>typeof h==='string'&&/^(?:[01]\d|2[0-3])$/.test(h))||
    typeof zone!=='string'||!zone||zone.length>100)return
 const {endpoint,keys:{auth,p256dh}}=delivery
 if(typeof endpoint!=='string'||endpoint.length>4096||typeof auth!=='string'||typeof p256dh!=='string'||
    !/^[\w-]{22}(?:==)?$/.test(auth)||!/^[\w-]{87}=?$/.test(p256dh))return
 const url=new URL(endpoint)
 if(!hosts.has(url.origin)||url.username||url.password||url.hash)return
 let last=''
 for(const entry of counts){
  if(!Array.isArray(entry)||entry.length!==3)return
  const [day,left,done]=entry
  if(typeof day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(day)||day<=last||
    ![left,done].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=1000000))return
  last=day
 }
 return {am,pm,zone,counts,sub:{endpoint,keys:{auth,p256dh}}}
}
function select(r,now){
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:r.zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'}).formatToParts(now).map(x=>[x.type,x.value]))
 const morning=parts.hour===r.am
 if(!morning&&parts.hour!==r.pm)return {}
 const day=[parts.year,parts.month,parts.day].join('-')
 let left=0,done=0
 for(const [d,a,b] of r.counts){if(d<=day)left+=a;if(d===day)done+=b}
 if(!left&&!done)return {due:true}
 const body=morning?'Доброе утро! На сегодня осталось дел — '+left+'.':'Итоги дня. Выполнено '+done+' из '+(left+done)+'. Осталось — '+left+'.'
 return {due:true,msg:{body,tag:'ritm-'+day+(morning?'-am':'-pm')}}
}
module.exports=async({req,res,log})=>{
 const scheduled=req.headers['x-appwrite-trigger']==='schedule'
 const now=new Date()
 if(!scheduled)now.setUTCHours(now.getUTCHours()-1)
 const pair=()=>({digest_v2:0,profile:0})
 const stats={mode:scheduled?'schedule':'preview',schedules:pair(),acceptedSchedules:pair(),sources:pair(),ready:pair(),accepted:pair(),errors:pair(),skipped:0,sent:0,failed:0,aborted:0}
 try{
  const env=process.env,seen=new Set()
  const headers={'X-Appwrite-Project':env.APPWRITE_FUNCTION_PROJECT_ID,'X-Appwrite-Key':req.headers['x-appwrite-key']}
  if(scheduled)push.setVapidDetails('https://otchetimillion-png.github.io/ritm-zhizni/',pub,env.VAPID_KEY)
  let cursor
  do{
   const url=new URL(env.APPWRITE_FUNCTION_API_ENDPOINT+path)
   const queries=[{method:'limit',values:[25]},{method:'orderAsc',attribute:'$id'}]
   if(cursor)queries.push({method:'cursorAfter',values:[cursor]})
   queries.forEach((q,i)=>url.searchParams.append('queries['+i+']',JSON.stringify(q)))
   const response=await fetch(url,{headers,redirect:'error',signal:AbortSignal.timeout(5000)})
   if(!response.ok)throw Error('unavailable')
   const {rows}=await response.json()
   await Promise.all(rows.map(async row=>{
    try{
     const r=route(row)
     if(!r){stats.skipped++;return}
     const {due,msg}=select(r,now)
     stats.schedules.digest_v2++
     if(due)stats.sources.digest_v2++
     if(!msg||seen.has(r.sub.endpoint))return
     seen.add(r.sub.endpoint)
     stats.ready.digest_v2++
     if(!scheduled)return
     await push.sendNotification(r.sub,JSON.stringify(msg),{TTL:1800,timeout:6000,topic:msg.tag})
     stats.sent++;stats.acceptedSchedules.digest_v2++;stats.accepted.digest_v2++
    }catch{stats.failed++;stats.errors.digest_v2++}
   }))
   const next=rows.length===25?rows.at(-1).$id:null
   if(next&&next===cursor)throw Error('cursor')
   cursor=next
  }while(cursor)
 }catch{stats.aborted=1}
 try{log('ritm-stats '+JSON.stringify(stats))}catch{}
 return res.json(stats,stats.aborted?500:200,{'cache-control':'no-store'})
}
module.exports.route=route
module.exports.select=select
