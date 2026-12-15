import {JSDOM,VirtualConsole} from 'jsdom';
import fs from 'fs';import path from 'path';
const root=path.resolve('public');
const files=['index.html','proje.html','egitimler.html','uluslararasi.html','veritabani.html','ciktilar.html','cop31.html'];
const capture=`<script id="ssr-capture">window.__ssrOriginal=new Map();{const w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);let n;while(n=w.nextNode())if(!n.parentElement.closest('script,style'))window.__ssrOriginal.set(n,n.nodeValue);}</script>`;
const attrNames=['placeholder','aria-label','alt','title'];
const captureHomeAttrs=`<script>window.__ssrHomeAttrs=new Map();document.querySelectorAll('[placeholder],[aria-label],[alt],[title]').forEach(el=>window.__ssrHomeAttrs.set(el,Object.fromEntries(${JSON.stringify(attrNames)}.filter(a=>el.hasAttribute(a)).map(a=>[a,el.getAttribute(a)]))));document.currentScript.remove();</script>`;
const boot=`<script id="ssr-restore">window.__enetcomOriginalText=new WeakMap();document.querySelectorAll('[data-ssr-text]').forEach(el=>{JSON.parse(el.getAttribute('data-ssr-text')).forEach(([i,t])=>{const n=el.childNodes[i];if(n&&n.nodeType===3)window.__enetcomOriginalText.set(n,t)});el.removeAttribute('data-ssr-text')});window.__enetcomOriginalAttrs=new WeakMap();document.querySelectorAll('[data-ssr-home-attrs]').forEach(el=>{window.__enetcomOriginalAttrs.set(el,JSON.parse(el.getAttribute('data-ssr-home-attrs')));el.removeAttribute('data-ssr-home-attrs')});</script>`;
for(const file of files){
 const source=fs.readFileSync(path.join(root,file),'utf8');
 for(const lang of ['en','de']){
  const bodyStart=source.indexOf('<body');const pos=source.indexOf('<script',bodyStart);
  const input=source.slice(0,pos)+capture+(file==='index.html'?captureHomeAttrs:'')+source.slice(pos);
  const errors=[];const vc=new VirtualConsole();vc.on('jsdomError',e=>errors.push(e.message));
  const dom=new JSDOM(input,{url:'https://enetcomproject.com/'+(file==='index.html'?'':file)+'?lang='+lang,runScripts:'dangerously',pretendToBeVisual:true,virtualConsole:vc,beforeParse(w){
   w.localStorage.setItem('enetcom_lang',lang);
   w.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){}});
   w.IntersectionObserver=class{observe(){}unobserve(){}disconnect(){}};
   w.scrollTo=()=>{};w.setInterval=()=>0;
   w.requestIdleCallback=cb=>w.setTimeout(()=>cb({timeRemaining:()=>50}),0);
   w.fetch=async u=>{const p=path.join(root,String(u).split('?')[0].replace(/^\//,''));let data=fs.existsSync(p)&&fs.statSync(p).isFile()?fs.readFileSync(p,'utf8'):'[]';return {ok:true,status:200,text:async()=>data,json:async()=>JSON.parse(data)}};
  }});
  await new Promise(resolve=>dom.window.addEventListener('load',()=>setTimeout(resolve,80),{once:true}));
  const d=dom.window.document;
  if(file==='cop31.html'){
   // The COP widgets construct their own DOM; only persist fixed text and shell
   // attributes, not interactive nodes which would otherwise be duplicated.
   const staticDom=new JSDOM(source), initial=staticDom.window.document;
   initial.documentElement.lang=lang;
   for(const el of initial.querySelectorAll('[data-i],[data-x]')){
    const attr=el.hasAttribute('data-i')?'data-i':'data-x';
    const node=d.querySelector('['+attr+'="'+el.getAttribute(attr)+'"]');
    if(node)el.innerHTML=node.innerHTML;
   }
   for(const sel of ['.skip','.impact-card small','.impact-card strong','.impact-bar:first-child label span:last-child','.sources .source:last-child b','.top nav','.lang','#storyControls','#dayGrid','#playOfficial']){
    const a=initial.querySelector(sel), b=d.querySelector(sel);
    if(!a||!b)continue;
    if(a.hasAttribute('aria-label'))a.setAttribute('aria-label',b.getAttribute('aria-label')||a.getAttribute('aria-label'));
    else a.textContent=b.textContent;
   }
   for(const a of initial.querySelectorAll('a[href^="/"]:not([href^="//"])')){
    const u=new URL(a.getAttribute('href'),'https://enetcomproject.com');u.searchParams.set('lang',lang);
    a.setAttribute('href',u.pathname+u.search+u.hash);
   }
   const out=path.resolve('.cache','localized',lang);
   fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,file),staticDom.serialize());
   staticDom.window.close();dom.window.close();continue;
  }
  for(const [n,t] of dom.window.__ssrOriginal){if(!n.parentElement||!n.isConnected||n.nodeValue===t)continue;const el=n.parentElement;let arr=JSON.parse(el.getAttribute('data-ssr-text')||'[]');arr.push([Array.from(el.childNodes).indexOf(n),t]);el.setAttribute('data-ssr-text',JSON.stringify(arr));}
  for(const [el,original] of dom.window.__ssrHomeAttrs||[]){
   if(el.isConnected&&Object.entries(original).some(([a,v])=>el.getAttribute(a)!==v))el.setAttribute('data-ssr-home-attrs',JSON.stringify(original));
  }
  d.getElementById('ssr-capture')?.remove();
  // Transient UI state is never serialized. Data and the original client scripts remain intact.
  d.documentElement.lang=lang;
  let html=dom.serialize();const start=html.indexOf('<script',html.indexOf('<body'));html=html.slice(0,start)+boot+html.slice(start);
  const out=path.resolve('.cache','localized',lang);fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,file),html);
  console.log(file,lang,'H1:',d.querySelector('h1')?.textContent.trim(),'errors:',errors.length);
  if(errors.length)console.log(errors.slice(0,3));dom.window.close();
 }
}

const media={};function scan(dir){for(const entry of fs.readdirSync(dir,{withFileTypes:true})){if(entry.name.startsWith('.')||entry.name==='localized'||entry.name==='qa')continue;const p=path.join(dir,entry.name);if(entry.isDirectory())scan(p);else if(/\.(jpe?g|png|webp|avif|pdf)$/i.test(entry.name)){const folder=path.relative(root,dir).split(path.sep).join('/');(media[folder] ||= []).push({name:entry.name,type:'file'});}}}scan(root);fs.writeFileSync(path.join(root,'gallery-manifest.json'),JSON.stringify(media));
