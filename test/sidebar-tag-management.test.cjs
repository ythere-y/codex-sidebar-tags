const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {JSDOM} = require('jsdom');
const {openTags} = require('../desktop/storage.cjs');
const {syncWindow} = require('../desktop/launch.cjs');

const id = '00000000-0000-4000-8000-000000000001';
const other = '00000000-0000-4000-8000-000000000002';

async function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'sidebar-stale-editor-'));
  const file = path.join(dir,'tags.sqlite');
  const sidebar = openTags(file), manager = openTags(file);
  sidebar.apply({host:'local',id,add:['保留'],remove:[],progress:'等验证'});
  sidebar.apply({host:'local',id:other,add:['研发'],remove:[]});
  const dom = new JSDOM('<aside data-app-action-sidebar-scroll><div data-app-action-sidebar-thread-row ' +
    'data-app-action-sidebar-thread-kind="local" data-app-action-sidebar-thread-host-id="local" ' +
    'data-app-action-sidebar-thread-id="local:' + id + '"><span data-thread-title>Fixture</span></div></aside>',
    {url:'app://-/index.html',runScripts:'outside-only'});
  const w = dom.window, doc = w.document;
  const client = {async send(method,params) {
    if (method === 'Page.getFrameTree') return {frameTree:{frame:{url:doc.URL,id:'main'}}};
    if (method === 'Page.createIsolatedWorld') return {executionContextId:1};
    if (method === 'Runtime.evaluate') return {result:{value:w.eval(params.expression)}};
    throw Error(method);
  }};
  const state = {session:'stale-editor-fixture'}, shared = {revision:0};
  const tick = () => syncWindow(client,state,sidebar,shared);
  t.after(() => {
    w.__cst?.stop(); w.close(); sidebar.close(); manager.close();
    fs.rmSync(dir,{recursive:true,force:true});
  });
  await tick();
  doc.querySelector('[data-cst-edit]').click();
  const form = doc.querySelector('dialog form');
  const input = form.querySelector('input[placeholder="输入标签名称"]');
  const choice = [...form.querySelectorAll('label')].find(label => label.textContent === '研发').querySelector('input');
  choice.checked = true;
  input.value = '未保存草稿';
  return {w,doc,sidebar,manager,tick,form,input};
}

for (const action of [
  {action:'delete',names:['研发']},
  {action:'rename',name:'研发',newName:'研究'},
]) test('native ' + action.action + ' invalidates an open sidebar editor without losing its draft', async t => {
  const {w,doc,sidebar,manager,tick,form,input} = await fixture(t);
  manager.manageTags(action);
  const progress = sidebar.progressSnapshot();
  await tick();
  assert.equal(doc.querySelector('dialog form'),form);
  assert.equal(input.value,'未保存草稿');
  assert.match(form.querySelector('[role=status]').textContent,/标签.*(?:删除|重命名|变更)/);
  assert.equal(form.querySelector('[type=submit]').disabled,true);
  form.requestSubmit();
  assert.equal(w.__cst.poll(),null);
  await tick();
  assert.equal(sidebar.rows().some(row => row.tag === '研发' || row.tag === '未保存草稿'),false);
  assert.deepEqual(sidebar.progressSnapshot(),progress);
  [...form.querySelectorAll('button')].find(button => button.textContent === '取消').click();
  assert.equal(doc.querySelector('dialog'),null);
});

test('adding a catalog tag in another connection does not block an existing sidebar draft', async t => {
  const {sidebar,manager,tick,form,input} = await fixture(t);
  manager.apply({host:'local',id:other,add:['新增标签'],remove:[]});
  await tick();
  assert.equal(input.value,'未保存草稿');
  assert.equal(form.querySelector('[type=submit]').disabled,false);
  form.requestSubmit();
  await tick();
  assert.deepEqual(sidebar.rows().filter(row => row.id === id).map(row => row.tag).sort(),['保留','未保存草稿','研发'].sort());
  assert.equal(sidebar.rows().some(row => row.tag === '新增标签'),true);
});

test('native deletion before the next refresh rejects a queued stale save atomically and keeps its draft', async t => {
  const {w,doc,sidebar,manager,tick,form,input} = await fixture(t);
  manager.manageTags({action:'delete',names:['研发']});
  const before = {rows:sidebar.rows(),progress:sidebar.progressSnapshot()};
  // Submit before the launcher's next refresh can notify the renderer.
  form.requestSubmit();
  await tick();
  assert.deepEqual({rows:sidebar.rows(),progress:sidebar.progressSnapshot()},before);
  assert.equal(doc.querySelector('dialog form'),form);
  assert.equal(input.value,'未保存草稿');
  assert.match(form.querySelector('[role=status]').textContent,/标签列表已更改/);
  assert.equal(w.__cst.poll(),null);
  await tick();
  assert.equal(form.querySelector('[type=submit]').disabled,true);
  assert.equal(input.value,'未保存草稿');
});
