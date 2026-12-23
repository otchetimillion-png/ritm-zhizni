// Initial seed only. No overwrite, delete, preference update or cutover.
const journalTable=(()=>{
 const path='/tablesdb/6b2aeae4002dec3202db/tables/6b2bfb5b00023ef2c3d8/rows'
 const json=JSON.stringify
 async function rowId(owner,n){
  const bytes=new TextEncoder().encode(json(['journal-v2',owner,n.id,n.ts,n.clocks??null]))
  const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))
  return Array.from(hash.slice(0,18),v=>v.toString(16).padStart(2,'0')).join('')
 }
 async function seed(api,owner,records,key,guard){
  const rights=['read','update','delete'].map(op=>op+'("user:'+owner+'")')
  const client=api.client
  const headers={'X-Appwrite-Project':client.config.project,'content-type':'application/json',accept:'application/json'}
  function request(method,suffix,body={}){
   guard()
   return client.call(method,new URL(client.config.endpoint+path+suffix),{...headers},body)
  }
  const ids=new Set()
  for(const n of records){
   if(!n.id||typeof n.id!=='string'||ids.has(n.id)||!Number.isFinite(n.ts))throw Error('format')
   ids.add(n.id)
  }
  let created=0
  for(const n of records){
   const id=await rowId(owner,n)
   const context='journal-v2:'+owner+':'+id
   const raw=json(n)
   const payload=key?vault.seal(key,context,raw):'J2.'+raw
   const read=()=>request('get','/'+id)
   let row
   try{row=await read()}catch(err){
    if(err.code!==404||!['row_not_found','document_not_found'].includes(err.type))throw err
    try{
     await request('post','',{rowId:id,data:{payload},permissions:rights})
     created++
    }catch(e){if(e.code!==409)throw e}
    row=await read()
   }
   guard()
   if(row.$id!==id||row.$permissions?.length!==rights.length||
      !rights.every(r=>row.$permissions.includes(r)))throw Error('permissions')
   const actual=key?vault.open(key,context,row.payload):row.payload
   if(actual!==(key?raw:payload))throw Error('mismatch')
  }
  return {created,verified:records.length}
 }
 return {seed}
})()
