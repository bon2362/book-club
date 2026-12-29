const esc=s=>String(s).replace(/([A-ZА-Я])\.\./g,'$1.').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;');
const MON=['января','февраля','марта','апреля','мая','июня','июля','августа','сентября','октября','ноября','декабря'];
const day=t=>{const d=new Date(T0+t*36e5);return d.getUTCDate()+' '+MON[d.getUTCMonth()]};
const hm=t=>new Date(T0+t*36e5).toISOString().slice(11,16);
const till=(w,t)=>t-w.t<=24?day(t)+', '+hm(t):day(t);
const ini=p=>{const s=NM[p].replace(/[_.]/g,' ').trim().split(/\s+/);return (s[0][0]+(s[1]?s[1][0]:s[0][1]||'')).toUpperCase()};
const CW=['никто','один человек','двое','трое','четверо','пятеро','шестеро','семеро','восемь человек','девять человек'];
const cw=n=>CW[n]||n+' человек';
const join2=a=>a.length<2?a.join(''):a.slice(0,-1).join(', ')+' и '+a[a.length-1];
const names=(l,me,max=3)=>{let a=l.filter(p=>p!==me).map(p=>NM[p]);const r=a.length>max?a.length-(max-1):0;if(r)a=a.slice(0,max-1);if(l.includes(me))a.unshift('вы');return r?a.join(', ')+' и ещё '+r:join2(a)};
const cap=s=>s[0].toUpperCase()+s.slice(1);
const plB=n=>n%10===1&&n%100!==11?'книга':[2,3,4].includes(n%10)&&![12,13,14].includes(n%100)?'книги':'книг';
const places=n=>n===1?'1 место':n+' места';

/* Единый источник текста и кнопки для «Моих книг» и Telegram */
function st(w,i,p){
  const b=w.B[i],g=p==null?null:mem(b,p),o=opn(b),R=ready(w,b),n=b.want.length,inL=p!=null&&b.want.includes(p);
  const who=(l,max)=>p!=null?names(l,p,max):cw(l.length);
  const slots=(l,total)=>{const a=l.map(q=>({p:q,me:q===p,anon:p==null}));while(a.length<total)a.push(null);return a};
  if(p!=null&&b.read.includes(p))return{k:'read',line:g?'Круг · '+names(g.m,p,5):'Прочитано'};
  if(g){const s=slots(g.m,g.open?5:g.m.length);
    if(g.m.length<3)return{k:'short',seats:slots(g.m,3),line:g.m.length===1?'В круге остались только вы.':'В круге остались '+names(g.m,p)+'.',note:g.url?'Чат работает. Нашли третьего? Напишите организатору, он добавит.':'Нашли третьего? Напишите организатору, он добавит.',cta:g.url?'Открыть чат':'',act:'chat',tone:'solid',warn:1};
    if(g.url)return{k:'chat',seats:s,line:'Читаете вместе: '+names(g.m.filter(q=>q!==p),null,4)+'.',note:g.open?'Ещё '+places(5-g.m.length)+' до '+till(w,g.end):'',cta:'Открыть чат',act:'chat',tone:'solid'};
    if(g.old)return{k:'old',line:'Читаете вместе: '+names(g.m.filter(q=>q!==p),null,4)+'.',note:'Чат круга уже есть в Telegram'};
    return{k:'made',seats:s,line:'Круг собрался: '+names(g.m,p,5)+'.',note:'Организатор создаёт чат, ссылка появится здесь и придёт в Telegram'+(g.open?'. Ещё '+places(5-g.m.length)+' до '+till(w,g.end):''),good:1}}
  if(p!=null&&b.reading.includes(p))return{k:'solo',line:'Читаю без круга'};
  if(o)return{k:'seat',hot:p==null||b.later[p]==null,seats:slots(o.m,5),line:'Круг собрался: '+who(o.m,5)+'.',note:'Ещё '+places(5-o.m.length)+' до '+till(w,o.end),cta:'Присоединиться',act:'join',tone:p!=null&&b.later[p]!=null?'line':'go'};
  if(!inL){
    const s=n>=3?slots(R,3):null;
    return{k:'none',seats:s,line:!n?'Пока никто не добавил':R.length?cap(cw(R.length))+(R.length===1?' может начать, нужны ещё двое':' могут начать, ждут третьего'):n===1?'Хочет читать один человек':'Хотят читать '+cw(n),
      note:n===2?'С вами будет трое, и можно собирать круг':'',cta:'Хочу читать',act:'add',tone:'line'}}
  const wants='Кроме вас хотят читать '+names(b.want.filter(q=>q!==p),null,3)+'.';
  if(n<3)return{k:'few',line:n===1?'Пока только вы. Нужны ещё двое.':cap(names(b.want,p))+' хотите читать. Нужен ещё один.'};
  const s=slots(R,3),need=3-R.length;
  if(R.includes(p))return{k:'mine',seats:s,line:(R.length>1?cap(names(R,p))+' можете начать.':'Вы можете начать.')+(need===1?' Нужен ещё один.':' Нужны ещё двое.'),note:'Ваш ответ действует до '+till(w,b.r[p]),cta:'Отменить',act:'cancel',tone:'text',good:1};
  const base=R.length?names(R,p)+(R.length===1?' может начать.':' могут начать.'):wants;
  if(b.pause.includes(p))return{k:'pause',seats:s,line:'Ваш ответ на паузе.'+(R.length?' '+base:''),note:need===1?'Если вернуть, круг соберётся сразу':'',cta:'Вернуть',act:'restore',tone:'line'};
  if(need===1)return{k:'third',hot:b.later[p]==null,seats:s,line:base+' Ждут третьего.',note:'С вами круг соберётся сразу',cta:'Собрать круг',act:'answer',tone:b.later[p]!=null?'line':'go'};
  const x=b.exp[p]!=null?'Ваш прошлый ответ действовал до '+day(b.exp[p]):b.later[p]!=null?'Вы ответили «В другой раз»':'';
  return{k:b.later[p]!=null?'later':'can',hot:R.length>0&&b.later[p]==null,seats:s,line:base,note:x||(R.length?'Нужны ещё двое':''),cta:'Могу начать',act:'answer',tone:b.later[p]!=null?'line':'solid'}}

