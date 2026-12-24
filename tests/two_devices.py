"""python tests/two_devices.py — isolated Chromium profiles, in-memory Appwrite double."""
import hashlib, re, sys, functools, shutil, tempfile, threading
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
 if(window.tableFault==='slow')return new Promise(()=>{})
 if(window.tableFault==='down')throw Error('down')
 if(window.tableFault==='empty'&&method==='get')return {rows:[]}
 return tableCall(method,body.rowId||url.pathname.split('/').pop(),body)
 }}}
}}
"""
prefs, table = {}, {}
def save(data):
    prefs.clear()
    prefs.update(data)

def table_call(method, row_id, body):
    if method == 'get':
        assert len(table)<50
        return {'rows': [table[k] for k in sorted(table)]}
    assert method in ('post','patch') and (method=='patch')==(row_id in table)
    table[row_id]={'$id':row_id,'$permissions':body['permissions'],**body['data']}
    return table[row_id]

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
    # Allow only the synthetic account in the ephemeral test build.
    script=Path(td,'sync.js')
    digest=hashlib.sha256(b'ritm-39:demo').hexdigest()
    script.write_text(re.sub("const pilotHash='[0-9a-f]{64}'",f"const pilotHash='{digest}'",script.read_text()))
    Path(td,'sdk.js').write_text(sdk)
    server=ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Handler,directory=td))
    threading.Thread(target=server.serve_forever,daemon=True).start()
    url=f'http://127.0.0.1:{server.server_port}/'
    browser=pw.chromium.launch(executable_path=shutil.which('chromium'))
    phone=device(True)
    phone.click('.guest');phone.click('#security summary');phone.click('[data-action=start]')
    key=phone.input_value('#vaultPanel textarea')
    phone.click('[data-action=confirm]');phone.fill('#vaultPanel input',key);phone.click('[data-action=enable]')
    phone.wait_for_selector('[data-action=reveal]');phone.click('#leave')
    add(phone,'Shared');checked(phone)
    pc=device(False)
    pc.click('.guest')
    if not pc.is_visible('[data-action=unlock]'):pc.click('#security summary')
    pc.fill('#vaultPanel input',key);pc.click('[data-action=unlock]')
    pc.wait_for_selector('[data-action=reveal]');pc.click('#leave')
    state(pc,{'Shared':False})
    if '--cutover' in sys.argv:
        from cutover import drill
        drill(phone,pc,key,add,checked,reopen,device,prefs,table)
        browser.close()
        server.shutdown()
        sys.exit(0)
    pc.wait_for_function("journal.readTrial==='verified'")
    pc.click('.guest')
    assert 'Версия 39' in pc.locator('#profile').text_content()
    assert 'прошло успешно' in pc.locator('#trialStatus').text_content()
    pc.click('#leave')
    print('PASS automatic pilot and profile status')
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
    assert len(table)==4
    print('PASS automatic reconnect, concurrent additions and rename + completion')
    pc.context.set_offline(True)
    pc.get_by_text('Desktop',exact=True).click();pc.click('#removeNote')
    assert pc.evaluate('journal.pending()')
    add(phone,'Mobile');checked(phone)
    pc.context.set_offline(False)
    del expected['Desktop']
    expected['Mobile']=False
    state(pc,expected);state(phone,expected)
    assert len(table)==5 and all(r['payload'].startswith('V2.') for r in table.values())
    assert prefs['ritm_v1'].startswith('E1.')
    for t in (phone,pc):
        t.reload();state(t,expected)
    print('PASS desktop offline delete, mobile add, both reload, 4 visible + 1 deletion')
    pc.wait_for_function("journal.readTrial==='verified'")
    before=(dict(prefs),dict(table))
    pc.add_init_script("window.tableFault=localStorage.getItem('fault')")
    for fault in ('down','empty','slow'):
        pc.evaluate("f=>localStorage.setItem('fault',f)",fault)
        pc.reload()
        pc.wait_for_function("journal.readTrial==='fallback'")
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
