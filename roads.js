'use strict';
/* The way by road from the car to whoever watches, worked out on this phone: the roads come as one file (roads.bin; live_roads.py makes it and describes it), and that file is the only thing ever asked for.
   Neither place leaves the phone. It runs beside the page (a worker), so the map never waits for it.
   In:  {me:[longitude,latitude]} or {me:null}, {car:[longitude,latitude,heading,speed]}.   Out: {metres,line}, or {metres:null} where there is no way by road. */
const LIGHT_S=22;          // a light costs this much on average (live_roads.py: LIGHT_S)
const M=1.1119493;          // metres in 1e-5 degrees of latitude
const CAR_REACH=60,CAR_FAR=400,ME_REACH=2500,MOVED=40,GAP=1500;          // metres
const STANDS=6;          // below this many km/h the heading says nothing
const LANES=5,OFF=9,TURN=14,WORST=10,BREAK=9,KEEP=.9,LEAD=8;          // how well a road fits: metres beside it (the first five are the lanes), degrees against it, the worst mark of one moment; the price of a road the car cannot have reached; how long the past counts; how much better another road must be
const SURE=600,SURE_PART=.05;          // the other direction has to be this much shorter: metres (half of a short way), and a part of the way
const BLOCK=64,RETRY_MS=60000;

/* ---- the file ---- */
function read(bytes){
  let at=6;if(String.fromCharCode(...bytes.subarray(0,6))!=='ROADS1')throw new Error('not a road file');
  const num=()=>{let x=bytes[at++];if(x<128)return x;let v=x&127,k=128;do{x=bytes[at++];v+=(x&127)*k;k*=128}while(x>127);return v},step=()=>{const v=num();return v&1?-(v+1)/2:v/2};
  const N=num(),E=num(),P=num(),R=num(),la=new Int32Array(N),lo=new Int32Array(N),from=new Int32Array(E),to=new Int32Array(E),time=new Float32Array(E),long=new Float32Array(E),first=new Int32Array(E+1),pa=new Int32Array(P),po=new Int32Array(P);
  for(let i=0,a=0,o=0;i<N;i++){la[i]=a+=step();lo[i]=o+=step()}
  for(let i=0,a=0;i<E;i++)from[i]=a+=num();
  for(let i=0;i<E;i++)to[i]=from[i]+step();
  const kind=bytes.slice(at,at+=E),speed=bytes.slice(at,at+=E);
  for(let i=0;i<E;i++)long[i]=step();
  for(let i=0;i<E;i++)first[i+1]=first[i]+num();
  const boxes=new Int32Array(4*Math.ceil(E/BLOCK));
  for(let i=0;i<E;i++){          // the bends, the length, and a box around every 64 roads (they lie close together) to find a place quickly
    const f=from[i],t=to[i],east=Math.cos(la[f]*Math.PI/18e6),b=4*Math.floor(i/BLOCK);let a=la[f],o=lo[f],sum=0;
    if(i%BLOCK===0){boxes[b]=boxes[b+2]=a;boxes[b+1]=boxes[b+3]=o}
    for(let p=first[i];p<=first[i+1];p++){
      let y,x;if(p<first[i+1]){pa[p]=y=a+step();po[p]=x=o+step()}else{y=la[t];x=lo[t]}
      sum+=Math.hypot((x-o)*east,y-a);a=y;o=x;
      if(y<boxes[b])boxes[b]=y;else if(y>boxes[b+2])boxes[b+2]=y;
      if(x<boxes[b+1])boxes[b+1]=x;else if(x>boxes[b+3])boxes[b+3]=x;
    }
    long[i]=Math.max(1,long[i]+Math.round(sum*M));time[i]=long[i]*3.6/speed[i]+(kind[i]>>2)*LIGHT_S/2;
  }
  /* A road with its direction is 2 x its number, + 1 from its beginning. `end` = the node where it arrives; where a turn is forbidden after it, a second copy of that node, from which only the allowed roads go on. */
  const end=new Int32Array(2*E),rules=[];for(let i=0;i<E;i++){end[2*i]=from[i];end[2*i+1]=to[i]}
  const here=new Int32Array(N+1);for(let i=0;i<E;i++){here[from[i]]++;if(to[i]!==from[i])here[to[i]]++}
  for(let i=0,sum=0;i<=N;i++){const k=here[i];here[i]=sum;sum+=k}
  const put=here.slice(),touch=new Int32Array(here[N]);for(let i=0;i<E;i++){touch[put[from[i]]++]=i;if(to[i]!==from[i])touch[put[to[i]]++]=i}
  for(let r=0,key=0;r<R;r++){
    key+=num();const bits=bytes[at++],node=end[key],next=[];let k=0;
    for(let p=here[node];p<here[node+1];p++)for(const d of [1,0]){const i=touch[p];if((d?from[i]:to[i])===node&&(d||!(kind[i]&1))){if(bits>>k&1)next.push(2*i+d);k++}}
    rules.push([key,next]);
  }
  rules.forEach(([key],r)=>{end[key]=N+r});
  const into=new Int32Array(N+R+1);let count=0;const every=visit=>{for(let i=0;i<E;i++){visit(from[i],2*i+1);if(!(kind[i]&1))visit(to[i],2*i)}rules.forEach(([,next],r)=>{for(const x of next)visit(N+r,x)})};
  every((_,x)=>{into[end[x]]++;count++});for(let i=0,sum=0;i<=N+R;i++){const k=into[i];into[i]=sum;sum+=k}
  const fill=into.slice(),source=new Int32Array(count),by=new Int32Array(count);every((n,x)=>{const p=fill[end[x]]++;source[p]=n;by[p]=x});
  const out=new Int32Array(N+R+1),go=new Int32Array(count);every(n=>{out[n]++});for(let i=0,sum=0;i<=N+R;i++){const k=out[i];out[i]=sum;sum+=k}
  const free=out.slice();every((n,x)=>{go[free[n]++]=x});
  return {N,E,la,lo,from,to,kind,time,long,first,pa,po,boxes,end,into,source,by,out,go,ways:[0,1].map(()=>({cost:new Float32Array(N+R),far:new Float32Array(N+R),by:new Int32Array(N+R),on:new Int32Array(N+R)}))};
}

