'use strict';
/* Live view of the car: speed, drive time, kilometres driven and the map, and whoever watches with the distance between the two. It only shows; there is no way from this page to the laptop or the car,
   and the place of whoever watches stays in this browser: it is sent nowhere. The way by road between the two is worked out here too (roads.js). After a drive, or without a signal, the last place stays.
   The one thing this page writes: when the bell is tapped, the address for notices that this phone's browser gives out (sw.js shows them). Only the laptop can read it.
   The private link carries <database>/<key> after its #. A browser never sends that part to the server of the page. */
const $=id=>document.getElementById(id);
const WEAK_S=5,GONE_S=20,OLD_S=15,REOPEN_S=45,FORGET_S=900,PLACE_S=10;
const LOOKS={dark:'https://tiles.openfreemap.org/styles/dark',light:'https://tiles.openfreemap.org/styles/liberty'};
const keep={get(k){try{return localStorage.getItem(k)}catch{return null}},set(k,v){try{localStorage.setItem(k,v)}catch{}}};

function readLink(){
  let text='';try{text=decodeURIComponent(location.hash.slice(1))}catch{}
  text=text||keep.get('link')||'';
  const m=/^(localhost:\d+|[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:firebasedatabase\.app|firebaseio\.com))\/([A-Za-z0-9_-]{24,})$/.exec(text);
  if(!m)return null;
  keep.set('link',text);          // (an icon on the home screen may open the page without the part after the #)
  return (m[1].startsWith('localhost')?'http://':'https://')+m[1]+'/live/'+m[2];
}

/* ---- the map ---- */
let look=keep.get('look')||(matchMedia('(prefers-color-scheme: light)').matches?'light':'dark');
document.documentElement.classList.toggle('light',look==='light');
maplibregl.setRTLTextPlugin('https://unpkg.com/@mapbox/mapbox-gl-rtl-text@0.3.0/dist/mapbox-gl-rtl-text.js',true).catch(()=>{});          // Hebrew and Arabic names the right way round
const map=new maplibregl.Map({container:'map',style:LOOKS[look],center:[20,30],zoom:1.2,maxPitch:60,attributionControl:{compact:true}});
map.addControl(new maplibregl.NavigationControl({visualizePitch:true}),'top-right');
map.addControl({
  onAdd(){const box=document.createElement('div');box.className='maplibregl-ctrl maplibregl-ctrl-group';const b=document.createElement('button');b.type='button';b.className='look';b.title=b.ariaLabel='Dark or light';b.textContent='\u25D0';
    b.onclick=()=>{look=look==='dark'?'light':'dark';keep.set('look',look);document.documentElement.classList.toggle('light',look==='light');map.setStyle(LOOKS[look])};box.append(b);this.box=box;return box},
  onRemove(){this.box.remove()}},'top-right');
let meButton=null;
map.addControl({
  onAdd(){const box=document.createElement('div');box.className='maplibregl-ctrl maplibregl-ctrl-group';const b=meButton=document.createElement('button');b.type='button';b.className='look';b.title=b.ariaLabel='Show me on the map';
    b.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="6.5"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><path d="M12 1.8v3.4M12 18.8v3.4M1.8 12h3.4M18.8 12h3.4"/></svg>';
    b.onclick=()=>me?hideMe():showMe(true);box.append(b);this.box=box;return box},
  onRemove(){this.box.remove()}},'top-right');
let bell=null;
map.addControl({
  onAdd(){const box=document.createElement('div');box.className='maplibregl-ctrl maplibregl-ctrl-group';const b=bell=document.createElement('button');b.type='button';b.className='look';b.title=b.ariaLabel='Notice when a drive starts and ends';
    b.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M6 16.5V10.5a6 6 0 0 1 12 0v6l1.6 2H4.4Z"/><path d="M10 21.2h4"/></svg>';
    b.onclick=()=>ring();box.append(b);this.box=box;return box},
  onRemove(){this.box.remove()}},'top-right');
