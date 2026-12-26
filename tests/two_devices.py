"""python tests/two_devices.py — isolated Chromium profiles, in-memory Appwrite double."""
import sys, functools, shutil, tempfile, threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright

class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

sdk = """
window.RitmSDK={Client:class{setEndpoint(){return this}setProject(){return this}},Account:class{
 async get(){if(!navigator.onLine)throw Error('offline');return {$id:'demo',email:'demo@example.org',name:'Demo',prefs:await cloudRead()}}
 async updatePrefs({prefs}){if(!navigator.onLine)throw Error('offline');if(window.hold){window.waiting=true;await new Promise(r=>window.release=r)}await cloudSave(prefs);return {$id:'demo',prefs}}
 get client(){return {config:{endpoint:'https://mock.invalid/v1',project:'demo'},async call(method,url,headers,body){
 if(!navigator.onLine)throw Error('offline')
 if(url.pathname.includes('/6b2d96a50010a96ed372/')){
  if(window.digestDenied&&method==='post')throw Object.assign(Error('Sensitive server detail'),{code:403,type:'user_unauthorized'})
  if(window.digestDown)throw Error('offline')
  if(method==='get'){
   window.digestReads=(window.digestReads||0)+1
   if(!window.digestRow)throw Object.assign(Error('missing'),{code:404})
   return structuredClone(window.digestRow)
  }
  if(method==='delete'){window.digestRow=null;return}
  window.digestWrites=(window.digestWrites||0)+1
  window.digestRow={$id:body.rowId||url.pathname.split('/').pop(),$permissions:body.permissions,...body.data}
  return structuredClone(window.digestRow)
 }
 if(url.pathname.includes('/6b2d8f0700111527574c/')||url.pathname.endsWith('/transactions/receipt')||
    (url.pathname.endsWith('/transactions')&&window.tableFault==='down')){
  const row=await receiptCall(method,url.pathname,body)
  if(row.errorCode)throw Object.assign(Error('server'),{code:row.errorCode})
  return row
 }
 if(window.tableFault==='slow')return new Promise(()=>{})
 if(window.tableFault==='down')throw Error('down')
 if(window.tableFault==='empty'&&method==='get')return {rows:[]}
 if(window.failAfterStage&&method==='get'&&window.staged){
  window.failAfterStage=false;throw Error('interrupted')
 }
 if(window.holdCommit&&body.commit){window.readyToCommit=true;await new Promise(r=>window.finishCommit=r)}
 const result=await tableCall(method,url.pathname,body)
 if(body.transactionId)window.staged=true
 if(result.errorCode)throw Object.assign(Error('server'),{code:result.errorCode})
 if(window.loseResponse&&body.commit){window.loseResponse=false;throw Error('network')}
 return result
 }}}
}}
"""
prefs, table = {}, {}
def save(data):
    prefs.clear()
    prefs.update(data)

from receipts import Receipts
receipts=Receipts()
from transactions import Transactions
transactions=Transactions(table)
table_call=transactions.request

def device(mobile):
    ctx = browser.new_context(viewport={'width':390,'height':844} if mobile else {'width':1280,'height':800},
                         has_touch=mobile,is_mobile=mobile)
    return reopen(ctx)

def reopen(ctx):
    t=ctx.new_page()
    t.set_default_timeout(10000)
    t.expose_function('cloudRead',lambda: prefs)
    t.expose_function('cloudSave',save)
    t.expose_function('tableCall',table_call)
    t.expose_function('receiptCall',receipts.request)
    t.on('dialog',lambda dialog:dialog.accept())
    t.goto(url)
    t.wait_for_function("document.querySelector('.guest').textContent==='Demo' && !!navigator.serviceWorker.controller")
    return t

def add(t, text):
    t.click('#plus')
    finish(t,text)

def finish(t,text):
    t.fill('#entry',text)
    t.click('#form header button:last-child')

