// Правила сбора кругов: Р1–Р7 из model.md. Время в часах от запуска.
const W=168,T0=Date.UTC(2026,11,26,22,48),NM=D.people,BK=D.books;
const ix=s=>{const i=BK.findIndex(b=>b.t.startsWith(s));if(i<0)throw Error('нет книги '+s);return i};
const pp=s=>{const i=NM.indexOf(s);if(i<0)throw Error('нет участника '+s);return i};
const without=(a,x)=>a.filter(y=>y!==x);
const ready=(w,b)=>b.want.filter(p=>b.r[p]>w.t);
const opn=b=>b.c.find(g=>g.open);
const mem=(b,p)=>b.c.find(g=>g.m.includes(p));
function mk(){
  const w={t:0,seq:0,msgs:[],joined:{},P:D.profiles.map(x=>({order:x.order.slice()})),
    B:BK.map((b,i)=>({i,want:b.w.slice(),r:{},exp:{},pause:[],later:{},reading:[],read:[],last:-9999,
      c:b.g.map(g=>({n:g.n,m:g.m.slice(),start:g.start,end:g.start,open:false,url:'',old:true}))}))};
  D.profiles.forEach((x,p)=>{x.reading.forEach(i=>w.B[i].reading.push(p));x.read.forEach(i=>w.B[i].read.push(p))});
  D.profiles.forEach((x,p)=>x.order.forEach(i=>{const b=w.B[i];if(b.want.length>=3&&b.want.includes(p)){b.last=0;msg(w,p,b,'ask',{launch:true})}}));
  return w}
function msg(w,p,b,kind,x={}){w.msgs.push({id:++w.seq,p,i:b.i,kind,t:w.t,...x})}
function invite(w,b){if(b.want.length<3||opn(b))return;b.last=w.t;
  for(const p of b.want)if(!ready(w,b).includes(p)){delete b.later[p];msg(w,p,b,'ask')}}
function add(w,b,p){if(b.want.includes(p)||mem(b,p)||b.read.includes(p))return;
  b.reading=without(b.reading,p);b.want.push(p);w.P[p].order.push(b.i);
  const o=opn(b);if(o)msg(w,p,b,'join',{gn:o.n});else invite(w,b)}
function clr(b,p){delete b.r[p];b.pause=without(b.pause,p)}
function remove(w,b,p){clr(b,p);delete b.later[p];delete b.exp[p];b.want=without(b.want,p);w.P[p].order=without(w.P[p].order,b.i)}
function answer(w,b,p,protect=[]){if(!b.want.includes(p)||b.want.length<3||opn(b)||ready(w,b).includes(p))return;
  const first=!ready(w,b).length;clr(b,p);delete b.later[p];delete b.exp[p];b.r[p]=w.t+W;
  if(first&&w.t-b.last>=W)invite(w,b);
  if(ready(w,b).length>=3)form(w,b,protect)}
function enter(w,b,g,who,protect,kind){for(const p of who){remove(w,b,p);g.m.push(p)}
  if(g.old)return; // прежние круги правим без сообщений и пауз
  for(const p of who){const paused=[];
    for(const a of w.B)if(ready(w,a).includes(p)&&!protect.includes(a.i)){clr(a,p);a.pause.push(p);paused.push(a.i)}
    w.joined[p]={i:b.i,n:g.n,paused};msg(w,p,b,'formed',{gn:g.n,paused,how:kind,m:g.m.slice()});if(g.url)msg(w,p,b,'link',{gn:g.n})}
  if(g.open&&g.m.length>=5)closeC(w,b,g)}
function form(w,b,protect){const g={n:b.c.length+1,m:[],start:w.t,end:w.t+W,open:true,url:''};b.c.push(g);
  const who=ready(w,b);enter(w,b,g,who,protect,'form');b.pause=[];b.want.forEach(p=>msg(w,p,b,'join',{gn:g.n}))}
function closeC(w,b,g){g.open=false;invite(w,b)}
function join(w,b,p,n,admin){const g=n?b.c.find(c=>c.n===n):opn(b);if(!g||mem(b,p)||g.m.length>=5||(!admin&&!g.open))return;enter(w,b,g,[p],[],'join')}
function leave(w,b,p){const g=mem(b,p);if(!g)return;g.m=without(g.m,p);b.reading=without(b.reading,p);
  if(!b.read.includes(p)&&!b.want.includes(p)){b.want.push(p);w.P[p].order.push(b.i)}
  if(w.joined[p]&&w.joined[p].i===b.i)delete w.joined[p];
  if(g.m.length<3)g.open=false;if(!g.old&&g.m.length===2)g.m.forEach(q=>msg(w,q,b,'lost',{gn:g.n,who:p}))}
function restore(w,p,l){l=l.filter(i=>w.B[i].pause.includes(p)&&w.B[i].want.length>=3&&!opn(w.B[i]));l.forEach(i=>answer(w,w.B[i],p,l))}
function link(w,b,n,url){const g=b.c.find(c=>c.n===n);if(!g||!url||g.url===url)return;g.url=url;if(!g.old)g.m.forEach(p=>msg(w,p,b,'link',{gn:n}))}
function read(w,b,p){remove(w,b,p);b.reading=without(b.reading,p);if(!b.read.includes(p))b.read.push(p)}
function jump(w,h){for(const end=w.t+h;w.t<end;){w.t++;for(const b of w.B){
  for(const p of b.want)if(b.r[p]===w.t){delete b.r[p];b.exp[p]=w.t}
  const g=opn(b);if(g&&g.end===w.t)closeC(w,b,g)}}}
function act(w,k,i,p,x){const b=w.B[i];({
  add:()=>add(w,b,p),answer:()=>answer(w,b,p),cancel:()=>clr(b,p),later:()=>{clr(b,p);delete b.exp[p];b.later[p]=w.t},
  remove:()=>remove(w,b,p),join:()=>join(w,b,p),leave:()=>leave(w,b,p),read:()=>read(w,b,p),
  restore:()=>restore(w,p,[i]),restoreAll:()=>restore(w,p,w.B.filter(b=>b.pause.includes(p)).map(b=>b.i)),
  top:()=>w.P[p].order=[i,...without(w.P[p].order,i)],up:()=>{const o=w.P[p].order,k=o.indexOf(i);if(k>0)[o[k-1],o[k]]=[o[k],o[k-1]]},
  link:()=>link(w,b,x.n,x.url),adminAdd:()=>join(w,b,p,x.n,true)})[k]()}
