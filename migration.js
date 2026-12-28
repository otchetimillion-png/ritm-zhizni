// Private migration receipt. Never send record IDs, hashes of notes or push details.
const migrationAudit=(()=>{
 const root='/tablesdb/6b2aeae4002dec3202db/tables/'
 const receipt=root+'6b2d8f0700111527574c/rows/'
 const digest=root+'6b2d96a50010a96ed372/rows/'
 const json=JSON.stringify
 async function hash(s){
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))
  return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('')
 }
 function compare(old,rows){
  const count=a=>a.filter(n=>!n.deleted).length
  const sorted=a=>[...a].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0)
  const same=json(sorted(old))===json(sorted(rows))
  return {old:count(old),current:count(rows),records:same?'match':'different'}
 }
 async function run({api,owner,key,decode,authorized,guard,synced}){
  const c=api.client
  const call=async(method,path,body={})=>{
   guard()
   const r=await c.call(method,new URL(c.config.endpoint+path),
    {'X-Appwrite-Project':c.config.project,accept:'application/json','content-type':'application/json'},body)
   guard()
   return r
  }
  function check(row,id,ops){
   if(row?.$id!==id||row.$permissions?.length!==ops.length||
      !ops.every(op=>row.$permissions.includes(op+'("user:'+owner+'")')))throw Error('owner')
  }
  const id=(await hash('migration_v2:'+owner)).slice(0,36)
  const row=await call('get',receipt+id)
  check(row,id,['read','update'])
  // Appwrite may omit an optional attribute until its first update.
  const profile=async()=>{
   guard()
   const me=await api.get()
   guard()
   if(me.$id!==owner)throw Error('session')
   return me.prefs
  }
  const p=await profile(), cfg=p.ritm_digest
  let records={old:null,current:null,records:'unknown'}
  try{
   const old=await decode(p.ritm_v1,key)
   guard()
   records.old=old.filter(n=>!n.deleted).length
   const k=key||(p.ritm_bridge&&vault.read(p.ritm_bridge))
   const rows=!(await journalTable.hasRows(api))?[]:
    k?await journalTable.recoverVerified(api,owner,k,guard):null
   if(rows)records=compare(old,rows)
  }catch{guard()}
  async function notifications(){
   const rid=(await hash('digest_v2:'+owner)).slice(0,36)
   let r
   try{r=await call('get',digest+rid)}
   catch(e){
    if(e.code===404&&['row_not_found','document_not_found'].includes(e.type))return cfg?'missing':'off'
    throw e
   }
   check(r,rid,['read','update','delete'])
   if(!cfg)return 'extra'
   if(key&&!authorized(cfg))return 'consent'
   const item=JSON.parse(r.payload),d=item.delivery,s=cfg.sub
   const stamp=await hash(json([owner,p.ritm_v1,cfg.device,cfg.zone,cfg.am,cfg.pm,s.endpoint,cfg.consent||'']))
   if(item.v!==2||item.stamp!==stamp||!cfg.zone||![cfg.am,cfg.pm].every(v=>/^(?:[01]\d|2[0-3])$/.test(v))||
      !['zone','am','pm'].every(k=>item.schedule?.[k]===cfg[k])||
      !s.endpoint||d?.endpoint!==s.endpoint||!['auth','p256dh'].every(k=>s.keys?.[k]&&s.keys[k]===d.keys?.[k]))return 'different'
   return 'match'
  }
  let push='unknown'
  try{push=await notifications()}catch{guard()}
  if(json(await profile())!==json(p))return false
  let prior
  try{prior=JSON.parse(row.audit)}catch{}
  const at=new Date().toISOString()
  const previous=typeof prior?.synced==='string'&&new Date(prior.synced).toJSON()===prior.synced&&prior.synced<=at?prior.synced:null
  const audit=json({v:1,...records,push,at,synced:synced&&records.records==='match'?at:previous})
  const saved=await call('patch',receipt+id,{data:{audit}})
  check(saved,id,['read','update'])
  return saved.audit===audit
 }
 return {run,compare}
})()
