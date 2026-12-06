import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';

const base=process.argv[2]||null;
const load=async route=>{
 if(!base)return fs.readFile('public'+route,'utf8');
 const res=await fetch(new URL(route,base),{signal:AbortSignal.timeout(18000)});
 assert.equal(res.status,200,route);return res.text();
};
let expected;
for(const [lang,route] of [['tr','/basinda.html'],['en','/en/press.html'],['de','/de/presse.html']]){
 const html=await load(route);
 const dom=new JSDOM(html,{url:'https://enetcomproject.com'+route,runScripts:'dangerously'});
 try{
  const {document}=dom.window;
  const cards=[...document.querySelectorAll('#newsList > .press-archive-card')];
  const rows=cards.map(c=>{
   const [date,outlet]=c.querySelectorAll('.press-archive-meta span');
   const link=c.querySelector('a.press-article-link');
   if(!link)assert.ok(c.querySelector('.press-pending'),c.querySelector('h3').textContent);
   return [date.textContent,outlet.textContent,c.dataset.category,c.querySelector('h3').textContent,link?.getAttribute('href')||''];
  });
  if(!expected)expected=rows;else assert.deepEqual(rows,expected,route);
  assert.equal(document.documentElement.lang,lang);
  assert.equal(document.querySelector('[aria-current=page]').getAttribute('href'),route);
  assert.equal(document.querySelector('link[rel=canonical]').href,'https://enetcomproject.com'+route);
  assert.equal(document.querySelectorAll('link[hreflang]').length,4,route);
  const schema=[...document.querySelectorAll('script[type="application/ld+json"]')].map(s=>JSON.parse(s.textContent));
  assert.equal(schema.filter(s=>s['@type']==='CollectionPage').length,1);
  assert.equal(schema.find(s=>s['@type']==='CollectionPage').mainEntity.numberOfItems,cards.length);
  for(const a of document.querySelectorAll('a.brand,a.back,.tv a.source')) {
   assert.equal(new URL(a.href).searchParams.get('lang'),lang==='tr'?null:lang);
  }
  for(const filter of document.querySelectorAll('button[data-filter]')){
   filter.click();
   const type=filter.dataset.filter;
   assert.equal(filter.getAttribute('aria-pressed'),'true');
   const wanted=type==='all'?cards:cards.filter(c=>c.dataset.category===type);
   assert.equal(cards.filter(c=>!c.hidden).length,wanted.length);
   assert.equal(parseInt(document.getElementById('resultCount').textContent,10),wanted.length);
  }
  console.log(lang+': '+cards.length+' records, '+rows.filter(x=>!x[4]).length+' without direct links; filters, links and SEO data verified.');
 }finally{dom.window.close();}
}
