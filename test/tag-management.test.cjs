const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const {DatabaseSync} = require('node:sqlite');
const {openTags, inspectClassifications} = require('../desktop/storage.cjs');

const id = '00000000-0000-4000-8000-000000000001';
const local = {host:'local', id};
const remote = {host:'test-remote', id};
const cli = path.join(__dirname, '../desktop/manage-tags.cjs');

function temp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sidebar-tag-management-'));
  t.after(() => fs.rmSync(dir, {recursive:true, force:true}));
  return dir;
}

function fixture(t, file = path.join(temp(t), 'tags.sqlite')) {
  const db = openTags(file);
  t.after(() => db.close());
  db.apply({...local, add:['研发', '保留', '闲置'], remove:[], tagColors:[
    {tag:'研发', color:'#12aBcD'}, {tag:'闲置', color:'#654321'},
  ]});
  db.apply({...remote, add:['研发', '保留'], remove:[]});
  db.apply({...local, add:[], remove:['闲置'], progress:'等验证'});
  db.apply({...local, type:'sessionColor', color:'#abcdef'});
  db.apply({type:'projectIdentity', key:'codex:/synthetic/project', color:'#102030', icon:'📚'});
  return {db, file};
}

function snapshot(db) {
  return {rows:db.rows(), identities:db.identities(), progress:db.progressSnapshot()};
}

test('rename retains all host memberships and custom color, including an unused Unicode tag', t => {
  const {db, file} = fixture(t);
  const identities = db.identities(), progress = db.progressSnapshot();
  assert.deepEqual(db.manageTags({action:'rename', name:'研发', newName:'研发 👩🏽‍💻'}), {
    renamed:{from:'研发', to:'研发 👩🏽‍💻'}, affectedLinks:2,
  });
  assert.deepEqual(db.rows().filter(row => row.tag === '研发 👩🏽‍💻').map(row => ({...row})), [
    {...local, tag:'研发 👩🏽‍💻', tagColor:'#12aBcD'},
    {...remote, tag:'研发 👩🏽‍💻', tagColor:'#12aBcD'},
  ]);
  assert.equal(db.rows().some(row => row.tag === '研发'), false);
  assert.deepEqual(db.manageTags({action:'rename', name:'闲置', newName:"unused';--"}), {
    renamed:{from:'闲置', to:"unused';--"}, affectedLinks:0,
  });
  assert.ok(inspectClassifications(file).catalog.some(row => row.name === "unused';--" && row.color === '#654321'));
  assert.deepEqual(db.identities(), identities);
  assert.deepEqual(db.progressSnapshot(), progress);
  const before = snapshot(db);
  assert.deepEqual(db.manageTags({action:'rename', name:'保留', newName:'保留'}), {
    renamed:{from:'保留', to:'保留'}, affectedLinks:0,
  });
  assert.deepEqual(snapshot(db), before);
});

test('rejects duplicate destinations, missing tags and malformed commands without partial writes', t => {
  const {db} = fixture(t);
  const before = snapshot(db);
  for (const change of [
    {action:'rename', name:'研发', newName:'保留'},
    {action:'rename', name:'不存在', newName:'新名'},
    {action:'rename', name:'不存在', newName:'不存在'},
    {action:'rename', name:'研发', newName:''},
    {action:'rename', name:'研发', newName:' 空格'},
    {action:'rename', name:'研发', newName:'控制\u0000符'},
    {action:'rename', name:'研发', newName:'x'.repeat(49)},
    {action:'rename', name:'研发', newName:24},
    {action:'rename', newName:'新名'},
    {action:'delete', names:['研发', '不存在']},
    {action:'delete', names:['研发', null]},
    {action:'delete', names:['研发', '研发']},
    {action:'delete', names:['研发', '控制\u001b符']},
    {action:'delete', names:'研发'},
    {action:'delete', names:[]},
    {action:'delete'},
    {action:'delete', names:['研发'], unexpected:true},
    {action:'unknown', names:['研发']},
    null, [], 'delete',
  ]) {
    assert.throws(() => db.manageTags(change), /标签|命令|字段|操作/);
    assert.deepEqual(snapshot(db), before);
  }
  assert.deepEqual(db.manageTags({action:'delete', names:['闲置']}), {deleted:['闲置'], affectedLinks:0});
});

