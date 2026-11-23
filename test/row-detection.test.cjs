const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { JSDOM } = require('jsdom');

const id = '00000000-0000-4000-8000-000000000001';
const other = '00000000-0000-4000-8000-000000000002';
const marker = 'data-cst-project-chat-id';
const flush = () => new Promise(resolve => setTimeout(resolve, 0));

function fixture(t, sidebar) {
  const dom = new JSDOM('<aside data-app-action-sidebar-scroll>' + sidebar + '</aside><div data-app-shell-main-titlebar></div>',
    { runScripts:'outside-only', url:'app://-/index.html' });
  const w = dom.window;
  let view;
  w.eval(readFileSync(join(__dirname, '../desktop/identity-host.js'), 'utf8'));
  w.CodexIdentityUI = { create: () => ({ render(scan) { view = scan; }, update(_,scan) { view = scan; }, addSessionSettings() {}, stop() {} }) };
  require('./install-renderer.cjs')(w)();
  t.after(() => { w.__cst.stop(); w.close(); });
  return { w, doc:w.document, view:() => view };
}

function row(content, attributes = '') {
  return '<div role="listitem" ' + attributes + '><div role="group"><div class="sidebar-item">' + content + '</div></div></div>';
}
const title = '<span data-thread-title>同名</span>';
const link = (path,active='') => '<a data-interactive-row-link href="' + path + '" ' + active + '>' + title + '</a>';

test('scoped project bridge restores UUID-bound chat controls and invalidates edits on a recycled row', async t => {
  const { doc, w, view } = fixture(t, '<div data-sidebar-project-container-id="project:g-p-17">' + row(title) + '</div>' +
    row(title));
  const listItem = doc.querySelector('[role=listitem]');
  listItem.setAttribute(marker,id);
  await flush();
  const button = listItem.querySelector('[data-cst-edit]');
  assert.ok(button);
  assert.equal(doc.querySelectorAll('[data-cst-edit]').length,2);
  assert.equal(view().rows[0].target.id, 'chatgpt:' + id);
  w.__cst.update([{ host:'@chatgpt', id:'chatgpt:' + id, tag:'资料' }]);
  assert.equal(button.textContent, '资料');
  button.click();
  const form = doc.querySelector('dialog form');
  assert.ok(form);
  form.querySelector('input[type=text]').value = '只属于旧任务';
  // The React item changes while the visible title and DOM attributes still
  // appear identical. The synchronous check on submit must refuse the edit.
  listItem.addEventListener('cst-verify-project-row', e => {
    assert.equal(e.composed, false);
    if (listItem.getAttribute(marker) !== other) listItem.setAttribute(marker,other);
  });
  form.requestSubmit();
  assert.equal(w.__cst.poll(),null);
  await flush();
  assert.equal(doc.querySelector('dialog'),null);
  assert.equal(button.textContent,'+');
  listItem.innerHTML = '<div role="listitem"><div class="sidebar-item">' + title + '</div></div>';
  await flush();
  assert.equal(doc.querySelectorAll('[data-cst-edit]').length,2);
  assert.equal(view().rows.length,0);
});

test('conflicting project bridge, native conversation wrapper or route cannot exchange session identities', t => {
  const bridge = marker + '="' + id + '"';
  const { doc, view } = fixture(t, '<div data-sidebar-project-container-id="project:g-p-17">' +
    row(link('/c/' + other),bridge) +
    row(title, bridge + ' data-sidebar-chatgpt-conversation-key="chatgpt:conversation:' + other + '"') +
    row(link('/local/' + id),bridge) +
    '<div role="listitem" ' + bridge + '><div data-app-action-sidebar-thread-row data-app-action-sidebar-thread-id="local:' +
    other + '" data-app-action-sidebar-thread-kind="local" data-app-action-sidebar-thread-host-id="local">' + title + '</div></div></div>');
  assert.equal(doc.querySelectorAll('[data-cst-edit]').length,4);
  assert.equal(view().rows.length,1);
  assert.equal(view().rows[0].target.host,'local');
  assert.equal(view().rows[0].target.id,other);
});

test('local and remote title routes retain distinct hosts and drive the current header', async t => {
  const { doc, view } = fixture(t, row(link('/local/' + id, 'aria-current="page"')) +
    row(link('/local/' + id + '?hostId=ssh%3Aworker')) + row(link('/remote/task_27')) +
    row(link('https://external.example/local/' + id)) + row(link('/local/' + id + '?hostId=')));
  const current = view();
  assert.deepEqual(Array.from(current.rows, entry => [entry.target.host,entry.target.id]), [
    ['local',id],['ssh:worker',id],['@codex-cloud','remote:task_27']
  ]);
  assert.equal(current.active.target.host, 'local');
  assert.equal(current.active.header, doc.querySelector('[data-app-shell-main-titlebar]'));
  const links = doc.querySelectorAll('a');
  links[0].removeAttribute('aria-current');
  links[2].setAttribute('aria-current','page');
  await flush();
  assert.equal(view().active.target.id,'remote:task_27');
});