map.addControl(new maplibregl.ScaleControl({maxWidth:110}),'bottom-left');
setTimeout(()=>{const box=document.querySelector('.maplibregl-ctrl-attrib');if(box){box.classList.remove('maplibregl-compact-show');box.removeAttribute('open')}},6000);          // (the sources of the map: shown first, then behind their i)

const car=document.createElement('div');car.className='car';
car.innerHTML='<svg viewBox="0 0 46 46"><circle cx="23" cy="23" r="21" fill="#0b0e12" fill-opacity=".85" stroke="#22d3ee" stroke-width="2.5"/><path d="M23 9 L33 34 L23 28.5 L13 34 Z" fill="#22d3ee"/></svg>';
const marker=new maplibregl.Marker({element:car,rotationAlignment:'map',pitchAlignment:'map'});
let trail=[],shown=false,follow=true;

function drawTrail(){const s=map.getSource('trail');if(s)s.setData({type:'Feature',properties:{},geometry:{type:'LineString',coordinates:trail.length>1?trail:[]}})}
/* the free dark map is nearly black: its roads and names in the dashboard's colours, bright enough for daylight */
const PAINT=[[/^background$/,'#10151b'],[/^water$/,'#143645'],[/^waterway/,'#143645'],[/^(landcover_wood|landuse_park)/,'#15241e'],[/^landuse_residential/,'#131a21'],[/^building/,'#1b232c'],
  [/^highway_(motorway|major)_casing/,'#0b0e12'],[/^highway_motorway_inner/,'#a9b8c8'],[/^highway_motorway_subtle/,'#7f90a2'],[/^highway_major_inner/,'#738396'],[/^highway_major_subtle/,'#5a6979'],[/^highway_minor/,'#3d4a58'],[/^(highway_path|road_pier)/,'#2c3743'],
  [/^railway.*dashline/,'#10151b'],[/^railway/,'#33404d'],[/^aeroway-runway-casing/,'#33404d'],[/^aeroway-(runway|taxiway)$/,'#222c36'],[/^boundary/,'#4a5868']];
const NAMES=[[/^water_name/,'#6cc3d9'],[/^highway_name/,'#c3cfdb'],[/^place_(other|suburb|village)/,'#aebccb'],[/^place_/,'#e8edf2']];
function recolour(){
  for(const {id,type} of map.getStyle().layers){
    if(type==='symbol'){const hit=NAMES.find(([like])=>like.test(id));if(hit){map.setPaintProperty(id,'text-color',hit[1]);map.setPaintProperty(id,'text-halo-color','#0b0e12');map.setPaintProperty(id,'text-halo-width',1.5)}}
    else{const hit=PAINT.find(([like])=>like.test(id));if(hit&&(type==='line'||type==='fill'||type==='background'))map.setPaintProperty(id,type+'-color',hit[1])}
  }
}
map.on('style.load',()=>{          // (also after a change between dark and light: the new style brings none of our own lines)
  if(look==='dark')recolour();
  for(const {id} of map.getStyle().layers)if(/country/.test(id))map.setLayoutProperty(id,'visibility','none');          // (a drive needs no names of countries)
  map.addSource('trail',{type:'geojson',data:{type:'Feature',properties:{},geometry:{type:'LineString',coordinates:[]}}});
  const line=(id,width,color)=>map.addLayer({id,type:'line',source:'trail',layout:{'line-cap':'round','line-join':'round'},paint:{'line-width':width,'line-color':color}});
  line('trail-edge',9,look==='dark'?'#083344':'#ffffff');line('trail-line',5,look==='dark'?'#22d3ee':'#0891b2');drawTrail();
  map.addSource('between',{type:'geojson',data:{type:'Feature',properties:{},geometry:{type:'LineString',coordinates:[]}}});          // (by road a line of its own on the road, else a dashed straight one)
  const between=(id,road,paint)=>map.addLayer({id,type:'line',source:'between',filter:['==',['get','road'],road],layout:{'line-cap':road?'round':'butt','line-join':'round'},paint},'trail-edge');
  between('way-edge',true,{'line-width':8,'line-color':look==='dark'?'#0b1f45':'#ffffff'});between('way-line',true,{'line-width':4.5,'line-color':'#3b82f6'});between('between',false,{'line-width':2.5,'line-color':'#3b82f6','line-dasharray':[2,2]});drawBetween();
});
function setFollow(on){follow=on;$('follow').hidden=on||!shown;if(on&&shown)map.easeTo({center:here(),zoom:map.getZoom()<12?14.5:map.getZoom(),duration:700})}
map.on('dragstart',()=>{if(follow)loose=performance.now();setFollow(false)});
$('follow').onclick=()=>setFollow(true);

