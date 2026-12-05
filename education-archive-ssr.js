import path from "node:path";
import fs from "node:fs";
import { JSDOM } from "jsdom";
import { readEducationSummary } from "./education-summary.js";
import { renderEducationArchive } from "./public/education-archive.js";

const cache=new Map();
export function injectEducationArchive(html,dir,lang) {
  const manifestFile=path.join(dir,"public","gallery-manifest.json");
  const signature=["index.html","shared-training-participation.json","gallery-manifest.json"].map(file=>{
    const stat=fs.statSync(path.join(dir,"public",file),{throwIfNoEntry:false});
    return stat?[stat.mtimeMs,stat.size].join(":"):"missing";
  }).join("|");
  const key=dir+"\0"+lang;
  const existing=cache.get(key);
  if(existing?.source===html&&existing.signature===signature)return existing.output;
  const manifest=fs.existsSync(manifestFile)?JSON.parse(fs.readFileSync(manifestFile,"utf8")):{};
  const summary=readEducationSummary(dir);
  const dom=new JSDOM(html);
  try {
    const doc=dom.window.document;
    doc.documentElement.lang=lang;
    renderEducationArchive(doc,summary,manifest,lang);
    const state=doc.createElement("script");
    state.id="education-archive-state";
    state.type="application/json";
    // JSON must never be able to close its raw-text script tag.
    state.textContent=JSON.stringify({summary,manifest}).replaceAll("<","\\u003c");
    doc.body.append(state);
    const output=dom.serialize();
    cache.set(key,{source:html,signature,output});
    return output;
  } finally {
    dom.window.close();
  }
}
