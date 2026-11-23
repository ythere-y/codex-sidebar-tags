const { test } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');

test('identity editor and tag editor share durable acknowledgements without mixing writes', async t => {
  const dom = new JSDOM('<aside data-app-action-sidebar-scroll><div data-app-action-sidebar-thread-row data-app-action-sidebar-thread-kind="local" data-app-action-sidebar-thread-id="local:00000000-0000-4000-8000-000000000001" data-app-action-sidebar-thread-host-id="localhost"><span data-thread-title>测试</span></div></aside>', {runScripts:'outside-only'});
  const w = dom.window;
  t.after(() => { w.__cst?.stop(); w.close(); });
  let ui, snapshot, sessionTarget, stopped = false;
  w.CodexIdentityHost = { scan(doc, rows) { return { projects:[], membership:new Map(), active:null }; } };
  w.CodexIdentityUI = { create(callbacks) {
    ui = callbacks;
    return {
      addSessionSettings(form, target) { sessionTarget = target; },
      update(value) { snapshot = value; }, render() {}, stop() { stopped = true; }
    };
  } };
  require('./install-renderer.cjs')(w)();
  const api = w.__cst;
  const target = ui.scan().rows[0].target;
  w.document.querySelector('[data-cst-edit]').click();
  assert.equal(sessionTarget.key, target.key);
  const change = {type:'sessionColor',host:target.host,id:target.id,color:'#336699'};
  const firstSave = ui.save(change);
  const token = api.poll().token;
  api.fail(token);
  await assert.rejects(firstSave);
  assert.equal(api.poll(), null);
  const retry = ui.save(change);
  const next = api.poll().token;
  assert.notEqual(next, token);
  const state = {projects:[],sessions:[change]};
  api.update([], token, state);
  assert.equal(api.poll().token, next);
  api.update([], next, state);
  await retry;
  assert.equal(snapshot.sessions[0].color, change.color);
  assert.equal(api.poll(), null);
  assert.ok(w.document.querySelector('[data-cst-editor]'), 'keep unsaved tag choices when changing a session color');
  api.stop();
  assert.ok(stopped);
});
