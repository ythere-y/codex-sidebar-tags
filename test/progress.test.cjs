const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const {DatabaseSync} = require('node:sqlite');
const {JSDOM} = require('jsdom');
const {openTags, inspectClassifications} = require('../desktop/storage.cjs');
const {readLibrary} = require('../desktop/library.cjs');
const colors = require('../skills/organize-sidebar-chats/scripts/progress.json');
const id = '00000000-0000-4000-8000-000000000001';
const local = {host:'local', id};
const macTest = process.platform === 'darwin' ? test : test.skip;
const editorOptions = ['未标注','进行中','worktree','阻塞','等验证','等MR','完成'];

function temp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'sidebar-progress-'));
  t.after(() => fs.rmSync(dir,{recursive:true,force:true}));
  return dir;
}

test('legacy records stay unmarked and newer changes preserve independent tags and colors', t => {
  const file = path.join(temp(t),'tags.sqlite');
  const legacy = new DatabaseSync(file);
  legacy.exec('CREATE TABLE tags (name TEXT PRIMARY KEY); CREATE TABLE task_tags(host TEXT,task TEXT,tag TEXT, PRIMARY KEY(host,task,tag))');
  legacy.exec("INSERT INTO tags VALUES ('开发')");
  legacy.prepare('INSERT INTO task_tags VALUES (?,?,?)').run(local.host, id, '开发');
  legacy.close();
  assert.deepEqual(inspectClassifications(file).sessions,[{...local,tags:['开发'],color:null}]);
  const db = openTags(file), remote = {...local,host:'other-machine'};
  t.after(() => db.close());
  db.classify([{...local,color:'#123456',progress:'进行中'}, {...remote,progress:'阻塞'}]);
  db.apply({...local,add:[],remove:[],progress:'等验证',expectedProgress:'进行中'});
  for (const expectedProgress of ['进行中',undefined]) {
    const [result] = db.classify([{...local,progress:'完成',expectedProgress}]);
    assert.equal(result.progressConflict,true);
    assert.equal(result.progress,'等验证');
  }
  assert.equal(db.classify([{...local,progress:'等验证'}])[0].progressChanged,false);
  assert.throws(() => db.apply({...local,add:['多余'],remove:['开发'],progress:'完成',expectedProgress:'进行中'}));
  assert.throws(() => db.classify([{...remote,progress:null,expectedProgress:'阻塞'},{...local,progress:['完成']}]));
  assert.deepEqual(readLibrary(file, file+'.jsonl').sessions.map(s => [s.host,s.progress,s.tags,s.color]),[
    ['local','等验证',['开发'],'#123456'], ['other-machine','阻塞',[],null],
  ]);
  db.apply({...local,add:[],remove:[],progress:null,expectedProgress:'等验证'});
  assert.deepEqual(db.progressSnapshot().sessions.map(s => ({...s})),[{...remote,progress:'阻塞'}]);
  assert.deepEqual(inspectClassifications(file,[local]).sessions,[{...local,tags:['开发'],color:'#123456'}]);
});

test('old progress is readable before migration and stays editable across old and new clients', t => {
  const file = path.join(temp(t),'tags.sqlite');
  const legacy = new DatabaseSync(file);
  t.after(() => legacy.close());
  legacy.exec('CREATE TABLE session_progress(host TEXT, id TEXT, progress TEXT, PRIMARY KEY(host,id))');
  const oldNames = ['待下一步','受阻','待反馈','待验收','已有结论','已完成'];
  const currentNames = ['进行中','阻塞','阻塞','等验证','完成','完成'];
  const targets = oldNames.map((_,i) => ({...local,id:id.slice(0,-1)+i}));
  const put = legacy.prepare('INSERT OR REPLACE INTO session_progress VALUES (?,?,?)');
  oldNames.forEach((name,i) => put.run(local.host,targets[i].id,name));
  const stored = () => legacy.prepare('SELECT progress FROM session_progress ORDER BY id').all().map(r=>r.progress);
  assert.deepEqual(readLibrary(file,file+'.jsonl').sessions.map(s=>s.progress),currentNames);
  assert.deepEqual(stored(),oldNames);
  const db = openTags(file);
  t.after(() => db.close());
  assert.deepEqual(stored(),currentNames);
  put.run(local.host,targets[0].id,'待验收'); // An older client edits the open database.
  assert.equal(db.progressSnapshot().sessions[0].progress,'等验证');
  assert.equal(db.classify([{...targets[0],progress:'等MR',expectedProgress:'待验收'}])[0].progress,'等MR');
  assert.equal(stored()[0],'等MR');
});