/* ---- the nearest roads ---- */
function near(net,lon,lat,heading,reach){          // [{x: road and direction, off: metres beside it, along: metres driven on it, mark: how badly it fits}]
  const {la,lo,from,to,kind,first,pa,po,boxes,long}=net,Y=lat*1e5,X=lon*1e5,east=Math.cos(lat*Math.PI/180),r=reach/M,rx=r/east,out=[];
  for(let b=0;b<boxes.length;b+=4){
    if(Y<boxes[b]-r||Y>boxes[b+2]+r||X<boxes[b+1]-rx||X>boxes[b+3]+rx)continue;
    for(let i=b/4*BLOCK,stop=Math.min(net.E,i+BLOCK);i<stop;i++){
      let a=(la[from[i]]-Y)*M,o=(lo[from[i]]-X)*east*M,sum=0;const best=[null,null];
      for(let p=first[i];p<=first[i+1];p++){
        const last=p===first[i+1],c=((last?la[to[i]]:pa[p])-Y)*M,e=((last?lo[to[i]]:po[p])-X)*east*M,dy=c-a,dx=e-o,q=dx*dx+dy*dy,t=q?Math.max(0,Math.min(1,-(o*dx+a*dy)/q)):0,off=Math.hypot(o+t*dx,a+t*dy),size=Math.sqrt(q);
        if(off<=reach)for(let d=kind[i]&1;d<2;d++){
          const turn=heading===null?0:Math.abs(((Math.atan2(dx,dy)*180/Math.PI+(d?0:180)-heading)%360+540)%360-180);
          if(turn<=75){const side=Math.max(0,off-LANES),mark=Math.min(WORST,side*side/(2*OFF*OFF)+turn*turn/(2*TURN*TURN)+off*.01);if(!best[d]||mark<best[d].mark||(mark===best[d].mark&&off<best[d].off))best[d]={x:2*i+d,off,along:sum+t*size,mark}}
        }
        sum+=size;a=c;o=e;
      }
      for(const f of best)if(f){f.along=f.along/(sum||1)*long[i];if(!(f.x&1))f.along=long[i]-f.along;out.push(f)}
    }
  }
  return out;
}

/* ---- between every junction of the country and whoever watches: the quickest way there [0] and from there [1]; worked out once for every place of theirs ----
   `by` = the road to take at a junction (~road: only a part of it, to their place), `on` = the junction after it. */
