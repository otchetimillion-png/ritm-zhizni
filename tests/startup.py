"""Simulate legacy accounts with no journal or digest tables populated."""
import json

def check(phone,add,checked,prefs,table,receipts,device,reopen,plain):
    cfg=dict(am='06',pm='21',zone='Europe/Moscow',device='other-device',
             sub=dict(endpoint='https://web.push.apple.com/example',keys=dict(auth='A'*22,p256dh='B'*87)))
    if plain:
        prefs['ritm_digest']=cfg
        phone.reload()
        phone.wait_for_function('window.digestRow')
        assert json.loads(phone.evaluate('digestRow.payload'))['counts']==[]
        assert not table
    add(phone,'Legacy');checked(phone)
    if not plain:
        phone.evaluate('cfg=>journal.setDigest(cfg)',cfg)
        phone.wait_for_function('window.digestRow')
    backup=prefs['ritm_v1']
    schedule={k:cfg[k] for k in ('am','pm','zone')}
    ctx=phone.context
    # Simulate a pre-migration installation, which has no verified scope.
    phone.evaluate("localStorage.removeItem('ritm.primary.demo')")
    phone.close()
    table.clear()
    prefs.pop('ritm_bridge',None)
    receipts.row=None
    t=device(False) if plain else reopen(ctx)
    t.wait_for_function('window.digestRow',timeout=20000)
    checked(t)
    receipts.wait(t,'verified')
    assert len(table)==2 and prefs['ritm_v1']==backup
    assert t.evaluate('notes.length===1')
    assert prefs['ritm_digest']['device']==cfg['device']
    row=t.evaluate('digestRow')
    saved=json.loads(row['payload'])
    assert saved['schedule']==schedule and len(saved['counts'])==1
    assert 'other-device' not in row['payload'] and 'Legacy' not in row['payload']
    # Previous release row, then network loss and reconnection.
    t.context.set_offline(True)
    t.evaluate("""()=>{const v=JSON.parse(digestRow.payload);delete v.schedule;
      digestRow.payload=JSON.stringify(v);window.digestWrites=0}""")
    t.context.set_offline(False)
    t.wait_for_function('window.digestWrites===1')
    t.wait_for_function("journal.digestStatus.includes('расписание сохранено')")
    assert t.evaluate('digestRow')==row
    t.evaluate("()=>{window.digestReads=0;dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));}")
    t.wait_for_function("window.digestReads>0 && journal.digestStatus.includes('расписание сохранено')")
    assert t.evaluate('window.digestWrites')==1 and len(table)==2
    print('PASS startup, subscription retained, schedule upgrade on reconnect, no duplicates')
