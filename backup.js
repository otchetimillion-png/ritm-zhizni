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
document.querySelector('#exportData').onclick=async()=>{
 const file=new File([JSON.stringify({ritm:1,items:entries(notes)})],'ritm-'+today+'.json',{type:'application/json'})
 if(navigator.canShare?.({files:[file]})){
  try{await navigator.share({files:[file]});return}catch(e){if(e.name==='AbortError')return}
 }
 const a=document.createElement('a')
 a.href=URL.createObjectURL(file);a.download=file.name;a.click()
 setTimeout(()=>URL.revokeObjectURL(a.href),60000)
}
backup.onchange=async()=>{
 const f=backup.files[0];backup.value=''
 if(!f)return
 try{
  const data=JSON.parse(await f.text())
  if(data.ritm!==1)throw Error()
  const seen=new Map(),id=n=>JSON.stringify(n)
  for(const n of entries(notes))seen.set(id(n),(seen.get(id(n))||0)+1)
  const add=entries(data.items).filter(n=>{
   const k=id(n),count=seen.get(k)||0
   if(count)seen.set(k,count-1)
   return !count
  })
  if(!add.length)return alert('Новых записей нет')
  if(!confirm('Добавить записей: '+add.length+'? Текущие записи сохранятся.'))return
  const next=notes.concat(add)
  localStorage.ritm1=JSON.stringify(next)
  notes=next;render();alert('Записи добавлены')
 }catch{alert('Импорт не удался. Проверь файл и свободное место.')}
}