macTest('installed skill entry point writes every progress state and the library returns the same values', t => {
  const home = temp(t), scripts = path.join(__dirname,'../skills/organize-sidebar-chats/scripts');
  const env = {...process.env,HOME:home,CODEX_HOME:path.join(home,'.codex'),NODE_NO_WARNINGS:'1'};
  const invoke = (args,input) => {
    const result = spawnSync('/bin/zsh',[path.join(scripts,'run-node.zsh'),...args],{env,input:JSON.stringify(input),encoding:'utf8'});
    assert.equal(result.status,0,result.stderr);
    return JSON.parse(result.stdout);
  };
  const states = Object.keys(colors);
  assert.deepEqual(states,editorOptions.slice(1));
  const targets = states.map((_,i) => ({kind:'codex',hostId:'local',id:id.slice(0,-1)+i}));
  const cli = path.join(scripts,'organize.cjs');
  invoke([cli,'apply'],targets.map((item,i) => ({...item,progress:states[i],expectedProgress:null})));
  assert.deepEqual(invoke([cli,'inspect'],targets).sessions.map(s=>s.progress),states);
  const library = invoke([path.join(__dirname,'../desktop/library.cjs')],[]);
  assert.deepEqual(library.progressOptions.map(x=>x.name),states);
  assert.deepEqual(library.sessions.map(s=>s.progress),states);
});

function nativeRow(i) {
  const uuid = id.slice(0,-12) + String(i).padStart(12,'0');
  return '<div data-app-action-sidebar-thread-row data-app-action-sidebar-thread-kind="local" data-app-action-sidebar-thread-id="local:' + uuid +
    '" data-app-action-sidebar-thread-host-id="local"><span data-thread-title>对话 ' + i + '</span></div>';
}

test('sidebar intersects filters, edits a single progress and ignores unrelated streaming updates', async t => {
  const markup = '<main></main><aside data-app-action-sidebar-scroll>'+Array.from({length:140},(_,i)=>nativeRow(i+1)).join('')+'</aside>';
  const dom = new JSDOM(markup,{url:'app://-/index.html',runScripts:'outside-only',pretendToBeVisual:true});
  const {window:w} = dom, d = w.document;
  t.after(()=>w.close());
  const script = name => fs.readFileSync(path.join(__dirname,'../desktop',name+'.js'),'utf8');
  for (const name of ['sidebar-rows','resolve-entry','filter-bar','identity-host','identity-ui']) w.eval(script(name));
  let scans = 0;
  const scan = w.CodexSidebarRows.scan;
  w.CodexSidebarRows.scan = root => { scans++; return scan(root); };
  w.eval(script('renderer'))();
  t.after(()=>w.__cst?.stop());
  const tick = () => new Promise(done=>setTimeout(done,30));
  const second = {...local,id:id.slice(0,-1)+'2'}, third = {...local,id:id.slice(0,-1)+'3'};
  const snapshot = {colors,sessions:[{...local,progress:'等验证'},{...second,progress:'进行中'},{...third,progress:'等验证'}]};
  w.__cst.update([{...local,tag:'开发'},{...second,tag:'开发'}],null,{sessions:[],projects:[]},snapshot);
  const pick = (facet,value) => {
    d.querySelector('[data-cstf-facet="'+facet+'"] .cstf-chip').click();
    Array.from(d.querySelectorAll('[role=menuitemradio]')).find(b=>b.title===value).click();
  };
  pick('tag','开发'); pick('progress','等验证');
  const rows = d.querySelectorAll('[data-app-action-sidebar-thread-row]');
  assert.equal(rows[0].querySelector('.cst-progress').textContent,'等验证');
  assert.equal(rows[0].matches('[data-cst-hidden],[data-cst-progress-hidden]'),false);
  assert.ok(rows[1].hasAttribute('data-cst-progress-hidden'));
  assert.ok(rows[2].hasAttribute('data-cst-hidden'));
  assert.match(d.querySelector('aside').textContent,/显示 1 \/ 140/);
  rows[0].querySelector('[data-cst-edit]').click();
  const form = d.querySelector('[data-cst-editor] form');
  assert.deepEqual(Array.from(form.querySelector('.cst-progress-select').options,o=>o.textContent),editorOptions);
  form.querySelector('.cst-progress-select').value = 'worktree';
  form.dispatchEvent(new w.Event('submit',{cancelable:true}));
  const {change,token} = w.__cst.poll();
  assert.deepEqual(JSON.parse(JSON.stringify(change)),{...local,add:[],remove:[],expectedTags:['开发'],progress:'worktree',expectedProgress:'等验证'});
  snapshot.sessions[0].progress='worktree';
  w.__cst.update([{...local,tag:'开发'}],token,{sessions:[],projects:[]},snapshot);
  assert.equal(d.querySelector('[data-cst-editor]'),null);
  pick('progress','worktree');
  assert.equal(rows[0].hasAttribute('data-cst-progress-hidden'),false);
  assert.match(d.querySelector('aside').textContent,/显示 1 \/ 140/);
  pick('progress','全部进度'); pick('tag','全部标签');
  await tick(); scans=0;
  for (let i=0;i<24;i++) {
    const main = d.querySelector('main');
    main.setAttribute('role',i%2?'group':'status');
    main.append(d.createElement('span'));
    await Promise.resolve();
  }
  await tick();
  assert.equal(scans,0);
  d.querySelector('aside').insertAdjacentHTML('beforeend',nativeRow(141));
  await tick();
  assert.equal(scans,1);
  assert.equal(w.__cst.count(),141);
  w.__cst.stop();
  assert.equal(d.querySelector('[data-cst-progress-hidden], [data-cstf-facet], .cst-progress'),null);
});
