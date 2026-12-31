import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createAcademyAnalytics} from '../academy-analytics.js';
const current=JSON.parse(fs.readFileSync(new URL('../academy-catalog.json',import.meta.url)));
const prior=JSON.parse(fs.readFileSync(new URL('../academy-catalog-v8.json',import.meta.url)));
assert.equal(current.version,'v9');assert.equal(prior.version,'v8');
assert.deepEqual(current.tests,prior.tests);assert.deepEqual(current.questions.map(q=>q.id),prior.questions.map(q=>q.id));
const rate=(lang,measure,extreme)=>current.questions.reduce((a,q)=>{
 const lengths=q.choices[lang].map(measure),v=extreme(...lengths);
 return a+(lengths[q.correct[lang]]===v?1/lengths.filter(n=>n===v).length:0);
},0)/500;
for(const lang of ['tr','en','de']){
 for(const q of current.questions){assert.equal(new Set(q.choices[lang].map(s=>s.trim().toLowerCase())).size,4);assert.ok(q.choices[lang].every(Boolean));assert.ok(q.choices[lang][q.correct[lang]]);}
 for(const measure of [s=>s.length,s=>s.trim().split(/\s+/).length])for(const extreme of [Math.max,Math.min]){
  const value=rate(lang,measure,extreme);assert.ok(value<=.33,`${lang} shortcut rate ${value}`);}
}
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'academy-v9-'));
const now=()=>Date.parse('2026-12-31T09:00:00Z');
try{
 let k=0;const base={lang:'tr',consent:true,visitorId:'synthetic-only-v9-visitor',kind:'main',testId:'green',total:10,attempt:'synthetic-only-attempt'};
 const event=(a,type,more={})=>a.collect({...base,type,eventId:'v9-regression-'+String(++k).padStart(5,'0'),...more});
 // Existing stored V8 events keep their former option positions and correctness.
 const old=createAcademyAnalytics({directory:dir,catalog:prior,now});
 assert.equal(event(old,'start').status,204);
 assert.equal(event(old,'answer',{questionId:'green:0',position:0,option:prior.questions[0].correct.tr}).status,204);
 const a=createAcademyAnalytics({directory:dir,catalog:current,legacyCatalog:prior,now});
 assert.equal(event(a,'start',{bankVersion:'v9'}).status,204);
 assert.equal(event(a,'answer',{bankVersion:'v9',questionId:'green:0',position:0,option:current.questions[0].correct.tr}).status,204);
 assert.equal(event(a,'answer',{bankVersion:'unknown',questionId:'green:1',position:1,option:0}).status,400);
 const v8=a.report({range:'all',lang:'tr',bankVersion:'v8'}),v9=a.report({range:'all',lang:'tr',bankVersion:'v9'});
 for(const [r,c] of [[v8,prior],[v9,current]]){
  assert.equal(r.metrics.answers,1);assert.equal(r.metrics.correct,1);
  const row=r.questions.find(x=>x.id==='green:0');assert.deepEqual(row.choices,c.questions[0].choices.tr);
  assert.equal(row.options.tr[c.questions[0].correct.tr],1);assert.equal(row.answers,1);
 }
 assert.equal(v8.bankVersion,'v8');assert.equal(v9.bankVersion,'v9');
 assert.equal(a.report({bankVersion:'unknown'}),null);
 console.log('PASS: all three banks, length strategies, exact question IDs, and separate V8/V9 analytics');
}finally{fs.rmSync(dir,{recursive:true,force:true});}
