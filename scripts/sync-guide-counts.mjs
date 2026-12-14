import fs from 'node:fs';
import path from 'node:path';

const guides = [
  ['rehber', 'konuda çevre okuryazarlığı ve sürdürülebilir yaşam'],
  ['en/guide', 'topics on environmental literacy and sustainable living'],
  ['de/ratgeber', 'Themen zu Umweltkompetenz und nachhaltigem Leben'],
];
const check = process.argv.includes('--check');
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
