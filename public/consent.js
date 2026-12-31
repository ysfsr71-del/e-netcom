(() => {
 const id='G-9WNRHMJ93G', key='enetcom_analytics_consent_v2', previousKey='enetcom_analytics_consent_v1', academyKey='enetcom_academy_analytics_consent_v1', isAcademy=/^\/yesil-akademi\/$/.test(location.pathname);
 if(document.getElementById('analytics-consent')) return;
 function read(key){try{return JSON.parse(localStorage.getItem(key)||'null');}catch{return null;}}
 function getConsent(){
  const current=read(key);
  if(current?.value==='denied')return current;
  if(current?.value==='granted'){if(!isAcademy)return current;const a=read(academyKey);return ['granted','denied'].includes(a?.value)?a:null;}
  // The old notice only covered Google Analytics: honor refusals, but renew grants.
  return read(previousKey)?.value==='denied'?{value:'denied'}:null;
 }
 let consent=getConsent();
 const texts={
  tr:{title:'Analitik tercihiniz',body:'İzin verirseniz site kullanımını e-NetCoM istatistikleri ve Google Analytics ile ölçeriz. Bu ölçüm yalnızca onayınızdan sonra başlar. Reklam amaçlı izleme yapılmaz. Tercihinizi daha sonra değiştirebilirsiniz.',yes:'Analitiğe izin ver',no:'İzin verme',settings:'Analitik tercihleri'},
  en:{title:'Analytics preference',body:'With your permission, we measure site usage with e-NetCoM statistics and Google Analytics. Measurement begins only after you opt in. We do not track for advertising. You can change your preference later.',yes:'Allow analytics',no:'Do not allow',settings:'Analytics preferences'},
  de:{title:'Analyse-Einstellungen',body:'Mit Ihrer Einwilligung messen wir die Websitenutzung mit e-NetCoM-Statistiken und Google Analytics. Die Messung beginnt erst nach Ihrer Zustimmung. Es gibt kein Werbetracking. Sie können Ihre Wahl später ändern.',yes:'Analyse erlauben',no:'Nicht erlauben',settings:'Analyse-Einstellungen'}
 };
 if(isAcademy){
  texts.tr.body='İzin verirseniz test başlangıçları, soru seçenekleri ve doğruluk, test sonuçları, kaynak tıklamaları ve belge yazdırma isteği anonim tarayıcı kimliği ile e-NetCoM analitiğinde ölçülür. Adınız, serbest metin veya önceki ilerlemeniz gönderilmez. Google Analytics de yalnızca onayla çalışır; reklam takibi yapılmaz. Tercihinizi dilediğiniz zaman değiştirebilirsiniz.';
  texts.en.body='With your permission, e-NetCoM measures quiz starts, selected options and correctness, results, resource clicks and print requests using a pseudonymous browser identifier. Names, free text and previous progress are not uploaded. Google Analytics runs only after consent. No advertising tracking; change your choice at any time.';
  texts.de.body='Mit Ihrer Einwilligung misst e-NetCoM Quizstarts, Antwortoptionen und Richtigkeit, Ergebnisse, Quellenklicks und Druckanfragen mit einer pseudonymen Browserkennung. Namen, Freitext und frühere Lernfortschritte werden nicht übertragen. Google Analytics läuft nur mit Zustimmung. Keine Werbeverfolgung; die Wahl ist jederzeit änderbar.';
 }
 window.dataLayer=window.dataLayer||[];
 const gtag=window.gtag=window.gtag||function(){window.dataLayer.push(arguments);};
 const options={ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied'};
 gtag('consent','default',{...options,analytics_storage:'denied'});
 let gaPageSent=false;
 function start(){
  window.enetcomAnalytics?.begin();
  window['ga-disable-'+id]=false;
  gtag('consent','update',{...options,analytics_storage:'granted'});
  if(!window.__enetcomGAStarted){
   window.__enetcomGAStarted=true;
   let referrer='';
   try{referrer=new URL(document.referrer).origin;}catch{}
   const settings={page_location:location.origin+location.pathname,page_referrer:referrer};
   gtag('js',new Date());
   gtag('config',id,{...settings,send_page_view:false,allow_google_signals:false,allow_ad_personalization_signals:false});
   if(!gaPageSent){gaPageSent=true;gtag('event','page_view',settings);}
   const script=document.createElement('script');
   script.id='enetcom-google-tag';
   script.async=true;
   script.src='https://www.googletagmanager.com/gtag/js?id='+id;
   document.head.append(script);
  }
 }
 function stop(){
  window.enetcomAnalytics?.stop();
  window['ga-disable-'+id]=true;
  gtag('consent','update',{...options,analytics_storage:'denied'});
  document.cookie.split(';').forEach(c=>{
   const name=c.split('=')[0].trim();
   if(name.startsWith('_ga'))for(const domain of ['', ';domain='+location.hostname,';domain=.'+location.hostname])document.cookie=name+'=;max-age=0;path=/'+domain;
  });
 }
 function apply(){
  if(consent?.value==='granted')start();else stop();
  render();
 }
 function save(value){
  consent={value,at:new Date().toISOString()};
  try{localStorage.setItem(key,JSON.stringify(consent));if(isAcademy)localStorage.setItem(academyKey,JSON.stringify(consent));if(value==='denied')localStorage.removeItem(academyKey);}catch{}
  apply();
  button.focus();
 }
 const panel=document.createElement('section');
 panel.id='analytics-consent';
 panel.setAttribute('aria-labelledby','consent-title');
 panel.setAttribute('role','region');
 const button=document.createElement('button');
 button.type='button';
 button.id='analytics-preferences';
 button.setAttribute('aria-controls',panel.id);
 button.onclick=()=>{
  if(!panel.hidden&&consent){render();return;}
  render(true);
  panel.querySelector('button')?.focus();
 };
 const css=document.createElement('style');
 css.textContent='#analytics-consent[hidden]{display:none!important}#analytics-consent{position:fixed;z-index:9999;bottom:16px;left:16px;right:16px;max-width:620px;max-height:75vh;overflow:auto;box-sizing:border-box;padding:18px;border:1px solid #648e7c;border-radius:16px;background:#fff;color:#123e30;box-shadow:0 6px 30px #063f3233;font:14px/1.5 system-ui}#analytics-consent h2{font-size:18px;margin:0 0 8px}#analytics-consent button,#analytics-preferences{font:inherit;padding:10px 14px;border:1px solid #176b4d;border-radius:9px;background:#fff;color:#124b35;cursor:pointer;margin:4px}#analytics-consent button:focus-visible,#analytics-preferences:focus-visible{outline:3px solid #176b4d;outline-offset:3px}#analytics-preferences{font-size:12px}';
 document.head.append(css);
 document.body.append(panel);
 (document.querySelector('footer')||document.body).append(button);
 function mountPanel(){
  const d=isAcademy&&!panel.hidden?document.querySelector("dialog[open]"):null;
  const target=d||document.body;
  if(panel.parentNode!==target)target.append(panel);
 }
 function render(force=false){
  const t=texts[document.documentElement.dataset.lang||document.documentElement.lang]||texts.tr;
  button.textContent=t.settings;
  panel.hidden=!force&&!!consent;
  button.setAttribute('aria-expanded',String(!panel.hidden));
  mountPanel();
  panel.innerHTML='<h2 id="consent-title">'+t.title+'</h2><p>'+t.body+'</p>';
  for(const [label,value] of [[t.yes,'granted'],[t.no,'denied']]){
   const b=document.createElement('button');
   b.type='button';
   b.textContent=label;
   b.onclick=()=>save(value);
   panel.append(b);
  }
 }
 apply();
 if(isAcademy)new MutationObserver(mountPanel).observe(document.body,{subtree:true,attributes:true,attributeFilter:["open"]});
 new MutationObserver(()=>render(!panel.hidden)).observe(document.documentElement,{attributes:true,attributeFilter:['data-lang','lang']});
 window.addEventListener('storage',event=>{if([key,previousKey,academyKey,null].includes(event.key)){consent=getConsent();apply();}});
 window.addEventListener('pageshow',event=>{if(event.persisted){consent=getConsent();apply();}});
})();
