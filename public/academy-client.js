// First-party academy telemetry: only user interactions after separate analytics consent.
// It deliberately does not upload existing local progress, names or free-form input.
(() => {
 'use strict';
 if(window.__academyTelemetry)return;window.__academyTelemetry=true;
 const api=()=>window.enetcomAnalytics;
 const validGroup=/^[a-z0-9][a-z0-9-]{1,39}$/;
 const code=()=>{const q=new URL(location.href).searchParams;let g=q.get('academy_group')||'',p=q.get('academy_phase')||'';return validGroup.test(g)?{group:g,phase:['pre','post'].includes(p)?p:''}:{group:'',phase:''};};
 const newId=()=>crypto.randomUUID?.()||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2)+'-'+Math.random().toString(36).slice(2);
 const fixedKind=id=>id.startsWith('m-')?'mini':id.startsWith('v-')?'video':'main';
 const standard=q=>q&&standardQuestion500(q.id);
 function emit(type,details={}){return api()?.academy?.({type,bankVersion:document.documentElement.dataset.academyBank||"v8",...code(),...details});}
 function info(s,kind,testId,total,language){
  if(!s||!api()?.academyEnabled?.())return null;
  const c=code(),scope=[c.group,c.phase,language,kind,testId].join('|');
  if(!s._academyAttempt||s._academyScope!==scope){s._academyAttempt=newId();s._academyScope=scope;}
  return {attempt:s._academyAttempt,kind,testId,total,language,...c};
 }
 function started(s,kind,testId,total,lang){
  const details=info(s,kind,testId,total,lang);if(details)emit('start',details);return details;
 }
 function answer(s,kind,testId,total,lang,qid,position,choice,qOptions){
  const d=started(s,kind,testId,total,lang);if(!d||!standardQuestion500(qid))return;
  const index=qOptions.indexOf(choice);if(index>=0&&index<4)emit('answer',{...d,questionId:qid,position,option:index});
 }
 function complete(s,kind,testId,total,lang){const d=started(s,kind,testId,total,lang);if(d)emit('complete',d);}
 const mainInfo=()=>({s:session,kind:session.kind==='practice'?'practice':'main',id:current.id,total:session.ids.length});
 const supplementalKind=s=>s.mode==='mini'?'mini':s.mode==='video'?'video':s.mode==='weekly'?'weekly':s.mode==='shared'?'shared':'education';
 const supplementalId=(s,k)=>['mini','video'].includes(k)?s.key.split(':').slice(1).join(':'):k;
 // Start/resume via the existing functions, without modifying quiz content or progress semantics.
 const oldBegin=begin;begin=function(...args){const r=oldBegin.apply(this,args);if(session&&!session.finished){let x=mainInfo();started(x.s,x.kind,x.id,x.total,'tr');if(x.s._academyAttempt)persistDraft();}return r;};
 const oldStart=startQuiz6;startQuiz6=function(...args){const r=oldStart.apply(this,args);if(sess6&&!sess6.finished&&view6==='question'){let k=supplementalKind(sess6);started(sess6,k,supplementalId(sess6,k),sess6.items.length,'tr');if(sess6._academyAttempt)persist6();}return r;};
 const oldChallenge=openChallenge;openChallenge=function(...args){const r=oldChallenge.apply(this,args);if(chSession&&!chSession.finished&&chView==='question'){started(chSession,chSession.mode,chSession.mode,chSession.items.length,'tr');if(chSession._academyAttempt)chPersist();}return r;};
 const oldIntlSave=intlSaveDraft;intlSaveDraft=function(){oldIntlSave();let s=intlSession7;if(s&&!s.practice&&s._academyAttempt){let d=intlRecord(s.lang,s.id).draft;if(d)intlUpdate(s.lang,s.id,{draft:{...d,_academyAttempt:s._academyAttempt,_academyScope:s._academyScope}});}};
 const oldIntl=startIntl7;startIntl7=function(...args){const before=intlSession7,r=oldIntl.apply(this,args);let s=intlSession7;if(s&&s!==before&&document.getElementById('intlNext7')){started(s,s.practice?'practice':fixedKind(s.id),s.id,s.items.length,s.lang);intlSaveDraft();}return r;};
 // Exact content IDs: do not transmit clicked URL, query string, text or learner answers.
 const anchors=new Map(),videos=new Map();
 const normalizeUrl=value=>{try{let u=new URL(value,location.origin);if(/^(?:www\.)?youtube\.com$/.test(u.hostname)&&u.pathname==='/watch')return 'yt:'+u.searchParams.get('v');if(u.hostname==='youtu.be')return 'yt:'+u.pathname.slice(1);if(['enetcomproject.com','www.enetcomproject.com'].includes(u.hostname))return 'site:'+u.pathname.replace(/\/$/,'');}catch{}return '';};
 for(const [id,r] of Object.entries(RES)){let k=normalizeUrl(r.url);if(k)anchors.set(k,id);if(k.startsWith('yt:'))videos.set(k.slice(3),id);}
 for(const l of ['en','de'])for(const qs of Object.values(intlBank7[l]))for(const q of qs)for(const r of q.sources){if(RES[r.id]){let k=normalizeUrl(r.url);if(k)anchors.set(k,r.id);}}
 document.addEventListener('click',event=>{
  if(!event.isTrusted||!api()?.academyEnabled?.())return;
  let b=event.target.closest?.('button,a');if(!b||b.disabled)return;
  try{
   if(b.matches('[data-answer]')&&session&&!session.finished&&session.answers[session.pos]===undefined){let x=mainInfo(),q=current.qs[session.ids[session.pos]];answer(x.s,x.kind,x.id,x.total,'tr',x.id+':'+session.ids[session.pos],session.pos,options[Number(b.dataset.answer)],q.options);return;}
   if(b.id==='next'&&session&&!session.finished&&session.pos===session.ids.length-1&&session.answers[session.pos]!==undefined){let x=mainInfo();complete(x.s,x.kind,x.id,x.total,'tr');return;}
   if(b.matches('[data-a6-answer]')&&sess6&&!sess6.finished&&sess6.answers[sess6.pos]===undefined){let s=sess6,k=supplementalKind(s),q=s.items[s.pos],base=standard(q);if(base)answer(s,k,supplementalId(s,k),s.items.length,'tr',q.id,s.pos,opts6[Number(b.dataset.a6Answer)],base.options);return;}
   if(b.id==='activityNext'&&sess6&&!sess6.finished&&sess6.pos===sess6.items.length-1&&sess6.answers[sess6.pos]!==undefined){let s=sess6,k=supplementalKind(s);complete(s,k,supplementalId(s,k),s.items.length,'tr');return;}
   if(b.matches('[data-ch-answer]')&&chSession&&!chSession.finished&&chSession.answers[chSession.pos]===undefined){let s=chSession,item=s.items[s.pos],qid=item.bankId||(item.scenario?'':item.test+':'+item.q),base=standardQuestion500(qid);if(base)answer(s,s.mode,s.mode,s.items.length,'tr',qid,s.pos,chOptions[Number(b.dataset.chAnswer)],base.options);return;}
   if(b.id==='challengeNext'&&chSession&&!chSession.finished&&chSession.pos===chSession.items.length-1&&chSession.answers[chSession.pos]!==undefined){let s=chSession;complete(s,s.mode,s.mode,s.items.length,'tr');return;}
   if(b.matches('[data-i7]')&&intlSession7&&intlSession7.picked===null){let s=intlSession7,q=s.items[s.pos];answer(s,s.practice?'practice':fixedKind(s.id),s.id,s.items.length,s.lang,q.id,s.pos,s.opts[Number(b.dataset.i7)],q.options);return;}
   if(b.id==='intlNext7'&&intlSession7&&intlSession7.pos===intlSession7.items.length-1&&intlSession7.picked!==null){let s=intlSession7;complete(s,s.practice?'practice':fixedKind(s.id),s.id,s.items.length,s.lang);return;}
   if(b.id==='certPrint'&&canCertify()){emit('certificate_print');return;}
   if(b.dataset.playerId&&videos.has(b.dataset.playerId)){emit('video_open',{resourceId:videos.get(b.dataset.playerId)});return;}
   if(b.tagName==='A'){let id=anchors.get(normalizeUrl(b.href));if(id)emit('resource',{resourceId:id});}
  }catch(e){console.debug('Akademi analitiği: etkileşim ölçülemedi.');}
 },true);
})();
