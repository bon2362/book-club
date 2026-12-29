const $=(s,r=document)=>r.querySelector(s);let cur=0,VS=[],fw=null,fp=E;
const toast=t=>{const e=$('#toast');e.textContent=t;e.className='on';clearTimeout(toast.t);toast.t=setTimeout(()=>e.className='',2600)};
function draw(v){const el=v.el,{w,p,ui,type}=v;const old=$('[data-sc]',el),pos=old&&old.dataset.sc===v.last?old.scrollTop:0;
  el.innerHTML=type==='tg'?tg(w,p,ui):type==='admin'?admin(w,ui):type==='drawer'?drawer(w,p,ui):type==='desk'?home(w,p,ui)+(ui.drawer?`<div class="scrim" data-a="close"></div>`+drawer(w,p,ui):''):ui.drawer?drawer(w,p,ui):home(w,p,ui);
  const all=el.querySelectorAll('[data-sc]'),sc=all[all.length-1];v.last=sc.dataset.sc;if(old)sc.scrollTop=ui.top?0:pos;ui.top=0;
  const f=ui.focus!=null?$(`.row [data-a=row][data-i="${ui.focus}"]`,el):ui.card!=null?$(`.card [data-i="${ui.card}"]`,el):null;
  if(f){const r=f.closest('.row,.card');sc.scrollTop+=r.getBoundingClientRect().top-sc.getBoundingClientRect().top-90;ui.focus=ui.card=null}}
function mount(root,w,v){const box=document.createElement('div');box.className='v';box.innerHTML=`<div class="cap">${v.cap}</div><div class="fr ${v.type}"></div>`;root.append(box);
  const x={w,type:v.type,p:v.p,ui:{...v.ui},el:$('.fr',box)};if(v.ui.w)x.el.style.width=v.ui.w+'px';x.el._v=x;VS.push(x);draw(x);
  if(x.type==='tg'&&x.ui.only){const s=$('.tgw',x.el);s.scrollTop=1e5}return x}
function menu(k) {
  const intro = k < 0
  $('#app').classList.toggle('presenting',intro)
  $('#nav').innerHTML='<h1>Круги без матчинга</h1>'+
    (intro?'<button class="pitch-menu" aria-expanded="false" aria-controls="sections">Все макеты ☰</button>':'')+
    '<div class="pitch-links" id="sections"><button class="'+(intro?'on':'')+'" data-nav="intro">Зачем менять сбор?</button>'+
    SC.map((s,i)=>`<button class="${i===k?'on':''}" data-nav="${i}">${s.n}</button>`).join('')+
    '<p>Истории во вступлении — из жизни клуба. Люди и их списки в макетах вымышлены.</p></div>'
  const toggle=$('.pitch-menu')
  if(toggle)toggle.onclick=()=>toggle.setAttribute('aria-expanded',toggle.getAttribute('aria-expanded')==='false'?'true':'false')
}
function route(){
  const hash=location.hash.slice(1)
  window.scrollTo(0,0)
  if(/^\d+$/.test(hash)&&SC[+hash])return show(+hash)
  cur=-1;VS=[];menu(cur)
  const i=Number(hash.split('-')[1])-1
  showIntro(introSlides[i]?i:0)
}
function show(k){cur=k;VS=[];const S=SC[k],m=$('#main');menu(k);
  m.innerHTML=`<h2>${S.t||S.n}</h2>${S.note?`<p class="note">${S.note}</p>`:''}${S.doc?`<div class="doc">${S.doc}</div>`:''}`;window.scrollTo(0,0);
  if(S.s){for(const st of S.s()){const d=document.createElement('div');d.className='step';d.innerHTML=`<h3>${st.h}</h3>${st.txt?`<p>${st.txt}</p>`:''}<div class="vs"></div>`;m.append(d);st.v.forEach(v=>mount($('.vs',d),st.w,v))}
    m.insertAdjacentHTML('beforeend','<button class="reset" data-reset>Вернуть экраны в исходное состояние</button>')}
  if(S.free){fw=mk();free()}}
function free(){VS=[];const m=$('#main');m.querySelectorAll('.ctl,.vs').forEach(e=>e.remove());
  m.insertAdjacentHTML('beforeend',`<div class="ctl"><select id="who" aria-label="Участник">${NM.map((n,p)=>`<option value="${p}" ${p===fp?'selected':''}>${esc(n)} · ${fw.P[p].order.length}</option>`).join('')}</select><button data-f="other">Кто-то отвечает «Могу начать»</button><button data-f="link">Организатор добавляет чаты</button><button data-f="24">+1 день</button><button data-f="168">+7 дней</button><button data-f="reset">Сначала</button><span id="now"></span></div><div class="vs"></div>`);
  const r=$('.vs',m);mount(r,fw,V('desk',fp,'Компьютер',{all:1}));mount(r,fw,V('phone',fp,'Телефон',{drawer:1}));mount(r,fw,V('tg',fp,'Telegram'));now()}
