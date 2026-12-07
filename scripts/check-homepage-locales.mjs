// Run against a local app started through `npm start` (which prerenders both locales).
import assert from 'node:assert/strict';
import {readEducationSummary} from '../education-summary.js';
import {JSDOM,VirtualConsole} from 'jsdom';

const origin=process.argv[2]||'http://localhost:3000';
const locales={
 tr:{guide:'/rehber/',press:'/basinda.html',guideName:'Yeşil Rehber',pressName:'Basında e-NetCoM',contact:'İletişim',story:'Projenin Hikâyesi',outputs:'Proje Çıktıları',article:'Gelecek seninle yeşerir.',menu:'Menüyü aç'},
 en:{guide:'/en/guide/',press:'/en/press.html',guideName:'Green Guide',pressName:'e-NetCoM in the Press',contact:'Contact',story:'The Project Story',outputs:'Project Outputs',article:'A greener future starts with you.',menu:'Open menu'},
 de:{guide:'/de/ratgeber/',press:'/de/presse.html',guideName:'Grüner Ratgeber',pressName:'e-NetCoM in der Presse',contact:'Kontakt',story:'Die Projektgeschichte',outputs:'Projektergebnisse',article:'Eine grünere Zukunft beginnt mit dir.',menu:'Menü öffnen'}
};
const {face,online}=readEducationSummary(process.cwd());
const mapLegends={
 tr:[`Yüz yüze eğitim (${face.provinces} il)`,`Çevrimiçi eğitim (${online.provinces} il)`],
 en:[`Face-to-face training (${face.provinces} provinces)`,`Online training (${online.provinces} provinces)`],
 de:[`Präsenzschulung (${face.provinces} Provinzen)`,`Online-Schulung (${online.provinces} Provinzen)`]
};
function assertLocale(doc,lang){
 const l=locales[lang];
 const text=selector=>doc.querySelector(selector)?.textContent.trim();
 assert.equal(doc.documentElement.lang,lang);
 assert.deepEqual([text('[data-hero="legend-face"]'),text('[data-hero="legend-online"]')],mapLegends[lang]);
 const guides=[...doc.querySelectorAll('a[data-green-guide]')];
 assert.equal(guides.length,7);
 for(const guide of guides)assert.equal(guide.getAttribute('href'),l.guide);
 const press=[...doc.querySelectorAll('a[data-press-link]')];
 assert.equal(press.length,3);
 for(const link of press)assert.equal(link.getAttribute('href'),l.press);
 for(const nav of ['.nav-project-dropdown','.mobile-nav-links']){
  assert.equal(text(`${nav} [data-press-link]`),l.pressName);
  assert.equal(text(`${nav} [href="#haberler"]`),l.story);
  assert.equal(text(`${nav} [href="#ciktilar"]`),l.outputs);
 }
 assert.equal(text('.nav-project-dropdown [data-green-guide]'),l.guideName);
 assert.equal(text('.nav-more .nav-dropdown [href="#iletisim"]'),l.contact);
 assert.equal(text('.mobile-nav-links [href="#iletisim"]'),l.contact);
 assert.equal(text('#yesil-rehber-baslik'),l.article);
 assert.equal(doc.querySelector('#mobileNavOpen').getAttribute('aria-label'),l.menu);
 assert.match(doc.querySelector('.enet-press-impact').getAttribute('aria-label'),new RegExp(({tr:'^Basında e-NetCoM',en:'^e-NetCoM in the press',de:'^e-NetCoM in der Presse'})[lang]));
}
let rawEn;
for(const [lang,l] of Object.entries(locales)){
 const response=await fetch(origin+(lang==='tr'?'/':'/?lang='+lang));
 assert.equal(response.status,200);
 const raw=await response.text();
 if(lang==='en')rawEn=raw;
 const dom=new JSDOM(raw);
 assertLocale(dom.window.document,lang);
 assert.equal(dom.window.document.querySelector('link[rel=canonical]').href,'https://enetcomproject.com/'+(lang==='tr'?'':'?lang='+lang));
 dom.window.close();
 for(const path of [l.guide,l.press])assert.equal((await fetch(origin+path,{redirect:'manual'})).status,200);
}
const browser=new JSDOM(rawEn,{
 url:origin+'/?lang=en',runScripts:'dangerously',pretendToBeVisual:true,virtualConsole:new VirtualConsole(),
 beforeParse(w){
  w.fetch=async()=>({ok:false,json:async()=>({})});
  w.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){}});
  w.IntersectionObserver=class{observe(){}unobserve(){}disconnect(){}};
  w.scrollTo=()=>{};
  w.requestIdleCallback=()=>{};
 }
});
await new Promise(resolve=>browser.window.addEventListener('load',resolve,{once:true}));
const doc=browser.window.document;
for(const lang of ['en','de','tr','en']){
 doc.querySelector(`[data-lang-switch="${lang}"]`).click();
 assertLocale(doc,lang);
}
doc.querySelector('#mobileNavOpen').click();
assert.equal(doc.querySelector('#mobileNav').getAttribute('aria-hidden'),'false');
assert.equal(doc.querySelector('.mobile-green-guide').getAttribute('href'),locales.en.guide);
doc.querySelector('#mobileNavClose').click();
assert.equal(doc.querySelector('#mobileNav').getAttribute('aria-hidden'),'true');
browser.window.close();
console.log('Homepage locale checks passed: raw HTML, menu labels, links, language switch and mobile drawer (TR/EN/DE).');
