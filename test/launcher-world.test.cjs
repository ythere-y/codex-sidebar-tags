const { test } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { syncWindow, supportedNode } = require('../desktop/launch.cjs');
const { openTags } = require('../desktop/storage.cjs');

const id = '00000000-0000-4000-8000-0000000000a1';

function fixture(t) {
  const html = `<aside data-app-action-sidebar-scroll><div data-app-action-sidebar-thread-row
    data-app-action-sidebar-thread-kind="local" data-app-action-sidebar-thread-id="local:${id}"
    data-app-action-sidebar-thread-host-id="local"><span data-thread-title>调研</span></div></aside>`;
  const dom = new JSDOM(html, { url:'app://-/index.html', runScripts:'outside-only' });
  const w = dom.window;
  const db = openTags(':memory:');
  t.after(() => { w.__cst?.stop(); db.close(); w.close(); });
  // The host allocates a new world on every createIsolatedWorld call, and
  // discards it on navigation. Evaluating against a discarded world fails.
  const host = { worlds:0, liveWorld:null, interrupt:null };
  const client = { async send(method, params) {
    if (method === 'Page.getFrameTree') return { frameTree:{ frame:{ id:'main', url:w.location.href } } };
    if (method === 'Page.createIsolatedWorld') {
      host.worlds++;
      host.liveWorld = host.worlds;
      return { executionContextId:host.liveWorld };
    }
    assert.equal(method, 'Runtime.evaluate');
    if (host.interrupt) { const message = host.interrupt; host.interrupt = null; throw Error(message); }
    if (params.contextId !== undefined && params.contextId !== host.liveWorld) {
      throw Error('Cannot find context with specified id ' + params.contextId);
    }
    return { result:{ value:w.eval(params.expression) } };
  } };
  const state = { session:'main', revision:-1, world:null };
  return { w, db, host, state, tick: () => syncWindow(client, state, db, { revision:0 }) };
}

test('the isolated world is reused across ticks and only rebuilt once the host discards it', async t => {
  const { w, host, tick } = fixture(t);
  await tick();
  assert.equal(host.worlds, 1);
  assert.equal(w.document.querySelectorAll('[data-cst-edit]').length, 1);
  await tick(); await tick();
  assert.equal(host.worlds, 1, '每个周期都重建隔离世界会反复注入脚本');
  assert.equal(w.document.querySelectorAll('[data-cst-edit]').length, 1);

  // A reload takes the world and the renderer with it.
  w.__cst.stop();
  host.liveWorld = null;
  await tick();
  assert.equal(host.worlds, 2);
  assert.ok(w.__cst, '世界重建后应重新安装侧栏增强');
  assert.equal(w.document.querySelectorAll('[data-cst-edit]').length, 1);
  await tick();
  assert.equal(host.worlds, 2);
});

test('the window recovers from every wording the host uses for a discarded world', async t => {
  for (const message of ['Cannot find context with specified id 1', 'Execution context was destroyed.',
    'Inspected target navigated or closed']) {
    await t.test(message, async inner => {
      const { host, tick, w } = fixture(inner);
      await tick();
      w.__cst.stop();
      host.liveWorld = null;
      host.interrupt = message;
      await tick();
      assert.equal(host.worlds, 2);
      assert.ok(w.__cst, '重建世界后应重新安装：' + message);
    });
  }
});

test('a transient evaluate failure is reported without discarding the world', async t => {
  const { host, tick } = fixture(t);
  await tick();
  host.interrupt = '桌面连接超时';
  await assert.rejects(tick(), /桌面连接超时/);
  assert.equal(host.worlds, 1);
  await tick();
  assert.equal(host.worlds, 1);
});

test('a thrown page exception names the failing script instead of a bare message', async t => {
  const dom = new JSDOM('<aside data-app-action-sidebar-scroll></aside>', { url:'app://-/index.html' });
  const db = openTags(':memory:');
  t.after(() => { db.close(); dom.window.close(); });
  const client = { async send(method) {
    if (method === 'Page.getFrameTree') return { frameTree:{ frame:{ id:'main', url:'app://-/index.html' } } };
    if (method === 'Page.createIsolatedWorld') return { executionContextId:7 };
    return { exceptionDetails:{ text:'Uncaught', exception:{ description:'TypeError: host changed\n    at <anonymous>' } }, result:{} };
  } };
  await assert.rejects(syncWindow(client, { session:'s', revision:-1, world:null }, db, { revision:0 }),
    /TypeError: host changed/);
});

test('the launcher requires the Node version its SQLite support needs', () => {
  assert.equal(supportedNode('22.12.0'), false);
  assert.equal(supportedNode('20.19.4'), false);
  assert.equal(supportedNode('22.13.0'), true);
  assert.equal(supportedNode('24.3.0'), true);
});
