import assert from 'node:assert/strict';
import { test } from 'node:test';
import { menuScripts, submenusFrom } from '../../apps/api/src/website-menu';
import { readPage } from '../../apps/api/src/website-import';

const U = 'https://www.verein.example';
const HOST = 'www.verein.example';
const entry = (label: string, path: string) => ({ url: `${U}${path}`, label, children: [], more: true as const });
const paths = (menu: ReturnType<typeof submenusFrom>) => menu.map((m) => [m.label, ...m.children.map((k) => `${k.group ? `${k.group}: ` : ''}${k.label}|${k.url.slice(U.length)}`)]);

test('submenus from a script: columns, a router\'s parameters, places on a page, other sites left out', () => {
  const script = 'var q=x(1,{a:2}),J=[{label:`Club`,live:ab.c,to:`/verein`,columns:[{title:`Mehr`,links:[{label:`\\xdcber uns`,to:`/verein`},{label:"Geschichte",to:"/verein/geschichte"},{label:`Vorstand`,to:`/verein/organisation`,hash:`vorstand`},{label:`Film`,href:`https://www.youtube.com/@x`}]}],features:[{image:E.f,title:`Neu`,to:`/neu`}]},'
    + '{label:`Teams`,to:`/teams`,columns:[{links:[{label:`Herren 1`,to:`/teams/$slug`,params:{slug:`herren-1`}},{label:`Saison`,to:`/saison`}]}]},{label:`Saison`,to:`/saison`}];f(J)';
  assert.deepEqual(paths(submenusFrom([entry('Club', '/verein'), entry('Teams', '/teams'), entry('Saison', '/saison')], [script], `${U}/`, HOST)),
    [['Club', 'Geschichte|/verein/geschichte', '|/verein/organisation'], ['Teams', 'Herren 1|/teams/herren-1'], ['Saison']]);
});

test('a submenu\'s groups: titles over lists, in a script and in a page\'s list; one alone is none', () => {
  const script = 'x=[{label:"Teams",to:"/teams",columns:[{title:"Damen",links:[{label:"D1",to:"/d1"},{label:"D2",to:"/d2"}]},{title:"Herren",links:[{label:"H1",to:"/h1"}]}]},{label:"Club",to:"/club",columns:[{title:"Club",links:[{label:"A",to:"/a"}]}]}]';
  assert.deepEqual(paths(submenusFrom([entry('Teams', '/teams'), entry('Club', '/club')], [script], `${U}/`, HOST)), [['Teams', 'Damen: D1|/d1', 'Damen: D2|/d2', 'Herren: H1|/h1'], ['Club', 'A|/a']]);
  const page = readPage('<nav><ul><li><a href="/teams">Teams</a><ul><li><span>Damen</span><ul><li><a href="/d1">D1</a></li><li><a href="/d2">D2</a></li></ul></li><li><a href="/h1">H1</a></li></ul></li><li><a href="/x">X</a></li></ul></nav><main>x</main>', `${U}/`, HOST);
  assert.deepEqual(paths(page.menu), [['Teams', 'Damen: D1|/d1', 'Damen: D2|/d2', 'H1|/h1'], ['X']]);
});

test('submenus: an object that leads elsewhere, broken or endless scripts give nothing', () => {
  const menu = [entry('Club', '/verein')];
  for (const s of ['{label:"Club",to:"/anders",links:[{label:"A",to:"/a"}]}', '{label:"Club",to:"/verein",links:[{label:"A",to:', '{'.repeat(50_000) + 'label:"Club"', '[label:"Club"', 'label:"Club"' + ',label:"Club"'.repeat(20_000)]) {
    const began = Date.now();
    assert.deepEqual(submenusFrom(menu, [s], `${U}/`, HOST)[0].children, []);
    assert.ok(Date.now() - began < 1_500, s.slice(0, 40));
  }
});

test('the scripts read for a menu: the site\'s own, its modules first, no libraries', () => {
  assert.deepEqual(menuScripts('<script src="/a.js"></script><script src="/jquery.min.js"></script><script src="https://cdn.example/x.js"></script><script type="module" src="/app.js?v=1&amp;b"></script><script>x</script>', `${U}/`),
    [`${U}/app.js?v=1&b`, `${U}/a.js`]);
});

test('a menu\'s entry whose submenu a script draws, and a footer in columns with logos', () => {
  const page = readPage(`<html><body><header><nav><div><a href="/verein">Club</a><button aria-expanded="false">v</button></div><div><a href="/teams">Teams</a></div></nav></header><main><h1>x</h1><p>Text</p></main>
    <footer><div><p>Sponsoren</p><div><a href="https://a.example/"><img class="grayscale" src="/a.svg" alt="A"></a><a href="https://b.example/"><img class="grayscale" src="/b.png" alt="B"></a></div></div>
    <div><div><p>Volleyball in St. Gallen, vom ersten Pass bis zum Ligaspiel.</p></div><nav><p>Verein</p><ul><li><a href="/teams">Teams</a></li><li><a href="/kontakt">Kontakt</a></li></ul></nav>
    <div><p>Kontakt</p><ul><li>Weg 1, 9000 St. Gallen</li><li><a href="mailto:i@x.example">i@x.example</a></li></ul><p>Social</p><ul><li><a href="https://www.instagram.com/verein">Instagram</a></li></ul></div></div><div><p>© 2026 Verein</p></div></footer></body></html>`, `${U}/`, HOST);
  assert.deepEqual(page.menu.map((m) => [m.label, m.more]), [['Club', true], ['Teams', undefined]]);
  assert.deepEqual(page.footer.logos, { title: 'Sponsoren', gray: true, items: [{ name: 'A', link: 'https://a.example/', picture: `${U}/a.svg` }, { name: 'B', link: 'https://b.example/', picture: `${U}/b.png` }] });
  assert.equal(page.footer.text, `Volleyball in St. Gallen, vom ersten Pass bis zum Ligaspiel.\n\n[[next]]\n\n**Verein**\n\n- [Teams](${U}/teams)\n- [Kontakt](${U}/kontakt)\n\n[[next]]\n\n**Kontakt**\n\n- Weg 1, 9000 St. Gallen\n- [i@x.example](mailto:i@x.example)`);
  assert.equal(page.footer.links.instagram, 'https://www.instagram.com/verein');
});