const A=(k,i,extra='')=>`data-a="${k}" data-i="${i}" ${extra}`;
const seats=s=>s?`<span class="seats" role="img" aria-label="Мест занято: ${s.filter(Boolean).length} из ${s.length}">${s.map(x=>x?`<i class="on${x.me?' me':''}" title="${x.anon?'':esc(NM[x.p])}">${x.anon?'✓':x.me?'Вы':esc(ini(x.p))}</i>`:'<i></i>').join('')}</span>`:'';
const btn=(s,i)=>s.cta?`<button class="b ${s.tone}" ${A(s.act,i)}>${s.cta}</button>`:'';
const cover=i=>`<span class="cv"><em>${esc(BK[i].t.slice(0,28))}</em><img loading="lazy" referrerpolicy="no-referrer" src="${esc(BK[i].c)}" alt="" onerror="this.remove()"></span>`;

function row(w,i,p,ui){const s=st(w,i,p),b=w.B[i],g=mem(b,p),op=ui.row===i,R=ready(w,b);
  let more='';
  if(op){const inL=b.want.includes(p),prev=b.c.filter(c=>c!==g&&c!==opn(b));
    const P=[];
    if(!g&&inL){if(R.length)P.push(['Могут начать',names(R,p,9)]);const r=b.want.filter(q=>!R.includes(q));if(r.length)P.push([R.length?'Хотят читать, пока не ответили':'Хотят читать',names(r,p,12)])}
    if(g)P.push(['В круге',names(g.m,p,5)]);
    prev.forEach(c=>P.push(['Круг №'+c.n+' уже читает',names(c.m,p,5)]));
    const L=[];
    if(ui.ask===i){more=`<div class="ask"><b>Выйти из круга?</b><p>${g.m.length===3?'Останутся двое, этого мало для круга. ':''}Книга вернётся в «Хочу читать», чат в Telegram останется у вас открытым.</p><button class="b solid" ${A('leave',i)}>Выйти</button> <button class="b text" ${A('noask',i)}>Остаться</button></div>`}
    else{
      if(['can','third','seat','pause'].includes(s.k))L.push(['later','В другой раз']);
      if(g||s.k==='solo')L.push(['read','Уже прочитано']);
      if(s.k==='short')L.unshift(['org','Написать организатору']);if(g)L.push(['ask','Выйти из круга']);
      if(inL){L.push(['read','Уже прочитано']);L.push(['remove','Убрать из списка'])}
      more=L.map(([a,l])=>`<button class="lk" ${A(a,i)}>${l}</button>`).join('')}
    more=`<div class="more">${P.map(([a,v])=>`<p><u>${a}</u>${esc(v)}</p>`).join('')}${s.k==='few'?'<p>Когда книгу захотят читать трое, здесь появится кнопка «Могу начать».</p>':''}${s.k==='can'||s.k==='third'?'<p>«Могу начать» действует 7 дней. Согласятся трое, и круг соберётся сам.</p>':''}<div class="acts">${more}</div></div>`}
  return `<article class="row ${s.hot?'hot':''} k-${s.k} ${op?'op':''}"><div class="rw">${cover(i)}<div class="tx"><button class="tt" aria-expanded="${op}" ${A('row',i)}>${esc(BK[i].t)}</button><small>${esc(BK[i].a)}</small></div>${s.k==='read'?'':`<div class="sb"><div class="st">${seats(s.seats)}<span class="ln ${s.warn?'warn':''}">${esc(s.line)}</span></div>${s.note?`<div class="nt">${esc(s.note)}</div>`:''}</div>`}${s.cta?`<div class="ct">${btn(s,i)}</div>`:''}</div>${more}</article>`}

