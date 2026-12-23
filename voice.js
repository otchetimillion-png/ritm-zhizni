(()=>{
 const months='января февраля марта апреля мая июня июля августа сентября октября ноября декабря'.split(' ')
 const week=['воскресенье','понедельник','вторник','сред[ау]','четверг','пятниц[ау]','суббот[ау]']
 function parse(text){
  const base=key(new Date())
  let value=text.trim().replace(/\s+/gu,' ')
   .replace(new RegExp('([0-9]{1,2})(?:-?(?:ое|е|го))?(?:[ ,]+там)?[ ,]+(?=(?:'+months.join('|')+'))','iu'),'$1 ')
  const days='перв втор треть четвёрт пят шест седьм восьм девят десят одиннадцат двенадцат тринадцат четырнадцат пятнадцат шестнадцат семнадцат восемнадцат девятнадцат двадцат'.split(' ')
  days.push(...days.slice(0,9).map(x=>'двадцать '+x),'тридцат','тридцать перв')
  const ordinal=new RegExp('(?<![а-яё])('+days.join('|')+')(?:ое|ого|е|его)(?= +(?:'+months.join('|')+'))','iu')
  value=value.replace(new RegExp(ordinal.source.replaceAll('четвёрт','четв[её]рт').replaceAll('треть','трет[ьи]'),'iu'),(_,stem)=>String(days.indexOf(stem.toLowerCase().replace('трети','треть').replace('четверт','четвёрт'))+1))
  const pattern=new RegExp('(?<![а-яё0-9])(?:(?:на|во?) +)?(?:(сегодня|завтра|послезавтра)|(?:(следующую|следующий|следующее) +)?('+week.join('|')+')|([0-9]{1,2})(?:-?го)? +('+months.join('|')+')(?: +([0-9]{4})(?: +года)?)?|([0-9]{1,2})[./]([0-9]{1,2})[./]([0-9]{4}))(?![а-яё0-9])','giu')
  const matches=[...value.matchAll(pattern)]
  if(matches.length!==1)return null
  const m=matches[0], lower=i=>m[i]?.toLowerCase()
  let d
  if(m[1])d=shift(base,['сегодня','завтра','послезавтра'].indexOf(lower(1)))
  else if(m[3]){
   const target=week.findIndex(w=>new RegExp(w).test(lower(3)))
   const diff=target-date(base).getDay()
   d=shift(base,m[2]?7+(target+6)%7-(date(base).getDay()+6)%7:(diff+7)%7)
  }else{
   const n=Number(m[4]||m[7]),month=m[5]?months.indexOf(lower(5)):Number(m[8])-1
   let year=Number(m[6]||m[9]||base.slice(0,4))
   let dt=new Date(year,month,n,12)
   if(!m[6]&&!m[9]&&key(dt)<base)dt=new Date(++year,month,n,12)
   if(dt.getMonth()!==month||dt.getDate()!==n||dt.getFullYear()!==year)return null
   d=key(dt)
  }
  // Remove filler only beside the date or in the introductory request.
  const before=value.slice(0,m.index).replace(/(?:^|[ ,]+)(?:там|ну|пожалуйста|грубо говоря)[ ,]*$/iu,'')
  const after=value.slice(m.index+m[0].length).replace(/^[ ,]*(?:ну|пожалуйста|грубо говоря)(?:[ ,]+|[.]*$)/iu,'')
  let v=(before+' '+after).replace(/^[\s,:.\-–—]+|[\s,:.\-–—]+$/gu,'').replace(/ +/g,' ')
  const lead=/^(?:(?:ал+о|ал+ё|привет(?:ик)?|здравствуй(?:те)?|доброе утро|добрый (?:день|вечер)|приветствую|слушай|так|ну|давай|пожалуйста|можешь|можно|эй|окей|ритм(?: жизни)?)[ ,.!?:;…–—-]+)*(?:запиши(?:те)?|записать|запланируй|добавь|создай|поставь|напомни|внеси)[ ,:]+/iu
  if(lead.test(v)){
   const appointment=/^(?:меня|пожалуйста[ ,]+меня)[ ,]+/iu.test(v.replace(lead,''))
   v=v.replace(lead,'').replace(/^(?:(?:пожалуйста|ну|там|мне|меня|задачу|напоминание|в календарь)[ ,:]+)+/iu,'')
    .replace(/[, ]+пожалуйста$/iu,'')
   if(appointment||/^на (?:массаж|при[её]м|тренировку|стрижку)(?: |$)/iu.test(v))v=v.replace(/^на +/iu,'')
  }
  return {d,v:v.replace(/^[а-яё]/u,c=>c.toUpperCase())}
 }
 const el=id=>document.getElementById(id)
 const panel=el('speechPanel'),hint=el('speechHint'),submit=form.querySelector('header button:last-child')
 let active,timer
 function stop(){
  clearTimeout(timer)
  const r=active
  active=null
  submit.disabled=false
  if(r)r.abort()
 }
 function preview(){
  pending=false
  stop()
  const item=parse(entry.value)
  if(item){
   ritmDateField.value=item.d
   entry.value=item.v
   hint.textContent='Проверь дату и текст, затем нажми «Готово».'
  }else hint.textContent='Проверь дату и текст. Нажми «Готово» ещё раз для сохранения.'
  el('parseSpeech').hidden=!!item
 }
 function fallback(){
  pending=true
  stop()
  hint.textContent='Нажми микрофон на клавиатуре и скажи «Завтра забрать заказ». Затем нажми «Определить дату из текста».'
  el('parseSpeech').hidden=false
  entry.focus()
 }
 // Keyboard dictation can bypass the explicit parsing button.
 let pending=false
 form.addEventListener('submit',e=>{
  if(!panel.hidden&&pending){
   e.preventDefault()
   e.stopImmediatePropagation()
   preview()
  }
 },true)
 el('parseSpeech').onclick=preview
 editor.addEventListener('close',()=>{stop();panel.hidden=true})
 document.addEventListener('visibilitychange',()=>{if(document.hidden&&active)fallback()})
 el('mic').onclick=()=>{
  pending=false
  edit()
  panel.hidden=false
  const Recognition=window.SpeechRecognition||window.webkitSpeechRecognition
  if(!Recognition)return fallback()
  entry.blur()
  hint.textContent='Слушаю… Скажи, например, «Завтра забрать заказ».'
  el('parseSpeech').hidden=true
  submit.disabled=true
  try{
   const r=active=new Recognition()
   r.lang='ru-RU'
   r.onresult=e=>{
    if(active!==r||!editor.open)return
    const text=e.results[0][0].transcript.trim()
    if(!text)return fallback()
    entry.value=text
    preview()
   }
   r.onerror=r.onend=()=>{if(active===r)fallback()}
   timer=setTimeout(fallback,30000)
   r.start()
  }catch{fallback()}
 }
 entry.addEventListener('input',()=>{if(active)fallback()})
})()
