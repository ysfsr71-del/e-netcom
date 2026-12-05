import fs from "node:fs";
import path from "node:path";
import {JSDOM} from "jsdom";

// The published archive cards are authoritative. The legacy dataset is used
// only to restore provenance and syndication groups, never to add extra rows.
export function createPressArchiveReader(publicDir){
  const archivePath=path.join(publicDir,"basinda.html");
  const legacyPath=path.join(publicDir,"press-data.js");
  let version,records;
  const text=(node)=>node?.textContent?.trim()||"";
  const key=(raw)=>{
    if(!raw)return "";
    try{const u=new URL(raw);return u.hostname.toLowerCase().replace(/^www\./,"")+u.pathname.replace(/\/$/,"");}
    catch{return "";}
  };
  return ()=>{
    const latest=[archivePath,legacyPath].map(p=>fs.statSync(p).mtimeMs).join("/");
    if(version===latest)return records;
    const raw=fs.readFileSync(legacyPath,"utf8");
    const legacy=JSON.parse(raw.slice(raw.indexOf("=[")+1).trim().replace(/;\s*$/,""));
    const byUrl=new Map(legacy.filter(x=>x.url).map(x=>[key(x.url),x]));
    const bySource=new Map(legacy.map(x=>[x.date+"\0"+x.outlet,x]));
    const dom=new JSDOM(fs.readFileSync(archivePath,"utf8"));
    try{
      const nodes=[...dom.window.document.querySelectorAll(".press-archive-card")];
      if(!nodes.length)throw new Error("Public press archive is empty or unavailable");
      const groups=new Map();
      const knownTitleGroups=new Map();
      for(const card of nodes){
        const found=byUrl.get(key(card.querySelector("a[href]")?.getAttribute("href")));
        const title=text(card.querySelector("h3"));
        if(found?.group&&title)knownTitleGroups.set(title,found.group);
      }
      const parsed=nodes.map((card,index)=>{
        const meta=card.querySelectorAll(".press-archive-meta span");
        const date=text(meta[0]),outlet=text(meta[1]),category=card.dataset.category,title=text(card.querySelector("h3"));
        const url=card.querySelector('a[href^="https://"], a[href^="http://"]')?.getAttribute("href")||"";
        const match=(url&&byUrl.get(key(url)))||bySource.get(date+"\0"+outlet);
        const group=match?.group||knownTitleGroups.get(title)||"";
        const city=text(meta[3]).replace(/^📍\s*/u,"");
        if(!date||!outlet||!title||!["ulusal","yerel","akademik","kurumsal"].includes(category))
          throw new Error("Invalid press archive card #"+(index+1));
        const baseId=match?.id||"archive-"+date+"-"+(index+1);
        const seen=(groups.get(baseId)||0)+1;
        groups.set(baseId,seen);
        return {id:seen===1?baseId:baseId+"-"+seen,outlet,category,date,city,title,url,
          source:match?.source||"Basında e-NetCoM arşivi",status:url?"source-listed":"needs-direct-url",group,
          ...(match?.mediaType?{mediaType:match.mediaType}:{})};
      });
      records=parsed;
      version=latest;
      return records;
    }finally{dom.window.close();}
  };
}
