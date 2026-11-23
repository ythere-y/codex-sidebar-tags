const { test } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { syncWindow } = require('../desktop/launch.cjs');
const { openTags } = require('../desktop/storage.cjs');

const ids = ['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000003'];
const flush = () => new Promise(resolve => setTimeout(resolve, 0));
const color = node => node.style.getPropertyValue('--csti-color');

function sidebarRow(id, active = false) {
  return `<div data-app-action-sidebar-thread-row data-app-action-sidebar-thread-kind="local"
    data-app-action-sidebar-thread-id="local:${id}" data-app-action-sidebar-thread-host-id="local"
    data-app-action-sidebar-thread-active="${active}"><span data-thread-title>同名任务</span></div>`;
}

test('desktop launcher saves project appearance and session overrides and reapplies both to the correct hosts', async t => {
  const html = `<aside data-app-action-sidebar-scroll>
    <div role="listitem" data-sidebar-project-kind="local" data-sidebar-project-container-id="project:p1">
      <div data-app-action-sidebar-project-row data-app-action-sidebar-project-id="p1" data-app-action-sidebar-project-label="Atlas">
        <span data-sidebar-project-drop-zone="project-icon" data-sidebar-project-kind="local" data-sidebar-project-container-id="project:p1"></span>
      </div>
      <div data-app-action-sidebar-project-list-id="p1">${sidebarRow(ids[0], true)}${sidebarRow(ids[1])}</div>
    </div>
    ${sidebarRow(ids[2])}
    <div class="sidebar-item" id="unrecognized"><span data-thread-title>未知会话</span></div>
  </aside>
  <div data-app-shell-main-titlebar><div data-app-shell-page-header></div></div>
  <div data-codex-composer-root data-composer-placement="thread">
    <div data-above-composer-conversation-id="${ids[0]}"></div><div contenteditable="true">草稿</div>
  </div>
  <textarea id="other-input">其他面板</textarea>`;
  const dom = new JSDOM(html, { url:'app://-/index.html', runScripts:'outside-only' });
  const { window } = dom, doc = window.document;
  const db = openTags(':memory:');
  t.after(() => { window.__cst?.stop(); db.close(); window.close(); });
  const shared = {revision:0}, state = {session:'main',revision:-1};
  const client = { async send(method, params) {
    if (method === 'Page.getFrameTree') return { frameTree:{frame:{id:'main',url:window.location.href}} };
    if (method === 'Page.createIsolatedWorld') return {executionContextId:1};
    assert.equal(method,'Runtime.evaluate');
    return {result:{value:window.eval(params.expression)}};
  } };
  const tick = () => syncWindow(client, state, db, shared);
  const q = selector => doc.querySelector(selector);
  // Both filters now share one strip: open a chip menu and pick an entry.
  const choose = (facet, label) => {
    q(`[data-cstf-facet=${facet}] .cstf-chip`).click();
    const item = [...doc.querySelectorAll('[data-cst-filter-menu] .cstf-item')].find(node => node.textContent === label);
    assert.ok(item, '菜单缺少选项：' + label);
    item.click();
  };
  await tick();

  q('[data-csti-project-edit]').click();
  let dialog = q('[data-csti-dialog]');
  dialog.querySelector('[aria-label="紫色"]').click();
  dialog.querySelector('input[type=text]').value = '🛰';
  dialog.querySelector('form').requestSubmit();
  await tick();
  assert.equal(db.identities().projects[0].icon, '🛰');
  const [first, second, ungrouped] = doc.querySelectorAll('[data-app-action-sidebar-thread-row]');
  const composer = q('[data-codex-composer-root]');
  assert.equal(color(first), '#9333ea');
  assert.equal(color(second), '#9333ea');
  assert.equal(color(ungrouped), '');
  assert.match(q('[data-csti-badge]').textContent, /🛰.*Atlas/);
  assert.equal(color(composer), '#9333ea');

  first.querySelector('[data-cst-edit]').click();
  const tagForm = q('[data-cst-editor] form');
  tagForm.querySelector('input[placeholder="输入标签名称"]').value = '待验收';
  tagForm.querySelector('[data-csti-session-edit]').click();
  dialog = q('[data-csti-dialog]');
  dialog.querySelector('[aria-label="红色"]').click();
  dialog.querySelector('form').requestSubmit();
  await tick();
  assert.equal(db.identities().sessions[0].id, ids[0]);
  assert.equal(color(first), '#dc2626');
  assert.equal(color(composer), '#dc2626');
  assert.equal(color(second), '#9333ea');
  tagForm.requestSubmit();
  await tick();
  assert.equal(db.rows()[0].tag, '待验收');

  choose('tag', '待验收');
  choose('color', '紫色');
  assert.equal(first.hasAttribute('data-csti-filtered'), true);
  assert.equal(second.hasAttribute('data-cst-hidden'), true);
  assert.equal(q('#unrecognized').hasAttribute('data-csti-filtered'), false);
  // One strip, both chips, and a combined count of what survives.
  assert.equal(doc.querySelectorAll('[data-cst-filter-bar]').length, 1);
  assert.deepEqual([...doc.querySelectorAll('[data-cstf-facet]')].map(node => node.dataset.cstfFacet), ['tag','color']);
  assert.match(q('[data-cst-filter-bar] .cstf-summary').textContent, /^显示 0 \/ \d+$/);
  choose('color', '红色');
  assert.equal(first.hasAttribute('data-csti-filtered'), false);
  assert.match(q('[data-cst-filter-bar] .cstf-summary').textContent, /^显示 1 \/ \d+$/);
  q('[data-cstf-facet=color] .cstf-clear').click();
  q('[data-cstf-facet=tag] .cstf-clear').click();
  assert.equal(q('[data-cst-filter-bar] .cstf-summary').textContent, '');
  assert.equal(q('[data-cst-hidden]'), null);
  assert.equal(q('[data-csti-filtered]'), null);

  first.setAttribute('data-app-action-sidebar-thread-active', 'false');
  ungrouped.setAttribute('data-app-action-sidebar-thread-active', 'true');
  q('[data-above-composer-conversation-id]').setAttribute('data-above-composer-conversation-id', ids[2]);
  await flush();
  assert.equal(q('[data-csti-badge]'), null);
  assert.equal(color(composer), '');
  assert.equal(q('#other-input').hasAttribute('data-csti-composer'), false);
  assert.equal(q('[contenteditable]').textContent, '草稿');

  window.__cst.stop();
  await tick();
  assert.equal(color(first), '#dc2626');
  assert.equal(color(second), '#9333ea');
  assert.equal(color(ungrouped), '');
});