/* ---- fingers come first ----
   map.jumpTo ends every touch that is under way: while the page followed the car with it, 60 times a second, a pinch never got through. So the page leaves the map alone as long as a finger is
   on it, and for a moment after (the second tap of a double tap). One finger moves the map away from the car; two fingers zoom around the car for as long as it is followed. */
const down=new Set(),area=map.getCanvasContainer();let touched=-1e9,loose=-1e9,pinching=false;
const held=t=>t-touched<(down.size?10000:550);          // (a finger that was never reported as lifted counts for 10 s, not for ever)
function pinch(on){
  if(on===pinching)return;
  pinching=on;if(on){follow=true;$('follow').hidden=true;map.dragPan.disable();map.touchZoomRotate.enable({around:'center'})}else{map.dragPan.enable();map.touchZoomRotate.enable();touched=-1e9}          // (after a pinch no second tap comes: back to the car at once)
}
function lift(e){if(down.delete(e.pointerId)){touched=performance.now();if(!down.size)pinch(false)}}
area.addEventListener('pointerdown',e=>{touched=performance.now();down.add(e.pointerId);if(down.size===2&&(follow||touched-loose<300))pinch(true)},true);          // (a first finger that slipped a little is still a pinch)
area.addEventListener('pointermove',e=>{if(down.has(e.pointerId))touched=performance.now()},true);
addEventListener('pointerup',lift,true);addEventListener('pointercancel',lift,true);

/* ---- whoever watches: their own place, in this browser only ---- */
let me=null,watch=null,both=false;
const spot=document.createElement('div');spot.className='me';const mine=new maplibregl.Marker({element:spot});
const metres=(a,b)=>{const r=Math.PI/180,x=Math.sin((b[1]-a[1])*r/2),y=Math.sin((b[0]-a[0])*r/2);return 12742000*Math.asin(Math.sqrt(x*x+Math.cos(a[1]*r)*Math.cos(b[1]*r)*y*y))};
const inWords=m=>m<950?Math.max(10,Math.round(m/10)*10)+' m':m<9950?(m/1000).toFixed(1)+' km':Math.round(m/1000)+' km';
/* by road: the quickest way from where the car is now, in the direction it drives; without one (no roads there, the file not here yet) and close by: the straight line */
const CLOSE_M=300;let roads=null,way=null;
const byRoad=()=>way&&metres(me,to)>CLOSE_M;
function findWay(){
  if(!me||!shown){way=null;if(roads)roads.postMessage({me,car:null});return}
  if(roads===null)try{roads=new Worker('roads.js?1');roads.onmessage=e=>{way=me&&shown&&e.data.metres!==null?e.data:null;apart()};roads.onerror=()=>{way=null;apart()}}catch{roads=false}
  if(roads)roads.postMessage({me,car:[to[0],to[1],now&&isNumber(now.h)?now.h:null,now&&isNumber(now.v)?now.v:0]});
}
function drawBetween(){const s=map.getSource('between'),road=!!(me&&shown&&byRoad());if(s)s.setData({type:'Feature',properties:{road},geometry:{type:'LineString',coordinates:road?way.line:me&&shown?[me,to]:[]}})}
function apart(){const f=$('far');f.hidden=!(me&&shown);if(!f.hidden)f.textContent=byRoad()?inWords(way.metres)+' by road':inWords(metres(me,to))+' away';drawBetween()}
function seeBoth(){if(!me||!shown)return;setFollow(false);const b=new maplibregl.LngLatBounds(me,me);b.extend(to);if(byRoad())for(const p of way.line)b.extend(p);map.fitBounds(b,{padding:{top:120,bottom:110,left:60,right:80},maxZoom:16,duration:900})}
function showMe(asked){
  if(!navigator.geolocation)return tellMe('No location here');
  if(watch!==null)navigator.geolocation.clearWatch(watch);both=asked;meButton.classList.add('on');
  watch=navigator.geolocation.watchPosition(p=>{me=[p.coords.longitude,p.coords.latitude];mine.setLngLat(me).addTo(map);findWay();apart();if(both){both=false;seeBoth()}},
    e=>{if(e.code===1||!me){hideMe();if(asked)tellMe(e.code===1?'Location not allowed':'Location not found')}},{enableHighAccuracy:true,maximumAge:10000,timeout:20000});
  keep.set('me','1');
}
function hideMe(){if(watch!==null){navigator.geolocation.clearWatch(watch);watch=null}me=null;mine.remove();meButton.classList.remove('on');keep.set('me','');findWay();apart()}
let said='';function tellMe(text){said=text;paint();setTimeout(()=>{said='';paint()},3500)}
$('far').onclick=seeBoth;
if(keep.get('me')&&navigator.permissions)navigator.permissions.query({name:'geolocation'}).then(p=>{if(p.state==='granted')showMe(false)}).catch(()=>{});          // (shown the last time, and still allowed)

