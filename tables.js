// Initial seed and verification only. No overwrite, delete, preference update or cutover.
const journalTable=(()=>{
 const path='/tablesdb/6b2aeae4002dec3202db/tables/6b2bfb5b00023ef2c3d8/rows'
 const json=JSON.stringify
 async function rowId(owner,n){
  const bytes=new TextEncoder().encode(json(['journal-v2',owner,n.id,n.ts,n.clocks??null]))
  const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))
  return Array.from(hash.slice(0,18),v=>v.toString(16).padStart(2,'0')).join('')
 }
 function validate(n){
  if(typeof n?.id!=='string'||!n.id||!Number.isFinite(n.ts)||!Number.isFinite(n.created))throw Error('format')
  if(n.deleted!==true)entries([n])
  if(n.clocks!==undefined&&(!Array.isArray(n.clocks)||n.clocks.length!==3||!n.clocks.every(Number.isFinite)))throw Error('format')
 }
 function session(api,owner,key,guard){
  if(!owner)throw Error('session')
  const rights=['read','update','delete'].map(op=>op+'("user:'+owner+'")')
  const client=api.client
  const headers={'X-Appwrite-Project':client.config.project,'content-type':'application/json',accept:'application/json'}
  const context=id=>'journal-v2:'+owner+':'+id
  async function request(method,body){
   guard()
   const result=await client.call(method,new URL(client.config.endpoint+path),{...headers},body)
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
     if(typeof row.payload!=='string'||!row.payload.startsWith(key?'E1.':'J2.'))throw Error('format')
     const n=JSON.parse(key?vault.open(key,context(id),row.payload):row.payload.slice(3))
     validate(n)
     if(id!==await rowId(owner,n))throw Error('mismatch')
     versions.set(id,n)
     cursor=id
    }
    if(page.rows.length<size)break
   }
   guard()
   return versions
  }
  async function create(rowId,n){
   const raw=json(n)
   const payload=key?vault.seal(key,context(rowId),raw):'J2.'+raw
   await request('post',{rowId,data:{payload},permissions:rights})
  }
  return {read,create}
 }
 async function seed(api,owner,records,key,guard,merge){
  const store=session(api,owner,key,guard)
  const expected=new Map(),ids=new Set()
  for(const n of records){
   validate(n)
   if(ids.has(n.id))throw Error('format')
   ids.add(n.id)
   expected.set(await rowId(owner,n),n)
  }
  const existing=await store.read()
  // Abort before writing if the table contains unaccounted changes or conflicts.
  function compare(versions){
   for(const [id,n] of versions){
    if(expected.has(id)&&json(expected.get(id))!==json(n))throw Error('mismatch')
   }
   if(json(merge(records,[...versions.values()]))!==json(records))throw Error('diverged')
  }
  compare(existing)
  let created=0
  for(const [id,n] of expected){
   if(existing.has(id))continue
   try{await store.create(id,n);created++}
   catch(e){if(e.code!==409)throw e}
  }
  // Even a successful POST is not proof the owner can read back the row.
  const verified=await store.read()
  compare(verified)
  if([...expected.keys()].some(id=>!verified.has(id)))throw Error('incomplete')
  guard()
  return {created,verified:records.length}
 }
 return {seed}
})()
