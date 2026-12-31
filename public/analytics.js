// One opt-in, first-party event stream used by the e-NetCoM administration panel.
(() => {
  'use strict';
  if (window.enetcomAnalytics) return;
  const endpoint = '/api/analytics/event';
  const path = location.pathname.replace(/\/index\.html$/, '/');
  const gallery = path === '/gallery.html';
  const academyPage = path === '/yesil-akademi/';
  const knownCampaigns = new Set(['ig','instagram','fb','facebook','youtube','yt','x','twitter','linkedin','tiktok','google','bing','yandex','duckduckgo']);
  const campaignValue = new URL(location.href).searchParams.getAll('utm_source');
  const campaignSource = campaignValue.length === 1 && knownCampaigns.has(campaignValue[0]) ? campaignValue[0] : '';
  const database = ['/veritabani.html', '/kaynaklar.html'].includes(path);
  const sectionOfPage = academyPage ? 'yesil-akademi' : database ? 'veritabani' : gallery ? 'galeri' :
    /\/(rehber|guide|ratgeber)\//.test(path) ? 'rehber' :
    path === '/egitimler.html' ? 'egitimler' : path === '/cop31.html' ? 'cop31' :
    /\/(basinda|press|presse)\.html$/.test(path) ? 'basinda' : '';
  const galleryKind = url => url.searchParams.get('view') === 'poster' ? 'program_afisi' : 'fotograf_galerisi';
  const cleanUrl = (value, referrer = false) => {
    try {
      const url = new URL(value, location.origin);
      if (!['https:', 'http:'].includes(url.protocol)) return '';
      if (referrer) return url.origin;
      return url.origin === location.origin ? url.pathname : url.origin;
    } catch { return ''; }
  };
  const referrer = document.referrer ? cleanUrl(document.referrer, true) || 'direct' : 'direct';
  const device = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent) ? 'mobile' : 'desktop';
  const lang = () => (document.documentElement.dataset.lang || document.documentElement.lang || 'tr').slice(0, 12);
  const keyVisitor = 'enetcom_a1_v';
  const keySession = 'enetcom_a2_session';
  const idleLimit = 30 * 60 * 1000;
  let enabled = false, visitorId, sessionId, started, lastLang, heartbeat, lastStoredAt, visibleSince, visibleMs = 0, pageHidden = false;
  let observer, languageObserver, pageviewSent = false;
  const seen = new Set();
  const id = () => window.crypto?.randomUUID?.() || Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
  const read = (type, key) => { try { return window[type].getItem(key); } catch { return null; } };
  const write = (type, key, value) => { try { window[type].setItem(key, value); } catch {} };
  const remove = (type, key) => { try { window[type].removeItem(key); } catch {} };
  const text = value => (value || '').trim().replace(/\s+/g, ' ').slice(0, 120);

  function send(type, details = {}, beacon = false) {
    if (!enabled || (pageHidden && type !== 'session_end')) return;
    const now = Date.now();
    if (type !== 'session_end') {
      if (now - lastStoredAt > idleLimit) { sessionId = id(); visibleMs = 0; visibleSince = document.hidden ? null : now; }
      lastStoredAt = now;
      write('sessionStorage', keySession, JSON.stringify({ visitorId, sessionId, at: now }));
    }
    const payload = JSON.stringify({
      type, measurementVersion: 2, visitorId, sessionId, path, referrer, lang: lang(), device,
      section: sectionOfPage, ...(campaignSource ? {campaignSource} : {}), ...details
    });
    try {
      if (beacon && navigator.sendBeacon?.(endpoint, new Blob([payload], {type:'application/json'}))) return;
      fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:payload,keepalive:true,cache:'no-store'}).catch(() => {});
    } catch {}
  }

  function academy(details) {
    if (!academyPage || !enabled || pageHidden || !visitorId) return false;
    try {
      const {language, ...event} = details || {};
      const payload=JSON.stringify({...event,bankVersion:document.documentElement.dataset.academyBank||"v8",consent:true,visitorId,eventId:id(),lang:language || lang(),device});
      fetch('/api/academy/event',{method:'POST',headers:{'Content-Type':'application/json'},body:payload,keepalive:true,cache:'no-store'}).catch(()=>{});
      return true;
    } catch { return false; }
  }

  function interaction(event) {
    if (!event.isTrusted) return;
    const element = event.target.closest?.('[data-city],a,button');
    const city = event.target.closest?.('#turkeyMapMount [data-city], #cityList [data-city]')?.dataset.city;
    if (city) return send('map_click', {section:'iller',target:city,meta:city});
    if (!element) return;
    const href = element.getAttribute('href');
    let url;
    if (href) { try { url = new URL(href, location.href); } catch {} }
    let section = database || element.closest('#veritabani,#localDbModal') ? 'veritabani' :
      element.closest('section[id]')?.id || sectionOfPage;
    const clickAction = element.getAttribute('onclick') || '';
    if (url?.origin === location.origin && url.pathname === '/gallery.html' &&
        (url.searchParams.has('city') || url.searchParams.get('view') === 'poster')) {
      // Never include arbitrary query values in event targets.
      return send('click',{section:section || 'iller',target:galleryKind(url)});
    }
    const directDownload = url && ['http:','https:'].includes(url.protocol) &&
      ((element.hasAttribute('download') && url.origin === location.origin) ||
       (url.origin === location.origin && /^\/api\/download(?:\/|$)/i.test(url.pathname)));
    if (directDownload) return send('download',{section,target:cleanUrl(url.href)});
    if (/\bplay(Content|PlaylistIndex)\b/.test(clickAction) ||
        element.matches('.press-video-btn,.media-choice') ||
        (url && /^(?:(?:www|m)\.)?(?:youtube\.com|youtu\.be|youtube-nocookie\.com)$/.test(url.hostname) &&
         (url.pathname === '/watch' || url.pathname.startsWith('/shorts/') || url.hostname === 'youtu.be'))) {
      const card = element.closest('article,.video,.card');
      const label = card?.querySelector('h3,h2')?.textContent || element.getAttribute('aria-label') ||
        element.getAttribute('title') || element.textContent;
      return send('video_open',{section:section || 'medya',target:text(label) || 'Video'});
    }
    if (section === 'veritabani') {
      let target;
      if (element.matches('#pages button,#localDbPagination button,nav[aria-label="Pagination"] a')) target = 'kaynak_sayfalama';
      else if (element.matches('#results a,#localDbResults a,#localDbModalContent a,.resource a,article a') && url) target = 'kaynak_baglantisi';
      else if (element.matches('#localDbResults button')) target = 'kaynak_detayi';
      else if (url?.pathname === '/kaynaklar.html') target = 'kaynak_dizini';
      else if (url?.pathname === '/veritabani.html') target = 'e_merkez_ac';
      if (target) return send('click',{section,target});
    }
    if (url?.origin === location.origin && url.pathname === '/veritabani.html') {
      return send('click',{section:'veritabani',target:'e_merkez_ac'});
    }
    if (url && /\.(pdf|zip|docx?|xlsx?)(?:$)/i.test(url.pathname)) {
      return send('click',{section,target:'belge_ac',meta:cleanUrl(url.href)});
    }
  }

  function change(event) {
    if (!event.isTrusted || !event.target.matches?.('#localDbType,#localDbTopic,#localDbLang,#type,#topic,#lang,#localDbSearch,#q')) return;
    if (!database && !event.target.closest('#veritabani')) return;
    // Never record free-form search terms or filter values.
    send('click',{section:'veritabani',target:event.target.matches('input')?'kaynak_arama':'kaynak_filtreleme'});
  }

  function pause() {
    clearInterval(heartbeat);
    if (visibleSince != null) visibleMs += Date.now() - visibleSince;
    visibleSince = null;
  }
  function resume() {
    pause();
    if (enabled && !pageHidden && !document.hidden) {
      visibleSince = Date.now();
      heartbeat = setInterval(() => send('session_heartbeat'), 90000);
    }
  }
  function begin() {
    if (enabled) return;
    enabled = true;
    pageHidden = false;
    visitorId = read('localStorage',keyVisitor) || id();
    write('localStorage',keyVisitor,visitorId);
    let previous;
    try { previous = JSON.parse(read('sessionStorage',keySession)); } catch {}
    visibleMs = 0;
    started = Date.now();
    sessionId = previous?.visitorId === visitorId && started - previous.at <= idleLimit ? previous.sessionId : id();
    lastStoredAt = started;
    lastLang = lang();
    if (!pageviewSent) {
      pageviewSent = true;
      const url = new URL(location.href);
      send('pageview', gallery ? {target:url.searchParams.has('city') ? galleryKind(url) : 'galeri_dizini'} : {});
    }
    if (academyPage) {
      const params=new URL(location.href).searchParams;
      academy({type:'visit',group:params.get('academy_group')||'',phase:params.get('academy_phase')||''});
    }
    send('language',{meta:lastLang});
    languageObserver = new MutationObserver(() => {
      const next = lang();
      if (next !== lastLang) { lastLang = next; send('language',{meta:next}); }
    });
    languageObserver.observe(document.documentElement,{attributes:true,attributeFilter:['data-lang','lang']});
    if ('IntersectionObserver' in window) {
      observer = new IntersectionObserver(entries => {
        for (const entry of entries) {
          const section = entry.target.id;
          if (!entry.isIntersecting || seen.has(section)) continue;
          seen.add(section);
          send('section_view',{section});
        }
      },{rootMargin:'0px 0px -20% 0px',threshold:.05});
      document.querySelectorAll('section[id],main[id]').forEach(el => observer.observe(el));
    }
    resume();
  }
  function stop() {
    enabled = false;
    pause();
    observer?.disconnect();
    languageObserver?.disconnect();
    remove('localStorage',keyVisitor);
    remove('sessionStorage',keySession);
    remove('sessionStorage','enetcom_a1_s');
    remove('sessionStorage',keyVisitor);
  }

  document.addEventListener('click', interaction, true);
  document.addEventListener('change', change, true);
  document.addEventListener('visibilitychange', resume);
  window.addEventListener('pagehide', () => {
    if (pageHidden) return;
    pause();
    send('session_end',{meta:String(Math.round(visibleMs/1000))},true);
    visibleMs = 0;
    pageHidden = true;
  });
  window.addEventListener('pageshow', e => {
    if (!e.persisted) return;
    // Same document restored by BFCache: resume heartbeat, not an extra pageview.
    pageHidden = false;
    resume();
  });
  window.enetcomAnalytics = Object.freeze({begin,stop,academy,academyEnabled:()=>academyPage&&enabled&&!pageHidden});
})();