function spread(net,lon,lat){
  const {into,source,by,out,go,time,long,from,to,end,kind}=net;let found=[];
  for(let reach=120;!found.length&&reach<=ME_REACH;reach*=3)found=near(net,lon,lat,null,reach);
  if(!found.length)return null;
  const beside=f=>kind[f.x>>1]&2?f.off*3+30:f.off,least=Math.min(...found.map(beside)),goals=new Map(),keys=new Float32Array(go.length+16),items=new Int32Array(go.length+16);          // (a phone indoors is some metres off: a motorway behind the house is not where they are)
  for(const f of found)if(beside(f)<=least+15)goals.set(f.x,f);
  net.ways.forEach((way,away)=>{
    const {cost,far}=way;let size=0;cost.fill(Infinity);
    const reach=(n,c,m,x,v)=>{if(c>=cost[n])return;cost[n]=c;far[n]=m;way.by[n]=x;way.on[n]=v;let i=size++;while(i){const p=i-1>>1;if(keys[p]<=c)break;keys[i]=keys[p];items[i]=items[p];i=p}keys[i]=c;items[i]=n};
    for(const [x,f] of goals){const i=x>>1,part=away?long[i]-f.along:f.along;reach(away?end[x]:x&1?from[i]:to[i],part/long[i]*time[i]+(beside(f)-least)/1.2,part+f.off,~x,-1)}
    while(size){
      const c=keys[0],v=items[0],k=keys[--size],w=items[size];for(let i=0;;){let q=2*i+1;if(q<size&&q+1<size&&keys[q+1]<keys[q])q++;if(q>=size||keys[q]>=k){keys[i]=k;items[i]=w;break}keys[i]=keys[q];items[i]=items[q];i=q}
      if(c>cost[v])continue;
      if(away)for(let p=out[v];p<out[v+1];p++){const x=go[p];reach(end[x],cost[v]+time[x>>1],far[v]+long[x>>1],x,v)}
      else for(let p=into[v];p<into[v+1];p++){const x=by[p];reach(source[p],cost[v]+time[x>>1],far[v]+long[x>>1],x,v)}
    }
  });
  return goals;
}

/* ---- the way from the car ---- */
function draw(net,x,a,b,line){          // the line of road x from `a` to `b` metres after its beginning
  const {la,lo,from,to,first,pa,po,long}=net,i=x>>1,n=first[i+1]-first[i]+2,point=k=>{if(!(x&1))k=n-1-k;return k===0?[lo[from[i]],la[from[i]]]:k===n-1?[lo[to[i]],la[to[i]]]:[po[first[i]+k-1],pa[first[i]+k-1]]},east=Math.cos(la[from[i]]*Math.PI/18e6),size=(p,q)=>Math.hypot((q[0]-p[0])*east,q[1]-p[1]);
  let sum=0,p=point(0);for(let k=1;k<n;k++){const q=point(k);sum+=size(p,q);p=q}
  const scale=sum?long[i]/sum:1,add=(u,v,t)=>line.push([(u[0]+(v[0]-u[0])*t)/1e5,(u[1]+(v[1]-u[1])*t)/1e5]);let s=0;p=point(0);
  for(let k=1;k<n;k++){const q=point(k),d=size(p,q)*scale;if(s+d>=a&&s<=b){if(!line.length||s<a)add(p,q,d?Math.max(0,(a-s)/d):0);add(p,q,d?Math.min(1,(b-s)/d):1)}s+=d;p=q}
}
/* How far it is between a place on a road and whoever watches: on from here to them, or (away) from them to here, for a car that drives away: it would otherwise be as far as the next place to turn, and back.
   Near every junction the two are about the same, so the other one has to be clearly shorter. {metres, away, node} */
function between(net,goals,f,away){
  const {end,into,source,by,long}=net,goal=goals.get(f.x),[there,back]=net.ways,v=end[f.x];let u=-1;for(let p=into[v];p<into[v+1];p++)if(by[p]===f.x&&(u<0||back.cost[source[p]]<back.cost[u]))u=source[p];
  const beside=goal?Math.abs(goal.along-f.along)+goal.off:0,more=m=>m+Math.min(SURE,m/2)+m*SURE_PART;          // (both on the same road: node -1)
  const a=goal&&goal.along>=f.along?{metres:beside,away:false,node:-1}:{metres:there.cost[v]===Infinity?Infinity:there.far[v]+long[f.x>>1]-f.along,away:false,node:v};
  const b=goal&&goal.along<=f.along?{metres:beside,away:true,node:-1}:{metres:u<0||back.cost[u]===Infinity?Infinity:back.far[u]+f.along,away:true,node:u};
  return away?(b.metres>more(a.metres)?a:b):(a.metres>more(b.metres)?b:a);
}
function lineOf(net,goals,f,t){          // the way itself, from the car to them
  const {long,ways}=net,line=[],goal=goals.get(f.x);
  if(t.node<0){if(t.away)draw(net,f.x,goal.along,f.along,line);else draw(net,f.x,f.along,goal.along,line)}
  else{
    const {by,on}=ways[t.away?1:0],roads=[];for(let v=t.node;v>=0;v=on[v])roads.push(by[v]);
    if(t.away){for(const y of roads.reverse())draw(net,y<0?~y:y,y<0?goals.get(~y).along:0,long[(y<0?~y:y)>>1],line);draw(net,f.x,0,f.along,line)}
    else{draw(net,f.x,f.along,long[f.x>>1],line);for(const y of roads)draw(net,y<0?~y:y,0,y<0?goals.get(~y).along:long[y>>1],line)}
  }
  return t.away?line.reverse():line;
}

