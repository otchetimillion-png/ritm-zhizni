const assert=require('node:assert/strict')
const {selectSummary}=require('./index')
const {row,prefs,left,done}=JSON.parse(require('node:fs').readFileSync(0,'utf8'))
const user={$id:'demo',status:true,prefs}
const value=JSON.parse(row.payload)
const time=h=>new Date(value.counts[0][0]+'T'+h+':10:00Z')
const read=(r=row,h='18',u=user)=>selectSummary(u,time(h),'https://mock.invalid',{},async url=>{
 assert.ok(url.endsWith('/rows/'+row.$id))
 return {ok:true,json:async()=>r}
})
async function run(){
 const evening=await read()
 assert.equal(evening.source,'digest_v2')
 assert.equal(evening.msg.body,'Итоги дня. Выполнено '+done+' из '+(left+done)+'. Осталось — '+left+'.')
 assert.equal((await read(row,'09')).msg.body,'Доброе утро! На сегодня осталось дел — '+left+'.')
 assert.deepEqual(await read(row,'11'),{})
 assert.deepEqual(await read(row,'18',{...user,prefs:{}}),{})
 for(const r of [{...row,$permissions:[]},{...row,payload:'bad'},{...row,payload:JSON.stringify({...value,stamp:'old'})}]){
  const fallback=await read(r)
  assert.equal(fallback.source,'profile')
  assert.deepEqual(fallback.msg,evening.msg)
 }
 const silent=await read({...row,payload:JSON.stringify({...value,counts:[]})})
 assert.equal(silent.source,'digest_v2')
 assert.equal(silent.msg,undefined)
 const push=require('web-push')
 push.setVapidDetails=()=>{}
 const fixed=time('18'),RealDate=Date
 global.Date=class extends RealDate{constructor(...a){super(...(a.length?a:[fixed]))}}
 process.env.APPWRITE_FUNCTION_API_ENDPOINT='https://mock.invalid'
 const handler=require('./index')
 for(const mode of ['primary','outage','disabled','send-failure']){
  let sent=0
  global.fetch=async input=>{
   if(String(input).endsWith('/users'))return {ok:true,json:async()=>({users:[mode==='disabled'?{...user,prefs:{}}:user]})}
   if(mode==='outage')throw Error('down')
   return {ok:true,json:async()=>row}
  }
  push.sendNotification=async(_,body)=>{
   sent++
   assert.deepEqual(JSON.parse(body),evening.msg)
   if(mode==='send-failure')throw Error('push')
  }
  const result=await handler({req:{headers:{}},res:{json:v=>v},error:()=>{}})
  assert.equal(sent,mode==='disabled'?0:1)
  assert.equal(result.failed,mode==='send-failure'?1:0)
  assert.equal(result.sources.profile,mode==='outage'?1:0)
 }
}
run().catch(e=>{console.error(e);process.exitCode=1})
