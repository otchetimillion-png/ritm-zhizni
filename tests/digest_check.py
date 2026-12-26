"""Only synthetic data. Never make a real Web Push request."""
import json,subprocess
from pathlib import Path

def check(t,add,checked,prefs):
    add(t,'Private example');checked(t)
    t.evaluate("""()=>journal.setDigest({am:'09',pm:'18',zone:'UTC',device:'test',
       sub:{endpoint:'https://web.push.apple.com/example',keys:{auth:'A'.repeat(22),p256dh:'B'.repeat(87)},privateField:'EXCLUDED'}})""")
    t.wait_for_function('window.digestRow')
    def verify(left,done):
        t.wait_for_function("""([left,done])=>{
           const c=JSON.parse(window.digestRow.payload).counts[0]
           return c&&c[1]===left&&c[2]===done
        }""",arg=[left,done])
        row=t.evaluate('window.digestRow')
        assert not any(s in row['payload'] for s in ['Private example','EXCLUDED','test','ritm_v1','@'])
        assert set(json.loads(row['payload']))=={'stamp','counts','v','schedule','delivery'}
        assert json.loads(row['payload'])['schedule']==dict(am='09',pm='18',zone='UTC')
        assert set(row['$permissions'])=={f'{p}("user:demo")' for p in ('read','update','delete')}
        src=Path(__file__).resolve().parents[1]/'server'/'digest'/'test.js'
        subprocess.run(['node',str(src)],input=json.dumps(dict(row=row,prefs=prefs,left=left,done=done)),text=True,check=True)
    verify(1,0)
    def status(text):
        t.wait_for_function("text=>document.querySelector('#digestState').textContent.includes(text)",arg=text)
    status('Сводка проверена')
    t.click('.guest')
    t.click('#digest summary')
    button=t.locator('#digestTest button')
    assert button.is_visible()
    t.evaluate('window.digestRow=null;window.digestDenied=true')
    button.click()
    status('Создание сводки · HTTP 403')
    assert 'Sensitive' not in t.inner_text('#digestState')
    t.evaluate('window.digestDenied=false')
    button.click()
    status('Сводка проверена')
    verify(1,0)
    if 'consent' in prefs['ritm_digest']:
        original=prefs['ritm_digest'].pop('consent')
        button.click()
        status('Не подтверждено согласие')
        prefs['ritm_digest']['consent']=original
        button.click()
        status('Сводка проверена')
    t.context.set_offline(True)
    button.click()
    status('Нет сети')
    t.context.set_offline(False)
    t.click('#leave')
    t.locator('.task input').click();checked(t)
    verify(0,1)
    t.evaluate('window.digestDown=true')
    add(t,'Other');checked(t)
    status('Чтение сводки')
    assert t.evaluate('notes.length===2')
    t.evaluate('window.digestDown=false;journal.sync()')
    verify(1,1)
    t.evaluate('()=>journal.setDigest(null)')
    t.wait_for_function('window.digestRow===null')
    assert 'ritm_digest' not in prefs
    print('PASS client/server counts, owner rights, no task text, outage and disable')
