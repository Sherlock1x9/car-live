'use strict';
/* Shows the notices of the live view, also while the page is closed. It keeps nothing and changes no request of the page. */
const clock=t=>new Date(t).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
function words(m){
  if(m.s==='test')return 'Test';
  if(m.s!=='off')return 'Drive started at '+clock(m.t);
  const time=m.d>=60?Math.floor(m.d/60)+':'+String(m.d%60).padStart(2,'0')+' h':m.d+' min';
  return 'Drive ended at '+clock(m.t)+(Number.isFinite(m.d)?' \u00b7 '+time:'')+(Number.isFinite(m.k)?' \u00b7 '+(m.k<100?m.k.toFixed(1):Math.round(m.k))+' km':'');
}
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('push',e=>{
  let m={};try{m=e.data.json()}catch{}
  const known=Number.isFinite(m.t);
  e.waitUntil(self.registration.showNotification(typeof m.n==='string'&&m.n||'Live view',{body:known?words(m):'The live view has changed',icon:'icon.png',tag:'drive',renotify:true,timestamp:known?m.t:Date.now()}));          // (one at a time: the end takes the place of the start)
});
self.addEventListener('notificationclick',e=>{
  e.notification.close();
  e.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(open=>open.length?open[0].focus():self.clients.openWindow('./')));
});
