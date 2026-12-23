// TweetNaCl 1.0.3 secretbox. Authenticate the account and purpose inside each box.
const vault=(()=>{
 const utf=new TextEncoder(),decoder=new TextDecoder()
 const bytes=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0))
 function base(buf){
  let s=''
  for(let i=0;i<buf.length;i+=8192)s+=String.fromCharCode(...buf.subarray(i,i+8192))
  return btoa(s)
 }
 const random=()=>nacl.randomBytes(32)
 const format=k=>Array.from(k,x=>x.toString(16).padStart(2,'0')).join('').toUpperCase().match(/.{4}/g).join('-')
 function read(s){
  const hex=s.replace(/[\s-]/g,'')
  if(!/^[a-f0-9]{64}$/i.test(hex))throw Error('key')
  return Uint8Array.from(hex.match(/../g),x=>parseInt(x,16))
 }
 function seal(k,context,text){
  const nonce=nacl.randomBytes(24)
  const cipher=nacl.secretbox(utf.encode(JSON.stringify([context,text])),nonce,k)
  return 'E1.'+base(nonce)+'.'+base(cipher)
 }
 function open(k,context,s){
  if(!k)throw Error('key')
  const [v,n,c,extra]=s.split('.')
  if(v!=='E1'||extra!==undefined)throw Error('format')
  const data=nacl.secretbox.open(bytes(c),bytes(n),k)
  if(!data)throw Error('key')
  const [purpose,text]=JSON.parse(decoder.decode(data))
  if(purpose!==context||typeof text!=='string')throw Error('key')
  return text
 }
 // Browser-scoped, non-exportable wrapping key for offline access.
 async function record(id,value){
  const db=await new Promise((resolve,reject)=>{
   const r=indexedDB.open('ritm.keys',1)
   r.onupgradeneeded=()=>r.result.createObjectStore('devices')
   r.onsuccess=()=>resolve(r.result)
   r.onerror=()=>reject(r.error)
  })
  try{
   return await new Promise((resolve,reject)=>{
    const tx=db.transaction('devices',value===undefined?'readonly':'readwrite')
    const store=tx.objectStore('devices')
    const r=value===undefined?store.get(id):value===null?store.delete(id):store.put(value,id)
    tx.oncomplete=()=>resolve(r.result)
    tx.onabort=()=>reject(tx.error)
   })
  }finally{db.close()}
 }
 async function remember(id,k){
  const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt'])
  const iv=nacl.randomBytes(12)
  const data=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:utf.encode(id)},key,k)
  await record(id,{key,iv,data})
  if(!nacl.verify(k,await recall(id)))throw Error('storage')
 }
 async function recall(id){
  const r=await record(id)
  if(!r)return null
  return new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:r.iv,additionalData:utf.encode(id)},r.key,r.data))
 }
 async function request(){
  const pair=await crypto.subtle.generateKey({name:'RSA-OAEP',modulusLength:3072,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},false,['encrypt','decrypt'])
  const code='R1.'+base(new Uint8Array(await crypto.subtle.exportKey('spki',pair.publicKey)))
  return {code,receive:async response=>{
   if(!response.startsWith('A1.'))throw Error('key')
   return new Uint8Array(await crypto.subtle.decrypt({name:'RSA-OAEP'},pair.privateKey,bytes(response.slice(3))))
  }}
 }
 async function approve(k,code){
  if(!code.startsWith('R1.'))throw Error('key')
  const pub=await crypto.subtle.importKey('spki',bytes(code.slice(3)),{name:'RSA-OAEP',hash:'SHA-256'},false,['encrypt'])
  if(pub.algorithm.modulusLength!==3072)throw Error('key')
  return 'A1.'+base(new Uint8Array(await crypto.subtle.encrypt({name:'RSA-OAEP'},pub,k)))
 }
 return {random,format,read,seal,open,remember,recall,forget:id=>record(id,null),request,approve}
})()
