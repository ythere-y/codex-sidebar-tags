const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');
const { JSDOM } = require('jsdom');
const { openTags } = require('../desktop/storage.cjs');
const { syncWindow } = require('../desktop/launch.cjs');

const root = path.resolve(__dirname, '..');
const uuid = '00000000-0000-4000-8000-000000000001';
const codex = { kind:'codex', hostId:'local', id:uuid };
const chat = { kind:'chatgpt', id:uuid };
const macTest = process.platform === 'darwin' ? test : test.skip;

function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sidebar skill '));
  t.after(() => fs.rmSync(home, {recursive:true, force:true}));
  const env = {...process.env, HOME:home, CODEX_HOME:path.join(home, 'Codex Home')};
  const skill = path.join(env.CODEX_HOME, 'skills', 'organize-sidebar-chats');
  const file = path.join(home, 'Library', 'Application Support', 'codex-sidebar-tags', 'tags.sqlite');
  const install = () => spawnSync('zsh', [path.join(root, 'Sidebar-Tags.command'), '--install-skill'], {cwd:home, env, encoding:'utf8'});
  function run(command, input) {
    return spawnSync('zsh', [path.join(skill, 'scripts', 'run-node.zsh'), path.join(skill, 'scripts', 'organize.cjs'), command],
      {cwd:home, env, input:JSON.stringify(input), encoding:'utf8'});
  }
  function ok(command, input) {
    const result = run(command, input);
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  }
  return {file, skill, install, run, ok};
}

macTest('installer works from another directory, can run twice and preserves unrelated skills', t => {
  const f = fixture(t);
  for (let i = 0; i < 2; i++) {
    const result = f.install();
    assert.equal(result.status, 0, result.stderr);
    assert.ok(fs.existsSync(path.join(f.skill, 'SKILL.md')));
  }
  fs.unlinkSync(f.skill);
  fs.mkdirSync(f.skill);
  fs.writeFileSync(path.join(f.skill, 'SKILL.md'), 'mine');
  assert.notEqual(f.install().status, 0);
  assert.equal(fs.readFileSync(path.join(f.skill, 'SKILL.md'), 'utf8'), 'mine');
});

macTest('installed skill reads and applies scoped classifications atomically without losing manual edits', t => {
  const f = fixture(t);
  assert.equal(f.install().status, 0);
  const changes = [
    {...codex, category:'开发', tags:['侧栏'], color:'#2563eb'},
    {...chat, category:'旅行', tags:['京都'], color:'#059669'},
  ];
  assert.deepEqual(f.ok('inspect', [codex, chat]).catalog, []);
  assert.equal(fs.existsSync(f.file), false, 'preview on a new installation does not create a database');
  f.ok('apply', changes);
  const db = openTags(f.file);
  t.after(() => db.close());
  db.apply({host:'local', id:uuid, add:['手工'], remove:[]});
  db.apply({type:'sessionColor', host:'local', id:uuid, color:'#112233'});
  f.ok('apply', changes);
  const snapshot = () => f.ok('inspect', [codex, chat]);
  const before = snapshot();
  assert.deepEqual(before.sessions.map(s => [s.host, s.id, s.color]),
    [['local', uuid, '#112233'], ['@chatgpt', 'chatgpt:' + uuid, '#059669']]);
  assert.deepEqual(before.sessions[0].tags.sort(), ['开发','手工','侧栏'].sort());
  assert.deepEqual(before.sessions[1].tags.sort(), ['旅行','京都'].sort());
  assert.ok(before.catalog.some(tag => tag.name === '开发' && tag.color === '#2563eb'));
  const recolor = {...changes[0], expectedColor:'#112233', color:'#ff0000'};
  assert.notEqual(f.run('apply', [recolor, {...changes[1], color:'bad'}]).status, 0);
  assert.deepEqual(snapshot(), before, 'a malformed second item must also roll back the first');
  for (const target of [{kind:'chatgpt', id:'same title'}, {...codex,hostId:undefined}, {...codex,hostId:'@chatgpt'}]) {
    assert.notEqual(f.run('apply', [{...changes[0], ...target}]).status, 0);
  }
  f.ok('apply', [recolor]);
  f.ok('apply', [{...recolor, color:'#000000'}]);
  assert.equal(snapshot().sessions[0].color, '#ff0000', 'stale recolor must preserve the newer choice');
});

macTest('preview reads the old membership-only database without migrating it', t => {
  const f = fixture(t);
  assert.equal(f.install().status, 0);
  fs.mkdirSync(path.dirname(f.file), {recursive:true});
  const db = new DatabaseSync(f.file);
  t.after(() => db.close());
  db.exec(`CREATE TABLE tags (name TEXT PRIMARY KEY);
    CREATE TABLE task_tags (host TEXT, task TEXT, tag TEXT);
    INSERT INTO tags VALUES ('手工')`);
  db.prepare('INSERT INTO task_tags VALUES (?,?,?)').run('local', uuid, '手工');
  assert.deepEqual(f.ok('inspect', [codex]), {
    catalog:[{name:'手工', color:null}], sessions:[{host:'local', id:uuid, tags:['手工'], color:null}],
  });
  assert.equal(db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type='table'").get().n, 2);
});

macTest('a running sidebar picks up colors and tags committed by the skill', async t => {
  const f = fixture(t);
  assert.equal(f.install().status, 0);
  f.ok('apply', [{...codex, tags:['初始']}]);
  const sidebar = openTags(f.file);
  const dom = new JSDOM(`<aside data-app-action-sidebar-scroll><div data-app-action-sidebar-thread-row
    data-app-action-sidebar-thread-kind="local" data-app-action-sidebar-thread-host-id="local"
    data-app-action-sidebar-thread-id="local:${uuid}"><span data-thread-title>项目进展</span></div></aside>`,
    {url:'app://-/index.html', runScripts:'outside-only'});
  const w = dom.window;
  t.after(() => { w.__cst?.stop(); w.close(); sidebar.close(); });
  const client = {async send(method, params) {
    if (method === 'Page.getFrameTree') return {frameTree:{frame:{id:'main',url:w.location.href}}};
    if (method === 'Page.createIsolatedWorld') return {executionContextId:1};
    return {result:{value:w.eval(params.expression)}};
  }};
  const state = {session:'main', revision:-1}, shared = {revision:0};
  await syncWindow(client, state, sidebar, shared);
  const button = w.document.querySelector('[data-cst-edit]');
  assert.equal(button.textContent, '初始');
  f.ok('apply', [{...codex, category:'开发', color:'#2563eb'}]);
  await syncWindow(client, state, sidebar, shared);
  assert.match(button.title, /开发/);
  assert.equal(w.document.querySelector('[data-csti-row]').style.getPropertyValue('--csti-color'), '#2563eb');
});
