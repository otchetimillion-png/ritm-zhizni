"""Model owner-only migration receipts separately from journal rows."""
from hashlib import sha256
from time import monotonic

class Receipts:
    def __init__(self):
        self.row=None
        self.writes=[]
        self.fail=False
        self.staged=None
        self.id=sha256(b'migration_v2:demo').hexdigest()[:36]
        self.rights=['read("user:demo")','update("user:demo")']

    def request(self,method,path,body):
        if self.fail:return {'errorCode':403}
        if path.endswith('/transactions'):
            return {'$id':'receipt','status':'pending'}
        if path.endswith('/transactions/receipt'):
            if body.get('commit'):
                self.row=self.staged
                self.writes.append(self.row['state'])
                return {'status':'committed'}
            return {'status':'rolled_back'}
        if method=='post':
            if self.row:return {'errorCode':409}
            assert body['permissions']==self.rights and body['rowId']==self.id
        else:
            assert path.endswith('/rows/'+self.id)
            if method=='get':return self.row or {'errorCode':404}
            assert self.row and method=='patch'
        assert set(body['data'])=={'state'}
        row={'$id':self.id,'$permissions':self.rights,**body['data']}
        if body.get('transactionId'):
            self.staged=row
        else:
            self.row=row
            self.writes.append(row['state'])
        return row

    def wait(self,t,state):
        until=monotonic()+8
        while monotonic()<until and (not self.row or self.row['state']!=state):
            t.wait_for_timeout(100)
        assert self.row and self.row['state']==state,self.writes
