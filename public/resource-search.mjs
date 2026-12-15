import { resourceFacets, resourceKey, resourceLabel } from './resource-labels.mjs';

const copy = {
  tr: {
    search:'Başlık, yazar veya açıklamada ara…', all:['Tüm içerik türleri','Tüm konular','Tüm diller'],
    filters:['İçerik türü','Konu','Kaynak dili'], loading:'Veritabanı yükleniyor…',
    results:'sonuç', untitled:'Başlıksız kayıt', source:'Özgün kaynağı aç ↗',
    empty:'Eşleşen kayıt bulunamadı.', error:'Veritabanı şu anda yüklenemedi.', page:'Sayfa',
  },
  en: {
    search:'Search titles, authors or descriptions…', all:['All content types','All topics','All languages'],
    filters:['Content type','Topic','Resource language'], loading:'Loading the database…',
    results:'results', untitled:'Untitled record', source:'Open original source ↗',
    empty:'No matching records found.', error:'The database could not be loaded.', page:'Page',
  },
  de: {
    search:'Titel, Autor:innen oder Beschreibungen suchen…', all:['Alle Inhaltstypen','Alle Themen','Alle Sprachen'],
    filters:['Inhaltstyp','Thema','Sprache der Quelle'], loading:'Datenbank wird geladen…',
    results:'Ergebnisse', untitled:'Datensatz ohne Titel', source:'Originalquelle öffnen ↗',
    empty:'Keine passenden Einträge gefunden.', error:'Die Datenbank konnte nicht geladen werden.', page:'Seite',
  },
};
const ids = ['type','topic','lang'];
const $ = id => document.getElementById(id);
const active = () => Object.hasOwn(copy, document.documentElement.lang) ? document.documentElement.lang : 'tr';
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pageSize = 10;
let db = [], page = 1, state = 'loading';
function rebuild() {
  const lang = active(), ui = copy[lang];
  $('q').placeholder = ui.search;
  $('q').setAttribute('aria-label',ui.search);
  ids.forEach((id,i) => {
    const field = $(id), key = resourceFacets[i], current = field.value;
    const vals = [...new Set(db.map(row => resourceKey(row[key])).filter(Boolean))];
    vals.sort((a,b) => resourceLabel(key,a,lang).localeCompare(resourceLabel(key,b,lang),lang));
    field.setAttribute('aria-label',ui.filters[i]);
    field.replaceChildren(new Option(ui.all[i],''));
    for (const val of vals) field.add(new Option(resourceLabel(key,val,lang),val));
    field.value = vals.includes(current) ? current : '';
  });
}
function render() {
  const lang=active(), ui=copy[lang];
  if(state !== 'loaded') { $('count').textContent = ui[state]; return; }
  const fold = value => String(value).toLocaleLowerCase(lang);
  const query = fold($('q').value.trim());
  const filters = ids.map(id => $(id).value);
  const matches = db.filter(row => {
    if (!resourceFacets.every((key,i) => !filters[i] || resourceKey(row[key]) === filters[i])) return false;
    if (!query) return true;
    const fields = [row.title,row.author,row.description,row.year,...resourceFacets.flatMap(key => [row[key],resourceLabel(key,row[key],lang)])];
    return fold(fields.join(' ')).includes(query);
  });
  const last=Math.max(1,Math.ceil(matches.length/pageSize));
  page=Math.min(page,last);
  $('count').textContent=matches.length.toLocaleString(lang==='en'?'en-US':lang==='de'?'de-DE':'tr-TR')+' '+(lang==='en'&&matches.length===1?'result':lang==='de'&&matches.length===1?'Ergebnis':ui.results);
  $('results').innerHTML=matches.slice((page-1)*pageSize,page*pageSize).map(row => {
    const tags=[...resourceFacets.map(key=>resourceLabel(key,row[key],lang)),row.year].filter(Boolean).map(v=>'<span class="tag">'+escape(v)+'</span>').join('');
    const description=String(row.description??''), href=resourceKey(row.url);
    return '<article class="item"><div class="tags">'+tags+'</div><h2>'+escape(row.title||ui.untitled)+'</h2>'+
      (row.author?'<strong>'+escape(row.author)+'</strong>':'')+
      (description?'<p>'+escape(description.slice(0,420))+(description.length>420?'…':'')+'</p>':'')+
      (/^https?:\/\//i.test(href)?'<a href="'+escape(href)+'" target="_blank" rel="noopener noreferrer">'+ui.source+'</a>':'')+'</article>';
  }).join('')||'<div class="item">'+ui.empty+'</div>';
  const pages=$('pages'); pages.replaceChildren();
  const lastVisible=Math.min(last,Math.max(1,page-2)+4);
  for(let number=Math.max(1,lastVisible-4);number<=lastVisible;number++){
    const button=document.createElement('button');
    button.type='button';button.textContent=number;
    button.setAttribute('aria-label',ui.page+' '+number);
    if(number===page){button.className='active';button.setAttribute('aria-current','page');}
    button.addEventListener('click',()=>{page=number;render();$('results').scrollIntoView({block:'start',behavior:'smooth'});pages.querySelector('[aria-current]')?.focus({preventScroll:true});});
    pages.append(button);
  }
}
for(const id of ['q',...ids]) $(id).addEventListener(id==='q'?'input':'change',()=>{page=1;render();});
new MutationObserver(()=>{rebuild();render();}).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
rebuild();render();
fetch('/assets/database/database.json').then(r=>{if(!r.ok)throw Error('Resource data unavailable');return r.json();}).then(data=>{
  db=Array.isArray(data)?data:data.items;
  if(!Array.isArray(db))throw Error('Invalid resource data');
  state='loaded';rebuild();render();
}).catch(()=>{state='error';render();});
