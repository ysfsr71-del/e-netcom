// Reporting uses Türkiye calendar days. Europe/Istanbul has stayed UTC+03:00
// throughout the site's reporting and retention periods (all records after 2016).
export const ANALYTICS_TIME_ZONE = "Europe/Istanbul";
export const DAY = 86_400_000;
const OFFSET = 3 * 60 * 60 * 1000;

export function calendarKey(ts) {
  return new Date(ts + OFFSET).toISOString().slice(0, 10);
}

function startOfDay(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return NaN;
  const ts = Date.parse(date + "T00:00:00+03:00");
  return Number.isFinite(ts) && calendarKey(ts) === date ? ts : NaN;
}

export function reportingBounds(range, fromDate, toDate, now, coverage) {
  if (range === "all") return {start:coverage.firstRecorded??now, end:now, historical:false, previous:null};
  if (range === "24h") return {start:now-DAY+1,end:now,historical:false,previous:{start:now-2*DAY+1,end:now-DAY}};
  if (range === "custom") {
    const start=startOfDay(fromDate), requestedEnd=startOfDay(toDate)+DAY-1;
    if (!Number.isFinite(start) || !Number.isFinite(requestedEnd) || start>requestedEnd || start>now) return null;
    const span=requestedEnd-start+1;
    // Limit materializing dates to this site's reporting horizon.
    if (span>5*366*DAY) return null;
    const end=Math.min(requestedEnd,now);
    return {start,end,historical:requestedEnd<now,previous:{start:start-span,end:end-span}};
  }
  const days=({"7d":7,"30d":30,"90d":90,"1y":365})[range]||30;
  const start=startOfDay(calendarKey(now))-(days-1)*DAY;
  return {start,end:now,historical:false,previous:{start:start-days*DAY,end:now-days*DAY}};
}

export function analyticsCoverage(events) {
  let firstRecorded=null,lastRecorded=null,firstSitewide=null;
  for(const e of events){
    const ts=Number(e.ts);
    if(!Number.isFinite(ts)||ts<=0)continue;
    if(firstRecorded===null||ts<firstRecorded)firstRecorded=ts;
    if(lastRecorded===null||ts>lastRecorded)lastRecorded=ts;
    if(e.measurementVersion===2&&(firstSitewide===null||ts<firstSitewide))firstSitewide=ts;
  }
  return {firstRecorded,lastRecorded,firstSitewide};
}

export function dailyBuckets(start,end){
  const map=new Map();
  for(let at=startOfDay(calendarKey(start));at<=end;at+=DAY){
    const date=calendarKey(at);
    map.set(date,{date,visits:0,pageviews:0});
  }
  return map;
}

export function periodDuration(events){
  const samples=new Map();
  for(const e of events){
    if(e.type!=="session_end"||!e.sessionId||!/^\d+$/.test(String(e.meta??"")))continue;
    const seconds=Number(e.meta);
    if(seconds<=0||seconds>86400)continue;
    const s=samples.get(e.sessionId)||{legacy:0,sitewide:0};
    if(e.measurementVersion===2)s.sitewide=Math.min(86400,s.sitewide+seconds);
    else s.legacy=Math.max(s.legacy,seconds);
    samples.set(e.sessionId,s);
  }
  return {count:samples.size,average:samples.size?Math.round([...samples.values()].reduce((n,s)=>n+(s.sitewide||s.legacy),0)/samples.size):null};
}
