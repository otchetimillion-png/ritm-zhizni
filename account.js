(()=>{
 const project='6b2ae757003bbfa07b14',endpoint='https://fra.cloud.appwrite.io/v1'
 if(!project||!endpoint||!window.RitmSDK)return
 const {Client,Account,ID}=RitmSDK
 const api=new Account(new Client().setEndpoint(endpoint).setProject(project))
 const dialog=document.querySelector('#profile')
 let user=null,token='',busy=false,checked=false
 dialog.innerHTML=`
 <h3 id="guestHeading" tabindex="-1" autofocus>Вход по почте</h3>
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
 <label>Имя<input required autocomplete="off" spellcheck="false" maxlength="80"></label>
 <button class="active">Сохранить имя</button>
 <button type="button" class="on">Выйти на этом устройстве</button>
 </form>
 <p role="status"></p>
 <small id="syncHint"></small><button class="on" id="moveGuest" hidden>Перенести записи с устройства</button>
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
 window.paintAccount=()=>{
  const button=document.querySelector('.guest')
  const name=user?.name?.trim()
  button.textContent=user?(name||'Профиль'):'Войти'
  button.title=name||button.textContent
  journal.paint()
 }
 function show(){
  login.hidden=!!user||!!token;verify.hidden=!token;person.hidden=!user
  find('h3').textContent=user?'Профиль':token?'Проверь почту':'Вход по почте'
  find('#info').textContent=user?user.email:token?'Введи 6 цифр из письма для '+input(login).value:'Appwrite отправит одноразовый код. При первом запросе создаётся аккаунт. Имя и почта хранятся в Appwrite во Франкфурте. Можно продолжить без регистрации.'
  input(person).value=user?.name||''
  find('#leave').textContent=user?'Закрыть':'Продолжить без входа'
  window.paintAccount()
 }
 async function run(action){
  if(busy)return
  busy=true;msg.textContent='Подключение…'
  const controls=dialog.querySelectorAll('form button, input')
  controls.forEach(el=>el.disabled=true)
  dialog.querySelectorAll('[role=textbox]').forEach(el=>el.inert=true)
  try{msg.textContent=await action()||''}
  catch(e){
   msg.textContent=e.code===429?'Слишком много попыток. Попробуй позже.':token&&[400,401].includes(e.code)?'Проверь код или запроси новый.':'Не удалось подключиться. Проверь интернет и повтори попытку.'
  }finally{busy=false;dialog.querySelectorAll('[role=textbox]').forEach(el=>el.inert=false);controls.forEach(el=>el.disabled=false)}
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
 person.onsubmit=e=>{e.preventDefault();run(async()=>{
  const name=input(person).value.trim()
  if(!name)return 'Введи имя'
  user=await api.updateName({name});show();dialog.close();return ''
 })}
 find('#verify [type=button]').onclick=()=>{token='';verify.reset();msg.textContent='';show()}
 find('#person [type=button]').onclick=()=>run(async()=>{
  try{await api.deleteSession({sessionId:'current'})}catch(e){if(e.code!==401)throw e}
  user=null;journal.connect(api,null);show()
 })
 const backups=document.querySelector('details')
 find('#leave').before(backups)
 backups.hidden=false
 dialog.addEventListener('close',()=>{backups.open=false})
 find('#leave').onclick=()=>dialog.close()
 dialog.onclose=()=>{input(verify).value='';input(person).value=user?.name||''}
 find('#moveGuest').onclick=()=>journal.importGuest()
 window.retryAccount=()=>run(restore)
 show();run(restore)
})()
