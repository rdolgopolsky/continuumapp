export const orbitFiles=[
{path:'index.html',text:`<!doctype html>
<html lang="uk"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>ORBIT · Мій день</title><link rel="stylesheet" href="styles.css"><script defer src="app.js"></script></head>
<body><main class="board">
<header class="board__top"><strong><svg width="36" height="36" viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="10" fill="#af97ff"/><ellipse cx="20" cy="20" rx="20" ry="7" fill="none" stroke="currentColor" stroke-width="2" transform="rotate(-38 20 20)"/></svg> ORBIT</strong><button id="theme" aria-label="Перемкнути тему">☼ Світла тема</button></header>
<p id="date"></p><h1>Мій день<span>.</span></h1>
<div class="board__grid"><section class="panel tasks"><h2>Завдання <small id="count"></small></h2>
<form id="entry"><input id="name" aria-label="Назва завдання" placeholder="Що плануєш?" required maxlength="100"><input aria-label="Категорія" id="group" placeholder="Категорія" maxlength="30"><select id="priority" aria-label="Пріоритет"><option>Звичайний</option><option>Високий</option><option>Низький</option></select><button class="primary" id="add">Додати</button></form>
<div class="tasks__tools"><input id="search" type="search" aria-label="Пошук" placeholder="Пошук завдань"><select id="filter" aria-label="Статус"><option>Усі</option><option>Активні</option><option>Виконані</option></select></div><ul id="list"></ul></section>
<section class="panel timer"><h2>Фокус</h2><div class="timer__modes"><button data-mode="0">Фокус</button><button data-mode="1">Коротка</button><button data-mode="2">Довга</button></div>
<div class="timer__dial"><svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="54"/><circle id="arc" cx="60" cy="60" r="54" pathLength="100" stroke-dasharray="100"/></svg><b id="clock"></b></div>
<button id="start" class="primary">Старт</button> <button id="reset">Скинути</button>
<label>Тривалість, хв <input id="duration" type="number" min="1" max="90" aria-label="Хвилини"></label></section>
<section class="panel stats"><h2>За сьогодні</h2><div class="stats__line"><div>Виконано<b id="done"></b></div><div>Хвилини фокусу<b id="focus"></b></div><div>Денний план<b id="progress"></b></div></div><progress id="meter" max="100" aria-label="Денний план"></progress></section>
<section class="panel"><h2>Сім днів</h2><div id="chart"></div><output id="tip"></output></section></div></main></body></html>`},
{path:'styles.css',text:`*{box-sizing:border-box}body{--base:#101015;--card:#1a1a23;--edge:#343344;--text:#faf9ff;--muted:#b6b5c9;--accent:#b59aff;background:radial-gradient(ellipse at 90% 0%,#8057ff18,transparent 50%),var(--base);color:var(--text);margin:0;font:16px/1.5 system-ui;min-height:100vh}body.light{--base:#f1eff8;--card:white;--edge:#d9d7e4;--text:#1c1630;--muted:#58546a;--accent:#6438bb}.board{max-width:1200px;padding:24px;margin:auto}.board__top,strong,.tasks__tools,.stats__line{display:flex;align-items:center;justify-content:space-between;gap:10px}.board__top{border-bottom:1px solid var(--edge);padding-bottom:20px}strong{letter-spacing:.18em}h1{font-size:clamp(36px,5vw,60px);letter-spacing:-.06em;line-height:1;margin:8px 0 30px}span,small,#date{color:var(--accent)}#date{margin:32px 0 0;text-transform:uppercase;letter-spacing:.1em;font-size:13px}.board__grid{display:grid;grid-template-columns:minmax(0,1.65fr) minmax(330px,1fr);gap:20px}.panel{min-width:0;border:1px solid var(--edge);border-radius:22px;padding:24px;background:var(--card)}h2{font-size:21px;margin:0 0 20px}small{float:right}input,button,select{min-width:0;max-width:100%;color:inherit;font:inherit;font-size:14px;padding:10px;border-radius:11px;background:var(--base);border:1px solid var(--edge);transition:.2s}button,select{cursor:pointer}button:hover,button[aria-pressed=true]{border-color:var(--accent);transform:translateY(-2px)}:focus-visible{outline:3px solid var(--accent)}.primary{background:#b59aff;color:#1b0e38;font-weight:700;padding-inline:19px}form{display:grid;grid-template-columns:2fr 1fr auto auto;gap:8px}.tasks__tools{margin:20px 0}#search{flex:1}ul{padding:0;list-style:none}li{border-top:1px solid var(--edge);padding:15px 0;display:flex;align-items:center;gap:6px}li div{flex:1;overflow-wrap:anywhere}li small{display:block;float:none;color:var(--muted)}li input{accent-color:var(--accent);width:20px;height:20px}li input:checked+div{text-decoration:line-through;color:var(--muted)}.timer{text-align:center}.timer h2{text-align:left}.timer__dial{width:196px;margin:16px auto;position:relative;display:grid;place-items:center}.timer__dial svg{transform:rotate(-90deg);width:100%;fill:none;stroke:var(--edge);stroke-width:5}#arc{stroke:var(--accent);transition:stroke-dashoffset .6s}.timer__dial b{position:absolute;font-size:42px;font-variant-numeric:tabular-nums}label{display:block;color:var(--muted);margin-top:12px;font-size:14px}#duration{width:70px}.stats__line{color:var(--muted);font-size:14px}.stats b{display:block;font-size:30px;color:var(--text)}progress{width:100%;accent-color:var(--accent);margin-top:22px}#chart{display:flex;gap:5px;height:86px;align-items:end}#chart button{flex:1;padding:0;border-radius:6px;background:var(--accent);color:var(--base);font-weight:bold}output{font-size:13px;color:var(--muted)}@media(max-width:1050px){form{grid-template-columns:1fr 1fr}}@media(max-width:870px){.board__grid{grid-template-columns:1fr}.board{padding:15px}.panel{padding:16px}li{flex-wrap:wrap}li div{min-width:65%}}@media(prefers-reduced-motion:reduce){*{transition:none}}`},
{path:'app.js',text:`const el=id=>document.getElementById(id),key='orbit-v1'
const day=(offset=0)=>{const d=new Date();d.setDate(d.getDate()+offset);return d.toLocaleDateString('uk-UA')}
const state=JSON.parse(localStorage.getItem(key))||{light:false,tasks:['Підготувати план тижня','Оновити портфоліо','Читати 20 хвилин'].map((name,i)=>({name,group:['Робота','Дизайн','Особисте'][i],priority:i?'Звичайний':'Високий',day:day(),done:i===0?day():''})),mode:0,mins:[25,5,15],seconds:1500,end:0,history:{}}
const save=()=>localStorage.setItem(key,JSON.stringify(state))
let editing=null
const make=(tag,text)=>{const n=document.createElement(tag);n.textContent=text;return n}
function draw(){
 document.body.classList.toggle('light',state.light)
 el('theme').textContent=state.light?'☾ Темна тема':'☼ Світла тема'
 el('date').textContent=new Date().toLocaleDateString('uk-UA',{weekday:'long',day:'numeric',month:'long'})
 const tasks=state.tasks,list=el('list'),today=tasks.filter(t=>!t.done||t.done===day()),done=today.filter(t=>t.done).length
 el('count').textContent=done+' / '+today.length
 el('done').textContent=done
 el('focus').textContent=state.history[day()]||0
 el('meter').value=today.length?Math.round(100*done/today.length):0
 el('progress').textContent=el('meter').value+'%'
 list.replaceChildren()
 tasks.forEach(t=>{
  if(![t.name,t.group,t.priority].join(' ').toLowerCase().includes(el('search').value.toLowerCase())||el('filter').selectedIndex===1&&t.done||el('filter').selectedIndex===2&&!t.done)return
  const li=make('li',''),box=make('input',''),title=make('div',t.name),edit=make('button','Змінити'),remove=make('button','Видалити')
  box.type='checkbox';box.checked=!!t.done;box.setAttribute('aria-label',t.name)
  box.onchange=()=>{t.done=box.checked?day():'';draw()}
  title.append(make('small',[t.group,t.priority].filter(Boolean).join(' · ')))
  edit.onclick=()=>{editing=t;for(const k of ['name','group','priority'])el(k).value=t[k];el('add').textContent='Зберегти';el('name').focus()}
  remove.onclick=()=>{tasks.splice(tasks.indexOf(t),1);if(editing===t)clearForm();draw()}
  li.append(box,title,edit,remove);list.append(li)
 })
 if(!list.children.length)list.textContent='Завдань немає'
 el('chart').replaceChildren()
 const counts=Array.from({length:7},(_,i)=>tasks.filter(t=>t.done===day(i-6)).length)
 counts.forEach((v,i)=>{
  const d=day(i-6),b=make('button',d.slice(0,2)),label=d+' · Виконано '+v
  b.style.height=(28+56*v/Math.max(1,...counts))+'px';b.setAttribute('aria-label',label)
  b.onclick=b.onfocus=b.onmouseenter=()=>el('tip').textContent=label
  el('chart').append(b);if(i===6)b.onclick()
 })
 save()
}
function clearForm(){editing=null;el('entry').reset();el('add').textContent='Додати'}
el('entry').onsubmit=e=>{
 e.preventDefault();if(!el('name').value.trim())return
 const t=editing||{day:day(),done:''}
 for(const k of ['name','group','priority'])t[k]=el(k).value.trim()
 if(!editing)state.tasks.unshift(t)
 clearForm();el('filter').selectedIndex=0;el('search').value='';draw()
}
el('search').oninput=el('filter').onchange=draw
el('theme').onclick=()=>{state.light=!state.light;draw()}
function tick(){
 if(state.end){
  state.seconds=Math.max(0,Math.ceil((state.end-Date.now())/1000))
  if(!state.seconds){
   if(!state.mode)state.history[day()]=(state.history[day()]||0)+state.mins[0]
   state.end=0;state.seconds=state.mins[state.mode]*60;draw()
  }
 }
 el('clock').textContent=[Math.floor(state.seconds/60),state.seconds%60].map(x=>String(x).padStart(2,'0')).join(':')
 el('arc').style.strokeDashoffset=100-state.seconds*100/(state.mins[state.mode]*60)
 el('start').textContent=state.end?'Пауза':'Старт'
}
function reset(){state.end=0;state.seconds=state.mins[state.mode]*60;sync()}
function sync(){
 document.querySelectorAll('[data-mode]').forEach((b,i)=>b.setAttribute('aria-pressed',String(i===state.mode)))
 el('duration').value=state.mins[state.mode];tick();save()
}
document.querySelectorAll('[data-mode]').forEach((b,i)=>b.onclick=()=>{state.mode=i;reset()})
el('duration').onchange=e=>{const n=+e.target.value;if(Number.isInteger(n)&&n>=1&&n<=90){state.mins[state.mode]=n;reset()}else sync()}
el('reset').onclick=reset
el('start').onclick=()=>{tick();state.end=state.end?0:Date.now()+state.seconds*1000;tick();save()}
draw();sync();setInterval(tick,250)`},
{path:'README.md',text:`# ORBIT

Відкрийте index.html у сучасному браузері. Інтернет не потрібний. Дані зберігаються у localStorage цього браузера для поточної адреси. Не переміщуйте файл, якщо хочете зберегти доступ до історії.

Додайте завдання, вкажіть категорію й пріоритет. Натисніть «Змінити», потім «Зберегти». Галочка додає результат до статистики дня. Видалення прибирає запис зі статистики. Натискайте стовпчики, щоб переглянути останні сім днів.

Виберіть режим таймера, тривалість від 1 до 90 хвилин і натисніть «Старт». Повністю завершені сеанси фокусу додаються до суми за день. Дані демо створюються лише під час першого запуску.`}
];
