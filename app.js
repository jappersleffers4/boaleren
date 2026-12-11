(async()=>{'use strict';
const C=BOACore,KEY='boa-trainer-v1',app=document.querySelector('#app'),$=s=>document.querySelector(s);
const QUESTIONS_PER_TEST = 30;
const accessKey = 'boa-trainer-access-v1';
async function unlockTrainer() {
  let unlocked = false;
  try { unlocked = sessionStorage.getItem(accessKey) === 'open'; } catch {}
  if (!unlocked) {
    const input = $('#access-pin');
    input.focus();
    await new Promise(resolve => {
      $('#access-form').onsubmit = event => {
        event.preventDefault();
        if (input.value !== '1220') {
          $('#access-error').textContent = 'De code klopt niet. Probeer het opnieuw.';
          input.setAttribute('aria-invalid','true');
          input.focus();
          input.select();
          return;
        }
        try { sessionStorage.setItem(accessKey,'open'); } catch {}
        resolve();
      };
    });
  }
  $('#access-screen').remove();
  document.body.removeAttribute('data-locked');
}
await unlockTrainer();
const icons={home:'M3 10 12 3l9 7v11h-6v-7H9v7H3z',book:'M12 5v16M3 3h5l4 2 4-2h5v16h-5l-4 2-4-2H3z',cards:'M4 3h13v16H4zM8 7h13v16H8',chart:'M4 20V10m8 10V4m8 16v-7',settings:'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2',moon:'M20 14A8 8 0 0 1 10 4 8 8 0 1 0 20 14',sun:'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1',flag:'M5 22V3h14l-3 5 3 5H5',play:'m8 4 12 8-12 8z',check:'m4 12 5 5L20 6'};
const icon=n=>`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${icons[n]||icons.book}"/></svg>`;
document.querySelectorAll('[data-icon]').forEach(a=>a.insertAdjacentHTML('afterbegin',icon(a.dataset.icon)));
const e=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function load(){if(location.protocol==='file:'){await new Promise((ok,no)=>{const s=document.createElement('script');s.src='./questions-fallback.js?v=b1207a37e5a2c4a7';s.onload=ok;s.onerror=no;document.head.append(s)});return window.BOA_QUESTIONS}const r=await fetch('./questions.json?v=b1207a37e5a2c4a7');if(!r.ok)throw Error('Vragenbank niet beschikbaar');return r.json()}
const Q=await load(),byId=new Map(Q.map(q=>[q.id,q]));
// Opslag: elke lees-, verwerkings- of schrijffout blijft binnen deze laag. De toets werkt dan verder in het geheugen.
const BACKUP_KEY=KEY+'-reservekopie';
const notes={load:'',write:''};
let db,storageAvailable=true,persist=true,saveFailed=false,originalRaw=null;
function showStorageNotice(){const text=[notes.load,notes.write].filter(Boolean).join(' ');const el=$('#storage-notice');if(el){el.textContent=text;el.hidden=!text}const status=$('#offline-status');if(status&&!persist)status.textContent='Voortgang niet blijvend opgeslagen'}
function losesData(input,state){if(!input||typeof input!=='object')return true;const count=x=>Array.isArray(x)?x.length:0;return count(input.history)!==state.history.length||(input.session!=null&&(!state.session||count(input.session.ids)!==state.session.ids.length))}
function keepBackup(raw){try{const old=localStorage.getItem(BACKUP_KEY);if(old===raw)return true;localStorage.setItem(old==null?BACKUP_KEY:BACKUP_KEY+'-'+Date.now(),raw);return true}catch{return false}}
function loadState(){let raw;try{raw=localStorage.getItem(KEY)}catch{storageAvailable=persist=false;notes.load='Je browser staat lokale opslag niet toe. Je kunt gewoon oefenen, maar antwoorden en voortgang verdwijnen bij sluiten of herladen.';return C.defaults()}if(raw==null)return C.defaults();let input,state=null;try{input=JSON.parse(raw);state=C.normalizeState(input,Q)}catch{}if(state&&!losesData(input,state))return state;originalRaw=raw;if(keepBackup(raw)){notes.load=state?'Een deel van je eerder opgeslagen gegevens kon niet worden overgenomen. De oorspronkelijke gegevens zijn ongewijzigd apart bewaard; exporteer ze via Instellingen.':'Je eerder opgeslagen gegevens waren onleesbaar en zijn ongewijzigd apart bewaard; exporteer ze via Instellingen. Nieuwe voortgang wordt normaal opgeslagen.';return state||C.defaults()}persist=false;notes.load='Je eerder opgeslagen gegevens konden niet worden gelezen en worden niet overschreven. Je oefent nu zonder blijvende opslag; exporteer de oorspronkelijke gegevens via Instellingen.';return state||C.defaults()}
db=loadState();if(originalRaw==null){try{originalRaw=localStorage.getItem(BACKUP_KEY)}catch{}}
// Examenstof: vragen over de onderwerpen uit de PowerPoints van de lessen (veld exam in de vragenbank).
// Alleen de examenstof is zichtbaar. De volledige bank Q blijft nodig om oude resultaten, actieve toetsen en imports te kunnen lezen.
const EXAM=Q.filter(q=>q.exam),examPool=EXAM.length?EXAM:Q,V=examPool;
let registration=null,view='',result=null,card=0,revealed=false,timer,toastTimer,cardPool=examPool,cardMode='toets';
// Flashcards volgen standaard je oefentoets: de actieve toets, anders de laatst ingeleverde.
function toetsCards(){const ids=db.session?.ids||db.history.at(-1)?.items.map(x=>x.id)||[];return ids.map(id=>byId.get(id)).filter(Boolean)}
function syncCardPool(){const t=toetsCards();if(cardMode==='toets'&&!t.length)cardMode='all';const next=cardMode==='toets'?t:cardMode==='all'?V:V.filter(q=>q.chapter===cardMode);if(next.length&&(next.length!==cardPool.length||next.some((q,i)=>q!==cardPool[i])))cardPool=next;if(card>=cardPool.length)card=0}
const chapters=[...new Map(V.map(q=>[q.chapter,q.topic])).entries()].sort((a,b)=>a[0].localeCompare(b[0]));
function toast(s){$('#toast').textContent=s;$('#toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').hidden=true,5000)}
function save(){if(!persist)return false;try{localStorage.setItem(KEY,JSON.stringify(db));if(saveFailed){saveFailed=false;notes.write='';showStorageNotice()}return true}catch{if(!saveFailed){saveFailed=true;notes.write='Opslaan lukt op dit moment niet. Je kunt verder oefenen, maar je voortgang wordt mogelijk niet bewaard. Exporteer je voortgang voordat je afsluit.';showStorageNotice();toast('Opslaan lukt niet. Je kunt verder oefenen.')}return false}}
function theme(){document.body.classList.toggle('dark',db.theme==='dark');document.querySelector('meta[name=theme-color]').content=db.theme==='dark'?'#07111f':'#eef2f7';if($('#theme').dataset.theme!==db.theme){$('#theme').innerHTML=icon(db.theme==='dark'?'sun':'moon');$('#theme').dataset.theme=db.theme;}$('#theme').setAttribute('aria-label',`Wissel naar ${db.theme==='dark'?'lichte':'donkere'} modus`)}
const button=(text,route,cls='')=>`<a class="button ${cls}" href="#${route}">${text}</a>`;
const intro=(k,t,s)=>`<div class="eyebrow">${k}</div><h1>${t}</h1><p class="sub">${s}</p>`;
const title=(t,extra='')=>`<div class="section-title"><h2>${t}</h2>${extra}</div>`;
const allItems=()=>db.history.flatMap(h=>h.items);
function stats(){const t=db.history.reduce((a,h)=>({total:a.total+h.total,correct:a.correct+h.correct}),{total:0,correct:0});return `<div class="stats"><div class="stat"><strong>${t.total}</strong><span>Vragen gemaakt</span></div><div class="stat"><strong>${t.total?Math.round(t.correct/t.total*100)+'%':'—'}</strong><span>Gemiddeld goed</span></div><div class="stat"><strong>${db.history.length}</strong><span>Toetsen afgerond</span></div><div class="stat"><strong>${V.filter(q=>db.wrong.includes(q.id)).length}</strong><span>Om te herhalen</span></div></div>`}
function sessionLink() {
  if (!db.session) return '';
  const session = db.session;
  return `<a class="resume" href="#quiz">${icon('play')} Hervat je ${session.mode === 'exam' ? 'proefexamen' : 'toets'} <strong>Vraag ${session.index + 1} / ${session.ids.length}</strong></a>`;
}
function answeredQuestionCount() {
  const visible = new Set(V.map(q => q.id));
  const seen = new Set(allItems().filter(item => item.answer != null && visible.has(item.id)).map(item => item.id));
  return seen.size;
}
function dashboardMeter() {
  const count = answeredQuestionCount();
  const percent = 100 * count / V.length;
  return `<section class="study-meter"><div class="meter-heading"><h2>Vragen geoefend</h2><b>${count} <small>/ ${V.length}</small></b></div>
    <div class="bar" role="progressbar" aria-label="Verschillende vragen beantwoord" aria-valuenow="${count}" aria-valuemin="0" aria-valuemax="${V.length}"><span style="width:${percent}%"></span></div></section>`;
}
function home() {
  return `${sessionLink()}<section class="dispatch">
    <div class="dispatch-copy"><div class="ribbon">GEMENGDE OEFENTOETS</div><h1>Wet- en<br>regelgeving<span>.</span></h1>
    <p>Oefen met ${QUESTIONS_PER_TEST} willekeurige vragen uit de examenstof van de PowerPoints. Na elk antwoord krijg je uitleg.</p>
    <button class="primary" data-do="quick">${icon('play')} Start oefentoets</button></div>
    <div class="book-scene" aria-hidden="true"><div class="manual"><span>HTV</span><strong>WET- EN<br>REGELGEVING</strong><i></i><small>BOA TRAINER</small></div></div></section>
    ${dashboardMeter()}
    <div class="dashboard-columns"><section>${title('Trainingsvorm kiezen')}<div class="mode-list">
    ${mode('book','Gericht oefenen','Per hoofdstuk of paragraaf','Kies onderwerp','setup')}
    ${mode('chart','Proefexamen','Met timer en beoordeling achteraf','Stel examen in','exam')}
    ${mode('flag','Fouten oefenen','Herhaal eerder gemiste vragen','Start herhaling','wrong')}</div></section>
    <section>${title('Jouw resultaten',button('Bekijk','resultaten'))}${stats()}</section></div>
    ${title('Hoofdstukken',button('Alle oefenopties','oefenen'))}<div class="panel directory">${chapters.map(([id,n])=>chapterRow(id,n)).join('')}</div>
    <p class="warning">De ${V.length} vragen over de examenstof uit de PowerPoints zijn gecontroleerd tegen de lesboekextractie. Volledige examenstofdekking en juridische actualiteit zijn nog niet bevestigd.</p>`;
}
function mode(ic,t,p,b,action){return `<article class="mode"><div class="mode-icon">${icon(ic)}</div><h3>${t}</h3><p>${p}</p><button data-do="${action}">${b}</button></article>`}
function chapterRow(id, name) {
  const questions = V.filter(q => q.chapter === id);
  const items = allItems().filter(item => item.chapter === id);
  const percent = items.length ? Math.round(items.filter(item => item.good).length / items.length * 100) : 0;
  const sections = [...new Set(questions.map(q => q.section))].sort((a,b) => a.localeCompare(b, 'nl', {numeric:true}));
  return `<div class="chapter"><div class="chapter-head"><b><span class="chapter-code">${id}</span>${e(name)}</b>
    <button data-chapter="${id}" aria-label="Oefen hoofdstuk ${id}">Oefen</button></div>
    <div class="muted">${questions.length} vragen${questions.some(q=>q.exam)?' · '+questions.filter(q=>q.exam).length+' examenstof':''} · ${items.length ? percent+'% goed' : 'Nog niet geoefend'}</div>
    <details><summary>Paragrafen (${sections.length})</summary><div class="section-links">
    ${sections.map(section => `<button data-chapter="${id}" data-section="${e(section)}">§ ${e(section)}</button>`).join('')}</div></details></div>`;
}
function setup(){return `${intro('TRAINING','Oefenen','Kies je trainingsvorm of stel een toets samen per hoofdstuk en paragraaf.')}<div class="mode-list">${mode('book','Oefentoets','Direct feedback na het bevestigen.','Instellen','practice')}${mode('chart','Proefexamen','Antwoorden veranderen mag tot inlevering.','Instellen','exam')}${mode('flag','Fouten oefenen','Herhaal je eerder gemiste vragen.','Start herhaling','wrong')}</div><div class="row" style="margin-top:18px"><button data-do="weak">Zwakste onderwerp</button>${button('Flashcards','kaarten')}${db.session?button('Hervat toets','quiz'):''}</div><div id="setup-form"></div><details class="chapter-catalog"><summary>Hoofdstukken en paragrafen <small>${chapters.length} hoofdstukken</small></summary><div class="panel directory">${chapters.map(([id,n])=>chapterRow(id,n)).join('')}</div></details>`}
function showForm(mode='practice',chapter='all',section='all'){const el=$('#setup-form');if(!el)return;el.innerHTML=`${title(mode==='exam'?'Proefexamen instellen':'Oefentoets instellen')}<form class="panel" id="config"><div class="grid"><div><label for="chapter">Hoofdstuk</label><select id="chapter"><option value="all">Alle examenstof · ${V.length} vragen</option>${chapters.map(([id,n])=>`<option value="${id}" ${id===chapter?'selected':''}>${id} · ${e(n)}</option>`).join('')}</select><label for="section">Paragraaf</label><select id="section"></select></div><div><label for="count">Aantal vragen</label><output id="count"></output>${mode==='exam'?'<label for="minutes">Tijd in minuten (0 = geen timer)</label><input id="minutes" type="number" min="0" max="300" value="90" required>':'<div class="notice">Selecteer je antwoord en bevestig het om de uitleg te zien. Je kunt tussendoor stoppen en later verdergaan.</div>'}</div></div><p class="muted" id="pool-count"></p><button class="primary" type="submit">Start ${mode==='exam'?'proefexamen':'oefentoets'}</button><p class="muted">Het proefexamen heeft standaard een timer van 90 minuten en een oefengrens van 70%. De bank is nog onvolledig.</p></form>`;const inChapter=q=>{const v=$('#chapter').value;return v==='all'||q.chapter===v};const update=()=>{const p=V.filter(inChapter);$('#section').innerHTML='<option value="all">Alle paragrafen</option>'+[...new Set(p.map(q=>q.section))].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true})).map(s=>`<option>${s}</option>`).join('');countPool()};const pool=()=>V.filter(q=>inChapter(q)&&($('#section').value==='all'||q.section===$('#section').value));function countPool(){const n=pool().length;$('#count').value=Math.min(n,QUESTIONS_PER_TEST);$('#pool-count').textContent=`${n} unieke vragen beschikbaar in deze selectie.`}$('#chapter').onchange=update;$('#section').onchange=countPool;update();$('#section').value=section;countPool();$('#config').onsubmit=async ev=>{ev.preventDefault();await start(pool(),mode,mode==='exam'?Number($('#minutes').value):0)};el.scrollIntoView({block:'start',behavior:'instant'})}
async function confirmAction(message,label='Doorgaan'){return new Promise(resolve=>{const d=document.createElement('dialog');d.innerHTML=`<h2>${e(label)}</h2><p>${e(message)}</p><div class="row"><button data-cancel>Annuleren</button><button class="primary" data-ok>${e(label)}</button></div>`;document.body.append(d);d.showModal();const end=v=>{d.close();d.remove();resolve(v)};d.querySelector('[data-cancel]').onclick=()=>end(false);d.querySelector('[data-ok]').onclick=()=>end(true);d.oncancel=ev=>{ev.preventDefault();end(false)}})}
async function start(pool,mode,minutes=0){if(!pool.length){toast('Nog geen vragen in deze selectie.');return}if(db.session&&!await confirmAction('Je hebt een actieve toets. Vervang die door een nieuwe toets?','Nieuwe toets'))return;const picked=C.shuffle(pool).slice(0,QUESTIONS_PER_TEST);db.session={mode,ids:picked.map(q=>q.id),orders:picked.map(q=>C.shuffle(q.options.map((_,i)=>i))),answers:{},drafts:{},marks:[],index:0,start:Date.now(),deadline:minutes?Date.now()+minutes*60000:null};save();go('quiz')}
function go(route){if(location.hash==='#'+route)render();else location.hash=route}
function feedback(q,answer){return `<section class="explanation" aria-label="Antwoord en uitleg"><b>${C.isCorrect(q,answer)?'Goed gedaan':'Bekijk de uitleg'}</b><p>${e(q.explain)}</p><p><b>Goed antwoord:</b> ${C.correctIndices(q).map(i=>e(q.options[i])).join('; ')}</p>${q.law?`<p>${e(q.law)}</p>`:''}<small>${e(q.source)}<br>${q.review?.status==='checked-extraction'?'Tegen lesboekextractie gecontroleerd':'Broncontrole nog open'}</small></section>`}
function quiz(){const s=db.session;if(!s)return `${intro('OEFENEN','Geen actieve toets','Begin met oefenen of bekijk je resultaten.')}${button('Naar oefenen','oefenen','primary')}`;const q=byId.get(s.ids[s.index]),exam=s.mode==='exam',answered=Object.hasOwn(s.answers,q.id),selected=C.answerIndices(s.drafts[q.id]??s.answers[q.id]),locked=answered&&!exam,show=locked;return `<div class="quiz-title"><div>${intro(exam?'PROEFEXAMEN':'OEFENTOETS',`Vraag ${s.index+1} <span class="muted">van ${s.ids.length}</span>`,`${e(q.topic)} · paragraaf ${e(q.section)}`)}</div>${s.deadline?'<span class="pill" id="clock" role="timer"></span>':''}</div><div class="bar"><span style="width:${Object.keys(s.answers).length/s.ids.length*100}%"></span></div><div class="row quiz-toolbar" style="margin-top:16px"><button data-do="mark" aria-pressed="${s.marks.includes(q.id)}">${icon('flag')}${s.marks.includes(q.id)?'Gemarkeerd':'Markeren'}</button><span class="muted">${Object.keys(s.answers).length} bevestigd · ${s.marks.length} gemarkeerd</span></div><div class="quiz-header">HOOFDSTUK ${q.chapter} / ${e(q.topic).toUpperCase()}</div><div class="quiz-body"><div class="quiz-layout"><div><span class="pill">${q.type==='multiple'?'Meerdere antwoorden':q.type==='boolean'?'Juist of onjuist':q.type==='case'?'Praktijkcasus':'Meerkeuze'} · ${e(q.difficulty||'basis')}</span><h2 style="margin-top:15px">${e(q.q)}</h2>${q.type==='multiple'?'<p class="muted">Selecteer alle juiste antwoorden. Alleen de volledige juiste combinatie telt.</p>':''}<div class="answers" role="group" aria-label="Antwoordopties">${s.orders[s.index].map((i,n)=>`<button class="answer ${selected.includes(i)?'selected':''} ${show&&C.correctIndices(q).includes(i)?'good':''} ${show&&selected.includes(i)&&!C.correctIndices(q).includes(i)?'incorrect':''}" aria-pressed="${selected.includes(i)}" data-answer="${i}" ${locked?'disabled':''}><span class="option-key">${n+1}</span><span>${e(q.options[i])}</span>${show && C.correctIndices(q).includes(i) ? '<small class="answer-state">Juist</small>' : show && selected.includes(i) ? '<small class="answer-state">Onjuist</small>' : ''}</button>`).join('')}</div><div class="row">${!locked?`<button class="primary" data-do="confirm" ${!selected.length?'disabled':''}>${exam?'Antwoord opslaan':'Bevestig antwoord'}</button>`:'<span class="muted">Antwoord bevestigd</span>'}</div></div><aside>${show?feedback(q,s.answers[q.id]):`<div class="feedback-neutral"><b>${exam?'Proefexamen':'Antwoord bevestigen'}</b><p>${exam?'Uitleg en goede antwoorden verschijnen na inlevering.':'Kies een antwoord en bevestig je keuze. Daarna zie je waarom het antwoord klopt.'}</p><small>Toetsenbord: 1–4 selecteren, Enter bevestigen, pijltjes navigeren, M markeren.</small></div>`}</aside></div><div class="quiz-actions"><button data-do="previous" ${s.index===0?'disabled':''}>Vorige</button><button data-do="next" ${s.index===s.ids.length-1?'disabled':''}>${answered?'Volgende':'Overslaan'}</button><button class="primary" data-do="finish">Inleveren</button></div>${title('Vragenoverzicht')}<div class="question-grid">${s.ids.map((id,i)=>`<button data-index="${i}" class="${s.index===i?'current':''} ${Object.hasOwn(s.answers,id)?'answered':''} ${s.marks.includes(id)?'marked':''}" aria-label="Vraag ${i+1}${s.marks.includes(id)?', gemarkeerd':''}${Object.hasOwn(s.answers,id)?', beantwoord':''}" ${s.index===i?'aria-current="step"':''}>${i+1}</button>`).join('')}</div><p class="muted">Gekleurd: bevestigd · stip: gemarkeerd. Je toets wordt na elke wijziging opgeslagen.</p></div>`}
function finish(){const s=db.session;if(!s)return;result=C.buildResult(s,Q,s.deadline?Math.min(Date.now(),s.deadline):Date.now());db.history.push(result);for(const x of result.items){db.wrong=db.wrong.filter(id=>id!==x.id);if(!x.good)db.wrong.push(x.id)}db.session=null;save();go('resultaten')}
function results(){const r=result||db.history.at(-1),items=allItems();return `${intro('STUDIEOVERZICHT','Resultaten','Bekijk je toetsen en ontdek welke onderwerpen nog aandacht vragen.')}${stats()}${r?`${title('Geselecteerde toets')}<div class="panel"><div class="row"><span class="pill">${e(r.mode==='exam'?'Proefexamen':'Oefentoets')}</span><span class="muted">${new Date(r.date).toLocaleString('nl-NL')}</span></div><h2 style="margin-top:15px">${r.correct} van ${r.total} goed · ${r.percent}%</h2><p class="muted">${Math.floor((r.seconds||0)/60)} minuten ${(r.seconds||0)%60} seconden · Oefengrens ${db.passing}% ${r.percent>=db.passing?'behaald':'nog niet behaald'}</p><button data-do="wrong">Oefen je fouten</button>${r.items.map(x=>{const q=byId.get(x.id);return q?`<article class="results-item"><span class="pill ${x.good ? 'positive' : x.answer == null ? '' : 'negative'}">${x.good?'Goed':x.answer==null?'Overgeslagen':'Fout'} · § ${e(q.section)}</span><h3>${e(q.q)}</h3><p>Jouw antwoord: ${x.answer==null?'Niet bevestigd':C.answerIndices(x.answer).map(i=>e(q.options[i]??'Niet meer beschikbaar')).join('; ')}</p>${feedback(q,x.answer)}</article>`:`<p>Vraag ${e(x.id)} is niet meer beschikbaar. Het historische resultaat is behouden.</p>`}).join('')}</div>`:'<div class="panel empty">Je eerste resultaat verschijnt hier na een toets.</div>'}${title('Per onderwerp')}<div class="panel">${[...new Set(items.map(x=>byId.get(x.id)?.section).filter(Boolean))].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true})).map(sec=>{const a=items.filter(x=>byId.get(x.id)?.section===sec),p=Math.round(a.filter(x=>x.good).length/a.length*100);return `<div class="chapter"><div class="chart-row"><b>Paragraaf ${e(sec)}</b><span>${p}% · ${a.length} antwoorden</span></div><div class="bar"><span style="width:${p}%"></span></div></div>`}).join('')||'<p class="muted">Nog geen beantwoorde onderwerpen.</p>'}</div>${title('Eerdere toetsen')}<div class="panel">${db.history.map((h,i)=>`<button class="history-button" data-history="${i}"><span>${new Date(h.date).toLocaleDateString('nl-NL')} · ${h.total} vragen</span><b>${h.percent}%</b></button>`).reverse().join('')||'<p class="muted">Nog geen toetsen.</p>'}</div>`}
function cardOptions(q,back){const good=C.correctIndices(q);return `<ol class="card-options">${q.options.map((o,i)=>`<li class="${back&&good.includes(i)?'good':''}"><span class="option-key">${i+1}</span><span>${e(o)}</span>${back&&good.includes(i)?'<small class="answer-state">Goed antwoord</small>':''}</li>`).join('')}</ol>`}
function cards(){syncCardPool();const q=cardPool[card%cardPool.length],t=toetsCards();return `${intro('KENNIS HERHALEN','Flashcards','Herhaal de vragen uit je oefentoets: bedenk het antwoord en draai de kaart om.')}<label for="card-chapter">Kaarten</label><select id="card-chapter">${t.length?`<option value="toets" ${cardMode==='toets'?'selected':''}>${db.session?'Mijn huidige oefentoets':'Mijn laatste oefentoets'} · ${t.length} vragen</option>`:''}<option value="all" ${cardMode==='all'?'selected':''}>Alle examenstof · ${V.length} vragen</option>${chapters.map(([id,n])=>`<option value="${id}" ${cardMode===id?'selected':''}>${id} · ${e(n)}</option>`).join('')}</select><p></p><div class="flip-card ${revealed?'flipped':''}" title="Tik om de kaart om te draaien"><div class="flip-inner"><div class="panel flashcard flip-front" ${revealed?'aria-hidden="true" inert':''}><div class="card-symbol" aria-hidden="true">${icon('cards')}</div><span class="pill">§ ${e(q.section)} · ${card+1} van ${cardPool.length}</span><h2>${e(q.q)}</h2>${cardOptions(q,false)}</div><div class="panel flashcard flip-back" ${revealed?'':'aria-hidden="true" inert'}><span class="pill">Antwoord · § ${e(q.section)}</span><p class="flip-question">${e(q.q)}</p>${cardOptions(q,true)}${feedback(q,undefined)}</div></div></div><div class="row card-controls"><button class="primary" data-do="reveal" aria-pressed="${revealed}">${revealed?'Toon vraag':'Toon antwoord'}</button><button data-do="cardprev">Vorige</button><button data-do="cardnext">Volgende</button></div>`}
function settings(){return `${intro('VOORKEUREN','Instellingen','Je voortgang blijft op dit apparaat. Met een export zet je die zelf over.')}<div class="settings-grid"><form class="panel" id="settings-form"><h2>Studievoorkeuren</h2><label for="passing">Oefengrens (%)</label><input id="passing" type="number" min="0" max="100" value="${db.passing}" required><label for="date">Examendatum</label><input id="date" type="date" value="${e(db.examDate)}"><p></p><button class="primary">Opslaan</button></form><section class="panel"><h2>Voortgang meenemen</h2><p class="muted">Export bevat je instellingen, resultaten en actieve toets. Import vervangt je huidige gegevens na bevestiging.</p><div class="row"><button data-do="export">Exporteer voortgang</button><button data-do="import">Importeer bestand</button><input id="import-file" type="file" accept=".json,application/json" hidden></div>${originalRaw!=null?'<p class="notice">Er zijn eerder opgeslagen gegevens die niet volledig konden worden gelezen. <button data-do="export-original">Exporteer oorspronkelijke gegevens</button></p>':''}${!persist?'<p class="notice">Je voortgang wordt in deze browser niet blijvend opgeslagen. Gebruik export om hem te bewaren.</p>':''}<p></p><button data-do="lock">Trainer vergrendelen</button> <button class="danger" data-do="reset">Wis lokale voortgang</button></section></div><div class="notice">${V.length} vragen over de examenstof beschikbaar. Bronverwijzingen gebruiken het PDF-paginanummer, niet het gedrukte hoofdstukpaginanummer. De volledige dekkingsmatrix staat bij de projectbestanden.</div>`}
function download(data,name){const url=URL.createObjectURL(new Blob([data],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000)}
function exportData(){download(JSON.stringify(db,null,2),'boa-trainer-voortgang.json')}
async function action(a){
 if (a === 'lock') {
   try { sessionStorage.removeItem(accessKey); } catch {}
   location.reload();
   return;
 }
const s=db.session;if(a==='quick')return start(examPool,'practice');if(['setup','practice','exam'].includes(a)){go('oefenen');setTimeout(()=>showForm(a==='exam'?'exam':'practice'),0);return}if(a==='wrong'){const p=V.filter(q=>db.wrong.includes(q.id));return start(p,'wrong')}if(a==='weak'){const sec=C.weakSection(db.history,V);if(!sec)return toast('Maak eerst een toets om je zwakke onderwerpen te bepalen.');const p=V.filter(q=>q.section===sec);return start(p,'weak')}if(a==='reveal'){revealed=!revealed;return render()}if(a==='cardprev'||a==='cardnext'){card=(card+(a==='cardnext'?1:cardPool.length-1))%cardPool.length;revealed=false;return render()}if(a==='export')return exportData();if(a==='export-original'&&originalRaw!=null)return download(originalRaw,'boa-trainer-oorspronkelijke-gegevens.json');if(a==='import')return $('#import-file').click();if(a==='reset'){if(await confirmAction('Wis alle voortgang op dit apparaat? Exporteer eerst als je deze wilt bewaren.','Gegevens wissen')){persist=storageAvailable;notes.load='';db=C.defaults();result=null;save();showStorageNotice();render()}return}if(!s)return;if(s.deadline&&Date.now()>=s.deadline)return finish();const id=s.ids[s.index];if(a==='previous'||a==='next')s.index=Math.max(0,Math.min(s.ids.length-1,s.index+(a==='next'?1:-1)));if(a==='mark')s.marks=s.marks.includes(id)?s.marks.filter(x=>x!==id):[...s.marks,id];if(a==='confirm'&&s.drafts[id]!==undefined){s.answers[id]=s.drafts[id];delete s.drafts[id]}if(a==='finish'){const n=s.ids.filter(id=>!Object.hasOwn(s.answers,id)).length;if(await confirmAction(`${n} vragen zijn niet bevestigd. Niet-bevestigde selecties tellen niet mee. Lever de toets in?`,'Inleveren'))finish();return}save();render()}
function bind(){document.querySelectorAll('[data-do]').forEach(b=>b.onclick=()=>action(b.dataset.do));document.querySelectorAll('[data-chapter]').forEach(b=>b.onclick=()=>{go('oefenen');setTimeout(()=>showForm('practice',b.dataset.chapter,b.dataset.section),0)});document.querySelectorAll('[data-answer]').forEach(b=>b.onclick=()=>{const s=db.session;if(!s)return;if(s.deadline&&Date.now()>=s.deadline)return finish();const q=byId.get(s.ids[s.index]);if(s.mode!=='exam'&&Object.hasOwn(s.answers,q.id))return;const i=Number(b.dataset.answer),old=C.answerIndices(s.drafts[q.id]??s.answers[q.id]);s.drafts[q.id]=q.type==='multiple'?(old.includes(i)?old.filter(x=>x!==i):[...old,i]):i;save();render()});document.querySelectorAll('[data-index]').forEach(b=>b.onclick=()=>{db.session.index=Number(b.dataset.index);save();render()});document.querySelectorAll('[data-history]').forEach(b=>b.onclick=()=>{result=db.history[Number(b.dataset.history)];render();window.scrollTo(0,0)});{const fc=app.querySelector('.flip-card');if(fc)fc.onclick=()=>action('reveal')}if($('#card-chapter'))$('#card-chapter').onchange=()=>{cardMode=$('#card-chapter').value;card=0;revealed=false;render()};if($('#settings-form'))$('#settings-form').onsubmit=ev=>{ev.preventDefault();db.passing=Number($('#passing').value);db.examDate=$('#date').value;save();toast('Instellingen opgeslagen.')};const imp=$('#import-file');if(imp)imp.onchange=async()=>{try{const f=imp.files[0];if(!f)return;if(f.size>10000000)throw Error('Bestand is te groot');const n=C.normalizeState(JSON.parse(await f.text()),Q,{strict:true});if(await confirmAction('Vervang je huidige voortgang door de gegevens uit dit bestand?','Importeren')){db=n;persist=storageAvailable;notes.load='';result=null;save();showStorageNotice();render();toast('Voortgang en actieve toets geïmporteerd.')}}catch(err){toast('Import geweigerd: '+err.message)}finally{imp.value=''}}}
function clock(){const s=db.session;if(!s?.deadline)return;if(Date.now()>=s.deadline){finish();toast('De tijd is om. Je toets is ingeleverd.');return}const el=$('#clock'),n=Math.max(0,Math.ceil((s.deadline-Date.now())/1000));if(el)el.textContent=`${Math.floor(n/60)}:${String(n%60).padStart(2,'0')}`}
const motionPreference=window.matchMedia('(prefers-reduced-motion: reduce)');
motionPreference.addEventListener('change',()=>{if(motionPreference.matches)document.getAnimations().forEach(a=>a.cancel())});
const easeOut = 'cubic-bezier(.16,.84,.24,1)';
// Veerbeweging met lichte uitschieter. Alle animaties gebruiken alleen transform en opacity: die rekent de compositor
// van de browser los van JavaScript, zodat ze op 120Hz-schermen zo vloeiend lopen als de browser toestaat.
// Veer via cubic-bezier met lichte uitschieter: Safari versnelt deze easing op de grafische chip, wat bij linear() niet zeker is.
const spring = 'cubic-bezier(.22,1.24,.36,1)';
function playMotion(element, frames, duration = 300, delay = 0, easing = easeOut) {
  if (!element?.animate || motionPreference.matches) return;
  return element.animate(frames, { duration, delay, easing, fill:'backwards' });
}
let lastQuizIndex = null;
function motionSnapshot() {
  const active = document.querySelector('nav a.active');
  return {
    key:app.dataset.motionKey,
    nav:active?.hash,
    navRect:active?.getBoundingClientRect(),
    feedback:!!app.querySelector('.quiz-body .explanation'),
    marked:app.querySelector('[data-do=mark]')?.getAttribute('aria-pressed'),
    selected:new Set([...app.querySelectorAll('.answer.selected')].map(el=>el.dataset.answer)),
    progress:parseFloat(app.querySelector('.bar span')?.style.width)
  };
}
function moveNavigation(previous) {
  const active = document.querySelector('nav a.active');
  if (!previous.navRect || !active || active.hash === previous.nav) return;
  const rect = active.getBoundingClientRect();
  const dx = previous.navRect.left - rect.left;
  const dy = previous.navRect.top - rect.top;
  playMotion(active.querySelector('.nav-track'), [
    {transform:`translate(${dx}px,${dy}px)`,opacity:.68},
    {transform:'translate(0,0)',opacity:1}
  ], 380, 0, spring);
  playMotion(active.querySelector('svg'), [{scale:'.78'},{scale:'1.14',offset:.55},{scale:'1'}], 360, 40);
}
document.querySelectorAll('nav a').forEach(link=>{
  const track = document.createElement('span');
  track.className = 'nav-track';
  track.setAttribute('aria-hidden','true');
  link.prepend(track);
});
function animateView(previous) {
  const item = view === 'quiz' ? db.session?.ids[db.session.index] : view === 'kaarten' ? cardPool[card % cardPool.length]?.id : '';
  const key = view + ':' + (item || '');
  app.dataset.motionKey = key;
  if (motionPreference.matches) return;
  const enter = (el,delay=0,offset=8) => playMotion(el,[
    {opacity:.25,transform:`translateY(${offset}px)`},{opacity:1,transform:'none'}
  ],290,delay);
  moveNavigation(previous);
  if (key !== previous.key) {
    const sameRoute = previous.key?.startsWith(view+':');
    if (sameRoute && view === 'quiz') {
      // Volgende vraag schuift van rechts in, vorige van links; de antwoorden volgen kort na elkaar.
      const dir = lastQuizIndex == null || db.session.index >= lastQuizIndex ? 1 : -1;
      playMotion(app.querySelector('.quiz-layout'),[{opacity:0,transform:`translateX(${dir*30}px)`},{opacity:1,transform:'none'}],360,0,spring);
      playMotion(app.querySelector('.question-grid .current'),[{scale:'.7'},{scale:'1.15',offset:.6},{scale:'1'}],300,60);
    } else if (sameRoute && view === 'kaarten') {
      const inner=app.querySelector('.flip-inner');
      // Nieuwe kaart staat direct met de vraag voor: geen draai- of zichtbaarheidsovergang, anders flitst het antwoord van de nieuwe kaart.
      const parts=[inner,...app.querySelectorAll('.flip-inner>.flashcard')].filter(Boolean);
      parts.forEach(el=>el.style.transition='none');inner?.getBoundingClientRect();requestAnimationFrame(()=>requestAnimationFrame(()=>parts.forEach(el=>el.style.transition='')));
      playMotion(app.querySelector('.flip-card'),[{opacity:0,transform:'translateX(36px)'},{opacity:1,transform:'none'}],380,0,spring);
    } else {
      [...app.children].slice(0,6).forEach((el,i)=>enter(el,Math.min(i*30,120),view==='quiz'?0:14));
      // Alleen wat bij binnenkomst in beeld staat beweegt; weinig tegelijk, zodat het eerste frame licht blijft.
      app.querySelectorAll('.stat strong').forEach((el,i)=>playMotion(el,[{scale:'.6',opacity:0},{scale:'1',opacity:1}],420,120+i*50,spring));
      app.querySelectorAll('.mode-icon').forEach((el,i)=>playMotion(el,[{rotate:'-25deg',scale:'.6',opacity:0},{rotate:'0deg',scale:'1',opacity:1}],460,140+i*60,spring));
      const manual = app.querySelector('.manual');
      playMotion(manual,[{translate:'0 30px',rotate:'-14deg',scale:'.82',opacity:0},{translate:'0 0',rotate:'0deg',scale:'1',opacity:1}],760,60,spring);
      playMotion(app.querySelector('.dispatch h1'),[{opacity:0,transform:'translateX(-22px) skewX(8deg)'},{opacity:1,transform:'none'}],560,40,spring);
    }
  } else {
    if (!previous.feedback && app.querySelector('.quiz-body .explanation')) {
      playMotion(app.querySelector('.explanation'),[{opacity:0,transform:'translateY(18px) scale(.97)'},{opacity:1,transform:'none'}],480,0,spring);
      // Na bevestigen: het goede antwoord veert op, een fout antwoord schudt kort.
      app.querySelectorAll('.answer.good').forEach(el=>playMotion(el,[{transform:'scale(1)'},{transform:'scale(1.035)',offset:.4},{transform:'scale(1)'}],420,0,easeOut));
      app.querySelectorAll('.answer.incorrect').forEach(el=>playMotion(el,[{transform:'translateX(0)'},{transform:'translateX(-9px)',offset:.18},{transform:'translateX(8px)',offset:.38},{transform:'translateX(-5px)',offset:.58},{transform:'translateX(3px)',offset:.78},{transform:'translateX(0)'}],460,0,'linear'));
    }
    app.querySelectorAll('.answer.selected').forEach(el=>{
      if (!previous.selected.has(el.dataset.answer)) {
        playMotion(el.querySelector('.option-key'),[{scale:'.7'},{scale:'1.18',offset:.55},{scale:'1'}],340,0,easeOut);
      }
    });
    const confirm = app.querySelector('[data-do=confirm]:not(:disabled)');
    if (confirm && !previous.selected.size && app.querySelector('.answer.selected'))
      playMotion(confirm,[{transform:'scale(.92)',opacity:.6},{transform:'none',opacity:1}],360,0,spring);
    const mark = app.querySelector('[data-do=mark]');
    if (mark && previous.marked !== mark.getAttribute('aria-pressed'))
      playMotion(mark.querySelector('svg'),[{rotate:'-24deg',scale:'.8'},{rotate:'9deg',scale:'1.15'},{rotate:'0deg',scale:'1'}],380,0,easeOut);
  }
  if (view === 'quiz') lastQuizIndex = db.session?.index ?? null;
  // Voortgangsbalk: groeit via scaleX vanaf de vorige stand in plaats van via de breedte (geen layout per frame).
  const bar = app.querySelector('.bar span');
  if (!bar) return;
  const now = parseFloat(bar.style.width);
  if (previous.key?.startsWith(view+':') && Number.isFinite(previous.progress)) {
    if (now !== previous.progress && now > 0)
      playMotion(bar,[{transform:`scaleX(${Math.max(0,previous.progress/now)})`},{transform:'scaleX(1)'}],520,0,spring);
  } else {
    playMotion(bar,[{transform:'scaleX(0)'},{transform:'scaleX(1)'}],700,120,spring);
  }
}
// Werkt alleen de onderdelen bij die echt veranderen, in plaats van de hele pagina opnieuw op te bouwen.
// Dat scheelt per tik stijlberekening, layout en tekenwerk, en laat lopende animaties en focus ongemoeid.
function morph(target,html){const tpl=document.createElement('template');tpl.innerHTML=html;patchChildren(target,tpl.content)}
function patchChildren(parent,next){const old=[...parent.childNodes],fresh=[...next.childNodes];
  fresh.forEach((n,i)=>{const o=old[i];
    if(!o){parent.appendChild(n);return}
    if(o.nodeType!==n.nodeType||o.nodeName!==n.nodeName||(o.nodeType===1&&(o.id!==n.id||/^(INPUT|SELECT|TEXTAREA|OPTION)$/.test(o.nodeName)&&!o.isEqualNode(n)))){parent.replaceChild(n,o);return}
    if(o.nodeType!==1){if(o.nodeValue!==n.nodeValue)o.nodeValue=n.nodeValue;return}
    for(const a of [...o.attributes])if(!n.hasAttribute(a.name))o.removeAttribute(a.name);
    for(const a of [...n.attributes])if(o.getAttribute(a.name)!==a.value)o.setAttribute(a.name,a.value);
    patchChildren(o,n)});
  for(let i=old.length-1;i>=fresh.length;i--)old[i].remove()}
function render(){const focusData=document.activeElement?.dataset;const previousMotion=motionSnapshot();clearInterval(timer);view=location.hash.slice(1)||'home';if(!['home','oefenen','quiz','kaarten','resultaten','instellingen'].includes(view))view='home';if(db.session?.deadline&&Date.now()>=db.session.deadline){finish();return}theme();document.querySelectorAll('nav a').forEach(a=>{const active=a.hash==='#'+(view==='quiz'?'oefenen':view);a.classList.toggle('active',active);if(active)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current')});$('#page-title').textContent={home:'Overzicht',oefenen:'Oefenen',quiz:'Toets',kaarten:'Flashcards',resultaten:'Resultaten',instellingen:'Instellingen'}[view];app.dataset.view=view;
 // Een nieuwe tik rondt lopende overgangen eerst af: geen bijwerken van een bewegende laag, zoals bij native apps.
 app.getAnimations?.({subtree:true}).forEach(a=>{if(a.effect?.getTiming().iterations===1)a.finish()});
 morph(app,({home,oefenen:setup,quiz,kaarten:cards,resultaten:results,instellingen:settings}[view])());
 const answeredCount = answeredQuestionCount();
 $('#rail-percent').textContent = answeredCount + ' / ' + V.length;
 $('#rail-fill').style.width = (100 * answeredCount / V.length) + '%';
 app.setAttribute('aria-busy','false');bind();animateView(previousMotion);
 if (focusData && previousMotion.key === app.dataset.motionKey) {
   for (const key of ['answer', 'do', 'index']) {
     if (!Object.hasOwn(focusData, key)) continue;
     const target = app.querySelector(`[data-${key}="${CSS.escape(focusData[key])}"]:not(:disabled)`);
     (target || app.querySelector('[data-do=next]:not(:disabled),[data-do=finish]'))?.focus({preventScroll:true});
     break;
   }
 }
if(db.session?.deadline){clock();timer=setInterval(clock,1000)}}
$('#theme').onclick=()=>{db.theme=db.theme==='dark'?'light':'dark';save();theme()};window.addEventListener('hashchange',()=>{render();window.scrollTo(0,0);$('#content').focus({preventScroll:true})});document.addEventListener('visibilitychange',()=>{if(!document.hidden)clock()});window.addEventListener('keydown',ev=>{if(view!=='quiz'||ev.altKey||ev.ctrlKey||ev.metaKey||/INPUT|SELECT|TEXTAREA/.test(ev.target.tagName)||document.querySelector('dialog'))return;let b;if(/^[1-9]$/.test(ev.key))b=document.querySelectorAll('[data-answer]')[Number(ev.key)-1];else if(ev.key==='ArrowRight')b=$('[data-do=next]');else if(ev.key==='ArrowLeft')b=$('[data-do=previous]');else if(ev.key.toLowerCase()==='m')b=$('[data-do=mark]');else if(ev.key==='Enter'&&ev.target.tagName!=='BUTTON')b=$('[data-do=confirm]');if(b&&!b.disabled){ev.preventDefault();b.click()}});render();
showStorageNotice();
if('serviceWorker'in navigator&&location.protocol!=='file:'){
  // Een bijgewerkte worker neemt deze pagina over. Herlaad dan eenmalig, zodat HTML, JavaScript en vragenbank uit dezelfde versie komen.
  // Zonder blijvende opslag wordt niet automatisch herladen, omdat de voortgang dan alleen in het geheugen staat.
  const updating=!!navigator.serviceWorker.controller;let lastCheck=Date.now();
  // Een geopende of vanaf het beginscherm hervatte app controleert bij terugkeer (hoogstens eens per uur) op een nieuwe versie.
  document.addEventListener('visibilitychange',()=>{if(!document.hidden&&registration&&Date.now()-lastCheck>3600000){lastCheck=Date.now();registration.update().catch(()=>{})}});let reloading=false;
  navigator.serviceWorker.addEventListener('controllerchange',()=>{if(!updating||reloading)return;if(persist&&!saveFailed&&!document.querySelector('dialog')){reloading=true;location.reload()}else toast('Er is een nieuwe versie van de trainer. Herlaad de pagina wanneer het je uitkomt.')});
  try{registration=await navigator.serviceWorker.register('./sw.js');await navigator.serviceWorker.ready;if(persist)$('#offline-status').textContent='Gereed voor offline oefenen'}catch{if(persist)$('#offline-status').textContent='Offline gebruik niet beschikbaar'}
}
})().catch(err=>{document.querySelector('#app').textContent='Vragen laden mislukt. Herlaad de pagina of herstel je verbinding.';console.error(err)});
