// Shared by the server HTML renderer and the browser's language switch.
const language = {
  tr: {joint:'Ortak eğitim',face:'Yüz yüze',online:'Çevrimiçi',people:'katılımcı',photos:'Fotoğraf Arşivi',poster:'Program Akışı',jointPlace:'Ortak çevrimiçi eğitim',onlinePlace:'Çevrimiçi eğitim',all:'Tümü',session:'eğitim',province:'il',shown:n=>n+' eğitim gösteriliyor',overview:(p,s)=>'Katılımcı · '+p+' ilde '+s+' eğitim',compare:(n,p,r)=>n+' eğitim ('+p+' il) · Toplam katılımın yaklaşık %'+r+"'i"},
  en: {joint:'Joint training',face:'In-person',online:'Online',people:'participants',photos:'Photo archive',poster:'Programme',jointPlace:'Joint online training',onlinePlace:'Online training',all:'All',session:'sessions',province:'provinces',shown:n=>n+' training sessions shown',overview:(p,s)=>'Participants · '+s+' sessions across '+p+' provinces',compare:(n,p,r)=>n+' sessions ('+p+' provinces) · Approximately '+r+'% of participation'},
  de: {joint:'Gemeinsame Schulung',face:'Präsenz',online:'Online',people:'Teilnehmende',photos:'Fotoarchiv',poster:'Programm',jointPlace:'Gemeinsame Online-Schulung',onlinePlace:'Online-Schulung',all:'Alle',session:'Schulungen',province:'Provinzen',shown:n=>n+' Schulungen angezeigt',overview:(p,s)=>'Teilnehmende · '+s+' Schulungen in '+p+' Provinzen',compare:(n,p,r)=>n+' Schulungen ('+p+' Provinzen) · Rund '+r+' % aller Teilnahmen'}
};
const months=['Ocak','Şubat','Mart','Nisan','Mayıs','Haziran','Temmuz','Ağustos','Eylül','Ekim','Kasım','Aralık'];
const turkishSort=new Intl.Collator('tr-TR');
const esc=s=>String(s??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
const citySlug=city=>city.toLocaleLowerCase('tr-TR').normalize('NFD')
  .replace(/[\u0300-\u036f]/g,'').replace(/ı/g,'i').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
export function parseDate(value) {
  const text=String(value).trim();
  if(/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    const date=new Date(text+'T00:00:00Z');
    return Number.isNaN(date.getTime())||date.toISOString().slice(0,10)!==text?null:date;
  }
  const match=text.match(/^(\d{1,2})\s+(\S+)\s+(\d{4})$/u);
  if(!match)return null;
  const [,day,month,year]=match;
  const index=months.indexOf(month);
  if(index<0)return null;
  const date=new Date(Date.UTC(Number(year),index,Number(day)));
  return date.getUTCMonth()===index&&date.getUTCDate()===Number(day)?date:null;
}
export function renderEducationArchive(doc,data,manifest,lang) {
  const L=language[lang]||language.tr;
  const ui=({
    tr:['İl ara…','Eğitim ili ara','Eğitim filtreleri'],
    en:['Search provinces…','Search training provinces','Training filters'],
    de:['Provinz suchen…','Schulungsprovinz suchen','Schulungsfilter']
  })[lang]||['İl ara…','Eğitim ili ara','Eğitim filtreleri'];
  const search=doc.getElementById('educationSearch');
  if(search){search.placeholder=ui[0];search.setAttribute('aria-label',ui[1]);}
  const tools=doc.querySelector('.record-tools');
  if(tools)tools.setAttribute('aria-label',ui[2]);
  for(const link of doc.querySelectorAll('a.brand, a.back, a[href^="/#"]')){
    const url=new URL(link.getAttribute('href'),'https://enetcomproject.com');
    url.searchParams.set('lang',lang);
    link.setAttribute('href',url.pathname+url.search+url.hash);
  }
  const localeQuery=lang==='en'||lang==='de'?'&amp;lang='+lang:'';
  const fmt=new Intl.NumberFormat(lang);
  const dateFmt=new Intl.DateTimeFormat(lang==="en"?"en-GB":lang,{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});
  const stat=doc.querySelectorAll('.hero .stat b');
  [data.total.participants,data.face.participants,data.online.participants,data.total.sessions,data.total.provinces,data.face.sessions+' + '+data.online.sessions]
    .forEach((v,i)=>{if(stat[i])stat[i].textContent=typeof v==='number'?fmt.format(v):v;});
  const metas=doc.querySelectorAll('.hero .stat .meta');
  [data.face,data.online].forEach((v,i)=>{if(metas[i])metas[i].textContent=v.sessions+' '+L.session;});
  const heroNum=doc.querySelector('.hero-visual .visual-num');
  if(heroNum)heroNum.textContent=fmt.format(data.total.participants);
  const heroText=doc.querySelector('.hero-visual p');
  if(heroText)heroText.textContent=L.overview(data.total.provinces,data.total.sessions);
  const compare=doc.querySelectorAll('.compare-card');
  [data.face,data.online].forEach((v,i)=>{
    const card=compare[i];if(!card)return;
    const ratio=data.total.participants?100*v.participants/data.total.participants:0;
    const big=card.querySelector('.big');
    if(big)big.innerHTML=fmt.format(v.participants)+' <span class="muted">'+L.people+'</span>';
    const muted=card.querySelector('.muted:not(.big .muted)');
    if(muted)muted.textContent=L.compare(v.sessions,v.provinces,ratio.toLocaleString(lang,{minimumFractionDigits:1,maximumFractionDigits:1}));
    const track=card.querySelector('.track span');if(track)track.style.width=ratio.toFixed(2)+'%';
  });
  for(const btn of doc.querySelectorAll('[data-education-filter]')){
    const key=btn.dataset.educationFilter;
    btn.textContent=L[key]+' ('+data[key==='all'?'total':key].sessions+')';
  }
  const grouped=new Map();
  for(const a of data.shared){
    if(!grouped.has(a.sharedId))grouped.set(a.sharedId,[]);
    grouped.get(a.sharedId).push(a.city);
  }
  const records=[
    ...data.trainings.map(a=>({...a,cities:[a.city]})),
    ...data.uniqueShared.map(a=>({...a,cities:grouped.get(a.sharedId)||[a.city]}))
  ].map(a=>({...a,when:parseDate(a.date)}));
  records.sort((a,b)=>(b.when||0)-(a.when||0)||turkishSort.compare(a.city,b.city));
  const hasPhotos=city=>Array.isArray(manifest[citySlug(city)])&&manifest[citySlug(city)]
    .some(({name})=>/\.(jpe?g|png|webp|gif|avif)$/i.test(name)&&!/(afis|poster|program|programme|plakat|etkinlik)/i.test(name));
  const hasPoster=city=>Array.isArray(manifest[citySlug(city)])&&manifest[citySlug(city)]
    .some(({name})=>/\.(jpe?g|png|webp|pdf)$/i.test(name)&&/(afis|poster|program|programme|plakat|etkinlik)/i.test(name));
  const mount=doc.getElementById('educationRecords');
  if(mount)mount.innerHTML=records.map((a,i)=>{
    const type=a.mode==='Yüz yüze'?'face':'online';
    const name=a.cities.join(', '),city=a.cities[0],joint=a.cities.length>1;
    const posterCities=joint?a.cities.filter(hasPoster):[city];
    const posterLinks=(posterCities.length?posterCities:[city]).map(posterCity=>
      '<a href="/gallery.html?city='+encodeURIComponent(posterCity)+'&amp;view=poster'+localeQuery+'">'+
      esc(joint&&posterCities.length>1?posterCity+' · '+L.poster:L.poster)+'</a>').join(' · ');
    const photoCity=a.cities.find(hasPhotos);
    const photoLink=photoCity?'<a href="/gallery.html?city='+encodeURIComponent(photoCity)+localeQuery+'">'+L.photos+'</a> · ':'';
    const place=a.sharedId?(joint?L.jointPlace:L.onlinePlace):(a.place||'');
    return '<article class="record '+type+'" data-type="'+type+'" data-search="'+esc((name+' '+(a.place||'')).toLocaleLowerCase('tr-TR'))+'" data-order="'+i+'"><div class="record-head"><h3>'+esc(name)+(joint?' · '+L.joint:'')+'</h3><span class="tag">'+L[type]+'</span></div><p>'+esc(a.when?dateFmt.format(a.when):a.date)+(place?' · '+esc(place):'')+'</p><div class="people">'+fmt.format(a.participants)+' '+L.people+'</div><p class="record-media-links">'+photoLink+posterLinks+'</p></article>';
  }).join('');
  const count=doc.getElementById('educationResultCount');
  if(count)count.textContent=L.shown(records.length);
}
