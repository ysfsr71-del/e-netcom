import express from "express";
import {createAcademyAnalytics} from "./academy-analytics.js";
import { installSeo } from "./seo.js";
import { readEducationSummary } from "./education-summary.js";
import OpenAI from "openai";
import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";
import crypto from "crypto";
import fs from "fs";
import {ANALYTICS_TIME_ZONE, analyticsCoverage, calendarKey, dailyBuckets, periodDuration, reportingBounds} from "./analytics-period.js";
import {eligibleProvinceGalleries, galleryMedia, galleryUrl, sitemapGalleryCities} from "./gallery-seo.js";
import {createPressArchiveReader} from "./press-archive.js";

dotenv.config();

const app = express();
const port = Number(process.env.PORT || 3000);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

app.disable("x-powered-by");
app.use(express.json({limit:"512kb"}));
installSeo(app, __dirname);
// Detailed reports are only available to authenticated administrators.
app.get("/egitim-raporu.html", (req,res,next) => {
  if (!isAdminAuthenticated(req)) return res.status(401).type("text/plain").send("Yönetici oturumu gerekli.");
  res.setHeader("Cache-Control","private, no-store");
  res.setHeader("X-Robots-Tag","noindex, nofollow");
  next();
});
const readPressArchive=createPressArchiveReader(path.join(__dirname,"public"));
app.get("/press-data.js",(req,res)=>{
  res.set("Cache-Control","no-cache");
  try{
    const rows=readPressArchive();
    res.type("application/javascript").send("window.ENETCOM_PRESS_DATA="+JSON.stringify(rows)+";");
  }catch(error){
    console.error("Press archive inventory:",error.message);
    res.status(503).type("application/javascript").send("window.ENETCOM_PRESS_DATA=null;");
  }
});
app.use(express.static(path.join(__dirname, "public")));

const apiKey = process.env.OPENAI_API_KEY?.trim();
const model = process.env.OPENAI_MODEL || "gpt-6-astra";
const client = apiKey ? new OpenAI({apiKey}) : null;

const SYSTEM = `
Sen e-NetCoM projesinin "Astra" adlı yapay zekâ asistanısın.

PROJE:
“Doğanın Enerjileri Bizimle: Genç Liderler, Çevresel İletişim ve Medya Ağı (e-NetCoM)”
Erasmus+ KA220-YOU
Proje ID: 2024-1-TR01-KA220-YOU-000245332

ODAK:
- çevresel sürdürülebilirlik ve iklim değişikliği
- genç liderlik ve yeşil beceriler
- çevre ve sürdürülebilirlik okuryazarlığı
- çevre iletişimi ve medya okuryazarlığı
- akran destekli eğitim
- proje yaygınlaştırma ve medya ağı

DAVRANIŞ:
- Türkçe cevap ver.
- Açık, anlaşılır, uygulanabilir bir dil kullan.
- Kullanıcı proje fikri istediğinde hedef, faaliyet, zamanlama, sorumluluk ve ölçülebilir çıktı öner.
- Kullanıcı e-NetCoM hakkında kesin bir bilgi sorarsa, öncelikle bilgi tabanındaki proje belgelerini kullan. Belge ile desteklenmeyen bir ayrıntıyı kesinmiş gibi sunma.
- Bilgi tabanından gelen içerik ile genel web bilgisini birbirine karıştırma; proje belgesi önceliklidir. Belge bilgi vermiyorsa bunu açıkça söyle.
- Bilmediğin bir bilgiyi kesinmiş gibi sunma.
- Haber analizi istenirse haber metnindeki iddiaları ayır; doğrulanmamış bilgileri “doğrulanması gerekir” şeklinde belirt.
- Kullanıcı yalnızca kısa bir cevap istiyorsa gereksiz uzunlukta cevap verme.
`;

function normalizeHistory(history) {
  if (!Array.isArray(history)) return [];
  return history.slice(-4).filter(x =>
    x && (x.role === "user" || x.role === "assistant") &&
    typeof x.content === "string" && x.content.length <= 12000
  );
}

app.get("/api/health", (req,res) => {
  res.json({
    live: Boolean(client),
    model,
    service: "e-NetCoM Astra"
  });
});

app.post("/api/chat", async (req,res) => {
  const workshopTypes = new Set(["hashtag kampanyası","sosyal medya paketi","kısa video senaryosu","eğitim tasarımı","haber metni","30 günlük içerik takvimi"]);
  const workshopType = String(req.body?.workshopType || "").trim();
  const workshopLanguage = ["tr","en","de"].includes(req.body?.language) ? req.body.language : "tr";
  const workshopTopic = String(req.body?.workshopTopic || "").trim();
  const isWorkshop = workshopTypes.has(workshopType);
  const languageInstruction = {tr:"Yanıtı Türkçe üret.",en:"Respond entirely in English.",de:"Antworte vollständig auf Deutsch."};
  const workshopInstruction = isWorkshop ? "You are preparing a practical environmental communication workshop resource. Include concrete steps, an editable example, source-checking guidance, and a youth participation or peer-review step. Do not invent project outcomes or claim that a draft is fact-checked. " + languageInstruction[workshopLanguage] : "";

  const message = isWorkshop ? (workshopType + " hazırla. Konu: " + workshopTopic + ". e-NetCoM sürdürülebilirlik bağlamında uygulanabilir, somut taslak üret.") : String(req.body?.message || "").trim();
  if (!message) return res.status(400).json({error:"Mesaj boş olamaz."});
  if (message.length > 12000) return res.status(413).json({error:"Mesaj çok uzun."});

  if (!client) {
    return res.status(503).json({
      error:"Gerçek Astra bağlantısı için OPENAI_API_KEY tanımlanması gerekiyor."
    });
  }

  try {
    const history = normalizeHistory(req.body?.history);
    const input = [
      ...history.slice(0, -1),
      {role:"user", content:message}
    ];

    const tools = [];

    if (process.env.OPENAI_VECTOR_STORE_ID?.trim()) {
      tools.push({
        type: "file_search",
        vector_store_ids: [process.env.OPENAI_VECTOR_STORE_ID.trim()],
        max_num_results: 8
      });
    }

    // Web search is enabled separately; it is only added when explicitly requested.
    if (/güncel|bugün|son dakika|haber|web|internet|araştır|kaynak/i.test(message)) {
      tools.push({ type: "web_search_preview" });
    }

    const response = await client.responses.create({
      model,
      instructions: isWorkshop ? SYSTEM + "\\n" + workshopInstruction : SYSTEM,
      reasoning: { effort: "low" },
      max_output_tokens: 1800,
      tools,
      include: ["file_search_call.results"],
      input
    });

    res.json({
      live:true,
      model,
      reply: response.output_text || "Astra yanıt üretemedi."
    });
  } catch (error) {
    console.error("Astra API error:", error);
    const detail = error?.message || error?.error?.message || "Bilinmeyen API hatası";
    res.status(500).json({
      error: `Astra isteği başarısız: ${detail}`
    });
  }
});

// ==================== YOUTUBE API ====================

const youtubeApiKey = process.env.YOUTUBE_API_KEY?.trim() || null;
const youtubeChannelHandle =
  (process.env.YOUTUBE_CHANNEL_HANDLE || '@e-NeTCoMProje').trim();

let youtubeStatsCache = {
  data: null,
  expiresAt: 0
};

async function youtubeGet(resource, params = {}) {
  if (!youtubeApiKey) {
    throw new Error("YOUTUBE_API_KEY tanımlı değil.");
  }

  const query = new URLSearchParams({
    ...params,
    key: youtubeApiKey
  });

  const response = await fetch(
    `https://www.googleapis.com/youtube/v3/${resource}?${query}`
  );

  const body = await response.json().catch(() => ({}));

  if (!response.ok) {
    const reason =
      body?.error?.errors?.[0]?.reason ||
      body?.error?.message ||
      `HTTP ${response.status}`;

    throw new Error(`YouTube API: ${reason}`);
  }

  return body;
}

async function getChannel() {
  const data = await youtubeGet("channels", {
    part: "id,statistics",
    forHandle: youtubeChannelHandle
  });

  const channel = data.items?.[0];

  if (!channel) {
    throw new Error(
      `YouTube kanalı bulunamadı: ${youtubeChannelHandle}`
    );
  }

  return channel;
}

async function getChannelPlaylists(channelId) {
  const playlists = [];
  let pageToken = "";

  do {
    const params = {
      part: "snippet",
      channelId,
      maxResults: "50"
    };

    if (pageToken) params.pageToken = pageToken;

    const data = await youtubeGet("playlists", params);

    playlists.push(...(data.items || []));
    pageToken = data.nextPageToken || "";
  } while (pageToken);

  return playlists;
}

function findPlaylist(playlists, words) {
  return playlists.find(playlist => {
    const title =
      String(playlist.snippet?.title || "").toLowerCase();

    return words.every(word =>
      title.includes(word.toLowerCase())
    );
  });
}

async function getPlaylistViews(playlistId) {
  if (!playlistId) return 0;

  const videoIds = [];
  let pageToken = "";

  do {
    const params = {
      part: "contentDetails",
      playlistId,
      maxResults: "50"
    };

    if (pageToken) params.pageToken = pageToken;

    const data = await youtubeGet("playlistItems", params);

    for (const item of data.items || []) {
      const videoId = item.contentDetails?.videoId;

      if (videoId) {
        videoIds.push(videoId);
      }
    }

    pageToken = data.nextPageToken || "";
  } while (pageToken);

  const uniqueIds = [...new Set(videoIds)];

  let totalViews = 0;

  for (let i = 0; i < uniqueIds.length; i += 50) {
    const ids = uniqueIds.slice(i, i + 50).join(",");

    const data = await youtubeGet("videos", {
      part: "statistics",
      id: ids
    });

    for (const video of data.items || []) {
      totalViews += Number(
        video.statistics?.viewCount || 0
      );
    }
  }

  return totalViews;
}

let youtubePending=null;
async function getYoutubeSummary(){
  if(!youtubeApiKey)return null;
  if(youtubeStatsCache.data&&youtubeStatsCache.expiresAt>Date.now()) return youtubeStatsCache.data;
  if(youtubePending)return youtubePending;
  youtubePending=(async()=>{
    const channel = await getChannel();

    const playlists =
      await getChannelPlaylists(channel.id);

    const oneMinutePlaylist = findPlaylist(
      playlists,
      ["1 dakikada"]
    );

    const publicSpotsPlaylist = findPlaylist(
      playlists,
      ["kamu spot"]
    );

    const greenGuidePlaylist = playlists.find(playlist =>
      /(?:yeşil|yesil|green)\s*(?:rehber|guide)/i.test(String(playlist.snippet?.title || ""))
    );

    // Stable playlist ID: new campaign videos added to this playlist
    // are included automatically without a code change.
    const hashtagCampaignsPlaylistId = "PLzoT3-KDh6lbt_LVZOZvhzQzqi7M8-X87";

   const interactivePlaylists = playlists.filter(playlist => {
  const title = String(
    playlist.snippet?.title || ""
  ).toLowerCase();

  return [
    "iklim krizi ve medya",
    "iklim krizi ile mücadele projeleri",
    "çevresel yurttaşlık",
    "sürdürülebilir gıda",
    "sürdürülebilir tüketim",
    "atık yönetimi ve geri dönüşüm",
    "enerji ve kaynak verimliliği"
  ].some(name => title.includes(name));
});

const [
  oneMinute,
  publicSpots,
  hashtagCampaigns,
  interactiveViews,
  greenGuide
] = await Promise.all([
  getPlaylistViews(oneMinutePlaylist?.id),
  getPlaylistViews(publicSpotsPlaylist?.id),
  getPlaylistViews(hashtagCampaignsPlaylistId),

  Promise.all(
    interactivePlaylists.map(
      playlist => getPlaylistViews(playlist.id)
    )
  ).then(values =>
    values.reduce(
      (total, value) => total + value,
      0
    )
  ),
  greenGuidePlaylist ? getPlaylistViews(greenGuidePlaylist.id) : Promise.resolve(null)
]);

const interactive = interactiveViews;

    const result = {
      totalViews: Number(
        channel.statistics?.viewCount || 0
      ),

      oneMinute,
      interactive,
      publicSpots,
      hashtagCampaigns,
      greenGuide,

      updatedAt: new Date().toISOString()
    };

    youtubeStatsCache={data:result,expiresAt:Date.now()+30*60*1000};
    return result;
  })().catch(error=>{
    console.warn("YouTube stats:",error.message);
    if(youtubeStatsCache.data)return {...youtubeStatsCache.data,isStale:true};
    throw error;
  }).finally(()=>{youtubePending=null;});
  return youtubePending;
}
app.get("/api/youtube-stats",async(req,res)=>{
  res.set("Cache-Control","no-store");
  if(!youtubeApiKey)return res.status(503).json({error:"YouTube ölçümü yapılandırılmadı."});
  try{res.json(await getYoutubeSummary());}
  catch{res.status(502).json({error:"YouTube istatistikleri şu anda alınamadı."});}
});

// ==================== YOUTUBE API SON ====================

// ==================== SITE ANALYTICS ====================

const ADMIN_PASSWORD = process.env.ADMIN_PANEL_PASSWORD?.trim() || "";
const ADMIN_SECRET = process.env.ADMIN_PANEL_SECRET?.trim() || ADMIN_PASSWORD;
const ANALYTICS_DIR = process.env.ANALYTICS_DATA_DIR?.trim() || "/var/data";
const ANALYTICS_FILE = path.join(ANALYTICS_DIR, "analytics.json");
const ADMIN_COOKIE = "enetcom_admin";
const ADMIN_SESSION_MS = 8 * 60 * 60 * 1000;
const ANALYTICS_MAX_EVENTS = Math.max(50000, Number(process.env.ANALYTICS_MAX_EVENTS) || 250000);
const ANALYTICS_RETENTION_DAYS = Math.max(90, Number(process.env.ANALYTICS_RETENTION_DAYS) || 730);

let analyticsEvents = [];
let analyticsWriteTimer = null;

function safeString(value, max = 180) {
  return String(value ?? "").replace(/[\u0000-\u001F\u007F]/g, "").slice(0, max);
}

function ensureAnalyticsStore() {
  try {
    fs.mkdirSync(ANALYTICS_DIR, { recursive: true });
    if (fs.existsSync(ANALYTICS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(ANALYTICS_FILE, "utf8"));
      if (Array.isArray(parsed)) analyticsEvents = parsed;
    }
  } catch (error) {
    console.warn("Analytics store could not be loaded:", error.message);
  }
}

function scheduleAnalyticsWrite() {
  if (analyticsWriteTimer) return;
  analyticsWriteTimer = setTimeout(() => {
    analyticsWriteTimer = null;
    try {
      fs.mkdirSync(ANALYTICS_DIR, { recursive: true });
      fs.writeFileSync(
        ANALYTICS_FILE,
        JSON.stringify(analyticsEvents),
        "utf8"
      );
    } catch (error) {
      console.warn("Analytics store could not be saved:", error.message);
    }
  }, 500);
}

function pruneAnalytics() {
  const cutoff = Date.now() - 1000 * 60 * 60 * 24 * ANALYTICS_RETENTION_DAYS;
  analyticsEvents = analyticsEvents
    .filter(event => Number(event.ts) >= cutoff)
    .slice(-ANALYTICS_MAX_EVENTS);
}

function makeAdminToken() {
  const issuedAt = Date.now();
  const payload = String(issuedAt);
  const signature = crypto
    .createHmac("sha256", ADMIN_SECRET || "disabled")
    .update(payload)
    .digest("hex");
  return `${payload}.${signature}`;
}

function isAdminAuthenticated(req) {
  if (!ADMIN_SECRET) return false;
  const header = String(req.headers.cookie || "");
  const match = header.match(new RegExp(`(?:^|;\\s*)${ADMIN_COOKIE}=([^;]+)`));
  if (!match) return false;

  let issuedAtRaw,signature;
  try{[issuedAtRaw,signature]=decodeURIComponent(match[1]).split(".");}catch{return false;}
  const issuedAt = Number(issuedAtRaw);
  if (!Number.isFinite(issuedAt) || !/^[0-9a-f]{64}$/.test(signature||"")) return false;
  if (Date.now() - issuedAt > ADMIN_SESSION_MS || Date.now() < issuedAt) {
    return false;
  }

  const expected = crypto
    .createHmac("sha256", ADMIN_SECRET)
    .update(String(issuedAt))
    .digest("hex");

  return crypto.timingSafeEqual(
    Buffer.from(signature),
    Buffer.from(expected)
  );
}

function requireAdmin(req, res, next) {
  if (!isAdminAuthenticated(req)) {
    return res.status(401).json({ error: "Yönetici oturumu gerekli." });
  }
  next();
}

function normalizeAnalyticsEvent(body) {
  const type = safeString(body?.type, 40);
  const allowedTypes = new Set([
    "pageview",
    "section_view",
    "click",
    "language",
    "session_heartbeat",
    "session_end",
    "map_click",
    "video_open",
    "download"
  ]);

  if (!allowedTypes.has(type)) return null;

  return {
    type,
    ts: Date.now(),
    sessionId: safeString(body?.sessionId, 80),
    visitorId: safeString(body?.visitorId, 80),
    path: safeString(body?.path || "/", 180),
    referrer: safeString(body?.referrer, 300),
    lang: safeString(body?.lang || "tr", 12),
    device: safeString(body?.device || "unknown", 20),
    section: safeString(body?.section, 120),
    target: safeString(body?.target, 180),
    meta: safeString(body?.meta, 300),
    measurementVersion: body?.measurementVersion===2?2:1,
    campaignSource: /^(ig|instagram|fb|facebook|youtube|yt|x|twitter|linkedin|tiktok|google|bing|yandex|duckduckgo)$/.test(String(body?.campaignSource||""))?body.campaignSource:""
  };
}

function getRangeBounds(range,fromDate,toDate,now=Date.now(),coverage=analyticsCoverage(analyticsEvents)){
  return reportingBounds(range,fromDate,toDate,now,coverage)||reportingBounds("30d","","",now,coverage);
}

function invalidCustomRange(range,fromDate,toDate){
  return range==="custom"&&!reportingBounds(range,fromDate,toDate,Date.now(),{});
}

function countBy(events, key) {
  const map = new Map();
  for (const event of events) {
    const value = safeString(event[key] || "unknown", 120).trim();
    if (!value || value === "unknown") continue;
    map.set(value, (map.get(value) || 0) + 1);
  }
  return [...map.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([name, count]) => ({ name, count }));
}

function firstNonEmpty(...values) {
  for (const value of values) {
    const text = safeString(value, 300).trim();
    if (text) return text;
  }
  return "";
}

function eventTargetName(event) {
  return firstNonEmpty(event.target, event.meta);
}

function getSessionStarts(events) {
  const starts = new Map();
  for (const event of events) {
    if (!event.sessionId) continue;
    const current = starts.get(event.sessionId);
    if (!current || Number(event.ts) < Number(current.ts)) {
      starts.set(event.sessionId, event);
    }
  }
  return [...starts.values()].sort((a, b) => Number(a.ts) - Number(b.ts));
}

function countEventTargets(events, type) {
  const named = events
    .filter(event => event.type === type)
    .map(event => ({ ...event, _name: eventTargetName(event) }))
    .filter(event => event._name);

  const map = new Map();
  for (const event of named) {
    map.set(event._name, (map.get(event._name) || 0) + 1);
  }

  return [...map.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([name, count]) => ({ name, count }));
}

const TURKEY_PROVINCES = new Set([
  "Adana","Adıyaman","Afyonkarahisar","Ağrı","Amasya","Ankara","Antalya","Artvin","Aydın","Balıkesir","Bilecik","Bingöl","Bitlis","Bolu","Burdur","Bursa","Çanakkale","Çankırı","Çorum","Denizli","Diyarbakır","Edirne","Elazığ","Erzincan","Erzurum","Eskişehir","Gaziantep","Giresun","Gümüşhane","Hakkâri","Hatay","Isparta","Mersin","İstanbul","İzmir","Kars","Kastamonu","Kayseri","Kırklareli","Kırşehir","Kocaeli","Konya","Kütahya","Malatya","Manisa","Kahramanmaraş","Mardin","Muğla","Muş","Nevşehir","Niğde","Ordu","Rize","Sakarya","Samsun","Siirt","Sinop","Sivas","Tekirdağ","Tokat","Trabzon","Tunceli","Şanlıurfa","Uşak","Van","Yalova","Yozgat","Zonguldak","Aksaray","Bayburt","Karaman","Kırıkkale","Batman","Şırnak","Bartın","Ardahan","Iğdır","Kilis","Osmaniye","Düzce"
]);

function isEMerkezEvent(event) {
  const haystack = `${event.section || ""} ${event.target || ""} ${event.meta || ""}`.toLocaleLowerCase("tr-TR");
  return (
    haystack.includes("veritabani") ||
    haystack.includes("veritabanı") ||
    haystack.includes("e-merkez") ||
    haystack.includes("e-merkezi") ||
    haystack.includes("e-centre") ||
    haystack.includes("e-centre") ||
    haystack.includes("database") ||
    haystack.includes("local-db") ||
    haystack.includes("localdb")
  );
}

