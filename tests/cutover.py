"""Run via python tests/two_devices.py --cutover. No production credentials."""
def drill(phone,pc,key,add,checked,reopen,device,prefs,table):
    ctx=phone.context
    prior=dict(prefs)
    add(phone,'Immediate')
    phone.close()
    assert prefs==prior
    add(pc,'Other');checked(pc)
    phone=reopen(ctx)
    phone.wait_for_function('notes.length===3')
    checked(phone)
    assert len(table)==4
    print('PASS close before upload, concurrent PC edit, reopen original storage and sync')

    phone.get_by_text('Other',exact=True).click()
    phone.click('#removeNote')
    phone.locator('.task').filter(has_text='Shared').locator('input').click()
    checked(phone)
    pc.reload()
    pc.wait_for_function('notes.length===2')
    checked(pc)
    # Both clients have read the same revision. Release B only after A has closed.
    for t,name in [(phone,'A'),(pc,'B')]:
        t.evaluate('window.hold=true')
        add(t,name)
        t.wait_for_function('window.waiting')
    phone.evaluate('window.hold=false;release()')
    checked(phone)
    phone.close()
    pc.evaluate('window.hold=false;release()')
    pc.wait_for_function("notes.length===4")
    checked(pc)
    assert len(table)==6
    pc.close()
    # Both original devices are closed. Inspect the profile before any repair on a new client.
    saved=prefs['ritm_v1']
    clean=device(False)
    clean.click('.guest')
    if not clean.is_visible('[data-action=unlock]'):clean.click('#security summary')
    clean.fill('#vaultPanel input',key);clean.click('[data-action=unlock]')
    clean.wait_for_selector('[data-action=reveal]');clean.click('#leave')
    names=lambda t:sorted(t.evaluate('notes.map(n=>n.b[0].v)'))
    assert names(clean)==['A','B','Immediate','Shared']
    checked(clean)
    assert prefs['ritm_v1']==saved and len(table)==6
    print('PASS stale write repaired, both originals closed, fresh profile has A and B')
    import copy
    previous=copy.deepcopy(table)
    # Reverse the devices. Commit a rename, then release a stale checkbox write.
    mobile=device(True)
    mobile.click('.guest')
    if not mobile.is_visible('[data-action=unlock]'):mobile.click('#security summary')
    mobile.fill('#vaultPanel input',key);mobile.click('[data-action=unlock]')
    mobile.wait_for_selector('[data-action=reveal]');mobile.click('#leave')
    checked(mobile)
    for t in (clean,mobile):
        t.evaluate('window.hold=true')
    clean.get_by_text('Immediate',exact=True).click()
    clean.fill('#entry','Updated')
    clean.click('#form header button:last-child')
    clean.wait_for_function('window.waiting')
    mobile.locator('.task').filter(has_text='Immediate').locator('input').click()
    mobile.wait_for_function('window.waiting')
    clean.evaluate('window.hold=false;release()')
    checked(clean)
    clean.close()
    mobile.evaluate('window.hold=false;release()')
    mobile.wait_for_function("notes.some(n=>n.b[0].v==='Updated' && n.b[0].done)")
    checked(mobile)
    assert names(mobile)==['A','B','Shared','Updated'] and len(table)==6
    print('PASS closed desktop rename + delayed mobile checkbox, no duplicate')
    expected=mobile.evaluate('notes')
    mobile.close()
    prefs.clear()
    fresh=device(False)
    fresh.wait_for_function('journal.locked')
    assert fresh.evaluate("!localStorage.getItem('ritm.user.demo') && !notes.length")
    fresh.click('.guest')
    if not fresh.is_visible('[data-action=unlock]'):fresh.click('#security summary')
    def attempt(value,reason):
        fresh.fill('#vaultPanel input',value)
        fresh.click('[data-action=unlock]')
        fresh.wait_for_function("reason=>document.querySelector('#vaultPanel [role=status]')?.textContent.includes(reason)",arg=reason)
        assert fresh.evaluate("journal.locked && !localStorage.getItem('ritm.user.demo') && !notes.length")
    mid=next(i for i in table if i.startswith('manifest.'))
    rid=next(i for i in table if i!=mid)
    for i in (rid,mid):
        lost=table.pop(i)
        attempt(key,'полноту')
        table[i]=lost
    changed,=[i for i in table if i!=mid and table[i]!=previous[i]]
    current=table[changed]
    table[changed]=previous[changed]
    attempt(key,'полноту')
    table[changed]=current
    attempt('00'*32,'Проверь ключ')
    assert fresh.evaluate("async()=>!(await vault.recall('demo'))")
    print('PASS missing row, stale row, missing manifest and wrong key rejected without local changes')
    before=dict(table)
    fresh.fill('#vaultPanel input',key)
    fresh.click('[data-action=unlock]')
    fresh.wait_for_selector('[data-action=reveal]')
    assert 'восстановлены' in fresh.locator('#vaultPanel').text_content()
    fresh.click('#leave')
    assert fresh.evaluate('notes')==expected
    fresh.wait_for_function("document.querySelector('#localStatus').textContent.includes('Старый журнал')")
    assert fresh.evaluate("""k=>JSON.parse(vault.open(vault.read(k),'local:demo',
        localStorage['ritm.user.demo'])).filter(n=>n.deleted).length""",key)==1
    fresh.context.set_offline(True)
    fresh.reload()
    fresh.wait_for_function('notes.length===4')
    assert fresh.evaluate('notes')==expected and not prefs and table==before
    print('PASS UI unlock with key only, empty profile, 4 exact records + deletion, offline restart')
