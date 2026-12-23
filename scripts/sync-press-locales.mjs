import fs from 'node:fs';
import path from 'node:path';
import {JSDOM} from 'jsdom';

// public/basinda.html is the archive of record. Keep original article titles and
// external URLs intact; translate only interface labels and editorial notes.
const publicDir=path.resolve('public');
const pages={tr:'basinda.html',en:'en/press.html',de:'de/presse.html'};
const read=lang=>fs.readFileSync(path.join(publicDir,pages[lang]),'utf8');
const langData={
 tr:{label:'kayıt',source:'Haber başlıkları özgün dilinde gösterilir. Doğrudan bağlantısı bulunmayan kayıtlar işaretlenmiştir.',nav:'Medya gezinmesi',cats:'Medya kategorileri',langs:'Dil'},
 en:{label:'records',source:'Headlines are shown in their original language. Entries without a direct link are marked.',nav:'Media navigation',cats:'Media categories',langs:'Language',open:'Open original source ↗',pending:'⚠ No direct link to the original source is available yet.',ulusal:'National press',yerel:'Local press',akademik:'Academic',kurumsal:'Institutional'},
 de:{label:'Einträge',source:'Die Überschriften erscheinen in der Originalsprache. Einträge ohne direkten Link sind gekennzeichnet.',nav:'Mediennavigation',cats:'Medienkategorien',langs:'Sprache',open:'Originalquelle öffnen ↗',pending:'⚠ Ein direkter Link zur Originalquelle liegt noch nicht vor.',ulusal:'Überregionale Presse',yerel:'Lokale Presse',akademik:'Wissenschaft',kurumsal:'Institutionell'}
};
const notes=new Map([
  ["18 Aralık 2026 yüz yüze eğitimi · Ev sahibi okulun duyurusu", ["18 December 2026 in-person training · Host school announcement", "Präsenzschulung am 18. Dezember 2026 · Mitteilung der gastgebenden Schule"]],
  ["16 Aralık 2026 yüz yüze eğitimi · Ev sahibi okulun duyurusu", ["16 December 2026 in-person training · Host school announcement", "Präsenzschulung am 16. Dezember 2026 · Mitteilung der gastgebenden Schule"]],
  ["11 Aralık 2026 yüz yüze eğitimi · Ev sahibi okulun duyurusu", ["11 December 2026 in-person training · Host school announcement", "Präsenzschulung am 11. Dezember 2026 · Mitteilung der gastgebenden Schule"]],
  ["8 Mayıs 2026 yüz yüze eğitimi · Ev sahibi okulun duyurusu", ["8 May 2026 in-person training · Host school announcement", "Präsenzschulung am 8. Mai 2026 · Mitteilung der gastgebenden Schule"]],
  ["13 Mayıs 2026 yüz yüze eğitimi · Ev sahibi okulun duyurusu", ["13 May 2026 in-person training · Host school announcement", "Präsenzschulung am 13. Mai 2026 · Mitteilung der gastgebenden Schule"]],
  ['Sürdürülebilirlik ve Yeşil Dönüşüm Topluluğu · 28 Kasım çevrim içi eğitim', ['Sustainability and Green Transition Society · 28 November online training','Hochschulgruppe für Nachhaltigkeit und grüne Transformation · Online-Schulung am 28. November']],
  ['COP31 · RTÜK paneli · e-NetCoM basın yansıması', ['COP31 · RTÜK panel · e-NetCoM press coverage','COP31 · RTÜK-Podiumsdiskussion · Presseberichte zu e-NetCoM']],
  ['Arama özetiyle doğrulandı; tam metin erişimi kısıtlı', ['Verified from a search snippet; full-text access is restricted','Anhand eines Suchausschnitts bestätigt; Volltextzugriff eingeschränkt']],
  ['Bağlantı paylaşıldı; haber metni ayrıca doğrulanacak', ['Link supplied; the article text has not yet been verified','Link liegt vor; der Artikeltext wurde noch nicht überprüft']],
  ['↗ Farklı mecrada yeniden yayımlanan haber', ['↗ Republished by another outlet','↗ Von einem anderen Medium erneut veröffentlicht']]
]);
const section=/(<div id="newsList" class="press-archive-list">)[\s\S]*?(?=<\/div>\s*<div class="empty" id="empty")/;
const dom=new JSDOM(read('tr'));
const cards=[...dom.window.document.querySelectorAll('#newsList > .press-archive-card')];
if(!cards.length)throw new Error('The Turkish press archive contains no records');
function localCards(lang,L){
  return cards.map(card=>{
    const el=card.cloneNode(true);
    const tag=el.querySelector('.press-tag');
    if(!tag||!L[el.dataset.category])throw new Error('Invalid press category');
    tag.textContent=L[el.dataset.category];
    const a=el.querySelector('a.press-article-link');
    if(a)a.textContent=L.open;
    const p=el.querySelector('.press-pending');
    if(p)p.textContent=L.pending;
    const note=el.querySelector('.press-synd');
    if(note){
      const variant=notes.get(note.textContent.trim());
      // Leave any new note intact until an editorial translation is available.
      if(variant) note.textContent=variant[lang==='en'?0:1];
      else note.lang='tr';
    }
    // Publisher headlines are quoted verbatim, irrespective of UI language.
    el.querySelector('h3').lang=el.querySelector('h3').getAttribute('lang')||'tr';
    return el.outerHTML;
  }).join('\n');
}
let changed=[];
for(const lang of Object.keys(pages)){
  const before=read(lang),L=langData[lang];
  if(!section.test(before))throw new Error('Archive list markup not found: '+pages[lang]);
  let html=lang==='tr'?before:before.replace(section,(_,open)=>open+'\n'+localCards(lang,L)+'\n');
  html=html.replace(/(<span class="count" id="resultCount" aria-live="polite">)[^<]*/,(_,open)=>open+cards.length+' '+L.label)
    .replace(/(<p class="press-source-notice">)[^<]*/,(_,open)=>open+L.source)
    .replace(/(<nav class="feature-strip" aria-label=")[^"]+/,(_,open)=>open+L.nav)
    .replace(/(<div class="filters" role="group" aria-label=")[^"]+/,(_,open)=>open+L.cats)
    .replace(/(<nav class="langs" aria-label=")[^"]+/,(_,open)=>open+L.langs);
  if(lang!=='tr'){
    html=html.replace(/(<a class="(?:brand|back)" href=")\/(?:\?lang=(?:en|de))?(")/g,(_,a,b)=>a+'/?lang='+lang+b)
      .replace(/(<a class="source" href="\/ciktilar\.html)(?:\?lang=(?:en|de))?(#tv-yayginlastirma")/,(_,a,b)=>a+'?lang='+lang+b);
  }
  html=html.replace(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g,(tag,raw)=>{
    const data=JSON.parse(raw);
    if(data['@type']!=='CollectionPage')return tag;
    // Keep the detailed CollectionPage entry; the old bare version is redundant.
    if(!data.mainEntity)return '';
    data.mainEntity.numberOfItems=cards.length;
    return '<script type="application/ld+json">'+JSON.stringify(data).replaceAll('<','\\u003c')+'</script>';
  });
  if(html!==before){
    changed.push(pages[lang]);
    if(!process.argv.includes('--check'))fs.writeFileSync(path.join(publicDir,pages[lang]),html);
  }
}
dom.window.close();
if(changed.length&&process.argv.includes('--check'))throw new Error('Press archive sync needed: '+changed.join(', '));
console.log('TR/EN/DE press archive: '+cards.length+' records each'+(changed.length?' · updated '+changed.join(', '):' · already synchronized'));
