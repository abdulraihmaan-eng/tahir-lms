const C='tahir-lms-v21';
self.addEventListener('install',e=>{e.waitUntil(caches.open(C).then(c=>c.addAll(['/','/index.html','/app.js','/style.css','/logo.jpg','/manifest.webmanifest'])));self.skipWaiting();});
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==C).map(k=>caches.delete(k)))).then(()=>clients.claim())));
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url);
  if(u.pathname.startsWith('/api/'))return; // never cache LMS data
  e.respondWith(fetch(e.request).then(r=>{const c=r.clone();caches.open(C).then(x=>x.put(e.request,c));return r;}).catch(()=>caches.match(e.request)));
});

self.addEventListener('push',e=>{
  let d={title:'TAHIR LMS',body:'',url:'/'};
  try{d={...d,...e.data.json()};}catch{try{d.body=e.data.text();}catch{}}
  e.waitUntil(self.registration.showNotification(d.title,{body:d.body,icon:'/icons/icon-192.png?v=6',badge:'/icons/icon-192.png?v=6',tag:d.tag||undefined,data:{url:d.url||'/'},vibrate:[200,100,200]}));
});
self.addEventListener('notificationclick',e=>{
  e.notification.close();
  const url=(e.notification.data&&e.notification.data.url)||'/';
  e.waitUntil(clients.matchAll({type:'window',includeUncontrolled:true}).then(cs=>{
    for(const c of cs){if('focus' in c){c.navigate(url);return c.focus();}}
    return clients.openWindow(url);
  }));
});
