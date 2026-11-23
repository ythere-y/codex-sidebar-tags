const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { JSDOM } = require('jsdom');

const id = '12345678-0000-4000-8000-000000000001';
function setup(t, html) {
  const dom = new JSDOM(html, { runScripts:'outside-only', url:'app://-/index.html' });
  t.after(() => dom.window.close());
  dom.window.eval(readFileSync(join(__dirname, '../desktop/sidebar-rows.js'), 'utf8'));
  return { doc:dom.window.document, rows:dom.window.CodexSidebarRows };
}

test('discovers the three native tasks and a fourth conversation without relying on a stable ID or wrapper class', t => {
  const {doc,rows} = setup(t, '<aside data-sidebar-navigation-root><section>' +
    '<button data-app-action-sidebar-section-toggle>验证</button>' +
    ['检查本地构建脚本','整理接口变更说明','Review sidebar keyboard shortcuts'].map(name =>
      '<div data-app-action-sidebar-thread-row><span data-thread-title>' + name + '</span></div>').join('') +
    '<div><span data-thread-title>阅读笔记整理</span></div></section></aside>');
  const found = rows.scan(doc);
  assert.equal(found.length,4);
  assert.equal(found[3].title.textContent,'阅读笔记整理');
  assert.equal(found[3].link,null);
  found.forEach(entry => assert.equal(rows.describe(entry.row)?.title,entry.title));
});

test('recognizes native title triggers, bare session routes, and native ID-only wrappers without labeling navigation or menu links', t => {
  const {doc,rows} = setup(t, '<aside data-app-shell-page-sidebar>' +
    '<div class="sidebar-item"><div data-thread-title-trigger><span>Title trigger only</span></div></div>' +
    '<li><a href="/g/g-project/c/' + id + '">Project chat</a></li>' +
    '<a href="/local/' + id + '?hostId=worker">Remote host</a>' +
    '<div data-sidebar-chatgpt-conversation-key="chatgpt:conversation:' + id + '"><span>Native key</span></div>' +
    '<div data-app-action-sidebar-thread-row>Native task</div>' +
    '<div role="listitem"><a href="/settings">Settings</a></div>' +
    '<div data-sidebar-destination="tasks"><a href="/remote/task_1">Navigation</a></div>' +
    '<div data-app-action-sidebar-project-row><span data-thread-title>Folder</span></div>' +
    '<div role="menu"><a href="/remote/task_2">Menu</a></div>' +
    '<a href="https://external.example/c/' + id + '">External</a>' +
    '<a href="/local/' + id + '" aria-hidden="true">Environment</a></aside>' +
    '<main><span data-thread-title>Transcript</span><a href="/local/' + id + '">Inline reference</a></main>');
  const found = rows.scan(doc);
  assert.deepEqual(Array.from(found, ({title}) => title.textContent),[
    'Title trigger only','Project chat','Remote host','Native key','Native task'
  ]);
  assert.equal(found[1].link.getAttribute('href'),'/g/g-project/c/' + id);
  assert.equal(found[2].row,found[2].link);
  found.forEach(entry => assert.equal(rows.describe(entry.row)?.title,entry.title));
});

test('nested drag wrappers and metadata links count as one row, with the title link retained even when hydrating', t => {
  const {doc,rows} = setup(t, '<aside data-app-action-sidebar-scroll><section role="listitem" data-sidebar-project-container-id="project:one">' +
    '<div role="listitem" data-sidebar-chatgpt-conversation-key="k"><div class="sidebar-item">' +
    '<div data-thread-title-trigger><a data-interactive-row-link><span data-thread-title>Hydrating</span></a></div>' +
    '<a aria-hidden="true" href="/remote/metadata">Environment</a></div></div></section></aside>');
  const found = rows.scan(doc);
  assert.equal(found.length,1);
  assert.equal(found[0].link.hasAttribute('href'),false);
  assert.equal(found[0].row.className,'sidebar-item');
  const clone = found[0].row.cloneNode(true);
  found[0].row.parentElement.after(clone);
  assert.equal(rows.scan(doc).length,2);
});

test('section heading metadata on the native container preserves discovery; a mounted plus does not change ownership', t => {
  const {doc,rows} = setup(t, '<aside data-app-action-sidebar-scroll><section data-app-action-sidebar-section data-app-action-sidebar-section-heading="验证">' +
    '<div><span data-thread-title>A</span></div></section></aside>' +
    '<div data-app-action-sidebar-thread-row><span data-thread-title>B</span></div>');
  const found = rows.scan(doc);
  assert.equal(found.length,2);
  const button = doc.createElement('button');
  button.dataset.cstEdit = '';
  found[0].title.before(button);
  assert.equal(rows.describe(found[0].row)?.title,found[0].title);
  assert.equal(rows.scan(doc)[0].row,found[0].row);
});

test('coverage audits native witnesses independently, counting nested evidence once and missing siblings separately', t => {
  const {doc,rows} = setup(t, '<aside data-app-action-sidebar-scroll>' +
    '<div class="sidebar-item" data-sidebar-chatgpt-conversation-key="k"><div data-thread-title-trigger>' +
    '<a href="/c/' + id + '"><span data-thread-title>A</span></a></div></div>' +
    '<div class="sidebar-item"><span data-thread-title>B</span></div>' +
    '<div data-app-action-sidebar-project-row><span data-thread-title>Folder</span></div></aside>');
  const found = rows.scan(doc);
  assert.equal(rows.unmatchedCount(doc,found),0);
  assert.equal(rows.unmatchedCount(doc,found.slice(0,1)),1);
  assert.equal(rows.unmatchedCount(doc,[]),2);
  const extra = doc.createElement('div');
  extra.setAttribute('data-app-action-sidebar-thread-id','local:' + id);
  doc.querySelector('aside').append(extra);
  assert.equal(rows.unmatchedCount(doc,found),1);
});

test('custom sections can mix marked tasks with plain conversation controls, while other sidebar navigation stays clean', t => {
  const {doc,rows} = setup(t, '<aside data-app-action-sidebar-scroll>' +
    '<section data-app-action-sidebar-section-heading="验证"><div role="list">' +
    '<div role="listitem"><span data-thread-title>A</span></div>' +
    '<div role="listitem"><div class="sidebar-item" data-sidebar-cycle-item>B</div></div>' +
    '<div role="listitem"><a class="sidebar-item" href="/settings">Settings</a></div>' +
    '</div></section><section data-app-action-sidebar-section-heading="Agents"><div role="listitem">' +
    '<div data-sidebar-cycle-item>Agent</div></div></section>' +
    '<div data-app-action-sidebar-thread-id="local:test">Live ID</div></aside>' +
    '<main><div data-app-action-sidebar-thread-id="local:invalid">Transcript copy</div></main>');
  const found = rows.scan(doc);
  assert.deepEqual(Array.from(found,({title}) => title.textContent),['A','B','Live ID']);
  assert.equal(rows.unmatchedCount(doc,found),0);
  assert.equal(rows.unmatchedCount(doc,[]),2);
});
