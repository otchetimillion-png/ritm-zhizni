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
 <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--ink)" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M4 16 16.5 3.5a2.83 2.83 0 0 1 4 4L8 20l-5 1zM14 6l4 4"/></svg></button>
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
   box.style.cssText='display:block;white-space:pre;overflow:auto;scrollbar-width:none;padding:10px;background:var(--field);border-radius:10px;margin:5px 0;cursor:text;min-height:44px'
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
  updateProfile()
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
 async function run(action,auth=false){
  if(busy)return
  busy=true;msg.textContent='Подключение…'
  const controls=dialog.querySelectorAll('form button, input, select, #logout')
  controls.forEach(el=>el.disabled=true)
  dialog.querySelectorAll('[role=textbox]').forEach(el=>el.inert=true)
  try{msg.textContent=await action()||''}
  catch(e){
   if((auth||action===restore)&&navigator.onLine&&![400,401].includes(e.code))window.ritmHealth?.note('auth')
   msg.textContent=e.code===429?'Слишком много попыток. Попробуй позже.':token&&[400,401].includes(e.code)?'Проверь код или запроси новый.':'Не удалось подключиться. Проверь интернет и повтори попытку.'
  }finally{busy=false;dialog.querySelectorAll('[role=textbox]').forEach(el=>el.inert=false);controls.forEach(el=>el.disabled=false);lockSchedule()}
 }
 async function restore(){
  let restored
  try{restored=await api.get()}catch(e){if(e.code!==401)throw e;restored=null}
  if(editor.open)await new Promise(resolve=>editor.addEventListener('close',resolve,{once:true}))
  user=restored
  checked=true;token='';journal.connect(api,user);show()
 }
 login.onsubmit=e=>{e.preventDefault();run(async()=>{
  if(!checked)await restore()
  if(user)return
  const result=await api.createEmailToken({email:input(login).value.trim(),userId:ID.unique()})
  token=result.$id;input(verify).value='';show()
 },true)}
 verify.onsubmit=e=>{e.preventDefault();run(async()=>{
  await api.createSession({tokenId:token,secret:input(verify).value})
  checked=false;token='';login.reset();verify.reset();show();await restore()
 },true)}
 person.onsubmit=e=>{e.preventDefault();if(fields.hidden||saveName.hidden)return;run(async()=>{
  const name=input(person).value.trim()
  if(!name)return 'Введи имя'
  user=await api.updateName({name});show();dialog.close();return ''
 })}
 find('#verify [type=button]').onclick=()=>{token='';verify.reset();msg.textContent='';show()}
 find('#logout').onclick=()=>run(async()=>{
  if(journal.pending()&&!confirm('Синхронизация ещё не подтверждена. Изменения могут остаться только на этом устройстве. Всё равно выйти?'))return ''
  if(journal.protected&&!journal.locked&&!confirm('После выхода понадобится резервный ключ или другое доверенное устройство. Выйти?'))return ''
  if(supported)await unsubscribeLocal()
  try{await api.deleteSession({sessionId:'current'})}catch(e){if(e.code!==401)throw e}
  const previous=user.$id
  user=null;journal.connect(api,null);show()
  try{await vault.forget(previous)}catch{return 'Не удалось удалить ключ. Очисти данные сайта на этом устройстве.'}
 })
 const digest=document.createElement('details')
 digest.hidden=true
 const hours=Array.from({length:24},(_,i)=>String(i).padStart(2,'0'))
 const choices=hours.map((h,i)=>`<option value="${h}">${h}:00–${hours[(i+1)%24]}:00</option>`).join('')
 digest.id='digest'
 digest.innerHTML=`<summary><svg aria-hidden="true" viewBox="0 0 32 32" width="32" height="32">
 <rect width="32" height="32" rx="10" fill="var(--accent)"/>
 <path fill="#17191d" d="M16 5a1.5 1.5 0 0 1 1.5 1.5V7a7 7 0 0 1 5.5 7c0 3 1 4.1 2.2 6a1.4 1.4 0 0 1-1.2 2H8a1.4 1.4 0 0 1-1.2-2C8 18.1 9 17 9 14a7 7 0 0 1 5.5-7v-.5A1.5 1.5 0 0 1 16 5M13 24a3 3 0 0 0 6 0Z"/></svg>
 Уведомления</summary>
 <form id="schedule">
 <label class="row">На этом устройстве<input type="checkbox" aria-label="Уведомления на этом устройстве"></label>
 <small>В пустые дни уведомлений нет.</small>
 <small id="digestPrivacy" hidden>Для сводок сервер получит расписание, данные push-подписки, даты и количество дел. Текст останется зашифрованным.</small>
 <label class="row"><span></span><select>${choices}</select></label>
 <label class="row"><span></span><select>${choices}</select></label>
 </form><p role="status"></p>
 <div class="inset" id="digestTest">
 <small id="digestState" role="status" style="overflow-wrap:anywhere"></small>
 <button type="button" class="on">Проверить сводку</button>
 <small>Проверяет запись в базе. Уведомление на телефон не отправляется.</small>
 </div>`
 find('#leave').before(digest)
 const digestTest=digest.querySelector('#digestTest')
 const checkButton=digestTest.querySelector('button')
 function showDigestState(){
  digestTest.querySelector('#digestState').textContent=journal.digestStatus||'Сводка ещё не проверена.'
 }
 window.addEventListener('ritm-digest-status',showDigestState)
 checkButton.onclick=()=>journal.checkDigest()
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
  digest.hidden=!user||journal.locked
  const cfg=user?.prefs.ritm_digest
  toggleDigest.checked=cfg?.device===device
  showDigestState()
  am.value=cfg?.am||'09'
  pm.value=cfg?.pm||'18'
  updatePeriods()
  info.textContent=!supported?'На iPhone открой приложение с экрана «Домой» (iOS 16.4 или новее).':''
  if(supported&&toggleDigest.checked&&am.value===pm.value)info.textContent='При совпадении времени придёт одна сводка.'
  lockSchedule()
 }
 window.refreshDigest=(owner,cfg)=>{
  if(busy||user?.$id!==owner||JSON.stringify(user.prefs.ritm_digest)===JSON.stringify(cfg))return
  const previous=user.prefs.ritm_digest
  user.prefs.ritm_digest=cfg
  if(['device','am','pm'].some(k=>previous?.[k]!==cfg?.[k]))displaySchedule()
 }
 function lockSchedule(){
  checkButton.disabled=busy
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
  }catch(e){if(navigator.onLine&&e.name!=='NotAllowedError')window.ritmHealth?.note('push');info.textContent=e.message==='limit'?'В облаке недостаточно места для сводок.':'Не удалось завершить настройку. Проверь интернет, разрешения и повтори.'}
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
 // Newest first. Continue sequential integer versions.
 const releases=[
  ['49','2026-12-28','Диагностика работы приложения. В отчёте сохраняются день и тип сбоя без текста записей, почты и кодов.'],
  ['48','2026-12-28','Приложение автоматически сверяет записи и настройки уведомлений при переносе. В отчёт входят только количества, статусы и время проверки.'],
  ['47','2026-12-28','В разделе «Безопасность» можно удалить аккаунт и записи по коду из письма.'],
  ['46','2026-12-26','Настройки доставки сводок сохраняются отдельно от записей и почты.'],
  ['45','2026-12-26','При открытии приложения записи и расписание уведомлений автоматически копируются в новую базу.'],
  ['44','2026-12-25','В уведомлениях можно проверить сохранение сводки и узнать причину сбоя.'],
  ['43','2026-12-25','Сводки используют счётчики из новой базы. Текст задач в них не попадает.'],
  ['42','2026-12-25','Приложение сообщает статус перехода на новую базу без текста и количества записей.'],
  ['41','2026-12-24','Начали автоматический переход на новую базу для всех аккаунтов. Сохранили резервную копию в прежнем хранилище.'],
  ['40','2026-12-24','Начали переход на новую базу. Добавили проверку полноты записей при восстановлении и защиту от одновременных правок.'],
  ['39','2026-12-24','Начали пробное чтение из новой базы и проверку одновременных правок на двух устройствах.'],
  ['38','2026-12-23','Начали перенос записей в новую базу. Прежняя синхронизация продолжает работать.'],
  ['37','2026-12-23','В восстановлении записей перенесли работу с файлами в дополнительные настройки.'],
  ['36','2026-12-23','Добавили автоматические копии на устройстве, выборочное восстановление и сохранение в файл.'],
  ['35','2026-12-23','При ошибке сохранения текст остаётся в редакторе. Добавили повтор синхронизации и раздельное сохранение текста, даты и галочки.'],
  ['34','2026-12-23','Обновили гирлянду, добавили шапку на эмблему и ёлку рядом с датой.'],
  ['33','2026-12-23','Добавили новогоднюю гирлянду с 15 декабря по 10 января. Её можно выключить в «Оформлении».'],
  ['32','2026-12-23','Вернули сводки при шифровании. Устройство считает дела и делится только числами по датам.'],
  ['31','2026-12-23','Выделили поля ввода ключа и кодов в разделе «Безопасность».'],
  ['30','2026-12-23','Добавили добровольное сквозное шифрование записей и восстановление доступа.'],
  ['29','2026-12-23','Добавили полную историю обновлений.'],
  ['28','2026-12-23','В профиле появились статистика, настройки оформления и кнопка для отправки ссылки друзьям.'],
  ['27','2026-12-23','Подписи уведомлений меняются в зависимости от выбранного времени суток.'],
  ['26','2026-12-23','Выровняли плюс на кнопке добавления.'],
  ['25','2026-12-23','Имя стало заголовком профиля, а почта переместилась под него.'],
  ['24','2026-12-23','Редактирование имени открывается по нажатию на карандаш.'],
  ['23','2026-12-23','Убрали из профиля кнопку переноса записей с устройства.'],
  ['22','2026-12-23','Скрыли раздел резервного копирования в профиле.'],
  ['21','2026-12-23','Добавили колокольчик и галочку для включения уведомлений.'],
  ['20','2026-12-23','Появились две ежедневные сводки с выбором времени.'],
  ['19','2026-12-23','Голосовой ввод научился пропускать приветствия перед командой.'],
  ['18','2026-12-23','Голосовой ввод отделяет просьбу и дату от названия дела.'],
  ['17','2026-12-23','Теперь можно надиктовать задачу и проверить дату перед сохранением.'],
  ['16','2026-12-23','На иконке приложения появился карандаш.'],
  ['15','2026-12-23','Выполненные дела учитываются в выбранный день. Точки в календаре показывают активные задачи.'],
  ['14','2026-12-23','Переименовали «Заметки» в «Напоминания» и выделили раздел «Выполнено».'],
  ['13','2026-12-23','На телефоне и ПК появилась иконка календаря с галочкой.'],
  ['12','2026-12-23','Скрыли подсказки контактов при вводе имени и почты на ПК.'],
  ['11','2026-12-23','При открытии профиля и окна входа поля больше не активируются автоматически.'],
  ['10','2026-12-23','Отключили приближение двойным касанием и сохранили масштабирование двумя пальцами.'],
  ['9','2026-12-23','В верхней панели появилось имя пользователя.'],
  ['8','2026-12-23','Скрыли сообщения об успешной синхронизации и перенесли резервное копирование в профиль.'],
  ['7','2026-12-23','Добавили синхронизацию между устройствами и перенос гостевых записей.'],
  ['6','2026-12-23','Подключили вход по одноразовому коду из письма.'],
  ['5','2026-12-22','Добавили пояснение о хранении записей в гостевом режиме.'],
  ['4','2026-12-22','Приложение получило название «Ритм жизни».'],
  ['3','2026-12-22','Опубликовали приложение на GitHub Pages и добавили перенос записей через файл.'],
  ['2','2026-12-22','Подняли нижнюю панель выше закруглённых краёв экрана.'],
  ['1','2026-12-22','Первая версия «Ритма» с календарём, списком дел и работой без интернета.']
 ]
 const changes=document.createElement('dialog')
 changes.id='changes'
 changes.setAttribute('aria-labelledby','changesTitle')
 changes.innerHTML=`<header><h3 id="changesTitle">История обновлений</h3><button type="button" aria-label="Закрыть историю" autofocus>×</button></header><div class="changeList"></div>`
 document.body.append(changes)
 const list=changes.querySelector('.changeList')
 let lastDate=''
 for(const [version,stamp,description] of releases){
  if(lastDate!==stamp){
   list.insertAdjacentHTML('beforeend',`<time datetime="${stamp}">${fmt(stamp,{day:'numeric',month:'long',year:'numeric'})}</time>`)
   lastDate=stamp
  }
  list.insertAdjacentHTML('beforeend',`<div><strong>${version}</strong><p>${description}</p></div>`)
 }
 changes.querySelector('button').onclick=()=>changes.close()
 const menu=document.createElement('div')
 menu.id='personal'
 const icon=path=>`<svg aria-hidden="true" width="32" height="32" viewBox="0 0 32 32"><rect width="32" height="32" rx="10" fill="var(--accent)"/><path d="${path}" fill="none" stroke="#17191d" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`
 const colors=[['Салатовый','#cdf18b','#406409'],['Голубой','#93d6ff','#085e94'],['Сиреневый','#c8afff','#6736a7'],['Оранжевый','#ffb46e','#963d00']]
 menu.innerHTML=`
 <details id="rhythm"><summary>${icon('M8 23v-6m5 6V9m6 14V14m5 9V7')}Мой ритм</summary>
 <div id="stats"></div></details>
 <details id="security"><summary>${icon('M9 14V11a7 7 0 0 1 14 0v3M7 14h18v13H7zM16 19v3')}Безопасность<small id="securityState"></small></summary><div id="vaultPanel" class="inset"></div></details>
 <details id="look"><summary>${icon('M16 6a10 10 0 1 0 0 20c4 0-2-6 4-6 9 0 7-14-4-14ZM10 16h.6M13 11.5h.6M19 11.5h.6M22 16h.6')}Оформление</summary>
 <label class="row">Тема<select id="theme"><option value="dark">Тёмная</option><option value="light">Светлая</option></select></label>
 <div class="row">Акцент<div id="swatches">${colors.map(([title,c],i)=>`<button type="button" aria-label="${title}" style="--swatch:${c}"></button>`).join('')}</div></div>
 <label class="row" id="holidayRow">Новогодний декор<input id="holiday" type="checkbox" checked></label>
 <label class="row">Текст<select id="fontSize"><option value="15">Мелкий</option><option value="16">Обычный</option><option value="18">Крупный</option></select></label>
 </details>
 <button id="shareApp" type="button">${icon('M16 19V5m-5 5 5-5 5 5M11 15H8v10h16V15h-3')}Поделиться приложением</button>
 <small id="shareResult" role="status"></small>
 <details id="about"><summary>${icon('M25 16a9 9 0 1 1-18 0 9 9 0 1 1 18 0M16 15v6m0-10v.4')}О приложении</summary>
 <div class="inset"><strong>Ритм жизни · Версия ${releases[0][0]}</strong><small id="joined"></small><small id="mirrorStatus"></small><small id="trialStatus"></small>
 ${releases.slice(0,3).map(([v,,text])=>`<p>${v} · ${text}</p>`).join('')}
 <button id="openChanges" type="button" class="on">Вся история обновлений</button></div></details>`
 menu.querySelector('#openChanges').onclick=()=>{
  changes.showModal()
  list.scrollTop=0
 }
 find('#leave').before(menu)
 find('#rhythm').after(digest)
 menu.append(find('#logout'))
 const security=find('#security'),panel=find('#vaultPanel')
 const recover=document.createElement('button')
 recover.id='recoveryButton';recover.type='button';recover.textContent='Восстановление записей'
 recover.onclick=()=>rescueUI.open()
 function recoveryPlacement(){
  recover.hidden=journal.locked||!!token
  if(user){if(recover.parentElement!==security)security.append(recover)}
  else if(recover.parentElement!==dialog)find('#leave').before(recover)
 }
 let state='',candidate,pair,generation=0
 function securityView(){
  generation++;candidate=null;pair=null
  state=journal.locked?'locked':journal.protected?'on':'off'
  digest.hidden=!user||journal.locked
  find('#digestPrivacy').hidden=!journal.protected
  find('#rhythm').hidden=journal.locked
  find('#securityState').textContent={locked:'Заблокировано',on:'Включено',off:''}[state]
  panel.innerHTML=state==='locked'?`
   <strong>Разблокируй записи</strong><p>Введи резервный ключ или подтверди доступ с другого устройства. Код из письма открывает только профиль.</p>
   <label>Резервный ключ<input type="password" placeholder="Вставь ключ сюда" autocomplete="off" spellcheck="false" maxlength="128"></label>
   <button class="active" data-action="unlock">Разблокировать</button>
   <button class="on" data-action="request">Через другое устройство</button>`:
   state==='on'?`<strong>Сквозное шифрование включено</strong>
   <p>Ключ сохранён на этом устройстве. После выхода потребуется повторная разблокировка.</p>
   <button class="on" data-action="reveal">Показать резервный ключ</button>
   <button class="on" data-action="approve">Подключить устройство</button>
   <button class="danger" data-action="disable">Отключить шифрование</button>`:
   `<strong>Сквозное шифрование</strong>
   <p>Сейчас администратор сервера технически может прочитать записи. Защита зашифрует текущие и новые записи до отправки. Почта и имя останутся видны. Старые резервные копии и данные на других устройствах могут сохраниться без защиты.</p>
   <p>Сначала обнови приложение и синхронизируй записи на всех устройствах. Закрой остальные копии приложения. После включения защиты заново поставь галочку в «Уведомлениях», если хочешь получать сводки. Голосовой ввод может передавать речь сервису устройства.</p>
   <button class="active" data-action="start">Настроить защиту</button>`
 }
 const output=`<textarea readonly rows="3" aria-label="Код для копирования" spellcheck="false"></textarea><button class="on" data-action="copy">Скопировать</button>`
 const cancel='<button data-action="cancel">Назад</button>'
 const secretInput='<input type="password" placeholder="Вставь ключ сюда" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="128">'
 function message(text){
  let el=panel.querySelector('[role=status]')
  if(!el){el=document.createElement('p');el.setAttribute('role','status');panel.append(el)}
  el.textContent=text
 }
 function screen(html,code){
  panel.innerHTML=html+cancel
  if(code)panel.querySelector('textarea').value=code
  security.querySelector('summary').scrollIntoView({block:'nearest'})
 }
 panel.onclick=async e=>{
  const action=e.target.dataset.action
  if(!action||busy||!user)return
  const serial=generation
  const field=panel.querySelector('input,textarea:not([readonly])')
  const value=field?.value.trim()||''
  if(action==='cancel')return securityView()
  busy=true
  try{
   if(action==='start'){
    candidate=vault.random()
    return screen(`<strong>Сохрани резервный ключ</strong><p>Сохрани его отдельно, например в менеджере паролей. Не передавай его другим людям. Без ключа и доверенного устройства вернуть записи невозможно.</p>${output}<button class="active" data-action="confirm">Я сохранил ключ</button>`,vault.format(candidate))
   }
   if(action==='confirm')return screen(`<label>Подтверди резервный ключ${secretInput}</label><button class="active" data-action="enable">Включить шифрование</button>`)
   if(action==='reveal')return screen('<strong>Резервный ключ</strong><p>Храни его отдельно от приложения. Любой, кто имеет доступ к разблокированному профилю, может увидеть ключ.</p>'+output,journal.recovery)
   if(action==='copy'){
    const box=panel.querySelector('textarea')
    try{await navigator.clipboard.writeText(box.value);message('Скопировано. Очисти буфер обмена после использования.')}
    catch{box.select();message('Выделенный код можно скопировать вручную.')}
    return
   }
   if(action==='request'){
    const pending=await vault.request()
    if(serial!==generation)return
    pair=pending
    return screen(`<p>Перенеси запрос на своё доверенное устройство. Там выбери «Безопасность» → «Подключить устройство». Оставь это окно открытым.</p>${output}<label>Ответ с доверенного устройства<textarea rows="2" placeholder="Вставь ответ сюда" maxlength="1024" spellcheck="false"></textarea></label><button class="active" data-action="accept">Разблокировать</button>`,pair.code)
   }
   if(action==='approve')return screen(`<p>Вставь запрос только со своего нового устройства. Никогда не подтверждай запросы других людей. Ответ откроет доступ ко всем записям.</p><textarea aria-label="Запрос" placeholder="Вставь запрос сюда" rows="3" maxlength="1024" spellcheck="false"></textarea><button class="active" data-action="respond">Разрешить доступ</button>`)
   if(action==='respond'){
    const code=await journal.approve(value)
    if(serial===generation)screen('<p>Вставь этот ответ на новом устройстве.</p>'+output,code)
    return
   }
   if(action==='disable')return screen(`<p>После отключения сервер снова сможет читать записи. На других устройствах останутся локальные копии. Закрой остальные копии приложения.</p><label>Подтверди резервным ключом${secretInput}</label><button class="danger" data-action="remove">Расшифровать записи</button>`)
   const k=action==='accept'?await pair.receive(value):vault.read(value)
   if(serial!==generation)return
   if(action==='enable'&&(!candidate||!nacl.verify(k,candidate)))throw Error('key')
   const mode=action==='enable'?'enable':action==='remove'?'disable':'unlock'
   panel.inert=true;find('#leave').disabled=true
   message('Проверяем записи…')
   user=await journal.change(mode,k)
   securityView();show()
   message(mode==='unlock'&&!user.prefs.ritm_v1?'Записи восстановлены из новой базы на этом устройстве.':mode!=='disable'&&rescueUI.failed?'Записи защищены. Не удалось обновить местные копии. Старые копии могут остаться без шифрования.':mode==='disable'?'Защита отключена.':mode==='unlock'?'Записи разблокированы.':'Защита включена.')
  }catch(err){
   if(serial===generation)message(err.message==='recovery'?'Не удалось подтвердить полноту копии. Проверь интернет и повтори попытку.':err.message==='limit'?'Недостаточно места в облаке.':err.message==='key'||['respond','accept'].includes(action)?'Проверь ключ или код и попробуй снова.':'Не удалось проверить сохранение. Закрой другие копии приложения и проверь соединение.')
  }finally{busy=false;panel.inert=false;find('#leave').disabled=false}
 }
 security.addEventListener('toggle',()=>{if(!security.open)securityView()})
 dialog.addEventListener('cancel',e=>{if(panel.inert)e.preventDefault()})
 dialog.addEventListener('close',securityView)
 function updateProfile(){
  if(state!==(journal.locked?'locked':journal.protected?'on':'off'))securityView()
  digest.hidden=!user||journal.locked
  menu.hidden=!user
  recoveryPlacement()
  find('#trialStatus').textContent=journal.trialMessage||''
  find('#mirrorStatus').textContent=journal.mirrorStatus||''
  const created=user?.registration||user?.$createdAt
  find('#joined').textContent=created?'Дата регистрации — '+new Date(created).toLocaleDateString('ru-RU'):''
  if(find('#rhythm').open)updateStats()
 }
 function updateStats(){
  const now=key(new Date())
  const days=Array.from({length:7},(_,i)=>shift(now,i-6))
  const counts=days.map(()=>0)
  let month=0,total=0
  for(const n of notes)for(const task of n.b){
   if(!task.done)continue
   const d=task.at||n.d
   total++
   if(d.slice(0,7)===now.slice(0,7))month++
   const i=days.indexOf(d)
   if(i>=0)counts[i]++
  }
  const max=Math.max(1,...counts)
  find('#stats').innerHTML=`<small>Выполнено дел</small><div class="totals">
  <div>${counts.reduce((a,b)=>a+b,0)}<small>За 7 дней</small></div>
  <div>${month}<small>В этом месяце</small></div>
  <div>${total}<small>Всего</small></div></div>
  <div class="bars">${counts.map((n,i)=>`<div>${n}<div style="height:${Math.max(3,56*n/max)}px;opacity:${n?1:.18}"></div>${fmt(days[i],{weekday:'short'})}</div>`).join('')}</div>`
 }
 const holiday=find('#holiday')
 const theme=find('#theme'),size=find('#fontSize'),swatches=[...menu.querySelectorAll('#swatches button')]
 let color=0
 try{
  const prefs=JSON.parse(localStorage.ritmLook||'{}')
  holiday.checked=prefs.lights!==false
  if(prefs.theme==='light')theme.value='light'
  if(['15','16','18'].includes(prefs.size))size.value=prefs.size
  if(Number.isInteger(prefs.color)&&colors[prefs.color])color=prefs.color
 }catch{}
 function applyLook(){
  const root=document.documentElement,light=theme.value==='light'
  root.classList.toggle('light',light)
  root.classList.toggle('noLights',!holiday.checked)
  root.style.setProperty('--accent',colors[color][1])
  root.style.setProperty('--ink',colors[color][light?2:1])
  root.style.setProperty('--size',size.value+'px')
  document.querySelector('meta[name="theme-color"]').content=light?'#f4f5f7':'#101114'
  swatches.forEach((b,i)=>b.setAttribute('aria-pressed',String(color===i)))
  try{localStorage.ritmLook=JSON.stringify({color,lights:holiday.checked,size:size.value,theme:theme.value})}catch{}
 }
 holiday.onchange=theme.onchange=size.onchange=applyLook
 swatches.forEach((b,i)=>b.onclick=()=>{color=i;applyLook()})
 applyLook()
 const shareResult=find('#shareResult')
 find('#shareApp').onclick=async()=>{
  const url='https://otchetimillion-png.github.io/ritm-zhizni/'
  shareResult.textContent=''
  if(navigator.share){
   try{await navigator.share({title:'Ритм жизни',url});return}
   catch(e){if(e.name==='AbortError')return}
  }
  try{await navigator.clipboard.writeText(url);shareResult.textContent='Ссылка скопирована'}
  catch{shareResult.textContent=url}
 }
 for(const item of menu.querySelectorAll('details')){
  item.ontoggle=()=>{
   if(!item.open)return
   for(const other of menu.querySelectorAll('details'))if(other!==item)other.open=false
   if(item.id==='rhythm')updateStats()
  }
 }
 dialog.addEventListener('close',()=>{
  menu.querySelectorAll('details').forEach(item=>item.open=false)
  shareResult.textContent=''
  dialog.scrollTop=0
 })

 find('#leave').onclick=()=>dialog.close()
 dialog.onclose=()=>{input(verify).value='';resetName()}
 window.retryAccount=(automatic=false)=>{if(!busy&&!token&&(!automatic||!checked||user))return run(restore)}
 if(typeof setupErasure==="function")setupErasure({api,security,current:()=>user,unsubscribe:unsubscribeLocal,
  detach:()=>{user=null;token='';journal.connect(api,null);dialog.close();show()}})
 show();run(restore)
})()