function groups(w,p){const o=w.P[p].order,G={hot:[],can:[],few:[]};
  for(const i of o){const s=st(w,i,p);G[s.k==='few'?'few':s.hot||s.k==='mine'?'hot':'can'].push(i)}
  const rk={seat:0,third:1,can:2,mine:3};G.hot.sort((a,b)=>rk[st(w,a,p).k]-rk[st(w,b,p).k]);return G}
function frozen(w,p,ui){const now=groups(w,p);if(!ui.fz)ui.fz=now;const o=w.P[p].order,seen=new Set(),G={};
  for(const k of['hot','can','few'])G[k]=ui.fz[k].filter(i=>o.includes(i)&&(now.few.includes(i)===(k==='few'))&&!seen.has(i)&&seen.add(i));
  for(const k of['hot','can','few'])now[k].forEach(i=>{if(!seen.has(i)){G[k].push(i);seen.add(i)}});
  return ui.fz=G}

function drawer(w,p,ui){
  const mine=w.B.filter(b=>(mem(b,p)||b.reading.includes(p))&&!b.read.includes(p)).map(b=>b.i).sort((a,b)=>((mem(w.B[b],p)||{}).start??-9e3)-((mem(w.B[a],p)||{}).start??-9e3));
  const done=w.B.filter(b=>b.read.includes(p)).map(b=>b.i),G=frozen(w,p,ui),j=w.joined[p];
  const sec=(t,l,sub='',x='')=>l.length?`<section><header><h3>${t}<span>${l.length}</span></h3>${x}${sub?`<p>${sub}</p>`:''}</header>${l.map(i=>row(w,i,p,ui)).join('')}</section>`:'';
  let top='';
  if(j&&!ui.seen){const left=j.paused.filter(i=>w.B[i].pause.includes(p)),back=j.paused.filter(i=>!w.B[i].pause.includes(p)&&ready(w,w.B[i]).includes(p));
    top=`<div class="joined"><div class="eb">Круг собрался</div><h2>${esc(BK[j.i].t)}</h2><p>${esc(cap(names((mem(w.B[j.i],p)||{m:[]}).m,p,5)))}. Дальше договаривайтесь в чате, ссылка придёт сюда и в Telegram.</p>
    ${j.paused.length?`<div class="ps"><p>${left.length?'Остальные ваши ответы мы поставили на паузу. Хотите начать ещё что-то одновременно?':'Ответы снова действуют.'}</p>${j.paused.map(i=>`<div><span>${esc(BK[i].t)}</span>${back.includes(i)?`<em>до ${day(w.B[i].r[p])}</em>`:left.includes(i)?`<button class="b line sm" ${A('restore',i)}>Вернуть</button>`:'<em>в круге</em>'}</div>`).join('')}</div>`:''}
    <div class="acts">${j.paused.length<3&&left.length>1?`<button class="b solid" ${A('restoreAll',left[0])}>Вернуть обе</button>`:''}<button class="b ${j.paused.length>2&&left.length===j.paused.length?'solid':'text'}" ${A('seen',0)}>${left.length===j.paused.length&&left.length?'Пока хватит одной':'Понятно'}</button></div></div>`}
  const total=w.P[p].order.length;
  let body;
  if(ui.sort)body=`<section><header><h3>Порядок книг</h3><button class="lk" ${A('sort',0)}>Готово</button><p>Порядок виден только вам. От него зависит, какие книги стоят выше в списке. На сбор кругов он не влияет.</p></header>${w.P[p].order.map((i,k)=>`<div class="srt"><b>${k+1}</b><span>${esc(BK[i].t)}</span>${k?`<button class="lk" aria-label="Выше" ${A('up',i)}>↑</button><button class="lk" ${A('top',i)}>В начало</button>`:''}</div>`).join('')}</section>`;
  else if(!total&&!mine.length&&!done.length)body=`<div class="empty"><h2>Здесь будут ваши книги</h2><p>Добавьте в каталоге всё, что хотели бы прочитать с кем-то. Это ни к чему не обязывает.</p><p>Когда книгу захотят читать трое, мы спросим, можете ли вы начать.</p><button class="b solid" ${A('close',0)}>Выбрать книги</button></div>`;
  else{const srt=total>1?`<button class="lk" ${A('sort',0)}>Изменить порядок</button>`:'';
    body=sec('Собираются',G.hot,'Хотя бы один человек уже может начать',srt)+sec('Читаю',mine)+sec('Можно начать',G.can,'Книгу хотят читать хотя бы трое',G.hot.length?'':srt)+sec('Ждём читателей',G.few,'Напишем, когда наберётся трое',G.hot.length||G.can.length?'':srt)+(total?'':`<div class="empty sm"><p>В списке «Хочу читать» пока пусто.</p><button class="b line" ${A('close',0)}>Выбрать книги</button></div>`)+sec('Прочитано',done)}
  return `<aside class="dr" aria-label="Личный кабинет"><div class="dh"><div><div class="eb">Личный кабинет</div><h1>${esc(NM[p])}</h1></div><button class="x" aria-label="Закрыть" ${A('close',0)}>×</button></div><nav><b>Мои книги</b><span>Предложенные</span><span>Подборки</span><span>Профиль</span></nav><div class="sc" data-sc="dr">${ui.sort?'':top}${body}</div></aside>`}