/* between two positions the car glides, so that the map does not jump once a second */
let from=null,to=null,since=0,span=1000;
const here=(t=performance.now())=>{const k=Math.min(1,(t-since)/span);return [from[0]+(to[0]-from[0])*k,from[1]+(to[1]-from[1])*k]};
function moveTo(at,gap){
  if(!shown){from=to=at;since=performance.now();marker.setLngLat(at).addTo(map);shown=follow=true;map.jumpTo({center:at,zoom:15});$('follow').hidden=true;requestAnimationFrame(glide);findWay();apart();return}
  from=here();to=at;since=performance.now();span=Math.min(2500,Math.max(400,gap));findWay();if(!way)apart();
}
let off=null,drawn=0;          // (how far the middle of the map still is from the car after somebody moved it: it glides back)
function glide(t){
  if(!shown)return;
  if(!document.hidden){
    const p=here(t);marker.setLngLat(p);
    if(!follow||held(t)||map.isZooming()||map.isRotating()||map.isEasing())off=null;
    else{
      const c=map.getCenter(),k=Math.exp((drawn-t)/130);off=off||[c.lng-p[0],c.lat-p[1]];off=[off[0]*k,off[1]*k];
      const x=p[0]+off[0],y=p[1]+off[1];if(Math.abs(x-c.lng)+Math.abs(y-c.lat)>2e-7)map.jumpTo({center:[x,y]});          // (a car that stands still costs the phone nothing)
    }
  }
  drawn=t;requestAnimationFrame(glide);
}
function takeOff(){if(shown){marker.remove();shown=false}trail=[];drawTrail();$('follow').hidden=true;findWay();apart()}

