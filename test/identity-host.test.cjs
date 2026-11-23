const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { JSDOM } = require('jsdom');

const source = readFileSync(join(__dirname, '../desktop/identity-host.js'), 'utf8');
const uuid = '00000000-0000-4000-8000-000000000001';
const other = '00000000-0000-4000-8000-000000000002';

function fixture(t, groups, rest = '', url = 'app://-/index.html') {
  const dom = new JSDOM('<aside data-app-action-sidebar-scroll>' + groups + '</aside>' + rest,
    { url, runScripts:'outside-only' });
  t.after(() => dom.window.close());
  dom.window.eval(source);
  const doc = dom.window.document;
  const scan = () => {
    const rows = Array.from(doc.querySelectorAll('[data-test-id]'), row => {
      const { testHost:host, testId:id } = row.dataset;
      return { row, target:{ host, id, key:JSON.stringify([host,id]) } };
    });
    return dom.window.CodexIdentityHost.scan(doc, rows);
  };
  return { doc, scan };
}

function task(id = uuid, host = 'local', active = false) {
  return '<div data-test-id="' + id + '" data-test-host="' + host + '" data-app-action-sidebar-thread-active="' +
    active + '"><span data-thread-title>Same title</span></div>';
}

function group(id, content, label = 'Same project') {
  return '<div role="listitem" data-sidebar-project-container-id="project:' + id + '" data-sidebar-project-kind="local">' +
    '<div data-app-action-sidebar-project-row data-app-action-sidebar-project-id="' + id +
    '" data-app-action-sidebar-project-label="' + label + '"><span data-sidebar-project-container-id="project:' + id +
    '" data-sidebar-project-kind="local" data-sidebar-project-drop-zone="project-icon"></span></div>' +
    '<div data-app-action-sidebar-project-list-id="' + id + '">' + content + '</div></div>';
}

test('project IDs, explicit lists and host-scoped thread copies determine inheritance', t => {
  const { doc, scan } = fixture(t, group('first', task()) + group('second', task(uuid,'remote-machine')) +
    '<div data-sidebar-project-container-id="pinned">' + task() + task(other) + '</div>');
  const [one, two, pinned, ungrouped] = doc.querySelectorAll('[data-test-id]');
  const current = scan();
  assert.equal(current.projects.length, 2);
  assert.equal(current.membership.get(one).id, current.membership.get(pinned).id);
  assert.notEqual(current.membership.get(one).id, current.membership.get(two).id);
  assert.equal(current.membership.has(ungrouped), false);
  // A move/recycled row can briefly report conflicting owners. Don't choose.
  two.dataset.testHost = 'local';
  assert.equal(scan().membership.size, 0);
  two.remove();
  doc.querySelector('[data-app-action-sidebar-project-list-id]').remove();
  assert.equal(scan().membership.size, 0);
});

test('mixed ChatGPT project uses the gizmo row ID even when its outer drop target is a linked local folder', t => {
  const chat = '<div data-test-id="chatgpt:' + uuid + '" data-test-host="@chatgpt"><a aria-current="page" ' +
    'data-interactive-row-link href="/g/g-p-123/c/' + uuid + '"><span data-thread-title>Chat</span></a></div>';
  const linked = '<div data-sidebar-project-container-id="project:linked-local" data-sidebar-project-kind="local">' +
    '<div data-app-action-sidebar-project-row data-app-action-sidebar-project-id="g-p-123" data-app-action-sidebar-project-label="CRM">' +
    '<span data-sidebar-project-container-id="project:g-p-123"></span></div>' + task() + '</div>';
  const { doc, scan } = fixture(t, linked + chat, '<div data-app-shell-main-titlebar></div><form data-chatgpt-composer>' +
    '<div data-above-composer-conversation-id="chatgpt:' + uuid + '"></div></form>');
  const state = scan();
  assert.equal(state.projects[0].id, JSON.stringify(['chatgpt','g-p-123']));
  assert.equal(state.membership.size, 2);
  assert.equal(state.active.project.name,'CRM');
  assert.equal(state.active.composer,doc.querySelector('form'));
  doc.querySelector('[data-above-composer-conversation-id]').setAttribute('data-above-composer-conversation-id','chatgpt:new');
  assert.equal(scan().active,null);
});

test('paint only the active thread and its matching primary composer, including transitions', t => {
  const { doc, scan } = fixture(t, group('first', task(uuid,'local',true) + task(other)),
    '<div data-app-shell-main-titlebar><div data-app-shell-page-header></div></div>' +
    '<div data-codex-composer-root><div data-above-composer-conversation-id="' + uuid + '"></div></div>' +
    '<dialog><div data-codex-composer-root></div></dialog>');
  const [a,b] = doc.querySelectorAll('[data-test-id]');
  b.setAttribute('data-app-action-sidebar-thread-selected','true');
  assert.equal(scan().active.target.id,uuid);
  assert.equal(scan().active.header,doc.querySelector('[data-app-shell-page-header]'));
  b.setAttribute('data-app-action-sidebar-thread-active','true');
  assert.equal(scan().active,null);
  a.setAttribute('data-app-action-sidebar-thread-active','false');
  assert.equal(scan().active,null);
  doc.querySelector('[data-above-composer-conversation-id]').setAttribute('data-above-composer-conversation-id',other);
  assert.equal(scan().active.target.id,other);
  doc.querySelector('dialog').replaceWith(...doc.querySelector('dialog').children);
  assert.equal(scan().active,null);
});

test('explicit active routes survive unloaded rows but never invent a local host or accept stale rows', t => {
  const { scan } = fixture(t, group('one', task(uuid,'local',true)), '', 'app://-/local/' + other + '?hostId=remote');
  assert.equal(scan().active,null);
  const chat = '<div data-sidebar-project-container-id="project:g-p-17"><div data-app-action-sidebar-project-row ' +
    'data-app-action-sidebar-project-id="g-p-17" data-app-action-sidebar-project-label="Cloud"></div></div>';
  const collapsed = fixture(t,chat,'','app://-/g/g-p-17/c/' + other).scan().active;
  assert.equal(collapsed.target.host,'@chatgpt');
  assert.equal(collapsed.project.name,'Cloud');
  const unknown = fixture(t,'','','app://-/local/' + other);
  assert.equal(unknown.scan().active,null);
});

test('folding the active project retains its identity only while the same composer or route proves continuity', t => {
  const { doc, scan } = fixture(t, group('one',task(uuid,'local',true)),
    '<div data-codex-composer-root><div data-above-composer-conversation-id="' + uuid + '"></div></div>');
  const header = doc.querySelector('[data-app-action-sidebar-project-row]');
  assert.equal(scan().active.project.name, 'Same project');
  header.setAttribute('data-app-action-sidebar-project-collapsed','true');
  doc.querySelector('[data-app-action-sidebar-project-list-id]').remove();
  assert.equal(scan().active.project.name, 'Same project');
  header.setAttribute('data-app-action-sidebar-project-label','Renamed while closed');
  assert.equal(scan().active.project.name, 'Renamed while closed');
  doc.querySelector('[data-above-composer-conversation-id]').setAttribute('data-above-composer-conversation-id',other);
  assert.equal(scan().active,null);
  doc.querySelector('[data-above-composer-conversation-id]').setAttribute('data-above-composer-conversation-id',uuid);
  assert.equal(scan().active,null);
});
