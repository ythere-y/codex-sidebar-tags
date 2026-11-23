const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { openTags } = require('../desktop/storage.cjs');
const { syncWindow } = require('../desktop/launch.cjs');

const ids = Array.from({ length: 4 }, (_, i) => '00000000-0000-4000-8000-00000000000' + (i + 1));
const chatTitle = '阅读笔记整理';
const sectionId = 'custom:test';
const flush = () => new Promise(resolve => setTimeout(resolve, 0));

function codexRow(title, i) {
  return `<div role="listitem"><div class="sidebar-item" data-app-action-sidebar-thread-row
    data-app-action-sidebar-thread-kind="local" data-app-action-sidebar-thread-host-id="local"
    data-app-action-sidebar-thread-id="local:${ids[i]}"><span data-thread-title>${title}</span></div></div>`;
}

function mountChat(doc, id) {
  const row = doc.createElement('div');
  row.setAttribute('role', 'listitem');
  row.tabIndex = -1;
  row.innerHTML = '<div role="group"><div class="sidebar-item" role="button"><div data-thread-title-trigger><span data-thread-title></span></div></div></div>';
  row.querySelector('[data-thread-title]').textContent = chatTitle;
  // In 26.1029.61003 a unified custom section's memoized list cell receives
  // the same item string as its sortable wrapper, unlike directory-linked projects.
  const item = 'chatgpt:conversation:' + id;
  const conversation = { id, title: chatTitle };
  const route = '/c/' + id;
  const children = { props: { conversation, route, variant: 'sidebar' } };
  const root = { tag: 3, stateNode: {} };
  root.stateNode.current = root;
  const listItemWrapper = function SortableRow() {};
  const cell = { tag: 15, return: root, memoizedProps: {
    item, itemWrapper: listItemWrapper, rowVersion: [null, 'server', id, route, conversation],
    renderContent: () => children
  }};
  const wrapper = { tag: 0, type: listItemWrapper, return: cell, memoizedProps: { item, children } };
  const props = { children, role: 'listitem', tabIndex: -1 };
  row.__reactProps$fixture = props;
  row.__reactFiber$fixture = { tag: 5, stateNode: row, return: wrapper, memoizedProps: props };
  doc.querySelector('[role=list]').append(row);
  return row;
}

test('all four mixed custom-section conversations have usable entries, including after remount and restart', async t => {
  const titles = ['检查本地构建脚本', '整理接口变更说明', 'Review sidebar keyboard shortcuts'];
  const dom = new JSDOM(`<aside data-app-action-sidebar-scroll><div data-sidebar-project-container-id="${sectionId}">
    <button aria-expanded="true">验证</button><div role="list">${titles.map(codexRow).join('')}</div>
    </div></aside>`, { url: 'app://-/index.html', runScripts: 'outside-only' });
  const w = dom.window, doc = w.document;
  const db = openTags(':memory:');
  t.after(() => { w.__cst?.stop(); db.close(); w.close(); });
  const state = { session: 'main', revision: -1 }, shared = { revision: 0 };
  const client = { async send(method, params) {
    if (method === 'Page.getFrameTree') return { frameTree: { frame: { id: 'main', url: doc.URL } } };
    if (method === 'Page.createIsolatedWorld') return { executionContextId: 9 };
    assert.equal(method, 'Runtime.evaluate');
    return { result: { value: w.eval(params.expression) } };
  }};
  const tick = () => syncWindow(client, state, db, shared);
  // A local Codex task and a ChatGPT conversation can contain the same UUID.
  const chatId = ids[0];
  let chat = mountChat(doc, chatId);
  await tick();
  const buttons = () => [...doc.querySelectorAll('[role=list] > [role=listitem]')].map(r => {
    const controls = r.querySelectorAll('[data-cst-edit]');
    assert.equal(controls.length, 1, r.querySelector('[data-thread-title]').textContent);
    return controls[0].textContent;
  });
  assert.deepEqual(buttons(), ['+', '+', '+', '+']);
  const { mounted, identified, total, gaps } = w.__cst.coverage();
  assert.deepEqual([mounted, identified, total, gaps], [4, 4, 4, 0]);
  chat.querySelector('[data-cst-edit]').click();
  const form = doc.querySelector('[data-cst-editor] form');
  form.querySelector('[placeholder="输入标签名称"]').value = '待验证';
  form.querySelector('[data-csti-session-edit]').click();
  const colors = doc.querySelector('[data-csti-dialog]');
  colors.querySelector('[aria-label="红色"]').click();
  colors.querySelector('form').requestSubmit();
  await tick();
  form.requestSubmit();
  await tick();
  assert.deepEqual(db.rows().map(r => [r.host, r.id, r.tag]), [['@chatgpt', 'chatgpt:' + chatId, '待验证']]);
  assert.deepEqual(db.identities().sessions.map(s => [s.host, s.id, s.color]), [['@chatgpt', 'chatgpt:' + chatId, '#dc2626']]);
  assert.deepEqual(buttons(), ['+', '+', '+', '待验证']);

  chat.remove();
  await flush();
  const newChat = mountChat(doc, ids[3]);
  await flush();
  await tick();
  assert.deepEqual(buttons(), ['+', '+', '+', '+'], 'a newly mounted same-title conversation must not pick up the old tag');
  newChat.remove();
  chat = mountChat(doc, chatId);
  // Fresh injector with storage retained, as when the launcher restarts.
  w.__cst.stop();
  await tick();
  assert.deepEqual(buttons(), ['+', '+', '+', '待验证']);
  assert.equal(chat.querySelector('[data-csti-row]').style.getPropertyValue('--csti-color'), '#dc2626');
  assert.equal(doc.querySelector('[data-app-action-sidebar-thread-row]').hasAttribute('data-csti-row'), false);
  assert.equal(doc.querySelector('[aria-expanded=true]').querySelector('[data-cst-edit]'), null);
});
