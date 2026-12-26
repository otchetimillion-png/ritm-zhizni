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
 assert.deepEqual(await read(row,'11'),{timing:'digest_v2',migrated:true})
 assert.equal(evening.timing,'digest_v2')
 const withConfig=cfg=>({...user,prefs:{...prefs,ritm_digest:cfg}})
 const {am,pm,zone,...subscription}=prefs.ritm_digest
 const noHours=withConfig(subscription)
 assert.deepEqual(await read(row,'18',noHours),evening)
 const old=await read({...row,payload:JSON.stringify({...value,schedule:undefined})})
 assert.equal(old.timing,'profile')
 assert.equal(old.source,'digest_v2')
 const changed=withConfig({...prefs.ritm_digest,pm:'20'})
 assert.deepEqual(await read(row,'18',changed),{timing:'profile',migrated:false})
 assert.equal((await read(row,'20',changed)).timing,'profile')
 for(const schedule of [null,{}, {am,pm,zone:'bad/zone'}, {am,pm:'23',zone}]){
  const invalid={...row,payload:JSON.stringify({...value,schedule})}
  assert.equal((await read(invalid)).timing,'profile')
  assert.deepEqual(await read(invalid,'18',noHours),{})
 }
 if(prefs.ritm_secure||prefs.ritm_v1.startsWith('E1.'))
  assert.deepEqual(await read(row,'18',withConfig({...prefs.ritm_digest,consent:null})),{})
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
 const restricted=require('./restricted')
 const migrated=restricted.route(row)
 assert.deepEqual(restricted.select(migrated,fixed).msg,evening.msg)
 assert.equal(restricted.route({...row,$permissions:[...row.$permissions,'read("any")']}),undefined)
 assert.equal(restricted.route({...row,payload:JSON.stringify({...value,delivery:undefined})}),undefined)
 assert.equal(restricted.route({...row,payload:JSON.stringify({...value,delivery:{...value.delivery,endpoint:'https://example.org/'}})}),undefined)
 for(const mode of ['schedule','preview','outage','revoked','duplicate','empty','fail']){
  let sent=0, reads=0
  global.Date=class extends RealDate{constructor(...a){super(...(a.length?a:[mode==='preview'?time('19'):fixed]))}}
  global.fetch=async (url,options)=>{
   assert.equal(url.pathname,'/tablesdb/6b2aeae4002dec3202db/tables/6b2d96a50010a96ed372/rows')
   assert.equal(options.redirect,'error')
   reads++
   if(mode==='outage')throw Error('offline')
   const rows=mode==='duplicate'?[row,row]:mode==='revoked'?[]:mode==='empty'?[{...row,payload:JSON.stringify({...value,counts:[]})}]:[row]
   return {ok:true,json:async()=>({rows})}
  }
  push.sendNotification=async(sub,body)=>{
   sent++
   assert.deepEqual(sub,value.delivery)
   assert.deepEqual(JSON.parse(body),evening.msg)
   if(mode==='fail')throw Error('private')
  }
  const logs=[]
  const result=await restricted({req:{headers:{'x-appwrite-trigger':mode==='preview'?'http':'schedule'}},res:{json:b=>b},log:l=>logs.push(l)})
  assert.equal(reads,1)
  assert.equal(sent,Number(['schedule','duplicate','fail'].includes(mode)))
  assert.equal(result.sent,Number(['schedule','duplicate'].includes(mode)))
  assert.equal(result.aborted,Number(mode==='outage'))
  assert.equal(result.failed,Number(mode==='fail'))
  assert.equal(logs.length,1)
  assert.doesNotMatch(logs[0],/apple|example|endpoint|private|demo|auth|p256dh/i)
 }
 const handler=require('./index')
 for(const mode of ['primary','outage','disabled','send-failure','empty','preview','preview-outage','abort']){
  const preview=mode.startsWith('preview')
  const outage=mode.endsWith('outage')
  let sent=0
  global.Date=class extends RealDate{constructor(...a){super(...(a.length?a:[preview?time('19'):fixed]))}}
  global.fetch=async input=>{
   if(mode==='abort')throw Error('private data')
   if(String(input).endsWith('/users'))return {ok:true,json:async()=>({users:[mode==='disabled'?{...user,prefs:{}}:user]})}
   if(outage)throw Error('down')
   if(mode==='empty')return {ok:true,json:async()=>({...row,payload:JSON.stringify({...value,counts:[]})})}
   return {ok:true,json:async()=>row}
  }
  push.sendNotification=async(_,body)=>{
   sent++
   assert.deepEqual(JSON.parse(body),evening.msg)
   if(mode==='send-failure')throw Error('push')
  }
  const req={headers:{'x-appwrite-trigger':preview?'http':'schedule'}}
  const res={json:(body,status,headers)=>{
   assert.equal(status,mode==='abort'?500:200)
   assert.equal(headers['cache-control'],'no-store')
   return body
  }}
  const logs=[]
  const result=await handler({req,res,log:line=>logs.push(line)})
  assert.deepEqual(logs,['ritm-stats '+JSON.stringify(result)])
  const selected=!['disabled','abort'].includes(mode)
  const ready=selected&&mode!=='empty'
  const attempted=ready&&!preview
  const failed=mode==='send-failure'
  const pair=flag=>({digest_v2:Number(flag&&!outage),profile:Number(flag&&outage)})
  assert.equal(sent,Number(attempted))
  assert.deepEqual(result,{mode:preview?'preview':'schedule',routes:pair(selected),schedules:pair(selected),acceptedSchedules:pair(attempted&&!failed),sources:pair(selected),
   ready:pair(ready),accepted:pair(attempted&&!failed),errors:pair(failed),
   sent:Number(attempted&&!failed),failed:Number(failed),aborted:Number(mode==='abort')})
 }
}
run().catch(e=>{console.error(e);process.exitCode=1})