function home(w,p,ui){const hot=p==null?0:groups(w,p).hot.filter(i=>st(w,i,p).hot).length;
  const S=[...BK.keys()].filter(i=>!w.B[i].read.length||w.B[i].want.length).sort((a,b)=>BK[a].s-BK[b].s).slice(0,ui.all?99:8);
  return `<div class="hm" data-sc="hm"><header class="mast"><span class="eb">Читательские круги</span><b>Долгое наступление</b><span class="rt">${p==null?'<u>Войти</u>':`<button class="me" ${A('open',0)}>Мои книги${hot?`<i>${hot}</i>`:''}</button>`}</span></header>
  <div class="flt"><div class="wd"><span class="inp">Поиск по названию или автору…</span><span class="chip">Тема: все</span><span class="chip">Новинки</span></div></div>
  <main class="wd cat">${S.map(i=>card(w,i,p)).join('')}</main></div>`}
function card(w,i,p){const b=w.B[i],B=BK[i],n=b.want.length,inL=p!=null&&b.want.includes(p);
  const c=p!=null&&b.read.includes(p)?'<span class="in">Прочитано</span>':p!=null&&(mem(b,p)||b.reading.includes(p))?'<span class="in">Читаю сейчас</span>':inL?`<button class="b line own" ${A('remove',i)}>✓ В вашем списке</button>`:`<button class="b line" ${A('add',i)}>Хочу читать</button>`;
  return `<article class="card">${cover(i)}<div class="cb"><div class="ct1"><span class="eb">${esc(B.tag)}</span>${n?`<small aria-label="Хотят читать: ${n}"><svg viewBox="0 0 9 11" width="8" height="10" fill="none" aria-hidden="true"><circle cx="4.5" cy="3" r="2.5" fill="#999"/><path d="M.5 10.5C.5 7.5 2.2 6.5 4.5 6.5s4 1 4 4" stroke="#999"/></svg> ${n}</small>`:''}</div><h4>${esc(B.t)}</h4><small>${esc(B.a)}</small>${B.d?`<p class="ds">${esc(B.d)}…</p>`:'<p class="ds"></p>'}<div class="cs">${c}</div></div></article>`}