def checked(t):
    t.wait_for_function("!journal.pending() && journal.mirrorStatus.includes('проверена')",timeout=42000)

def state(t, expected):
    t.wait_for_function("""expected=>notes.length===Object.keys(expected).length &&
        notes.every(n=>expected[n.b[0].v]===!!n.b[0].done) &&
        new Set(notes.map(n=>n.b[0].v)).size===notes.length""",arg=expected,timeout=42000)
    checked(t)

with tempfile.TemporaryDirectory() as td, sync_playwright() as pw:
    for f in Path(__file__).resolve().parents[1].iterdir():
        if f.is_file() and f.name!='sdk.js':
            shutil.copy(f,td)
    Path(td,'sdk.js').write_text(sdk)
    server=ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Handler,directory=td))
    threading.Thread(target=server.serve_forever,daemon=True).start()
    url=f'http://127.0.0.1:{server.server_port}/'
    browser=pw.chromium.launch(executable_path=shutil.which('chromium'))
    phone=device(True)
    if '--plain' not in sys.argv:
        phone.click('.guest');phone.click('#security summary');phone.click('[data-action=start]')
        key=phone.input_value('#vaultPanel textarea')
        phone.click('[data-action=confirm]');phone.fill('#vaultPanel input',key);phone.click('[data-action=enable]')
        phone.wait_for_selector('[data-action=reveal]');phone.click('#leave')
    if '--startup' in sys.argv:
        from startup import check
        check(phone,add,checked,prefs,table,receipts,device,reopen,'--plain' in sys.argv)
        browser.close();server.shutdown();sys.exit(0)
    if '--digest' in sys.argv:
        from digest_check import check
        check(phone,add,checked,prefs)
        browser.close();server.shutdown();sys.exit(0)
    if '--receipts' in sys.argv:
        receipts.wait(phone,'empty')
        add(phone,'Setup');checked(phone)
        receipts.wait(phone,'verified')
        assert receipts.writes==['empty','verified']
        phone.close()
        second=device(False)
        state(second,{'Setup':False})
        second.evaluate("window.tableFault='down'")
        add(second,'Retry')
        second.wait_for_function("journal.readTrial==='fallback'")
        assert receipts.writes==['empty','verified']
        second.evaluate('window.tableFault=null;journal.sync()')
        checked(second)
        second.close()
        receipts.fail=True
        third=device(True)
        state(third,{'Setup':False,'Retry':False})
        add(third,'Receipt unavailable');checked(third)
        assert len(table)==4 and receipts.writes==['empty','verified']
        print('PASS one receipt across devices, no downgrade, reporting outage independent')
        browser.close();server.shutdown();sys.exit(0)
    if '--receipt-error' in sys.argv:
        receipts.wait(phone,'empty')
        phone.evaluate("window.tableFault='down'")
        add(phone,'Retry')
        receipts.wait(phone,'error')
        assert phone.evaluate('journal.pending()')
        phone.evaluate('window.tableFault=null;journal.sync()')
        checked(phone);receipts.wait(phone,'verified')
        assert receipts.writes==['empty','error','verified']
        print('PASS error before migration, recovery counted once')
        browser.close();server.shutdown();sys.exit(0)
    add(phone,'Shared');checked(phone)
    receipts.wait(phone,'verified')
    if '--quota' in sys.argv:
        import json
        assert '--plain' in sys.argv
        bridge=prefs['ritm_bridge']
        prefs['padding']=''
        prefs['padding']='x'*(63999-len(json.dumps(prefs,separators=(',',':'))))
        old_backup=prefs['ritm_v1']
        add(phone,'Quota test')
        phone.wait_for_function("document.querySelector('#localStatus').textContent.includes('заполнено')")
        assert prefs['ritm_bridge']==bridge and prefs['ritm_v1']==old_backup
        assert phone.evaluate('journal.pending()') and len(table)==3
        del prefs['padding']
        phone.evaluate('journal.sync()')
        checked(phone)
        assert prefs['ritm_bridge']==bridge and prefs['ritm_v1']!=old_backup
        print('PASS existing bridge preserved at quota and backup repaired on retry')
        phone.click('.guest');phone.click('#security summary');phone.click('[data-action=start]')
        key=phone.input_value('#vaultPanel textarea')
        phone.click('[data-action=confirm]');phone.fill('#vaultPanel input',key);phone.click('[data-action=enable]')
        phone.wait_for_selector('[data-action=reveal]');phone.click('#leave')
        checked(phone)
        assert 'ritm_bridge' not in prefs and len(table)==5
        assert prefs['ritm_v1'].startswith('E1.') and phone.evaluate('notes.length===2')
        print('PASS switching to encryption after migration retained both tasks')
        browser.close()
        server.shutdown()
        sys.exit(0)
    if '--upgrade' in sys.argv:
        # Simulate the old background mirror with one row and a newer profile.
        phone.context.set_offline(True)
        profile=phone.evaluate("""async()=>{
          const records=structuredClone(notes)
          for(let i=1;i<=19;i++){
            const item=structuredClone(notes[0])
            item.id='legacy'+i
            item.created-=i
            item.b[0].v='Legacy '+i
            records.push(item)
          }
          records.push({id:'removed',created:1,ts:2,deleted:true})
          const bytes=await new Response(new Blob([JSON.stringify(records)]).stream()
             .pipeThrough(new CompressionStream('gzip'))).arrayBuffer()
          const packed=btoa(String.fromCharCode(...new Uint8Array(bytes)))
          return journal.recovery?vault.seal(vault.read(journal.recovery),'cloud:demo',packed):packed
        }""")
        phone.close()
        prefs['ritm_v1']=profile
        table.pop(next(k for k in table if k.startswith('manifest.')))
        old=dict(table)
        saved=dict(prefs)
        assert len(old)==1
    pc=device(False)
    if '--plain' not in sys.argv:
        pc.click('.guest')
        if not pc.is_visible('[data-action=unlock]'):pc.click('#security summary')
        pc.fill('#vaultPanel input',key);pc.click('[data-action=unlock]')
        pc.wait_for_selector('[data-action=reveal]');pc.click('#leave')
    if '--upgrade' in sys.argv:
        expected={'Shared':False,**{'Legacy '+str(i):False for i in range(1,20)}}
        state(pc,expected)
        assert len(table)==22 and prefs==saved and all(table[i]==old[i] for i in old)
        assert pc.evaluate("journal.readTrial==='verified'")
        pc.reload()
        state(pc,expected)
        assert len(table)==22 and prefs==saved
        print('PASS upgrade from partial legacy mirror, two batches, 20 visible, one deletion, unchanged backup')
        browser.close()
        server.shutdown()
        sys.exit(0)
    state(pc,{'Shared':False})
    if '--primary' in sys.argv:
        phone.close()
        saved=dict(prefs)
        pc.evaluate('window.hold=true')
        add(pc,'Only in new DB')
        pc.wait_for_function('window.waiting')
        assert len(table)==3 and prefs==saved and pc.evaluate('journal.pending()')
        pc.close()
        fresh=device(True)
        if '--plain' not in sys.argv:
            fresh.click('.guest')
            if not fresh.is_visible('[data-action=unlock]'):fresh.click('#security summary')
            fresh.fill('#vaultPanel input',key)
            fresh.click('[data-action=unlock]')
            fresh.wait_for_selector('[data-action=reveal]')
            fresh.click('#leave')
        state(fresh,{'Shared':False,'Only in new DB':False})
        assert prefs!=saved and len(table)==3
        print('PASS primary committed first, writer closed, new device repaired stale backup')
        saved=dict(prefs)
        fresh.evaluate("window.tableFault='down'")
        add(fresh,'Pending')
        fresh.wait_for_function("journal.readTrial==='fallback'")
        assert prefs==saved and fresh.evaluate('journal.pending()')
        fresh.evaluate("window.tableFault=null;journal.sync()")
        checked(fresh)
        assert len(table)==4 and prefs!=saved
        print('PASS primary outage kept pending edit local and retry updated both stores')
        browser.close()
        server.shutdown()
        sys.exit(0)
    if '--race' in sys.argv:
        from transactions import race
        race(phone,pc,checked,add,transactions)
        browser.close()
        server.shutdown()
        sys.exit(0)
    if '--cutover' in sys.argv:
        from cutover import drill
        drill(phone,pc,key,add,checked,reopen,device,prefs,table)
        browser.close()
        server.shutdown()
        sys.exit(0)
    pc.wait_for_function("journal.readTrial==='verified'")
    pc.click('.guest')
    assert 'Версия 45' in pc.locator('#profile').text_content()
    assert 'как основная' in pc.locator('#trialStatus').text_content()
    pc.click('#leave')
    print('PASS automatic rollout and profile status')
    add(pc,'Desktop');checked(pc)
    state(phone,{'Desktop':False,'Shared':False})
    print('PASS desktop -> open mobile via automatic sync')
    phone.context.set_offline(True)
    phone.locator('.task').filter(has_text='Shared').locator('input').click()
    add(phone,'Offline')
    phone.reload()
    phone.get_by_text('Offline',exact=True).wait_for()
    assert phone.evaluate('!navigator.onLine && journal.pending()') and phone.is_visible('#syncNotice')
    assert pc.evaluate('notes.length')==2
    print('PASS offline edit, add and offline reload')
    pc.get_by_text('Shared',exact=True).click();finish(pc,'Renamed')
    add(pc,'Online');checked(pc)
    phone.context.set_offline(False)
    expected={'Offline':False,'Online':False,'Renamed':True,'Desktop':False}
    state(phone,expected);state(pc,expected)
    assert len(table)==5
    print('PASS automatic reconnect, concurrent additions and rename + completion')
    pc.context.set_offline(True)
    pc.get_by_text('Desktop',exact=True).click();pc.click('#removeNote')
    assert pc.evaluate('journal.pending()')
    add(phone,'Mobile');checked(phone)
    pc.context.set_offline(False)
    del expected['Desktop']
    expected['Mobile']=False
    state(pc,expected);state(phone,expected)
    assert len(table)==6 and all(r['payload'].startswith('V2.') for r in table.values())
    assert prefs['ritm_v1'].startswith('E1.')==('--plain' not in sys.argv)
    assert ('ritm_bridge' in prefs)==('--plain' in sys.argv)
    for t in (phone,pc):
        t.reload();state(t,expected)
    print('PASS desktop offline delete, mobile add, both reload, 4 visible + 1 deletion')
    pc.wait_for_function("journal.readTrial==='verified'")
    before=(dict(prefs),dict(table))
    pc.add_init_script("window.tableFault=localStorage.getItem('fault')")
    for fault in ('down','empty','slow'):
        pc.evaluate("f=>localStorage.setItem('fault',f)",fault)
        pc.reload()
        pc.wait_for_function("journal.readTrial==='fallback'",timeout=35000)
        assert pc.evaluate("notes.map(n=>n.b[0].v).sort()")==sorted(expected)
        assert not pc.evaluate("journal.pending()")
        assert before==(prefs,table)
        print('PASS fallback',fault)
    pc.evaluate("localStorage.setItem('fault','down')")
    pc.evaluate("localStorage.setItem('ritm.disableTrial','demo')")
    pc.reload()
    pc.wait_for_function("journal.mirrorStatus.includes('отложен')")
    assert not pc.evaluate('journal.readTrial') and pc.evaluate('notes.length')==4
    print('PASS rollback with unavailable table')
    browser.close()
    server.shutdown()
