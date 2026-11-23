const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {JSDOM} = require('jsdom');

const source = readFileSync(join(__dirname,'../desktop/resolve-entry.js'),'utf8');
const a = '00000000-0000-4000-8000-000000000001';
const b = '00000000-0000-4000-8000-000000000002';
function fixture(t,path = '/index.html') {
  const dom = new JSDOM('<aside><div><button>+</button><span>阅读笔记整理</span></div></aside>' +
    '<form data-chatgpt-composer><div data-above-composer-conversation-id="chatgpt:' + a + '"></div></form>',
    {url:'app://-' + path,runScripts:'outside-only'});
  const w = dom.window, doc = w.document;
  w.eval(source);
  const row = doc.querySelector('aside div'), title = row.querySelector('span'), button = row.querySelector('button');
  const port = doc.querySelector('[data-above-composer-conversation-id]');
  const observed = [];
  let allowed = true;
  const resolver = w.CodexResolveEntry.create({
    describe(row) { return {row,title:row.querySelector('span'),link:null}; },
    identity() { return null; },
    canNavigate() { return allowed; },
    fromHref(raw) {
      const path = new URL(raw,'app://-/').pathname;
      if (path !== '/c/' + a && path !== '/c/' + b) return null;
      return {key:path,host:'@chatgpt',id:'chatgpt:' + path.slice(3)};
    },
    onResolved(row) { observed.push(resolver.target(row)?.id); }
  });
  const open = () => { resolver.open(row,button); return doc.querySelector('dialog footer button:last-child'); };
  t.after(() => { resolver.stop(); w.close(); });
  return {w,doc,row,title,button,port,observed,resolver,open,block() { allowed = false; }};
}

test('unknown row asks before navigating; ignores old composer after active marker changes and revalidates before saving', async t => {
  const {doc,row,title,port,observed,resolver,open} = fixture(t);
  let clicks = 0;
  title.onclick = () => { clicks++; row.setAttribute('aria-current','page'); };
  const action = open();
  assert.equal(clicks,0);
  action.click();
  assert.equal(clicks,1);
  assert.deepEqual(observed,[]);
  port.setAttribute('data-above-composer-conversation-id','chatgpt:' + b);
  await new Promise(r => setTimeout(r,140));
  assert.deepEqual(observed,['chatgpt:' + b]);
  assert.equal(doc.querySelector('dialog'),null);
  row.removeAttribute('aria-current');
  assert.equal(resolver.target(row),null);
});

test('an active row cannot bind to a mismatching route and composer; replacement row or cancel discards the pending attempt', async t => {
  const {doc,row,title,port,observed,open} = fixture(t,'/c/' + b);
  row.setAttribute('aria-current','page');
  open().click();
  assert.deepEqual(observed,[]);
  title.replaceWith(title.cloneNode(true));
  port.setAttribute('data-above-composer-conversation-id','chatgpt:' + b);
  await new Promise(r => setTimeout(r,140));
  assert.deepEqual(observed,[]);
  assert.equal(doc.querySelector('dialog'),null);
  open();
  doc.querySelector('dialog footer button').click();
  assert.deepEqual(observed,[]);
  assert.equal(doc.querySelector('dialog'),null);
});

test('conflicting evidence, cancellation and outside navigation cannot apply an unverified row identity', async t => {
  const {doc,w,row,title,block,observed,port,open,resolver} = fixture(t);
  title.onclick = () => row.setAttribute('aria-current','page');
  open().click();
  doc.querySelector('aside').dispatchEvent(new w.Event('pointerdown',{bubbles:true}));
  port.setAttribute('data-above-composer-conversation-id','chatgpt:' + b);
  await new Promise(r => setTimeout(r,140));
  assert.deepEqual(observed,[]);
  block();
  let navigated = false;
  title.onclick = () => { navigated = true; };
  open().click();
  assert.match(doc.querySelector('dialog [role=status]').textContent,/重新识别/);
  assert.equal(navigated,false);
  assert.equal(resolver.target(row),null);
});

test('an unmarked conversation can be tagged through the actual launcher and SQLite after opening its unknown row', async t => {
  const {syncWindow} = require('../desktop/launch.cjs');
  const {openTags} = require('../desktop/storage.cjs');
  const db = openTags(':memory:');
  const dom = new JSDOM('<aside data-app-action-sidebar-scroll><div class="sidebar-item">' +
    '<span data-thread-title>阅读笔记整理</span></div></aside><form data-chatgpt-composer>' +
    '<div data-above-composer-conversation-id="chatgpt:' + a + '"></div></form>',
    {url:'app://-/index.html',runScripts:'outside-only'});
  const w = dom.window, doc = w.document;
  t.after(() => { w.__cst?.stop(); w.close(); db.close(); });
  const client = {async send(method,params) {
    if (method === 'Page.getFrameTree') return {frameTree:{frame:{url:doc.URL,id:'main'}}};
    if (method === 'Page.createIsolatedWorld') return {executionContextId:1};
    if (method === 'Runtime.evaluate') return {result:{value:w.eval(params.expression)}};
    throw Error(method);
  }};
  const state = {session:'fixture'}, shared = {revision:0};
  const tick = () => syncWindow(client,state,db,shared);
  await tick();
  const row = doc.querySelector('.sidebar-item'), title = row.querySelector('[data-thread-title]');
  title.onclick = () => {
    row.setAttribute('aria-current','page');
    doc.querySelector('[data-above-composer-conversation-id]').setAttribute('data-above-composer-conversation-id','chatgpt:' + b);
  };
  row.querySelector('[data-cst-edit]').click();
  doc.querySelector('dialog footer button:last-child').click();
  const form = doc.querySelector('dialog form');
  form.querySelector('input[type=text]').value = '待验证';
  form.requestSubmit();
  await tick();
  const saved = db.rows().filter(r => r.host);
  assert.deepEqual(saved.map(r => [r.host,r.id,r.tag]),[['@chatgpt','chatgpt:' + b,'待验证']]);
  assert.equal(row.querySelector('[data-cst-edit]').textContent,'待验证');
});
