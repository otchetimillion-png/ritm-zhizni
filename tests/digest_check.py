"""Only synthetic data. Never make a real Web Push request."""
import json,subprocess
from pathlib import Path

def check(t,add,checked,prefs):
    add(t,'Private example');checked(t)
    t.evaluate("""()=>journal.setDigest({am:'09',pm:'18',zone:'UTC',device:'test',
       sub:{endpoint:'https://web.push.apple.com/example'}})""")
    t.wait_for_function('window.digestRow')
    def verify(left,done):
        t.wait_for_function("""([left,done])=>{
           const c=JSON.parse(window.digestRow.payload).counts[0]
           return c&&c[1]===left&&c[2]===done
        }""",arg=[left,done])
        row=t.evaluate('window.digestRow')
        assert not any(s in row['payload'] for s in ['Private example','endpoint','test','apple.com'])
        assert set(json.loads(row['payload']))=={'stamp','counts','v'}
        assert set(row['$permissions'])=={f'{p}("user:demo")' for p in ('read','update','delete')}
        src=Path(__file__).resolve().parents[1]/'server'/'digest'/'test.js'
        subprocess.run(['node',str(src)],input=json.dumps(dict(row=row,prefs=prefs,left=left,done=done)),text=True,check=True)
    verify(1,0)
    t.locator('.task input').click();checked(t)
    verify(0,1)
    t.evaluate('window.digestDown=true')
    add(t,'Other');checked(t)
    assert t.evaluate('notes.length===2')
    t.evaluate('window.digestDown=false;journal.sync()')
    verify(1,1)
    t.evaluate('()=>journal.setDigest(null)')
    t.wait_for_function('window.digestRow===null')
    assert 'ritm_digest' not in prefs
    print('PASS client/server counts, owner rights, no task text, outage and disable')
