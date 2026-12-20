// Run: node scripts/check-education-consistency.js
import fs from 'node:fs';
const html=fs.readFileSync('public/index.html','utf8');
const json=JSON.parse(fs.readFileSync('public/shared-training-participation.json','utf8').replace(/^\uFEFF/,''));
const training=html.match(/const trainingData=\[([\s\S]*?)\];/);
const extras=html.match(/const additionalActivities=\[([\s\S]*?)\];/);
if(!training||!extras)throw Error('Education source blocks missing');
const base=[...training[1].matchAll(/\['([^']+)','([^']+)','(Yüz yüze|Çevrimiçi)','([^']*)',(\d+)\]/g)]
.map(m=>({date:m[1],city:m[2],mode:m[3],participants:+m[5]}));
const shared=[...extras[1].matchAll(/\['([^']+)','([^']+)','[^']+','(Yüz yüze|Çevrimiçi)',[^\n]*?,(\d+),'completed','([^']+)'\]/g)]
.map(m=>({date:m[1],city:m[2],mode:m[3],participants:+m[4],id:m[5]}));
const groups=new Map();for(const x of shared){if(!groups.has(x.id))groups.set(x.id,[]);groups.get(x.id).push(x)}
const errors=[];const sums=[];
const months=['Ocak','Şubat','Mart','Nisan','Mayıs','Haziran','Temmuz','Ağustos','Eylül','Ekim','Kasım','Aralık'];
const isoDate=date=>{
 const [day,month,year]=date.trim().split(/\s+/);
 const m=months.indexOf(month)+1;
 return m&&day&&year?`${year}-${String(m).padStart(2,'0')}-${day.padStart(2,'0')}`:date;
};
for(const [id,arr] of groups){
 const ref=json.sessions.find(x=>x.id===id);
 if(!ref){errors.push('Missing shared session '+id);continue}
 const total=ref.total;
 if(arr.some(x=>isoDate(x.date)!==ref.date))errors.push(id+' date mismatch');
 if(ref.mode!==arr[0].mode)errors.push(id+' mode mismatch');
 const provinces=Object.keys(ref.provinces);
 if(provinces.length!==arr.length)errors.push(id+' province count mismatch');
 for(const x of arr){
   if(!Object.hasOwn(ref.provinces,x.city))errors.push(id+' unknown province '+x.city);
   else if(ref.provinces[x.city]!==x.participants)errors.push(id+' province '+x.city+' '+x.participants+' vs '+ref.provinces[x.city]);
 }
 if(Object.values(ref.provinces).reduce((a,b)=>a+b,0)!==ref.total)errors.push(id+' province sum differs from total');
 sums.push({id,total,mode:arr[0].mode,cities:arr.map(x=>x.city)});
}
const all=[...base,...sums.map(x=>({mode:x.mode,participants:x.total}))];
const sum=x=>x.reduce((n,a)=>n+a.participants,0);
const result={sessions:all.length,provinces:new Set([...base.map(x=>x.city),...shared.map(x=>x.city)]).size,participants:sum(all),face:sum(all.filter(x=>x.mode==='Yüz yüze')),online:sum(all.filter(x=>x.mode==='Çevrimiçi')),onlineProvinces:new Set([...base.filter(x=>x.mode==='Çevrimiçi').map(x=>x.city),...shared.filter(x=>x.mode==='Çevrimiçi').map(x=>x.city)]).size};
const expected={sessions:49,provinces:75,participants:3277,face:1737,online:1540,onlineProvinces:46};
for(const [key,value] of Object.entries(expected))if(result[key]!==value)errors.push('Expected '+key+'='+value+', got '+result[key]);
const oct31=json.sessions.find(x=>x.id==='bingol-cankiri-edirne-mus-sivas-2026-10-31');
if(!oct31||oct31.total!==178)errors.push('31 October 2026 must remain 178 participants');
const dec5=json.sessions.find(x=>x.id==='bitlis-elazig-karabuk-kars-tokat-2026-12-05');
if(!dec5||dec5.total!==147)errors.push('5 December 2026 must remain one session with 147 participants');
const dec12=sums.filter(x=>x.id==='bolu-giresun-kilis-2026-12-12');
if(dec12.length!==1||dec12[0].total!==61)errors.push('12 December 2026 must remain one session with 61 participants');
const antalya=base.filter(x=>x.city==='Antalya');
if(antalya.length!==1||antalya[0].date!=='18 Aralık 2026'||antalya[0].mode!=='Yüz yüze'||antalya[0].participants!==50)errors.push('18 December Antalya training must be one in-person session with 50 participants');
const archive=fs.readFileSync('public/egitimler.html','utf8');
const fmt=n=>n.toLocaleString('tr-TR');
if(!archive.includes('<b>'+fmt(result.participants)+'</b>'))errors.push('Archive total participant count stale');
if(!archive.includes('<b>'+result.sessions+'</b><span>Gerçekleşen eğitim'))errors.push('Archive session count stale');
if(!archive.includes('<b>'+result.provinces+'</b><span>Ulaşılan il'))errors.push('Archive province count stale');
console.log(JSON.stringify({result,errors},null,2));if(errors.length)process.exitCode=1;