function tgm(w,m){const b=w.B[m.i],p=m.p,s=st(w,m.i,p),last=w.msgs.filter(x=>x.p===p&&x.i===m.i).pop(),g=mem(b,p);let t='',k=[];
  const K=(l,a,wd)=>k.push([l,a,wd]);
  if(m.kind==='link')t='Чат круга готов.',g&&g.url?K('Открыть чат ↗','chat'):t='Вы вышли из этого круга.';
  else if(m.kind==='formed'){if(!g)t='Вы вышли из этого круга.';else{const left=m.paused.filter(i=>w.B[i].pause.includes(p));t=(m.how==='join'?'Вы в круге: ':'Круг собрался: ')+names(m.m,p,5)+'.'+(g.url?'':'\nОрганизатор создаёт чат, ссылку пришлём сюда.');
    if(left.length){t+='\nОстальные ваши ответы на паузе:\n'+left.map(i=>'· '+BK[i].t).join('\n')+'\nХотите начать ещё что-то одновременно?';if(m.paused.length<3)K(left.length>1?'Вернуть обе':'Вернуть','restoreAll');K('Выбрать в «Моих книгах» ↗','site')}else if(m.paused.length)t+='\nОстальные ответы снова действуют.'}}
  else if(m.kind==='lost')t=NM[m.who]+' больше не в круге. Остались '+(g?names(g.m,p):'двое')+'.\n'+(g&&g.m.length>=3?'':'Чат работает. Нашли третьего? Напишите организатору, он добавит.'),g&&g.m.length<3&&K('Написать организатору ↗','org');
  else if(m!==last&&!(last.kind==='formed'))t='Это сообщение устарело, новое ниже.';
  else if(m!==last||g)t='✓ Вы в круге по этой книге.';
  else if(!b.want.includes(p)){t=s.k==='read'?'Книга отмечена прочитанной.':'Книга убрана из списка.';if(s.k!=='read')K('Вернуть в список','add')}
  else if(s.k==='seat'&&b.later[p]!=null){t='В другой раз. Книга осталась в вашем списке.';K('Всё-таки присоединиться','join')}
  else if(s.k==='seat'){t=s.line+'\n'+s.note+'.';K('Присоединиться','join');K('В другой раз','later',1);K('Убрать из списка','remove',1)}
  else if(s.k==='mine'){t='✓ '+s.line+'\n'+s.note+'.';K('Отменить','cancel',1);K('Мои книги ↗','site',1)}
  else if(b.later[p]!=null&&s.k!=='few'){t='В другой раз. Книга осталась в вашем списке. Напишем снова, когда её захочет читать кто-то ещё.';K('Всё-таки могу начать','answer')}
  else if(s.k==='pause'){t='Ваш ответ на паузе: вы начали другую книгу.';K('Вернуть','restore')}
  else if(s.k==='few')t='Сейчас книгу хотят читать меньше трёх человек. Напишем, когда наберётся трое.';
  else if(b.exp[p]!=null&&m.t<b.exp[p]&&s.k!=='third'){t='Ваш ответ действовал до '+day(b.exp[p])+', круг не собрался.\nКнига осталась в списке.';K('Снова могу начать','answer')}
  else{const R=ready(w,b),r=b.want.filter(q=>q!==p&&!R.includes(q));
    t=(R.length?names(R,p)+(R.length===1?' может начать.':' могут начать.')+(R.length===2?' Ждут третьего.':'')+(r.length?'\nЕщё хотят читать: '+names(r,p,5)+'.':''):'Эту книгу хотят читать и вы, и '+names(r,p,5)+'.')+'\n'+(R.length===2?'С вами круг соберётся сразу.':'Можете начать в ближайшие дни? Согласятся трое, и круг соберётся. Ответ действует 7 дней.');
    K(s.k==='third'?'Собрать круг':'Могу начать','answer');K('В другой раз','later',1);K('Убрать из списка','remove',1)}
  return `<div class="tm ${m!==last&&['ask','join'].includes(m.kind)?'old':''}"><div class="bb"><b>${esc(BK[m.i].t)}</b><small>${esc(BK[m.i].a)}</small><p>${esc(t)}</p><time>${day(m.t)}, ${hm(m.t)}</time></div>${k.length?`<div class="kb">${k.map(([l,a,h])=>`<button class="${h?'h':''}" ${A(a,m.i)}>${l}</button>`).join('')}</div>`:''}</div>`}
