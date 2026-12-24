"""Optional server-side summary. Requires an existing read-only Appwrite key.
No local files, account identifiers, preferences or email addresses are printed.
"""
from hashlib import sha256
import json
import os
from urllib.parse import urlencode
from urllib.request import Request, build_opener, HTTPRedirectHandler
from urllib.error import HTTPError, URLError

PROJECT='6b2ae757003bbfa07b14'
TABLE='/tablesdb/6b2aeae4002dec3202db/tables/6b2d8f0700111527574c/rows'

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):
        return None

def pages(path,field,key):
    opener=build_opener(NoRedirect)
    cursor=None
    while True:
        queries=[dict(method='limit',values=[100]),dict(method='orderAsc',attribute='$id')]
        if cursor:
            queries.append(dict(method='cursorAfter',values=[cursor]))
        params=urlencode({f'queries[{i}]':json.dumps(q) for i,q in enumerate(queries)})
        req=Request('https://fra.cloud.appwrite.io/v1'+path+'?'+params,
                    headers={'X-Appwrite-Project':PROJECT,'X-Appwrite-Key':key})
        with opener.open(req,timeout=20) as res:
            items=json.load(res)[field]
        for item in items:
            if cursor and item['$id']<=cursor:
                raise ValueError('pagination')
            cursor=item['$id']
            yield item
        if len(items)<100:
            break

def summary(users,rows):
    owners={sha256(('migration_v2:'+u['$id']).encode()).hexdigest()[:36]:u['$id'] for u in users}
    counts=dict(total=len(owners),verified=0,error=0,empty=0,unknown=0,ignored=0)
    for row in rows:
        owner=owners.get(row['$id'])
        state=row.get('state')
        if not owner or state not in ('verified','error','empty') or sorted(row.get('$permissions',[]))!=[
                f'read("user:{owner}")',f'update("user:{owner}")']:
            counts['ignored']+=1
            continue
        del owners[row['$id']]
        counts[state]+=1
    counts['unknown']=len(owners)
    return counts

if __name__=='__main__':
    key=os.environ.get('APPWRITE_READ_KEY')
    if not key:
        raise SystemExit('Требуется APPWRITE_READ_KEY в окружении администратора.')
    try:
        stats=summary(pages('/users','users',key),pages(TABLE,'rows',key))
    except (HTTPError,URLError,TimeoutError,KeyError,ValueError,TypeError):
        raise SystemExit('Неполный ответ Appwrite. Отчёт не сформирован.')
    for label,value in zip(('Всего аккаунтов','Подтвердили переход','Ошибки до перехода','Без записей','Нет отчёта','Пропущено строк'),stats.values()):
        print(label,'—',value)