test('bulk delete removes only exact selected tags, their links and colors', t => {
  const {db, file} = fixture(t);
  db.apply({...local, add:['研发副本'], remove:[], tagColors:[{tag:'研发副本', color:'#aabbcc'}]});
  const identities = db.identities(), progress = db.progressSnapshot();
  assert.deepEqual(db.manageTags({action:'delete', names:['研发', '闲置']}), {
    deleted:['研发', '闲置'], affectedLinks:2,
  });
  assert.deepEqual(inspectClassifications(file).catalog.map(row => ({...row})), [
    {name:'保留', color:null}, {name:'研发副本', color:'#aabbcc'},
  ]);
  assert.deepEqual(db.rows().map(row => ({...row})), [
    {...local, tag:'保留', tagColor:null}, {...remote, tag:'保留', tagColor:null},
    {...local, tag:'研发副本', tagColor:'#aabbcc'},
  ]);
  assert.deepEqual(db.identities(), identities);
  assert.deepEqual(db.progressSnapshot(), progress);
});

test('a real SQLite failure rolls back earlier deletes and every step of a rename', t => {
  const {db, file} = fixture(t);
  const observer = new DatabaseSync(file);
  t.after(() => observer.close());
  observer.exec(`CREATE TRIGGER reject_tag_delete BEFORE DELETE ON tags
    WHEN OLD.name='闲置' BEGIN SELECT RAISE(ABORT, 'synthetic delete failure'); END;`);
  const before = snapshot(db);
  assert.throws(() => db.manageTags({action:'delete', names:['研发', '闲置']}), /synthetic delete failure/);
  assert.deepEqual(snapshot(db), before);
  observer.exec(`DROP TRIGGER reject_tag_delete;
    CREATE TRIGGER reject_tag_delete BEFORE DELETE ON tags
    WHEN OLD.name='研发' BEGIN SELECT RAISE(ABORT, 'synthetic delete failure'); END;`);
  assert.throws(() => db.manageTags({action:'rename', name:'研发', newName:'新研发'}), /synthetic delete failure/);
  assert.deepEqual(snapshot(db), before);
  assert.deepEqual(observer.prepare('PRAGMA foreign_key_check').all(), []);
  observer.exec('DROP TRIGGER reject_tag_delete');
  assert.equal(db.manageTags({action:'rename', name:'闲置', newName:'之后'}).affectedLinks, 0);
});

test('two open connections see committed management changes and reject newly-created conflicts', t => {
  const {db:left, file} = fixture(t);
  const right = openTags(file), reader = new DatabaseSync(file);
  t.after(() => { right.close(); reader.close(); });
  const version = right.dataVersion();
  reader.exec('BEGIN');
  const before = reader.prepare('SELECT name FROM tags ORDER BY name').all();
  left.manageTags({action:'rename', name:'研发', newName:'交付'});
  assert.deepEqual(reader.prepare('SELECT name FROM tags ORDER BY name').all(), before);
  assert.notEqual(right.dataVersion(), version);
  assert.equal(right.rows().filter(row => row.tag === '交付').length, 2);
  reader.exec('COMMIT');
  assert.equal(reader.prepare("SELECT count(*) AS count FROM task_tags WHERE tag='交付'").get().count, 2);
  right.apply({...local, add:['抢先创建'], remove:[]});
  const intact = snapshot(left);
  assert.throws(() => left.manageTags({action:'rename', name:'交付', newName:'抢先创建'}), /已存在/);
  assert.deepEqual(snapshot(right), intact);
  right.manageTags({action:'delete', names:['交付', '闲置']});
  assert.equal(left.rows().some(row => ['交付', '闲置'].includes(row.tag)), false);
});

