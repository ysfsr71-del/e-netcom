import fs from "node:fs";
import path from "node:path";
import {eligibleProvinceGalleries, galleryMedia, galleryUrl, sitemapGalleryCities} from "../gallery-seo.js";
const dir=path.resolve("public"), read=name=>fs.readFileSync(path.join(dir,name),"utf8");
const origin="https://enetcomproject.com";
const esc=s=>s.replace(/&/g,"&amp;");
const add=(xml, entries)=>entries.length ? xml.replace(/<\/urlset>/,entries.join("")+"</urlset>") : xml;
const manifest=JSON.parse(read("gallery-manifest.json").replace(/^\uFEFF/,""));
const cities=eligibleProvinceGalleries(dir,read("index.html"),manifest).sort((a,b)=>a.localeCompare(b,"tr"));
const map=read("sitemap.xml"), images=read("sitemap-images.xml");
const urls=new Set([...map.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m=>m[1]));
const imageCities=sitemapGalleryCities(images);
const langs=["tr","en","de"];
const additions=cities.flatMap(city=>{
  const hrefs=Object.fromEntries(langs.map(l=>[l,esc(origin+galleryUrl(city,l))]));hrefs["x-default"]=hrefs.tr;
  const alternatives=Object.entries(hrefs).map(([l,href])=>'    <xhtml:link rel="alternate" hreflang="'+l+'" href="'+href+'"/>\n').join("");
  return langs.filter(l=>!urls.has(hrefs[l])).map(l=>"  <url>\n    <loc>"+hrefs[l]+"</loc>\n"+alternatives+"  </url>\n");
});
const imageAdditions=cities.filter(city=>!imageCities.has(city)).flatMap(city=>{
  const {photos,poster}=galleryMedia(city,manifest,dir);
  const files=[...photos,...(poster&&!/\.pdf$/i.test(poster)?[poster]:[])];
  return files.length?["  <url>\n    <loc>"+esc(origin+galleryUrl(city))+"</loc>\n"+files.map(file=>
    "    <image:image><image:loc>"+esc(origin+file)+"</image:loc></image:image>\n").join("")+"  </url>\n"]:[];
});
if(process.argv.includes("--check")){
  if(additions.length||imageAdditions.length)throw Error("Run node scripts/sync-gallery-sitemap.mjs to register new galleries");
}else{
  fs.writeFileSync(path.join(dir,"sitemap.xml"),add(map,additions));
  fs.writeFileSync(path.join(dir,"sitemap-images.xml"),add(images,imageAdditions));
}
console.log(`Verified ${cities.length} public province galleries; ${additions.length} URL and ${imageAdditions.length} image entries to add.`);