async function verifyChatProject(t, linked) {
  const projectId = 'g-p-test';
  const dom = new JSDOM(`<aside data-app-action-sidebar-scroll><div data-sidebar-project-container-id="project:${linked ? 'local-folder' : projectId}">
    <div data-app-action-sidebar-project-row data-app-action-sidebar-project-id="${projectId}" data-app-action-sidebar-project-label="示例"></div>
    ${ids.slice(0,2).map(() => '<div role="listitem" tabindex="-1"><div class="sidebar-item"><span data-thread-title>同名</span></div></div>').join('')}
    </div></aside>`, {url:'app://-/index.html', runScripts:'outside-only'});
  const w = dom.window, doc = w.document, db = openTags(':memory:');
  t.after(() => { w.__cst?.stop(); db.close(); w.close(); });
  const rows = [...doc.querySelectorAll('[role=listitem]')];
  function mount(row,id) {
    const children = {};
    const props = {children, role:'listitem',tabIndex:-1};
    const target = {kind:'server',conversation:{id}};
    const root = {tag:3,return:null,stateNode:{}};
    root.stateNode.current = root;
    const key = 'chatgpt:conversation:' + id;
    const parent = linked
      ? {tag:0,memoizedProps:{children,item:{kind:'chatgpt',key,target}},return:root}
      : root;
    const component = {tag:0,memoizedProps:{children,item:linked ? key : target},return:parent};
    row.__reactProps$fixture = props;
    row.__reactFiber$fixture = {tag:5,stateNode:row,memoizedProps:props,return:component,alternate:null};
  }
  rows.forEach((row,i) => mount(row,ids[i]));
  const windowState = {session:'project',revision:-1}, shared = {revision:0};
  const tick = () => syncWindow({async send(method, params) {
    if (method === 'Page.getFrameTree') return {frameTree:{frame:{id:'main', url:doc.URL}}};
    if (method === 'Page.createIsolatedWorld') return {executionContextId:3};
    return {result:{value:w.eval(params.expression)}};
  }},windowState,db,shared);
  db.apply({type:'projectIdentity',key:JSON.stringify(['chatgpt',projectId]),color:'#0d9488',icon:'笑'});
  await tick();
  assert.deepEqual(rows.map(r=>r.querySelector('[data-cst-edit]')?.textContent),['+','+']);
  const inner = rows.map(r=>r.querySelector('.sidebar-item'));
  assert.deepEqual(inner.map(color),['#0d9488','#0d9488']);
  assert.equal(w.__cst.coverage().mounted,2);
  assert.equal(w.__cst.coverage().total,2);
  inner[0].querySelector('button').click();
  let form = doc.querySelector('[data-cst-editor] form');
  form.querySelector('[placeholder="输入标签名称"]').value = '甲';
  form.querySelector('[data-csti-session-edit]').click();
  const appearance = doc.querySelector('[data-csti-dialog]');
  appearance.querySelector('[aria-label="红色"]').click();
  appearance.querySelector('form').requestSubmit();
  await tick();
  assert.deepEqual(inner.map(color),['#dc2626','#0d9488']);
  form.requestSubmit(); await tick();
  assert.deepEqual(db.rows().map(r=>[r.host,r.id,r.tag]),[['@chatgpt','chatgpt:'+ids[0],'甲']]);
  assert.equal(inner[1].querySelector('button').textContent,'+');
  inner[1].querySelector('button').click();
  form = doc.querySelector('[data-cst-editor] form');
  form.querySelector('[placeholder="输入标签名称"]').value = '不应保存';
  mount(rows[1],ids[2]); // React can reuse the row with identical visible text.
  form.requestSubmit(); await tick();
  assert.equal(db.rows().length,1);
}

test('ordinary ChatGPT project rows can inherit, override and save separately', t => verifyChatProject(t,false));
test('directory-linked ChatGPT project rows can inherit, override and save separately', t => verifyChatProject(t,true));
