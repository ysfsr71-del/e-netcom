import fs from "node:fs";
import path from "node:path";

export const gallerySlug = name => String(name).toLocaleLowerCase("tr-TR").normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "i")
  .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const isImage = name => /\.(?:jpe?g|png|webp|gif|avif)$/i.test(name);
const posterName = name => /afis|poster|program|programme|plakat|etkinlik/i.test(name);
const international = {viyana:"assets/international/vienna", bukres:"assets/international/bucharest", bucharest:"assets/international/bucharest"};
export const galleryUrl = (city, lang = "tr") =>
  "/gallery.html?city=" + encodeURIComponent(city) + (lang==="tr" ? "" : "&lang=" + lang);
export function sitemapGalleryCities(xml) {
  const cities = new Set();
  for (const [,loc] of xml.matchAll(/<loc>([^<]+)<\/loc>/g)) {
    const u = new URL(loc.replace(/&amp;/g,"&"));
    const city = u.pathname==="/gallery.html" && u.searchParams.get("city");
    if (city) cities.add(city);
  }
  return cities;
}
export function listProvinceGalleryNames(home) {
  const mapping = home.match(/const plateCodeToCity\s*=\s*\{([\s\S]*?)\};/)?.[1] || "";
  const training = home.match(/const trainingData=\[([\s\S]*?)\];/)?.[1] || "";
  const additional = home.match(/const additionalActivities=\[([\s\S]*?)\];/)?.[1] || "";
  const completed = new Set([
    ...[...training.matchAll(/\['[^']+','([^']+)'/g)].map(m=>m[1]),
    ...[...additional.matchAll(/\['[^']+','([^']+)'[^\n]*,'completed','[^']+'\]/g)].map(m=>m[1])
  ]);
  return [...mapping.matchAll(/'TR\d{2}':'([^']+)'/g)].map(m=>m[1]).filter(city=>completed.has(city));
}
export function galleryMedia(city, manifest, publicDir) {
  const slug = gallerySlug(city), folder = international[slug] || slug;
  const asset = name => "/" + [...folder.split("/"),name].map(encodeURIComponent).join("/");
  const names = Array.isArray(manifest[folder]) ? manifest[folder].map(entry=>entry.name).filter(name=>
    typeof name==="string" && path.basename(name)===name && name!== "." && name!==".." &&
    fs.statSync(path.join(publicDir,folder,name),{throwIfNoEntry:false})?.isFile()) : [];
  const images = names.filter(n=>isImage(n) && !posterName(n));
  const poster = names.find(n=>/\.pdf$/i.test(n) && posterName(n)) || names.find(n=>/\.pdf$/i.test(n))
    || names.find(n=>isImage(n)&&posterName(n)) || null;
  return {photos:images.map(asset),poster:poster ? asset(poster) : null};
}
export function eligibleProvinceGalleries(publicDir, home, manifest) {
  return listProvinceGalleryNames(home).filter(city=>{
    const m=galleryMedia(city,manifest,publicDir);return m.poster || m.photos.length;
  });
}
