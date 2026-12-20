import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {galleryUrl,sitemapGalleryCities} from '../gallery-seo.js';

// Run against npm start, or pass the published origin as the first argument.
const base=process.argv[2]||'http://localhost:3000';
const canonicalOrigin='https://enetcomproject.com';
const get=p=>fetch(new URL(p,base),{signal:AbortSignal.timeout(20000)});
async function html(p) {
  const response=await get(p);
  assert.equal(response.status,200,p);
  const dom=new JSDOM(await response.text());
  return {dom,doc:dom.window.document,response};
}
const summary=await (await get('/api/public/education-summary')).json();
const cities=['Bitlis','Elazığ','Karabük','Kars','Tokat','Malatya','Trabzon','Kastamonu','Çorum','Bolu','Giresun','Kilis','Eskişehir','Antalya'];
const sitemap=await (await get('/sitemap.xml')).text();
const registered=sitemapGalleryCities(sitemap);
const imageSitemap=sitemapGalleryCities(await (await get('/sitemap-images.xml')).text());
for(const city of cities){assert.ok(registered.has(city),city);assert.ok(imageSitemap.has(city),city);}
for(const [lang,press,date] of [['tr','/basinda.html','5 Aralık 2026'],['en','/en/press.html','5 December 2026'],['de','/de/presse.html','5. Dezember 2026']]){
 const qs=lang==='tr'?'':'?lang='+lang;
 const home=await html('/'+qs);
 assert.deepEqual([...home.doc.querySelectorAll('a[data-press-link]')].map(a=>a.getAttribute('href')),[press,press,press]);
 for(const id of ['heroParticipantCount','impactTotalParticipants','mapParticipantCount']){
  assert.equal(home.doc.getElementById(id).textContent.replace(/\D/g,''),String(summary.total.participants),id);
 }
 for(const id of ['heroTrainingCount','impactActivityCount'])assert.equal(+home.doc.getElementById(id).textContent,summary.total.sessions,id);
 assert.equal(+home.doc.getElementById('impactProvinceCount').textContent,summary.total.provinces);
 home.dom.window.close();
 const pressPage=await html(press);assert.equal(pressPage.doc.documentElement.lang,lang);pressPage.dom.window.close();
 const archive=await html('/egitimler.html'+qs);
 const cards=[...archive.doc.querySelectorAll('#educationRecords .record')];
 assert.equal(cards.length,summary.total.sessions);
 const joint=cards.filter(card=>card.querySelector('h3').textContent.includes('Bitlis, Elazığ, Karabük, Kars, Tokat'));
 assert.equal(joint.length,1);
 assert.ok(joint[0].textContent.includes(date)&&joint[0].querySelector('.people').textContent.startsWith('147 '));
 const antalya=cards.filter(card=>card.querySelector('h3').textContent.trim()==='Antalya');
 assert.equal(antalya.length,1);
 assert.ok(antalya[0].querySelector('.people').textContent.startsWith('50 '));
 assert.ok(antalya[0].textContent.includes('Aldemir Atilla Konuk Anadolu Lisesi'));
 assert.equal(antalya[0].querySelectorAll('a').length,2,'Antalya photo archive and programme links');
 const corum=cards.filter(card=>card.querySelector('h3').textContent.trim()==='Çorum');
 assert.equal(corum.length,1);
 assert.ok(corum[0].querySelector('.people').textContent.startsWith('32 '));
 const december=cards.filter(card=>card.querySelector('h3').textContent.includes('Bolu, Giresun, Kilis'));
 assert.equal(december.length,1);
 assert.ok(december[0].querySelector('.people').textContent.startsWith('61 '));
 assert.deepEqual([...december[0].querySelectorAll('a')].map(a=>new URL(a.href,canonicalOrigin).searchParams.get('city')),['Bolu','Giresun','Kilis']);
 archive.dom.window.close();
 for(const city of cities){
  const url=galleryUrl(city,lang);
  const gallery=await html(url+'&view=poster');
  assert.equal(gallery.response.headers.get('x-robots-tag'),null,city+' '+lang);
  assert.equal(gallery.doc.querySelector('link[rel="canonical"]').href,canonicalOrigin+url);
  assert.ok(gallery.doc.querySelector('h1').textContent.includes(city));
  assert.ok(gallery.doc.querySelector('.gallery-training-summary')?.textContent.includes(city));
  const pic=gallery.doc.querySelector('#content img');
  assert.ok(pic&&pic.getAttribute('src').endsWith('/afis.jpg'),city);
  assert.equal(gallery.doc.querySelectorAll('link[hreflang]').length,4);
  gallery.dom.window.close();
 }
 console.log(lang+': localized press, education totals, archive and province galleries verified');
}
assert.match((await get('/gallery.html?city=seo-audit-invalid-city')).headers.get('x-robots-tag'),/noindex/);
