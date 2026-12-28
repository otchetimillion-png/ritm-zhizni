const backup=document.querySelector('#backup')
function entries(items){
 if(!Array.isArray(items))throw Error()
 const valid=d=>typeof d==='string'&&/^\d{4}-\d\d-\d\d$/.test(d)&&key(date(d))===d
 return items.flatMap(n=>{
  if(!valid(n.d)||!Array.isArray(n.b))throw Error()
  return n.b.map(x=>{
   if(typeof x.v!=='string'||!x.v.trim()||typeof x.done!=='boolean'||(x.at!=null&&!valid(x.at)))throw Error()
   return {d:n.d,t:'',b:[{v:x.v,done:x.done,at:x.at??null}]}
  })
 })
}

// Independent of the main journal's localStorage quota. No backup is sent to Appwrite.
const rescueUI=(()=>{
 const dialog=document.querySelector('#rescue'),body=document.querySelector('#rescueBody')
 const msg=document.querySelector('#rescueMsg')
 const context=scope=>'backup:'+scope
 let tail=Promise.resolve(),generation=0,owner='',failed=new Set()
 const valid=()=>dialog.open&&journal.available&&owner===journal.scope
 function dismiss(){
  generation++;owner=''
  if(dialog.open)dialog.close()
  body.replaceChildren();msg.textContent='';backup.value=''
 }
 document.querySelector('#closeRescue').onclick=dismiss
 dialog.addEventListener('close',()=>{if(!dialog.open)dismiss()})
 function transaction(scope,update){
  return new Promise((resolve,reject)=>{
   const req=indexedDB.open('ritm.recovery',1)
   req.onupgradeneeded=()=>req.result.createObjectStore('history')
   req.onerror=req.onblocked=()=>reject(Error('storage'))
   req.onsuccess=()=>{
    const db=req.result
    try{
     const tx=db.transaction('history',update?'readwrite':'readonly')
     const store=tx.objectStore('history'),r=store.get(scope)
     let list
     tx.oncomplete=()=>resolve(list)
     tx.onabort=()=>reject(Error('storage'))
     r.onsuccess=()=>{
      try{
       list=r.result||[]
       if(update==='erase')store.delete(scope)
       else if(update&&update(list))store.put(list,scope)
      }catch{tx.abort()}
     }
    }catch(e){reject(e)}finally{db.close()}
   }
  })
 }
 function capture(...sets){
  // A failure here must never invalidate a successful journal write.
  try{
   if(!journal.available)return
   const scope=journal.scope,protectedMode=journal.protected
   const k=protectedMode?vault.read(journal.recovery):null
   const time=Date.now()
   const versions=sets.map(s=>entries(s)).filter(s=>s.length).map(s=>JSON.stringify(s))
   tail=tail.then(()=>transaction(scope,list=>{
    let changed=false
    // Upgrade local history along with the main journal, including on a second device.
    if(k){
     for(const item of list)if(!item.sealed){
      item.data=vault.seal(k,context(scope),item.data);item.sealed=true;changed=true
     }
    }else if(scope!=='guest'&&localStorage.getItem('ritm.user.'+scope.slice(8))?.startsWith('E1.'))return false
    for(const json of versions){
     const latest=list[0]
     if(latest&&latest.sealed===!!k){
      try{if((k?vault.open(k,context(scope),latest.data):latest.data)===json)continue}catch{}
     }
     list.unshift({time,sealed:!!k,data:k?vault.seal(k,context(scope),json):json})
     if(list.length>10)list.length=10
     changed=true
    }
    return changed
   })).then(()=>failed.delete(scope)).catch(()=>{failed.add(scope);if(scope===journal.scope)window.ritmHealth?.note('backup')})
  }catch{failed.add(journal.scope);window.ritmHealth?.note('backup')}
  return tail
 }
 function button(title,fn,style='on',parent=body){
  const el=document.createElement('button')
  el.type='button';el.className=style;el.textContent=title
  el.onclick=()=>{if(valid())fn()}
  parent.append(el);return el
 }
 function text(value,tag='p',parent=body){
  const el=document.createElement(tag);el.textContent=value;parent.append(el);return el
 }
 function clear(){
  generation++;msg.textContent='';body.replaceChildren();dialog.scrollTop=0
 }
 const stamp=time=>new Date(time).toLocaleString('ru-RU',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',second:'2-digit'})
 function info(s){msg.textContent=s}
 async function home(){
  clear()
  const ticket=generation
  text('Автоматические копии','h4')
  text('Здесь хранятся до 10 последних непустых версий записей. При очистке данных сайта на этом устройстве копии исчезнут.')
  const history=document.createElement('div')
  const settings=document.createElement('details')
  settings.id='recoverySettings'
  body.append(history,settings)
  text('Дополнительные настройки','summary',settings)
  text(journal.protected?'Файл зашифрован и откроется в этом же аккаунте. Храни резервный ключ отдельно.':'Файл содержит записи без шифрования. Храни его в безопасном месте.','p',settings)
  button('Сохранить текущие записи в файл',download,'active',settings).disabled=!notes.length
  button('Открыть файл копии',()=>backup.click(),'on',settings).id='pickBackup'
  settings.ontoggle=()=>{if(settings.open)settings.scrollIntoView({block:'nearest'})}
  try{
   await tail
   if(ticket!==generation||!valid())return
   const list=await transaction(owner)
   if(ticket!==generation||!valid())return
   if(journal.protected&&list.some(i=>!i.sealed))info('Есть старые незашифрованные копии. Освободи место и открой приложение снова.')
   else if(failed.has(owner))info('Не удалось обновить автоматическую копию. Сохрани файл в дополнительных настройках.')
   if(!list.length)text('Копии появятся после сохранения записей.','p',history)
   for(const [i,item] of list.entries()){
    const btn=button(stamp(item.time),()=>inspect(item),'version',history)
    const hint=document.createElement('small')
    hint.textContent=i?'Версия −'+i+' ›':'Последняя ›'
    btn.append(hint)
   }
  }catch{if(ticket===generation)info('Локальные копии недоступны. Файлы доступны в дополнительных настройках.')}
 }
 function open(){
  if(!journal.available)return
  owner=journal.scope
  dialog.showModal();home()
 }
 async function download(){
  const ticket=generation
  try{
   if(!notes.length)return info('Нет записей для сохранения.')
   const items=entries(notes),time=Date.now()
   const payload=journal.protected?
    {ritm:2,time,sealed:true,data:vault.seal(vault.read(journal.recovery),context(owner),JSON.stringify(items))}:
    {ritm:2,time,sealed:false,items}
   const file=new File([JSON.stringify(payload)],'ritm-'+today+'-'+time+'.json',{type:'application/json'})
   if(navigator.canShare?.({files:[file]})){
    try{await navigator.share({files:[file]});return}catch(e){if(e.name==='AbortError'||ticket!==generation)return}
   }
   const a=document.createElement('a')
   a.href=URL.createObjectURL(file);a.download=file.name
   document.body.append(a);a.click();a.remove()
   setTimeout(()=>URL.revokeObjectURL(a.href),60000)
   info('Проверь файл в загрузках.')
  }catch{if(ticket===generation)info('Не удалось сохранить файл. Проверь свободное место.')}
 }
 function inspect(item){
  if(!valid())return
  try{
   if(!item.sealed)return preview(JSON.parse(item.data),false)
   if(journal.protected){
    try{return preview(JSON.parse(vault.open(vault.read(journal.recovery),context(owner),item.data)),true)}catch{}
   }
   clear()
   text('Нужен ключ, действовавший при создании копии. Открой её в том же аккаунте.')
   const field=document.createElement('input')
   field.type='password';field.placeholder='Вставь резервный ключ';field.autocomplete='off'
   field.maxLength=128;body.append(field)
   button('Открыть копию',()=>{
    try{preview(JSON.parse(vault.open(vault.read(field.value),context(owner),item.data)),true)}
    catch{info('Проверь ключ, аккаунт и целостность файла.')}
   },'active')
   button('Назад',home)
  }catch{info('Не удалось прочитать копию. Выбери другую.')}
 }
 backup.onchange=async()=>{
  const file=backup.files[0],ticket=generation
  backup.value=''
  if(!file||!valid())return
  if(file.size>32*1024*1024)return info('Файл больше 32 МБ.')
  try{
   const data=JSON.parse(await file.text())
   if(ticket!==generation||!valid())return
   if(data.ritm===2&&data.sealed===true&&typeof data.data==='string')inspect(data)
   else if(data.ritm===1||data.ritm===2&&data.sealed===false)preview(data.items,false)
   else throw Error()
  }catch{if(ticket===generation)info('Файл повреждён или имеет другой формат. Записи не изменены.')}
 }
 // Compare by text and planned date. Preserve the current checkbox and duplicate multiplicity.
 function missing(items){
  const keyOf=n=>JSON.stringify([n.d,n.b[0].v])
  const counts=new Map()
  for(const n of entries(notes))counts.set(keyOf(n),(counts.get(keyOf(n))||0)+1)
  return items.filter(n=>{
   const k=keyOf(n),left=counts.get(k)||0
   if(left)counts.set(k,left-1)
   return !left
  })
 }
 function preview(raw,sealed){
  const items=entries(raw),add=missing(items)
  const snapshot=JSON.stringify(notes)
  clear()
  text('Предпросмотр','h4')
  text('В копии — '+items.length+'. Совпадают по дате и тексту — '+(items.length-add.length)+'.')
  if(!add.length){text('Добавлять нечего. Текущие записи сохранены.');button('Назад',home);return}
  text('Выбери записи. Они добавятся отдельно, текущие останутся на месте.')
  if(sealed&&!journal.protected)text('Внимание! В этом профиле восстановленные записи будут храниться без шифрования.')
  const list=document.createElement('div')
  list.id='restoreList'
  const checks=add.map(n=>{
   const line=document.createElement('label'),box=document.createElement('input')
   const title=document.createElement('span'),sub=document.createElement('small')
   box.type='checkbox';box.checked=true
   title.textContent=n.b[0].v
   sub.textContent=fmt(n.d,{dateStyle:'long'})+(n.b[0].done?' · Выполнено':'')
   title.append(sub);line.append(box,title);list.append(line)
   return box
  })
  body.append(list)
  const all=button('Снять выделение',()=>{
   const select=!checks.every(x=>x.checked)
   for(const box of checks)box.checked=select
   update()
  })
  const apply=button('Восстановить',()=>{
   if(snapshot!==JSON.stringify(notes)){preview(raw,sealed);info('Список изменился. Проверь выбор ещё раз.');return}
   const selection=add.filter((n,i)=>checks[i].checked)
   if(!selection.length)return
   if(!commitEdit(()=>{notes=structuredClone(selection).concat(notes)})){
    info('Не удалось сохранить. Проверь свободное место и другие вкладки.');return
   }
   render();clear()
   text('Восстановлено записей — '+selection.length+'.','h4')
   text('Записи доступны на своих датах и в разделе «Все дела».')
   button('Готово',dismiss,'active')
  },'active')
  apply.id='applyRestore'
  function update(){
   const count=checks.filter(x=>x.checked).length
   apply.disabled=!count;apply.textContent='Восстановить · '+count
   all.textContent=count===checks.length?'Снять выделение':'Выбрать все'
  }
  list.onchange=update;update()
  button('Назад',home)
 }
 async function erase(id){
  const scope='account:'+id
  await tail
  await transaction(scope,'erase')
  failed.delete(scope)
 }
 return {open,dismiss,capture,erase,get failed(){return failed.has(journal.scope)}}
})()
