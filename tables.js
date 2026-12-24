// Only authenticated rows from the current owner and generation can participate in reconciliation.
const journalTable=(()=>{
 const path='/tablesdb/6b2aeae4002dec3202db/tables/6b2bfb5b00023ef2c3d8/rows'
 const json=JSON.stringify
 async function digest(bytes){
  const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))
  return Array.from(hash,v=>v.toString(16).padStart(2,'0')).join('')
 }
 function validate(n){
  if(typeof n?.id!=='string'||!n.id||!Number.isFinite(n.ts)||!Number.isFinite(n.created))throw Error('format')
  if(n.deleted!==true)entries([n])
  if(n.clocks!==undefined&&(!Array.isArray(n.clocks)||n.clocks.length!==3||!n.clocks.every(Number.isFinite)))throw Error('format')
 }
 async function snapshot(api,owner,records,key,guard){
  if(!owner||!key||key.length!==32)throw Error('session')
  const rights=['read','update','delete'].map(op=>op+'("user:'+owner+'")')
  const client=api.client
  const headers={'X-Appwrite-Project':client.config.project,'content-type':'application/json',accept:'application/json'}
  // A new key uses a separate generation. Delayed requests cannot overwrite it.
  const scope=(await digest(key)).slice(0,16)
  const context=id=>'journal-v2:'+owner+':'+id
  const rowId=async n=>(await digest(new TextEncoder().encode(json(['journal-v2',owner,scope,n.id])))).slice(0,36)
  // Non-hex ID cannot collide with a journal row. The reserved envelope
  // looks like a different generation to version 39 clients.
  const manifestId='manifest.'+(await digest(new TextEncoder().encode(owner))).slice(0,27)
  const manifestContext='journal-manifest:'+owner+':'+scope
  const prefix='V2.0000000000000000.'
  function readManifest(payload){
   if(!payload?.startsWith(prefix))throw Error('incomplete')
   return vault.open(key,manifestContext,payload.slice(prefix.length))
  }
  function sealManifest(value){return prefix+vault.seal(key,manifestContext,value)}
  const expected=new Map()
  for(const n of records){
   validate(n)
   const id=await rowId(n)
   if(expected.has(id))throw Error('format')
   expected.set(id,n)
  }
  const txPath='/tablesdb/transactions'
  function transaction(method,body,id=''){
   const suffix=id?'/'+encodeURIComponent(id):''
   return client.call(method,new URL(client.config.endpoint+txPath+suffix),{...headers},body)
  }
  async function request(method,body,suffix=''){
   guard()
   const result=await client.call(method,new URL(client.config.endpoint+path+suffix),{...headers},body)
   guard()
   return result
  }
  async function read(){
   const versions=new Map()
   const size=50
   let cursor
   for(;;){
    const queries=[json({method:'limit',values:[size]}),json({method:'orderAsc',attribute:'$id'})]
    if(cursor)queries.push(json({method:'cursorAfter',values:[cursor]}))
    const page=await request('get',{queries})
    if(!Array.isArray(page.rows)||page.rows.length>size)throw Error('page')
    for(const row of page.rows){
     const id=row.$id
     if(!Array.isArray(row.$permissions)||row.$permissions.length!==rights.length||
        !rights.every(r=>row.$permissions.includes(r)))throw Error('permissions')
     if(typeof id!=='string'||!id||(cursor&&id<=cursor))throw Error('page')
     cursor=id
     if(typeof row.payload!=='string'||!/^V2\.[0-9a-f]{16}\.E1\./.test(row.payload))throw Error('format')
     if(id===manifestId){
      versions.manifest=row.payload
      continue
     }
     if(!row.payload.startsWith('V2.'+scope+'.')){
      if(expected.has(id))throw Error('mismatch')
      continue
     }
     const n=JSON.parse(vault.open(key,context(id),row.payload.slice(20)))
     validate(n)
     if(id!==await rowId(n))throw Error('mismatch')
     versions.set(id,n)
    }
    if(page.rows.length<size)break
   }
   guard()
   return versions
  }
  return {expected,read,request,scope,context,rights,transaction,manifestId,readManifest,sealManifest}
 }
 // No write or repair here. Return only rows read from this generation, in source order.
 async function readVerified(api,owner,records,key,guard){
  const {expected,read}=await snapshot(api,owner,records,key,guard)
  const versions=await read()
  if(versions.size!==expected.size)throw Error('count')
  return Array.from(expected,([id,source])=>{
   const row=versions.get(id)
   if(!row||json(row)!==json(source))throw Error('mismatch')
   return row
  })
 }
 async function seed(api,owner,records,key,guard,merge,limit=Infinity,atomic=false,protect=false,previousScope=null,backup=[]){
  const {expected,read:fetchRows,request,scope,context,rights,transaction,manifestId,readManifest,sealManifest}=await snapshot(api,owner,records,key,guard)
  // A stale profile write may omit rows already committed by a closed device.
  // Never patch over them. Hand back the union for a new guarded profile sync.
  function conflict(versions){
   const union=merge(records,[...versions.values()])
   return json(union)===json(records)?null:union
  }
  const existing=await fetchRows()
  const requireManifest=protect&&previousScope===scope
  if(requireManifest&&!existing.manifest)throw Error('incomplete')
  const initial=conflict(existing)
  if(initial)return {reconcile:initial}
  const batch=[]
  let more=false,created=0
  for(const [id,n] of expected){
   const old=existing.get(id)
   if(old&&json(old)===json(n))continue
   if(old&&old.ts===n.ts&&json(old.clocks)===json(n.clocks))throw Error('mismatch')
   if(batch.length>=limit){more=true;break}
   batch.push({id,n,old})
  }
  if(protect&&!atomic)throw Error('transaction')
  const target=protect?await checkpoint(records):null
  const manifest=protect&&more?json({...JSON.parse(target),partial:true}):target
  let prior
  if(protect&&existing.manifest){
   // A previous generation cannot be opened after key rotation.
   try{prior=readManifest(existing.manifest)}catch(err){if(requireManifest)throw err}
   // Do not certify a truncated table just because new edits mask the count.
   if(prior&&prior!==target){
    const meta=JSON.parse(prior)
    if(meta.count>records.length)throw Error('incomplete')
    if(!meta.partial&&prior!==await checkpoint([...existing.values()])&&
       prior!==await checkpoint(backup))throw Error('incomplete')
   }
  }
  const updateManifest=protect&&(batch.length>0||prior!==manifest)
  const written=batch.length+Number(updateManifest)
  async function stage(transactionId){
   for(const {id,n,old} of batch){
    const data={payload:'V2.'+scope+'.'+vault.seal(key,context(id),json(n))}
    const body={data,permissions:rights}
    if(transactionId)body.transactionId=transactionId
    if(old)await request('patch',body,'/'+id)
    else{
     try{await request('post',{...body,rowId:id});created++}
     catch(e){if(transactionId||e.code!==409)throw e}
    }
   }
   if(updateManifest){
    const body={data:{payload:sealManifest(manifest)},permissions:rights,transactionId}
    if(existing.manifest)await request('patch',body,'/'+manifestId)
    else await request('post',{...body,rowId:manifestId})
   }
  }
  if(atomic&&written){
   guard()
   const tx=await transaction('post',{ttl:60})
   if(typeof tx?.$id!=='string'||!tx.$id||tx.status!=='pending')throw Error('transaction')
   let committed=false
   try{
    guard()
    await stage(tx.$id)
    // Read outside the transaction after staging. Catch edits made between
    // the initial read and staging, before Appwrite's commit conflict check.
    const current=await fetchRows()
    if(protect&&current.manifest!==existing.manifest)throw Error('conflict')
    for(const {id,old} of batch){
     if(json(current.get(id))!==json(old))throw Error('conflict')
    }
    guard()
    const result=await transaction('patch',{commit:true},tx.$id)
    if(result?.$id!==tx.$id||result.status!=='committed')throw Error('transaction')
    committed=true
    guard()
   }finally{
    // A lost commit response is ambiguous. Never retry as an unconditional PATCH.
    if(!committed){
     try{await transaction('patch',{rollback:true},tx.$id)}catch{}
    }
   }
  }else if(written)await stage()
  if(more)return {more:true}
  const verified=written?await fetchRows():existing
  if(protect&&readManifest(verified.manifest)!==manifest)throw Error('incomplete')
  const concurrent=written&&conflict(verified)
  if(concurrent)return {reconcile:concurrent}
  for(const [id,n] of expected)if(json(verified.get(id))!==json(n))throw Error('incomplete')
  guard()
  return {created,verified:records.length,scope}
 }
 async function checkpoint(records){
  const ordered=[...records].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0)
  return json({version:1,count:ordered.length,hash:await digest(new TextEncoder().encode(json(ordered)))})
 }
 async function recoverVerified(api,owner,key,guard){
  const {read,readManifest}=await snapshot(api,owner,[],key,guard)
  const snapshotRows=await read()
  const records=[...snapshotRows.values()]
  const manifest=readManifest(snapshotRows.manifest)
  if(!records.length||await checkpoint(records)!==manifest)throw Error('incomplete')
  guard()
  return records.sort((a,b)=>b.created-a.created||a.id.localeCompare(b.id))
 }
 async function hasRows(api){
  const c=api.client
  const headers={'X-Appwrite-Project':c.config.project,accept:'application/json','content-type':'application/json'}
  const page=await c.call('get',new URL(c.config.endpoint+path),headers,{queries:[json({method:'limit',values:[1]})]})
  if(!Array.isArray(page.rows))throw Error('page')
  return page.rows.length>0
 }
 return {seed,readVerified,recoverVerified,hasRows}
})()
