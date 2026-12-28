function setupErasure({api,security,current,detach,unsubscribe}){
 const open=document.createElement('button')
 open.id='eraseOpen';open.type='button';open.textContent='Удалить аккаунт'
 security.append(open)
 const box=document.createElement('dialog')
 box.id='erase';box.setAttribute('aria-labelledby','eraseTitle')
 box.innerHTML=`<form autocomplete="off">
 <h3 id="eraseTitle">Удалить аккаунт?</h3>
 <p id="eraseAddress"></p>
 <div id="eraseWarning">
 <p>Будут удалены все записи, резервные копии в приложении, уведомления и профиль. Восстановить их по ключу не получится.</p>
 <p>Сеансы на других устройствах завершатся. Локальные копии на них и файлы, сохранённые вручную, могут остаться.</p>
 <p id="erasePending" hidden>Есть несинхронизированные записи. Они тоже будут удалены с этого устройства.</p>
 <button type="button" class="active" id="eraseSend">Получить код на почту</button></div>
 <div id="eraseVerify" hidden>
 <label>Код из письма<input type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" placeholder="6 цифр" required disabled></label>
 <small>Никому не сообщай код. Удаление необратимо.</small>
 <button type="button" id="eraseConfirm" disabled>Удалить аккаунт и все данные</button>
 <button type="button" class="on" id="eraseAgain">Запросить новый код</button></div>
 <p role="status" aria-live="polite"></p>
 <button type="button" id="eraseCancel" autofocus>Отмена</button>
 </form>`
 document.body.append(box)
 const el=s=>box.querySelector(s),code=el('input'),confirm=el('#eraseConfirm'),cancel=el('#eraseCancel')
 const msg=el('[role=status]'),warning=el('#eraseWarning'),verify=el('#eraseVerify')
 let owner='',challenge='',busy=false,finished=false
 function controls(){
  for(const b of box.querySelectorAll('button'))b.disabled=busy
  code.disabled=busy||!challenge
  confirm.disabled=code.disabled||!/^\d{6}$/.test(code.value)
 }
 function reset(){
  challenge='';code.value='';msg.textContent=''
  warning.hidden=false;verify.hidden=true;finished=false;cancel.textContent='Отмена'
  el('#eraseTitle').textContent='Удалить аккаунт?'
  controls()
 }
 open.onclick=()=>{
  const me=current()
  if(!me||busy)return
  reset();owner=me.$id
  el('#eraseAddress').textContent=me.email
  el('#erasePending').hidden=!journal.pending()
  box.showModal()
 }
 code.oninput=()=>{code.value=code.value.replace(/[^0-9]/g,'').slice(0,6);controls()}
 box.oncancel=e=>{if(busy||finished)e.preventDefault()}
 cancel.onclick=()=>{if(finished)location.reload();else if(!busy)box.close()}
 box.onclose=()=>{code.value='';owner=challenge='';el('#eraseAddress').textContent=''}
 async function clean(me){
  const id=me.$id
  const localPush=me.prefs?.ritm_digest?.device===localStorage.ritmDevice&&!!localStorage.ritmDevice
  detach()
  const jobs=[vault.forget(id),rescueUI.erase(id)]
  if(localPush)jobs.push(unsubscribe())
  const results=await Promise.allSettled(jobs)
  for(const prefix of ['ritm.user.','ritm.pending.','ritm.lock.','ritm.primary.','ritm.digestCleanup.'])
   localStorage.removeItem(prefix+id)
  for(const name of ['ritm.active','ritm.disableTrial'])if(localStorage.getItem(name)===id)localStorage.removeItem(name)
  if(results.some(r=>r.status==='rejected'))throw Error('cleanup')
 }
 async function act(action){
  const me=current()
  if(busy||finished||!me||owner!==me.$id||!box.open)return
  if(!navigator.onLine){msg.textContent='Для удаления нужен интернет.';return}
  const send=action==='request'
  if(!send&&(!challenge||confirm.disabled))return
  // A resend may replace the server ticket even if the response is lost.
  if(send){challenge='';code.value=''}
  busy=true;controls()
  msg.textContent=send?'Отправляем код…':'Проверяем код…'
  try{
   const client=api.client
   const body={action,account:owner}
   if(!send)Object.assign(body,{challenge,code:code.value})
   const result=await client.call('post',new URL(client.config.endpoint+'/functions/ritm-erase/executions'),
    {'X-Appwrite-Project':client.config.project,'content-type':'application/json',accept:'application/json'},
    {async:false,method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)})
   if(current()?.$id!==owner||!box.open)return
   if(result.responseStatusCode!==200)throw Error('server')
   const data=JSON.parse(result.responseBody)
   if(['partial','uncertain','unavailable','mail-no-id','save-failed'].includes(data.state))window.ritmHealth?.note('erase')
   if(send&&data.state==='sent'&&data.challenge){
    challenge=data.challenge;code.value='';warning.hidden=true;verify.hidden=false
    el('#eraseTitle').textContent='Подтверди удаление'
    msg.textContent='Код отправлен. Введи его в течение 10 минут.'
   }else if(!send&&['deleted','queued','partial'].includes(data.state)){
    finished=true;challenge='';code.value='';verify.hidden=true;warning.hidden=true
    el('#eraseTitle').textContent=data.state==='deleted'?'Аккаунт удалён':data.state==='partial'?'Очистка не завершена':'Удаление началось'
    el('#eraseAddress').textContent=''
    msg.textContent=data.state==='deleted'?'Облачные данные удалены.':data.state==='partial'?'Аккаунт удалён. Для завершения очистки обратись в поддержку.':'Сервер продолжит очистку автоматически.'
    cancel.textContent='Закрыть'
    try{await clean(me);msg.textContent+=' Данные аккаунта на этом устройстве очищены.'}
    catch{msg.textContent+=' Не удалось полностью очистить это устройство. Проверь данные сайта и разрешения уведомлений.'}
   }else if(data.state==='invalid'){code.value='';msg.textContent='Код неверный или устарел. Проверь письмо или запроси новый код.'}
   else if(send&&['mail-no-id','save-failed'].includes(data.state))msg.textContent='Письмо могло прийти, но приложение не смогло подготовить проверку. Через минуту запроси новый код.'
   else if(data.state==='uncertain'){challenge='';code.value='';msg.textContent='Сервер не подтвердил результат. Проверь состояние аккаунта перед повтором.'}
   else if(data.state==='wait')msg.textContent='Подожди минуту перед повторным запросом.'
   else if(data.state==='login')msg.textContent='Войди заново и подтверди почту.'
   else throw Error('server')
  }catch{if(navigator.onLine)window.ritmHealth?.note('erase');msg.textContent=send?'Не удалось подтвердить отправку. Попробуй позже.':'Нет подтверждения от сервера. Проверь состояние аккаунта перед повтором.'}
  finally{busy=false;controls();if(challenge)code.focus();else if(!verify.hidden)el('#eraseAgain').focus();else cancel.focus()}
 }
 el('#eraseSend').onclick=el('#eraseAgain').onclick=()=>act('request')
 el('form').onsubmit=e=>e.preventDefault()
 confirm.onclick=()=>act('confirm')
}