function tg(w,p,ui){let l=w.msgs.filter(m=>m.p===p&&(!ui.only||ui.only.includes(m.i)));if(ui.max)l=l.slice(0,ui.max);
  return `<div class="tg"><div class="tgh"><i>ДН</i><div><b>Долгое наступление</b><small>бот</small></div></div><div class="tgw" data-sc="tg">${l.map(m=>tgm(w,m)).join('')||'<p class="tge">Сообщений пока нет</p>'}</div></div>`}

function admin(w,ui){const L=w.B.flatMap(b=>b.c.map(g=>({b,g}))).sort((x,y)=>y.g.start-x.g.start);const nu=L.filter(x=>!x.g.old),need=nu.filter(x=>!x.g.url),rest=nu.filter(x=>x.g.url),old=L.filter(x=>x.g.old);
  const C=({b,g})=>`<article class="ac"><div class="ah"><div><h4>${esc(BK[b.i].t)}</h4><small>Круг №${g.n} · собрался ${day(g.start)}${g.open?' · набор до '+day(g.end):' · набор закрыт'}</small></div>${g.m.length<3?'<span class="warn">Меньше трёх</span>':''}</div>
   <ul>${g.m.map(p=>`<li><span>${esc(NM[p])}${(ui.notg||[]).includes(p)?' <em class="warn">нет Telegram, сообщите лично</em>':''}</span><button class="lk" ${A('aRemove',b.i,`data-p="${p}"`)}>убрать</button></li>`).join('')}${g.m.length<5?`<li><select data-a="aAdd" data-i="${b.i}" data-n="${g.n}"><option value="">Добавить участника…</option>${NM.map((n,p)=>mem(b,p)||b.read.includes(p)?'':`<option value="${p}">${esc(n)}${b.want.includes(p)?' · хочет читать':''}</option>`).join('')}</select></li>`:''}</ul>
   ${g.url?`<p class="nt">Чат: ${esc(g.url)}</p>`:`<div class="al"><input value="" placeholder="https://t.me/…" aria-label="Ссылка на чат"><button class="b solid" ${A('aLink',b.i,`data-n="${g.n}"`)}>${g.old?'Сохранить':'Сохранить и отправить '+(g.m.length===1?'участнику':'всем '+g.m.length)}</button></div>`}</article>`;
  return `<div class="ad" data-sc="ad"><div class="eb">Админка</div><h1>Круги</h1><section><h3>Нужен чат<span>${need.length}</span></h3>${need.map(C).join('')||'<p class="nt">Все круги с чатами.</p>'}</section>${rest.length?`<section><h3>Чат есть<span>${rest.length}</span></h3>${rest.map(C).join('')}</section>`:''}<details ${ui.old?'open':''}><summary>Прежние круги: ${old.length}, без ссылки: ${old.filter(x=>!x.g.url).length}</summary><p class="nt">Изменения здесь сохраняются без сообщений участникам.</p>${old.map(C).join('')}</details></div>`}
