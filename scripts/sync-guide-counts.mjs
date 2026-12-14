import fs from 'node:fs';
import path from 'node:path';

const guides = [
  ['rehber', 'konuda çevre okuryazarlığı ve sürdürülebilir yaşam'],
  ['en/guide', 'topics on environmental literacy and sustainable living'],
  ['de/ratgeber', 'Themen zu Umweltkompetenz und nachhaltigem Leben'],
];
const check = process.argv.includes('--check');
const published = new Map();
const languageByFolder = { rehber: 'tr', 'en/guide': 'en', 'de/ratgeber': 'de' };
for (const [folder, subtitle] of guides) {
  const prefix = '/' + folder + '/';
  const file = path.join('public', folder, 'index.html');
  const html = fs.readFileSync(file, 'utf8');
  const archive = new Set();
  for (const [, classes, href] of html.matchAll(/<a class="([^"]+)" href="([^"]+)"/gu)) {
    if (!classes.split(/\s+/u).includes('story')) continue;
    const url = href.split(/[?#]/u)[0];
    if (!url.startsWith(prefix) || url === prefix ||
        !fs.existsSync(path.join('public', url.slice(1), 'index.html'))) {
      throw new Error(folder + ': invalid story URL ' + href);
    }
    if (archive.has(url)) throw new Error(folder + ': duplicate story ' + url);
    archive.add(url);
  }
  published.set(languageByFolder[folder], archive);
  if (!archive.size) throw new Error(folder + ': no story cards');
  const marker = /(<div class="toolbar" id="stories"><div><h2>[^<]+<\/h2><p>)\d+ [^<]+(<\/p>)/u;
  if (!marker.test(html)) throw new Error(folder + ': archive count label not found');
  let updated = html.replace(marker, (_, before, after) => before + archive.size + ' ' + subtitle + after);
  if (folder === 'rehber') {
    const og = /(<meta property="og:description" content=")\d+ (konu ile[^"]+">)/u;
    if (!og.test(updated)) throw new Error(folder + ': social description count not found');
    updated = updated.replace(og, (_, before, after) => before + archive.size + ' ' + after);
  }
  if (check && updated !== html) throw new Error(folder + ': archive count requires sync');
  if (!check && updated !== html) fs.writeFileSync(file, updated);
  console.log(folder + ': ' + archive.size + ' published story cards');
}

// A count can agree by accident. In audit mode ensure each archive lists the
// corresponding translation of the same story in the other two languages.
if (check) {
  const site = 'https://enetcomproject.com';
  for (const [lang, routes] of published) {
    for (const route of routes) {
      const article = fs.readFileSync(path.join('public', route.slice(1), 'index.html'), 'utf8');
      const alternates = new Map();
      for (const [tag] of article.matchAll(/<link\b[^>]*>/gu)) {
        if (!/\brel="alternate"/u.test(tag)) continue;
        const targetLang = tag.match(/\bhreflang="([^"]+)"/u)?.[1];
        const href = tag.match(/\bhref="([^"]+)"/u)?.[1];
        if (targetLang && href?.startsWith(site + '/')) alternates.set(targetLang, href.slice(site.length));
      }
      if (alternates.get(lang) !== route) throw new Error('Wrong self alternate: ' + route);
      for (const [other, entries] of published) {
        const translated = alternates.get(other);
        if (!entries.has(translated)) throw new Error('Missing ' + other + ' archive translation: ' + route);
        const alternateArticle = fs.readFileSync(path.join('public', translated.slice(1), 'index.html'), 'utf8');
        const back = Array.from(alternateArticle.matchAll(/<link\b[^>]*>/gu), m => m[0])
          .find(tag => tag.includes('rel="alternate"') && tag.includes('hreflang="' + lang + '"'));
        if (!back?.includes('href="' + site + route + '"')) throw new Error('Missing reciprocal ' + lang + ' link: ' + translated);
      }
    }
  }
}
