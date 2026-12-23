(()=>{
 const project='6b2ae757003bbfa07b14',endpoint='https://fra.cloud.appwrite.io/v1'
 if(!project||!endpoint||!window.RitmSDK)return
 const {Client,Account,ID}=RitmSDK
 const api=new Account(new Client().setEndpoint(endpoint).setProject(project))
 const dialog=document.querySelector('#profile')
 let user=null,token='',busy=false,checked=false
 dialog.innerHTML=`
 <h3 id="guestHeading" tabindex="-1" autofocus>Вход по почте</h3>
 <button id="editName" type="button" aria-label="Изменить имя"><span></span>
 <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#cdf18b" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M4 16 16.5 3.5a2.83 2.83 0 0 1 4 4L8 20l-5 1zM14 6l4 4"/></svg></button>
 <p id="info"></p>
 <form id="login" autocomplete="off">
 <label>Электронная почта<input type="email" required autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="254"></label>
 <button class="active">Получить код</button>
 </form>
 <form id="verify" hidden>
 <label>Код из письма<input autocomplete="one-time-code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" required></label>
 <button class="active">Войти</button>
 <button type="button" class="on">Изменить почту или запросить новый код</button>
 </form>
 <form id="person" autocomplete="off" hidden>
 <div id="nameFields" hidden>
 <label>Имя<input required autocomplete="off" spellcheck="false" maxlength="80"></label>
 <button id="saveName" class="active" hidden>Сохранить имя</button>
 <button type="button" id="cancelName">Отмена</button>
 </div>
 <button type="button" id="logout" class="on">Выйти на этом устройстве</button>
 </form>
 <p role="status"></p>
 <small id="syncHint"></small>
 <button id="leave"></button>`
 const find=s=>dialog.querySelector(s)
 const login=find('#login'),verify=find('#verify'),person=find('#person'),msg=find('[role=status]')
 const input=f=>f.querySelector('input,[role=textbox]')
 // Keep the native mobile keyboard. Desktop browsers may ignore autocomplete=off.
 if(matchMedia('(pointer:fine)').matches && 'contentEditable' in document.body){
  for(const form of [login,person]){
   const original=input(form)
   const box=document.createElement('span')
   try{box.contentEditable='plaintext-only'}catch{continue}
   box.setAttribute('role','textbox')
   box.setAttribute('aria-label',original.parentElement.textContent.trim())
   box.setAttribute('aria-required','true')
   box.spellcheck=false
   box.style.cssText='display:block;white-space:pre;overflow:auto;scrollbar-width:none;padding:10px;background:#111216;border-radius:10px;margin:5px 0;cursor:text;min-height:44px'
   Object.defineProperty(box,'value',{get:()=>box.textContent.replace(/[\r\n]+/g,' ').trim(),set:v=>{box.textContent=v}})
   box.onkeydown=e=>{
    if(e.key==='Enter'&&!e.isComposing){e.preventDefault();form.requestSubmit()}
   }
   box.oninput=()=>{msg.textContent=''}
   form.addEventListener('reset',()=>{box.value=''})
   form.addEventListener('submit',e=>{
    original.value=box.value
    if(!box.value||box.value.length>original.maxLength||!original.validity.valid){
     e.preventDefault();e.stopImmediatePropagation()
     msg.textContent=form===login?'Проверь адрес почты':'Введи имя длиной до 80 символов'
     box.focus()
    }
   },true)
   original.replaceWith(box)
  }
 }
 const editName=find('#editName'), fields=find('#nameFields'), saveName=find('#saveName')
 function resetName(){
  const name=user?.name?.trim()||''
  editName.querySelector('span').textContent=name||'Указать имя'
  editName.setAttribute('aria-label',name?'Изменить имя, '+name:'Указать имя')
  editName.hidden=!user
  find("#guestHeading").hidden=!!user
  fields.hidden=true
  input(person).value=name
  saveName.hidden=true
 }
 editName.onclick=()=>{
  editName.hidden=true
  find("#guestHeading").hidden=false
  fields.hidden=false
  input(person).focus()
 }
 find('#cancelName').onclick=()=>{resetName();msg.textContent='';editName.focus()}
 input(person).addEventListener('input',()=>{
  const name=input(person).value.trim()
  saveName.hidden=!name||name===user?.name?.trim()
 })
 window.paintAccount=()=>{
  const button=document.querySelector('.guest')
  const name=user?.name?.trim()
  button.textContent=user?(name||'Профиль'):'Войти'
  button.title=name||button.textContent
  journal.paint()
 }
 function show(){
  displaySchedule()
  login.hidden=!!user||!!token;verify.hidden=!token;person.hidden=!user
  find('h3').textContent=user?'Профиль':token?'Проверь почту':'Вход по почте'
  find('#info').textContent=user?user.email:token?'Введи 6 цифр из письма для '+input(login).value:'Appwrite отправит одноразовый код. При первом запросе создаётся аккаунт. Имя и почта хранятся в Appwrite во Франкфурте. Можно продолжить без регистрации.'
  resetName()
  find('#leave').textContent=user?'Закрыть':'Продолжить без входа'
  window.paintAccount()
 }
 async function run(action){
  if(busy)return
  busy=true;msg.textContent='Подключение…'
  const controls=dialog.querySelectorAll('form button, input, select')
  controls.forEach(el=>el.disabled=true)
  dialog.querySelectorAll('[role=textbox]').forEach(el=>el.inert=true)
  try{msg.textContent=await action()||''}
  catch(e){
   msg.textContent=e.code===429?'Слишком много попыток. Попробуй позже.':token&&[400,401].includes(e.code)?'Проверь код или запроси новый.':'Не удалось подключиться. Проверь интернет и повтори попытку.'
  }finally{busy=false;dialog.querySelectorAll('[role=textbox]').forEach(el=>el.inert=false);controls.forEach(el=>el.disabled=false);lockSchedule()}
 }
 async function restore(){
  try{user=await api.get()}catch(e){if(e.code!==401)throw e;user=null}
  checked=true;token='';journal.connect(api,user);show()
 }
 login.onsubmit=e=>{e.preventDefault();run(async()=>{
  if(!checked)await restore()
  if(user)return
  const result=await api.createEmailToken({email:input(login).value.trim(),userId:ID.unique()})
  token=result.$id;input(verify).value='';show()
 })}
 verify.onsubmit=e=>{e.preventDefault();run(async()=>{
  await api.createSession({tokenId:token,secret:input(verify).value})
  checked=false;token='';login.reset();verify.reset();show();await restore()
 })}
 person.onsubmit=e=>{e.preventDefault();if(fields.hidden||saveName.hidden)return;run(async()=>{
  const name=input(person).value.trim()
  if(!name)return 'Введи имя'
  user=await api.updateName({name});show();dialog.close();return ''
 })}
 find('#verify [type=button]').onclick=()=>{token='';verify.reset();msg.textContent='';show()}
 find('#logout').onclick=()=>run(async()=>{
  if(supported)await unsubscribeLocal()
  try{await api.deleteSession({sessionId:'current'})}catch(e){if(e.code!==401)throw e}
  user=null;journal.connect(api,null);show()
 })
 const digest=document.createElement('details')
 digest.hidden=true
 const hours=Array.from({length:24},(_,i)=>String(i).padStart(2,'0'))
 const choices=hours.map((h,i)=>`<option value="${h}">${h}:00–${hours[(i+1)%24]}:00</option>`).join('')
 digest.id='digest'
 digest.innerHTML=`<summary><svg aria-hidden="true" viewBox="0 0 32 32" width="32" height="32">
 <rect width="32" height="32" rx="10" fill="#cdf18b"/>
 <path fill="#17191d" d="M16 5a1.5 1.5 0 0 1 1.5 1.5V7a7 7 0 0 1 5.5 7c0 3 1 4.1 2.2 6a1.4 1.4 0 0 1-1.2 2H8a1.4 1.4 0 0 1-1.2-2C8 18.1 9 17 9 14a7 7 0 0 1 5.5-7v-.5A1.5 1.5 0 0 1 16 5M13 24a3 3 0 0 0 6 0Z"/></svg>
 Уведомления</summary>
 <form id="schedule">
 <label class="row">На этом устройстве<input type="checkbox" aria-label="Уведомления на этом устройстве"></label>
 <small>В пустые дни уведомлений нет.</small>
 <label class="row"><span></span><select>${choices}</select></label>
 <label class="row"><span></span><select>${choices}</select></label>
 </form><p role="status"></p>`
 find('#leave').before(digest)
 const schedule=digest.querySelector('form'),[am,pm]=schedule.querySelectorAll('select')
 const toggleDigest=schedule.querySelector('input')
 const info=digest.querySelector('p')
 const zone=Intl.DateTimeFormat().resolvedOptions().timeZone
 const pub='BBT9C28AZpOKaXoaqvXdVvd7dv5T4Rdtwf6bsQEncWhRyLnnuGSqLhADTi58CmF9yHPSg1C2rMg2kIXkFowjAp8'
 let device=localStorage.ritmDevice
 if(!device)localStorage.ritmDevice=device=crypto.randomUUID()
 const supported='PushManager' in window&&'Notification' in window&&'serviceWorker' in navigator
 function updatePeriods(){
  for(const [i,select] of [am,pm].entries()){
   const hour=Number(select.value)
   const period=hour<6?'Ночь':hour<10?'Утро':hour<17?'День':'Вечер'
   select.previousElementSibling.textContent=period
   select.setAttribute('aria-label',period+', уведомление '+(i+1))
  }
 }
 function displaySchedule(){
  digest.hidden=!user
  const cfg=user?.prefs.ritm_digest
  toggleDigest.checked=cfg?.device===device
  am.value=cfg?.am||'09'
  pm.value=cfg?.pm||'18'
  updatePeriods()
  info.textContent=!supported?'На iPhone открой приложение с экрана «Домой» (iOS 16.4 или новее).':''
  if(supported&&toggleDigest.checked&&am.value===pm.value)info.textContent='При совпадении времени придёт одна сводка.'
  lockSchedule()
 }
 function lockSchedule(){
  toggleDigest.disabled=busy||!supported
  am.disabled=pm.disabled=busy||!toggleDigest.checked
 }
 async function configure(off,timeOnly=false){
  if(busy)return
  updatePeriods()
  busy=true
  lockSchedule()
  info.textContent='Сохраняю…'
  try{
   let sub=user.prefs.ritm_digest?.sub
   if(!off&&!timeOnly){
    if(await Notification.requestPermission()!=='granted'){info.textContent='Разреши уведомления в настройках устройства.';return}
    const reg=await navigator.serviceWorker.ready
    sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:Uint8Array.from(atob(pub.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0))})
   }
   const cfg=off?null:{device,am:am.value,pm:pm.value,zone,sub:timeOnly?sub:sub.toJSON()}
   user=await journal.setDigest(cfg)
   displaySchedule()
   if(timeOnly)return
   if(off){
    if(supported)await unsubscribeLocal()
   }else{
    const reg=await navigator.serviceWorker.ready
    await reg.showNotification('Ритм жизни',{body:'Сводки включены на '+am.selectedOptions[0].text+' и '+pm.selectedOptions[0].text+'.',icon:'./bell-192.png',tag:'ritm-test'})
   }
  }catch{info.textContent='Не удалось завершить настройку. Проверь интернет, разрешения и повтори.'}
  finally{
   busy=false
   const message=info.textContent
   displaySchedule()
   if(message)info.textContent=message
  }
 }
 async function unsubscribeLocal(){
  const reg=await navigator.serviceWorker.getRegistration()
  const sub=await reg?.pushManager?.getSubscription()
  if(sub)await sub.unsubscribe()
 }
 schedule.onsubmit=e=>e.preventDefault()
 toggleDigest.onchange=()=>configure(!toggleDigest.checked)
 am.onchange=pm.onchange=()=>configure(false,true)
 dialog.addEventListener('close',()=>{digest.open=false})
 find('#leave').onclick=()=>dialog.close()
 dialog.onclose=()=>{input(verify).value='';resetName()}
 window.retryAccount=()=>run(restore)
 show();run(restore)
})()
