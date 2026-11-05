const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const source = fs.readFileSync(path.join(__dirname, '../probe/sidebar.js'), 'utf8');
const prefix = 'data-app-action-sidebar-thread-';
const first = '00000000-0000-4000-8000-000000000001';
const second = '00000000-0000-4000-8000-000000000002';

function setup(t) {
  const dom = new JSDOM('<main></main><section data-app-action-sidebar-project-list-id="project"></section>', { runScripts: 'outside-only' });
  t.after(() => {
    dom.window.codexSidebarTagProbe?.stop();
    dom.window.close();
  });
  const { window } = dom;
  const doc = window.document;
  function row(id, parent = 'main') {
    const el = doc.createElement('div');
    for (const [key, value] of Object.entries({ row: '', kind: 'local', id: 'local:' + id, 'host-id': 'localhost' })) {
      el.setAttribute(prefix + key, value);
    }
    el.innerHTML = '<span data-thread-title>同名任务</span>';
    doc.querySelector(parent).append(el);
    return el;
  }
  const a = row(first);
  const b = row(second, 'section');
  window.eval(source);
  return { a, b, row, window, doc, probe: window.codexSidebarTagProbe, flush: () => new Promise(resolve => setTimeout(resolve, 0)) };
}
const badge = el => el.querySelector('[data-cst-probe-badge]')?.textContent;

test('duplicate titles, rename, reorder and remount retain independent labels', async t => {
  const { a, b, row, probe, flush } = setup(t);
  probe.mark(a.firstChild, first, '量化');
  probe.mark(b, second, '资料');
  a.firstChild.textContent = '已改名';
  b.parentElement.append(a);
  await flush();
  assert.equal(badge(a), '量化');
  assert.equal(badge(b), '资料');
  b.remove();
  const replacement = row(second);
  await flush();
  assert.equal(badge(replacement), '资料');
  assert.equal(probe.report().marked, 2);
});

test('reject mismatched reference IDs and skip unsupported rows on recycling', async t => {
  const { a, probe, flush } = setup(t);
  assert.throws(() => probe.mark(a, second, '错'));
  probe.mark(a, first, '测试');
  for (const [attr, value] of [['id','local:' + second], ['host-id','other'], ['kind','remote'], ['id','pending-worktree'], ['host-id',''], ['row',null]]) {
    if (value === null) a.removeAttribute(prefix + attr);
    else a.setAttribute(prefix + attr, value);
    await flush();
    assert.equal(badge(a), undefined);
    if (attr === 'id') a.setAttribute(prefix + attr, 'local:' + first);
    if (attr === 'host-id') a.setAttribute(prefix + attr, 'localhost');
    if (attr === 'kind') a.setAttribute(prefix + attr, 'local');
  }
});

test('repeated marking, script rerun and stop release decorations and callbacks', async t => {
  const { a, window, probe, flush } = setup(t);
  probe.mark(a, first, '<b>标签</b>');
  probe.mark(a, first, '<b>标签</b>');
  assert.equal(a.querySelectorAll('[data-cst-probe-badge]').length, 1);
  assert.equal(badge(a), '<b>标签</b>');
  assert.equal(a.querySelector('b'), null);
  window.eval(source);
  assert.equal(badge(a), undefined);
  window.codexSidebarTagProbe.mark(a, first, '新');
  window.codexSidebarTagProbe.stop();
  a.firstChild.textContent = '再次改名';
  await flush();
  assert.equal(badge(a), undefined);
  assert.equal(window.codexSidebarTagProbe, undefined);
});

test('a virtual row reused for 300 other tasks drops and restores its badge', async t => {
  const { a, probe, flush } = setup(t);
  probe.mark(a, first, '原任务');
  for (let i = 3; i < 303; i++) {
    a.setAttribute(prefix + 'id', 'local:00000000-0000-4000-8000-' + String(i).padStart(12, '0'));
    await flush();
    assert.equal(badge(a), undefined);
  }
  a.setAttribute(prefix + 'id', 'local:' + first);
  await flush();
  assert.equal(badge(a), '原任务');
});

test('cloning a marked subtree for another ID never retains the previous tag', async t => {
  const { a, doc, probe, flush } = setup(t);
  probe.mark(a, first, '量化');
  const clone = a.cloneNode(true);
  clone.setAttribute(prefix + 'id', 'local:' + second);
  doc.querySelector('section').append(clone);
  await flush();
  assert.equal(badge(clone), undefined);
  assert.equal(badge(a), '量化');
  doc.querySelector('section').append(a.cloneNode(true));
  probe.stop(); // A pending mutation has not been delivered yet.
  assert.equal(doc.querySelector('[data-cst-probe-badge]'), null);
});
