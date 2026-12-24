// Each account has its own offline journal. Deleted IDs participate in merges.
const journal=(()=>{
 const active='ritm.active',prefix='ritm.user.'
 let mirrorJob=null,mirrorDone='',mirrorUntil=0,mirrorFailures=0,mirrorTimer,mirrorMessage=''
 let uid='',rows=[],status='',timer,running=false,revision=0
 const storage=()=>uid?prefix+uid:'ritm1'
 let guestSnapshot=null
 try{guestSnapshot=localStorage.getItem('ritm1')}catch{}
 const marker=()=> 'ritm.pending.'+uid
 const pending=()=>!!uid&&!!localStorage.getItem(marker())
 const waiting='Изменения пока только на этом устройстве'
 function showStatus(){
  const target=document.querySelector('#localStatus')
  if(!target)return
  target.textContent=status
  const notice=document.querySelector('#syncNotice')
  if(notice)notice.hidden=!status||locked
 }
 const label=s=>{
  status=s
  showStatus()
  const hint=document.querySelector('#syncHint')
  if(hint)hint.textContent=s
 }
 const id=()=>crypto.randomUUID()
 const value=n=>JSON.stringify([n.d,n.b])
 // Single-task records have independent clocks for text, date and completion.
 // Older records use their edit timestamp as the initial clock for all three.
 function clocks(n){
  // A pre-35 client may have edited a record without updating field clocks.
  return Array.isArray(n.clocks)&&n.clocks.length===3&&Math.max(...n.clocks)===n.ts?n.clocks:[n.ts,n.ts,n.ts]
 }
 function combine(a,b){
  const winner=a.ts>b.ts||(a.ts===b.ts&&JSON.stringify(a)>JSON.stringify(b))?a:b
  if(a.deleted||b.deleted||a.b.length!==1||b.b.length!==1||(!a.clocks&&!b.clocks))return winner
  const left=clocks(a),right=clocks(b)
  const pick=i=>left[i]===right[i]?winner:left[i]>right[i]?a:b
  const item={...winner.b[0],v:pick(0).b[0].v}
  const state=pick(2).b[0]
  item.done=state.done
  if(state.at===undefined)delete item.at
  else item.at=state.at
  return {...winner,d:pick(1).d,b:[item],clocks:left.map((v,i)=>Math.max(v,right[i]))}
 }
 function merge(...sets){
  const map=new Map()
  for(const n of sets.flat()){
   const prev=map.get(n.id)
   map.set(n.id,prev?combine(prev,n):n)
  }
  return [...map.values()].sort((a,b)=>b.created-a.created||a.id.localeCompare(b.id))
 }
 function draw(){
  window.ritmLocked=locked;document.querySelectorAll("#mic,#plus").forEach(b=>b.disabled=locked)
  notes=structuredClone(rows.filter(n=>!n.deleted))
  render()
 }
 let secret=null,locked=false,loading=false
 const encrypted=s=>typeof s==='string'&&s.startsWith('E1.')
 const local=()=>localStorage.getItem(storage())
 function readLocal(k=secret){
  const s=local()
  return JSON.parse(encrypted(s)?vault.open(k,'local:'+uid,s):s||'[]')
 }
 function writeLocal(data,k=secret){
  const json=JSON.stringify(data)
  localStorage.setItem(storage(),k?vault.seal(k,'local:'+uid,json):json)
 }
 function lock(){
  resetMirror()
  rescueUI.dismiss()
  locked=true;secret=null;rows=[];editor.close();draw()
  try{localStorage.setItem('ritm.lock.'+uid,'1')}catch{}
  label('Записи заблокированы · Открой профиль → Безопасность')
 }
 async function loadPrivate(owner){
  loading=true
  try{
   const k=await vault.recall(owner)
   if(owner!==uid||!k)return
   const data=readLocal(k)
   if(!encrypted(local()))return
   secret=k;rows=data;locked=false;label(pending()?waiting:'');draw()
  }catch{}finally{if(uid===owner){loading=false;rescueUI.capture(notes);queue()}}
 }
 async function encode(data,k){
  const packed=await pack(data)
  return k?vault.seal(k,'cloud:'+uid,packed):packed
 }
 async function decode(s,k){
  return unpack(encrypted(s)?vault.open(k,'cloud:'+uid,s):s)
 }
 function checkSize(prefs){
  const tooLarge=()=>new Blob([JSON.stringify(prefs)]).size>64000
  // Primary edits always take precedence over staging metadata.
  if(prefs.ritm_bridge&&tooLarge())delete prefs.ritm_bridge
  if(tooLarge())throw Error('limit')
 }
 async function change(mode,k){
  for(let i=0;running&&i<100;i++)await new Promise(r=>setTimeout(r,100))
  if(!uid||uid!==account||running||loading||editor.open)throw Error('busy')
  running=true
  const owner=uid,version=revision,initial=local()
  function check(){
   if(uid!==owner||account!==owner||localStorage.getItem(active)!==owner||version!==revision||initial!==local()||editor.open)throw Error('retry')
  }
  try{
   const me=await api.get()
   check()
   if(me.$id!==owner)throw Error('session')
   const s=me.prefs.ritm_v1
   const enabling=mode==='enable',unlocking=mode==='unlock'
   const recovery=unlocking&&!s&&!me.prefs.ritm_off&&!me.prefs.ritm_bridge&&
    await pilotFor(owner)&&localStorage.getItem('ritm.disableTrial')!==owner
   check()
   const reverted=unlocking&&!encrypted(s)&&s&&!me.prefs.ritm_secure&&me.prefs.ritm_off&&
    vault.open(k,'disable:'+owner,me.prefs.ritm_off)==='confirmed'
   if(enabling?(encrypted(s)||locked||secret||me.prefs.ritm_secure):!encrypted(s)&&!reverted&&!recovery)throw Error('retry')
   if(!enabling&&!unlocking&&(!secret||!nacl.verify(k,secret)))throw Error('key')
   let remote
   if(recovery){
    try{
     remote=await journalTable.recoverVerified(api,owner,k,check)
    }catch(err){
     if(err.message==='key')throw err
     throw Error('recovery')
    }
   }else remote=await decode(s,enabling?null:k)
   check()
   let cached
   try{cached=readLocal(enabling?null:k)}catch(err){
    if(!unlocking||err.message!=='key')throw err
    const previous=await vault.recall(owner)
    check()
    cached=readLocal(previous)
   }
   const data=merge(remote,rows,cached)
   const next=mode==='disable'||reverted?null:k
   const prefs={...me.prefs}
   if(!unlocking){
    prefs.ritm_v1=await encode(data,next)
    if(enabling){
     delete prefs.ritm_bridge
     prefs.ritm_secure=1
     delete prefs.ritm_digest
     delete prefs.ritm_off
    }else{
     delete prefs.ritm_secure
     if(prefs.ritm_digest){
      const {device,am,pm,zone,sub}=prefs.ritm_digest
      prefs.ritm_digest={device,am,pm,zone,sub}
     }
     prefs.ritm_off=vault.seal(k,'disable:'+owner,'confirmed')
    }
    checkSize(prefs)
   }
   check()
   if(next&&!recovery)await vault.remember(owner,next)
   const latest=await api.get()
   check()
   if(latest.$id!==owner||JSON.stringify(latest.prefs)!==JSON.stringify(me.prefs))throw Error('retry')
   if(!unlocking){
    await api.updatePrefs({prefs})
    const saved=await api.get()
    check()
    if(saved.$id!==owner||saved.prefs.ritm_v1!==prefs.ritm_v1)throw Error('retry')
    if(JSON.stringify(await decode(saved.prefs.ritm_v1,next))!==JSON.stringify(data))throw Error('retry')
   }
   check()
   if(recovery){
    await vault.remember(owner,k)
    check()
   }
   writeLocal(data,next)
   rescueUI.dismiss()
   resetMirror()
   secret=next;rows=data;locked=false;revision++;label(recovery?recoveredNotice:'');draw()
   await rescueUI.capture(notes)
   localStorage.removeItem('ritm.lock.'+owner)
   if(!next)await vault.forget(owner)
   return {...me,prefs}
  }finally{running=false;queue()}
 }
 function switchTo(next){
  if(next===uid)return
  resetMirror()
  rescueUI.dismiss()
  const raw=localStorage.getItem(next?prefix+next:'ritm1')
  const data=encrypted(raw)?[]:JSON.parse(raw||'[]')
  if(next)localStorage.setItem(active,next)
  else localStorage.removeItem(active)
  editor.close();uid=next;revision++
  secret=null;locked=false;loading=false
  if(uid&&encrypted(raw)){lock();loadPrivate(uid);return}
  if(uid&&localStorage.getItem('ritm.lock.'+uid)){lock();return}
  if(uid){rows=data;label(pending()?waiting:'');draw()}
  else{window.ritmLocked=false;document.querySelectorAll("#mic,#plus").forEach(b=>b.disabled=false);rows=[];guestSnapshot=raw;notes=data;label('');render()}
 }
 function saveLocal(){
  if((localStorage.getItem(active)||'')!==uid)throw Error('stale')
  if(!uid){
   if(local()!==guestSnapshot)throw Error('stale')
   const json=JSON.stringify(notes)
   localStorage.setItem('ritm1',json);guestSnapshot=json
   return
  }
  if(locked||encrypted(local())!==!!secret)throw Error('locked')
  const before=new Map(rows.map(n=>[n.id,n]))
  const now=Date.now()
  for(const n of notes){
   if(!n.id){n.id=id();n.created=now}
   const old=before.get(n.id)
   if(!old||value(n)!==value(old)){
    n.ts=Math.max(now,(old?.ts||0)+1)
    if(old?.b?.length===1&&n.b.length===1){
     const x=n.b[0],y=old.b[0]
     const changed=[x.v!==y.v,n.d!==old.d,x.done!==y.done||x.at!==y.at]
     n.clocks=changed.map((yes,i)=>yes?n.ts:clocks(old)[i])
    }else delete n.clocks
   }
   before.delete(n.id)
  }
  const removed=[...before.values()].map(n=>n.deleted?n:{id:n.id,created:n.created,deleted:true,ts:Math.max(now,n.ts+1)})
  const cached=readLocal()
  const next=merge(structuredClone(notes),removed,cached)
  // Never silently accept a stale edit from another tab.
  const baseline=new Map(rows.map(n=>[n.id,n.ts]))
  const changed=new Set([...notes,...removed].filter(n=>n.ts!==baseline.get(n.id)).map(n=>n.id))
  if(cached.some(n=>changed.has(n.id)&&n.ts!==baseline.get(n.id)))throw Error('stale')
  const visible=structuredClone(next.filter(n=>!n.deleted))
  const previous=localStorage.getItem(marker())
  const token=id()
  localStorage.setItem(marker(),token)
  try{writeLocal(next)}catch(e){
   if(localStorage.getItem(marker())===token){
    if(previous)localStorage.setItem(marker(),previous)
    else localStorage.removeItem(marker())
   }
   throw e
  }
  rows=next;notes=visible;revision++
  mirrorDone='';reportMirror('')
  if(!navigator.onLine||uid!==account)label(waiting)
  else setTimeout(()=>{if(uid&&localStorage.getItem(marker())===token&&!status)label(waiting)},2500)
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
 // One successful trial per unlocked session. Never delay pending edits.
 const pilotHash='fefc593ebb56f0164e93fbc772e12bf0e7abfa06331ec4bfc16ac10dfcca78fc'
 let trial='',pilotOwner='',trialRetry=0
 async function pilotFor(owner){
  if(!crypto.subtle)return false
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('ritm-39:'+owner))
  return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('')===pilotHash
 }
 function pilotActive(owner){
  return !!owner&&owner===pilotOwner&&localStorage.getItem('ritm.disableTrial')!==owner
 }
 function trialMessage(){
  if(!pilotActive(uid)||locked||loading)return ''
  if(secret&&pending())return 'Ожидаем подтверждения синхронизации.'
  if(trial==='verified'&&secret)return 'Новая база подключена как основная.'
  if(trial==='verified')return 'Пробное чтение из новой базы прошло успешно.'
  if(trial==='fallback')return 'Переход приостановлен. Повторим синхронизацию автоматически.'
  return 'Пробное чтение ожидает синхронизации.'
 }
 function setTrial(value){
  trial=value
  trialRetry=value==='fallback'?Date.now()+60000:0
  const el=document.querySelector('#trialStatus')
  if(el)el.textContent=trialMessage()
 }
 async function trialRead(owner,prefs,source,stale){
  if(!pilotActive(owner)||trial==='verified'||Date.now()<trialRetry||!source.length||pending())return source
  const keyAtStart=secret
  let timer,expired=false
  const guard=()=>{
   if(expired||stale()||secret!==keyAtStart||locked||loading||pending()||!navigator.onLine||
      localStorage.getItem(active)!==owner||!pilotActive(owner))throw Error('stale')
  }
  try{
   guard()
   const key=keyAtStart||vault.read(prefs.ritm_bridge)
   const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),2500)})
   const result=await Promise.race([journalTable.readVerified(api,owner,source,key,guard),timeout])
   guard()
   setTrial('verified')
   return result
  }catch{
   if(!stale()&&!locked&&secret===keyAtStart)setTrial('fallback')
   return source
  }finally{expired=true;clearTimeout(timer)}
 }
 const recoveredNotice='Старый журнал недоступен. Изменения пока сохраняются только на этом устройстве.'
 async function sync(){
  if(!uid||uid!==account||running||editor.open||loading||locked)return
  if(!navigator.onLine){if(pending())label(waiting);return}

  const owner=uid,version=revision,token=localStorage.getItem(marker())
  const stale=()=>owner!==uid||owner!==account||version!==revision||editor.open
  running=true
  try{
   const me=await api.get()
   if(stale())return
   if(me.$id!==owner)throw Error('session')
   const s=me.prefs.ritm_v1
   if(!s&&!me.prefs.ritm_off&&!me.prefs.ritm_bridge&&await pilotFor(owner)&&
      (secret||me.prefs.ritm_secure||await journalTable.hasRows(api))){
    if(stale())return
    if(!secret)lock()
    else label(recoveredNotice)
    return
   }
   if((encrypted(s)||me.prefs.ritm_secure)&&!secret){lock();return}
   if(secret&&!encrypted(s)){
    if(me.prefs.ritm_secure||!s||!me.prefs.ritm_off||vault.open(secret,'disable:'+owner,me.prefs.ritm_off)!=='confirmed')throw Error('retry')
    await unpack(s)
    if(stale())return
    rescueUI.dismiss()
    resetMirror()
    writeLocal(merge(rows,readLocal()),null);secret=null
    localStorage.removeItem('ritm.lock.'+owner)
    await vault.forget(owner)
    if(stale())return
    draw()
   }
   const source=await decode(s,secret)
   if(stale())return
   if(!pilotOwner&&await pilotFor(owner)){
    if(stale())return
    pilotOwner=owner
    setTrial('')
   }
   if(stale())return
   const primary=secret&&pilotActive(owner)
   const remote=primary?source:await trialRead(owner,me.prefs,source,stale)
   if(stale())return
   let combined=merge(rows,remote,readLocal())
   if(primary&&combined.length){
    // Read every generation-matching row before updating the legacy backup.
    // seed returns the union without writing if another device is ahead.
    const currentKey=secret
    let expired=false,deadline
    const guard=()=>{
     if(expired||stale()||secret!==currentKey||locked||loading||!navigator.onLine||
        !pilotActive(owner)||localStorage.getItem(active)!==owner||
        token!==localStorage.getItem(marker()))throw Error('stale')
    }
    const publish=async()=>{
     if(typeof journalTable.hasRows!=='function')throw Error('old-client')
     for(let attempt=0;attempt<4;attempt++){
      guard()
      const result=await journalTable.seed(api,owner,combined,currentKey,guard,merge,15,true,true,
       localStorage.getItem('ritm.primary.'+owner),source)
      guard()
      if(result.reconcile){combined=merge(combined,result.reconcile);continue}
      if(result.more){setTrial('');reportMirror('Перенос записей…');queue();return false}
      localStorage.setItem('ritm.primary.'+owner,result.scope)
      return true
     }
     throw Error('conflict')
    }
    try{
     const timeout=new Promise((_,reject)=>{deadline=setTimeout(()=>reject(Error('timeout')),25000)})
     if(!await Promise.race([publish(),timeout]))return
     guard()
    }catch(err){
     if(stale()||err.message==='stale')return
     setTrial('fallback')
     const conflict=err.code===409||err.message==='conflict'
     reportMirror(conflict?'Записи изменились на другом устройстве. Повторим сверку.':'Переход отложен. Повторим автоматически.')
     if(pending())label(waiting)
     clearTimeout(mirrorTimer)
     mirrorTimer=setTimeout(()=>{if(!document.hidden)sync()},conflict?1800:15000)
     return
    }finally{expired=true;clearTimeout(deadline)}
   }
   const json=JSON.stringify(combined)
   if(json!==JSON.stringify(rows)){
    const prior=notes
    writeLocal(combined);rows=combined;draw();rescueUI.capture(prior,notes)
   }
   const changed=json!==JSON.stringify(remote)
   const cfg=me.prefs.ritm_digest
   window.refreshDigest?.(owner,cfg)
   const share=secret&&authorized(cfg)
   let confirmed=me.prefs
   const write=changed||(share&&cfg.revision!==s.split('.')[1])
   // Plain accounts use a separate random staging key, never the recovery
   // key. Remove it atomically with the switch to end-to-end encryption.
   const setup=!!(combined.length&&!secret&&!me.prefs.ritm_bridge&&api.client&&typeof journalTable!=='undefined')
   const retire=!!(secret&&me.prefs.ritm_bridge)
   if(write||setup||retire){
    const prefs={...me.prefs,ritm_v1:changed?await encode(combined,secret):s}
    if(retire)delete prefs.ritm_bridge
    if(setup)prefs.ritm_bridge=vault.format(vault.random())
    if(share)prefs.ritm_digest=counters(cfg,prefs.ritm_v1,combined)
    if(stale())return
    checkSize(prefs)
    if(write||retire||prefs.ritm_bridge){
     const latest=await api.get()
     if(stale())return
     if(latest.$id!==owner)throw Error('session')
     if(JSON.stringify(latest.prefs)!==JSON.stringify(me.prefs)){queue();return}
     const result=await api.updatePrefs({prefs})
     if(result.$id!==owner||result.prefs.ritm_v1!==prefs.ritm_v1)throw Error('write')
     if(stale())return
     const check=await api.get()
     if(check.$id!==owner||check.prefs.ritm_v1!==prefs.ritm_v1){queue();return}
     confirmed=check.prefs
     // Reconcile nearby writes from another device while this client is still open.
     if(changed)setTimeout(()=>{if(!stale()&&!document.hidden)sync()},1800)
    }
   }
   if(!stale()){
    if(token===localStorage.getItem(marker())){
     if(token)localStorage.removeItem(marker())
     label('')
     if(primary&&combined.length){
      setTrial('verified')
      reportMirror('Резервная копия проверена')
     }else mirror(owner,version,confirmed,combined)
    }else queue()
   }
  }catch(e){
   if(!stale()&&pilotActive(owner)&&secret){setTrial('fallback');reportMirror('Не удалось подтвердить резервную копию.')}
   if(!stale()&&e.message==='key'){lock();return}
   if(!stale())label(e.message==='limit'?'Облако заполнено. Изменения остались на устройстве. Не удаляй приложение.':e.code===401||e.message==='session'?'Войди заново для синхронизации':'Нет синхронизации · Записи на устройстве')
  }finally{running=false;if(version!==revision)queue()}
 }
 function connect(client,user){
  api=client;account=user?.$id||''
  if(uid!==account)switchTo(account)
  if(uid&&(encrypted(user.prefs.ritm_v1)||user.prefs.ritm_secure)&&!secret&&!loading&&!locked)lock()
  rescueUI.capture(notes)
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
   if(!commitEdit(()=>notes.unshift(...add)))return
   localStorage.removeItem('ritm1');render()
  }catch{alert('Не удалось завершить перенос. Сохрани резервную копию.')}
 }
 function retry(){
  if(!navigator.onLine){label('Нет сети. Повторим автоматически при подключении.');return}
  if(!account||status.startsWith('Войди')){
   document.querySelector('#profile').showModal()
   return window.retryAccount?.()
  }
  if(!running){label('Проверяем синхронизацию…');sync()}
 }
 function paint(){
  showStatus()
  const hint=document.querySelector('#syncHint')
  if(hint)hint.textContent=uid?status:'Без входа записи остаются только на устройстве.'
 }
 try{switchTo(localStorage.getItem(active)||'')}catch{warning='Не удалось открыть локальную копию';render()}
 window.addEventListener('online',()=>account?sync():window.retryAccount?.())
 window.addEventListener('offline',()=>{if(pending()&&!locked)label(waiting)})
 window.addEventListener('storage',e=>{
  if((e.key===active&&(e.newValue||'')!==uid)||(uid&&e.key===storage()&&encrypted(e.newValue)!==encrypted(e.oldValue))){
   location.reload();return
  }
  if(e.key===storage()){
   if(uid)queue()
   else if(!editor.open)location.reload()
  }
 })
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)sync()})
 editor.addEventListener('close',queue)
 setInterval(()=>{if(!document.hidden)sync()},30000)
 // Only share aggregates for a subscription authorized on an unlocked device.
 function consent(cfg){return JSON.stringify([cfg.device,cfg.zone,cfg.sub.endpoint])}
 function counters(cfg,s,data){
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:cfg.zone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(x=>[x.type,x.value]))
  const day=[parts.year,parts.month,parts.day].join('-')
  const days=new Map()
  for(const n of data)if(!n.deleted)for(const x of n.b){
   const date=x.done?(x.at||n.d):(n.d<day?day:n.d)
   if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||date<day)continue
   if(!days.has(date))days.set(date,[date,0,0])
   days.get(date)[x.done?2:1]++
  }
  return {...cfg,revision:s.split('.')[1],counts:[...days.values()].sort(([a],[b])=>a.localeCompare(b))}
 }
 function authorized(cfg){
  try{return !!cfg?.consent&&vault.open(secret,'digest:'+uid,cfg.consent)===consent(cfg)}
  catch{return false}
 }
 async function setDigest(cfg){
  for(let i=0;running&&i<100;i++)await new Promise(r=>setTimeout(r,100))
  if(running||!uid||account!==uid)throw Error("busy")
  running=true
  try{
   const me=await api.get()
   if(me.$id!==uid)throw Error("session")
   if(locked||!!secret!==encrypted(me.prefs.ritm_v1)||(!secret&&me.prefs.ritm_secure))throw Error('protected')
   const prefs={...me.prefs}
   if(cfg&&secret){
    const data=await decode(prefs.ritm_v1,secret)
    cfg.consent=vault.seal(secret,'digest:'+uid,consent(cfg))
    prefs.ritm_digest=counters(cfg,prefs.ritm_v1,data)
   }else if(cfg)prefs.ritm_digest=cfg
   else delete prefs.ritm_digest
   checkSize(prefs)
   const latest=await api.get()
   if(latest.$id!==uid||JSON.stringify(latest.prefs)!==JSON.stringify(me.prefs))throw Error("retry")
   return await api.updatePrefs({prefs})
  }finally{running=false;queue()}
 }
 // Copy only a profile snapshot that has completed normal synchronization.
 // Only the pilot can queue a repair after verifying a conflicting snapshot.
 function reportMirror(message){
  mirrorMessage=message
  const el=document.querySelector('#mirrorStatus')
  if(el)el.textContent=message
 }
 function resetMirror(){
  pilotOwner=''
  setTrial('')
  clearTimeout(mirrorTimer)
  mirrorJob=null;mirrorDone='';mirrorUntil=0;mirrorFailures=0
  reportMirror('')
 }
 function mirror(owner,version,prefs,data){
  if(!data.length||!prefs.ritm_v1||typeof journalTable==='undefined'||!api?.client)return
  const source=prefs.ritm_v1
  const protectedKey=secret
  const bridge=prefs.ritm_bridge
  const stamp=owner+'|'+(protectedKey?'protected':bridge)+'|'+source
  if(mirrorJob||mirrorDone===stamp||Date.now()<mirrorUntil)return
  if(!protectedKey&&!bridge){reportMirror('Перенос отложен из-за лимита профиля.');return}
  const job=mirrorJob={}
  function guard(){
   if(job!==mirrorJob||uid!==owner||account!==owner||version!==revision||
      locked||loading||secret!==protectedKey||pending()||!navigator.onLine||
      localStorage.getItem(active)!==owner)throw Error('stale')
  }
  async function copy(){
   guard()
   if(!!protectedKey!==encrypted(source)||(!protectedKey&&prefs.ritm_secure))throw Error('session')
   const key=protectedKey||vault.read(bridge)
   const result=await journalTable.seed(api,owner,data,key,guard,merge,15,pilotActive(owner),!!protectedKey&&pilotActive(owner))
   guard()
   if(result.more)return false
   const latest=await api.get()
   guard()
   if(latest.$id!==owner||latest.prefs.ritm_v1!==source||
      latest.prefs.ritm_bridge!==bridge||latest.prefs.ritm_secure!==prefs.ritm_secure)throw Error('stale')
   if(result.reconcile){
    if(!pilotActive(owner))throw Error('diverged')
    // No await between the final state checks and saving the repair locally.
    // Retry through ordinary sync so profile size, digest and revision checks apply.
    if(running||editor.open||JSON.stringify(rows)!==JSON.stringify(data))throw Error('stale')
    const next=merge(rows,readLocal(),result.reconcile)
    if(JSON.stringify(next)===JSON.stringify(rows))throw Error('mismatch')
    const prior=notes
    const token=id()
    localStorage.setItem(marker(),token)
    try{writeLocal(next)}catch(e){
     if(localStorage.getItem(marker())===token)localStorage.removeItem(marker())
     throw e
    }
    rows=next;revision++;mirrorDone='';mirrorUntil=0;mirrorFailures=0
    queue()
    draw();rescueUI.capture(prior,notes)
    throw Error('stale')
   }
   return true
  }
  reportMirror('Перенос записей…')
  copy().then(done=>{
   guard()
   mirrorFailures=0
   if(done){
    mirrorDone=stamp
    reportMirror('Копия в новой базе проверена')
   }else mirrorUntil=Date.now()+10000
  }).catch(err=>{
   if(job!==mirrorJob)return
   if(err.message==='stale'){reportMirror('');return}
   if(err.code===409||err.message==='conflict'){
    reportMirror('Записи изменились на другом устройстве. Повторим сверку.')
    mirrorUntil=Date.now()+Math.min(30000,1500*2**mirrorFailures++)+Math.random()*500
    return
   }
   const delay=err.code===429?120000:Math.min(300000,15000*2**mirrorFailures++)
   mirrorUntil=Date.now()+delay
   reportMirror('Перенос отложен. Повторим автоматически.')
  }).finally(()=>{
   if(job!==mirrorJob)return
   mirrorJob=null
   if(mirrorDone!==stamp){
    clearTimeout(mirrorTimer)
    mirrorTimer=setTimeout(()=>{if(!document.hidden)sync()},Math.max(1500,mirrorUntil-Date.now()+100))
   }
  })
 }
 return {get trialMessage(){return trialMessage()},get readTrial(){return trial},get mirrorStatus(){return mirrorMessage},change,retry,pending,
  get scope(){return uid?'account:'+uid:'guest'},
  get available(){return !locked&&!loading&&(localStorage.getItem(active)||'')===uid},
  get locked(){return locked},get protected(){return locked||!!secret},
  approve:code=>vault.approve(secret,code),get recovery(){return secret?vault.format(secret):''},
  setDigest,saveLocal,connect,sync,paint,importGuest}
})()
