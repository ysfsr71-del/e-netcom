import fs from "node:fs";
import path from "node:path";

// One canonical source for the public API, archive rendering and admin reports.
export function readEducationSummary(dir) {
  const html = fs.readFileSync(path.join(dir, "public", "index.html"), "utf8");
  const t = html.match(/const trainingData=\[([\s\S]*?)\];/);
  const a = html.match(/const additionalActivities=\[([\s\S]*?)\];/);
  if (!t || !a) throw new Error("Eğitim kaynak blokları bulunamadı");
  const trainings = [...t[1].matchAll(/\['([^']+)','([^']+)','(Yüz yüze|Çevrimiçi)','([^']*)',(\d+)\]/g)]
    .map(m => ({date:m[1],city:m[2],mode:m[3],place:m[4],participants:Number(m[5]),status:"completed"}));
  const shared = [...a[1].matchAll(/\['([^']+)','([^']+)','[^']+','(Yüz yüze|Çevrimiçi)',[^\n]*?,(\d+),'completed','([^']+)'\]/g)]
    .map(m => ({date:m[1],city:m[2],mode:m[3],participants:Number(m[4]),sharedId:m[5],status:"completed"}));
  if (!trainings.length) throw new Error("Eğitim verisi ayrıştırılamadı");
  // Shared session totals and per-province attendance have distinct meanings.
  const sharedSource = JSON.parse(fs.readFileSync(path.join(dir, "public", "shared-training-participation.json"), "utf8").replace(/^\uFEFF/, ""));
  const sourceGroups = new Map(sharedSource.sessions.map(group => [group.id, group]));
  const seen = new Set();
  const uniqueShared = shared.filter(x => {
    if (seen.has(x.sharedId)) return false;
    seen.add(x.sharedId);
    return true;
  }).map(x => {
    const group = sourceGroups.get(x.sharedId);
    if (!group) throw new Error("Ortak eğitim kaynağı eksik: " + x.sharedId);
    const sum = Object.values(group.provinces).reduce((n, v) => n + Number(v), 0);
    if (sum !== group.total) throw new Error("Ortak eğitim il toplamı uyuşmuyor: " + x.sharedId);
    return {...x, participants:group.total, provinceParticipants:group.provinces};
  });
  const sessions = [...trainings, ...uniqueShared];
  const face = sessions.filter(x=>x.mode==="Yüz yüze"), online=sessions.filter(x=>x.mode==="Çevrimiçi");
  const cities = [...new Set([...trainings,...shared].map(x=>x.city))];
  const faceCities = [...new Set([...trainings,...shared].filter(x=>x.mode==="Yüz yüze").map(x=>x.city))];
  const onlineCities = [...new Set([...trainings,...shared].filter(x=>x.mode==="Çevrimiçi").map(x=>x.city))];
  const sum = arr=>arr.reduce((n,x)=>n+x.participants,0);
  return {updatedAt:new Date().toISOString(),
    total:{sessions:sessions.length,provinces:cities.length,participants:sum(sessions)},
    face:{sessions:face.length,provinces:faceCities.length,participants:sum(face)},
    online:{sessions:online.length,provinces:onlineCities.length,participants:sum(online)},
    trainings,shared,uniqueShared};
}
