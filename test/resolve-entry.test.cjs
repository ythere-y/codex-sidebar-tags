const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {JSDOM} = require('jsdom');

const source = readFileSync(join(__dirname,'../desktop/resolve-entry.js'),'utf8');
const a = '00000000-0000-4000-8000-000000000001';
const b = '00000000-0000-4000-8000-000000000002';
const c = '00000000-0000-4000-8000-000000000003';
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
    describe(row) { return {row,title:row.querySelector('span'),link:row.querySelector('a')}; },
    identity() { return null; },
    canNavigate() { return allowed; },
    fromHref(raw) {
      const path = new URL(raw,'app://-/').pathname;
      if (!['/c/' + a, '/c/' + b, '/c/' + c].includes(path)) return null;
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

// The actual launcher installs the main-world React adapter and the isolated
// editor. Only the host's transport and React row fixture are synthetic.
async function retryFixture(t) {
  const {syncWindow} = require('../desktop/launch.cjs');
  const {openTags} = require('../desktop/storage.cjs');
  const db = openTags(':memory:');
  const dom = new JSDOM('<aside data-app-action-sidebar-scroll><div data-sidebar-project-container-id="project:g-p-retry">' +
    '<div role="listitem"><div class="sidebar-item"><span data-thread-title>相同标题</span></div></div>' +
    '</div></aside><form data-chatgpt-composer><div data-above-composer-conversation-id="chatgpt:' + a + '"></div></form>',
    {url:'app://-/index.html',runScripts:'outside-only'});
  const w = dom.window, doc = w.document;
  const row = doc.querySelector('[role=listitem]'), title = row.querySelector('[data-thread-title]');
  const props = {children:{}};
  const owner = {tag:0,memoizedProps:{children:props.children,item:{kind:'server',conversation:{id:b}}},
    return:{tag:5,stateNode:row.parentElement}};
  row.__reactFiber$retry = {tag:5,stateNode:row,memoizedProps:props,return:owner};
  row.__reactProps$retry = props;
  row.setAttribute('data-sidebar-chatgpt-conversation-key','chatgpt:conversation:' + a);
  const state = {session:'retry-fixture'}, shared = {revision:0};
  const client = {async send(method,params) {
    if (method === 'Page.getFrameTree') return {frameTree:{frame:{url:doc.URL,id:'main'}}};
    if (method === 'Page.createIsolatedWorld') return {executionContextId:1};
    if (method === 'Runtime.evaluate') return {result:{value:w.eval(params.expression)}};
    throw Error(method);
  }};
  const tick = async () => { await syncWindow(client,state,db,shared); await Promise.resolve(); };
  t.after(() => { w.__cst?.stop(); w.close(); db.close(); });
  await tick();
  const open = () => { row.querySelector('[data-cst-edit]').click(); return doc.querySelector('dialog footer button:last-child'); };
  return {w,doc,db,row,title,owner,tick,open};
}

test('retry reinstalls a cleared bridge and saves only the newly corroborated original row identity', async t => {
  const {w,doc,db,row,title,owner,tick,open} = await retryFixture(t);
  const action = open();
  assert.match(doc.querySelector('dialog [role=status]').textContent,/重新识别/);
  // Lose the bridge while an old conflict marker is still in the mounted row.
  doc.dispatchEvent(new w.Event('cst-stop-project-rows'));
  row.setAttribute('data-cst-chat-id-conflict','');
  owner.memoizedProps.item.conversation.id = a;
  let navigations = 0;
  title.onclick = () => { navigations++; };
  action.click();
  await tick();
  const input = doc.querySelector('dialog input[type=text]');
  assert.ok(input, 'retry must refresh the bridge and open the editor once source identities agree');
  assert.equal(navigations,0);
  input.value = '重新识别成功';
  input.form.requestSubmit();
  await tick();
  assert.deepEqual(db.rows().filter(item => item.host).map(item => [item.host,item.id,item.tag]),
    [['@chatgpt','chatgpt:' + a,'重新识别成功']]);
});

test('retry leaves a true identity conflict blocked without navigating or writing', async t => {
  const {doc,db,title,tick,open} = await retryFixture(t);
  let navigations = 0;
  title.onclick = () => { navigations++; };
  const action = open();
  action.click();
  await tick();
  assert.equal(doc.querySelector('dialog input[type=text]'),null);
  assert.equal(action.disabled,false);
  assert.match(doc.querySelector('dialog [role=status]').textContent,/重新识别/);
  assert.equal(navigations,0);
  assert.deepEqual(db.rows().filter(item => item.host),[]);
});

test('retry rejects a replaced title while the authoritative refresh is in flight', async t => {
  const {doc,db,title,owner,tick,open} = await retryFixture(t);
  const action = open();
  action.click();
  title.replaceWith(title.cloneNode(true));
  owner.memoizedProps.item.conversation.id = a;
  await tick();
  assert.equal(doc.querySelector('dialog input[type=text]'),null);
  assert.deepEqual(db.rows().filter(item => item.host),[]);
});

test('a timed-out navigation retry rejects its old composer until a different target is confirmed', async t => {
  const {w,doc,row,title,port,observed,open} = fixture(t);
  let now = 0;
  w.Date.now = () => now;
  title.onclick = () => { row.setAttribute('aria-current','page'); };
  const action = open();
  action.click();
  assert.deepEqual(observed,[]);
  now = 6000;
  await new Promise(resolve => setTimeout(resolve,140));
  assert.equal(action.disabled,false);
  action.click();
  assert.deepEqual(observed,[]);
  port.setAttribute('data-above-composer-conversation-id','chatgpt:' + b);
  await new Promise(resolve => setTimeout(resolve,140));
  assert.deepEqual(observed,['chatgpt:' + b]);
  assert.equal(doc.querySelector('dialog'),null);
});


test('a retry takes a fresh page baseline after an unrelated route change', async t => {
  const {w,row,title,port,observed,open} = fixture(t);
  let now = 0;
  w.Date.now = () => now;
  title.onclick = () => row.setAttribute('aria-current','page');
  const action = open();
  action.click();
  now = 6000;
  await new Promise(resolve => setTimeout(resolve,140));
  row.removeAttribute('aria-current');
  port.setAttribute('data-above-composer-conversation-id','chatgpt:' + b);
  action.click();
  assert.deepEqual(observed,[], 'the page present before this retry cannot identify the clicked row');
  port.setAttribute('data-above-composer-conversation-id','chatgpt:' + c);
  await new Promise(resolve => setTimeout(resolve,140));
  assert.deepEqual(observed,['chatgpt:' + c]);
});

test('a same-title row with a recycled link cannot navigate or resolve on retry', t => {
  const {doc,row,title,observed,open} = fixture(t);
  const link = doc.createElement('a');
  link.href = '/c/' + a;
  title.before(link); link.append(title);
  let navigations = 0;
  link.onclick = event => { event.preventDefault(); navigations++; };
  const action = open();
  link.href = '/c/' + b;
  action.click();
  assert.equal(navigations,0);
  assert.deepEqual(observed,[]);
  assert.equal(action.disabled,true);
});

test('retry never opens the editor for a same-node row recycled to another native key', async t => {
  const {doc,db,row,owner,tick,open} = await retryFixture(t);
  const action = open();
  action.click();
  row.setAttribute('data-sidebar-chatgpt-conversation-key','chatgpt:conversation:' + c);
  owner.memoizedProps.item.conversation.id = c;
  await tick();
  assert.equal(doc.querySelector('dialog input[type=text]'),null);
  assert.equal(action.disabled,true);
  assert.deepEqual(db.rows().filter(item => item.host),[]);
});

test('failed refresh stays retryable and an old completion cannot finish the next request', async t => {
  const {w,doc,owner,tick,open} = await retryFixture(t);
  const action = open();
  action.click();
  await new Promise(resolve => setImmediate(resolve));
  const first = w.__cst.poll().refreshIdentity;
  w.__cst.identityRefreshFailed(first,'读取失败，请重试。');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(action.disabled,false);
  assert.match(doc.querySelector('dialog [role=status]').textContent,/读取失败/);
  action.click();
  await new Promise(resolve => setImmediate(resolve));
  owner.memoizedProps.item.conversation.id = a;
  w.__cst.identityRefreshed(first);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(action.disabled,true);
  assert.equal(doc.querySelector('dialog input[type=text]'),null);
  await tick();
  assert.ok(doc.querySelector('dialog input[type=text]'));
});

test('a missing launcher response times out without navigating and permits a new retry', async t => {
  const {w,doc,title,owner,tick,open} = await retryFixture(t);
  t.mock.timers.enable({apis:['setTimeout']});
  let navigations = 0;
  title.onclick = () => { navigations++; };
  const action = open();
  action.click();
  await new Promise(resolve => setImmediate(resolve));
  t.mock.timers.tick(5001);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(action.disabled,false);
  assert.match(doc.querySelector('dialog [role=status]').textContent,/超时/);
  assert.equal(navigations,0);
  owner.memoizedProps.item.conversation.id = a;
  action.click();
  await tick();
  assert.ok(doc.querySelector('dialog input[type=text]'));
});

test('retry does not follow an unsafe link even when refreshing removes the stale bridge conflict', async t => {
  const {doc,db,row,title,owner,tick,open} = await retryFixture(t);
  const link = doc.createElement('a');
  link.href = 'https://example.com/c/' + a;
  link.setAttribute('data-interactive-row-link','');
  title.before(link); link.append(title);
  let navigations = 0;
  link.onclick = event => { event.preventDefault(); navigations++; };
  const action = open();
  owner.memoizedProps.item.conversation.id = a;
  action.click();
  await tick();
  assert.equal(navigations,0);
  assert.equal(doc.querySelector('dialog input[type=text]'),null);
  assert.equal(action.disabled,false);
  assert.deepEqual(db.rows().filter(item => item.host),[]);
  assert.equal(row.hasAttribute('data-cst-chat-id-conflict'),true);
});

test('retry accepts the original activation once its new composer finishes loading after timeout', async t => {
  const {w,doc,row,title,port,observed,open} = fixture(t);
  let now = 0;
  w.Date.now = () => now;
  title.onclick = () => row.setAttribute('aria-current','page');
  const action = open();
  action.click();
  now = 6000;
  await new Promise(resolve => setTimeout(resolve,140));
  port.setAttribute('data-above-composer-conversation-id','chatgpt:' + b);
  action.click();
  assert.deepEqual(observed,['chatgpt:' + b]);
  assert.equal(doc.querySelector('dialog'),null);
});

test('an originally absent native key cannot retarget an open unidentified-row action', async t => {
  const {doc,db,row,title,tick,open} = await retryFixture(t);
  row.removeAttribute('data-sidebar-chatgpt-conversation-key');
  delete row.__reactFiber$retry;
  delete row.__reactProps$retry;
  await tick();
  const action = open();
  let navigations = 0;
  title.onclick = () => { navigations++; };
  row.setAttribute('data-sidebar-chatgpt-conversation-key','chatgpt:conversation:' + c);
  action.click();
  assert.equal(doc.querySelector('dialog input[type=text]'),null);
  assert.equal(action.disabled,true);
  assert.equal(navigations,0);
  assert.deepEqual(db.rows().filter(item => item.host),[]);
});