/* Which road the car is on. A ramp runs beside its motorway for a while, a street beside another: every road that fits is followed at the same time, each with a mark for how badly it has fitted lately, and the
   car is taken to stay on the way shown until another road fits clearly better. */
function onward(net,t,far){          // every road the car can have reached within `far` metres: road -> metres to its beginning
  const {long,end,out,go}=net,seen=new Map([[t.x,-t.along]]),todo=[t.x];
  while(todo.length){const x=todo.pop(),d=seen.get(x)+long[x>>1];if(d<far)for(let p=out[end[x]];p<out[end[x]+1];p++){const y=go[p];if(!seen.has(y)||d<seen.get(y)){seen.set(y,d);todo.push(y)}}}
  return seen;
}
const fresh=()=>({roads:[],at:null,left:null,away:false});
function track(net,trip,lon,lat,heading,speed){
  let moved=trip.at?apart(trip.at,[lon,lat]):0;if(trip.roads.length&&moved<4)return;
  if(moved>GAP){trip.roads=[];trip.left=null;moved=0}          // (a long time without a signal: begin again)
  let found=near(net,lon,lat,speed>STANDS||moved>8?heading:null,CAR_REACH);if(!found.length)found=near(net,lon,lat,null,CAR_FAR);
  const reached=trip.roads.map(t=>onward(net,t,moved*1.35+40));
  for(const f of found)f.sum=f.mark+(trip.roads.length?Math.min(...trip.roads.map((t,i)=>{const way=reached[i].has(f.x)?reached[i].get(f.x)+f.along:NaN;return t.sum*KEEP+(way>=Math.min(-20,moved*.7-30)&&way<=moved*1.35+40?0:BREAK)})):0);
  const best=Math.min(...found.map(f=>f.sum));trip.roads=found.filter(f=>f.sum<best+25).sort((a,b)=>a.sum-b.sum).slice(0,12);for(const f of trip.roads)f.sum-=best;
  trip.at=[lon,lat];if(trip.left!==null)trip.left+=trip.away?moved:-moved;          // (what the number should be now, if the car stays on the way shown)
}
function shown(net,goals,trip){          // what is shown
  let best=null;
  for(const f of trip.roads)if(f.sum<=(trip.left===null?.5:LEAD)){
    const t=between(net,goals,f,trip.away);if(t.metres===Infinity)continue;
    t.odd=trip.left===null?t.metres:Math.abs(t.metres-trip.left);t.f=f;if(!best||t.odd<best.odd)best=t;
  }
  trip.left=best?best.metres:null;if(best)trip.away=best.away;return best;
}

let net=null,me=null,goals=null,car=null,trip=fresh(),from=null,loading=false,again=0;
function tell(){
  if(!car)return;
  if(!net||!me){postMessage({metres:null});return}
  if(from!==me){goals=spread(net,...me);from=me;trip.left=null}
  track(net,trip,...car);const t=goals&&shown(net,goals,trip);if(!t){postMessage({metres:null});return}
  const line=lineOf(net,goals,t.f,t);line.push(me);postMessage({metres:t.metres+(t.f.off>30?t.f.off:0),line});
}
const apart=(a,b)=>Math.hypot((a[0]-b[0])*Math.cos(a[1]*Math.PI/180),a[1]-b[1])*1e5*M;
async function load(){const r=await fetch('roads.bin?1');if(!r.ok)throw new Error('no roads');return read(new Uint8Array(await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()))}
onmessage=async e=>{
  const m=e.data;if('car' in m){car=m.car;if(!car)trip=fresh()}
  if('me' in m){if(!m.me)me=null;else if(!me||apart(me,m.me)>Math.max(MOVED,(trip.left||0)*.005))me=m.me}          // (far away some metres make no difference)
  if(me&&!net&&performance.now()>=again){if(loading)return;loading=true;try{net=await load()}catch{again=performance.now()+RETRY_MS}loading=false}
  tell();
};
