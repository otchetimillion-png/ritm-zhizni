const name='ritm-zhizni-49',assets=['./health.js','./migration.js','./erase.js','./tables.js','./nacl-fast.min.js','./vault.js','./bell-192.png','./voice.js','./pencil-32.png','./sync.js','./account.js','./sdk.js','./backup.js','./','./pencil-180.png','./pencil-192.png','./pencil-512.png','./manifest.webmanifest']
self.oninstall=e=>e.waitUntil((async()=>{
 const c=await caches.open(name)
 await Promise.all(assets.map(async path=>{
 const r=await fetch(path,{cache:'reload'})
 if(!r.ok||r.redirected)throw Error(path)
 await c.put(path,r)
 }))
 await self.skipWaiting()
})())
self.onactivate=e=>e.waitUntil(self.clients.claim())
self.onfetch=e=>{
 const url=new URL(e.request.url)
 if(e.request.method!=='GET'||url.origin!==location.origin)return
 const path=assets.find(p=>new URL(p,self.registration.scope).pathname===url.pathname)
 if(!path||url.search)return
 e.respondWith(fetch(e.request).catch(async()=>await (await caches.open(name)).match(path)||Response.error()))
}
self.addEventListener('push',event=>{
 const {body:original,tag}=event.data.json()
 const hour=new Date().getHours()
 const greeting=hour<6?'':hour<10?'Доброе утро! ':hour<17?'Добрый день! ':'Добрый вечер! '
 const body=original.replace(/^Доброе утро! /,greeting).replace(/^Итоги дня[.] /,hour>=17?'Итоги дня. ':greeting)
 event.waitUntil(self.registration.showNotification('Ритм жизни',{body,tag,icon:'./bell-192.png'}))
})
self.addEventListener('notificationclick',event=>{
 event.notification.close()
 event.waitUntil((async()=>{
  const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true})
  const app=windows.find(w=>w.url.startsWith(self.registration.scope))
  if(app){app.postMessage('ritm-today');return app.focus()}
  return self.clients.openWindow(self.registration.scope)
 })())
})
