import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {reportingBounds,calendarKey,DAY} from './analytics-period.js';

const ranges=new Set(['24h','7d','30d','90d','1y','all','custom']);
const langs=new Set(['tr','en','de']);
const kinds=new Set(['main','mini','video','practice','weekly','mixed','education','shared','visual']);
const keyRx=/^[a-z0-9_-]{1,80}$/i, groupRx=/^[a-z0-9][a-z0-9-]{1,39}$/;
const tokenRx=/^[a-zA-Z0-9_-]{12,80}$/;
const pct=(n,d)=>d?Math.round(n/d*1000)/10:null;
const safeGroup=x=>typeof x==='string'&&x!=='all'&&groupRx.test(x)?x:'';
const add=(m,k,fn)=>{if(!m.has(k))m.set(k,fn());return m.get(k);};
const MAX=150000, RETENTION=730*DAY;

export function createAcademyAnalytics({directory,catalog,legacyCatalog=null,now=()=>Date.now(),maxEvents=MAX}){
 const tests=new Map(catalog.tests.map(t=>[t.id,t])), questions=new Map(catalog.questions.map(q=>[q.id,q])), resources=new Map(catalog.resources.map(r=>[r.id,r]));
 const versions=new Map([[catalog.version||'v8',questions]]); if(legacyCatalog)versions.set(legacyCatalog.version||'v8',new Map(legacyCatalog.questions.map(q=>[q.id,q])));
 const currentVersion=catalog.version||'v8',legacyVersion=legacyCatalog?.version||currentVersion;
 const eventVersion=e=>e.bankVersion||legacyVersion;
 const file=path.join(directory,'academy-analytics-v1.ndjson');
 let events=[], keys=new Set(), firstRecorded=null, degraded=false, lastPrune=0; const limits=new Map(); let globalRate={bucket:0,n:0};
 function dedup(e){return ['start','answer','complete'].includes(e.type)?[e.visitor,eventVersion(e),e.attempt,e.type,e.type==='answer'?e.position:''].join('|'):e.visitor+'|'+e.eventId;}
 function rebuild(){keys=new Set(events.map(dedup));firstRecorded=events.length?Math.min(...events.slice(0,1).map(e=>e.ts)):null;}
 function compact(force=false){
  const t=now(); if(!force&&t-lastPrune<60000&&events.length<=maxEvents)return;
  lastPrune=t; const selected=events.filter(e=>e.ts>=t-RETENTION).slice(-maxEvents);
  if(selected.length===events.length)return;
  const temp=file+'.tmp';fs.writeFileSync(temp,selected.map(e=>JSON.stringify(e)+'\n').join(''),{mode:0o600});fs.renameSync(temp,file);events=selected;rebuild();
 }
 try{
  fs.mkdirSync(directory,{recursive:true});
  if(fs.existsSync(file)){const lines=fs.readFileSync(file,'utf8').split('\n');for(const line of lines){if(!line)continue;try{const e=JSON.parse(line);if(typeof e.ts==='number'&&e.visitor&&e.type&&e.eventId)events.push(e);}catch{degraded=true;}}}
  events.sort((a,b)=>a.ts-b.ts);rebuild();compact(true);
 }catch(e){degraded=true;console.warn('Academy analytics store unavailable:',e.message);}
 function normalize(b){
  if(!b||b.consent!==true||typeof b.visitorId!=='string'||typeof b.eventId!=='string'||!tokenRx.test(b.visitorId)||!tokenRx.test(b.eventId)||!langs.has(b.lang))return null;
  const e={type:b.type,ts:now(),visitor:crypto.createHash('sha256').update('academy-v1:'+b.visitorId).digest('hex').slice(0,32),eventId:b.eventId,lang:b.lang,group:safeGroup(b.group),phase:['pre','post'].includes(b.phase)?b.phase:'',device:['mobile','desktop'].includes(b.device)?b.device:'unknown'};
  e.bankVersion=b.bankVersion||legacyVersion; if(!versions.has(e.bankVersion))return null;
  if(!e.group)e.phase='';
  if(e.type==='visit'||e.type==='certificate_print')return e;
  if(e.type==='resource'||e.type==='video_open'){
    const r=resources.get(b.resourceId);if(!r||(e.type==='video_open'&&r.type!=='video'))return null;return {...e,resourceId:r.id};
  }
  if(!['start','answer','complete'].includes(e.type)||!kinds.has(b.kind)||typeof b.attempt!=='string'||!tokenRx.test(b.attempt)||!Number.isInteger(b.total)||b.total<1||b.total>20)return null;
  const fixed=['main','mini','video'].includes(b.kind),t=tests.get(b.testId);
  if(fixed&&(!t||t.pool!==b.kind||t.count!==b.total))return null;
  if(!fixed&&b.testId!==b.kind&&(!t||b.kind!=='practice'))return null;
  Object.assign(e,{kind:b.kind,testId:fixed||b.kind==='practice'&&t?b.testId:b.kind,attempt:b.attempt,total:b.total});
  if(e.type==='answer'){
    const q=versions.get(e.bankVersion).get(b.questionId);
    if(!q||!Number.isInteger(b.position)||b.position<0||b.position>=b.total||!Number.isInteger(b.option)||b.option<0||b.option>3||fixed&&q.group!==t.id||b.kind==='practice'&&t&&q.group!==t.id)return null;
    if(fixed&&q.id!==t.id+':'+b.position)return null;
    return {...e,questionId:q.id,position:b.position,option:b.option,correct:b.option===q.correct[e.lang]};
  }
  return e;
 }
 function collect(b){
  const e=normalize(b);if(!e)return {status:400};
  const k=dedup(e);if(keys.has(k))return{status:204,duplicate:true};
  const t=now(),bucket=Math.floor(t/60000);
  if(limits.size>5000)for(const [v,x] of limits)if(x.bucket!==bucket)limits.delete(v);
  if(globalRate.bucket!==bucket)globalRate={bucket,n:0};if(globalRate.n>=5000)return{status:429};globalRate.n++;
  const old=limits.get(e.visitor),rate=old?.bucket===bucket?old:{bucket,n:0};
  if(rate.n>=240||limits.size>=10000&&!limits.has(e.visitor))return{status:429};
  rate.n++;limits.set(e.visitor,rate);
  try{fs.mkdirSync(directory,{recursive:true});fs.appendFileSync(file,JSON.stringify(e)+'\n',{mode:0o600});events.push(e);keys.add(k);firstRecorded??=e.ts;compact();}
  catch(err){degraded=true;console.warn('Academy event could not be stored:',err.message);return{status:503};}
  return {status:204};
 }
 function report({range='30d',from='',to='',lang='all',pool='all',group='all',bankVersion=currentVersion}={}){
  if(!versions.has(bankVersion))return null; const selectedQuestions=versions.get(bankVersion);
  if(!ranges.has(range)||!['all',...langs].includes(lang)||!['all',...kinds].includes(pool)||group!=='all'&&(typeof group!=='string'||!groupRx.test(group)))return null;
  const bounds=reportingBounds(range,from,to,now(),{firstRecorded});if(!bounds)return null;
  const {start,end}=bounds,inRange=e=>e.ts>=start&&e.ts<=end;
  const langGroup=e=>eventVersion(e)===bankVersion&&(lang==='all'||e.lang===lang)&&(group==='all'||e.group===group);
  const quizFilter=e=>langGroup(e)&&(pool==='all'||e.kind===pool);
  const windowEvents=events.filter(e=>inRange(e)&&langGroup(e));
  const attempts=new Map(), qStats=new Map(), resourceStats=new Map(), visitors=new Set(), participants=new Set(), visits=new Set(), daily=new Map();
  const byDay=e=>add(daily,calendarKey(e.ts),()=>({date:calendarKey(e.ts),visitors:new Set(),started:0,completed:0,answered:0}));
  const byTest=new Map(), byGroup=new Map(), byLang=new Map(), pairs=new Map();
  const blank=()=>({started:0,completed:0,answers:0,correct:0,scored:0,scoreSum:0,cohortCompleted:0});
  const summary=blank();let pageViews=0,printRequests=0,resourceClicks=0,videoOpens=0;
  for(const e of events){
   if(e.ts>end||!quizFilter(e)||!['start','answer','complete'].includes(e.type))continue;
   const a=add(attempts,e.visitor+'|'+e.attempt,()=>({visitor:e.visitor,kind:e.kind,testId:e.testId,total:e.total,lang:e.lang,group:e.group,phase:e.phase,start:null,complete:null,answers:new Map()}));
   if(a.kind!==e.kind||a.testId!==e.testId||a.total!==e.total||a.lang!==e.lang||a.group!==e.group||a.phase!==e.phase)continue;
   if(e.type==='start')a.start??=e;else if(e.type==='complete')a.complete??=e;else if(!a.answers.has(e.position))a.answers.set(e.position,e);
  }
  for(const e of windowEvents){
   if(pool==='all'||(e.kind===pool&&['start','answer','complete'].includes(e.type))){visitors.add(e.visitor);byDay(e).visitors.add(e.visitor);}
   if(e.type==='visit'&&pool==='all'){pageViews++;visits.add(e.visitor);}
   if(e.type==='certificate_print'&&pool==='all')printRequests++;
   if(['resource','video_open'].includes(e.type)&&pool==='all'){
    const r=resources.get(e.resourceId);if(!r)continue;
    const row=add(resourceStats,r.id,()=>({...r,clicks:0,opens:0}));
    if(e.type==='resource'){resourceClicks++;row.clicks++;}
    else{videoOpens++;row.opens++;}
   }
  }
  for(const a of attempts.values()){
   const active=(a.start&&inRange(a.start))||(a.complete&&inRange(a.complete))||[...a.answers.values()].some(inRange);if(!active)continue;participants.add(a.visitor);
   const t=tests.get(a.testId),row=add(byTest,a.kind+'|'+a.testId,()=>({id:a.testId,title:t?.title||({weekly:'Haftanın testi',mixed:'Karma test',education:'Eğitim modu',shared:'QR / paylaşılan set',visual:'Görsel dedektif',practice:'Tekrar'})[a.kind]||a.kind,kind:a.kind,...blank(),dropoffs:Array(t?.count||20).fill(0)}));
   const language=add(byLang,a.lang,()=>({lang:a.lang,...blank()}));
   const g=add(byGroup,a.group||'',()=>({code:a.group||'',visitors:new Set(),...blank(),pre:0,post:0,pairCount:0,preSum:0,postSum:0}));
   const all=[summary,row,language,g];g.visitors.add(a.visitor);
   if(a.start&&inRange(a.start)){all.forEach(x=>x.started++);byDay(a.start).started++;if(a.complete){all.forEach(x=>x.cohortCompleted++);}else{const next=Math.min(row.dropoffs.length-1,a.answers.size);row.dropoffs[next]++;}}
   const answerEvents=[...a.answers.values()];
   for(const e of answerEvents){if(!inRange(e))continue;all.forEach(x=>{x.answers++;if(e.correct)x.correct++;});byDay(e).answered++;
     const q=selectedQuestions.get(e.questionId);if(!q)continue;const qr=add(qStats,q.id,()=>({id:q.id,group:q.group,topic:q.topic,text:q.text,answers:0,correct:0,options:{tr:[0,0,0,0],en:[0,0,0,0],de:[0,0,0,0]}}));qr.answers++;if(e.correct)qr.correct++;qr.options[e.lang][e.option]++;
   }
   if(a.complete&&inRange(a.complete)){
    all.forEach(x=>x.completed++);byDay(a.complete).completed++;
    if(a.group&&a.phase)g[a.phase]++;
    // A score is reported only when all answers of a completed attempt were observed after consent.
    if(answerEvents.length===a.total&&new Set(answerEvents.map(e=>e.questionId)).size===a.total){
     const score=answerEvents.filter(e=>e.correct).length/a.total*100;
     all.forEach(x=>{x.scored++;x.scoreSum+=score;});
     if(a.group&&a.phase&&['main','mini','video'].includes(a.kind)){
      const p=add(pairs,[a.group,a.visitor,a.testId,a.lang].join('|'),()=>({group:a.group,pre:null,post:null}));
      if(!p[a.phase]||a.complete.ts>p[a.phase].ts)p[a.phase]={score,ts:a.complete.ts};
     }
    }
   }
  }
  for(const p of pairs.values())if(p.pre&&p.post&&p.post.ts>=p.pre.ts){const g=byGroup.get(p.group);g.pairCount++;g.preSum+=p.pre.score;g.postSum+=p.post.score;}
  const metrics=x=>({...x,success:pct(x.scoreSum,x.scored*100),completionRate:pct(x.cohortCompleted,x.started),answerAccuracy:pct(x.correct,x.answers)});
  // Return every fixed test and every question, including unmeasured rows.
  if(pool==='all'||['main','mini','video'].includes(pool))for(const t of tests.values())if(pool==='all'||t.pool===pool)add(byTest,t.pool+'|'+t.id,()=>({id:t.id,title:t.title,kind:t.pool,...blank(),dropoffs:Array(t.count).fill(0)}));
  for(const q of selectedQuestions.values()){const t=tests.get(q.group);if(pool==='all'||t?.pool===pool)add(qStats,q.id,()=>({id:q.id,group:q.group,topic:q.topic,text:q.text,answers:0,correct:0,options:{tr:[0,0,0,0],en:[0,0,0,0],de:[0,0,0,0]}}));}
  const questionRows=[...qStats.values()].map(q=>({...q,accuracy:pct(q.correct,q.answers),choices:lang==='all'?null:selectedQuestions.get(q.id).choices[lang]})).sort((a,b)=>b.answers-a.answers||a.id.localeCompare(b.id));
  return {version:'academy-v1',bankVersion,range,start:new Date(start).toISOString(),end:new Date(end).toISOString(),firstRecorded:firstRecorded?new Date(firstRecorded).toISOString():null,degraded,totalStored:events.length,catalog:{tests:catalog.tests.length,questions:catalog.questions.length,resources:catalog.resources.length,topics:tests.size-catalog.tests.filter(t=>t.pool!=='main').length},metrics:{...metrics(summary),visitors:visitors.size,participants:participants.size,pageViews,printRequests,resourceClicks,videoOpens},daily:[...daily.values()].sort((a,b)=>a.date.localeCompare(b.date)).map(d=>({...d,visitors:d.visitors.size})),tests:[...byTest.values()].map(metrics).sort((a,b)=>b.started-a.started||b.completed-a.completed||a.title.localeCompare(b.title,'tr')),questions:questionRows,resources:[...resourceStats.values()].sort((a,b)=>b.clicks+b.opens-a.clicks-a.opens),languages:[...byLang.values()].map(metrics),groups:[...byGroup.values()].filter(g=>g.code).map(g=>({...metrics(g),visitors:g.visitors.size,preAverage:g.pairCount?Math.round(g.preSum/g.pairCount*10)/10:null,postAverage:g.pairCount?Math.round(g.postSum/g.pairCount*10)/10:null,gain:g.pairCount?Math.round((g.postSum-g.preSum)/g.pairCount*10)/10:null})),availableGroups:[...new Set(events.filter(e=>eventVersion(e)===bankVersion).map(e=>e.group).filter(Boolean))].sort().slice(0,500)};
 }
 return {collect,report};
}
