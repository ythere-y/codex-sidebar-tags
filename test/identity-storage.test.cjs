const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { mkdtempSync, rmSync, chmodSync, statSync, symlinkSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');

const { openTags } = require('../desktop/storage.cjs');
const host = 'localhost';
const id = 'a0000000-abcd-4000-8000-000000000001';
const project = {type:'projectIdentity', key:'codex:/workspace/atlas', color:'#8248ce', icon:'👩🏽‍💻'};
const session = {type:'sessionColor', host, id, color:'#f59703'};

test('old tag database retains links while project identities and overrides survive restart', t => {
  const dir = mkdtempSync(join(tmpdir(), 'sidebar-identity-'));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  const file = join(dir, 'tags.sqlite');
  const legacy = new DatabaseSync(file);
  legacy.exec(`CREATE TABLE tags(name TEXT PRIMARY KEY NOT NULL);
    CREATE TABLE task_tags(host TEXT NOT NULL,task TEXT NOT NULL,tag TEXT NOT NULL REFERENCES tags(name),PRIMARY KEY(host,task,tag));
    INSERT INTO tags VALUES ('待验证')`);
  legacy.prepare('INSERT INTO task_tags VALUES (?,?,?)').run(host, id, '待验证');
  legacy.close();
  const first = openTags(file);
  try {
    first.apply(project);
    first.apply(session);
    first.apply({...session, host:'remote-machine', color:'#116633'});
    first.apply(project);
  } finally { first.close(); }
  const db = openTags(file);
  t.after(() => db.close());
  const restored = db.identities();
  assert.equal(restored.projects.length, 1);
  assert.deepEqual({...restored.projects[0]}, {key:project.key, color:project.color, icon:project.icon});
  assert.equal(restored.sessions.length, 2);
  assert.equal(restored.sessions.find(row => row.host === host && row.id === id).color, session.color);
  assert.equal(db.rows().find(row => row.host === host && row.id === id).tag, '待验证');
  db.apply({...session, color:null});
  db.apply({...project, color:null, icon:null});
  assert.equal(db.identities().projects.length, 0);
  assert.deepEqual(db.identities().sessions.map(row => row.host), ['remote-machine']);
});

test('rejects invalid edits without replacing saved colors or interpreting them as tag edits', t => {
  const db = openTags(':memory:');
  t.after(() => db.close());
  db.apply(project);
  db.apply({...session, color:'#12aBcD'});
  for (const change of [
    {...project, color:'red;display:none'}, {...project, color:undefined}, {...project, icon:'\u0000'},
    {...project, icon:'x'.repeat(100)}, {...project, key:'   '}, {...project, key:'a\u0000b'},
    {...session, id:'a title'}, {...session, host:''}, {...session, color:''},
    {type:'unknown', host, id, add:['错误'], remove:[]},
  ]) assert.throws(() => db.apply(change));
  assert.equal(db.identities().projects[0].color, project.color);
  assert.equal(db.identities().sessions[0].color.toLowerCase(), '#12abcd');
  assert.equal(db.rows().length, 0);
  db.apply({...project, color:null});
  assert.equal(db.identities().projects[0].icon, project.icon);
  assert.equal(db.identities().projects[0].color, null);
});

test('launcher sends identity edits to the submitting and observing windows, including resets', async t => {
  const vm = require('node:vm');
  const { syncWindow } = require('../desktop/launch.cjs');
  const db = openTags(':memory:');
  t.after(() => db.close());
  function windowConnection() {
    const ui = {
      current: null,
      ack: null,
      pending: null,
      poll() { return this.pending; },
      count() { return 0; },
      fail(token) { this.error = token; this.pending = null; },
      update(_tags, token, identities) {
        if (this.dropNextAcknowledgement) {
          this.dropNextAcknowledgement = false;
          throw Error('lost acknowledgement');
        }
        this.current = identities;
        this.ack = token;
        this.pending = null;
      },
    };
    const scope = vm.createContext({location:new URL('app://-/index.html'), __cst:ui});
    scope.top = scope.window = {};
    const client = {async send(method, params) {
      if (method === 'Page.getFrameTree') return { frameTree:{frame:{url:scope.location.href,id:'main'}} };
      if (method === 'Page.createIsolatedWorld') return { executionContextId:1 };
      if (method === 'Runtime.evaluate') return { result:{value:vm.runInContext(params.expression, scope)} };
      throw Error(method);
    }};
    const state = {session:'main', revision:-1};
    return { ui, tick: () => syncWindow(client, state, db, shared) };
  }
  const shared = {revision:0};
  const a = windowConnection(), b = windowConnection();
  await b.tick();
  a.ui.pending = {token:1, change:project};
  await a.tick();
  await b.tick();
  assert.equal(a.ui.ack, 1);
  assert.equal(b.ui.current?.projects[0]?.icon, project.icon);
  b.ui.pending = {token:2, change:{...project, color:null, icon:null}};
  await b.tick();
  await a.tick();
  assert.equal(a.ui.current.projects.length, 0);
  a.ui.pending = {token:3, change:{...session, color:'invalid'}};
  await a.tick();
  assert.equal(a.ui.error, 3);
  assert.equal(shared.revision, 2);

  // A retry must not replace a newer edit committed in the other window.
  a.ui.pending = {token:4, change:project};
  a.ui.dropNextAcknowledgement = true;
  await assert.rejects(a.tick(), /lost acknowledgement/);
  b.ui.pending = {token:3, change:{...project, icon:'📚'}};
  await b.tick();
  await a.tick();
  assert.equal(a.ui.ack, 4);
  assert.equal(a.ui.current.projects[0].icon, '📚');
});

test('tag color deltas persist across sessions and coexist with older membership-only writes', t => {
  const dir = mkdtempSync(join(tmpdir(), 'tag-colors-'));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  const file = join(dir, 'tags.sqlite');
  const first = openTags(file);
  const second = openTags(file);
  t.after(() => second.close());
  const change = {host, id, add:[], remove:[]};
  try {
    first.apply({...change, add:['待验证'], tagColors:[{tag:'待验证', color:'#116633'}]});
    second.apply({...change, host:'another-host', add:['待验证']});
    first.apply({...change, remove:['待验证']});
  } finally { first.close(); }
  const reopened = openTags(file);
  t.after(() => reopened.close());
  const [remaining] = reopened.rows();
  assert.equal(remaining.tagColor, '#116633');
  assert.equal(remaining.host, 'another-host');
  reopened.apply({...change, tagColors:[{tag:'待验证', color:null}]});
  assert.equal(second.rows()[0].tagColor, null);
  assert.equal(second.rows()[0].host, 'another-host');
});

test('invalid tag color updates leave all links and colors in a batch intact', t => {
  const db = openTags(':memory:');
  t.after(() => db.close());
  const change = {host, id, add:['新建'], remove:['待验证']};
  db.apply({...change, add:['待验证'], remove:[], tagColors:[{tag:'待验证',color:'#116633'}]});
  const before = db.rows();
  for (const invalid of [
    [{tag:'新建', color:'#abc'}], [{tag:' 新建', color:null}], [null], 'invalid',
    [{tag:'新建',color:'#123456'}, {tag:'尚未创建',color:'#654321'}],
  ]) {
    assert.throws(() => db.apply({...change, tagColors:invalid}));
    assert.deepEqual(db.rows(), before);
  }
  // The caller must see the statement that actually failed, never an error
  // raised by the rollback that cleans up after it.
  assert.throws(() => db.apply({...change, tagColors:[{tag:'尚未创建', color:'#654321'}]}),
    /FOREIGN KEY/);
  db.apply({...change, add:['之后'], remove:[]});
  assert.ok(db.rows().some(row => row.tag === '之后'), '回滚后数据库仍应接受写入');
});

test('independent project field edits merge across database connections and clear only their own field', t => {
  const dir = mkdtempSync(join(tmpdir(), 'project-patches-'));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  const file = join(dir, 'tags.sqlite');
  const left = openTags(file), right = openTags(file);
  t.after(() => { left.close(); right.close(); });
  const target = {type:'projectIdentity', key:project.key};
  left.apply({...target, icon:'📊'});
  right.apply({...target, color:'#17aa21'});
  left.apply({...target, icon:'📚'});
  assert.deepEqual({...right.identities().projects[0]}, {key:project.key, color:'#17aa21', icon:'📚'});
  right.apply({...target, color:null});
  right.apply({...target, color:null});
  assert.deepEqual({...left.identities().projects[0]}, {key:project.key, color:null, icon:'📚'});
  assert.throws(() => left.apply(target));
  assert.throws(() => left.apply({...target, color:'#123456', icon:undefined}));
  assert.equal(right.identities().projects[0].color, null);
  left.apply({...target, icon:null});
  assert.equal(right.identities().projects.length, 0);
  right.apply({...target, color:'#123456'});
  assert.deepEqual({...left.identities().projects[0]}, {key:project.key, color:'#123456', icon:null});
});

test('hardens database file permissions, refuses symlinked paths and rejects control characters in hosts or tags', t => {
  const dir = mkdtempSync(join(tmpdir(), 'storage-hardening-'));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  const file = join(dir, 'tags.sqlite');
  writeFileSync(file, '');
  chmodSync(file, 0o644);
  const db = openTags(file);
  t.after(() => db.close());
  if (process.platform !== 'win32') {
    assert.equal(statSync(file).mode & 0o777, 0o600);
  }
  for (const bad of [
    {host:'local\u0000injected', id, add:['正常'], remove:[]},
    {host:' local ', id, add:['正常'], remove:[]},
    {host, id, add:['含\u0000控制符'], remove:[]},
    {host, id, add:['含\u001b转义'], remove:[]},
    {host, id, add:[], remove:[], tagColors:[{tag:'含\u0001分隔', color:'#123456'}]},
  ]) {
    assert.throws(() => db.apply(bad));
  }
  const link = join(dir, 'linked.sqlite');
  symlinkSync(file, link);
  assert.throws(() => openTags(link), /符号链接/);
});
