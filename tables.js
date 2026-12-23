// The profile remains authoritative. Never import table rows into the live journal here.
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
 async function seed(api,owner,records,key,guard,merge,limit=Infinity){
  if(!owner||!key||key.length!==32)throw Error('session')
  const rights=['read','update','delete'].map(op=>op+'("user:'+owner+'")')
  const client=api.client
  const headers={'X-Appwrite-Project':client.config.project,'content-type':'application/json',accept:'application/json'}
  // A new key uses a separate generation. Delayed requests cannot overwrite it.
  const scope=(await digest(key)).slice(0,16)
  const context=id=>'journal-v2:'+owner+':'+id
  const rowId=async n=>(await digest(new TextEncoder().encode(json(['journal-v2',owner,scope,n.id])))).slice(0,36)
  const expected=new Map()
  for(const n of records){
   validate(n)
   const id=await rowId(n)
   if(expected.has(id))throw Error('format')
   expected.set(id,n)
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
     if(typeof id!=='string'||(cursor&&id<=cursor))throw Error('page')
     cursor=id
     if(typeof row.payload!=='string'||!/^V2\.[0-9a-f]{16}\.E1\./.test(row.payload))throw Error('format')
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
   // Never replace a newer table version or discard a concurrent field edit.
   if(json(merge(records,[...versions.values()]))!==json(records))throw Error('diverged')
   return versions
  }
  const existing=await read()
  let created=0,written=0
  for(const [id,n] of expected){
   const old=existing.get(id)
   if(old&&json(old)===json(n))continue
   if(old&&old.ts===n.ts&&json(old.clocks)===json(n.clocks))throw Error('mismatch')
   if(written>=limit)return {more:true}
   const data={payload:'V2.'+scope+'.'+vault.seal(key,context(id),json(n))}
   if(old)await request('patch',{data,permissions:rights},'/'+id)
   else{
    try{await request('post',{rowId:id,data,permissions:rights});created++}
    catch(e){if(e.code!==409)throw e}
   }
   written++
  }
  const verified=written?await read():existing
  for(const [id,n] of expected)if(json(verified.get(id))!==json(n))throw Error('incomplete')
  guard()
  return {created,verified:records.length}
 }
 return {seed}
})()