for (const command of [
  {action:'rename', name:'研发', newName:'交付'},
  {action:'delete', names:['研发', '闲置']},
]) test(`a stale sidebar save cannot recreate names after ${command.action} on another connection`, t => {
  const {db:sidebar, file} = fixture(t);
  const manager = openTags(file);
  t.after(() => manager.close());
  const stale = {...local, expectedTags:['保留', '研发', '闲置'], add:['研发'], remove:['保留'],
    tagColors:[{tag:'研发', color:'#010203'}], progress:'完成', expectedProgress:'等验证'};
  manager.manageTags(command);
  const before = snapshot(manager);
  assert.throws(() => sidebar.apply(stale), /标签列表已更改，请重新打开编辑器。/);
  assert.deepEqual(snapshot(manager), before);
  assert.equal(manager.rows().some(row => row.tag === '研发'), false);
});

test('catalog additions allow pending saves and expectedTags stays optional for older callers', t => {
  const {db:sidebar, file} = fixture(t);
  const other = openTags(file);
  t.after(() => other.close());
  other.apply({...remote, add:['其他新增'], remove:[]});
  sidebar.apply({...local, expectedTags:['保留', '研发', '闲置'], add:['本次新增'], remove:['保留'],
    progress:'完成', expectedProgress:'等验证'});
  assert.equal(other.rows().some(row => row.tag === '本次新增' && row.host === local.host), true);
  assert.equal(other.rows().some(row => row.tag === '其他新增' && row.host === remote.host), true);
  assert.equal(other.rows().some(row => row.tag === '保留' && row.host === local.host), false);
  assert.equal(other.progressSnapshot().sessions[0].progress, '完成');
  sidebar.apply({...local, expectedTags:[], add:['空目录快照'], remove:[]});
  sidebar.apply({...local, add:['旧调用'], remove:[]});
  assert.equal(other.rows().some(row => row.tag === '旧调用'), true);
});

test('malformed expectedTags cannot change memberships, colors or progress', t => {
  const {db} = fixture(t);
  const before = snapshot(db);
  for (const expectedTags of [null, '研发', {}, ['研发', null], [' 研发'], ['控制\u0000符'], ['x'.repeat(49)], Array(1)]) {
    assert.throws(() => db.apply({...local, expectedTags, add:['多余'], remove:['研发'],
      tagColors:[{tag:'保留', color:'#010203'}], progress:'完成', expectedProgress:'等验证'}), /标签/);
    assert.deepEqual(snapshot(db), before);
  }
});

test('real CLI uses temporary HOME and emits exactly one JSON result for rename and deletion', t => {
  const home = temp(t);
  const file = path.join(home, 'Library', 'Application Support', 'codex-sidebar-tags', 'tags.sqlite');
  fs.mkdirSync(path.dirname(file), {recursive:true});
  const {db} = fixture(t, file);
  const identities = db.identities(), progress = db.progressSnapshot();
  const invoke = input => spawnSync(process.execPath, [cli], {
    env:{...process.env, HOME:home, CODEX_HOME:path.join(home, '.codex'), NODE_NO_WARNINGS:'1'},
    input:typeof input === 'string' ? input : JSON.stringify(input), encoding:'utf8', timeout:5000,
  });
  for (const [command, expected] of [
    [{action:'rename', name:'研发', newName:'交付'}, {renamed:{from:'研发', to:'交付'}, affectedLinks:2}],
    [{action:'delete', names:['交付', '闲置']}, {deleted:['交付', '闲置'], affectedLinks:2}],
  ]) {
    const result = invoke(command);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, '');
    assert.deepEqual(JSON.parse(result.stdout), expected);
  }
  assert.deepEqual(db.identities(), identities);
  assert.deepEqual(db.progressSnapshot(), progress);
  const before = snapshot(db);
  for (const input of [
    '{', '{}\n{}', {action:'delete', names:['保留', '不存在']},
    {action:'delete', names:['保留', '控制\u0000符']},
    JSON.stringify({action:'delete', names:['保留']}) + ' '.repeat(65536),
  ]) {
    const result = invoke(input);
    assert.equal(result.status, 1, result.stderr);
    assert.equal(result.stdout, '');
    assert.ok(result.stderr.trim());
    assert.deepEqual(snapshot(db), before);
  }
});
