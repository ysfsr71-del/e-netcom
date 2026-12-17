import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const html = fs.readFileSync(process.argv[2] || 'public/index.html', 'utf8');
const script = html.match(/<script id="v55-nav-dropdown-behavior">([\s\S]*?)<\/script>/)?.[1];
assert.ok(script, 'Dropdown controller is missing');

// Exercise the actual controller without loading external APIs or media.
const groups = ['project', 'activities', 'more'].map(name => ({
  name, open:false,
  hasAttribute(key) { return key === 'open' && this.open; },
  setAttribute(key) { if (key === 'open') this.open = true; },
  removeAttribute(key) { if (key === 'open') this.open = false; }
}));
const handlers = {};
const document = {
  querySelectorAll: () => groups,
  addEventListener: (type, fn) => { handlers[type] = fn; },
  getElementById: () => null
};
vm.runInNewContext(script, {document});
function click(group, kind, href='', ctrlKey=false) {
  let prevented=false, stopped=false;
  const target = {
    parentElement: group,
    getAttribute: key => key === 'href' ? href : null,
    closest(selector) {
      return selector.split(',').some(sel => {
        sel=sel.trim();
        if (kind === 'outside') return false;
        if (sel === '.nav-dropdown a') return kind === 'link';
        if (sel === '.nav-'+group.name+'>summary') return kind === 'summary';
        if (sel === '.nav-'+group.name+' .nav-dropdown a' ||
            (group.name === 'activities' && sel === '.nav-activities-dropdown a')) return kind === 'link';
        return sel === '.nav-'+group.name;
      }) ? this : null;
    }
  };
  handlers.click({target,ctrlKey,preventDefault(){prevented=true;},stopPropagation(){stopped=true;}});
  return {prevented,stopped};
}
for(const group of groups) {
  assert.equal(click(group,'summary').prevented,true);
  assert.equal(group.open,true);
  assert.equal(groups.filter(g=>g.open).length,1);
  click(group,'summary');
  assert.equal(group.open,false);
}
let checked=0;
for(const group of groups) {
  const block=html.match(new RegExp('<details class="nav-'+group.name+'">([\\s\\S]*?)<\\/details>'))?.[1];
  assert.ok(block,'Missing '+group.name+' dropdown');
  const hrefs=[...block.matchAll(/<a\b[^>]*href="([^"]+)"/g)].map(m=>m[1]);
  assert.ok(hrefs.length>0);
  for(const href of hrefs) {
    if(href.startsWith('#'))assert.ok(html.includes('id="'+href.slice(1)+'"'),'Missing anchor '+href);
    for(const modifier of [false,true]) {
      click(group,'summary');
      assert.equal(group.open,true);
      assert.deepEqual(click(group,'link',href,modifier),{prevented:false,stopped:false},group.name+' '+href);
      assert.equal(group.open,false);
      checked++;
    }
  }
}
click(groups[0],'summary');handlers.keydown({key:'Escape'});
assert.equal(groups.some(g=>g.open),false);
click(groups[0],'summary');click(groups[0],'outside');
assert.equal(groups.some(g=>g.open),false);
console.log('PASS: '+checked+' dropdown link click cases, menu toggles, Escape and outside click.');
