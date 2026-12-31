import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createAcademyAnalytics} from '../academy-analytics.js';
const catalog=JSON.parse(fs.readFileSync(new URL('../academy-catalog.json',import.meta.url)));
assert.equal(catalog.tests.length,80);assert.equal(catalog.questions.length,500);
assert.equal(new Set(catalog.questions.map(q=>q.id)).size,500);
assert.equal(catalog.tests.filter(t=>t.pool==='main').length,20);
assert.equal(catalog.tests.filter(t=>t.pool==='mini').length,40);assert.equal(catalog.tests.filter(t=>t.pool==='video').length,20);
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'academy-test-'));
let now=Date.parse('2026-12-31T07:00:00Z');const make=()=>createAcademyAnalytics({directory:dir,catalog,now:()=>now});
let a=make(),id=0;
const event=(type,extra={})=>a.collect({type,consent:true,visitorId:'browser-test-001',eventId:'synthetic-event-'+(++id),lang:'tr',...extra});
const attempt=(test,lang,phase,all=true,answers=true)=>{let t=catalog.tests.find(t=>t.id===test),base={kind:t.pool,testId:t.id,total:t.count,attempt:'synthetic-attempt-'+(++id),group:'ankara-test',phase,lang};assert.equal(event('start',base).status,204);assert.equal(event('start',base).duplicate,true);
 if(answers)for(let q of catalog.questions.filter(q=>q.group===t.id).slice(0,all?undefined:2)){let correct=q.correct[lang];assert.equal(event('answer',{...base,questionId:q.id,position:+q.id.split(':').at(-1),option:phase==='pre'?(correct+1)%4:correct}).status,204);}
 assert.equal(event('complete',base).status,204);return base;};
try{
 assert.equal(a.report().metrics.visitors,0);assert.equal(a.report().tests.length,80);assert.equal(a.report().questions.length,500);
 assert.equal(event('visit',{consent:false}).status,400);assert.equal(event('visit',{visitorId:['browser-test-001']}).status,400);
 assert.equal(event('visit').status,204);attempt('green','tr','pre');now+=1000;attempt('green','tr','post');
 for(const [test,lang] of [['m-green','en'],['v-videoBees','de']])attempt(test,lang,'');
 attempt('water','tr','',false);
 assert.equal(event('resource',{resourceId:'green'}).status,204);assert.equal(event('video_open',{resourceId:'videoBees'}).status,204);
 assert.equal(event('certificate_print',{name:'must-not-be-stored'}).status,204);
 assert.equal(event('resource',{resourceId:'not-real'}).status,400);
 assert.equal(event('answer',{kind:'main',testId:'green',attempt:'invalid-test-001',total:10,questionId:'water:0',position:0,option:0}).status,400);
 let r=a.report();assert.equal(r.metrics.started,5);assert.equal(r.metrics.completed,5);assert.equal(r.metrics.answers,32);assert.equal(r.metrics.scored,4);assert.equal(r.metrics.success,75);assert.equal(r.metrics.resourceClicks,1);assert.equal(r.metrics.videoOpens,1);assert.equal(r.metrics.printRequests,1);assert.equal(r.groups[0].pairCount,1);assert.equal(r.groups[0].gain,100);
 assert.equal(a.report({lang:'en',pool:'mini'}).metrics.completed,1);assert.equal(a.report({lang:'de',pool:'video'}).metrics.success,100);
 assert.equal(a.report({group:'ankara-test'}).metrics.completed,5);assert.equal(a.report({range:'custom',from:'2000-01-01',to:'2026-12-31'}),null);
 assert.equal(a.report({range:'custom',from:'2026-12-31',to:'2026-12-31'}).metrics.started,5);
 const raw=fs.readFileSync(path.join(dir,'academy-analytics-v1.ndjson'),'utf8');assert(!raw.includes('browser-test-001'));assert(!raw.includes('must-not-be-stored'));assert(!raw.includes('visitorId'));
 a=make();assert.equal(a.report().metrics.completed,5);assert.equal(a.report().groups[0].gain,100);console.log('PASS: 80 tests, 500 multilingual question IDs; consent, invalid payload rejection, persistence, option scoring, dedup, TR/EN/DE, cohort, sources and partial sample handling');
}finally{fs.rmSync(dir,{recursive:true,force:true});}
