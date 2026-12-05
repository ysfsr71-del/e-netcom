import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {JSDOM} from "jsdom";
import {analyticsCoverage,calendarKey,dailyBuckets,periodDuration,reportingBounds,DAY} from "../analytics-period.js";
import {createPressArchiveReader} from "../press-archive.js";

const now=Date.parse("2026-12-05T10:15:00Z"), edge=Date.parse("2026-11-28T21:00:00Z");
const coverage=analyticsCoverage([
  {ts:edge-DAY,measurementVersion:1},{ts:edge,measurementVersion:2},{ts:now,measurementVersion:2}
]);
assert.equal(coverage.firstSitewide,edge);
assert.equal(calendarKey(edge-1),"2026-11-28");
assert.equal(calendarKey(edge),"2026-11-29");
for(const [range,days] of [["7d",7],["30d",30],["90d",90],["1y",365]]){
  const period=reportingBounds(range,"","",now,coverage);
  assert.equal(dailyBuckets(period.start,period.end).size,days,range);
  assert.equal(period.end-period.start,period.previous.end-period.previous.start,range);
  assert.equal(period.end-period.previous.end,days*DAY,range);
}
const custom=reportingBounds("custom","2026-11-28","2026-11-28",now,coverage);
assert.deepEqual([...dailyBuckets(custom.start,custom.end).keys()],["2026-11-28"]);
assert.equal(custom.end,edge-1);
assert.equal(custom.historical,true);
assert.equal(reportingBounds("custom","2026-02-30","2026-02-30",now,coverage),null);
assert.equal(reportingBounds("custom","2026-12-09","2026-12-10",now,coverage),null);
assert.equal(reportingBounds("all","","",now,coverage).start,coverage.firstRecorded);
const sample=(sessionId,meta,measurementVersion=2)=>({type:"session_end",sessionId,meta,measurementVersion});
assert.deepEqual(periodDuration([sample("a","30"),sample("a","20"),sample("b","10"),sample("b",""),sample("c","0")]),{count:2,average:30});
assert.deepEqual(periodDuration([sample("a","20",1),sample("a","10",1)]),{count:1,average:20});
assert.equal(periodDuration([]).average,null);

const reader=createPressArchiveReader("./public"), rows=reader();
const dom=new JSDOM(readFileSync("public/basinda.html","utf8"));
const cards=[...dom.window.document.querySelectorAll(".press-archive-card")];
assert.equal(rows.length,cards.length);
assert.equal(rows.filter(x=>!x.url).length,cards.filter(c=>!c.querySelector('a[href^="https://"], a[href^="http://"]')).length);
assert.equal(new Set(rows.map(x=>x.id)).size,rows.length);
assert.ok(rows.some(x=>x.category==="akademik"&&x.url.includes("nevsehir.edu.tr/tr/59898")));
for(const category of ["ulusal","yerel","akademik","kurumsal"])assert.equal(
  rows.filter(x=>x.category===category).length,cards.filter(c=>c.dataset.category===category).length);
assert.strictEqual(reader(),rows);
dom.window.close();
console.log("Dashboard calendar, coverage helpers, duration samples and canonical press archive: OK.");