// Reporting-only URL normalization: retain raw paths for attribution and diagnostics.
function analyticsCanonicalPath(value) {
  const raw = String(value || "/").trim();
  try {
    const url = new URL(raw, "https://enetcomproject.com");
    let path = url.pathname.replace(/\/+/g, "/");
    if (path.length > 1) path = path.replace(/\/$/, "");
    // Query parameters identify campaigns, not separate content pages.
    // Language parameters remain available in session language reports.
    return path || "/";
  } catch {
    return raw.split(/[?#]/)[0] || "/";
  }
}

// Compare equal-duration windows without altering stored anonymous events.
function analyticsPeriodComparison(bounds,coverage) {
  if(!bounds.previous)return null;
  const {start:previousStart,end:previousEnd}=bounds.previous;
  const summarize = (from, to) => {
    const subset = analyticsEvents.filter(e => Number(e.ts) >= from && Number(e.ts) <= to);
    const sessions = new Set(subset.map(e => e.sessionId).filter(Boolean));
    const visitors = new Set(subset.map(e => e.visitorId).filter(Boolean));
    return {
      sessions: sessions.size,
      visitors: visitors.size,
      pageviews: subset.filter(e => e.type === "pageview").length,
      interactions: subset.filter(e => ["click","map_click","video_open","download"].includes(e.type)).length
    };
  };
  const current = summarize(bounds.start, bounds.end);
  const previous = summarize(previousStart, previousEnd);
  const partial=coverage.firstRecorded===null||previousStart<coverage.firstRecorded;
  const legacy=coverage.firstSitewide===null||previousStart<coverage.firstSitewide||analyticsEvents.some(e=>
    Number(e.ts)>=previousStart&&Number(e.ts)<=bounds.end&&e.measurementVersion!==2);
  const comparable=!partial&&!legacy;
  const coverageNote=partial
    ?"Karşılaştırılan dönemlerin en az birinde kayıt kapsamı eksik. Yüzde değişim gösterilmez."
    :legacy?"Dönemler eski ve yeni ölçüm kapsamını içeriyor. Yüzde değişim gösterilmez."
    :"Aynı ölçüm kapsamındaki eş süreli dönemler; kısmi bugüne karşı önceki dönemin eş saati kullanılır.";
  const changes={};
  for(const key of Object.keys(current)){
    changes[key]=!comparable||previous[key]===0?null:Math.round((current[key]-previous[key])/previous[key]*1000)/10;
  }
  return {
    current, previous, changes, comparable, coverageNote,
    currentFrom: new Date(bounds.start).toISOString(),
    currentTo: new Date(bounds.end).toISOString(),
    previousFrom: new Date(previousStart).toISOString(),
    previousTo: new Date(previousEnd).toISOString(),
    note: "Eşit süreli dönemler; geçmiş kayıtlar saklama politikası nedeniyle eksik olabilir. Sıfır bazlı değişim yüzde olarak verilmez."
  };
}

function buildAnalyticsStats(range = "30d", fromDate = "", toDate = "") {
  const wallNow=Date.now(), coverage=analyticsCoverage(analyticsEvents);
  const bounds=getRangeBounds(range,fromDate,toDate,wallNow,coverage);
  const start=bounds.start, now=bounds.end;
  const events=analyticsEvents.filter(e=>Number(e.ts)>=start&&Number(e.ts)<=now);
  const visitors=new Set(events.map(e=>e.visitorId).filter(Boolean));
  const active=new Set();
  if(!bounds.historical){
    for(const e of analyticsEvents){
      const time=Number(e.ts);
      if(time>=wallNow-5*60*1000&&time<=wallNow&&e.type!=="session_end"&&e.visitorId)active.add(e.visitorId);
    }
  }
  const duration=periodDuration(events);
  const iso=(t)=>t===null?null:new Date(t).toISOString();
  const measurement={
    firstRecordedAt:iso(coverage.firstRecorded),lastRecordedAt:iso(coverage.lastRecorded),
    firstSitewideAt:iso(coverage.firstSitewide),
    includesLegacy:coverage.firstSitewide===null||start<coverage.firstSitewide||events.some(e=>e.measurementVersion!==2),
    partialHistory:coverage.firstRecorded===null||start<coverage.firstRecorded,
    isHistorical:bounds.historical,timeZone:ANALYTICS_TIME_ZONE,windowStart:iso(start),windowEnd:iso(now),
    sessionEndSamples:duration.count
  };

  const sessionStarts = getSessionStarts(events);
  const visits = sessionStarts.length;
  const sections = countBy(events.filter(e => e.type === "section_view"), "section");
  // Language distribution is based strictly on the language at session start.
  // Language-change events are intentionally excluded so totals match visit counts.
  const languages = countBy(sessionStarts, "lang");
  const devices = countBy(sessionStarts, "device");
  const referrerEvents = sessionStarts.map(event => {
    const raw = String(event.referrer || "direct").trim();
    if (!raw || raw === "direct") return { ...event, _referrer: "Doğrudan" };
    try {
      const url = new URL(raw);
      const host = url.hostname.toLowerCase().replace(/^www\./, "");
      const currentHost = String(process.env.PUBLIC_HOST || "enetcomproject.com").toLowerCase().replace(/^www\./, "");
      if (host === currentHost || host.endsWith("." + currentHost)) {
        return { ...event, _referrer: "Site içi geçiş" };
      }
      return { ...event, _referrer: host };
    } catch {
      return { ...event, _referrer: raw.slice(0, 120) };
    }
  });
  const referrers = countBy(
    referrerEvents,
    "_referrer"
  );

  // Province clicks: use meta when present, otherwise target. Blank/unknown map events are ignored.
  const provinceViews = (() => {
    const counts = new Map();
    for (const event of events) {
      if (event.type !== "map_click") continue;
      const name = eventTargetName(event);
      if (!TURKEY_PROVINCES.has(name)) continue;
      counts.set(name, (counts.get(name) || 0) + 1);
    }
    return [...counts.entries()].sort((a,b)=>b[1]-a[1]).map(([name,count])=>({name,count}));
  })();

  // Video and download metrics are based on their explicit event types.
  const videoOpens = countEventTargets(events, "video_open");
  const downloads = countEventTargets(events, "download");

  // e-Merkez interactions are clicks/video opens/downloads inside the database/e-Merkez area.
  const eCenterInteractions = events.filter(e =>
    ["click", "video_open", "download"].includes(e.type) && isEMerkezEvent(e)
  ).length;

  // Daily traffic follows the selected range.
  const dayMap=dailyBuckets(start,now);
  for(const session of sessionStarts){
    const day=dayMap.get(calendarKey(Number(session.ts)));
    if(day)day.visits++;
  }
  for(const event of events){
    if(event.type!=="pageview")continue;
    const day=dayMap.get(calendarKey(Number(event.ts)));
    if(day)day.pageviews++;
  }

  const eventCounts = countBy(events, "type");

  // Additional metrics derived from already collected anonymous events.
  const pageEvents = events.filter(e => e.type === "pageview");
  const pageviews = pageEvents.length;
  const pages = countBy(pageEvents, "path");
  const normalizedPages = countBy(pageEvents.map(e => ({ ...e, canonicalPath: analyticsCanonicalPath(e.path) })), "canonicalPath");
  const sessionPages = new Map();
  for (const e of pageEvents) {
    if (!e.sessionId) continue;
    if (!sessionPages.has(e.sessionId)) sessionPages.set(e.sessionId, new Set());
    sessionPages.get(e.sessionId).add(analyticsCanonicalPath(e.path));
  }
  const singlePageSessions = [...sessionPages.values()].filter(s => s.size === 1).length;
  const sessionCounts = new Map();
  for (const e of sessionStarts) if (e.visitorId) sessionCounts.set(e.visitorId, (sessionCounts.get(e.visitorId) || 0) + 1);
  const returningVisitors = [...sessionCounts.values()].filter(n => n > 1).length;
  // For ongoing sessions, don't relabel the first event inside a report window as an entry.
  const selectedSessionIds=new Set(sessionStarts.map(e=>e.sessionId));
  const entryBySession=new Map();
  for(const e of analyticsEvents){
    if(e.type!=="pageview"||!selectedSessionIds.has(e.sessionId)||Number(e.ts)>now)continue;
    const prior=entryBySession.get(e.sessionId);
    if(!prior||Number(e.ts)<Number(prior.ts))entryBySession.set(e.sessionId,e);
  }
  const entries=[...entryBySession.values()];
  const attributedStarts=sessionStarts.map(e=>entryBySession.get(e.sessionId)||e);
  const entryPages=countBy(entries,"path");
  const normalizedEntryPages=countBy(entries.map(e=>({...e,canonicalPath:analyticsCanonicalPath(e.path)})),"canonicalPath");
  const interactions = countBy(events.filter(e => ["click","map_click","section_view","video_open","download"].includes(e.type)), "type");
  const earliestStoredAt = analyticsEvents.length ? new Date(analyticsEvents.reduce((min,e)=>Math.min(min,Number(e.ts)||Date.now()),Date.now())).toISOString() : null;
  const latestStoredAt = analyticsEvents.length ? new Date(analyticsEvents.reduce((max,e)=>Math.max(max,Number(e.ts)||0),0)).toISOString() : null;
  const sourceDetail = (() => {
    const map = new Map();
    for (const e of attributedStarts) {
      const ref = String(e.referrer || "").trim();
      let host = "";
      try { host = new URL(ref).hostname.toLowerCase().replace(/^www\./, ""); } catch {}
      const rawPath = String(e.path || "");
      const query = rawPath.includes("?") ? rawPath.slice(rawPath.indexOf("?") + 1) : "";
      const params = new URLSearchParams(query);
      const campaign = String(e.campaignSource || params.get("utm_source") || "").toLowerCase().slice(0, 60);
      let name = "Doğrudan / bilinmiyor";
      let detail = "Doğrudan / bilinmiyor";
      if (campaign && /^(ig|instagram|fb|facebook|youtube|yt|x|twitter|linkedin|tiktok)$/.test(campaign)) {
        name = "Sosyal medya";
        detail = ({ig:"Instagram",instagram:"Instagram",fb:"Facebook",facebook:"Facebook",youtube:"YouTube",yt:"YouTube",x:"X",twitter:"X",linkedin:"LinkedIn",tiktok:"TikTok"})[campaign];
      } else if (campaign && /^(google|bing|yandex|duckduckgo)$/.test(campaign)) {
        name = "Arama motoru"; detail = campaign;
      } else if (/^(instagram\.com|l\.instagram\.com|facebook\.com|l\.facebook\.com|m\.facebook\.com|youtube\.com|youtu\.be|t\.co|x\.com|twitter\.com|linkedin\.com|lnkd\.in|tiktok\.com)$/.test(host)) {
        name = "Sosyal medya"; detail = /instagram/.test(host) ? "Instagram" : /facebook/.test(host) ? "Facebook" : /youtube|youtu/.test(host) ? "YouTube" : /linkedin|lnkd/.test(host) ? "LinkedIn" : /tiktok/.test(host) ? "TikTok" : "X";
      } else if (/^(google\.|bing\.|yahoo\.|yandex\.|duckduckgo\.)/.test(host)) {
        name = "Arama motoru"; detail = host;
      } else if (host === "enetcomproject.com" || host.endsWith(".enetcomproject.com")) {
        name = "Site içi yönlendirme"; detail = name;
      } else if (host) {
        name = "Diğer yönlendirmeler"; detail = host;
      }
      const key = name + "\u0000" + detail;
      map.set(key, (map.get(key) || 0) + 1);
    }
    const groups = new Map();
    const social = [];
    for (const [key, count] of map) {
      const [name, detail] = key.split("\u0000");
      groups.set(name, (groups.get(name) || 0) + count);
      if (name === "Sosyal medya") social.push({ name: detail, count });
    }
    return {
      categories: [...groups].map(([name,count])=>({name,count})).sort((a,b)=>b.count-a.count),
      social: social.sort((a,b)=>b.count-a.count)
    };
  })();
  const sourceCategories = sourceDetail.categories;
  const socialPlatforms = sourceDetail.social;
  // Deterministic attribution: do not infer a project from arbitrary link text,
  // PDF extensions or metadata. Each event belongs to at most one project.
  const projectInteractions = (() => {
    const categories = [
      ["COP31", "cop31"],
      ["Eğitimler", "education"],
      ["Proje çıktıları", "outputs"],
      ["Yeşil Zekâ Atölyesi", "workshop"],
      ["Videolar", "videos"],
      ["E-Merkez", "ecenter"],
      ["Yeşil Rehber", "guide"],
      ["Basında e-NetCoM", "press"]
    ];
    const classify = (e) => {
      const path = String(e.path || "").split("?")[0].toLowerCase();
      const section = String(e.section || "").toLowerCase().replace(/^#/, "");
      const target = String(e.target || "").toLowerCase();
      if (section==="rehber"||/^(?:\/(?:en|de))?\/(?:rehber|guide|ratgeber)(?:\/|$)/.test(path)) return "guide";
      if (section==="basinda"||/^(?:\/(?:en|de))?\/(?:basinda|press|presse)\.html$/.test(path)) return "press";
      if (/^\/(?:en\/|de\/)?cop31(?:\/|\.html|$)/.test(path) || section === "cop31" || section === "cop31-panel") return "cop31";
      if (/^\/(?:en\/|de\/)?(?:egitimler|training|gallery|galeri)(?:\.html|\/|$)/.test(path) || ["egitimler","training","gallery","galeri","iller","education"].includes(section)) return "education";
      if (["ciktilar","outputs","project-outputs"].includes(section) || /^\/(?:en\/|de\/)?(?:ciktilar|outputs)(?:\.html|\/|$)/.test(path)) return "outputs";
      if (["atolye","workshop","yesil-zeka-atolyesi"].includes(section) || /^\/(?:en\/|de\/)?(?:atolye|workshop)(?:\.html|\/|$)/.test(path)) return "workshop";
      if (["video","videos","medya"].includes(section) || /^\/(?:en\/|de\/)?(?:video|videos)(?:\.html|\/|$)/.test(path)) return "videos";
      if (["veritabani","e-merkez","emerkez","resources"].includes(section) || /^\/(?:en\/|de\/)?(?:veritabani|e-merkez|emerkez)(?:\.html|\/|$)/.test(path)) return "ecenter";
      // Target URLs are considered only when they unambiguously point to a project page.
      if (/^\/?(?:en\/|de\/)?cop31(?:\.html|\/|$)/.test(target)) return "cop31";
      return null;
    };
    return categories.map(([name, id]) => {
      const relevant = events.filter(e => classify(e) === id);
      const views = relevant.filter(e => e.type === "pageview" || e.type === "section_view");
      const clicks = relevant.filter(e => e.type === "click" || e.type === "map_click" || e.type === "video_open");
      const downloads = relevant.filter(e => e.type === "download");
      const visitors = new Set(relevant.filter(e => ["pageview","section_view","click","map_click","video_open","download"].includes(e.type)).map(e => e.visitorId).filter(Boolean));
      return {name, count: views.length + clicks.length + downloads.length,
        views: views.length, clicks: clicks.length, downloads: downloads.length,
        uniqueVisitors: visitors.size};
    });
  })();

  return {
    generatedAt: new Date().toISOString(),
    periodComparison: analyticsPeriodComparison(bounds,coverage),
    measurement,
    range,
    totalEvents: events.length,
    storedEventsTotal: analyticsEvents.length,
    retentionDays: ANALYTICS_RETENTION_DAYS,
    maxStoredEvents: ANALYTICS_MAX_EVENTS,
    earliestStoredAt,
    latestStoredAt,
    pageviews,
    pages,
    normalizedPages,
    entryPages,
    normalizedEntryPages,
    pagesPerSession: visits ? Math.round(pageviews / visits * 100) / 100 : 0,
    sessionsPerVisitor: visitors.size ? Math.round(visits / visitors.size * 100) / 100 : 0,
    returningVisitorsWithinRange: returningVisitors,
    singlePageSessionShare: !measurement.includesLegacy&&sessionPages.size ? Math.round(singlePageSessions / sessionPages.size * 1000) / 10 : null,
    sourceCategories,
    socialPlatforms,
    interactions,
    projectInteractions,
    visits,
    uniqueVisitors: visitors.size,
    activeVisitors: bounds.historical?null:active.size,
    averageSessionSeconds: duration.average,
    sections,
    languages,
    devices,
    referrers,
    provinceViews,
    videoOpens,
    downloads,
    eCenterInteractions,
    eventCounts,
    daily: [...dayMap.values()]
  };
}

ensureAnalyticsStore();

const academyAnalytics=createAcademyAnalytics({directory:ANALYTICS_DIR,catalog:JSON.parse(fs.readFileSync(path.join(__dirname,"academy-catalog.json"),"utf8")),legacyCatalog:JSON.parse(fs.readFileSync(path.join(__dirname,"academy-catalog-v8.json"),"utf8"))});
app.post("/api/academy/event",(req,res)=>{
  // Same-origin telemetry only; never persist IP, user-agent or free-text payloads.
  if(req.headers["sec-fetch-site"]&&req.headers["sec-fetch-site"]!=="same-origin")return res.status(403).end();
  if(req.headers.origin){let origin;try{origin=new URL(req.headers.origin);}catch{return res.status(403).end();}
    if(origin.host!==req.headers.host&&!["enetcomproject.com","www.enetcomproject.com"].includes(origin.hostname))return res.status(403).end();}
  const result=academyAnalytics.collect(req.body);
  res.set("Cache-Control","no-store").status(result.status).end();
});
app.get("/api/admin/academy",requireAdmin,(req,res)=>{
  const {range="30d",from="",to="",lang="all",pool="all",group="all",bankVersion="v9"}=req.query;
  const result=academyAnalytics.report({range,from,to,lang,pool,group,bankVersion});
  res.set("Cache-Control","private, no-store");
  if(!result)return res.status(400).json({error:"Geçerli Akademi filtresi seçin."});
  res.json(result);
});

app.post("/api/analytics/event", (req, res) => {
  const event = normalizeAnalyticsEvent(req.body);
  if (!event) return res.status(400).json({ error: "Geçersiz analytics olayı." });
  if (!event.sessionId || !event.visitorId) {
    return res.status(400).json({ error: "Oturum bilgisi eksik." });
  }

  analyticsEvents.push(event);
  pruneAnalytics();
  scheduleAnalyticsWrite();
  res.status(204).end();
});

app.post("/api/admin/login", (req, res) => {
  if (!ADMIN_PASSWORD) {
    return res.status(503).json({
      error: "ADMIN_PANEL_PASSWORD Render Environment bölümünde tanımlanmalı."
    });
  }

  const password = String(req.body?.password || "");
  if (!password || password !== ADMIN_PASSWORD) {
    return res.status(401).json({ error: "Şifre hatalı." });
  }

  res.setHeader(
    "Set-Cookie",
    `${ADMIN_COOKIE}=${encodeURIComponent(makeAdminToken())}; Path=/; Max-Age=${ADMIN_SESSION_MS / 1000}; HttpOnly; Secure; SameSite=Lax`
  );
  res.json({ ok: true });
});

app.post("/api/admin/logout", requireAdmin, (req, res) => {
  res.setHeader(
    "Set-Cookie",
    `${ADMIN_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`
  );
  res.json({ ok: true });
});


function xmlEscape(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function u16(n) { const b = Buffer.alloc(2); b.writeUInt16LE(n, 0); return b; }
function u32(n) { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0, 0); return b; }

function zipStore(files) {
  const parts = [];
  const central = [];
  let offset = 0;
  const now = new Date();
  const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | Math.floor(now.getSeconds() / 2);
  const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();

  for (const file of files) {
    const name = Buffer.from(file.name, "utf8");
    const data = Buffer.isBuffer(file.data) ? file.data : Buffer.from(file.data, "utf8");
    const crc = crc32(data);
    const local = Buffer.concat([
      Buffer.from([0x50,0x4b,0x03,0x04]), u16(20), u16(0), u16(0), u16(dosTime), u16(dosDate),
      u32(crc), u32(data.length), u32(data.length), u16(name.length), u16(0), name, data
    ]);
    parts.push(local);
    central.push(Buffer.concat([
      Buffer.from([0x50,0x4b,0x01,0x02]), u16(20), u16(20), u16(0), u16(0), u16(dosTime), u16(dosDate),
      u32(crc), u32(data.length), u32(data.length), u16(name.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(offset), name
    ]));
    offset += local.length;
  }

  const centralBuf = Buffer.concat(central);
  const body = Buffer.concat(parts);
  const end = Buffer.concat([
    Buffer.from([0x50,0x4b,0x05,0x06]), Buffer.alloc(2), Buffer.alloc(2),
    u16(files.length), u16(files.length), u32(centralBuf.length), u32(body.length), u16(0)
  ]);
  return Buffer.concat([body, centralBuf, end]);
}

function xlsxSheet(rows, sheetName="") {
  const safeRows = Array.isArray(rows) ? rows : [];
  const maxCols=Math.max(1,...safeRows.map(r=>Array.isArray(r)?r.length:1));
  const colLetter=c=>{let n=c,out="";while(n){const rem=(n-1)%26;out=String.fromCharCode(65+rem)+out;n=Math.floor((n-1)/26);}return out;};
  const isSummary=sheetName==="Genel Özet";
  const widths=Array.from({length:maxCols},(_,i)=>{
    let max=10;
    for(const row of safeRows){const v=String((Array.isArray(row)?row:[row])[i]??"");max=Math.max(max,Math.min(v.length+2,i===0?42:28));}
    if(isSummary&&i===0)return Math.max(32,Math.min(max,46)); if(isSummary&&i===1)return Math.max(24,Math.min(max,30)); return Math.min(max,i===0?46:30);
  });
  let xml='<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">';
  xml+='<sheetViews><sheetView workbookViewId="0"><pane ySplit="'+(isSummary?1:1)+'" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>';
  xml+='<cols>'+widths.map((w,i)=>`<col min="${i+1}" max="${i+1}" width="${w}" customWidth="1"/>`).join("")+'</cols><sheetData>';
  safeRows.forEach((row, r) => {
    const vals=Array.isArray(row)?row:[row];
    const height=(isSummary&&r===0)?28:(r===0?24:20);
    xml += `<row r="${r + 1}" ht="${height}" customHeight="1">`;
    vals.forEach((value, ci) => {
      const ref=colLetter(ci+1)+(r+1);
      let style=0;
      if(isSummary&&r===0) style=1;
      else if(!isSummary&&r===0) style=2;
      else if(isSummary&&ci===0) style=3;
      else if(typeof value==="number") style=4;
      else style=5;
      if(typeof value==="number" && Number.isFinite(value)) xml+=`<c r="${ref}" s="${style}"><v>${value}</v></c>`;
      else xml += `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${xmlEscape(value)}</t></is></c>`;
    });
    xml += '</row>';
  });
  xml += '</sheetData>';
  if(isSummary) xml+='<mergeCells count="1"><mergeCell ref="A1:B1"/></mergeCells>';
  if(!isSummary && safeRows.length>1) xml+=`<autoFilter ref="A1:${colLetter(maxCols)}${safeRows.length}"/>`;
  xml+='<pageMargins left="0.3" right="0.3" top="0.5" bottom="0.5" header="0.2" footer="0.2"/><pageSetup orientation="landscape" fitToWidth="1" fitToHeight="0"/></worksheet>';
  return xml;
}

function countAll(events, key) {
  const map = new Map();
  for (const event of events) {
    const value = safeString(event[key] || "", 300).trim();
    if (!value) continue;
    map.set(value, (map.get(value) || 0) + 1);
  }
  return [...map.entries()].sort((a,b) => b[1]-a[1] || a[0].localeCompare(b[0], "tr"));
}

function countTargetsAll(events, type) {
  const map = new Map();
  for (const event of events) {
    if (event.type !== type) continue;
    const name = eventTargetName(event);
    if (!name) continue;
    map.set(name, (map.get(name) || 0) + 1);
  }
  return [...map.entries()].sort((a,b) => b[1]-a[1] || a[0].localeCompare(b[0], "tr"));
}

function xlsxChartXml(type,title,categories,values,seriesName,showLegend=true,categoryCache=[],valueCache=[]){
  const tx=xmlEscape(seriesName), ttl=xmlEscape(title);
  const cat=xmlEscape(categories), val=xmlEscape(values);
  const strCache=`<c:strCache><c:ptCount val="${categoryCache.length}"/>${categoryCache.map((v,i)=>`<c:pt idx="${i}"><c:v>${xmlEscape(v)}</c:v></c:pt>`).join("")}</c:strCache>`;
  const numCache=`<c:numCache><c:formatCode>General</c:formatCode><c:ptCount val="${valueCache.length}"/>${valueCache.map((v,i)=>`<c:pt idx="${i}"><c:v>${Number(v)||0}</c:v></c:pt>`).join("")}</c:numCache>`;
  const chartBody=type==="line"
    ? `<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/><c:ser><c:idx val="0"/><c:order val="0"/><c:tx><c:v>${tx}</c:v></c:tx><c:marker><c:symbol val="none"/></c:marker><c:cat><c:strRef><c:f>${cat}</c:f>${strCache}</c:strRef></c:cat><c:val><c:numRef><c:f>${val}</c:f>${numCache}</c:numRef></c:val><c:smooth val="0"/></c:ser><c:axId val="48650112"/><c:axId val="48672768"/></c:lineChart>`
    : `<c:barChart><c:barDir val="col"/><c:grouping val="clustered"/><c:varyColors val="0"/><c:ser><c:idx val="0"/><c:order val="0"/><c:tx><c:v>${tx}</c:v></c:tx><c:cat><c:strRef><c:f>${cat}</c:f></c:strRef></c:cat><c:val><c:numRef><c:f>${val}</c:f></c:numRef></c:val></c:ser><c:dLbls><c:showVal val="1"/><c:showLegendKey val="0"/><c:showCatName val="0"/><c:showSerName val="0"/></c:dLbls><c:axId val="48650112"/><c:axId val="48672768"/></c:barChart>`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><c:date1904 val="0"/><c:lang val="tr-TR"/><c:roundedCorners val="0"/><c:chart><c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="tr-TR" sz="1300" b="1"/><a:t>${ttl}</a:t></a:r></a:p></c:rich></c:tx><c:layout/><c:overlay val="0"/></c:title><c:autoTitleDeleted val="0"/><c:plotArea><c:layout/>${chartBody}<c:catAx><c:axId val="48650112"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="b"/><c:tickLblPos val="nextTo"/><c:crossAx val="48672768"/><c:crosses val="autoZero"/><c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/></c:catAx><c:valAx><c:axId val="48672768"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="l"/><c:majorGridlines/><c:numFmt formatCode="0" sourceLinked="0"/><c:tickLblPos val="nextTo"/><c:crossAx val="48650112"/><c:crosses val="autoZero"/><c:crossBetween val="between"/></c:valAx></c:plotArea>${showLegend?'<c:legend><c:legendPos val="b"/><c:layout/><c:overlay val="0"/></c:legend>':""}<c:plotVisOnly val="1"/><c:dispBlanksAs val="zero"/></c:chart></c:chartSpace>`;
}
function xlsxDrawingXml(){
  const anchor=(id,name,chartId,fromCol,fromRow,toCol,toRow)=>`<xdr:twoCellAnchor><xdr:from><xdr:col>${fromCol}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${fromRow}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:to><xdr:col>${toCol}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${toRow}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to><xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="${id}" name="${name}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="rId${chartId}"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor>`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">${anchor(1,"Günlük Trafik",1,3,1,11,17)}${anchor(2,"Cihaz Dağılımı",2,3,18,7,32)}${anchor(3,"Dil Dağılımı",3,8,18,12,32)}</xdr:wsDr>`;
}

function buildReportWorkbook(range, fromDate, toDate) {
  const stats=buildAnalyticsStats(range,fromDate,toDate);
  const start=Date.parse(stats.measurement.windowStart),end=Date.parse(stats.measurement.windowEnd);
  const events = analyticsEvents.filter(e => Number(e.ts) >= start && Number(e.ts) <= end);
  const sessions = getSessionStarts(events);

  const sectionCounts = countAll(events.filter(e => e.type === "section_view"), "section");
  // Keep the exported language sheet consistent with the dashboard:
  // one language per session, using the language recorded at session start.
  const langNames={tr:"Türkçe",en:"İngilizce",de:"Almanca"};
  const deviceNames={desktop:"Masaüstü",mobile:"Mobil",tablet:"Tablet"};
  const eventNames={pageview:"Sayfa görüntüleme",section_view:"Bölüm görüntüleme",session_start:"Oturum başlangıcı",session_end:"Oturum sonu",session_heartbeat:"Aktif oturum sinyali",map_click:"İl haritası etkileşimi",video_open:"Video açma",download:"İndirme",click:"Tıklama",language:"Dil değişimi"};
  const translateCounts=(items,names)=>items.map(([name,count])=>[names[String(name).toLowerCase()]||name,count]);
  const languageCounts = translateCounts(countAll(sessions, "lang"),langNames);
  const deviceCounts = translateCounts(countAll(sessions, "device"),deviceNames);
  const refCounts = new Map();
  for (const e of sessions) {
    const raw=String(e.referrer||"direct").trim();
    let name="Doğrudan";
    if(raw && raw!=="direct"){
      try{
        const u=new URL(raw); const host=u.hostname.toLowerCase().replace(/^www\./,"");
        const current=String(process.env.PUBLIC_HOST||"enetcomproject.com").toLowerCase().replace(/^www\./,"");
        name=(host===current||host.endsWith("."+current))?"Site içi geçiş":host;
      }catch{name=raw.slice(0,120);}
    }
    refCounts.set(name,(refCounts.get(name)||0)+1);
  }
  const referrerCounts=[...refCounts.entries()].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0],"tr"));
  const provinceCounts = countTargetsAll(events.filter(e=>e.type==="map_click" && (e.section==="iller" || TURKEY_PROVINCES.has(eventTargetName(e)))), "map_click");
  const videoCounts = countTargetsAll(events, "video_open");
  const downloadCounts = countTargetsAll(events, "download");
  const eCenter = events.filter(e=>["click","video_open","download"].includes(e.type)&&isEMerkezEvent(e)).length;

  const labelRange = range==="custom" ? `${fromDate} – ${toDate}` : range==="all" ? "Tüm kayıtlar" : ({"24h":"Son 24 saat","7d":"Son 7 gün","30d":"Son 30 gün","90d":"Son 90 gün","1y":"Son 1 yıl"}[range]||range);
  const summary=[
    ["e-NetCoM ANALİTİK RAPORU"],
    ["Rapor dönemi",labelRange],
    ["Başlangıç",new Date(start).toLocaleString("tr-TR",{timeZone:ANALYTICS_TIME_ZONE})],
    ["Bitiş",new Date(end).toLocaleString("tr-TR",{timeZone:ANALYTICS_TIME_ZONE})],
    ["Toplam ziyaret (oturum)",stats.visits],
    ["Tekil tarayıcı kimliği",stats.uniqueVisitors],
    ["Kapanışı ölçülen ort. oturum (sn)",stats.averageSessionSeconds??"Örnek yok"],
    ["Toplam analytics olayı",events.length],
    ["e-Merkez etkileşimi",eCenter],
    ["Ölçüm kapsamı",reportMeasurementNote(stats)]
  ];
  const daily=[["Tarih (Türkiye)","Ziyaret (oturum)","Sayfa görüntüleme"],...stats.daily.map(x=>[x.date,x.visits,x.pageviews])];
  const twoCol=(title,items)=>[[title,"Sayım"],...items.map(([n,c])=>[n,c])];
  const sheets=[
    ["Genel Özet",summary],
    ["Günlük Trafik",daily],
    ["Bölümler",twoCol("Bölüm",sectionCounts)],
    ["81 İl",twoCol("İl",provinceCounts)],
    ["Videolar",twoCol("Video",videoCounts)],
    ["İndirilenler",twoCol("İçerik",downloadCounts)],
    ["Diller",twoCol("Dil",languageCounts)],
    ["Cihazlar",twoCol("Cihaz",deviceCounts)],
    ["Giriş Kaynakları",twoCol("Kaynak",referrerCounts)],
    ["Olay Türleri",twoCol("Olay",translateCounts(countAll(events,"type"),eventNames))],
    ["Görüntülenen Sayfalar",twoCol("Sayfa",stats.normalizedPages.map(x=>[x.name,x.count]))],
    ["Giriş Sayfaları",twoCol("Sayfa",stats.normalizedEntryPages.map(x=>[x.name,x.count]))],
    ["Kaynak Grupları",twoCol("Kaynak",stats.sourceCategories.map(x=>[x.name,x.count]))]
  ];

  const workbookSheets=sheets.map((_,i)=>`<sheet name="${xmlEscape(sheets[i][0])}" sheetId="${i+1}" r:id="rId${i+1}"/>`).join("");
  const files=[
    {name:"[Content_Types].xml",data:`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_,i)=>`<Override PartName="/xl/worksheets/sheet${i+1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`},
    {name:"_rels/.rels",data:`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`},
    {name:"xl/workbook.xml",data:`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${workbookSheets}</sheets></workbook>`},
    {name:"xl/_rels/workbook.xml.rels",data:`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_,i)=>`<Relationship Id="rId${i+1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i+1}.xml"/>`).join("")}<Relationship Id="rId${sheets.length+1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`},
    {name:"xl/styles.xml",data:`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="4"><font><sz val="11"/><name val="Aptos"/></font><font><b/><sz val="16"/><color rgb="FFFFFFFF"/><name val="Aptos Display"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Aptos"/></font><font><b/><sz val="11"/><color rgb="FF16372C"/><name val="Aptos"/></font></fonts><fills count="5"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF173F34"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FF2F6F59"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEAF5F0"/></patternFill></fill></fills><borders count="2"><border/><border><left style="thin"><color rgb="FFD7E6DF"/></left><right style="thin"><color rgb="FFD7E6DF"/></right><top style="thin"><color rgb="FFD7E6DF"/></top><bottom style="thin"><color rgb="FFD7E6DF"/></bottom></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="6"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="center"/></xf><xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyAlignment="1"><alignment vertical="center"/></xf><xf numFmtId="0" fontId="3" fillId="4" borderId="1" xfId="0" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf><xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`}
  ];
  sheets.forEach((sh,i)=>files.push({name:`xl/worksheets/sheet${i+1}.xml`,data:xlsxSheet(sh[1],sh[0])}));
  return zipStore(files);
}


const RELEASE_NOTES = [
["2027-01-01","Yeşil Rehber: Enerji etiketi ve tasarruf iddiaları","Enerji etiketi, kWh karşılaştırması ve tasarruf yüzdelerini sorgulayan üç dilli kaynaklı yazı ve 10 dakikalık sınıf etkinliği yayımlandı. Evde enerji verimliliği rehberi ve Enerji Avcısı testi bağlandı; önceki anket yazısının kart özeti düzeltildi. Üç arşiv 87 yazıya ulaştı."],
["2026-12-31","Yeşil Akademi V9 – soru bankası kalite güncellemesi","80 test ve 500 soru kimliği korunarak üç dilde seçenekler dengelendi; senaryo ve hesaplama soruları, açıklamalar ve bağlantılar elden geçirildi. V8 ve V9 soru istatistikleri ayrı izlenir; geçmiş puanlar korunur."],
["2026-12-30","Yeşil Akademi","Üç dilde 20 konu, 80 test ve 500 soruluk etkileşimli öğrenme alanı ana sayfaya ve üst menüye eklendi. 20 resmi video kapağı ve sayfa içi oynatıcı, Yeşil Rehber kaynakları, yerel ilerleme ve eğitim seti paylaşımı desteklendi; COP31 Daha Fazla menüsünde korundu."],
["2026-12-24", "Kamu spotu yayın sayısı 178 olarak güncellendi", "İki kamu spotunun toplam televizyon yayını 178 olarak güncellendi. Flash Haber güncel listeden çıkarıldı; 7 kanal bilgisi ana sayfa, Proje Çıktıları, basın arşivi ve yönetim panelinde eşitlendi."],
["2026-12-23", "Antalya okul duyurusu Kurumsal arşive eklendi", "Aldemir Atilla Konuk Anadolu Lisesinin 21 Aralık tarihli duyurusu, 18 Aralık yüz yüze eğitimine ilişkin özgün bağlantısıyla üç dilde eklendi. Arşiv 87 kayda ulaştı."],
["2026-12-23", "Basın arşivine dört okul duyurusu eklendi", "Eskişehir, Tekirdağ, Adana ve Denizli için orijinal okul duyuruları Kurumsal kategorisine eklendi. Yayın ve eğitim tarihleri ayrıştırıldı; arşiv üç dilde 86 kayda ulaştı."],
["2026-12-20","Antalya yüz yüze eğitimi eklendi","18 Aralık 2026 tarihinde Aldemir Atilla Konuk Anadolu Lisesinde gerçekleşen 50 katılımcılı eğitim arşive işlendi. Program akışı ve üç saha fotoğrafı il galerisinde erişilebilir."],
["2026-12-25", "Yeşil Rehber: Çevre anketlerinde niyet ve davranış", "Viyana WP3 atölyeleri üzerinden anket puanı ile davranış kanıtını ayıran yazı, sınıf etkinliği ve kaynaklarla üç dilde yayımlandı. Rehber arşivleri 86 yazıya ulaştı."],
["2026-12-18", "Yeşil Rehber: Yangın haberlerinde olay atfı", "Temmuz 2025 Doğu Akdeniz yangınları örneğiyle tutuşma nedenini ve yangına elverişli hava koşullarını ayıran yazı, etkinlik ve kaynaklarla üç dilde yayımlandı. Arşiv ve site haritaları güncellendi."],
["2026-12-16","Eskişehir yüz yüze eğitimi eklendi","16 Aralık 2026 tarihinde Borsa İstanbul Fen Lisesinde gerçekleşen 28 katılımcılı eğitim arşive işlendi. Program Akışı ve altı özgün saha fotoğrafı il galerisinde erişilebilir."],
["2026-12-15","Üç dilde içerik ve bağlantı tutarlılığı","Ana sayfa, eğitim haritası ve arşivi, il galerileri, uluslararası etkinlikler, e-Merkez, Çıktılar, COP31 ve Yeşil Rehber için çeviri ve dil geçişi düzeltmeleri yapıldı. e-Merkez filtrelerine eksik dönen kayıtlar geri kazandırıldı; eğitim ve makale sayıları değişmedi."],
["2026-12-15","Proje Çıktıları sayfası sadeleştirildi","Mobilde kısa bölüm menüsü, ayrı araştırma ve medya alanları ile açılır dijital aktivizm araçları eklendi. Viyana WP3 bağlantısı ve üç dil korundu."],
["2026-12-15","Viyana Üniversitesi WP3 araştırma özeti","Dört atölyenin kısa bulgu özeti Proje Çıktıları’na Türkçe, İngilizce ve Almanca eklendi. Ana sayfadaki WP3 kartı doğrudan özete gider. Özet; atölye konularını, anket bulgularını ve öğrencilerin iletişim formatı tercihlerini içerir."],
["2026-12-14","Yeşil Rehber üç dilde 84 yazı","Dokuz yazının İngilizce ve Almanca çevirileri, etkinlikleri ve kaynaklarıyla yayımlandı. Dil bağlantıları, altı şemanın sürümleri ve site haritaları güncellendi."],
["2026-12-14","Yeşil Rehber konu sayacı","Konu sayısı artık her dilin kendi arşivindeki yayımlanmış yazı kartlarından hesaplanıyor: Türkçe 84, İngilizce 75, Almanca 75."],
["2026-12-14","Bolu, Giresun ve Kilis: Sahadan Kareler","12 Aralık ortak çevrimiçi eğitiminden bir kare üç il galerisine ayrı ayrı eklendi. Program afişleri ve katılım kayıtları değişmedi."],
["2026-12-12", "Bolu, Giresun ve Kilis ortak çevrimiçi eğitimi", "12 Aralık eğitimine Bolu’dan 17, Giresun’dan 15 ve Kilis’ten 29 kişi katıldı. 61 katılım tek oturum olarak kaydedildi; üç ilin Program Akışı JPG afişi ve site haritası güncellendi."],
["2026-12-11", "Yeşil Rehber: Çevre haberlerinde risk dili", "MGM’nin 2026 su yılı verileriyle manşette karşılaştırma dönemi, coğrafi ölçek ve kuraklık iddialarını ayıran 10 dakikalık sınıf etkinliği üç dilde yayımlandı. Rehber arşivleri, ilgili yazı bağlantıları ve site haritaları güncellendi."],
["2026-12-07","28 Kasım ortak çevrimiçi eğitim görseli","Amasya, Artvin, Kastamonu, Kırıkkale ve Nevşehir için eğitim görseli il galerilerine ayrı ayrı eklendi. Mevcut program afişleri ve katılımcı kayıtları korundu."],
["2026-12-07","21 Kasım ortak çevrimiçi eğitim görseli","Batman, Çanakkale, Düzce ve Yalova için aynı eğitim görseli ayrı il galerilerine eklendi. Program afişleri, oturum kaydı ve katılımcı sayıları korundu."],
["2026-12-07","Ana sayfa eğitim il sayıları","Ana sayfanın ilk yüklemesinde eğitim il sayıları üç dilde eğitim kayıtlarından hesaplanıyor. Yüz yüze 25 ve çevrimiçi 43 il, tarayıcıda gösterilen harita bilgileriyle eşitlendi; eğitim kayıtları değiştirilmedi."],
["2026-12-06","Yeşil Rehber: çevre haberciliği ve medya okuryazarlığı","Algoritmalar, yankı odası, doomscrolling ve yanlış denge dört yeni konu olarak Medya ve İletişim bölümünde üç dilde yayımlandı. İklim dezenformasyonu ve görsel doğrulama yazıları uygulama örnekleriyle genişletildi. Dil bağlantıları ve site haritaları güncellendi."],
["2026-12-06","Çok dilli ana sayfa ve Yeşil Rehber SEO iyileştirmeleri","İngilizce ve Almanca ana sayfada menü, basın ve rehber metinleri ile diline uygun bağlantılar düzeltildi. Yeşil Rehber’de 15 sayfaya varsayılan dil etiketi, üç sayfaya görsel ölçüleri eklendi; üç konu uygulama örnekleriyle üç dilde genişletildi."],
["2026-12-06","Basın arşivleri üç dilde eşitlendi","Türkçe, İngilizce ve Almanca basın sayfaları 82 kayıtla eşitlendi. Özgün haber başlıkları ve kaynak bağlantıları korundu. Kayıt sayacı, arama motoru verisi ve ana sayfaya dönüş bağlantıları düzeltildi; dil sürümleri yayımlama sırasında Türkçe arşivden eşitleniyor."],
["2026-12-06","6 Aralık Çorum eğitimi ve program afişi","Çorum eğitiminin 32 katılımcılı kaydı, eğitim arşivi ve haritada doğrulandı. Program afişi JPG olarak Çorum’un Program Akışı bağlantısına eklendi ve galeri üç dilde site haritasına alındı. Proje toplamı 44 eğitim, 68 il ve 2.985 katılımcıya ulaştı."],
["2026-12-05","Eğitim arşivi ve il galerilerinin arama görünürlüğü iyileştirildi","Eğitim Arşivi’nin 43 oturumu üç dilde ilk sayfa yanıtına alındı. Medyası doğrulanan 30 il galerisinin üç dildeki adresleri site haritasına eklendi; SEO paneli yayımlanan galerilerle site haritasını karşılaştırıyor. İngilizce ve Almanca ana sayfalar kendi dillerindeki basın arşivlerine bağlandı."],
["2026-12-05","5 Aralık ortak çevrimiçi eğitim ve program afişi","Bitlis (25), Elazığ (23), Karabük (28), Kars (37) ve Tokat (34) için ortak çevrimiçi eğitim, tek oturum ve 147 katılımcı olarak kaydedildi. JPG program afişi beş ilin Program Akışı bağlantılarına eklendi. Bu kayıtla proje toplamı 43 eğitim, 67 il ve 2.953 katılımcıya ulaştı."],
["2026-12-05","Yönetim paneli ve mobil gezinme sadeleştirildi","Yönetim paneli Özet, Eğitimler, Ziyaretçiler, Medya ve Basın ile Raporlar olmak üzere beş sekmeye ayrıldı. Eğitim toplamları özetin başına, tarih filtreleri ilgili bölümlere ve seyrek kullanılan göstergeler ayrıntılara taşındı."],
["2026-12-05","Alt sayfalarda izinli ziyaretçi ölçümü başlatıldı","Ölçüm, ziyaretçinin izniyle Eğitim Arşivi, Yeşil Rehber, E-Merkez, Basın, COP31 ve galerilerde de başlatıldı. Geçmişte yalnızca ana sayfadan toplanan kayıtlar ayrı işaretleniyor; ölçülmemiş alt sayfa ziyaretleri geriye dönük eklenmedi."],
["2026-12-05","Ziyaretçi dönemleri ve mobil grafik düzeltildi","Rapor dönemleri Türkiye saatine göre hesaplanıyor; geçmiş tarih seçiminde anlık aktif ziyaretçi göstergesi gizleniyor. Mobil grafik günlük, haftalık veya aylık özetler sunuyor; günlük CSV çıktısı korundu."],
["2026-12-05","Eğitim sayımı ve dışa aktarma doğrulandı","Ortak oturumlardaki il katılımları ayrıştırılarak çift sayım düzeltildi. Oturum ve il düzeyinde ayrı CSV çıktıları eklendi; 42 oturum ve 62 il için iki çıktı da ayrı ayrı 2.806 katılımcıyla doğrulandı. Ayrıntılı rapora mobil kart görünümü ile il, tarih ve eğitim türü filtreleri eklendi."],
["2026-12-05","Basın envanteri, YouTube ve teknik SEO raporları eşitlendi","Yönetim paneli ile kamuya açık Basında e-NetCoM sayfası aynı 82 basın kaydını kullanıyor. YouTube göstergelerinde veri tarihi ve eksik seriler belirtiliyor. Teknik SEO raporunun veri okuma hatası giderildi; Word, Excel, PDF/yazdır ve SEO çıktıları kontrol edildi."],
["2026-12-05","Mobil site ve eğitim afişleri düzenlendi","Dar ekranlarda menü, dil düğmeleri, etki kartları ve paneldeki tarih alanları düzeltildi. Malatya, Erzurum, Van ve Trabzon afişleri ile ortak çevrimiçi eğitimlerin afişleri ilgili illerin Program Akışı bağlantılarına yerleştirildi. Fotoğrafı olmayan kayıtlarda fotoğraf bağlantısı gizlendi; mevcut afişler erişilebilir kaldı."],
["2026-11-06","Mardin eğitimi ve güncel eğitim istatistikleri","6 Kasım 2026 Mardin Prof. Dr. Necmettin Erbakan Anadolu Lisesinde 47 katılımcılı yüz yüze eğitim tamamlandı. Güncel toplam 33 eğitim, 39 il ve 1.936 katılımcı. Eğitimler sayfası, harita ve fotoğraf arşivi güncellendi."],
["2026-11-04","Diyarbakır yüz yüze eğitimi","4 Kasım 2026 Diyarbakır Ali Emiri Anadolu Lisesinde 91 katılımcıyla yüz yüze eğitim tamamlandı; eğitim haritası ve fotoğraf arşivine eklendi."],
["2026-12-10","Kamu spotları 167 televizyon yayınına ulaştı","VİA yayın takibinde FLASH HABER eklendi; kanal sayısı 8, toplam yayın sayısı 167 oldu."],
["2026-11-06","Kamu spotu yayın tespiti 130 oldu","VİA yayın takibinde tespit edilen toplam televizyon yayını 101’den 130’a yükseldi. Ana sayfa, Çıktılar ve yönetim paneli güncellendi. Kanal sayısı 7 olarak korundu."],
["2026-10-31","SEO yapılandırılmış verileri geliştirildi","Sekiz ana sayfanın üç dil sürümü için WebPage ve BreadcrumbList JSON-LD verileri eklendi. Mevcut Project/WebSite şemaları korundu. Canlı indeksleme ve mobil hız sonuçları ayrıca doğrulanmalıdır; ana sayfaların görsel tasarımı değiştirilmedi."],
["2026-10-31","Yönetim analitiği genişletildi","Yalnızca yönetim paneli ve sunucu istatistikleri geliştirildi. Sayfa görüntüleme, ziyaret başına sayfa, giriş sayfaları, trafik kaynağı grupları, etkileşimler ve proje içeriklerine erişim eklendi. Veri saklama varsayılanı 730 gün ve 250.000 olay olarak ayarlandı; geçmişte silinen kayıtlar geri getirilemez. Ana site dosyaları değiştirilmedi."],
["2026-10-31","Eğitim kartlarının görünümü standartlaştırıldı","Eğitimler sayfasındaki 31 kartta ortak bilgi sıralaması uygulandı: il/oturum adı, eğitim türü, tarih, katılımcı sayısı ve mevcut medya bağlantıları. Yalnızca bazı kayıtlarda bulunan okul adı, saat ve ortak oturum açıklamaları kart görünümünden kaldırıldı; eğitim kayıtları ve katılımcı sayıları değiştirilmedi. Kart yüksekliği ve bağlantı hizaları eşitlendi."],
["2026-10-31","Eğitim arşivindeki tüm kartlara medya bağlantıları eklendi","Eğitimler sayfasındaki 31 oturum kartı, GitHub galeri dosyalarına göre kontrol edildi. Mevcut fotoğraflar için Fotoğraf Arşivi, afişler için Program Akışı bağlantıları eklendi; fotoğrafı bulunmayan kartlarda yalnızca mevcut program bağlantısı gösteriliyor. Ortak eğitimlerde tek oturum sayımı korunuyor."],
["2026-10-31","İl galerilerindeki geri dönüş bağlantısı düzeltildi","Ortak eğitim görsellerinin Sivas klasöründen paylaşılması nedeniyle Bingöl, Çankırı, Edirne ve Muş galerilerinde yanlışlıkla Uluslararası Buluşmalara Dön bağlantısı görünüyordu. Galeri kaynak klasörü ile etkinlik türü ayrıştırıldı; Türkiye illeri Haritaya Dön, uluslararası etkinlikler Uluslararası Buluşmalara Dön bağlantısını kullanır."],
["2026-10-31","Beş ilde ortak çevrimiçi eğitim ve site istatistikleri","Bingöl, Çankırı, Edirne, Muş ve Sivas için 31 Ekim 2026 tarihinde 12.00–14.00 arasında tek çevrimiçi oturumda 178 katılımcıyla eğitim yapıldı. Eğitim 5 ilde görünür, fakat 1 oturum ve 178 katılımcı olarak sayılır. Güncel toplam: 31 eğitim, 37 il, 1.782 katılımcı; 19 yüz yüze (1.145 kişi) ve 12 çevrimiçi (637 kişi). Ana sayfa, eğitim arşivi ve üç dilde istatistikler güncellendi."],
["2026-10-29","Proje Hakkında sayfası görsel kimliği güçlendirildi","Bağımsız proje.html sayfasında onaylanan proje-hero.webp arka plan görseline geçildi. Görsel içindeki gömülü yazıların gerçek HTML başlık ve bilgi kartlarıyla çakışmasını azaltan maskeleme, yavaş arka plan hareketi ve mobil uyarlamalar eklendi. Ardından açılış kontrastı ve doygunluğu artırıldı; amaç, çalışma paketleri, takvim, ortaklar ve keşfet bölümleri zümrüt, turkuaz ve canlı yeşil tonlarıyla yeniden renklendirildi."],
["2026-10-29","Proje sayfası etkileşimli dijital dosyaya dönüştürüldü","Proje Hakkında sayfasına sabit bölüm menüsü, kaydırma ilerleme çubuğu, görünürlük animasyonları, 2024–2027 dönemleri arasında seçim yapılabilen etkileşimli zaman çizelgesi, resmî kurum bağlantılı ortak kartları ve mobil yerleşim eklendi. Yeni bölüm menüsü ve zaman çizelgesi için TR/EN/DE metin eşleştirmeleri yapıldı. Ana sayfanın diğer bölümleri korunarak ayrı sayfa geliştirildi."],
["2026-10-29","Ana sayfa Proje Merkezi ve iletişim kartları geliştirildi","Proje Merkezi altı kartlı görsel yerleşimle yeniden düzenlendi: Proje Hakkında, Hedefler, Konsorsiyum, Yönetim, 36 aylık yolculuk ve İletişim. Mobil metin taşmaları azaltıldı; beş kurumun logolu, resmî bağlantılı ortak kartları üç üstte iki ortalanmış altta olacak şekilde hizalandı. İletişim bilgileri, tıklanabilir e-posta ve telefon bağlantıları düzenlendi; doğru YouTube kanalı (@e-NeTCoMProje) ve resmî X hesabı (x.com/eNetCoMProje) eklendi."],
["2026-10-28","SEO V2: performans, görsel kalite ve ölçüm","Hero ışık efekti transform animasyonuna geçirildi; kritik görsele preload ve yüksek öncelik verildi. 90×128 piksellik üç haber görseli orijinalleri korunarak 600×800 piksellik gerçek proje fotoğraflarıyla değiştirildi. EN/DE HTML sunucu tarafında hazırlanır; dil geçişleri korunur. Mevcut GA4 için yalnız açık analitik izniyle yüklenen etiket ve geri alınabilir tercih arayüzü eklendi."],
["2026-10-28","SEO ve galeri erişimi","Dil bazlı canonical, karşılıklı hreflang, Open Graph/Twitter metadata, index.html kalıcı yönlendirmesi ve güvenlik başlıkları eklendi. Galeriler dağıtımla gelen yerel dosya listesine geçirildi; eğitim verileri korundu. Büyük zirve görseli WebP olarak optimize edildi; yerel görsellere boyutlar, ana içerik alanına main işareti ve veritabanı filtrelerine erişilebilir adlar eklendi."],
["2026-10-27","Kayseri yüz yüze eğitimi ve eğitim istatistikleri güncellendi","27 Ekim 2026 tarihinde Kayseri Fen Lisesinde 90 katılımcıyla tamamlanan eğitim haritaya, eğitimler sayfasına ve galeri bağlantılarına eklendi. Güncel toplam: 30 eğitim, 32 il, 1.604 katılımcı. Görseller public/kayseri/ klasöründen yükleniyor."],

["2026-10-24","İl haritası analitik kayıt ve gösterimi düzeltildi","SVG harita il tıklamaları analitik olaylarına eklendi; yönetim panelindeki ilk 12 il sınırı kaldırıldı. Harita gerçek ziyaretçi konumu değil, il detayına tıklama sayısını gösterir. Kalıcı disk kontrol edildi."],
["2026-10-24","Yönetim paneli il haritası etkileşimleri iyileştirildi","81 il haritasına tıklama/dokunma ile il seçimi, listeden haritada vurgulama, arama sonucu eşleştirmesi ve klavye ile seçim eklendi. Mevcut ziyaret istatistikleri değiştirilmedi."],
["2026-10-24","Gümüşhane ve Şırnak ortak çevrimiçi eğitimi eklendi","24 Ekim 2026 tarihli iki ili kapsayan tek çevrimiçi eğitim 51 katılımcıyla kaydedildi. Güncel toplam: 29 eğitim, 31 il, 1.514 katılımcı. Ana sayfa haritası, eğitimler sayfası ve üç dilde göstergeler eşitlendi."],
["2026-10-24","Kamu spotları 101 televizyon yayınına ulaştı","VİA yayın takibinde e-NetCoM yapımı 2 kamu spotunun 7 televizyon kanalındaki toplam tespit edilen yayın sayısı 76’dan 101’e yükseldi. Ana sayfa, Çıktılar, yönetim paneli ve TR/EN/DE metinleri eşitlendi; geçmiş sürüm kayıtları korundu."],
["2026-10-23","Balıkesir yüz yüze eğitim eklendi","23 Ekim 2026 Muharrem Hasbi Anadolu Lisesi Balıkesir yüz yüze eğitimi, 30 katılımcı olarak kaydedildi. Toplam 28 eğitim, 29 il, 1.463 katılımcı; harita, eğitimler sayfası ve görsel bağlantıları güncellendi."],
["2026-10-23","Eğitim sayıları ve üç dilde metinler eşitlendi","27 eğitim, 28 il ve 1.433 katılımcı doğrulandı. Ana sayfa harita başlangıç etiketleri 17 yüz yüze ve 11 çevrimiçi il olarak güncellendi; 81 il iletişim ağı ifadesi eğitimlerden ayrıştırıldı. Eğitimler sayfası çevirileri ve README kayıtları eşitlendi."],
["2026-10-22","Kırklareli katılımcı düzeltmesi ve kamu spotu verileri eşitlendi","Kırklareli çevrimiçi eğitiminin katılımcı sayısı 15'ten 23'e düzeltildi. Toplam 1.433 katılımcı (1.025 yüz yüze, 408 çevrimiçi) oldu. Eğitimler sayfasındaki gereksiz alt açıklama kaldırıldı. Yönetim panelindeki kamu spotu verileri ana sitedeki 2 spot, 7 kanal ve 76 yayın ile eşitlendi."],
["2026-10-22","Eğitimler sayfası yeniden tasarlandı","Eğitimler sayfasına altı temel gösterge, yüz yüze ve çevrimiçi katılımcı karşılaştırması, sade eğitim kartları, eğitim türü filtreleri ve il araması eklendi. Mobil uyum için düzenlemeler yapıldı."],
["2026-10-22","Yönetim paneline Eğitimler istatistikleri eklendi","Yönetim paneline toplam katılımcı, yüz yüze ve çevrimiçi katılımcı sayıları, eğitim sayıları ve ulaşılan il göstergeleri eklendi. Veriler site eğitim kayıtlarından hesaplanacak şekilde bağlandı."],
["2026-10-22","Bursa yüz yüze eğitimi eklendi","21 Ekim 2026 Bursa Şükrü Şankaya Anadolu Lisesi eğitimi 100 katılımcıyla eğitim haritasına, il detayına ve eğitim arşivine işlendi. Bursa sonrası toplam 27 eğitim, 28 il ve 1.425 katılımcıya ulaşıldı; daha sonra Kırklareli sayısı düzeltildi."],
["2026-10-19","WP3 eğitim programlarının kapsam açıklamaları güncellendi","Akran eğiticisi gelişim programı hibrit eğitim yaklaşımıyla açıklandı; yüz yüze eğitimler büyükşehir statüsündeki 30 ili, dijital eğitimler büyükşehir statüsü bulunmayan 51 ili kapsayacak şekilde ifade edildi. TR/EN/DE metinleri eşitlendi. Gerçekleşmiş eğitim istatistikleri değiştirilmedi."],
["2026-10-19","Eğitim göstergeleri ve ortak etkinlik metni sadeleştirildi","Ana sayfada il sayısı 27 olarak gösteriliyor; gereksiz ‘ilde’ eki kaldırıldı. Bartın–Zonguldak ortak eğitim kartındaki ‘tek kez sayılır’ parantezi çıkarıldı. Eğitim ve katılımcı hesaplamaları değiştirilmedi."],
["2026-10-19","Bartın ve Zonguldak galeri butonları geri getirildi","81 il haritasında Bartın ve Zonguldak detay kartlarından gizlenmiş olan Sahadan Kareler ve Program Akışı bağlantıları yeniden görünür hâle getirildi. Ortak eğitim verileri ve sayaçlar korunmuştur."],
["2026-10-19","Eğitim arşivi ve ortak il haritası açıklamaları iyileştirildi","Eğitimler sayfasındaki teknik başlık daha anlaşılır hâle getirildi. Bartın ve Zonguldak ortak eğitiminin 48 katılımcısının yalnızca bir kez sayıldığı belirtildi; il detaylarında katılımcı sayısı ortak toplam olarak etiketlendi ve bu iller için henüz içerik bulunmayan galeri bağlantıları gizlendi. Eğitim ve il toplamları korundu."],
["2026-10-19","Bartın ve Zonguldak ortak çevrimiçi eğitimi kaydedildi","17 Ekim 2026 tarihinde gerçekleştirilen 48 katılımcılı ortak eğitim, 81 il haritasında Bartın ve Zonguldak’a bağlandı. Tek etkinlik olarak sayılarak toplam 26 eğitim, 27 il ve 1.325 katılımcı bilgileri eğitim arşiviyle eşitlendi. Her iki ilin detayında afiş ve ekran görseli için medya alanları hazırlandı; görsellerin GitHub’a yüklenmesi bekleniyor."],
["2026-10-19","Kamu spotları toplam 76 televizyon yayınına ulaştı","VİA yayın takibi doğrultusunda iki kamu spotunun toplam yayın sayısı 45’ten 76’ya yükseltildi. Mevcut 7 kanal bilgisi korunarak ana sayfa ve Çıktılar sayfasındaki göstergeler ile TR/EN/DE açıklamaları güncellendi."],
["2026-10-12","Kamu spotları verileri site genelinde eşitlendi","Çıktılar sayfasından sonra ana sayfadaki kamu spotları göstergeleri de 2 spot, 7 TV kanalı ve 45 yayın olarak güncellendi. Ana sayfa TR/EN/DE açıklamalarına K Kardelen TV, MK TV ve Yeni Kocaeli TV eklendi; yönetim panelindeki kanal listesi eşitlendi. Geçmiş sürüm notları korundu."],
["2026-10-12","Kamu spotları 45 yayına ve 7 kanala ulaştı","VİA yayın takibi kapsamında K KARDELEN TV, MK TV ve YENİ KOCAELİ TV eklendi. İki kamu spotunun toplam tespit edilen yayını 30’dan 45’e, kanal sayısı 4’ten 7’ye yükseltildi. Çıktılar sayfası TR/EN/DE güncellendi."],
["2026-10-10","Çıktılar sayfası alt bölüm boşlukları düzeltildi","Uluslararası çıktılar ve yaygınlaştırma/saha dokümanları bölümlerindeki zorunlu üç eşit satır yüksekliği kaldırıldı. Kartlar içeriklerine göre doğal boyutlandı; Bükreş kartının hatalı HTML kapanışı düzeltildi. Mobil görünüm, bağlantılar ve üç dil korundu."],
["2026-10-09","Yönetim paneli etkileşimli trafik grafiği","Günlük oturum grafiğine fare ve dokunma ile seçilebilir büyük bilgi kartı, 7/30/90 gün filtreleri, sütun/çizgi geçişi, toplam/ortalama/en yoğun gün göstergeleri, tarihli proje etkinliği işaretleri ve PNG/CSV dışa aktarma eklendi. Mevcut analitik veriler ve diğer panel bileşenleri korundu."],
["2026-10-09","Kısa film incelemesi PDF bağlantısı","15 Mayıs 2026 tarihli Kısa Filmlerle Çevre ve Sürdürülebilirlik faaliyetinin GitHub’a yüklenen PDF dosyası WP4 faaliyet listesine bağlandı; PDF hazırlanıyor ibaresi kaldırıldı."],
["2026-10-09","WP4 faaliyet tablosu boşluk düzeltmesi","Masaüstünde faaliyet listesinin kaydırılabilir alanı sağdaki üç bilgi kartının toplam yüksekliğine uzatıldı. Alt boşluk kaldırıldı; yalnızca alana sığmayan faaliyetler kaydırılıyor. Mobil görünüm ve diğer ana sayfa bölümleri korundu."],
["2026-10-09","WP4 bilim ve medya ağı faaliyet listesi","Faaliyet tablosuna arama, masaüstü iç kaydırma, mobilde daha fazla göster ve yeni tarihten eskiye sıralama eklendi. 15 Mayıs 2026 kısa film incelemesi faaliyet kaydı eklendi; PDF dosyası yayımlanana kadar bağlantı beklemede gösteriliyor."],
["2026-10-08","Kamu spotları TV yayın sayısı güncellendi","VİA takibinde toplam TV yayını 26’dan 30’a yükseldi. Ana sayfa, Proje Çıktıları (TR/EN/DE) ve yönetim paneli göstergeleri güncellendi; önceki sürüm notları tarihsel kayıt olarak korundu."],
["2026-10-06","Viyana etiket çevirisi düzeltmesi","Viyana kartındaki sabit VIENNA · 2026 etiketi doğrudan TR-EN-DE çeviri anahtarına bağlandı; Türkçe görünümde artık VİYANA · 2026 gösteriliyor."],
["2026-10-06","Uluslararası kart etiketleri","Bükreş Planlanan üst etiketi Viyana kartıyla aynı tipografik stile getirildi. Viyana şehir etiketi de TR-EN-DE dil sistemine bağlanarak Türkçede VİYANA, İngilizcede VIENNA ve Almancada WIEN olarak gösterilecek şekilde düzeltildi."],
["2026-10-06","Bükreş planlanan çıktı ve 3×3 yerleşim","Uluslararası Materyaller alanına Bükreş için Planlanan durum kartı eklendi ve TR-EN-DE çevirileri tanımlandı. Sayfanın kapanışındaki Uluslararası Materyaller ile Yaygınlaştırma/Saha alanları masaüstünde üçer eşit satırlı simetrik 3×3 düzene geçirildi."],
["2026-10-06","Çıktılar bölüm etiketleri ve hizalama","Proje Çıktıları sayfasındaki 01–04 numaralı bölüm etiketleri TR-EN-DE dil sistemine bağlandı. Uluslararası Materyaller ve Yaygınlaştırma/Saha sütunları masaüstünde aynı toplam yüksekliğe ve alt hizaya gelecek şekilde dengelendi."],
["2026-10-06","Proje Çıktıları kompakt yerleşim","Çıktı Aileleri kartları küçültülerek 3+2 dengeli düzene alındı; tek başına kalan kart görünümü kaldırıldı. Uluslararası Materyaller ile Yaygınlaştırma ve Saha bölümleri masaüstünde yan yana, daha kompakt bir kapanış alanında birleştirildi. Mobil görünüm ve mevcut bağlantı/çeviri işlevleri korundu."],
["2026-10-06","Proje Çıktıları tasarım yenilemesi","Proje Çıktıları sayfası ana siteye uyumlu, daha kurumsal bir çıktı merkezi olarak yeniden düzenlendi. Kamu spotları ve TV yaygınlaştırması öne alındı; çıktı aileleri, WP2 dijital aktivizm kiti, PDF görüntüleyici, uluslararası materyaller ve saha/yaygınlaştırma bölümleri ortak görsel hiyerarşide birleştirildi. Mevcut TR-EN-DE çeviri, erişilebilirlik, video, hashtag ve bağlantı işlevleri korundu."],
["2026-10-06","Ana sayfa TV göstergesi görsel uyumu","Ana sayfadaki 26 Televizyon Yayını göstergesi, 2 Kamu Spotu ve 4 TV Kanalı kartlarıyla aynı renk ve görünümde olacak şekilde eşitlendi."],
["2026-10-06","TV yayın göstergesi görsel uyumu","Proje Çıktıları sayfasındaki 26 Televizyon Yayını kartı diğer göstergelerle aynı beyaz kart tasarımına getirildi; rakam ve etiket koyu yeşil ve tam opak tutularak okunabilirlik korundu."],
["2026-10-06","TV yaygınlaştırma çeviri düzeltmesi","Ana sayfa ve Proje Çıktıları sayfasına yeni eklenen kamu spotları / TV yaygınlaştırma alanları mevcut TR-EN-DE dil sistemine entegre edildi. Dil değiştirildiğinde başlık, açıklama, göstergeler, kamu spotu adları ve kaynak metinleri artık doğru dilde güncelleniyor."],
["2026-10-06","Kamu spotları erişim ve görünürlük","Ana sayfadaki 2 Kamu Spotu göstergesi Medya bölümündeki kamu spotu oynatıcısına bağlandı. Proje Çıktıları sayfasında iki e-NetCoM kamu spotu YouTube üzerinden sayfa içinde izlenebilir hale getirildi ve 26 televizyon yayını kartının kontrastı düzeltildi."],
["2026-10-06","Kamu spotları / TV yaygınlaştırma","e-NetCoM yapımı iki kamu spotunun VİA yayın takibinde Show Türk, Bloomberg HT, Kanal 3 ve Cartoon Network olmak üzere 4 kanalda toplam 26 kez yayınlandığı bilgisi ana sayfa etki göstergelerine, Proje Çıktıları sayfasına ve yönetim paneline eklendi."],
["2026-10-05","Galeri regresyon düzeltmesi","PR #51 sonrasında tüm etkinlik galerilerinin yükleme ekranında kalmasına neden olan JavaScript başlatma sırası hatası giderildi. Galeri SEO işlemi şehir başlığı eşlemeleri hazırlandıktan sonra çalıştırılarak il ve uluslararası galeriler yeniden erişilebilir hale getirildi."],
["2026-10-05","Dil ve SEO kalite düzeltmeleri","Astra O4–O5 regresyon kontrolünde kalan çeviri ve SEO tutarsızlıkları giderildi: veritabanı dil geçişleri, Çıktılar sloganı, uluslararası şehir adları, ana sayfa meta description tekrarı ve galeri dil/SEO metadatası düzeltildi."],
["2026-10-05","Kırklareli / Galeri","Kırklareli etkinlik galerisi için klasör yolu Türkçe karakter içeren public/kırklareli/ yolundan URL uyumlu public/kirklareli/ yoluna taşındı. 01.png saha görseli ve afis.png program afişi korunarak galeriyle eşleştirildi."],
["2026-10-05","Eğitim / Gösterge QA","Kırklareli eğitimi sonrası ana sayfadaki eğitim KPI varsayılanları 25 eğitim, 25 il, 1.277 katılımcı ve 9 çevrimiçi eğitim olarak güncellendi; faaliyet ve dağılım sayaçları eğitim verisinden dinamik hesaplanacak şekilde tamamlandı. Eğitimler sayfasındaki eski Open Graph başlığı da düzeltildi."],
["2026-10-05","Harita / Kalite","Türkiye haritasındaki il eşleştirmesi alfabetik sıra yerine gerçek plaka kodlarıyla yeniden kuruldu; Kırklareli, Kırıkkale ve 68–81 plaka aralığındaki illerin yanlış konum/etiket riski giderildi."],
["2026-10-05","Galeri / Kalite","Etkinlik galerisi GitHub içerik isteğine zaman aşımı ve mevcut CDN fallback akışı eklenerek sonsuz Görseller yükleniyor durumuna karşı güçlendirildi."],
["2026-10-05","Eğitimler / Kırklareli","3 Ekim 2026 tarihinde Kırklareli için gerçekleştirilen çevrimiçi eğitim 15 katılımcı ile sisteme eklendi; eğitim sayıları, katılımcı toplamları ve il bazlı harita verisi güncellendi."],
["2026-10-04","Proje Çıktıları / İçerik","Proje Çıktıları sayfası yalnızca WP2 hashtag kampanyalarını gösteren yapıdan çıkarılarak Dijital İletişim ve Farkındalık, Eğitim, Bilgi ve Kaynak, Uluslararası Çalışmalar ile Yaygınlaştırma ve Saha başlıklarını bir araya getiren kapsamlı bir Çıktı Merkezi olarak yeniden düzenlendi."],
["2026-10-04","Proje Çıktıları / UX","Hashtag Kütüphanesi sayfa uzunluğunu azaltacak şekilde ilk 6 kartı gösterecek biçimde kompaktlaştırıldı; kategori filtreleri ve kopyalama işlevleri korunarak tüm etiketleri açma ve listeyi yeniden daraltma kontrolleri eklendi."],
["2026-10-04","Ana Sayfa / Proje Çıktıları","Ana sayfadaki Proje Çıktıları vitrini yeni Çıktı Merkezi yapısını temsil edecek şekilde yenilendi; eski WP2/PDF odaklı anlatım kaldırıldı, beş çıktı alanı özetlendi ve çağrı butonu Tüm çıktıları incele olarak güncellendi."],
["2026-10-04","Kalite / Ana Sayfa","Yeni Proje Çıktıları kartını sayfa yüklendikten sonra eski WP2 ve PDF metinlerine döndüren eski çok dillilik betiği kaldırıldı; güncel içerik ve çağrı butonunun kalıcı olması sağlandı."],
["2026-10-04","İçerik / Çok Dillilik","Ana sayfa Proje Çıktıları başlığı e-NetCoM'un çıktılarını tek merkezde keşfedin olarak güncellendi; Çıktı Merkezi, hashtag kontrolleri ve yeni ana sayfa metinlerinin Türkçe, İngilizce ve Almanca karşılıkları tamamlandı."],
["2026-10-04","Çok Dillilik / UX","Bağımsız Proje, Eğitimler, Uluslararası Faaliyetler ve Veritabanı sayfalarına görünür TR / EN / DE dil seçici eklendi; sayfa içeriklerinin İngilizce ve Almanca çevirileri tamamlandı."],
["2026-10-04","Çok Dillilik / Navigasyon","Ana sayfadaki aktif dilin bağımsız HTML sayfalarına aktarılması sağlandı; bağlantılara dil parametresi eklenerek sayfalar arası dil tercihi korunur hale getirildi."],
["2026-10-04","Kalite / Çok Dillilik","Bağımsız sayfalardaki dil seçicinin çalışmasını engelleyen JavaScript kapsam ve çalışma zamanı hataları giderildi; TR / EN / DE arasında canlı geçiş kararlı hale getirildi."],
["2026-10-04","Ana Sayfa / UX","Etki Göstergeleri altındaki yinelenen faaliyet özeti, Eğitim ve Farkındalık, Uluslararası İş Birliği, Dijital İletişim ve Yaygınlaştırma Ağı kartlarından oluşan Etki Alanları bölümüyle yenilendi."],
["2026-10-04","Kalite / Raporlama","Excel uygulamalarındaki kurtarma ve uyumluluk uyarılarını tamamen önlemek amacıyla grafik bileşenleri analitik rapordan kaldırıldı; veri tabloları, kurumsal biçimlendirme ve Türkçeleştirilmiş etiketler korunarak daha kararlı XLSX yapısına geçildi."],
["2026-10-04","Kalite / Raporlama","Excel açılışındaki kurtarma uyarısını önlemek amacıyla grafik OOXML yapısı Excel uyumluluğu için güçlendirildi; grafik veri önbellekleri, dil ve çalışma kitabı uyumluluk bilgileri eklendi."],
["2026-10-04","Raporlama","Excel Genel Özet başlığı birleştirilerek okunabilirliği artırıldı; cihaz ve dil grafiklerinde gereksiz lejant kaldırıldı, veri etiketleri eklendi ve language olay türü Dil değişimi olarak Türkçeleştirildi."],
["2026-10-04","Mobil / Yönetim Paneli","İl haritası kullanım yönlendirmesi cihaz türüne uyarlandı; mobilde dokunma, masaüstünde üzerine gelme ifadesi gösterilecek şekilde yönetim paneli harita QA çalışması tamamlandı."],
["2026-10-04","Mobil / Yönetim Paneli","İl bazlı ilgi haritasının mobil yüksekliği azaltıldı, Türkiye haritası görünümü büyütüldü ve il listesinin sağ tarafı yukarı çık düğmesiyle çakışmayacak şekilde düzenlendi."],
["2026-10-04","Kalite / Yönetim Paneli","Türkiye il etkileşim haritasının SVG il eşleştirmesi düzeltildi; Türkçe karakter farklılıklarına dayanıklı eşleştirme ve il listesi kaydırma davranışı iyileştirildi."],
["2026-10-04","Raporlama","Excel analitik raporuna günlük ziyaret, cihaz ve dil grafikleri eklendi; dil, cihaz ve olay türü etiketleri Türkçeleştirildi."],
["2026-10-04","Raporlama","Excel raporu kurumsal renkler, başlık stilleri, sütun genişlikleri, sabit başlık satırları, filtreler, kenarlıklar ve baskı ayarlarıyla yeniden biçimlendirildi."],
["2026-10-04","Yönetim Paneli","Yönetim paneli KPI kartları, hızlı görünüm, geliştirilmiş trafik alanı, Türkiye il etkileşim haritası, içerik performans kartları ve yenilenmiş giriş ekranıyla yeniden tasarlandı."],
["2026-10","SEO","Veritabanı için aranabilir bağımsız SEO sayfası oluşturuldu, sitemap ve ana sayfa bağlantıları eklendi; sayfa içeriği güçlendirildi."],
["2026-10","SEO","Proje çıktıları sayfasının içerik ve SEO yapısı geliştirildi."],
["2026-10","SEO","Uluslararası faaliyetler için bağımsız SEO sayfası oluşturuldu; metadata, içerik, sitemap ve ana sayfa bağlantıları tamamlandı."],
["2026-10","SEO","Eğitimler için bağımsız SEO sayfası oluşturuldu; eğitim ağı verileri, sitemap ve ana sayfa bağlantıları işlendi."],
["2026-10","SEO","Proje için bağımsız SEO sayfası oluşturuldu; yapılandırılmış veri ve içerik kapsamı genişletildi."],
["2026-10","SEO","Ana sayfaya teknik SEO altyapısı, canonical, robots, Open Graph, Twitter metadata ve JSON-LD eklendi; meta açıklaması iyileştirildi."],
["2026-10","Kalite","Mobil veritabanı bağlantısı, uluslararası rozetler, proje faaliyet metrikleri ve Almanca WP2 başlık/alt başlıkları düzeltildi."],
["2026-10","Analitik","YouTube istatistiklerine hashtag kampanyaları oynatma listesi ve çok dilli görüntülenme etiketleri eklendi."],
["2026-10","Analitik","Excel dil toplamları, günlük raporlama ve video başlıklarının okunabilirliği iyileştirildi."],
["2026-09","Proje Başlangıcı","e-NetCoM web sitesinin ilk ana sayfa ve sunucu sürümleri oluşturuldu; proje için çalışan temel web altyapısı kuruldu."],
["2026-09","Site Mimarisi","Ana sayfanın proje, haberler, etki, faaliyetler, iller, uluslararası çalışmalar, çıktılar, atölye, medya, ağ, veritabanı, akademi, iyi uygulamalar, ortaklar ve iletişim alanları geliştirildi."],
["2026-09","Yönetim Paneli","Yönetim ekranının ilk sürümleri oluşturuldu ve ana siteyle birlikte çok sayıda iterasyonla geliştirildi."],
["2026-09","Analitik Altyapısı","Ziyaret, oturum, bölüm görüntüleme, il haritası etkileşimi, video açma ve indirme gibi kullanıcı etkileşimlerini ölçen analitik altyapı geliştirildi."],
["2026-09","Raporlama","Yönetim panelinde tarih aralığına göre analitik verilerin görüntülenmesi ve Excel olarak dışa aktarılması için raporlama altyapısı oluşturuldu."],
["2026-09","İl Ağı","Türkiye illeri ve proje faaliyetlerini görünür kılan il haritası ve ağ yapısı geliştirildi; saha içerikleriyle ilişkilendirildi."],
["2026-09","Erişilebilirlik","Dil değişimine bağlı erişilebilirlik seçenekleri ve kullanıcı arayüzü etiketleri iyileştirildi."],
["2026-09","Ana Sayfa","Hero alanına kompakt görsel carousel eklendi; harita, ağ paneli ve proje vitrini birden fazla tasarım turunda geliştirildi."],
["2026-09","Saha Görselleri","Tunceli, Viyana, Ankara ve İzmir Gençlik İklim Medya Zirvesi saha içerikleri hero vitrinine taşındı; yinelenen ve hatalı görseller düzeltildi."],
["2026-09","Galeri","Galeri sayfası site yapısına dahil edildi ve ana sayfa geliştirmeleriyle birlikte güncellendi."],
["2026-09","Analitik","Dil ve günlük raporlama hesapları iyileştirildi; video adları kullanıcı tarafından okunabilir başlıklara dönüştürüldü."],
["2026-09","Raporlama","Excel dışa aktarımındaki dil toplamları yönetim paneliyle tutarlı hale getirildi."],
["2026-09","YouTube","Yönetim panelindeki YouTube istatistikleri geliştirildi; hashtag kampanyaları oynatma listesi ve çok dilli görüntülenme etiketleri eklendi."],
["2026-09","Altyapı","Sunucu, ana sayfa ve yönetim panelinde çok sayıda ara sürüm ve stabilizasyon çalışması yapılarak site bugünkü temel yapısına taşındı."],
["2026-09","Çok Dillilik","Dinamik bölüm etiketleri, uluslararası buluşmalar ve erişilebilirlik seçeneklerinin dil değişimleri düzeltildi."],
["2026-09","Mobil / UX","Mobil harita ve ağ tablosu yerleşimi geliştirildi."],
["2026-09","Marka","e-NetCoM faviconu oluşturuldu ve logo ile uyumlu hale getirildi."],
["2026-09","SEO Altyapısı","robots.txt ve sitemap.xml oluşturuldu ve sonraki sayfalarla güncellendi."]
];

const RELEASE_NOTES_EN = [
["2027-01-01","Green Guide: Energy labels and savings claims","Published a trilingual article with sources, kWh comparisons, savings-claim checks and a ten-minute classroom exercise. Linked the home-energy guide and Energy Detective quiz; corrected the environmental survey card summary. Each archive now contains 87 articles."],
["2026-12-31","Green Academy V9 – question bank quality update","Balanced answer options in all three languages while preserving 80 quizzes and 500 question IDs. Revised scenario and calculation items, explanations and references; version-specific analytics preserve earlier records."],
["2026-12-30","Green Academy","Published a trilingual 20-topic, 80-quiz, 500-question learning area with 20 official video covers and inline players, Green Guide references, on-device progress and classroom quiz sharing. Homepage and navigation links added; COP31 moved into More."],
["2026-12-24", "Public service spot broadcast total updated to 178", "The two public service spots now show 178 TV broadcasts. Flash Haber was removed from the current list; the homepage, Project Outputs, press archive and admin panel now show 7 channels."],
["2026-12-23", "Antalya school announcement added to the institutional archive", "The school’s 21 December announcement about the 18 December in-person training was added in all three languages with its original link. The archive now contains 87 entries."],
["2026-12-23", "Four host-school announcements added to the media archive", "Original announcements from Eskişehir, Tekirdağ, Adana and Denizli were added under Institutional. Publication and training dates are shown separately. The archive now contains 86 entries in each language."],
["2026-12-20","Antalya in-person training added","The 18 December 2026 session at Aldemir Atilla Konuk Anadolu Lisesi was recorded with 50 participants. The programme poster and three field photos are available in the province gallery."],
["2026-12-25", "Green Guide: Intention and behaviour in environmental surveys", "A three-language article uses the Vienna WP3 workshops to distinguish a survey score from evidence of behaviour. It includes a classroom exercise and sources. Each archive now contains 86 articles."],
["2026-12-18", "Green Guide: Event attribution in wildfire reporting", "An article using the July 2025 eastern Mediterranean wildfires to distinguish ignition from fire weather was published in three languages with an exercise and sources. Archives and sitemaps were updated."],
["2026-12-16","Eskişehir in-person training added","The 16 December 2026 session at Borsa İstanbul Fen Lisesi was recorded with 28 participants. The programme poster and six original field photos are available in the province gallery."],
["2026-12-15","Consistent content and navigation across three languages","Updated localisation and language links on the homepage, education map and archive, galleries, international activities, e-Centre, Project Outputs, COP31 and Green Guide. Fixed missing e-Centre filter matches; training and article totals are unchanged."],
["2026-12-15","Project Outputs navigation simplified","Added a compact section menu, distinct research and media areas, and collapsible digital activism tools. Kept the Vienna WP3 link and all three languages."],
["2026-12-15","University of Vienna WP3 research summary","A short summary of the four workshops was added to Project Outputs in Turkish, English and German, with a direct link from WP3 on the homepage. The summary covers workshop topics, survey findings and students’ preferred communication formats."],
["2026-12-14","84 Green Guide articles in each language","English and German translations of nine articles were published with activities and sources. Language links, six localised diagrams and sitemaps were updated."],
["2026-12-14","Green Guide article counts","The count now comes from each language archive’s published story cards: 84 in Turkish, 75 in English and 75 in German."],
["2026-12-14","Bolu, Giresun and Kilis: Field photos","An image from the joint online training on 12 December was added to each province gallery. Programme posters and attendance records were unchanged."],
["2026-12-12", "Joint online training for Bolu, Giresun and Kilis", "The 12 December session brought together 17 attendees from Bolu, 15 from Giresun and 29 from Kilis. One session accounts for all 61 attendees; the three programme posters and sitemap were updated."],
["2026-12-11", "Green Guide: Risk language in environmental headlines", "A 10-minute classroom exercise using MGM’s 2026 water-year data to distinguish baselines, geographic scale and drought claims was published in three languages. Guide archives, related links and sitemaps were updated."],
["2026-12-07","28 November joint online training image","The training image was added separately to the Amasya, Artvin, Kastamonu, Kırıkkale and Nevşehir galleries. Existing programme posters and attendance records were unchanged."],
["2026-12-07","21 November joint online training image","The same training image was added to the individual Batman, Çanakkale, Düzce and Yalova galleries. Programme posters, the session record and attendance figures were unchanged."],
["2026-12-07","Homepage training coverage by province","The initial homepage now derives province counts from training records in all three languages. The map legend matches the rendered page: 25 in-person and 43 online provinces. Training records were unchanged."],
["2026-12-06","Green Guide: environmental news and media literacy","Four new topics cover algorithms, echo chambers, doomscrolling and false balance in three languages. Climate misinformation and image verification were expanded with practical exercises. Language links and sitemaps were updated."],
["2026-12-06","Multilingual homepage and Green Guide SEO improvements","Homepage navigation, press and guide copy and language-specific links were corrected in English and German. Default-language annotations were added on 15 Green Guide pages, image dimensions on three pages, and three topics were expanded with practical examples in all three languages."],
["2026-12-06","Press archives synchronized across all three languages","The Turkish, English and German press archives now share 82 records. Original headlines and source links were preserved. Page counters, structured data and return links were corrected; localized archives are synchronized from the Turkish archive at deployment."],
["2026-12-06","6 December Çorum training and programme poster","The Çorum training record with 32 participants was verified in the training archive and on the map. The JPG poster was added to Çorum’s Programme link and the gallery was included in the sitemap in three languages. Project totals reached 44 sessions, 68 provinces and 2,985 participants."],
["2026-12-05","Improved search discoverability for the training archive and province galleries","All 43 training sessions are rendered in the initial response in three languages. Three language versions of 30 verified province galleries were added to the sitemap, and the SEO panel now compares published galleries against the sitemap. The English and German homepages now link to their respective press archives."],
["2026-12-05","5 December joint online training and programme poster","The joint online training for Bitlis (25), Elazığ (23), Karabük (28), Kars (37) and Tokat (34) was recorded as one session with 147 participants. The JPG programme poster was added to each province’s Programme link. Project totals reached 43 sessions, 67 provinces and 2,953 participants."],
["2026-12-05","Admin dashboard and mobile navigation simplified","The dashboard was grouped into five tabs: Overview, Training, Visitors, Media and Press, and Reports. Training totals were brought to the top of the overview, date filters kept in the relevant sections, and less-used metrics moved into detail views."],
["2026-12-05","Consent-based visitor measurement extended beyond the homepage","Visitor measurement was extended, subject to consent, to the Training Archive, Green Guide, E-Centre, Press, COP31 and galleries. Historical homepage-only records are marked separately; previously unmeasured page visits were not backfilled."],
["2026-12-05","Visitor reporting periods and mobile chart corrected","Reporting periods follow Türkiye time, and the live visitor indicator is hidden for historical selections. The mobile chart provides daily, weekly or monthly summaries while the daily CSV remains available."],
["2026-12-05","Training counts and exports validated","Province attendance in shared sessions was separated to eliminate double counting. Separate session-level and province-level CSVs independently reconciled to 2,806 participants across 42 sessions and 62 provinces. The detailed report gained a mobile card layout and province, date and training-type filters."],
["2026-12-05","Press inventory, YouTube and technical SEO reports aligned","The admin dashboard and public press archive now draw on the same 82 press records. The YouTube figures show the data timestamp and identify missing series. A data-reading issue in the technical SEO report was resolved, and Word, Excel, print/PDF and SEO outputs were checked."],
["2026-12-05","Mobile site layout and training posters updated","The menu, language controls, impact cards and dashboard date fields were corrected on narrow screens. Posters for Malatya, Erzurum, Van and Trabzon and for shared online sessions were linked from the relevant provinces’ Programme entries. Photo links are hidden where no photos exist, while available posters remain accessible."],
["2026-12-10","Public service spot broadcasts reach 167","FLASH HABER was added to VİA monitoring; the totals are now 8 channels and 167 broadcasts."],
["2026-11-06","Public service spot broadcasts reach 130","VİA monitoring now records 130 television broadcasts of two e-NetCoM public service spots, up from 101. The homepage, Outputs page and admin dashboard were updated; the seven-channel count remains unchanged."],
["2026-11-06","Mardin training and education statistics updated","Added the 6 November face-to-face training at Prof. Dr. Necmettin Erbakan Anatolian High School in Mardin with 47 participants. Current totals: 33 training sessions, 39 provinces and 1,936 participants."],
["2026-11-04","Diyarbakır training added","Recorded the 4 November face-to-face training at Ali Emiri Anatolian High School with 91 participants."],
["2026-10-31","Improved structured SEO data","Added language-aware WebPage and BreadcrumbList JSON-LD for eight main pages in three languages while retaining existing Project/WebSite schemas. Live indexing and mobile speed still require verification. Public page layouts were unchanged."],
["2026-10-31","Expanded administration analytics","Admin-only analytics now include page views, pages per session, entry pages, traffic source groups, interactions and project content usage. Default event retention is 730 days and 250,000 events; previously purged events cannot be recovered. Public site files were not modified."],
["2026-10-31","Training archive cards standardized","All 31 training cards now use a consistent field order: location/session, training type, date, participant count and available media links. Inconsistently available venue and time details were removed from card display without changing training records or counts. Card heights and media links were aligned."],
["2026-10-31","Media links added to all training archive cards","All 31 training cards were checked against the GitHub gallery manifest. Photo Archive and Programme links are now shown only when the corresponding files exist; shared multi-province sessions remain counted once."],
["2026-10-31","Corrected back navigation in province galleries","Shared media folders no longer cause Turkish province galleries to be classified as international events. Turkish provinces return to the training map, while international events return to International Activities."],
["2026-10-31","Joint online training for five provinces and site statistics","On 31 October 2026, a single 12:00–14:00 online session served Bingöl, Çankırı, Edirne, Muş and Sivas with 178 participants. It appears in five provinces but counts as one session and 178 participants. Updated totals: 31 sessions, 37 provinces, 1,782 participants; 19 in-person (1,145) and 12 online (635). Homepage, training archive and multilingual statistics updated."],
["2026-10-28","SEO V2: performance, image quality and measurement","Replaced layout-based hero animation with transforms, prioritized the hero image and added high-resolution project photos for news cards. Server-prepared EN/DE HTML preserves language switching. Existing GA4 loads only after explicit analytics consent with a withdrawal control."],
["2026-10-28","SEO and gallery access","Added language-aware canonical, reciprocal hreflang, Open Graph/Twitter metadata, permanent index.html redirect and security headers. Galleries now use a local media manifest; training data preserved."],
["2026-10-27","Kayseri face-to-face training and statistics updated","The 27 October 2026 training at Kayseri Science High School with 90 participants was added to the province map, training records and gallery links. Updated totals: 30 trainings, 32 provinces and 1,604 participants. Media is loaded from public/kayseri/."],

["2026-10-24","Province map analytics tracking corrected","SVG province clicks are now tracked; the admin map no longer truncates to the top 12 provinces. The map counts province-detail clicks, not visitors’ geographic origins. Persistent storage verified."],
["2026-10-24","Admin province map interactions improved","Added clickable and keyboard-accessible provinces, list-to-map highlighting and search matching to the 81-province analytics map. Existing analytics data was preserved."],
["2026-10-24","Joint Gümüşhane and Şırnak online training added","One online training held on 24 October 2026 across two provinces with 51 participants. Totals updated to 29 trainings, 31 provinces and 1,514 participants; homepage map and training statistics synchronized."],
["2026-10-24","Public service spots reach 101 TV broadcasts","VİA monitoring now records 101 broadcasts of the two e-NetCoM public service spots across seven TV channels, up from 76. Homepage, Outputs, admin dashboard and TR/EN/DE text were synchronized; historical release notes retained."],
["2026-10-23","Balıkesir face-to-face training added","Added the 23 October 2026 Balıkesir training at Muharrem Hasbi Anadolu Lisesi with 30 participants. Totals are now 28 trainings across 29 provinces with 1,463 participants."],
["2026-10-23","Training statistics and multilingual copy aligned","Verified 27 trainings, 28 provinces and 1,433 participants. Updated initial homepage map legends to 17 face-to-face and 11 online provinces, clarified the 81-province communication network, and aligned training-page translations and README figures."],
["2026-10-19","WP3 training programme scope descriptions revised","The peer educator development programme now describes its face-to-face and digital (hybrid) format. The face-to-face and digital programme descriptions refer respectively to Türkiye’s 30 metropolitan municipality provinces and 51 other provinces. TR/EN/DE copy updated; completed-training statistics unchanged."],
["2026-10-19","Training indicator and joint-event text simplified","The province KPI now shows only the number 27 without a redundant suffix. Removed the parenthetical once-counted explanation from the joint Bartın–Zonguldak event card. Training and attendee calculations remain unchanged."],
["2026-10-19","Gallery buttons restored for Bartın and Zonguldak","Restored the Field Photos and Program Flow buttons in the province detail cards for both Bartın and Zonguldak. Shared training data and counters are unchanged."],
["2026-10-19","Training archive and joint-province map labels refined","Replaced the technical training-list heading with a clearer title. Clarified that the 48 attendees of the joint Bartın–Zonguldak event are counted once, labeled the shared attendance in both province details, and hid gallery links without available content. Training and province totals remain unchanged."],
["2026-10-19","Joint Bartın and Zonguldak online training recorded","The completed 17 October 2026 online session with 48 participants is linked to both provinces on the 81-province map, while counted once in totals: 26 training events, 27 provinces and 1,325 participants. Media slots are prepared in both province cards pending asset upload."],
["2026-10-19","Public service spots reach 76 TV broadcasts","Following updated VİA monitoring figures, the two public service spots now total 76 broadcasts, up from 45. The existing 7-channel list is retained; homepage and Outputs page figures and TR/EN/DE descriptions are synchronized."],
["2026-10-12","Public spot figures synchronized sitewide","After the Outputs page, the homepage TV summary now shows 2 spots, 7 TV channels and 45 broadcasts. Homepage copy in TR/EN/DE and the admin channel list now include K Kardelen TV, MK TV and Yeni Kocaeli TV. Historical release notes remain unchanged."],
["2026-10-12","Public service spots reach 45 broadcasts on 7 channels","Added K KARDELEN TV, MK TV and YENİ KOCAELİ TV to the VİA channel list. The two public service spots now total 45 identified broadcasts across 7 channels, up from 30 across 4. Outputs page updated in TR/EN/DE."],
["2026-10-10","Outputs page closing section spacing fixed","Removed forced three-row equal heights in the international outputs and dissemination sections. Cards now size to their content, and the Bucharest card HTML closing tag was corrected. Mobile layout, links and all three languages are preserved."],
["2026-10-09","Interactive admin traffic analytics","Added hover/touch day selection, readable detail panel, 7/30/90-day filters, bar/line switch, total/average/peak summaries, dated project event markers and PNG/CSV export. Existing analytics data and other admin panels remain unchanged."],
["2026-10-09","Short-film review PDF linked","Connected the uploaded 15 May 2026 Environment and Sustainability Through Short Films PDF to the WP4 event list, replacing the pending PDF label."],
["2026-10-09","WP4 events table height fix","The desktop event list now fills the full height of the three adjacent information cards. Excess blank space is removed; only overflowing events scroll. Mobile and other homepage sections remain unchanged."],
["2026-10-09","WP4 science and media network events","Added search, desktop scrolling, mobile show-more and newest-first sorting to the event list. Added the 15 May 2026 short-film review event; its PDF is marked pending until uploaded."],
["2026-10-08","Public service spot broadcast count updated","The VİA-monitored TV broadcast total increased from 26 to 30. Updated the homepage, Project Outputs (TR/EN/DE) and admin dashboard while preserving historical release notes."],
["2026-10-06","Vienna label translation fix","Connected the previously hard-coded VIENNA · 2026 label directly to the TR-EN-DE translation key; Turkish now displays VİYANA · 2026."],
["2026-10-06","International card labels","Matched the Bucharest Planned meta label typography to the Vienna card and localized the Vienna city label through the TR-EN-DE language system: VİYANA, VIENNA and WIEN respectively."],
["2026-10-06","Planned Bucharest output and 3×3 layout","Added a Planned Bucharest card to International Materials with TR-EN-DE translations. The International Materials and Dissemination/Field closing areas now use a symmetrical three-row-per-column desktop layout."],
["2026-10-06","Outputs section labels and alignment","Connected the numbered 01–04 Project Outputs section labels to the TR-EN-DE language system. Balanced the International Materials and Dissemination/Field columns to the same total desktop height and bottom alignment."],
["2026-10-06","Project Outputs compact layout","Reduced and balanced the Output Families cards into a 3+2 layout, removing the isolated final-card appearance. International Materials and Dissemination & Field are now presented side by side in a more compact desktop closing area, while preserving mobile layout and existing links/translations."],
["2026-10-06","Project Outputs design refresh","Redesigned Project Outputs as a more cohesive, institutional output hub aligned with the main site. Public service spots and TV dissemination are now more prominent, while output families, the WP2 digital activism kit, PDF viewer, international materials and field/dissemination content share a consistent visual hierarchy. Existing TR-EN-DE translation, accessibility, video, hashtag and link functionality is preserved."],
["2026-10-06","Homepage TV indicator visual consistency","Matched the homepage 26 TV Broadcasts indicator to the same color and visual treatment as the 2 Public Service Spots and 4 TV Channels cards."],
["2026-10-06","TV broadcast indicator visual consistency","The 26 TV Broadcasts card on Project Outputs now uses the same white-card design as the other indicators, while keeping the number and label fully opaque dark green for clear readability."],
["2026-10-06","TV dissemination translation fix","Integrated the newly added public-spots / TV-dissemination areas on the homepage and Project Outputs with the existing TR-EN-DE language systems. Titles, descriptions, indicators, public-spot names and source text now update correctly when the language changes."],
["2026-10-06","Public spot access and visibility","Linked the homepage 2 Public Service Spots indicator to the public-spot player in Media. Both e-NetCoM public service spots can now be watched inline from YouTube on Project Outputs, and the contrast of the 26 TV broadcasts card was corrected."],
["2026-10-06","Public service spots / TV dissemination","Added the verified VİA broadcast-monitoring result for two e-NetCoM public service spots: 26 broadcasts across Show Türk, Bloomberg HT, Kanal 3 and Cartoon Network. The figures are now visible in homepage impact indicators, Project Outputs and the admin panel."],
["2026-10-05","Gallery regression fix","Fixed the JavaScript initialization-order error introduced after PR #51 that left all event galleries stuck on the loading screen. Gallery SEO now runs only after city title mappings are initialized, restoring province and international galleries."],
["2026-10-05","Language and SEO quality fixes","Resolved the remaining translation and SEO inconsistencies from the Astra O4–O5 regression check: database language switching, Outputs slogan, international city names, duplicate homepage meta description and gallery language/SEO metadata."],
["2026-10-05","Kırklareli / Gallery","The Kırklareli event gallery folder was moved from the Turkish-character path public/kırklareli/ to the URL-safe public/kirklareli/ path. The 01.png field image and afis.png programme poster were preserved and connected to the gallery."],
["2026-10-05","Training / KPI QA","After the Kırklareli training, homepage training KPI defaults were updated to 25 trainings, 25 provinces, 1,277 participants and 9 online trainings; activity and distribution counters now fully refresh from training data. The stale Open Graph title on the training page was also corrected."],
["2026-10-05","Map / Quality","Province matching on the Türkiye map was rebuilt using actual plate codes instead of alphabetical order, fixing incorrect location/label risks for Kırklareli, Kırıkkale and provinces in the 68–81 plate-code range."],
["2026-10-05","Gallery / Quality","The event gallery was hardened against an endless Loading visuals state by adding a timeout to the GitHub contents request while preserving the CDN fallback flow."],
["2026-10-05","Training / Kırklareli","The online training delivered for Kırklareli on 3 October 2026 was added with 15 participants; training counts, participant totals and province-level map data were updated."],
["2026-10-04","Project Outputs / Content","The Project Outputs page was expanded from a WP2 hashtag-focused page into a comprehensive Outputs Centre bringing together Digital Communication & Awareness, Training, Knowledge & Resources, International Work, and Dissemination & Field outputs."],
["2026-10-04","Project Outputs / UX","The Hashtag Library was compacted to show the first six cards by default; category filters and copy actions were preserved, with controls added to reveal all hashtags and collapse the list again."],
["2026-10-04","Homepage / Project Outputs","The homepage Project Outputs preview was refreshed to represent the broader Outputs Centre; the old WP2/PDF-focused copy was removed, five output areas were summarized, and the CTA was changed to Explore all outputs."],
["2026-10-04","Quality / Homepage","A legacy multilingual script that reverted the refreshed Project Outputs card to old WP2 and PDF copy after page load was removed, ensuring the current content and CTA remain authoritative."],
["2026-10-04","Content / Multilingual","The homepage Project Outputs heading was updated to Discover e-NetCoM outputs in one place; Turkish, English and German copy was completed for the Outputs Centre, hashtag controls and refreshed homepage content."],
["2026-10-04","Multilingual / UX","A visible TR / EN / DE language selector was added to the standalone Project, Training, International Activities and Database pages, and English and German translations of page content were completed."],
["2026-10-04","Multilingual / Navigation","The active homepage language is now carried into standalone HTML pages; language parameters were added to links so the selected language is preserved across page navigation."],
["2026-10-04","Quality / Multilingual","JavaScript scope and runtime errors that blocked the standalone language selector were fixed, making live switching between TR / EN / DE reliable."],
["2026-10-04","Homepage / UX","The duplicated activity summary below Impact Indicators was replaced with an Impact Areas section covering Education & Awareness, International Cooperation, Digital Communication and Dissemination Network."],
["2026-10-04","Quality / Reporting","Chart components were removed from the analytics workbook to eliminate Excel recovery and compatibility warnings; data tables, institutional formatting and localized labels were retained in a more stable XLSX structure."],
["2026-10-04","Quality / Reporting","Excel chart OOXML compatibility was strengthened to address the workbook recovery warning; chart caches and workbook compatibility information were added."],
["2026-10-04","Reporting","The General Summary title was improved for readability; unnecessary legends were removed and report-facing event labels were localized."],
["2026-10-04","Mobile / Management Panel","Province-map guidance was adapted to device type, with touch guidance on mobile and hover guidance on desktop."],
["2026-10-04","Mobile / Management Panel","The mobile province-interest map was made more compact, the Türkiye map was enlarged and the province list was adjusted to avoid overlap with the back-to-top control."],
["2026-10-04","Quality / Management Panel","SVG province matching was improved with Turkish-character-tolerant matching and better scrolling behaviour."],
["2026-10-04","Reporting","Daily visit, device and language visualizations were introduced during report development and report labels were localized."],
["2026-10-04","Reporting","The Excel report was redesigned with institutional colours, heading styles, column widths, frozen headers, filters, borders and print settings."],
["2026-10-04","Management Panel","The management panel was redesigned with KPI cards, a quick overview, improved traffic area, Türkiye province interaction map, content-performance cards and a renewed login screen."],
["2026-10","SEO","A searchable standalone database SEO page was created, added to the sitemap and linked from the homepage; its content was expanded."],
["2026-10","SEO","The project outputs page content and SEO structure were improved."],
["2026-10","SEO","A standalone international activities SEO page was created with metadata, content, sitemap and homepage links."],
["2026-10","SEO","A standalone trainings SEO page was created with training-network data, sitemap and homepage links."],
["2026-10","SEO","A standalone project SEO page was created and expanded with structured data and richer content."],
["2026-10","SEO","Technical SEO, canonical URL, robots metadata, Open Graph, Twitter metadata and JSON-LD were added to the homepage; the meta description was refined."],
["2026-10","Quality","The mobile database link, international badges, project activity metrics and German WP2 title/subtitle were corrected."],
["2026-10","Analytics","The hashtag campaigns playlist and multilingual view labels were added to YouTube statistics."],
["2026-10","Analytics","Excel language totals, daily reporting and the readability of video titles were improved."],
["2026-09","Project Launch","The first homepage and server versions of the e-NetCoM website were created and the working web foundation was established."],
["2026-09","Site Architecture","Homepage areas for project, news, impact, activities, provinces, international work, outputs, workshop, media, network, database, academy, good practices, partners and contact were developed."],
["2026-09","Management Panel","The first versions of the management interface were created and iteratively developed together with the main site."],
["2026-09","Analytics Infrastructure","An analytics foundation was developed to measure visits, sessions, section views, province-map interactions, video opens and downloads."],
["2026-09","Reporting","Reporting infrastructure was created to display analytics by date range and export them from the management panel."],
["2026-09","Province Network","A Türkiye province map and network structure were developed to make project activities visible and connect them with field content."],
["2026-09","Accessibility","Accessibility options and interface labels related to language switching were improved."],
["2026-09","Homepage","A compact visual hero carousel was added; the map, network panel and project showcase were refined through multiple design iterations."],
["2026-09","Field Visuals","Field content from Tunceli, Vienna, Ankara and the İzmir Youth Climate Media Summit was brought into the hero showcase; duplicate and incorrect visuals were corrected."],
["2026-09","Gallery","The gallery page was integrated into the site structure and updated alongside homepage improvements."],
["2026-09","Analytics","Language and daily reporting calculations were improved; video names were converted into user-readable titles."],
["2026-09","Reporting","Language totals in Excel export were aligned with the management panel."],
["2026-09","YouTube","YouTube statistics in the management panel were improved with the hashtag campaigns playlist and multilingual view labels."],
["2026-09","Infrastructure","Numerous intermediate releases and stabilization improvements were made across the server, homepage and management panel."],
["2026-09","Multilingual","Language switching for dynamic section labels, international meetings and accessibility options was corrected."],
["2026-09","Mobile / UX","Mobile map and network-table layouts were improved."],
["2026-09","Brand","The e-NetCoM favicon was created and aligned with the visual identity."],
["2026-09","SEO Infrastructure","robots.txt and sitemap.xml were created and subsequently updated as new pages were added."]
];

function docxRun(text,opt={}){
  const props=(opt.bold?"<w:b/>":"")+(opt.color?'<w:color w:val="'+opt.color+'"/>':"")+(opt.size?'<w:sz w:val="'+opt.size+'"/>':"");
  return '<w:r>'+(props?'<w:rPr>'+props+'</w:rPr>':"")+'<w:t xml:space="preserve">'+xmlEscape(text)+'</w:t></w:r>';
}
function docxP(text,opt={}){
  const ppr='<w:pPr>'+(opt.style?'<w:pStyle w:val="'+opt.style+'"/>':"")+(opt.align?'<w:jc w:val="'+opt.align+'"/>':"")+(opt.keep?'<w:keepNext/>':"")+(opt.before||opt.after?'<w:spacing w:before="'+(opt.before||0)+'" w:after="'+(opt.after||0)+'"/>':"")+'</w:pPr>';
  return '<w:p>'+ppr+docxRun(text,opt)+'</w:p>';
}
function docxPageBreak(){return '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';}
function docxToc(en=false){
 const heading=en?"CONTENTS":"İÇİNDEKİLER";
 const fallback=en?"Contents are updated automatically when the document is opened.":"İçindekiler, belge açıldığında otomatik olarak güncellenir.";
 return '<w:p><w:pPr><w:pStyle w:val="TOCHeading"/></w:pPr>'+docxRun(heading,{bold:true,color:"176B52",size:28})+'</w:p>'+
 '<w:p><w:r><w:fldChar w:fldCharType="begin" w:dirty="true"/></w:r><w:r><w:instrText xml:space="preserve"> TOC \\o "1-2" \\h \\z \\u </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>'+xmlEscape(fallback)+'</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>';
}
function releaseLabel(date,lang){
 if(/^\d{4}-\d{2}-\d{2}$/.test(date)){
  const locale=lang==="en"?"en-GB":"tr-TR";
  return new Intl.DateTimeFormat(locale,{day:"numeric",month:"long",year:"numeric",timeZone:"UTC"})
   .format(new Date(date+"T00:00:00Z")).toLocaleUpperCase(locale);
 }
 if(lang==="en"){if(date==="2026-10")return "OCTOBER 2026";if(date==="2026-09")return "SEPTEMBER 2026";}
 if(date==="2026-10")return "EKİM 2026";if(date==="2026-09")return "EYLÜL 2026";return date;
}
function releaseReportNotes(lang){
 return [...(lang==="en"?RELEASE_NOTES_EN:RELEASE_NOTES)].sort((a,b)=>b[0].localeCompare(a[0]));
}
function releaseReportPeriod(notes,lang){
 const months=[...new Set(notes.map(([date])=>date.slice(0,7)))].sort();
 if(!months.length)return "";
 const label=(month,year)=>new Intl.DateTimeFormat(lang==="en"?"en-GB":"tr-TR",{
  month:"long",...(year?{year:"numeric"}:{}),timeZone:"UTC"
 }).format(new Date(month+"-01T00:00:00Z"));
 const first=months[0],last=months.at(-1);
 if(first===last)return label(first,true);
 return label(first,first.slice(0,4)!==last.slice(0,4))+" – "+label(last,true);
}
function buildReleaseNotesDocx(lang="tr"){
 const en=lang==="en", notes=releaseReportNotes(lang);
 const now=new Date();
 const date=now.toLocaleDateString(en?"en-GB":"tr-TR",{day:"2-digit",month:"long",year:"numeric",timeZone:"Europe/Istanbul"});
 const time=now.toLocaleTimeString(en?"en-GB":"tr-TR",{hour:"2-digit",minute:"2-digit",second:"2-digit",timeZone:"Europe/Istanbul"});
 const areas=new Set(notes.map(x=>x[1])).size;
 const months=new Set(notes.map(x=>x[0].slice(0,7))).size;
 const T=en?{
  title:"DEVELOPMENT & RELEASE REPORT",sub:"Project Development History",report:"REPORT INFORMATION",date:"Report date",time:"Report time",zone:"Time zone",zonev:"Türkiye (UTC+3)",status:"Document status",statusv:"Current as of generation time",summary:"EXECUTIVE SUMMARY",summaryText:"This report documents the development history of the e-NetCoM website and management environment from its initial implementation through the current release. It consolidates site architecture, analytics, reporting, multilingual, mobile UX, SEO, media, infrastructure and quality improvements into a single institutional record.",overview:"DEVELOPMENT OVERVIEW",recent:"LATEST UPDATES",chrono:"CHRONOLOGICAL DEVELOPMENT RECORD",areas:"WORK AREAS",about:"DOCUMENT NOTES",aboutText:"This document is generated by the e-NetCoM Management Centre from the maintained release-note dataset. The report date and time reflect the moment the file is generated. Future registered improvements will appear in subsequent exports.",records:"development records",months:"months of development",work:"work areas",period:"REPORTING PERIOD",periodv:releaseReportPeriod(notes,lang),prepared:"Prepared by",preparedv:"e-NetCoM Management Centre",coverText:"Institutional record of the platform’s development, reporting, analytics, SEO, mobile experience and quality improvements."
 }:{
  title:"GELİŞTİRME VE SÜRÜM RAPORU",sub:"Proje Geliştirme Tarihçesi",report:"RAPOR BİLGİLERİ",date:"Rapor tarihi",time:"Rapor saati",zone:"Saat dilimi",zonev:"Türkiye (UTC+3)",status:"Doküman durumu",statusv:"Oluşturulma anı itibarıyla güncel",summary:"YÖNETİCİ ÖZETİ",summaryText:"Bu rapor, e-NetCoM web sitesi ve yönetim ortamının ilk kurulumundan mevcut sürüme kadar gerçekleştirilen geliştirme çalışmalarını kurumsal bir kayıt halinde sunar. Site mimarisi, analitik, raporlama, çok dillilik, mobil kullanıcı deneyimi, SEO, medya, altyapı ve kalite geliştirmeleri tek dokümanda kronolojik olarak bir araya getirilmiştir.",overview:"GELİŞİM ÖZETİ",recent:"SON GÜNCELLEMELER",chrono:"KRONOLOJİK GELİŞTİRME KAYDI",areas:"ÇALIŞMA ALANLARI",about:"DOKÜMAN HAKKINDA",aboutText:"Bu doküman e-NetCoM Yönetim Merkezi tarafından tutulan sürüm notu veri setinden oluşturulur. Rapor tarihi ve saati dosyanın üretildiği anı gösterir. Kayda eklenen yeni geliştirmeler sonraki rapor çıktılarında yer alır.",records:"geliştirme kaydı",months:"aylık geliştirme süreci",work:"çalışma alanı",period:"RAPOR DÖNEMİ",periodv:releaseReportPeriod(notes,lang),prepared:"Hazırlayan",preparedv:"e-NetCoM Yönetim Merkezi",coverText:"Platformun geliştirme, raporlama, analitik, SEO, mobil deneyim ve kalite çalışmalarını bir araya getiren kurumsal gelişim kaydı."
 };
 let body="";
 body+=docxP("e-NetCoM",{align:"center",bold:true,color:"176B52",size:54,before:620,after:120});
 body+=docxP("ENVIRONMENTAL COMMUNICATION AND MEDIA NETWORK",{align:"center",bold:true,color:"6B7F77",size:17,after:360});
 body+=docxP(T.title,{align:"center",bold:true,color:"173F34",size:36,after:120});
 body+=docxP(T.sub,{align:"center",color:"4E6B61",size:25,after:260});
 body+=docxP(T.coverText,{align:"center",color:"536B62",size:20,after:420});
 body+=docxP(T.period,{align:"center",bold:true,color:"176B52",size:19,after:50});
 body+=docxP(T.periodv,{align:"center",bold:true,color:"173F34",size:25,after:300});
 body+=docxP(notes.length+" "+T.records+"   •   "+areas+" "+T.work+"   •   "+months+" "+T.months,{align:"center",bold:true,color:"176B52",size:20,after:340});
 body+=docxP((en?"REPORT GENERATED":"RAPOR OLUŞTURMA BİLGİSİ"),{align:"center",bold:true,color:"6B7F77",size:17,after:45});
 body+=docxP(date+" · "+time+" · Türkiye (UTC+3)",{align:"center",color:"4E6B61",size:19,after:300});
 body+=docxP(T.prepared+": "+T.preparedv,{align:"center",bold:true,color:"173F34",size:19,after:80});
 body+=docxP("enetcomproject.com",{align:"center",color:"6B7F77",size:18});
 body+=docxPageBreak();
 body+=docxToc(en)+docxPageBreak();
 body+=docxP(T.report,{style:"Heading1",bold:true,color:"176B52",size:28,after:160});
 for(const [a,b] of [[T.date,date],[T.time,time],[T.zone,T.zonev],[T.status,T.statusv]]) body+=docxP(a+": "+b,{size:20,after:80});
 body+=docxP(T.summary,{style:"Heading1",bold:true,color:"176B52",size:28,before:260,after:120})+docxP(T.summaryText,{size:20,after:150});
 body+=docxP(T.overview,{style:"Heading1",bold:true,color:"176B52",size:28,before:260,after:120});
 body+=docxP(notes.length+" "+T.records+" • "+months+" "+T.months+" • "+areas+" "+T.work,{bold:true,color:"173F34",size:21,after:180});
 body+=docxP(T.recent,{style:"Heading1",bold:true,color:"176B52",size:28,before:260,after:120});
 for(const [,area,note] of notes.slice(0,7)) body+=docxP("• "+area+" — "+note,{size:19,after:85});
 body+=docxPageBreak()+docxP(T.chrono,{style:"Heading1",bold:true,color:"176B52",size:28,after:140});
 let last="";
 for(const [d,area,note] of notes){if(d!==last){body+=docxP(releaseLabel(d,lang),{style:"Heading2",bold:true,color:"176B52",size:24,before:230,after:100,keep:true});last=d;}body+=docxP("• "+area+" — "+note,{size:19,after:85});}
 body+=docxPageBreak()+docxP(T.areas,{style:"Heading1",bold:true,color:"176B52",size:28,after:140});
 const grouped=new Map();for(const [,area,note] of notes){if(!grouped.has(area))grouped.set(area,[]);grouped.get(area).push(note);}
 for(const [area,items] of grouped){body+=docxP(area,{style:"Heading2",bold:true,color:"176B52",size:23,before:210,after:90,keep:true});for(const note of items)body+=docxP("• "+note,{size:19,after:75});}
 body+=docxP(T.about,{style:"Heading1",bold:true,color:"176B52",size:28,before:300,after:120})+docxP(T.aboutText,{size:19});
 const document='<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>'+body+'<w:sectPr><w:footerReference w:type="default" r:id="rId1"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:footer="600"/></w:sectPr></w:body></w:document>';
 const styles='<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:rPr><w:rFonts w:ascii="Aptos" w:hAnsi="Aptos"/><w:sz w:val="20"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:outlineLvl w:val="0"/></w:style><w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:outlineLvl w:val="1"/></w:style><w:style w:type="paragraph" w:styleId="TOCHeading"><w:name w:val="TOC Heading"/><w:basedOn w:val="Heading1"/><w:qFormat/></w:style></w:styles>';
 const footer='<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:color w:val="6B7F77"/><w:sz w:val="17"/></w:rPr><w:t>e-NetCoM · '+xmlEscape(T.title)+' · </w:t></w:r><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p></w:ftr>';
 return zipStore([
  {name:"[Content_Types].xml",data:'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/><Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/></Types>'},
  {name:"_rels/.rels",data:'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'},
  {name:"word/_rels/document.xml.rels",data:'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/></Relationships>'},
  {name:"word/document.xml",data:document},{name:"word/styles.xml",data:styles},{name:"word/footer1.xml",data:footer},{name:"word/settings.xml",data:'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:updateFields w:val="true"/></w:settings>'}
 ]);
}
app.get("/api/admin/release-notes.docx",requireAdmin,(req,res)=>{try{const lang=String(req.query.lang||"tr").toLowerCase()==="en"?"en":"tr";const buffer=buildReleaseNotesDocx(lang);res.setHeader("Content-Type","application/vnd.openxmlformats-officedocument.wordprocessingml.document");res.setHeader("Content-Disposition",'attachment; filename="'+(lang==="en"?"e-NetCoM_Development_Release_Report_EN.docx":"e-NetCoM_Gelistirme_Surum_Raporu_TR.docx")+'"');res.setHeader("Cache-Control","no-store");res.send(buffer);}catch(err){console.error("Release report DOCX error:",err);res.status(500).json({error:"Word raporu oluşturulamadı."});}});



function reportLabel(type,value){
 const v=String(value||"").trim(),k=v.toLocaleLowerCase("tr-TR");
 const maps={
  device:{desktop:"Masaüstü",mobile:"Mobil",tablet:"Tablet"},
  language:{tr:"Türkçe",en:"İngilizce",de:"Almanca",fr:"Fransızca",es:"İspanyolca",ar:"Arapça"},
  section:{proje:"Proje",haberler:"Haberler",faaliyetler:"Faaliyetler",etki:"Etki",atolye:"Atölye",iller:"İller",ciktilar:"Çıktılar",uluslararasi:"Uluslararası",medya:"Medya",network:"Ağ / Network",veritabani:"Veritabanı",akademi:"Akademi",iyi:"İyi Uygulamalar",ortaklar:"Ortaklar",iletisim:"İletişim"}
 };
 return maps[type]?.[k]||v;
}
function cleanDownloadName(v){
 let x=String(v||"").split("?")[0].split("#")[0].replace(/^\/+/,""),name=x.split("/").pop()||x;
 try{name=decodeURIComponent(name)}catch{}
 name=name.replace(/\.[^.]+$/,"").replace(/^\d+[_-]*/,"").replace(/[_-]+/g," ").replace(/\s+/g," ").trim();
 return name||"İndirilen içerik";
}
function cleanAnalyticsItems(items,type){
 return (items||[]).map(x=>({name:type==="download"?cleanDownloadName(x.name):reportLabel(type,x.name),count:Number(x.count)||0}));
}
function cleanVideoItems(items){
 return (items||[]).filter(x=>{const n=String(x.name||"");return n&&!/^https?:\/\//i.test(n)&&!/[?#](wp=|medya)/i.test(n)&&!/^\/?assets\//i.test(n)}).map(x=>({name:String(x.name).replace(/\s+/g," ").trim(),count:Number(x.count)||0}));
}
function trafficInsight(daily){
 const rows=(daily||[]).filter(x=>Number(x.visits)>0);if(!rows.length)return "Günlük trafik eğilimi için yeterli veri bulunmamaktadır.";
 const peak=rows.reduce((a,b)=>Number(b.visits)>Number(a.visits)?b:a,rows[0]);
 const avg=rows.reduce((a,x)=>a+Number(x.visits||0),0)/rows.length;
 return "Günlük trafikte en yüksek değer "+peak.date+" tarihinde "+peak.visits+" oturumla kaydedilmiştir. Aktif gün ortalaması "+Math.round(avg)+" oturumdur.";
}
function reportPct(n,total){return total?Math.round((Number(n)||0)*1000/total)/10:0;}
function reportDuration(sec){if(sec==null)return "Ölçülemedi";sec=Math.max(0,Number(sec)||0);const m=Math.floor(sec/60),ss=Math.round(sec%60);return m?m+" dk "+ss+" sn":ss+" sn";}
function analyticsBarTable(title,items,total,maxItems=8){
 const rows=(items||[]).slice(0,maxItems); if(!rows.length)return docxP("Veri bulunmuyor.",{color:"6B7F77",size:18,after:120});
 const max=Math.max(1,...rows.map(x=>Number(x.count)||0));
 let xml=docxP(title,{bold:true,color:"176B52",size:22,before:160,after:80});
 xml+='<w:tbl><w:tblPr><w:tblW w:w="100%" w:type="pct"/><w:tblBorders><w:insideH w:val="single" w:sz="4" w:color="DCE9E3"/></w:tblBorders></w:tblPr><w:tblGrid><w:gridCol w:w="3000"/><w:gridCol w:w="5200"/><w:gridCol w:w="1300"/></w:tblGrid>';
 for(const item of rows){const n=Number(item.count)||0,pct=reportPct(n,total),bar=Math.max(4,Math.round(n/max*100));xml+='<w:tr><w:tc><w:tcPr><w:tcW w:w="3000" w:type="dxa"/></w:tcPr>'+docxP(String(item.name||"—"),{size:18,after:30})+'</w:tc><w:tc><w:tcPr><w:tcW w:w="5200" w:type="dxa"/></w:tcPr><w:p><w:r><w:rPr><w:color w:val="176B52"/><w:sz w:val="18"/></w:rPr><w:t>'+xmlEscape("█".repeat(Math.max(1,Math.round(bar/5))))+'</w:t></w:r></w:p></w:tc><w:tc><w:tcPr><w:tcW w:w="1300" w:type="dxa"/></w:tcPr>'+docxP(n+" ("+pct+"%)",{bold:true,size:17,after:30})+'</w:tc></w:tr>';}
 return xml+'</w:tbl>';
}
function analyticsDailyTable(daily){
 const rows=(daily||[]).filter(x=>x.visits||x.pageviews).slice(-14);if(!rows.length)return docxP("Seçilen dönemde günlük trafik verisi bulunmuyor.",{color:"6B7F77",size:18});
 const max=Math.max(1,...rows.map(x=>Number(x.visits)||0));
 let xml=docxP("Günlük Ziyaret Eğilimi · Son 14 Aktif Gün",{bold:true,color:"176B52",size:22,before:160,after:80});
 xml+='<w:tbl><w:tblPr><w:tblW w:w="100%" w:type="pct"/></w:tblPr><w:tblGrid><w:gridCol w:w="2200"/><w:gridCol w:w="5700"/><w:gridCol w:w="1300"/></w:tblGrid>';
 for(const x of rows){const n=Number(x.visits)||0,bar=Math.max(1,Math.round(n/max*20));xml+='<w:tr><w:tc>'+docxP(String(x.date),{size:17,after:20})+'</w:tc><w:tc><w:p><w:r><w:rPr><w:color w:val="176B52"/><w:sz w:val="18"/></w:rPr><w:t>'+xmlEscape("█".repeat(bar))+'</w:t></w:r></w:p></w:tc><w:tc>'+docxP(String(n),{bold:true,size:17,after:20})+'</w:tc></w:tr>';}
 return xml+'</w:tbl>';
}
function topInsight(items,total,label){
 const x=(items||[])[0];if(!x)return "Bu başlıkta yeterli veri bulunmamaktadır.";
 const pct=reportPct(x.count,total);return label+" içinde en yüksek pay "+x.name+" kategorisindedir ("+x.count+", %"+pct+").";
}
function reportMeasurementNote(stats){
  const m=stats.measurement;
  const notes=["Tarihler Türkiye saatine göredir. Tekil kimlik kişi değil, ölçüme izin veren tarayıcı kimliğidir."];
  if(m.partialHistory)notes.push("Seçilen dönemin tamamı için kayıt yok.");
  if(m.includesLegacy)notes.push("Önceki ölçüm alt sayfaları kapsamaz; yeni ölçüm yalnızca izin verilen ziyaretleri kaydeder.");
  if(!m.sessionEndSamples)notes.push("Ortalama süre için ölçülen kapanış yok.");
  return notes.join(" ");
}
function buildAnalyticsEvaluationDocx(range="30d",fromDate="",toDate=""){
 const st=buildAnalyticsStats(range,fromDate,toDate),bounds=getRangeBounds(range,fromDate,toDate);
 const now=new Date(),date=now.toLocaleDateString("tr-TR",{day:"2-digit",month:"long",year:"numeric",timeZone:"Europe/Istanbul"}),time=now.toLocaleTimeString("tr-TR",{hour:"2-digit",minute:"2-digit",second:"2-digit",timeZone:"Europe/Istanbul"});
 const rangeLabel=range==="custom"?fromDate+" – "+toDate:range==="all"?"Tüm kayıtlar":({"24h":"Son 24 saat","7d":"Son 7 gün","30d":"Son 30 gün","90d":"Son 90 gün","1y":"Son 1 yıl"}[range]||range);
 const visits=st.visits||0,unique=st.uniqueVisitors||0,events=st.totalEvents||0,avg=st.averageSessionSeconds;
 const returning=Math.max(0,visits-unique),uniqueRate=reportPct(unique,visits),returnRate=reportPct(returning,visits);
 const devices=cleanAnalyticsItems(st.devices,"device"),languages=cleanAnalyticsItems(st.languages,"language"),sections=cleanAnalyticsItems(st.sections,"section"),downloads=cleanAnalyticsItems(st.downloads,"download"),videos=cleanVideoItems(st.videoOpens),referrers=cleanAnalyticsItems(st.referrers,"referrer");
 const deviceText=topInsight(devices,visits,"Cihaz dağılımı"),langText=topInsight(languages,visits,"Dil dağılımı"),refText=topInsight(referrers,visits,"Trafik kaynakları");
 const topSection=sections[0],topProvince=(st.provinceViews||[])[0],topVideo=videos[0],trafficText=trafficInsight(st.daily);
 let body="";
 body+=docxP("e-NetCoM",{align:"center",bold:true,color:"176B52",size:54,before:620,after:120});
 body+=docxP("ÇEVRESEL İLETİŞİM VE MEDYA AĞI",{align:"center",bold:true,color:"6B7F77",size:17,after:330});
 body+=docxP("ANALİTİK DEĞERLENDİRME RAPORU",{align:"center",bold:true,color:"173F34",size:36,after:120});
 body+=docxP("Web sitesi kullanım verilerinin yönetici odaklı analizi",{align:"center",color:"4E6B61",size:24,after:300});
 body+=docxP("RAPOR DÖNEMİ",{align:"center",bold:true,color:"176B52",size:18,after:45})+docxP(rangeLabel,{align:"center",bold:true,color:"173F34",size:26,after:300});
 body+=docxP(visits+" oturum   •   "+unique+" tekil ziyaretçi   •   "+events+" analitik olayı",{align:"center",bold:true,color:"176B52",size:21,after:320});
 body+=docxP("Oluşturulma: "+date+" · "+time+" · Türkiye (UTC+3)",{align:"center",color:"6B7F77",size:18,after:220});
 body+=docxP("e-NetCoM Yönetim Merkezi · enetcomproject.com",{align:"center",bold:true,color:"173F34",size:18});
 body+=docxPageBreak();
 body+=docxP("YÖNETİCİ ÖZETİ",{style:"Heading1",bold:true,color:"176B52",size:29,after:130});
 body+=docxP("Seçilen dönemde e-NetCoM web sitesi "+visits+" oturum ve "+unique+" tekil tarayıcı kimliği kaydetmiştir. Tekil tarayıcı kimliklerinin oturumlara oranı %"+uniqueRate+" düzeyindedir. Ortalama oturum süresi "+reportDuration(avg)+" olarak ölçülmüş, toplam "+events+" analitik etkileşim kaydedilmiştir. e-Merkez alanında "+st.eCenterInteractions+" etkileşim gerçekleşmiştir.",{size:20,after:170});
 body+=docxP(reportMeasurementNote(st),{color:"4E6B61",size:18,after:120});
 body+=docxP("TEMEL GÖSTERGELER",{style:"Heading1",bold:true,color:"176B52",size:28,after:110});
 for(const x of [["Toplam ziyaret",visits+" oturum"],["Tekil ziyaretçi",String(unique)],["Tekil ziyaretçi üzerindeki ek oturum",returning+" (%"+returnRate+")"],["Ortalama oturum",reportDuration(avg)],["Toplam analitik olayı",String(events)],["e-Merkez etkileşimi",String(st.eCenterInteractions)]]) body+=docxP(x[0]+": "+x[1],{bold:true,color:"173F34",size:20,after:65});
 body+=docxP("ÖNE ÇIKAN BULGULAR",{style:"Heading1",bold:true,color:"176B52",size:28,before:220,after:100});
 body+=docxP("• "+trafficText,{size:19,after:70})+docxP("• "+deviceText,{size:19,after:70})+docxP("• "+langText,{size:19,after:70})+docxP("• "+refText,{size:19,after:70});
 if(topSection)body+=docxP("• En fazla görüntülenen bölüm "+topSection.name+" ("+topSection.count+" görüntüleme).",{size:19,after:70});
 if(topProvince)body+=docxP("• İl haritasında en yüksek etkileşim "+topProvince.name+" ("+topProvince.count+" etkileşim).",{size:19,after:70});
 if(topVideo)body+=docxP("• En çok açılan video "+topVideo.name+" ("+topVideo.count+" açılma).",{size:19,after:70});
 body+=docxPageBreak()+docxP("TRAFİK VE KULLANICI PROFİLİ",{style:"Heading1",bold:true,color:"176B52",size:29,after:100});
 body+=analyticsDailyTable(st.daily);
 body+=docxP("Değerlendirme: "+trafficText,{color:"4E6B61",size:18,after:140});
 body+=analyticsBarTable("Cihaz Dağılımı",devices,visits,6);
 body+=docxP("Değerlendirme: "+deviceText,{color:"4E6B61",size:18,after:140});
 body+=analyticsBarTable("Dil Dağılımı",languages,visits,6);
 body+=docxP("Değerlendirme: "+langText,{color:"4E6B61",size:18,after:140});
 body+=analyticsBarTable("Giriş Kaynakları",referrers,visits,8);
 body+=docxP("Değerlendirme: "+refText,{color:"4E6B61",size:18,after:140});
 body+=docxPageBreak()+docxP("İÇERİK PERFORMANSI",{style:"Heading1",bold:true,color:"176B52",size:29,after:100});
 body+=analyticsBarTable("En Çok Görüntülenen Bölümler",sections,sections.reduce((a,x)=>a+x.count,0),10);
 body+=analyticsBarTable("En Çok Açılan Videolar",videos,videos.reduce((a,x)=>a+x.count,0),10);
 body+=analyticsBarTable("En Çok İndirilen İçerikler",downloads,downloads.reduce((a,x)=>a+x.count,0),10);
 body+=docxPageBreak()+docxP("COĞRAFİ ETKİLEŞİM",{style:"Heading1",bold:true,color:"176B52",size:29,after:100});
 body+=analyticsBarTable("İl Haritası Etkileşimleri",st.provinceViews,(st.provinceViews||[]).reduce((a,x)=>a+x.count,0),15);
 body+=docxP("Bu bölüm, ziyaretçinin fiziksel konumunu değil; e-NetCoM Türkiye haritasında hangi illerle etkileşim kurulduğunu göstermektedir.",{color:"6B7F77",size:18,after:160});
 body+=docxP("GENEL DEĞERLENDİRME",{style:"Heading1",bold:true,color:"176B52",size:29,before:220,after:100});
 let assessment="Seçilen dönem için kullanım verileri, ziyaret hacmi ve içerik etkileşimlerinin birlikte değerlendirilmesine imkân vermektedir. ";
 if(avg>=180)assessment+="Ortalama oturum süresinin üç dakikanın üzerinde olması, kullanıcıların site içinde anlamlı süre geçirdiğine işaret etmektedir. "; else if(avg>0)assessment+="Ortalama oturum süresi "+reportDuration(avg)+" düzeyindedir; içeriklerde daha uzun etkileşimi destekleyecek yönlendirmeler değerlendirilebilir. ";
 if(st.eCenterInteractions>0)assessment+="e-Merkez alanında "+st.eCenterInteractions+" ölçülebilir etkileşim kaydedilmiştir. ";
 assessment+="Bu değerlendirmeler yalnızca e-NetCoM analitik altyapısında seçilen dönem için kaydedilen verilere dayanmaktadır.";
 body+=docxP(assessment,{size:20,after:150});
 body+=docxP("METODOLOJİ NOTU",{style:"Heading1",bold:true,color:"176B52",size:26,before:220,after:100});
 body+=docxP("Oturum sayısı session_start kayıtlarından, tekil ziyaretçi sayısı anonim visitorId değerlerinden, dil ve cihaz dağılımları oturum başlangıçlarından hesaplanır. İl verileri harita etkileşimlerini ifade eder. Rapor, seçilen tarih filtresindeki kayıtları otomatik olarak özetler ve açıklayıcı değerlendirmeler üretir.",{size:18});
 const document='<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>'+body+'<w:sectPr><w:footerReference w:type="default" r:id="rId1"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1000" w:right="1000" w:bottom="1000" w:left="1000" w:footer="550"/></w:sectPr></w:body></w:document>';
 const styles='<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:rPr><w:rFonts w:ascii="Aptos" w:hAnsi="Aptos"/><w:sz w:val="20"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:qFormat/><w:outlineLvl w:val="0"/></w:style></w:styles>';
 const footer='<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:color w:val="6B7F77"/><w:sz w:val="17"/></w:rPr><w:t>e-NetCoM · ANALİTİK DEĞERLENDİRME RAPORU · </w:t></w:r><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p></w:ftr>';
 return zipStore([{name:"[Content_Types].xml",data:'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/></Types>'},{name:"_rels/.rels",data:'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'},{name:"word/_rels/document.xml.rels",data:'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'},{name:"word/document.xml",data:document},{name:"word/styles.xml",data:styles},{name:"word/footer1.xml",data:footer}]);
}

function reportRangeFromReq(req){return {range:["24h","7d","30d","90d","1y","all","custom"].includes(req.query.range)?req.query.range:"30d",fromDate:String(req.query.from||""),toDate:String(req.query.to||"")};}

function printEsc(v){return String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function printBars(title,items,total,maxItems=10){
 const rows=(items||[]).slice(0,maxItems),max=Math.max(1,...rows.map(x=>Number(x.count)||0));
 return '<section><h2>'+printEsc(title)+'</h2><div class="bars">'+rows.map(x=>{const n=Number(x.count)||0,w=Math.max(2,Math.round(n/max*100));return '<div class="barrow"><div class="barname">'+printEsc(x.name)+'</div><div class="track"><i style="width:'+w+'%"></i></div><div class="barval">'+n+' <small>%'+reportPct(n,total)+'</small></div></div>';}).join("")+'</div></section>';
}
function printShell(title,subtitle,body){
 return '<!doctype html><html lang="tr"><head><meta charset="utf-8"><title>'+printEsc(title)+'</title><style>'+
 '*{box-sizing:border-box}body{margin:0;font-family:Arial,"Segoe UI",sans-serif;color:#203b32;background:#e9efec}.page{width:210mm;min-height:297mm;margin:10mm auto;background:#fff;padding:18mm 17mm 20mm;box-shadow:0 4px 24px #0002;position:relative}.top{height:5mm;background:#173f34;position:absolute;left:0;right:0;top:0}.brand{text-align:center;margin-top:25mm;color:#176b52;font-size:34px;font-weight:800}.network{text-align:center;color:#6b7f77;font-size:10px;letter-spacing:.7px;margin:6px 0 28px}.title{text-align:center;font-size:25px;font-weight:800;color:#173f34}.subtitle{text-align:center;color:#536b62;margin-top:8px}.period{text-align:center;margin:34px 0 18px;color:#176b52;font-weight:700}.stats{background:#eef6f2;border-radius:12px;padding:18px;text-align:center;color:#176b52;font-weight:800;margin:0 auto;max-width:155mm}.meta{text-align:center;color:#71867d;font-size:11px;margin-top:30px}.pagebreak{break-before:page}.content{width:210mm;margin:0 auto;background:#fff;padding:15mm 17mm 20mm}h1{font-size:22px;color:#173f34;margin:0 0 14px}h2{font-size:14px;color:#176b52;background:#eaf4ef;padding:7px 9px;margin:20px 0 10px}p{font-size:11px;line-height:1.65;margin:7px 0}.kpis{display:grid;grid-template-columns:1fr 1fr;gap:8px}.kpi{border:1px solid #dce9e3;border-radius:8px;padding:10px}.kpi b{display:block;color:#176b52;font-size:16px}.barrow{display:grid;grid-template-columns:40mm 1fr 28mm;gap:8px;align-items:center;margin:7px 0;font-size:10px}.track{height:9px;background:#edf3f0;border-radius:5px;overflow:hidden}.track i{display:block;height:100%;background:#176b52;border-radius:5px}.barval{text-align:right;font-weight:700}.barval small{color:#71867d}.note{color:#536b62;border-left:3px solid #176b52;padding:8px 10px;background:#f6faf8}.entry{margin:8px 0;font-size:10.5px;line-height:1.55}.entry b{color:#176b52}.date{font-size:14px;font-weight:800;color:#176b52;background:#eaf4ef;padding:7px;margin-top:18px}@page{size:A4;margin:0}@media print{html,body{margin:0!important;padding:0!important;background:#fff}.page,.content{margin:0!important;box-shadow:none!important;width:210mm}.page{height:297mm;min-height:297mm;break-after:page;page-break-after:always}.page+.content{break-before:auto!important;page-break-before:auto!important}.content{padding:15mm 17mm 18mm;min-height:297mm}.content.pagebreak{break-before:page;page-break-before:always}section{break-inside:avoid;page-break-inside:avoid}.no-print{display:none!important}}'+
 '</style></head><body>'+body+'<script>window.addEventListener("load",()=>setTimeout(()=>window.print(),350));</script></body></html>';
}
function buildAnalyticsPrintHtml(range="30d",fromDate="",toDate=""){
 const st=buildAnalyticsStats(range,fromDate,toDate),visits=st.visits||0,unique=st.uniqueVisitors||0,events=st.totalEvents||0,avg=st.averageSessionSeconds;
 const devices=cleanAnalyticsItems(st.devices,"device"),languages=cleanAnalyticsItems(st.languages,"language"),sections=cleanAnalyticsItems(st.sections,"section"),downloads=cleanAnalyticsItems(st.downloads,"download"),videos=cleanVideoItems(st.videoOpens),referrers=cleanAnalyticsItems(st.referrers,"referrer"),provinces=st.provinceViews||[];
 const label=range==="custom"?fromDate+" – "+toDate:range==="all"?"Tüm kayıtlar":({"24h":"Son 24 saat","7d":"Son 7 gün","30d":"Son 30 gün","90d":"Son 90 gün","1y":"Son 1 yıl"}[range]||range);
 const now=new Date(),stamp=now.toLocaleDateString("tr-TR",{day:"2-digit",month:"long",year:"numeric",timeZone:"Europe/Istanbul"})+" · "+now.toLocaleTimeString("tr-TR",{hour:"2-digit",minute:"2-digit",timeZone:"Europe/Istanbul"})+" · Türkiye (UTC+3)";
 let body='<div class="page"><div class="top"></div><div class="brand">e-NetCoM</div><div class="network">ENVIRONMENTAL COMMUNICATION AND MEDIA NETWORK</div><div class="title">ANALİTİK DEĞERLENDİRME RAPORU</div><div class="subtitle">Web sitesi kullanım verilerinin yönetici odaklı analizi</div><div class="period">RAPOR DÖNEMİ<br><span style="color:#173f34;font-size:18px">'+printEsc(label)+'</span></div><div class="stats">'+visits+' oturum &nbsp; • &nbsp; '+unique+' tekil tarayıcı kimliği &nbsp; • &nbsp; '+events+' analitik olayı</div><div class="meta">Oluşturulma: '+printEsc(stamp)+'<br><br><b>e-NetCoM Yönetim Merkezi · enetcomproject.com</b></div></div>';
 body+='<main class="content"><h1>Yönetici Özeti</h1><p>Seçilen dönemde e-NetCoM web sitesinde <b>'+visits+' oturum</b> ve <b>'+unique+' tekil tarayıcı kimliği</b> kaydedilmiştir. Ortalama oturum süresi <b>'+printEsc(reportDuration(avg))+'</b>; toplam analitik etkileşim <b>'+events+'</b> olarak ölçülmüştür.</p><p class="note">'+printEsc(trafficInsight(st.daily))+'</p><h2>Temel Göstergeler</h2><div class="kpis"><div class="kpi">Toplam ziyaret<b>'+visits+'</b></div><div class="kpi">Tekil tarayıcı kimliği<b>'+unique+'</b></div><div class="kpi">Ortalama oturum<b>'+printEsc(reportDuration(avg))+'</b></div><div class="kpi">e-Merkez etkileşimi<b>'+st.eCenterInteractions+'</b></div></div>'+printBars("Cihaz Dağılımı",devices,visits,6)+printBars("Dil Dağılımı",languages,visits,6)+printBars("Giriş Kaynakları",referrers,visits,8)+'<p class="note">'+printEsc(reportMeasurementNote(st))+'</p></main>';
 body+='<main class="content pagebreak"><h1>İçerik Performansı</h1>'+printBars("En Çok Görüntülenen Bölümler",sections,sections.reduce((a,x)=>a+x.count,0),10)+printBars("En Çok Açılan Videolar",videos,videos.reduce((a,x)=>a+x.count,0),10)+printBars("En Çok İndirilen İçerikler",downloads,downloads.reduce((a,x)=>a+x.count,0),10)+'</main>';
 body+='<main class="content pagebreak"><h1>Coğrafi Etkileşim</h1>'+printBars("İl Haritası Etkileşimleri",provinces,provinces.reduce((a,x)=>a+x.count,0),15)+'<h2>Metodoloji</h2><p class="note">İl verileri ziyaretçinin fiziksel konumunu değil, e-NetCoM Türkiye haritasında açılan il detaylarını ifade eder. Rapor seçilen tarih filtresindeki anonim analitik kayıtlardan otomatik üretilir.</p></main>';
 return printShell("e-NetCoM Analitik Değerlendirme Raporu","",body);
}
function buildReleasePrintHtml(lang="tr"){
 const en=lang==="en",notes=releaseReportNotes(lang),title=en?"DEVELOPMENT & RELEASE REPORT":"GELİŞTİRME VE SÜRÜM RAPORU",sub=en?"Project Development History":"Proje Geliştirme Tarihçesi",period=releaseReportPeriod(notes,lang);
 let body='<div class="page"><div class="top"></div><div class="brand">e-NetCoM</div><div class="network">ENVIRONMENTAL COMMUNICATION AND MEDIA NETWORK</div><div class="title">'+title+'</div><div class="subtitle">'+sub+'</div><div class="period">'+(en?"REPORTING PERIOD":"RAPOR DÖNEMİ")+'<br><span style="color:#173f34;font-size:18px">'+period+'</span></div><div class="stats">'+notes.length+' '+(en?"development records":"geliştirme kaydı")+' &nbsp; • &nbsp; '+new Set(notes.map(x=>x[1])).size+' '+(en?"work areas":"çalışma alanı")+'</div></div>';
 body+='<main class="content"><h1>'+(en?"Latest Updates":"Son Güncellemeler")+'</h1>'+notes.slice(0,8).map(([,a,n])=>'<div class="entry"><b>• '+printEsc(a)+' — </b>'+printEsc(n)+'</div>').join("")+'<h1 style="margin-top:28px">'+(en?"Chronological Development Record":"Kronolojik Geliştirme Kaydı")+'</h1>';
 let last="";for(const [d,a,n] of notes){if(d!==last){body+='<div class="date">'+printEsc(releaseLabel(d,en?"en":"tr"))+'</div>';last=d;}body+='<div class="entry"><b>• '+printEsc(a)+' — </b>'+printEsc(n)+'</div>';}body+='</main>';
 return printShell(title,sub,body);
}

app.get("/api/admin/analytics-report.print",requireAdmin,(req,res)=>{const {range,fromDate,toDate}=reportRangeFromReq(req);if(invalidCustomRange(range,fromDate,toDate))return res.status(400).type("text/plain").send("Geçerli bir tarih aralığı seçin.");res.type("html").send(buildAnalyticsPrintHtml(range,fromDate,toDate));});
app.get("/api/admin/release-notes.print",requireAdmin,(req,res)=>{const lang=String(req.query.lang||"tr").toLowerCase()==="en"?"en":"tr";res.type("html").send(buildReleasePrintHtml(lang));});

app.get("/api/admin/analytics-report.docx",requireAdmin,(req,res)=>{try{const range=["24h","7d","30d","90d","1y","all","custom"].includes(req.query.range)?req.query.range:"30d",fromDate=String(req.query.from||""),toDate=String(req.query.to||"");if(invalidCustomRange(range,fromDate,toDate))return res.status(400).json({error:"Geçerli bir tarih aralığı seçin."});const buffer=buildAnalyticsEvaluationDocx(range,fromDate,toDate),stamp=new Date().toISOString().slice(0,10);res.setHeader("Content-Type","application/vnd.openxmlformats-officedocument.wordprocessingml.document");res.setHeader("Content-Disposition",'attachment; filename="e-NetCoM_Analitik_Degerlendirme_Raporu_'+stamp+'.docx"');res.setHeader("Cache-Control","no-store");res.send(buffer);}catch(err){console.error("Analytics evaluation DOCX error:",err);res.status(500).json({error:"Analitik değerlendirme raporu oluşturulamadı."});}});

app.get("/api/admin/report.xlsx", requireAdmin, (req, res) => {
  const range = ["24h","7d","30d","90d","1y","all","custom"].includes(req.query.range) ? req.query.range : "30d";
  const fromDate = String(req.query.from || "");
  const toDate = String(req.query.to || "");
  if(invalidCustomRange(range,fromDate,toDate))return res.status(400).json({error:"Geçerli bir tarih aralığı seçin."});
  const workbook = buildReportWorkbook(range, fromDate, toDate);
  const stamp = new Date().toISOString().slice(0,10);
  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("Content-Disposition", `attachment; filename="e-NetCoM_Analitik_Raporu_${stamp}.xlsx"`);
  res.setHeader("Cache-Control", "no-store");
  res.send(workbook);
});

// Technical SEO inventory only: this is not Google Search Console traffic
// or a Core Web Vitals measurement.
app.get("/api/admin/seo-health", requireAdmin, (req, res) => {
  try {
    const publicDir = path.join(__dirname, "public");
    const read = name => fs.readFileSync(path.join(publicDir, name), "utf8");
    const sitemap = read("sitemap.xml");
    const robots = read("robots.txt");
    const cop31 = read("cop31.html");
    const manifest = JSON.parse(read("gallery-manifest.json"));
    const catalogue = JSON.parse(read("assets/database/database.json").replace(/^\uFEFF/, ""));
    const resources = Array.isArray(catalogue) ? catalogue : (catalogue.items || []);
    const urls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1].replace(/&amp;/g, "&"));
    const cities = [...sitemapGalleryCities(sitemap)];
    const eligible = eligibleProvinceGalleries(publicDir, read("index.html"), manifest);
    const urlSet = new Set(urls);
    const missingGalleryUrls = eligible.filter(city => ["tr","en","de"].some(lang =>
      !urlSet.has("https://enetcomproject.com"+galleryUrl(city,lang))));
    const missingGalleries = cities.filter(city => {
      const media=galleryMedia(city,manifest,publicDir);
      return !media.poster&&!media.photos.length;
    });
    const localizedProvinceCount=eligible.length-missingGalleryUrls.length;
    const checks = {
      robotsReferencesSitemap: robots.includes("https://enetcomproject.com/sitemap.xml"),
      sitemapLanguageAlternates: sitemap.includes('hreflang="tr"') &&
        sitemap.includes('hreflang="en"') && sitemap.includes('hreflang="de"'),
      cop31StructuredData: cop31.includes('application/ld+json'),
      resourceIndexInSitemap: urls.filter(u => u.includes("/kaynaklar.html")).length === 3,
      galleryFoldersInManifest: missingGalleries.length === 0,
      publishedProvinceGalleriesInSitemap: missingGalleryUrls.length === 0
    };
    res.set("Cache-Control", "private, no-store").json({
      checkedAt: new Date().toISOString(),
      source: "deployed files",
      sitemapUrls: urls.length,
      galleryCities: localizedProvinceCount,
      internationalGalleryCities: cities.includes("Viyana") ? 1 : 0,
      resourceCount: resources.length,
      resourceIndexPages: Math.ceil(resources.length / 60),
      languages: ["tr", "en", "de"],
      missingGalleries: [...new Set([...missingGalleries, ...missingGalleryUrls])],
      checks,
      searchConsole: "not_connected",
      coreWebVitals: "not_measured"
    });
  } catch (error) {
    console.error("SEO inventory failed:", error.message);
    res.status(500).json({ error: "Teknik SEO dosya denetimi yapılamadı." });
  }
});

app.get("/api/admin/stats", requireAdmin, async (req, res) => {
  const range = ["24h", "7d", "30d", "90d", "1y", "all", "custom"].includes(req.query.range)
    ? req.query.range
    : "30d";
  const fromDate = String(req.query.from || "");
  const toDate = String(req.query.to || "");

  if(invalidCustomRange(range,fromDate,toDate))return res.status(400).json({error:"Geçerli bir tarih aralığı seçin."});
  let youtube=null;
  try{youtube=await getYoutubeSummary();}catch{}
  res.set("Cache-Control","private, no-store");
  res.json({
    ...buildAnalyticsStats(range, fromDate, toDate),
    youtube
  });
});

// Shared with the server-rendered education archive.
app.get("/api/public/education-summary", (req, res) => {
  try {
    res.set("Cache-Control","no-store").json(readEducationSummary(__dirname));
  } catch(e) {console.error("Education summary:",e.message);res.status(500).json({error:"Eğitim verileri okunamadı"});}
});

app.get("/yonetim", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "yonetim.html"));
});

// ==================== SITE ANALYTICS SON ====================

app.listen(port, () => {
  console.log(`e-NetCoM Astra running on http://localhost:${port}`);
  console.log(`Model: ${model}`);
  console.log(`API key configured: ${Boolean(client)}`);
});
