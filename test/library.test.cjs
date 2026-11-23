const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { openTags } = require('../desktop/storage.cjs');
const { readLibrary } = require('../desktop/library.cjs');

test('Mac library reads real memberships, includes color-only chats and isolates local titles by host', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tags-library-'));
  t.after(() => fs.rmSync(dir, {recursive:true, force:true}));
  const file = path.join(dir, 'tags.sqlite'), index = path.join(dir, 'session_index.jsonl');
  assert.deepEqual(readLibrary(file, index), {catalog:[], sessions:[]});
  assert.equal(fs.existsSync(file), false);
  const id = '00000000-0000-4000-8000-000000000001';
  const db = openTags(file);
  db.apply({host:'local', id, add:['摄影'], remove:[], tagColors:[{tag:'摄影',color:'#8050dd'}]});
  db.apply({type:'sessionColor', host:'remote-test', id, color:'#cc6633'});
  db.close();
  fs.writeFileSync(index, [
    JSON.stringify({id, thread_name:'旧标题'}), 'incomplete line',
    JSON.stringify({id, thread_name:'日常笔记', updated_at:'2026-11-20T09:00:00Z'}),
  ].join('\n'));
  const result = readLibrary(file, index);
  assert.deepEqual(result.catalog, [{name:'摄影',color:'#8050dd'}]);
  assert.deepEqual(result.sessions.map(s => [s.host, s.title, s.tags, s.color]), [
    ['local','日常笔记',['摄影'],null], ['remote-test',null,[],'#cc6633'],
  ]);
});