const now=()=>{const e=$('#now');if(e)e.textContent=day(fw.t)+', '+hm(fw.t)};
const refresh=(w,me)=>VS.filter(v=>v.w===w).forEach(v=>{if(v!==me)v.ui.fz=null;draw(v)});
document.addEventListener('click',ev=>{const n=ev.target.closest('[data-nav]');if(n){if(location.hash.slice(1)===n.dataset.nav)return route();location.hash=n.dataset.nav;return}if(ev.target.closest('[data-reset]'))return show(cur);
  const f=ev.target.closest('[data-f]');if(f){const k=f.dataset.f;
    if(k==='reset'){fw=mk();return free()}
    if(k==='other'){const c=fw.P[fp].order.filter(i=>{const b=fw.B[i];return b.want.length>=3&&!opn(b)&&b.want.some(q=>q!==fp&&!ready(fw,b).includes(q))}).sort((a,b)=>(ready(fw,fw.B[b]).includes(fp)-ready(fw,fw.B[a]).includes(fp))||ready(fw,fw.B[b]).length-ready(fw,fw.B[a]).length);
      if(!c.length)return toast('В списке нет книг, по которым кто-то может ответить');const b=fw.B[c[0]],q=b.want.find(q=>q!==fp&&!ready(fw,b).includes(q));act(fw,'answer',b.i,q);toast(NM[q]+' может начать «'+BK[b.i].t+'»');VS.forEach(v=>v.ui.seen=0)}
    else if(k==='link'){let c=0;fw.B.forEach(b=>b.c.forEach(g=>{if(!g.old&&!g.url){link(fw,b,g.n,'https://t.me/c/1000/'+(b.i+100));c++}}));toast(c?'Чатов добавлено: '+c:'Новых кругов без чата нет')}
    else jump(fw,+k);refresh(fw);return now()}
  const a=ev.target.closest('[data-a]'),fr=ev.target.closest('.fr');if(!a||!fr||a.tagName==='SELECT')return;
  const v=fr._v,{w,p,ui}=v,k=a.dataset.a,i=+a.dataset.i;
  const U1={row:()=>{ui.row=ui.row===i?null:i;ui.ask=null},sort:()=>{ui.sort=!ui.sort;ui.fz=null;ui.top=1},seen:()=>{ui.seen=1;ui.top=1},ask:()=>ui.ask=i,noask:()=>ui.ask=null,
    open:()=>{ui.drawer=1;ui.fz=null},close:()=>{if(v.type==='drawer')toast('Окно закрывается, под ним каталог');ui.drawer=0},chat:()=>toast('Откроется чат круга в Telegram'),org:()=>toast('Откроется личный чат с организатором в Telegram'),site:()=>toast('Откроются «Мои книги» на сайте')};
  if(U1[k]){U1[k]();return draw(v)}
  if(k==='aLink'){const u=a.parentElement.querySelector('input').value.trim();if(!/^https:\/\/t\.me\/\S+$/.test(u))return toast('Нужна ссылка вида https://t.me/…');act(w,'link',i,null,{n:+a.dataset.n,url:u});toast(w.B[i].c.find(c=>c.n===+a.dataset.n).old?'Ссылка сохранена, сообщения не отправлены':'Ссылка отправлена участникам');return refresh(w)}
  if(k==='aRemove'){act(w,'leave',i,+a.dataset.p);return refresh(w)}
  if(p==null)return toast('Гостю предложим войти, затем продолжим с этой книгой');
  const j=w.joined[p];act(w,k,i,p);if(w.joined[p]!==j&&w.joined[p]){ui.seen=0;ui.fz=null;ui.top=1;if(['desk','phone'].includes(v.type))ui.drawer=1}
  if(k==='leave'){ui.ask=ui.row=null;ui.fz=null}
  refresh(w,v)});
document.addEventListener('change',ev=>{if(ev.target.id==='who'){fp=+ev.target.value;return free()}
  const s=ev.target.closest('[data-a=aAdd]');if(s&&s.value!==''){const v=s.closest('.fr')._v;act(v.w,'adminAdd',+s.dataset.i,+s.value,{n:+s.dataset.n});refresh(v.w)}});
document.addEventListener('keydown',e=>{if(e.key==='Escape')VS.filter(v=>v.type==='desk'&&v.ui.drawer).forEach(v=>{v.ui.drawer=0;draw(v)})});
window.addEventListener('hashchange',route);
route();
