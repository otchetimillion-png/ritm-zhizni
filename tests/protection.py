"""Run with python protection.py /path/to/ritm-pages (Playwright + Chromium). Synthetic data only."""
import time, sys, tempfile, shutil, threading, functools, json, gzip, base64, random, string
from pathlib import Path
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from playwright.sync_api import sync_playwright
class Handler(SimpleHTTPRequestHandler):
 def log_message(self,*a): pass
with tempfile.TemporaryDirectory() as td, sync_playwright() as pw:
 for f in Path(sys.argv[1]).iterdir():
  if f.is_file() and f.name!='sdk.js':shutil.copy(f,td)
 Path(td,'sdk.js').write_text("""window.RitmSDK={Client:class{setEndpoint(){return this}setProject(){return this}},Account:class{
 async get(){if(!navigator.onLine)throw Error('offline');if(window.guestOnly)throw {code:401};return {$id:'demo',email:'demo@example.org',name:'Demo',prefs:await cloudRead()}}
 async updatePrefs({prefs}){if(window.cloudFails)throw Error("offline");if(window.pauseWrite){window.pendingWrite=true;await new Promise(r=>window.release=r)}await cloudSave(prefs);return {$id:'demo',prefs}}
 async deleteSession(){window.guestOnly=true}
 }}""")
 srv=ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Handler,directory=td))
 threading.Thread(target=srv.serve_forever,daemon=True).start()
 url='http://127.0.0.1:%s/'%srv.server_port
 b=pw.chromium.launch(executable_path=shutil.which('chromium'))
 def page(store):
  t=b.new_page(viewport={'width':375,'height':750},has_touch=True)
  t.set_default_timeout(5000)
  t.expose_function('cloudRead',lambda:store)
  def save(data):store.clear();store.update(data)
  t.expose_function('cloudSave',save)
  t.goto(url);t.wait_for_function("document.querySelector('.guest').textContent==='Demo'")
  t.wait_for_function('!!navigator.serviceWorker.controller')
  t.wait_for_timeout(100)
  return t
 def add(t,v):
  t.click('#plus');t.fill('#entry',v);t.click('#form header button:last-child')
 def read(s):return json.loads(gzip.decompress(base64.b64decode(s['ritm_v1'])))
 def quota(a):
  a.evaluate("""()=>{window.blockSave=true;const original=Storage.prototype.setItem
   Storage.prototype.setItem=function(k,v){
    if(window.blockSave&&['ritm.user.demo','ritm1'].includes(k))throw new DOMException('quota','QuotaExceededError')
    return original.call(this,k,v)
   }}""")
 def enable(a):
  a.click('.guest');a.click('#security summary');a.click('[data-action=start]');key=a.input_value('#vaultPanel textarea')
  a.click('[data-action=confirm]');a.fill('#vaultPanel input',key);a.click('[data-action=enable]')
  a.wait_for_selector('[data-action=reveal]');a.click('#leave')
 def synced(a):
  a.wait_for_function('!journal.pending()')
 for mode in ('plain','protected','guest'):
  s={};a=page(s)
  a.on('dialog',lambda dialog:dialog.accept())
  if mode=='protected':enable(a)
  if mode=='guest':
   a.click('.guest');a.click('#logout');a.wait_for_function("!localStorage.getItem('ritm.active')");a.click('#leave')
  quota(a)
  add(a,'one')
  assert a.is_visible('#editor') and a.is_visible('#saveError') and a.input_value('#entry')=='one'
  assert a.evaluate('notes.length')==0
  a.evaluate('blockSave=false');a.click('#form header button:last-child')
  assert a.evaluate('notes.length')==1
  synced(a)
  a.evaluate('blockSave=true');a.click('.task input')
  assert not a.is_checked('.task input') and a.is_visible('#warning')
  a.click('.task button');a.fill('#entry','new');a.click('#form header button:last-child')
  assert a.is_visible('#saveError') and a.evaluate('notes[0].b[0].v')=='one'
  a.click('#removeNote')
  assert a.is_visible('#saveError') and a.evaluate('notes.length')==1
  a.evaluate('blockSave=false');a.click('#form header button:last-child')
  assert a.evaluate('notes[0].b[0].v')=='new'
  synced(a)
  print(mode,'save/edit/delete/toggle rollback and retry OK')
  if mode!='guest':
   a.evaluate('window.cloudFails=true');add(a,'two')
   a.wait_for_function("document.querySelector('#localStatus').textContent.includes('Нет синхронизации')")
   assert a.evaluate('journal.pending()')
   a.evaluate('window.cloudFails=false');a.click('#syncNotice button');synced(a)
   assert not a.is_visible('#syncNotice')
   a.context.set_offline(True);add(a,'three');assert a.is_visible('#syncNotice')
   a.reload();a.wait_for_selector('text=three');assert a.is_visible('#syncNotice')
   a.context.set_offline(False);synced(a)
   assert not a.is_visible('#syncNotice')
   if mode=='protected':assert 'three' not in str(s) and a.evaluate("localStorage['ritm.user.demo'].startsWith('E1.')")
   else:assert len(read(s))==3
   print(mode,'cloud failure / manual retry / offline restart / automatic recovery OK')
  a.close()
 for reverse in [False,True]:
  s={};a=page(s);add(a,'original');synced(a);c=page(s)
  for t in (a,c):t.context.set_offline(True)
  a.click('.task input')
  c.click('.task button');c.fill('#entry','renamed');c.fill('#ritmDateField',c.evaluate('shift(today,1)'));c.click('#form header button:last-child')
  for t in ((c,a) if reverse else (a,c)):
   t.context.set_offline(False);synced(t)
  r=read(s)
  assert len(r)==1 and r[0]['b'][0]['done'] and r[0]['b'][0]['v']=='renamed' and r[0]['d']==c.evaluate('shift(today,1)')
  print('merge completion, text, date OK',reverse)
  a.close();c.close()
 s={};a=page(s);c=page(s)
 for t,v in ((a,'A'),(c,'B')):
  t.evaluate('window.pauseWrite=true');add(t,v);t.wait_for_function('window.pendingWrite')
 for t in (a,c):
  t.evaluate('window.pauseWrite=false;release()');synced(t)
 # An async predicate can resolve to false before the profile write completes.
 # Check the shared store itself, then require convergence of both browser views.
 deadline=time.monotonic()+12
 while time.monotonic()<deadline and len(read(s))!=2:
  a.wait_for_timeout(100)
 for t in (a,c):
  t.wait_for_function("notes.map(n=>n.b[0].v).sort().join(',')==='A,B'",timeout=35000)
  synced(t)
 assert sorted(n['b'][0]['v'] for n in read(s))==['A','B']
 print('concurrent adds with both clients kept open OK')
 a.close();c.close()
 def recovery(t):
  t.click('.guest')
  if t.is_visible('#security summary') and not t.evaluate('document.querySelector("#security").open'):
   t.click('#security summary')
  t.click('#recoveryButton')
  assert not t.is_visible('#pickBackup')
 def leave(t):
  t.click('#closeRescue');t.click('#leave')
 s={};a=page(s)
 a.on('dialog',lambda dialog:dialog.accept())
 add(a,'Прогулка');a.click('.task input');synced(a)
 a.click('.task button');a.click('#removeNote');synced(a)
 recovery(a);a.locator('.version').first.click()
 assert a.evaluate('notes.length')==0 and 'Выполнено' in a.inner_text('#restoreList')
 quota(a);a.click('#applyRestore')
 assert a.evaluate('notes.length')==0 and 'Не удалось' in a.inner_text('#rescueMsg')
 a.evaluate('blockSave=false');a.click('#applyRestore')
 assert a.evaluate('notes[0].b[0].done')
 leave(a);synced(a)
 print('Last task recovered with checkbox after quota retry')
 add(a,'Тренировка');synced(a);enable(a)
 key=a.evaluate('journal.recovery')
 recovery(a);a.wait_for_selector('.version')
 assert a.evaluate("""new Promise(resolve=>{const r=indexedDB.open('ritm.recovery')
  r.onsuccess=()=>{const q=r.result.transaction('history').objectStore('history').get('account:demo')
  q.onsuccess=()=>resolve(q.result.length>=3&&q.result.every(n=>n.sealed&&n.data.startsWith('E1.')))}})""")
 assert not a.is_visible('#pickBackup') and not a.is_visible('#rescueBody button.active')
 a.click('#recoverySettings summary')
 assert a.is_visible('#pickBackup') and a.is_visible('.version')
 with a.expect_download() as dl:a.click('#rescueBody button.active')
 path=Path(td,'copy.json');dl.value.save_as(path)
 assert 'Прогулка' not in path.read_text() and key not in path.read_text() and json.loads(path.read_text())['sealed']
 leave(a)
 for i in range(2):
  a.locator('.task button').first.click();a.click('#removeNote')
 add(a,'Билеты');synced(a)
 c=page(s);c.click('.guest')
 if not c.is_visible('[data-action=unlock]'):c.click('#security summary')
 c.fill('#vaultPanel input',key);c.click('[data-action=unlock]');c.wait_for_selector('[data-action=reveal]');c.click('#leave')
 recovery(c);c.click('#recoverySettings summary');c.set_input_files('#backup',path);c.wait_for_selector('#restoreList')
 assert c.evaluate('notes.length')==1 and c.locator('#restoreList input').count()==2
 c.locator('#restoreList input').first.uncheck();c.click('#applyRestore')
 assert c.evaluate('notes.length===2 && notes.some(n=>n.b[0].v==="Билеты")')
 leave(c);synced(c);recovery(c);c.click('#recoverySettings summary');c.set_input_files('#backup',path);c.wait_for_selector('#restoreList')
 assert c.locator('#restoreList input').count()==1
 c.click('#applyRestore');leave(c);synced(c);recovery(c);c.click('#recoverySettings summary');c.set_input_files('#backup',path)
 c.get_by_text('Добавлять нечего',exact=False).wait_for()
 assert c.evaluate('notes.length')==3
 print('Encrypted history migration, export, second browser, selective restore and deduplication OK')
 leave(c);recovery(c)
 c.click('#recoverySettings summary');c.set_input_files('#backup',dict(name='bad.json',mimeType='application/json',buffer=b'{'))
 c.get_by_text('Файл повреждён',exact=False).wait_for()
 assert c.evaluate('notes.length')==3
 leave(c)
 for i in range(12):c.evaluate('toggle(0,0)')
 recovery(c);c.wait_for_selector('.version')
 assert c.locator('.version').count()==10
 print('Invalid file rejected, 10 version cap OK')
 leave(c);synced(c);c.on('dialog',lambda dialog:dialog.accept())
 c.click('.guest');c.click('#logout');c.wait_for_function("journal.scope==='guest'");c.click('#leave')
 recovery(c);c.get_by_text('Копии появятся',exact=False).wait_for()
 assert c.locator('.version').count()==0
 c.click('#recoverySettings summary');c.set_input_files('#backup',path);c.fill('#rescueBody input',key)
 c.click('#rescueBody button.active');c.get_by_text('Проверь ключ, аккаунт',exact=False).wait_for()
 assert c.evaluate('notes.length')==0
 print('Guest has no access to account history or encrypted file OK')
 # Exercise the explicit legacy rollback path with a non-transactional mock.
 def attach(t):
  t.evaluate("""()=>{
   localStorage.setItem('ritm.disableTrial','demo')
   window.table=new Map()
   window.interrupt=true
   window.logWrites=[]
   RitmSDK.Account.prototype.client={
    config:{endpoint:'https://mock.invalid/v1',project:'demo'},
    async call(method,url,headers,body){
     if(window.failTable)throw Error('offline')
     if(method==='get'){
      const queries=body.queries.map(q=>JSON.parse(q))
      const size=queries.find(q=>q.method==='limit').values[0]
      const cursor=queries.find(q=>q.method==='cursorAfter')?.values[0]||''
      const ids=[...table.keys()].sort().filter(id=>id>cursor).slice(0,size)
      return {rows:ids.map(id=>structuredClone(table.get(id)))}
     }
     const id=body.rowId||url.pathname.split('/').pop()
     if((method==='post')===table.has(id))throw Error('duplicate or missing')
     table.set(id,{$id:id,$permissions:body.permissions,...body.data})
     logWrites.push(method)
     if(interrupt){window.interrupt=false;throw Error('lost-response')}
    }
   }
  }""")
 def verified(t):
  t.wait_for_function("journal.mirrorStatus.includes('проверена')",timeout=9000)
 for secure in (False,True):
  s={};a=page(s)
  a.on('dialog',lambda dialog:dialog.accept())
  add(a,'Секрет');add(a,'Удалённая')
  a.locator('.task button').first.click();a.click('#removeNote');synced(a)
  if secure:enable(a)
  a.wait_for_timeout(900)
  baseline=dict(s)
  attach(a)
  a.evaluate('journal.sync()')
  a.wait_for_function("journal.mirrorStatus.includes('отложен')")
  assert not a.evaluate('journal.pending()') and a.evaluate('table.size')==1
  assert s['ritm_v1']==baseline['ritm_v1']
  assert ('ritm_bridge' in s)==(not secure)
  # Reopen the synced journal on another client, carrying over the shared table.
  c=page(s)
  if secure:
   key=a.evaluate('journal.recovery')
   c.click('.guest')
   if not c.is_visible('[data-action=unlock]'):c.click('#security summary')
   c.fill('#vaultPanel input',key);c.click('[data-action=unlock]');c.wait_for_selector('[data-action=reveal]');c.click('#leave')
  attach(c)
  c.evaluate('items=>{window.interrupt=false;window.table=new Map(items)}',a.evaluate('[...table]'))
  a.close()
  c.evaluate('journal.sync()');verified(c)
  assert not c.evaluate('journal.readTrial || journal.trialMessage')
  assert c.evaluate('logWrites')==['post']
  rows=c.evaluate('[...table.values()]')
  assert len(rows)==2 and all(sorted(r['$permissions'])==sorted(f'{op}("user:demo")' for op in ('read','update','delete')) for r in rows)
  assert all(r['payload'].startswith('V2.') and 'Секрет' not in r['payload'] for r in rows)
  c.click('.task input');synced(c);verified(c)
  assert c.evaluate('logWrites')==['post','patch']
  c.evaluate('journal.sync()')
  assert c.evaluate('logWrites')==['post','patch']
  if not secure:
   enable(c);verified(c)
   assert 'ritm_bridge' not in s and c.evaluate('table.size')==4
   assert 'Секрет' not in str(s)
  c.evaluate("window.failTable=true")
  add(c,'Доступно');synced(c)
  c.wait_for_function("journal.mirrorStatus.includes('отложен')")
  assert c.evaluate('notes.length')==2 and not c.is_visible('#syncNotice')
  print('Auto mirror, two clients, failure isolation, key transition and delta OK',secure)
  c.close()
  # Use a full final page too, requiring a final empty response.
  a=page({})
  a.evaluate('''async secure=>{
   const key=vault.random()
   const records=Array.from({length:150},(_,i)=>({id:String(i),ts:200-i,created:200-i,d:today,t:'',b:[{v:'тест'.repeat(250),done:false}]}))
   const rows=new Map()
   const api={client:{config:{endpoint:'https://mock.invalid',project:'demo'},async call(method,url,h,b){
    if(method==='post'){rows.set(b.rowId,{$id:b.rowId,$permissions:b.permissions,...b.data});return}
    const q=b.queries.map(v=>JSON.parse(v)),after=q[2]?.values[0]||''
    return {rows:[...rows.keys()].sort().filter(id=>id>after).slice(0,q[0].values[0]).map(id=>rows.get(id))}
   }}}
   const merge=(a,b)=>Array.from(new Map([...a,...b].map(n=>[n.id,n])).values())
   const run=()=>journalTable.seed(api,'demo',records,key,()=>{},merge)
   const result=await run()
   if(result.verified!==150||rows.size!==150||(await run()).created!==0)throw Error('pagination')
   const verify=(source=records)=>journalTable.readVerified(api,'demo',source,key,()=>{})
   const copy=await verify()
   if(JSON.stringify(copy)!==JSON.stringify(records)||copy[0]===records[0])throw Error('read')
   const rejects=async(source,reason)=>{
    if(await verify(source).then(()=>false,e=>e.message)!==reason)throw Error('expected '+reason)
   }
   await rejects(records.slice(1),'count')
   await rejects([...records,{...records[0],id:'missing'}],'count')
   await rejects([{...records[0],ts:999},...records.slice(1)],'mismatch')
   await rejects([{...records[0],deleted:true},...records.slice(1)],'mismatch')
   const first=[...rows.values()][0]
   first.$permissions.push('read("any")')
   await rejects(records,'permissions')
   if(await run().then(()=>false,e=>e.message)!=='permissions')throw Error('acl')
   first.$permissions.pop()
   first.payload='J2.{}'
   await rejects(records,'format')
   if(await run().then(()=>false,e=>e.message)!=='format')throw Error('format')
  }''',secure)
  print('150 records over 64 KB, cursor pagination OK',secure)
  a.close()
 b.close();srv.shutdown()