/* ---- the values ---- */
let now=null,at=0,placed=-1e9,ended=false,source=null,heard=0,opening=true;          // (placed: when a place came last, a car can drive without one; opening: the line was opened a moment ago, so what comes next is what lay there, old or new)
const clock=t=>{const d=new Date(t),days=Math.round((new Date().setHours(0,0,0,0)-new Date(t).setHours(0,0,0,0))/864e5),at=d.toLocaleTimeString([],{hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  return days<1?at:days<7?d.toLocaleDateString('en-GB',{weekday:'short'})+' '+at:d.toLocaleDateString('en-GB',{day:'numeric',month:'short'})};
const isOld=()=>ended||performance.now()-at>FORGET_S*1000;          // (over, or long without a signal: the last place stays, the way goes)
const put=(id,value)=>{$(id).querySelector('b').textContent=value};
const isNumber=v=>typeof v==='number'&&isFinite(v);

function take(data){
  const t=performance.now(),first=now===null,lay=opening;heard=t;opening=false;
  if(!data){now=null;ended=false;takeOff();paint();return}
  const gap=t-at;now=data;ended=data.s==='off';
  const age=Date.now()-data.t;at=lay&&age>OLD_S*1000?t-age:t;          // (what lay there can be old; after that every message is new)
  if(isNumber(data.la)&&isNumber(data.lo)){
    const p=[data.lo,data.la],old=isOld();placed=at;
    if(isNumber(data.h))marker.setRotation(data.h);
    const last=trail[trail.length-1];if(!old&&(!last||Math.hypot((p[0]-last[0])*Math.cos(p[1]*Math.PI/180),p[1]-last[1])>1e-4)){trail.push(p);drawTrail()}
    moveTo(p,gap);
    if(!old&&(first||gap>20000))route();
  }
  paint();
}
function paint(){
  const box=$('status'),word=box.lastElementChild,age=(performance.now()-at)/1000,lost=at-placed>PLACE_S*1000;let state,text;          // (lost: it drives, but nobody knows where. What the map shows is an earlier place)
  if(!link){state='gone';text='This page needs its private link'}
  else if(!now){state='';text=heard?'Waiting for the car':'Connecting'}
  else if(ended){state='';text=isNumber(now.p)&&now.t-now.p>120000?'Last seen '+clock(now.p):'Not driving since '+clock(now.t)}          // (no position at the end of the drive: the map shows an earlier place)
  else if(age<WEAK_S){state='live';text=lost?'Live, no position':'Live'}
  else if(age<GONE_S){state='weak';text='Weak signal, '+Math.round(age)+' s'}
  else{state='gone';text='No signal since '+clock(Date.now()-age*1000)}
  const car=now&&typeof now.n==='string'?now.n.slice(0,16):'';          // (one page for more than one car)
  if(said){state='weak';text=said}else if(car)text=car+' \u00b7 '+text;
  box.className=state;word.textContent=text;
  if(trail.length&&isOld()){trail=[];drawTrail()}
  const values=now&&!ended&&age<GONE_S,old=values&&age>=WEAK_S;
  const minutes=values&&isNumber(now.d)?Math.floor(now.d):null,hours=minutes>=60;
  put('speed',values&&isNumber(now.v)?Math.round(now.v):'–');put('driven',values&&isNumber(now.k)?now.k<100?now.k.toFixed(1):Math.round(now.k):'–');
  put('time',minutes===null?'–':hours?Math.floor(minutes/60)+':'+String(minutes%60).padStart(2,'0'):minutes);$('time').querySelector('.unit').textContent=hours?'h:min':'min';
  for(const id of ['speed','time','driven'])$(id).classList.toggle('old',!!old);
  marker.setOpacity(!values||old||lost?'0.45':'1');
}
setInterval(paint,500);

/* the way driven before this page was opened (Google's polyline format, 5 decimals) */
function unpack(text){const out=[];let i=0,la=0,lo=0;const next=()=>{let shift=0,sum=0,b;do{b=text.charCodeAt(i++)-63;sum|=(b&31)<<shift;shift+=5}while(b>=32);return sum&1?~(sum>>1):sum>>1};while(i<text.length){la+=next();lo+=next();out.push([lo/1e5,la/1e5])}return out}
async function route(){try{const text=await(await fetch(link+'/trail.json')).json();if(typeof text==='string'&&text&&!isOld()){const old=unpack(text);trail=old.concat(trail.filter(p=>!old.length||trail.indexOf(p)>=trail.length-1));drawTrail()}}catch{}}

function listen(){
  if(source)source.close();
  source=new EventSource(link+'/now.json');opening=true;heard=heard||0;let opened=performance.now();
  source.onopen=()=>{opening=true};          // (also when the browser opens the line again by itself)
  for(const kind of ['put','patch'])source.addEventListener(kind,e=>{const m=JSON.parse(e.data);if(!m)return;if(m.path==='/')take(kind==='put'?m.data:{...now,...m.data});else take({...now,[m.path.slice(1)]:m.data})});
  source.addEventListener('keep-alive',()=>{heard=performance.now()});
  source.addEventListener('cancel',()=>{now=null;paint()});
  listen.opened=opened;
}
setInterval(()=>{          // a phone that slept or changed its network: open the line again
  if(!link||document.hidden)return;
  const t=performance.now();if(source.readyState===2||(t-Math.max(heard,listen.opened)>REOPEN_S*1000))listen();
},4000);
let hid=null;          // (when the page went out of sight, by both clocks: performance.now() can stand still while the phone sleeps)
document.addEventListener('visibilitychange',()=>{
  if(document.hidden){hid=[Date.now(),performance.now()];return}
  const slept=hid?Math.max(0,Date.now()-hid[0]-(performance.now()-hid[1])):0;at-=slept;heard-=slept;
  if(link&&performance.now()-heard>8000)listen();wake();
});
/* ---- the bell: a notice on this phone when a drive starts and when it is over ---- */
const letters=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const bytes=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
const phone=async sub=>link+'/push/'+letters(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(sub.endpoint)))+'.json';
const canRing=()=>!!link&&'serviceWorker' in navigator&&'PushManager' in window&&'Notification' in window;
async function register(){
  await navigator.serviceWorker.register('sw.js');const worker=await navigator.serviceWorker.ready,answer=await fetch(link+'/key.json'),key=answer.ok?await answer.json():null;
  if(typeof key!=='string')throw new Error('Notices are not ready yet');
  let sub=await worker.pushManager.getSubscription();
  if(sub&&letters(sub.options.applicationServerKey)!==key){await sub.unsubscribe();sub=null}          // (the laptop has another key now)
  if(!sub)sub=await worker.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:bytes(key)});
  const k=sub.toJSON().keys,written=await fetch(await phone(sub),{method:'PUT',body:JSON.stringify({e:sub.endpoint,p:k.p256dh,a:k.auth})});
  if(!written.ok)throw new Error('Notices are not ready yet');
  keep.set('bell','1');bell.classList.add('on');return worker;
}
async function silence(){
  keep.set('bell','');bell.classList.remove('on');const worker=await navigator.serviceWorker.getRegistration(),sub=worker&&await worker.pushManager.getSubscription();
  if(sub){await fetch(await phone(sub),{method:'DELETE'}).catch(()=>{});await sub.unsubscribe()}
}
async function ring(){
  if(!link)return;
  const apple=/iPhone|iPad/.test(navigator.userAgent)||navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1;
  if(!canRing())return tellMe(apple&&!navigator.standalone?'First: Share, Add to Home Screen':'No notices in this browser');
  if(bell.classList.contains('on')){await silence();return tellMe('Notices are off')}
  if(await Notification.requestPermission()!=='granted')return tellMe('Notices are blocked here');
  try{const worker=await register();tellMe('Notices are on');worker.showNotification('Live view',{body:'You get a notice when a drive starts and when it ends',icon:'icon.png',tag:'drive'})}
  catch(e){tellMe(/^Notices/.test(e.message)?e.message:'Not possible now')}
}

let lock=null;async function wake(){try{if(!document.hidden&&!lock){lock=await navigator.wakeLock.request('screen');lock.addEventListener('release',()=>{lock=null})}}catch{}}          // the screen stays on while the page is open

const link=readLink();
if(link){listen();wake();if(keep.get('bell')&&canRing()&&Notification.permission==='granted')register().catch(()=>{})}          // (a phone with the bell on asks again every time: the link or the laptop's key can be new)
paint();
