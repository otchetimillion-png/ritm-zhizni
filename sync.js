// Each account has its own offline journal. Deleted IDs participate in merges.
const journal=(()=>{
 const active='ritm.active',prefix='ritm.user.'
 let digestStatus='',digestSequence=0,digestTimer
 function reportDigest(owner,message){
  if(!owner||owner!==uid||owner!==account)return
  clearTimeout(digestTimer)
  digestSequence++
  digestStatus=new Date().toLocaleTimeString('ru-RU')+' · '+message
  window.dispatchEvent(new Event('ritm-digest-status'))
  if(message.endsWith('…')&&message.startsWith('Проверяем')){
   digestTimer=setTimeout(()=>reportDigest(owner,'Долго нет ответа. Проверь подключение к сети.'),35000)
  }
 }
 function digestError(stage,e){
  const code=Number(e?.code)
  const reason=({401:'Нет доступа или истёк сеанс',403:'Доступ запрещён',404:'Ресурс не найден',409:'Конфликт записей',429:'Слишком много запросов',400:'Запрос отклонён',413:'Слишком большой запрос'})[code]
  const local=new Map([['subscription','Включи уведомления заново'],['schedule','Некорректное расписание'],['size','Сводка слишком большая'],['permissions','Права строки не совпадают'],['write','Ответ не совпал с отправленными данными'],['stale','Данные изменились во время проверки'],['limit','Недостаточно места в профиле'],['timeout','Истекло время ожидания'],['session','Сеанс изменился']])
  const type=['user_unauthorized','general_unauthorized_scope','general_argument_invalid','row_invalid_structure','document_invalid_structure','table_not_found','database_not_found','row_already_exists','general_rate_limit_exceeded'].includes(e?.type)?' · '+e.type:''
  if(Number.isInteger(code)&&code>=100&&code<=599)return stage+' · HTTP '+code+type+' · '+(reason||'Ошибка сервера')
  return stage+' · '+(local.get(e?.message)||(!navigator.onLine?'Нет сети':e instanceof TypeError?'Не удалось выполнить запрос или обработать данные':'Проверка не удалась'))
 }
 function checkDigest(){
  if(!navigator.onLine)return reportDigest(uid,'Нет сети. Подключись к интернету.')
  if(locked||loading||editor.open)return reportDigest(uid,'Разблокируй записи и закрой редактор.')
  if(!primaryEnabled(uid))return reportDigest(uid,'Основная база недоступна на этом устройстве.')
  if(running||digestJob)return reportDigest(uid,'Идёт синхронизация. Повтори проверку через несколько секунд.')
  digestAttempt=0
  reportDigest(uid,'Проверяем журнал и резервную копию…')
  return sync(true)
 }
 let lastDigest='',digestAttempt=0,digestJob=null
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
 function checkSize(prefs,bootstrap=false){
  const tooLarge=()=>new Blob([JSON.stringify(prefs)]).size>64000
  // An existing bridge is required to read the primary rows. Only defer a new one.
  if(bootstrap&&prefs.ritm_bridge&&tooLarge())delete prefs.ritm_bridge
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
    primaryEnabled(owner)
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
   if(enabling&&me.prefs.ritm_digest){await revokeRoute(owner);check()}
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
  clearTimeout(digestTimer);digestStatus='';digestJob=null;lastDigest='';digestAttempt=0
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
 let trial=''
 function primaryEnabled(owner){
  return !!owner&&owner===account&&owner===uid&&!!api?.client&&
   !!crypto.subtle&&localStorage.getItem('ritm.disableTrial')!==owner
 }
 // One owner-only receipt per account. Never block journal sync on analytics.
 const receipts=new Map()
 function reportMigration(owner,state){
  if(!primaryEnabled(owner)||locked||loading||!navigator.onLine)return
  const slot=receipts.get(owner)||{retry:0}
  receipts.set(owner,slot)
  if(slot.saved==='verified'||slot.saved===state||Date.now()<slot.retry&&state!=='verified')return
  if(slot.busy){
   if(state==='verified')slot.next=state
   return
  }
  if(slot.retry>Date.now()&&slot.failed===state)return
  slot.busy=true
  const client=api.client
  const path='/tablesdb/6b2aeae4002dec3202db/tables/6b2d8f0700111527574c/rows'
  const headers={'X-Appwrite-Project':client.config.project,'content-type':'application/json',accept:'application/json'}
  const permissions=['read','update'].map(op=>op+'("user:'+owner+'")')
  const call=(method,route,body={})=>{
   if(!primaryEnabled(owner)||!navigator.onLine||locked||loading)throw Error('session')
   return client.call(method,new URL(client.config.endpoint+route),{...headers},body)
  }
  async function send(){
   const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('migration_v2:'+owner))
   const rowId=Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('').slice(0,36)
   const route=path+'/'+rowId
   const validate=row=>{
    if(row.$id!==rowId||row.$permissions?.length!==2||!permissions.every(p=>row.$permissions.includes(p))||
       !['empty','error','verified'].includes(row.state))throw Error('receipt')
    return row.state
   }
   let old
   try{old=validate(await call('get',route))}
   catch(e){
    if(e.code!==404)throw e
    try{return validate(await call('post',path,{rowId,permissions,data:{state}}))}
    catch(err){if(err.code!==409)throw err}
    old=validate(await call('get',route))
   }
   if(old==='verified'||old===state||state==='empty')return old
   if(state==='verified')return validate(await call('patch',route,{data:{state}}))
   // An error may replace 'empty', but never a concurrent successful migration.
   const tx='/tablesdb/transactions'
   const t=await call('post',tx,{ttl:60})
   if(!t.$id||t.status!=='pending')throw Error('transaction')
   const finish=tx+'/'+encodeURIComponent(t.$id)
   let committed=false
   try{
    await call('patch',route,{data:{state},transactionId:t.$id})
    const latest=validate(await call('get',route))
    if(latest!=='empty')return latest
    committed=(await call('patch',finish,{commit:true})).status==='committed'
    if(!committed)throw Error('transaction')
    return state
   }finally{if(!committed)try{await call('patch',finish,{rollback:true})}catch{}}
  }
  send().then(saved=>{slot.saved=saved;slot.retry=0}).catch(()=>{
   slot.retry=Date.now()+60000;slot.failed=state
  }).finally(()=>{
   slot.busy=false
   const next=slot.next
   slot.next=null
   if(next&&next!==state)reportMigration(owner,next)
  })
 }
 // Let regular synchronization, digest publishing and the initial receipt finish first.
 let auditTimer,auditing=false,auditAfter=0,auditOwner='',auditRevision=-1,auditForced=false
 function scheduleAudit(owner,version,synced,force){
  if(typeof migrationAudit==='undefined'||!primaryEnabled(owner))return
  auditForced ||= force
  clearTimeout(auditTimer)
  const key=secret,until=Date.now()+30000
  function guard(){
   if(!primaryEnabled(owner)||revision!==version||key!==secret||locked||loading||running||
      digestJob||!navigator.onLine||localStorage.getItem(active)!==owner||Date.now()>until)throw Error('stale')
  }
  async function start(){
   if(Date.now()>until||!primaryEnabled(owner)||revision!==version)return
   if(auditing||digestJob||receipts.get(owner)?.busy){
    auditTimer=setTimeout(start,350);return
   }
   if(!auditForced&&auditRevision===version&&auditOwner===owner&&Date.now()<auditAfter)return
   auditing=true
   try{
    guard()
    auditOwner=owner;auditAfter=Date.now()+60000;auditRevision=version;auditForced=false
    if(await migrationAudit.run({api,owner,key,decode,authorized,guard,synced}))auditAfter=Date.now()+900000
   }catch(e){if(owner===account&&navigator.onLine&&e.message!=='stale')window.ritmHealth?.note('audit')}
   finally{auditing=false}
  }
  auditTimer=setTimeout(start,450)
 }
 function trialMessage(){
  if(!primaryEnabled(uid)||locked||loading)return ''
  if(trial==='fallback')return 'Переход приостановлен. Повторим синхронизацию автоматически.'
  if(pending())return 'Ожидаем подтверждения синхронизации.'
  if(trial==='verified')return 'Новая база подключена как основная.'
  return ''
 }
 function setTrial(value){
  trial=value
  const el=document.querySelector('#trialStatus')
  if(el)el.textContent=trialMessage()
 }
 const recoveredNotice='Старый журнал недоступен. Изменения пока сохраняются только на этом устройстве.'
 async function sync(manual=false){
  if(!uid||uid!==account||running||editor.open||loading||locked)return
  if(!navigator.onLine){if(pending())label(waiting);return}

  const owner=uid,version=revision,token=localStorage.getItem(marker())
  const stale=()=>owner!==uid||owner!==account||version!==revision||editor.open
  running=true
  const initialDigestSequence=digestSequence
  let stage='Чтение профиля'
  try{
   const me=await api.get()
   stage='Проверка резервной копии'
   if(stale())return
   if(me.$id!==owner)throw Error('session')
   const s=me.prefs.ritm_v1
   const probe=!s&&!me.prefs.ritm_off&&!me.prefs.ritm_bridge&&primaryEnabled(owner)
   if(probe)stage='Проверка наличия записей'
   if(probe&&(secret||me.prefs.ritm_secure||await journalTable.hasRows(api))){
    if(stale())return
    if(!secret)lock()
    else {label(recoveredNotice);reportDigest(owner,'Резервная копия недоступна.')}
    return
   }
   stage='Проверка резервной копии'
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
   const primary=primaryEnabled(owner)&&!!(secret||me.prefs.ritm_bridge)
   const remote=source
   let combined=merge(rows,remote,readLocal())
   if(primary&&combined.length){
    // Read every generation-matching row before updating the legacy backup.
    // seed returns the union without writing if another device is ahead.
    const currentKey=secret
    let expired=false,deadline
    const guard=()=>{
     if(expired||stale()||secret!==currentKey||locked||loading||!navigator.onLine||
        !primaryEnabled(owner)||localStorage.getItem(active)!==owner||
        token!==localStorage.getItem(marker()))throw Error('stale')
    }
    const publish=async()=>{
     if(typeof journalTable.hasRows!=='function')throw Error('old-client')
     for(let attempt=0;attempt<4;attempt++){
      guard()
      const result=await journalTable.seed(api,owner,combined,currentKey||vault.read(me.prefs.ritm_bridge),guard,merge,15,true,true,
       localStorage.getItem('ritm.primary.'+owner),source)
      guard()
      if(result.reconcile){combined=merge(combined,result.reconcile);continue}
      if(result.more){reportDigest(owner,'Идёт перенос записей.');setTrial('');reportMirror('Перенос записей…');queue();return false}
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
     // A fresh device can still display the backup during an outage.
     if(!rows.length&&!pending()&&source.length){
      writeLocal(source);rows=source;draw()
     }
     reportDigest(owner,digestError('Сверка журнала',err))
     setTrial('fallback')
     const conflict=err.code===409||err.message==='conflict'
     if(!conflict&&err.code!==401){if(navigator.onLine)window.ritmHealth?.note('sync');reportMigration(owner,'error');scheduleAudit(owner,version,false,false)}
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
   stage='Проверка подписки'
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
    stage='Сохранение резервной копии'
    checkSize(prefs,setup)
    if(write||retire||prefs.ritm_bridge){
     const latest=await api.get()
     if(stale())return
     if(latest.$id!==owner)throw Error('session')
     if(JSON.stringify(latest.prefs)!==JSON.stringify(me.prefs)){queue();return}
     const result=await api.updatePrefs({prefs})
     if(result.$id!==owner||result.prefs.ritm_v1!==prefs.ritm_v1)throw Error('write')
     if(stale())return
     const check=await api.get()
     if(check.$id!==owner||check.prefs.ritm_v1!==prefs.ritm_v1||check.prefs.ritm_bridge!==prefs.ritm_bridge){queue();return}
     confirmed=check.prefs
     if(primaryEnabled(owner)&&setup&&confirmed.ritm_bridge){
      // Bootstrap the shared plain-account key before the first transaction.
      // Keep local edits pending until the table and backup agree.
      queue()
      return
     }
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
      reportMigration(owner,'verified')
      scheduleAudit(owner,version,true,manual===true||changed)
      if(confirmed.ritm_digest||localStorage.getItem('ritm.digestCleanup.'+owner))publishDigest(owner,confirmed,combined)
      else reportDigest(owner,'В профиле нет подписки на уведомления.')
     }else{
      reportDigest(owner,!combined.length?'В журнале нет записей.':'Переход на основную базу ещё не завершён.')
      if(!combined.length){
       reportMigration(owner,'empty')
       scheduleAudit(owner,version,true,manual===true)
       // A subscription can predate the first note. Never overwrite counts
       // if a missing backup could be hiding a non-empty primary journal.
       if(primaryEnabled(owner)&&(confirmed.ritm_digest||localStorage.getItem('ritm.digestCleanup.'+owner))&&
          (!confirmed.ritm_digest||!await journalTable.hasRows(api))&&!stale()){
        publishDigest(owner,confirmed,[])
       }
      }
      else if(!confirmed.ritm_bridge&&!secret)reportMigration(owner,'error')
      mirror(owner,version,confirmed,combined)
     }
    }else queue()
   }
  }catch(e){
   if(!stale()&&navigator.onLine&&e.code!==401&&!['key','session','stale'].includes(e.message))window.ritmHealth?.note(e.message==='limit'?'cloud':e.name==='QuotaExceededError'?'quota':'sync')
   if(!stale())reportDigest(owner,digestError(stage,e))
   if(!stale()&&e.code!==401&&(e.message==='limit'||stage==='Проверка наличия записей')){
    reportMigration(owner,'error')
    scheduleAudit(owner,version,false,false)
   }
   if(!stale()&&primaryEnabled(owner)){setTrial('fallback');reportMirror('Не удалось подтвердить резервную копию.')}
   if(!stale()&&e.message==='key'){lock();return}
   if(!stale())label(e.message==='limit'?'Облако заполнено. Изменения остались на устройстве. Не удаляй приложение.':e.code===401||e.message==='session'?'Войди заново для синхронизации':'Нет синхронизации · Записи на устройстве')
  }finally{
   running=false
   if(manual===true&&!digestJob&&digestSequence===initialDigestSequence)reportDigest(owner,'Сверка прервана. Повтори проверку.')
   if(version!==revision)queue()
  }
 }
 function connect(client,user){
  api=client;account=user?.$id||''
  window.ritmHealth?.connect(client,account)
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
 function resume(){
  digestAttempt=0
  if(account)sync()
  else window.retryAccount?.(true)
 }
 window.addEventListener('online',resume)
 window.addEventListener('pageshow',e=>{if(e.persisted)resume()})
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
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)resume()})
 editor.addEventListener('close',queue)
 setInterval(()=>{if(!document.hidden)sync()},30000)
 // Remove the delivery route before confirming opt-out or switching devices.
 async function revokeRoute(owner){
  const client=api.client
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('digest_v2:'+owner))
  const id=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('').slice(0,36)
  const url=new URL(client.config.endpoint+'/tablesdb/6b2aeae4002dec3202db/tables/6b2d96a50010a96ed372/rows/'+id)
  const headers={'X-Appwrite-Project':client.config.project,'content-type':'application/json',accept:'application/json'}
  if(owner!==uid||account!==owner)throw Error('session')
  digestJob=null;lastDigest='';digestAttempt=0
  try{await client.call('delete',url,headers,{})}
  catch(e){if(e.code!==404||['table_not_found','database_not_found'].includes(e.type))throw e}
 }
 function publishDigest(owner,prefs,data){
  if(!primaryEnabled(owner)||locked||loading||!navigator.onLine)return
  if(digestJob){digestJob.repeat=true;return}
  const cfg=prefs.ritm_digest
  if(cfg&&(!data||(!prefs.ritm_v1&&data.length)))return reportDigest(owner,'Нет проверенной копии журнала.')
  if(cfg&&!cfg.sub?.endpoint)return reportDigest(owner,'Подписка неполная. Включи уведомления заново.')
  if(cfg&&secret&&!authorized(cfg))return reportDigest(owner,'Не подтверждено согласие на сводки. Выключи и снова включи уведомления на телефоне.')
  let stage='Подготовка сводки'
  const client=api.client
  const currentKey=secret,version=revision
  const job=digestJob={}
  function guard(){
   if(job!==digestJob||!primaryEnabled(owner)||locked||loading||secret!==currentKey||
     revision!==version||localStorage.getItem(active)!==owner||!navigator.onLine)throw Error('stale')
  }
  async function hash(value){
   const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))
   return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('')
  }
  async function publish(){
   localStorage.setItem('ritm.digestCleanup.'+owner,'1')
   const rowId=(await hash('digest_v2:'+owner)).slice(0,36)
   const stamp=cfg?await hash(JSON.stringify([owner,prefs.ritm_v1,cfg.device,cfg.zone,cfg.am,cfg.pm,cfg.sub.endpoint,cfg.consent||''])):rowId+'-off'
   guard()
   if(lastDigest===stamp&&Date.now()<digestAttempt)return
   reportDigest(owner,'Проверяем сводку…')
   const path='/tablesdb/6b2aeae4002dec3202db/tables/6b2d96a50010a96ed372/rows'
   const permissions=['read','update','delete'].map(op=>op+'("user:'+owner+'")')
   const call=(method,body={})=>{
    guard()
    return client.call(method,new URL(client.config.endpoint+path+(method==='post'?'':'/'+rowId)),
     {'X-Appwrite-Project':client.config.project,'content-type':'application/json',accept:'application/json'},body)
   }
   const valid=row=>row?.$id===rowId&&row.$permissions?.length===3&&permissions.every(p=>row.$permissions.includes(p))
   let payload=null
   if(cfg){
    const {am,pm,zone}=cfg
    if(![am,pm].every(h=>typeof h==='string'&&/^(?:[01]\d|2[0-3])$/.test(h))||
       typeof zone!=='string'||!zone||zone.length>100)throw Error('schedule')
    const {counts}=counters(cfg,prefs.ritm_v1||'',data)
    const {endpoint,keys}=cfg.sub
    if(!keys?.p256dh||!keys?.auth)throw Error('subscription')
    // Explicit allowlist. No raw preferences, device ID, consent token or journal.
    const delivery={endpoint,keys:{p256dh:keys.p256dh,auth:keys.auth}}
    payload=JSON.stringify({v:2,stamp,counts,schedule:{am,pm,zone},delivery})
   }
   if(payload&&payload.length>16383)throw Error('size')
   stage='Чтение сводки'
   let old
   try{old=await call('get')}catch(e){if(e.code!==404||['table_not_found','database_not_found'].includes(e.type))throw e}
   if(old&&!valid(old))throw Error('permissions')
   if((cfg&&old?.payload!==payload)||(!cfg&&old)){
    stage='Сверка подписки'
    const me=await api.get()
    guard()
    if(me.$id!==owner||me.prefs.ritm_v1!==prefs.ritm_v1||
       JSON.stringify(me.prefs.ritm_digest)!==JSON.stringify(cfg))throw Error('stale')
    stage=!cfg?'Удаление сводки':old?'Обновление сводки':'Создание сводки'
    if(!cfg)await call('delete')
    else{
     const result=await call(old?'patch':'post',{...(!old?{rowId}:{}),permissions,data:{payload}})
     if(!valid(result))throw Error('permissions')
     if(result.payload!==payload)throw Error('write')
     stage='Проверка сохранённой сводки'
     const saved=await call('get')
     if(!valid(saved))throw Error('permissions')
     if(saved.payload!==payload)throw Error('write')
    }
   }
   guard()
   if(!cfg)localStorage.removeItem('ritm.digestCleanup.'+owner)
   reportDigest(owner,cfg?'Сводка проверена, расписание сохранено в новой базе.':'Уведомления отключены.')
   lastDigest=stamp
   digestAttempt=Date.now()+900000
  }
  publish().catch(e=>{
   if(job===digestJob){
    digestAttempt=0
    if(navigator.onLine&&e.message!=='stale')window.ritmHealth?.note('digest')
    reportDigest(owner,digestError(stage,e))
   }
  }).finally(()=>{
   if(job!==digestJob)return
   digestJob=null
   if(job.repeat&&owner===account&&owner===uid)queue()
  })
 }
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
   if(me.prefs.ritm_digest&&(!cfg||me.prefs.ritm_digest.sub?.endpoint!==cfg.sub.endpoint)){
    await revokeRoute(uid)
    const again=await api.get()
    if(again.$id!==uid||JSON.stringify(again.prefs)!==JSON.stringify(me.prefs))throw Error('retry')
   }
   const updated=await api.updatePrefs({prefs})
   if(updated.$id===uid){
    digestJob=null;lastDigest='';digestAttempt=0;auditAfter=0
    if(!cfg)publishDigest(uid,updated.prefs,null)
   }
   return updated
  }finally{running=false;queue()}
 }
 // Copy only a profile snapshot that has completed normal synchronization.
 // Legacy path for rollback or a profile without room for a bridge key.
 function reportMirror(message){
  mirrorMessage=message
  const el=document.querySelector('#mirrorStatus')
  if(el)el.textContent=message
 }
 function resetMirror(){
  digestJob=null;lastDigest='';digestAttempt=0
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
   const result=await journalTable.seed(api,owner,data,key,guard,merge,15,primaryEnabled(owner),!!protectedKey&&primaryEnabled(owner))
   guard()
   if(result.more)return false
   const latest=await api.get()
   guard()
   if(latest.$id!==owner||latest.prefs.ritm_v1!==source||
      latest.prefs.ritm_bridge!==bridge||latest.prefs.ritm_secure!==prefs.ritm_secure)throw Error('stale')
   if(result.reconcile){
    if(!primaryEnabled(owner))throw Error('diverged')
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
  checkDigest,get digestStatus(){return digestStatus},setDigest,saveLocal,connect,sync,paint,importGuest}
})()
