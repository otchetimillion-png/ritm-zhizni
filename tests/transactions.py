"""Model of TablesDB transaction staging and atomic commit for isolated browser tests."""
import itertools

class Transactions:
    def __init__(self, rows):
        self.rows=rows
        self.pending={}
        self.ids=itertools.count()
        self.conflicts=0

    def request(self, method, path, body):
        if path=='/v1/tablesdb/transactions':
            assert method=='post' and body=={'ttl':60}
            tid='tx'+str(next(self.ids))
            self.pending[tid]={}
            return {'$id':tid,'status':'pending'}
        if path.startswith('/v1/tablesdb/transactions/'):
            tid=path.split('/')[-1]
            assert method=='patch'
            if body=={'rollback':True}:
                self.pending.pop(tid,None)
                return {'$id':tid,'status':'rolled_back'}
            assert body=={'commit':True}
            changes=self.pending.pop(tid)
            if any(self.rows.get(i)!=old for i,(old,new) in changes.items()):
                self.conflicts+=1
                return {'errorCode':409}
            self.rows.update({i:new for i,(old,new) in changes.items()})
            return {'$id':tid,'status':'committed'}
        if method=='get':
            assert 'transactionId' not in body and len(self.rows)<50
            return {'rows':[self.rows[k] for k in sorted(self.rows)]}
        tid=body['transactionId']
        i=body.get('rowId') or path.split('/')[-1]
        assert method in ('post','patch')
        if (method=='patch')!=(i in self.rows):
            return {'errorCode':409}
        row={'$id':i,'$permissions':body['permissions'],**body['data']}
        self.pending[tid][i]=(self.rows.get(i),row)
        return row

def race(phone,pc,checked,add,tx):
    # Hold a two-row commit after the last client-side read, then let
    # another session publish an edit to the very same record.
    pc.evaluate('window.holdCommit=true')
    pc.get_by_text('Shared',exact=True).click()
    pc.fill('#entry','Renamed')
    pc.click('#form header button:last-child')
    add(pc,'Second')
    pc.wait_for_function('window.readyToCommit')
    assert len(tx.pending)==1 and len(next(iter(tx.pending.values())))==3
    assert len(tx.rows)==2
    phone.locator('.task input').click()
    checked(phone)
    assert len(tx.rows)==2
    winning=dict(tx.rows)
    phone.close()
    pc.evaluate('window.holdCommit=false;finishCommit()')
    pc.wait_for_function("journal.mirrorStatus.includes('другом устройстве')")
    assert tx.conflicts==1 and not tx.pending and tx.rows==winning
    checked(pc)
    assert pc.evaluate("notes.length===2 && notes.some(n=>n.b[0].v==='Renamed' && n.b[0].done)")
    print('PASS stale multi-row commit rejected, winner retained, automatic retry merged edits')
    pc.evaluate('window.loseResponse=true')
    add(pc,'Lost response')
    pc.wait_for_function("journal.mirrorStatus.includes('отложен')")
    assert len(tx.rows)==4 and not tx.pending
    persisted=dict(tx.rows)
    checked(pc)
    assert persisted==tx.rows and pc.evaluate('notes.length===3')
    print('PASS lost commit response recovered by read without duplicate write')
    pc.evaluate('window.staged=false;window.failAfterStage=true')
    add(pc,'Interrupted')
    pc.wait_for_function("journal.mirrorStatus.includes('отложен')")
    assert persisted==tx.rows and not tx.pending
    checked(pc)
    assert len(tx.rows)==5 and pc.evaluate('notes.length===4')
    print('PASS stage interrupted, rollback verified, retry committed')
