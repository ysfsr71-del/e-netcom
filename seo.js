import {resourceFacets,resourceLabel} from './public/resource-labels.mjs';
import fs from 'fs';
import {readEducationSummary} from './education-summary.js';
import { injectEducationArchive } from './education-archive-ssr.js';
import {parseDate} from './public/education-archive.js';
import path from 'path';
import {galleryMedia, galleryUrl, sitemapGalleryCities} from './gallery-seo.js';
const origin='https://enetcomproject.com';
const analyticsScripts='<script src="/analytics.js" defer></script><script src="/consent.js" defer></script>';
const attachAnalytics=html=>html.replace(/<\/head>/i,analyticsScripts+'</head>');
const pages=['/','/proje.html','/egitimler.html','/uluslararasi.html','/veritabani.html','/ciktilar.html','/gallery.html','/cop31.html'];
const titles={
 '/':['e-NetCoM | Doğanın Enerjileri Bizimle','e-NetCoM | Environmental Communication and Youth Leadership','e-NetCoM | Umweltkommunikation und Jugendführung'],
 '/proje.html':['e-NetCoM Projesi | Çevresel İletişim ve Genç Liderlik','e-NetCoM Project | Environmental Communication and Youth Leadership','e-NetCoM Projekt | Umweltkommunikation und Jugendführung'],
 '/egitimler.html':['e-NetCoM Eğitimleri | Yüz Yüze ve Çevrimiçi Eğitimler','e-NetCoM Training | In-Person and Online Sustainability Education','e-NetCoM Schulungen | Präsenz- und Online-Bildung'],
 '/uluslararasi.html':['e-NetCoM Uluslararası Faaliyetler','e-NetCoM International Activities','e-NetCoM Internationale Aktivitäten'],
 '/veritabani.html':['e-NetCoM e-Merkez | Çevre ve Sürdürülebilirlik Kaynakları','e-NetCoM e-Centre | Environment and Sustainability Resources','e-NetCoM e-Zentrum | Umwelt und Nachhaltigkeit'],
 '/ciktilar.html':['e-NetCoM Proje Çıktıları | İçerik, Materyal ve Kaynak Merkezi','e-NetCoM Project Outputs | Content, Materials and Resources','e-NetCoM Projektergebnisse | Inhalte, Materialien und Ressourcen'],
 '/gallery.html':['e-NetCoM Etkinlik Galerileri','e-NetCoM Event Galleries','e-NetCoM Veranstaltungsgalerien'],
 '/cop31.html':['COP31 Antalya 2026 | İklim Zirvesi ve Gençlik Rehberi – e-NetCoM','COP31 Antalya 2026 | Climate Summit and Youth Guide – e-NetCoM','COP31 Antalya 2026 | Klimagipfel und Jugendleitfaden – e-NetCoM']
};
const descriptions={
 '/':{
  tr:'e-NetCoM çevresel iletişim, gençlik liderliği, sürdürülebilirlik eğitimleri ve proje çalışmalarını keşfedin.',
  en:'Discover e-NetCoM environmental communication, youth leadership, sustainability training and project activities.',
  de:'Entdecken Sie e-NetCoM: Umweltkommunikation, Jugendführung, Nachhaltigkeitsbildung und Projektaktivitäten.'
 },
 '/proje.html':{
  tr:'e-NetCoM projesinin amaçlarını, ortaklarını ve çevresel iletişim ile gençlik liderliği çalışmalarını inceleyin.',
  en:'Learn about the e-NetCoM project, its partners, environmental communication goals and youth leadership activities.',
  de:'Erfahren Sie mehr über das e-NetCoM-Projekt, seine Partner, Umweltkommunikation und Jugendführung.'
 },
 '/egitimler.html':{
  tr:'e-NetCoM yüz yüze ve çevrimiçi sürdürülebilirlik eğitimlerini, katılımcı bilgilerini ve etkinlik arşivlerini keşfedin.',
  en:'Explore e-NetCoM in-person and online sustainability training, participation figures and event archives.',
  de:'Entdecken Sie e-NetCoM-Präsenz- und Online-Schulungen zu Nachhaltigkeit, Teilnahmezahlen und Veranstaltungsarchive.'
 },
 '/uluslararasi.html':{
  tr:'e-NetCoM uluslararası faaliyetlerini, iş birliklerini ve gençlik odaklı çevresel iletişim çalışmalarını inceleyin.',
  en:'Explore e-NetCoM international activities, partnerships and youth-focused environmental communication.',
  de:'Entdecken Sie internationale e-NetCoM-Aktivitäten, Partnerschaften und jugendorientierte Umweltkommunikation.'
 },
 '/veritabani.html':{
  tr:'e-NetCoM e-Merkez veritabanında 2.449 çevre ve sürdürülebilirlik kaynağını başlık, yazar, konu, tür ve dile göre arayın.',
  en:'Search 2,449 environment and sustainability resources in the e-NetCoM e-Centre database by title, author, topic, type and language.',
  de:'Durchsuchen Sie 2.449 Umwelt- und Nachhaltigkeitsquellen im e-NetCoM e-Zentrum nach Titel, Autor, Thema, Typ und Sprache.'
 },
 '/ciktilar.html':{
  tr:'e-NetCoM proje çıktılarını, eğitim materyallerini, dijital içerikleri ve sürdürülebilirlik kaynaklarını inceleyin.',
  en:'Discover e-NetCoM project outputs, training materials, digital content and sustainability resources.',
  de:'Entdecken Sie e-NetCoM-Projektergebnisse, Schulungsmaterialien, digitale Inhalte und Nachhaltigkeitsressourcen.'
 },
 '/gallery.html':{
  tr:'e-NetCoM eğitim ve etkinlik fotoğraf arşivlerini, program afişlerini ve il bazlı galerileri görüntüleyin.',
  en:'Browse e-NetCoM training and event photo archives, programme posters and galleries by province.',
  de:'Sehen Sie e-NetCoM-Fotoarchive, Programmplakate und Veranstaltungsgalerien nach Provinz.'
 },
 '/cop31.html':{
  tr:'COP31 Antalya 2026 iklim zirvesi hakkında e-NetCoM rehberi, iklim farkındalığı ve gençlik odaklı içerikler.',
  en:'An independent e-NetCoM guide to COP31 Antalya 2026, climate negotiations and youth climate awareness.',
  de:'Ein unabhängiger e-NetCoM-Leitfaden zur COP31 Antalya 2026 und zum Klimabewusstsein junger Menschen.'
 }
};
const desc={en:'Explore e-NetCoM environmental communication, youth leadership, sustainability training and project resources.',de:'Entdecken Sie Umweltkommunikation, Jugendführung, Nachhaltigkeitsschulungen und Projektmaterialien von e-NetCoM.'};
// Cache file contents between requests while picking up changed files automatically.
// This avoids repeatedly reading the large home page and training archive.
const seoFileCache=new Map();
function readSeoFile(file){
 const stat=fs.statSync(file);
 const existing=seoFileCache.get(file);
 if(existing&&existing.mtimeMs===stat.mtimeMs&&existing.size===stat.size)return existing.text;
 const value=fs.readFileSync(file,'utf8');
 if(seoFileCache.size>=24)seoFileCache.clear();
 seoFileCache.set(file,{mtimeMs:stat.mtimeMs,size:stat.size,text:value});
 return value;
}
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function trainingDescription(row,lang,city){
  const date=row.when?new Intl.DateTimeFormat(lang==="en"?"en-GB":lang,{day:"numeric",month:"long",year:"numeric",timeZone:"UTC"}).format(row.when):row.date;
  const face=row.mode==="Yüz yüze";
  const n=new Intl.NumberFormat(lang).format(row.participants);
  const all=row.sharedTotal===undefined?"":new Intl.NumberFormat(lang).format(row.sharedTotal);
  if(lang==="en")return 'e-NetCoM training in '+city+' · '+date+' · '+(face?'In person':'Online')+' · '+n+' participants'+(all?' in the province; '+all+' in the shared session':'')+'.';
  if(lang==="de")return 'e-NetCoM-Schulung in '+city+' · '+date+' · '+(face?'Präsenz':'Online')+' · '+n+' Teilnehmende'+(all?' in der Provinz; '+all+' in der gemeinsamen Sitzung':'')+'.';
  return 'e-NetCoM '+city+' eğitimi · '+date+' · '+row.mode+' · '+n+' katılımcı'+(all?' (il); ortak oturum toplamı: '+all:'')+'.';
}
// Render a small, factual preview of the existing e-Centre catalogue in the
// initial HTML. The interactive browser search replaces this after JSON loads.
let databasePreviewCache=null;
function databasePreview(dir,lang){
  if(databasePreviewCache===null){
    try{
      const data=JSON.parse(readSeoFile(path.join(dir,'public','assets','database','database.json')));
      const items=Array.isArray(data)?data:(Array.isArray(data.items)?data.items:[]);
      databasePreviewCache=items.slice(0,10);
    }catch{
      databasePreviewCache=[];
    }
  }
  const sourceLabel=lang==='en'?'Open original source':lang==='de'?'Originalquelle öffnen':'Özgün kaynağı aç';
  return databasePreviewCache.map(item=>{
    const title=esc(item.title||'e-NetCoM');
    const author=item.author?'<strong>'+esc(item.author)+'</strong>':'';
    const description=item.description?'<p>'+esc(String(item.description).slice(0,320))+'</p>':'';
    const tags=[...resourceFacets.map(key=>resourceLabel(key,item[key],lang)),item.year].filter(Boolean)
      .map(value=>'<span class="tag">'+esc(value)+'</span>').join('');
    const link=typeof item.url==='string' && /^https?:\/\//i.test(item.url)
      ?'<a href="'+esc(item.url)+'" target="_blank" rel="noopener noreferrer">'+sourceLabel+' ↗</a>':'';
    return '<article class="item"><div class="tags">'+tags+'</div><h2>'+title+'</h2>'+author+description+link+'</article>';
  }).join('');
}
// Read the public e-Centre catalogue once per file revision, sharing the cache
// between the interactive page's preview and the crawlable source index.
let resourceIndexCache=null;
function resourceIndex(dir){
  try{
    const file=path.join(dir,'public','assets','database','database.json');
    const stat=fs.statSync(file);
    if(!resourceIndexCache||resourceIndexCache.mtimeMs!==stat.mtimeMs||resourceIndexCache.size!==stat.size){
      const parsed=JSON.parse(readSeoFile(file).replace(/^\uFEFF/,''));
      resourceIndexCache={mtimeMs:stat.mtimeMs,size:stat.size,items:Array.isArray(parsed)?parsed:(Array.isArray(parsed.items)?parsed.items:[])};
    }
    return resourceIndexCache.items;
  }catch{return [];}
}
function resourceCatalogueHtml(dir,lang,page){
  const items=resourceIndex(dir),perPage=60,totalPages=Math.ceil(items.length/perPage);
  if(!totalPages||page<1||page>totalPages)return null;
  const labels={
    tr:{title:'e-NetCoM E-Merkez Kaynak Dizini',intro:'Çevre ve sürdürülebilirlik araştırma kaynaklarını sayfa sayfa keşfedin. Ayrıntılı filtreleme için E-Merkez aramasını kullanın.',source:'Özgün kaynağı aç',back:'E-Merkez aramasına dön',previous:'Önceki sayfa',next:'Sonraki sayfa',page:'Sayfa',of:'/',count:'kaynak'},
    en:{title:'e-NetCoM e-Centre Resource Index',intro:'Browse environmental and sustainability research resources. Use the e-Centre search for detailed filtering.',source:'Open original source',back:'Back to e-Centre search',previous:'Previous page',next:'Next page',page:'Page',of:'of',count:'resources'},
    de:{title:'e-NetCoM e-Zentrum Quellenverzeichnis',intro:'Entdecken Sie Umwelt- und Nachhaltigkeitsquellen. Die detaillierte Suche finden Sie im e-Zentrum.',source:'Originalquelle öffnen',back:'Zurück zur e-Zentrum-Suche',previous:'Vorherige Seite',next:'Nächste Seite',page:'Seite',of:'von',count:'Quellen'}
  };
  const L=labels[lang],urlFor=(p,l=lang)=>{
    const u=new URL('/kaynaklar.html',origin);
    if(p>1)u.searchParams.set('page',String(p));
    if(l!=='tr')u.searchParams.set('lang',l);
    return u.href;
  };
  const canonical=urlFor(page),start=(page-1)*perPage;
  const cards=items.slice(start,start+perPage).map(item=>{
    const title=esc(item.title||'e-NetCoM');
    const author=item.author?'<span>'+esc(item.author)+'</span>':'';
    const summary=item.description?'<p>'+esc(String(item.description).slice(0,350))+'</p>':'';
    const meta=[...resourceFacets.map(key=>resourceLabel(key,item[key],lang)),item.year].filter(Boolean).map(esc).join(' · ');
    const link=typeof item.url==='string'&&/^https?:\/\//i.test(item.url)
      ?'<a href="'+esc(item.url)+'" target="_blank" rel="noopener noreferrer">'+L.source+' ↗</a>':'';
    return '<article><h2>'+title+'</h2><div class="meta">'+meta+'</div>'+author+summary+link+'</article>';
  }).join('');
  const pagination={tr:'Sayfalama',en:'Pagination',de:'Seitennavigation'}[lang];
  const languageLabel={tr:'Dil seçimi',en:'Choose language',de:'Sprache wählen'}[lang];
  const switches='<nav aria-label="'+languageLabel+'">'+Object.entries({tr:'Türkçe',en:'English',de:'Deutsch'}).map(([l,name])=>'<a lang="'+l+'" href="'+esc(urlFor(page,l))+'"'+(l===lang?' aria-current="page"':'')+'>'+name+'</a>').join('')+'</nav>';
  const nav='<nav aria-label="'+pagination+'">'+(page>1?'<a href="'+esc(urlFor(page-1))+'">← '+L.previous+'</a>':'')+
    '<span>'+L.page+' '+page+' '+L.of+' '+totalPages+'</span>'+
    (page<totalPages?'<a href="'+esc(urlFor(page+1))+'">'+L.next+' →</a>':'')+'</nav>';
  const alternate=['tr','en','de','x-default'].map(l=>'<link rel="alternate" hreflang="'+l+'" href="'+esc(urlFor(page,l==='x-default'?'tr':l))+'">').join('');
  const title=L.title+' – '+L.page+' '+page;
  const schema={'@context':'https://schema.org','@type':'CollectionPage','@id':canonical+'#webpage',url:canonical,name:title,inLanguage:lang,isPartOf:{'@id':origin+'/#website'}};
  const searchUrl='/veritabani.html'+(lang==='tr'?'':'?lang='+lang);
  return '<!doctype html><html lang="'+lang+'"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
    '<title>'+esc(title)+'</title><meta name="description" content="'+esc(L.intro)+'"><link rel="canonical" href="'+esc(canonical)+'">'+alternate+
    '<script type="application/ld+json">'+JSON.stringify(schema).replace(/</g,'\\u003c')+'</script>'+
    '<style>*{box-sizing:border-box}body{margin:0;background:#f5f9f6;color:#153c2f;font:16px/1.6 system-ui,Arial,sans-serif}main{max-width:1040px;margin:auto;padding:28px 20px 64px}h1{font-size:clamp(1.7rem,4vw,2.5rem);line-height:1.2}h2{font-size:1.15rem;line-height:1.35;margin:0 0 8px}article{background:#fff;border:1px solid #dce9df;border-radius:12px;padding:18px;margin:14px 0;overflow-wrap:anywhere}article p{margin:8px 0}a{color:#126c50}a:focus-visible{outline:3px solid #177c5e;outline-offset:3px}.meta{color:#526e60;font-size:.9rem;margin-bottom:8px}nav{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:14px;margin:26px 0}nav a{background:#e0f2e8;padding:9px 13px;border-radius:8px}header{padding-bottom:12px;border-bottom:2px solid #dce9df}</style>'+
    '</head><body><main><header><a href="'+esc(searchUrl)+'">← '+L.back+'</a>'+switches+'<h1>'+L.title+'</h1><p>'+L.intro+'</p><p><strong>'+items.length.toLocaleString(lang==='tr'?'tr-TR':lang==='de'?'de-DE':'en-US')+' '+L.count+'</strong></p></header>'+
    nav+cards+nav+'</main></body></html>';
}
export function installSeo(app,dir){
 // Crawlable, paginated source index: no change to homepage layout.
 app.get('/kaynaklar.html',(req,res)=>{
  const lang=['en','de'].includes(req.query.lang)?req.query.lang:'tr';
  const raw=req.query.page;
  if(raw!==undefined&&(typeof raw!=='string'||!/^\d+$/.test(raw)))return res.sendStatus(404);
  const page=raw===undefined?1:Number(raw);
  if(!Number.isSafeInteger(page)||page<1)return res.sendStatus(404);
  const html=resourceCatalogueHtml(dir,lang,page);
  if(!html)return res.sendStatus(404);
  res.type('html').send(attachAnalytics(html));
 });

 // The verification key stays in Render configuration, outside Git history.
 app.get('/indexnow-key.txt',(req,res)=>{
  const key=process.env.INDEXNOW_KEY?.trim();
  res.set('X-Robots-Tag','noindex');
  if(!key||! /^[a-zA-Z0-9-]{8,128}$/.test(key))return res.sendStatus(404);
  res.type('text/plain').send(key);
 });
 app.use((req,res,next)=>{
  res.set({'X-Content-Type-Options':'nosniff','Referrer-Policy':'strict-origin-when-cross-origin','X-Frame-Options':'SAMEORIGIN','Permissions-Policy':'camera=(), microphone=(), geolocation=()'});
  if(req.path.startsWith('/qa/')||req.path.startsWith('/api/admin/')||['/yonetim','/yonetim.html'].includes(req.path))res.set('X-Robots-Tag','noindex, nofollow');
  if(req.path==='/index.html')return res.redirect(301,'/'+req.url.slice('/index.html'.length));
  next();
 });

 // The learning platform is static and keeps individual learning activity on-device.
 app.get(['/yesil-akademi','/yesil-akademi/','/yesil-akademi/index.html'],(req,res)=>{
  const lang=['en','de'].includes(req.query.lang)?req.query.lang:'tr';
  const suffix=lang==='tr'?'':'?lang='+lang;
  if(req.path!=='/yesil-akademi/'){const params=new URLSearchParams(suffix.slice(1));if(/^[a-z0-9][a-z0-9-]{1,39}$/.test(String(req.query.academy_group||''))){params.set('academy_group',req.query.academy_group);if(['pre','post'].includes(req.query.academy_phase))params.set('academy_phase',req.query.academy_phase);}return res.redirect(301,'/yesil-akademi/'+(params.size?'?'+params:''));}
  const title={tr:'Yeşil Akademi | e-NetCoM',en:'Green Academy | e-NetCoM',de:'Grüne Akademie | e-NetCoM'}[lang];
  const desc={tr:'Çevre ve medya okuryazarlığı için ücretsiz Yeşil Akademi: 20 konu, 80 test, 500 soru; video ve Yeşil Rehber ile etkileşimli öğrenme.',en:'Free Green Academy for environmental and media literacy: 20 topics, 80 quizzes, 500 questions, interactive videos and Green Guide activities.',de:'Kostenlose Grüne Akademie für Umwelt- und Medienkompetenz: 20 Themen, 80 Tests, 500 Fragen und interaktive Video- und Ratgeberübungen.'}[lang];
  const heading={tr:'Yeşil Akademi',en:'Green Academy',de:'Grüne Akademie'}[lang];
  const u=origin+'/yesil-akademi/'+suffix;
  let html=readSeoFile(path.join(dir,'public','yesil-akademi','index.html'));
  html=html.replace(/<html lang="tr" data-academy-bank="v9">/,'<html lang="'+lang+'" data-lang="'+lang+'" data-academy-bank="v9">').replace(/<title>[^<]*<\/title>/,'<title>'+esc(title)+'</title>').replace(/<meta name="description" content="[^"]*">/,'<meta name="description" content="'+esc(desc)+'">').replace('id="hero-title">Yeşil Akademi','id="hero-title">'+heading);
  const alt=['tr','en','de','x-default'].map(l=>'<link rel="alternate" hreflang="'+l+'" href="'+origin+'/yesil-akademi/'+(['tr','x-default'].includes(l)?'':'?lang='+l)+'">').join('');
  const social='<meta property="og:type" content="website"><meta property="og:title" content="'+esc(title)+'"><meta property="og:description" content="'+esc(desc)+'"><meta property="og:url" content="'+esc(u)+'"><meta property="og:image" content="'+origin+'/yesil-akademi/assets/hero.webp">';
  html=html.replace('</head>','<link rel="canonical" href="'+esc(u)+'">'+alt+social+'</head>');
  html=attachAnalytics(html).replace('/analytics.js"','/analytics.js?v=9"').replace('</head>','<script src="/academy-client.js?v=9" defer></script></head>');
  res.set('Cache-Control','public, max-age=300').type('html').send(html);
 });

 // Published static press/guide pages do not pass through the dynamic SEO handler.
 // Only these public HTML routes are wrapped; other static assets and admin routes are unchanged.
 app.get(/^\/(?:basinda\.html|en\/press\.html|de\/presse\.html|(?:rehber|en\/guide|de\/ratgeber)\/(?:[a-z0-9-]+\/)?(?:index\.html)?)$/, (req,res,next)=>{
  const file=path.join(dir,'public',req.path.endsWith('/')?req.path+'index.html':req.path);
  try{res.type('html').send(attachAnalytics(readSeoFile(file)));}
  catch(e){if(e.code==='ENOENT'||e.code==='ENOTDIR')return next();return next(e);}
 });
 // Only published gallery locations should create indexable SEO URLs.
 // This list is derived from the sitemap to avoid maintaining a second city registry.
 const knownGalleryCities=new Map();
 const galleryContents=new Map();
 try{
  const publicDir=path.join(dir,'public');
  const manifest=JSON.parse(readSeoFile(path.join(publicDir,'gallery-manifest.json')).replace(/^\uFEFF/,''));
  const sitemap=readSeoFile(path.join(publicDir,'sitemap.xml'));
  for(const city of sitemapGalleryCities(sitemap)){
   const media=galleryMedia(city,manifest,publicDir);
   if(!media.poster&&!media.photos.length)continue;
   knownGalleryCities.set(city.toLocaleLowerCase('tr-TR'),city);
   galleryContents.set(city,media);
  }
 }catch(error){console.error('Gallery SEO inventory:',error.message);}
 const galleryTraining=new Map();
 let educationSummary;
 try{
  const data=educationSummary=readEducationSummary(dir);
  const totals=new Map(data.uniqueShared.map(row=>[row.sharedId,row.participants]));
  const rows=[...data.trainings,...data.shared].map(row=>({...row,when:parseDate(row.date)}));
  rows.sort((a,b)=>Number(b.when||0)-Number(a.when||0));
  for(const row of rows){
   if(!galleryTraining.has(row.city))galleryTraining.set(row.city,{...row,sharedTotal:totals.get(row.sharedId)});
  }
 }catch(error){console.error('Gallery training summary:',error.message);}
 // Keep saved programme and photo links working through the trilingual gallery.
 app.get(/^\/(ankara|gaziantep)\/(afis|fotograflar)\.html$/, (req,res)=>{
  const [,province,section]=req.path.match(/^\/(ankara|gaziantep)\/(afis|fotograflar)\.html$/);
  const lang=['tr','en','de'].includes(req.query.lang)?req.query.lang:'tr';
  const city=province==='ankara'?'Ankara':'Gaziantep';
  if(!galleryContents.has(city))return res.sendStatus(404);
  const target=new URL(galleryUrl(city,lang),origin);
  target.searchParams.set('view',section==='afis'?'poster':'photos');
  res.redirect(302,target.pathname+target.search);
 });
 app.get(pages,(req,res)=>{
  const lang=['en','de'].includes(req.query.lang)?req.query.lang:'tr', li=['tr','en','de'].indexOf(lang);
  const canonical=new URL(req.path,origin);
  const requestedGalleryCity=req.path==='/gallery.html'&&typeof req.query.city==='string'?req.query.city.slice(0,100).trim():null;
  const galleryCity=requestedGalleryCity?knownGalleryCities.get(requestedGalleryCity.toLocaleLowerCase('tr-TR')):null;
  if(requestedGalleryCity&&!galleryCity)res.set('X-Robots-Tag','noindex, follow');
  if(galleryCity)canonical.searchParams.set('city',galleryCity);
  if(lang!=='tr')canonical.searchParams.set('lang',lang);
  const file=req.path==='/'?'index.html':req.path.slice(1);
  const localized=path.join(dir,'.cache','localized',lang,file);
  let html=readSeoFile(lang!=='tr'&&fs.existsSync(localized)?localized:path.join(dir,'public',file));
  if(req.path==='/egitimler.html'){
    try{html=injectEducationArchive(html,dir,lang);}
    catch(error){console.error('Education archive:',error.message);return res.sendStatus(503);}
  }
  if(req.path==='/'&&educationSummary){
    // Render the same province totals before JS, for search engines and slow connections.
    const {total,face,online}=educationSummary;
    const counts={
      heroTrainingCount:total.sessions,heroParticipantCount:total.participants,
      impactTotalParticipants:total.participants,impactActivityCount:total.sessions,
      impactProvinceCount:total.provinces,impactFaceActivityCount:face.sessions,
      impactOnlineActivityCount:online.sessions,mapFaceCount:face.sessions,
      mapOnlineCount:online.sessions,mapParticipantCount:total.participants
    };
    const countPattern=new RegExp('(<b\\b[^>]*\\bid="(' + Object.keys(counts).join('|') + ')"[^>]*>)[^<]*(</b>)','g');
    html=html.replace(countPattern,(_,open,id,close)=>open+counts[id].toLocaleString({tr:'tr-TR',en:'en-GB',de:'de-DE'}[lang])+close);
    const impactOnline={tr:`Çevrimiçi (${online.provinces} il)`,en:`Online (${online.provinces} provinces)`,de:`Online (${online.provinces} Provinzen)`}[lang];
    html=html.replace(/(<b\b[^>]*\bid="impactOnlineActivityCount"[^>]*>[^<]*<\/b>\s*<span[^>]*>)[^<]*(<\/span>)/,(_,a,b)=>a+esc(impactOnline)+b);
    const labels={
      tr:[`Yüz yüze eğitim (${face.provinces} il)`,`Çevrimiçi eğitim (${online.provinces} il)`],
      en:[`Face-to-face training (${face.provinces} provinces)`,`Online training (${online.provinces} provinces)`],
      de:[`Präsenzschulung (${face.provinces} Provinzen)`,`Online-Schulung (${online.provinces} Provinzen)`]
    }[lang];
    html=html.replace(/(<b\s+data-hero="legend-(face|online)"[^>]*>)[^<]*(<\/b>)/g,
      (_,open,mode,close)=>open+esc(labels[mode==='face'?0:1])+close);
  }
  if(req.path==='/'&&lang!=='tr'){
    const press=lang==='en'?'/en/press.html':'/de/presse.html';
    html=html.replace(/(<a\b[^>]*\bdata-press-link(?:=""|(?=\s))[^>]*?\bhref=")\/basinda\.html(")/g,'$1'+press+'$2');
  }
  if(req.path==='/veritabani.html'){
    const facets={tr:['İçerik türü','Konu','Kaynak dili'],en:['Content type','Topic','Resource language'],de:['Inhaltstyp','Thema','Sprache der Quelle']}[lang];
    html=html.replace(/(<select id="(?:type|topic|lang)" aria-label=")[^"]*(")/g,(_,start,end)=>start+facets.shift()+end);
    const preview=databasePreview(dir,lang);
    if(preview)html=html.replace('<div id="results"></div>','<div id="results">'+preview+'</div>');
    const indexLabel=lang==='en'?'Browse all sources (paginated)':lang==='de'?'Alle Quellen im Verzeichnis entdecken':'Tüm kaynakları sayfa sayfa keşfet';
    const indexHref='/kaynaklar.html'+(lang==='tr'?'':'?lang='+lang);
    html=html.replace('<div id="results">','<p style="margin:12px 0"><a data-resource-index-link href="'+indexHref+'">'+indexLabel+' →</a></p><div id="results">');
  }
  let title=titles[req.path]?.[li] || (html.match(/<title>([\s\S]*?)<\/title>/i)?.[1]||'e-NetCoM');
  const galleryDetails=galleryCity?galleryTraining.get(galleryCity):null;
  const gallerySummary=galleryDetails?trainingDescription(galleryDetails,lang,galleryCity):"";
  if(req.path==='/gallery.html'){
    const isInternational=['Viyana','Bükreş'].includes(galleryCity);
    const eyebrow=(isInternational
      ? {tr:'ULUSLARARASI ETKİNLİK',en:'INTERNATIONAL EVENT',de:'INTERNATIONALE VERANSTALTUNG'}
      : {tr:'ETKİNLİK GALERİSİ',en:'EVENT GALLERY',de:'VERANSTALTUNGSGALERIE'})[lang];
    html=html.replace(/(id="eyebrow">)[^<]*/, '$1E-NETCOM · '+eyebrow);
    if(!galleryCity)html=html.replace('id="title">Etkinlik galerileri','id="title">'+
      ({tr:'Etkinlik galerileri',en:'Event galleries',de:'Veranstaltungsgalerien'}[lang]));
  }
  const galleryPlace=galleryCity==='Viyana'?({tr:'Viyana · University of Vienna',en:'Vienna · University of Vienna',de:'Wien · Universität Wien'}[lang]):
    galleryCity==='Bükreş'?({tr:'Bükreş · SNSPA',en:'Bucharest · SNSPA',de:'Bukarest · SNSPA'}[lang]):galleryCity;
  if(galleryCity)title=galleryPlace+' | '+title;
  // Include a crawlable city heading without altering the client-side gallery controls.
  if(galleryCity){
    const label=lang==='en'?'Event Gallery':lang==='de'?'Veranstaltungsgalerie':'Etkinlik Galerisi';
    const marker='<h1 id="title">Etkinlik galerileri</h1>';
    html=html.replace(marker,'<h1 id="title" data-seo-gallery>'+esc(galleryPlace+' · '+label)+'</h1>'+
      (gallerySummary?'<p class="gallery-training-summary">'+esc(gallerySummary)+'</p>':''));
    const media=galleryContents.get(galleryCity);
    const posterLabel={tr:'Program afişi',en:'Programme poster',de:'Programmplakat'}[lang];
    const photosLabel={tr:'Etkinlik fotoğrafı',en:'Event photo',de:'Veranstaltungsfoto'}[lang];
    const showPoster=media.poster&&(req.query.view==='poster'||!media.photos.length);
    const sample=showPoster?media.poster:media.photos[0];
    const mediaLabel=showPoster?posterLabel:photosLabel;
    const isPdf=sample&&/\.pdf$/i.test(sample);
    const viewLink=galleryUrl(galleryCity,lang)+'&view=poster';
    const preview='<div class="notice">'+(sample?(isPdf
      ?'<a href="'+esc(sample)+'">'+esc(posterLabel+' (PDF)')+'</a>'
      :'<a href="'+esc(sample)+'"><img style="max-width:100%;height:auto" loading="lazy" src="'+esc(sample)+'" alt="'+esc(galleryCity+' · '+mediaLabel)+'"></a>'):'')
      +(media.poster&&!showPoster?'<p><a href="'+esc(viewLink)+'">'+esc(posterLabel)+'</a></p>':'')+'</div>';
    html=html.replace(/<div class="loading" id="loading">[^<]*<\/div>/,preview);
  }
  html=html.replace(/<title>[\s\S]*?<\/title>/i,'<title>'+esc(title)+'</title>');
  html=html.replace(/<link\b(?=[^>]*rel=["']canonical["'])[^>]*>/gi,'');
  html=html.replace(/<link\b(?=[^>]*rel=["']alternate["'])(?=[^>]*hreflang=)[^>]*>/gi,'');
  html=html.replace(/<script\b[^>]*id=["']enetcom-seo-language-canonical["'][^>]*>[\s\S]*?<\/script>/gi,'');
  html=html.replace(/<meta\b(?=[^>]*(?:property|name)=["'](?:og:[^"']+|twitter:[^"']+)["'])[^>]*>/gi,'');
  // Localized documents retain their page-specific translated descriptions.
  let description=descriptions[req.path]?.[lang] || desc[lang] || descriptions['/'].tr;
  if(gallerySummary)description=gallerySummary;
  // Replace existing meta description or insert it when absent.
  html=html.replace(/<meta\s+name=["']description["'][^>]*>/gi,'');
  html=html.replace('</head>','<meta name="description" content="'+esc(description)+'"></head>');

  html=html.replace(/<html\b[^>]*>/i,tag=>tag.replace(/lang=["'][^"']*["']/i,'lang="'+lang+'"'));
  let tags='<link rel="canonical" href="'+esc(canonical.href)+'">';
  for(const l of ['tr','en','de','x-default']){const u=new URL(canonical);u.searchParams.delete('lang');if(l==='en'||l==='de')u.searchParams.set('lang',l);tags+='<link rel="alternate" hreflang="'+l+'" href="'+esc(u.href)+'">';}
  for(const [k,v] of Object.entries({'og:type':'website','og:site_name':'e-NetCoM','og:title':title,'og:description':description,'og:url':canonical.href,'og:locale':{tr:'tr_TR',en:'en_GB',de:'de_DE'}[lang],'og:image':origin+(req.path==='/cop31.html'?'/assets/optimized/hero-1600.webp':'/thumbs/01.jpg'),'twitter:card':'summary_large_image','twitter:title':title,'twitter:description':description,'twitter:image':origin+(req.path==='/cop31.html'?'/assets/optimized/hero-1600.webp':'/thumbs/01.jpg')}))tags+='<meta '+(k.startsWith('twitter:')?'name':'property')+'="'+k+'" content="'+esc(v)+'">';
  html=html.replace(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g,(tag,raw)=>{try{const data=JSON.parse(raw);if(data.url===origin+req.path){data.url=canonical.href;data.inLanguage=lang;if(data['@id'] && ['WebPage','CollectionPage'].includes(data['@type']))data['@id']=canonical.href+'#webpage';}return '<script type="application/ld+json">'+JSON.stringify(data).replace(/</g,'\\u003c')+'</script>';}catch{return tag;}});
  // Page-level structured data: language-aware WebPage and breadcrumb trail.
  // Does not replace existing Project, WebSite or event structured data.
  const homeUrl=new URL('/',origin);
  if(lang!=='tr')homeUrl.searchParams.set('lang',lang);
  const webpage={
    '@context':'https://schema.org',
    '@type':'WebPage',
    '@id':canonical.href+'#webpage',
    url:canonical.href,
    name:title,
    description,
    inLanguage:lang,
    isPartOf:{'@id':origin+'/#website'}
  };
  const breadcrumbs={
    '@context':'https://schema.org',
    '@type':'BreadcrumbList',
    itemListElement:[
      {'@type':'ListItem',position:1,name:lang==='tr'?'Ana Sayfa':lang==='de'?'Startseite':'Home',item:homeUrl.href},
      ...(req.path==='/'?[]:[{'@type':'ListItem',position:2,name:title,item:canonical.href}])
    ]
  };
  const schemaTags=(req.path==='/'?[webpage]:[webpage,breadcrumbs]).map(obj=>'<script type="application/ld+json">'+JSON.stringify(obj).replace(/</g,'\\u003c')+'</script>').join('');
  html=html.replace('</head>',tags+schemaTags+'<script src="/seo.js" defer></script>' + (req.path==='/'?'<script src="/province-participation.js" defer></script>':'') + '</head>');
  if(req.path==='/gallery.html'&&!req.query.city){
    // One registry for sitemap, canonical URLs, and the browsable archive index.
    const cities=[...knownGalleryCities.values()].sort((a,b)=>a.localeCompare(b,'tr'));
    const heading=lang==='en'?'Browse event galleries':lang==='de'?'Veranstaltungsgalerien entdecken':'Etkinlik galerilerini keşfedin';
    const intro=lang==='en'?'Browse published training and international event archives.':lang==='de'?'Entdecken Sie veröffentlichte Schulungs- und internationale Veranstaltungsarchive.':'Yayımlanan eğitim ve uluslararası etkinlik arşivlerine göz atın.';
    const links=cities.map(c=>'<li><a href="/gallery.html?city='+encodeURIComponent(c)+(lang==='tr'?'':'&amp;lang='+lang)+'">'+esc(c)+'</a></li>').join('');
    const listing='<div class="notice"><h2>'+heading+'</h2><p>'+intro+'</p><ul style="columns:3;column-width:160px;line-height:2;padding-left:24px">'+links+'</ul></div>';
    html=html.replace(/<div class="loading" id="loading">[^<]*<\/div>/,listing);
    const itemList={'@context':'https://schema.org','@type':'ItemList','name':heading,'itemListElement':cities.map((c,i)=>({'@type':'ListItem',position:i+1,name:c,url:origin+'/gallery.html?city='+encodeURIComponent(c)+(lang==='tr'?'':'&lang='+lang)}))};
    html=html.replace('</head>','<script type="application/ld+json">'+JSON.stringify(itemList).replace(/</g,'\\u003c')+'</script></head>');
  }

  // Keep HTML rendering stable; do not apply malformed regex cleanup here.
  res.type('html').send(attachAnalytics(html));
 });
}
