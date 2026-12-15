import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {resourceFacets,resourceKey,resourceLabel} from '../public/resource-labels.mjs';

const base=process.argv[2]||'http://localhost:3000';
const request=(pathname,options)=>fetch(new URL(pathname,base),options);
async function documentAt(pathname){
 const response=await request(pathname);
 assert.equal(response.status,200,pathname);
 return new JSDOM(await response.text());
}
const db=await (await request('/assets/database/database.json')).json();
const items=Array.isArray(db)?db:db.items;
for(const [facet,key] of [['lang','Romanian'],['lang','English'],['content_type','Book']]){
 const normalized=items.filter(row=>resourceKey(row[facet])===key).length;
 assert.ok(normalized>=items.filter(row=>row[facet]===key).length,facet);
}
for(const [lang,resources,kind,search,section,video,dir] of [
 ['tr','Sayfalama','İçerik türü','İl ara','COP tarihçesi','Güncel COP31 yayınları','/rehber/'],
 ['en','Pagination','Content type','Search','COP timeline','COP31 media centre','/en/guide/'],
 ['de','Seitennavigation','Inhaltstyp','Provinz','COP-Zeitleiste','COP31','/de/ratgeber/'],
]){
 const qs='?lang='+lang;
 for(const [route,verify] of [
  ['/kaynaklar.html?page=2&lang='+lang,d=>{
   assert.ok(d.querySelector('nav[aria-label="'+resources+'"]'));
   for(const l of ['tr','en','de'])assert.ok(d.querySelector('header nav a[lang="'+l+'"]')?.href.includes('page=2'));
  }],
  ['/veritabani.html'+qs,d=>{
   assert.equal(d.querySelector('#type').getAttribute('aria-label'),kind);
   assert.ok(d.querySelector('[data-resource-index-link]'));
  }],
  ['/egitimler.html'+qs,d=>assert.match(d.querySelector('input[type="search"]').placeholder,new RegExp(search,'i'))],
  ['/cop31.html'+qs,d=>{
   assert.equal(d.querySelector('#storyControls').getAttribute('aria-label'),section);
   assert.ok(d.querySelector('[data-x="mediaCard2"]').textContent.includes(video));
   assert.equal(d.querySelectorAll('.media-library').length,0,'Do not render duplicate JS widgets on the server');
  }],
  [dir,d=>{
   const targets=new Set([...d.querySelectorAll('a.story[href]')].map(a=>a.getAttribute('href')));
   assert.equal(targets.size,84);
  }],
 ]){
  const dom=await documentAt(route);
  try{assert.equal(dom.window.document.documentElement.lang,lang,route);verify(dom.window.document);}
  finally{dom.window.close();}
 }
 for(const facet of resourceFacets){
  for(const value of new Set(items.map(row=>resourceKey(row[facet])).filter(Boolean))){
   assert.ok(resourceLabel(facet,value,lang));
  }
 }
}
console.log('TR/EN/DE locale shell, source directory, COP31 and article archive checks passed');
