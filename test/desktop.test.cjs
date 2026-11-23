const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { JSDOM } = require('jsdom');
const { openTags } = require('../desktop/storage.cjs');

const host = 'localhost';
const id = '00000000-0000-4000-8000-000000000001';
const other = '00000000-0000-4000-8000-000000000002';
const change = (add, remove = []) => ({ host, id, add, remove });
test('SQLite preserves labels after reopen, scopes by host, merges deltas and handles retries', t => {
  const dir = mkdtempSync(join(tmpdir(), 'sidebar-tags-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'tags.sqlite');
  const first = openTags(file);
  first.apply(change(['量化', '待办']));
  first.close();
  const db = openTags(file);
  t.after(() => db.close());
  db.apply(change(['资料']));
  db.apply(change(['资料']));
  db.apply(change([], ['待办']));
  db.apply({ ...change(['其他']), host: 'other' });
  assert.deepEqual(db.rows().filter(r => r.host === host).map(r => r.tag).sort(), ['资料','量化']);
  assert.throws(() => db.apply(change(['正常', ''])));
  assert.equal(db.rows().filter(r => r.host).length, 3);
});
test('row editor saves only to its original identity and supported rows; cleanup restores the sidebar', async t => {
  const dom = new JSDOM('<aside data-app-action-sidebar-scroll></aside>', { runScripts: 'outside-only' });
  const w = dom.window, doc = w.document, db = openTags(':memory:');
  t.after(() => { w.__cst?.stop(); w.close(); db.close(); });
  const scope = doc.querySelector('aside');
  function row(task, kind = 'local') {
    const r = doc.createElement('div');
    r.setAttribute('data-app-action-sidebar-thread-row','');
    r.setAttribute('data-app-action-sidebar-thread-kind',kind);
    r.setAttribute('data-app-action-sidebar-thread-id','local:' + task);
    r.setAttribute('data-app-action-sidebar-thread-host-id',host);
    r.innerHTML = '<span data-thread-title>同名任务</span>';
    scope.append(r);
    return r;
  }
  const a = row(id), b = row(other), unsupported = row(id, 'remote');
  const install = require('./install-renderer.cjs')(w);
  install();
  const flush = () => new Promise(ok => setTimeout(ok, 0));
  const button = r => r.querySelector('[data-cst-edit]');
  assert.ok(button(a));
  button(unsupported).click();
  assert.match(doc.querySelector('dialog [role=status]').textContent, /标识/);
  assert.equal(doc.querySelector('dialog input'), null);
  doc.querySelector('dialog footer button').click();
  let activated = false; a.onclick = () => { activated = true; };
  button(a).click();
  doc.querySelector('[data-cst-editor] input[type=text]').value = '量化';
  doc.querySelector('[data-cst-editor] form').dispatchEvent(new w.Event('submit',{cancelable:true}));
  const pending = w.__cst.poll();
  db.apply(pending.change);
  w.__cst.update(db.rows(), pending.token);
  assert.equal(activated,false); assert.match(button(a).textContent,/量化/);
  assert.doesNotMatch(button(b).textContent,/量化/);
  button(a).click();
  a.setAttribute('data-app-action-sidebar-thread-id','local:' + other);
  await flush();
  assert.equal(doc.querySelector('[data-cst-editor]'), null);
  assert.doesNotMatch(button(a).textContent,/量化/);
  w.__cst.stop();
  assert.equal(scope.querySelector('[data-cst-edit]'),null);
});

test('desktop attach transfers a real editor save through SQLite, restores after reload, filters and clears', async t => {
  const { syncWindow, isHost } = require('../desktop/launch.cjs');
  const db = openTags(':memory:');
  const dom = new JSDOM('<aside data-app-action-sidebar-scroll></aside>',{url:'app://-/index.html',runScripts:'outside-only'});
  const w = dom.window, doc = w.document;
  t.after(() => { w.__cst?.stop(); w.close(); db.close(); });
  for (const task of [id,other]) {
    const row = doc.createElement('div');
    for (const [k,v] of Object.entries({row:'',kind:'local',id:'local:'+task,'host-id':host})) row.setAttribute('data-app-action-sidebar-thread-'+k,v);
    row.innerHTML = '<span data-thread-title>同名</span>'; doc.querySelector('aside').append(row);
  }
  const calls = [], client = { async send(method, params) {
    calls.push(method);
    if (method === 'Page.getFrameTree') return { frameTree:{frame:{url:w.location.href,id:'main'}} };
    if (method === 'Page.createIsolatedWorld') return {executionContextId:5};
    if (method === 'Runtime.evaluate') {
      if (!params.expression.includes("const verify = event")) assert.equal(params.contextId,5);
      else assert.equal(params.contextId,undefined);
      return {result:{value:w.eval(params.expression)}};
    }
    throw Error(method);
  }};
  const state = {session:'fixture',revision:-1}, shared = {revision:0};
  const tick = () => syncWindow(client,state,db,shared);
  await tick();
  doc.querySelector('[data-cst-edit]').click();
  doc.querySelector('dialog input[type=text]').value = '回测';
  doc.querySelector('form').dispatchEvent(new w.Event('submit',{cancelable:true}));
  await tick();
  assert.equal(db.rows()[0].tag,'回测');
  w.__cst.stop(); await tick();
  const pick = label => {
    doc.querySelector('[data-cstf-facet=tag] .cstf-chip').click();
    const item = [...doc.querySelectorAll('[data-cst-filter-menu] .cstf-item')].find(node => node.textContent === label);
    assert.ok(item, '菜单缺少选项：' + label);
    item.click();
  };
  pick('回测');
  assert.equal(doc.querySelectorAll('[data-cst-hidden]').length,1);
  assert.equal(doc.querySelector('[data-cst-filter-bar] .cstf-summary').textContent,'显示 1 / 2');
  doc.querySelector('[data-cstf-facet=tag] .cstf-clear').click();
  assert.equal(doc.querySelectorAll('[data-cst-hidden]').length,0);
  assert.equal(doc.querySelector('[data-cst-filter-bar] .cstf-summary').textContent,'');
  assert.equal(isHost('https://chatgpt.com'),false);
  assert.equal(isHost('app://fs/@fs/foo'),false);
  assert.equal(isHost('app://-:1/index.html'),false);
  // One isolated world for the whole session: a second one would re-inject the
  // renderer on every tick and the copies would strip each other's buttons.
  assert.equal(calls.filter(method => method === 'Page.createIsolatedWorld').length,1);
});

test('content-sized leading slot, reusable colored tags, editing and cancel', t => {
  const dom = new JSDOM('<aside><div data-app-action-sidebar-thread-row data-app-action-sidebar-thread-host-id="localhost" data-app-action-sidebar-thread-kind="local"><span data-thread-title>标题</span></div></aside>', {runScripts:'outside-only'});
  const w = dom.window, doc = w.document;
  const row = doc.querySelector('aside > div');
  row.setAttribute('data-app-action-sidebar-thread-id','local:' + id);
  const install = require('./install-renderer.cjs')(w);
  const db = openTags(':memory:');
  t.after(() => { w.__cst?.stop(); w.close(); db.close(); });
  install();
  const button = row.querySelector('button'), title = row.querySelector('[data-thread-title]');
  assert.equal(title.previousElementSibling,button);
  assert.equal(button.textContent,'+');
  const width = w.getComputedStyle(button).width;
  assert.equal(width,'16px');
  db.apply({...change(['量化','论文']), id:other});
  w.__cst.update(db.rows());
  button.click();
  const choices = [...doc.querySelectorAll('dialog label')].filter(n => n.querySelector('[type=checkbox]'));
  assert.equal(choices.length,2);
  const color = choices.find(n => n.textContent.includes('量化')).style.getPropertyValue('--cst-hue');
  assert.ok(color);
  for (const choice of choices) choice.click();
  doc.querySelector('dialog form').requestSubmit();
  const edit = w.__cst.poll();
  assert.deepEqual([...edit.change.add].sort(), ['论文','量化']);
  db.apply(edit.change); w.__cst.update(db.rows(), edit.token);
  assert.equal(title.previousElementSibling,button);
  assert.equal(w.getComputedStyle(button).width,'auto');
  assert.ok(button.textContent.includes('+1'));
  button.click();
  assert.ok([...doc.querySelectorAll('dialog [type=checkbox]')].every(box => box.checked));
  doc.querySelector('dialog [type=checkbox]').click();
  [...doc.querySelectorAll('dialog button')].find(n => n.textContent === '取消').click();
  assert.equal(w.__cst.poll(),null);
  w.__cst.stop(); install(); w.__cst.update(db.rows());
  row.querySelector('button').click();
  assert.equal([...doc.querySelectorAll('dialog label')].find(n => n.textContent.includes('量化')).style.getPropertyValue('--cst-hue'),color);
});

test('mixed sidebar restores project conversation tags after reload and late navigation-link hydration', async t => {
  const dom = new JSDOM('<aside data-app-action-sidebar-scroll></aside><main></main>', {runScripts:'outside-only', url:'app://-/index.html'});
  const w = dom.window, doc = w.document, db = openTags(':memory:');
  const install = require('./install-renderer.cjs')(w);
  t.after(() => { w.__cst?.stop(); w.close(); db.close(); });
  const flush = () => new Promise(ok => setTimeout(ok,0));
  const row = doc.createElement('div');
  row.className = 'sidebar-item'; row.setAttribute('aria-current','page');
  row.innerHTML = '<div data-thread-title-trigger><a data-interactive-row-link><span data-thread-title>同名</span></a></div>';
  doc.querySelector('aside').append(row);
  const link = row.querySelector('a');
  install();
  assert.equal(row.querySelector('button').textContent,'+');
  link.setAttribute('href','/g/g-p-demo/c/'+id);
  doc.querySelector('main').append(row.cloneNode(true));
  await flush();
  assert.equal(doc.querySelector('main button'),null);
  const button = row.querySelector('button');
  assert.ok(button);
  assert.equal(button.nextElementSibling,link);
  button.click();
  doc.querySelector('dialog input[type=text]').value = '研发';
  doc.querySelector('dialog form').requestSubmit();
  const message = w.__cst.poll();
  db.apply(message.change);
  w.__cst.stop(); install(); w.__cst.update(db.rows());
  assert.equal(row.querySelector('button').textContent,'研发');
  row.querySelector('button').click();
  link.setAttribute('href','/c/'+other);
  await flush();
  assert.equal(doc.querySelector('dialog'),null);
  assert.equal(row.querySelector('button').textContent,'+');
  link.setAttribute('href','https://example.org/c/'+id);
  await flush();
  row.querySelector('button').click();
  assert.match(doc.querySelector('dialog [role=status]').textContent, /标识/);
  assert.equal(w.__cst.poll(),null);
});

test('chat list keys and remote task IDs remain distinct from local UUIDs', t => {
  const dom = new JSDOM('<aside data-app-action-sidebar-scroll></aside>',{runScripts:'outside-only'});
  const w=dom.window, doc=w.document, db=openTags(':memory:');
  t.after(() => { w.__cst?.stop(); w.close(); db.close(); });
  doc.querySelector('aside').innerHTML = `
    <div data-sidebar-chatgpt-conversation-key="chatgpt:conversation:${id}"><div class="sidebar-item"><span data-thread-title>同名</span></div></div>
    <div data-app-action-sidebar-thread-row data-app-action-sidebar-thread-kind="remote" data-app-action-sidebar-thread-id="remote:task_abc123" data-app-action-sidebar-thread-host-id=""><span data-thread-title>同名</span></div>`;
  require('./install-renderer.cjs')(w)();
  db.apply(change(['本机专属']));
  w.__cst.update(db.rows());
  const buttons = [...doc.querySelectorAll('[data-cst-edit]')];
  assert.equal(buttons.length,2);
  for (const [i,button] of buttons.entries()) {
    assert.equal(button.textContent,'+');
    button.click();
    doc.querySelector('dialog input[type=text]').value = '测试'+i;
    doc.querySelector('dialog form').requestSubmit();
    const message=w.__cst.poll(); db.apply(message.change); w.__cst.update(db.rows(),message.token);
  }
  assert.equal(db.rows().filter(r=>r.host).length,3);
});
