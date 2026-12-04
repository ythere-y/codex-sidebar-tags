const {test} = require('node:test');
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {JSDOM} = require('jsdom');
const {openTags} = require('../desktop/storage.cjs');
const {syncWindow, detachWindows, superviseHost, spawnHost, debugEndpoint} = require('../desktop/launch.cjs');

test('endpoint discovery waits for a complete log line across writes', async t => {
  const {child,endpointFile,cleanup} = spawnHost(process.execPath,['-e',`
    process.stderr.write('DevTools listening on ws://127.0.0.1:12345/devtools/browser/partial');
    setTimeout(()=>process.stderr.write('-complete\\n'),150);
    setInterval(()=>{},1000);
  `]);
  t.after(()=>{child.kill();cleanup();});
  assert.equal(await debugEndpoint(child,undefined,endpointFile),'ws://127.0.0.1:12345/devtools/browser/partial-complete');
});

test('detaching removes actual decorations and preserves the composer draft', async t => {
  const dom = new JSDOM('<aside data-app-action-sidebar-scroll><div data-app-action-sidebar-thread-row data-app-action-sidebar-thread-kind="local" data-app-action-sidebar-thread-id="local:00000000-0000-4000-8000-000000000001" data-app-action-sidebar-thread-host-id="local"><span data-thread-title>Fixture</span></div></aside><textarea>unsent draft</textarea>', {url:'app://-/index.html',runScripts:'outside-only'});
  const w = dom.window, db = openTags(':memory:');
  t.after(() => { w.__cst?.stop(); w.close(); db.close(); });
  const client = {async send(method, params) {
    if (method === 'Page.getFrameTree') return {frameTree:{frame:{id:'frame',url:w.location.href}}};
    if (method === 'Page.createIsolatedWorld') return {executionContextId:1};
    if (method === 'Runtime.evaluate') return {result:{value:w.eval(params.expression)}};
    assert.equal(method,'Target.detachFromTarget');
    return {};
  }};
  const state = {session:'fixture',world:null};
  await syncWindow(client,state,db,{revision:0});
  assert.ok(w.document.querySelector('[data-cst-edit]'));
  await detachWindows(client,new Map([['fixture',state]]));
  assert.equal(w.document.querySelector('[data-cst-edit]'),null);
  assert.equal(w.__cst,undefined);
  assert.equal(w.document.querySelector('textarea').value,'unsent draft');
});

test('the host keeps writing stderr after the real helper process exits', {timeout:8000}, async t => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(),'sidebar-detach-'));
  const marker = path.join(temp,'alive');
  const hostCode = `
    const fs=require('node:fs');
    const {WebSocketServer}=require('ws');
    const server=new WebSocketServer({host:'127.0.0.1',port:0});
    server.on('listening',()=>console.error('DevTools listening on ws://127.0.0.1:'+server.address().port+'/devtools/browser/log-fixture'));
    server.on('connection',ws=>ws.on('message',raw=>ws.send(JSON.stringify({id:JSON.parse(raw).id,result:{targetInfos:[]}}))));
    let n=0;setInterval(()=>{
      fs.writeSync(2,Buffer.alloc(65536,120));
      fs.writeFileSync(${JSON.stringify(marker+'.tmp')},String(++n));
      fs.renameSync(${JSON.stringify(marker+'.tmp')},${JSON.stringify(marker)});
    },20);`;
  const helperCode = `
    const {spawnHost,superviseHost}=require('./desktop/launch.cjs');
    const {openTags}=require('./desktop/storage.cjs');
    (async()=>{
      const {child,endpointFile,cleanup}=spawnHost(process.execPath,['-e',${JSON.stringify(hostCode)}]);
      console.log('FIXTURE_PID='+child.pid);
      const db=openTags(':memory:'), abort=new AbortController();
      setTimeout(()=>abort.abort(),400);
      try {await superviseHost(child,db,abort.signal,endpointFile);}
      finally {cleanup();db.close();}
    })().catch(e=>{console.error(e);process.exitCode=1;});`;
  const helper = spawn(process.execPath,['-e',helperCode],{cwd:path.join(__dirname,'..'),stdio:['ignore','pipe','pipe']});
  let output='', diagnostic='';
  helper.stdout.on('data',data=>{output+=data;});helper.stderr.on('data',data=>{diagnostic+=data;});
  t.after(async ()=>{
    helper.kill();
    const pid=Number(/FIXTURE_PID=(\d+)/.exec(output)?.[1]);
    if(pid) {
      try {process.kill(pid);} catch {}
      const deadline=Date.now()+1000;
      while(Date.now()<deadline) {
        try {process.kill(pid,0);} catch {break;}
        await new Promise(resolve=>setTimeout(resolve,20));
      }
    }
    fs.rmSync(temp,{recursive:true,force:true,maxRetries:5});
  });
  const [code]=await once(helper,'exit');
  assert.equal(code,0,diagnostic);
  const before=Number(fs.readFileSync(marker,'utf8'));
  let after=before;
  const deadline=Date.now()+2000;
  while(after<=before && Date.now()<deadline) {
    await new Promise(resolve=>setTimeout(resolve,50));
    after=Number(fs.readFileSync(marker,'utf8'));
  }
  assert.ok(before>0 && after>before,'host stderr must not block or fail after helper exit');
});

for (const beforeConnection of [false,true]) test(`stopping the supervisor leaves its host alive ${beforeConnection?'before connection':'after connection'}`, async t => {
  const code = beforeConnection ? 'setInterval(() => {}, 1000)' : `
    const {WebSocketServer} = require('ws');
    const server = new WebSocketServer({host:'127.0.0.1',port:0});
    server.on('listening',() => console.error('DevTools listening on ws://127.0.0.1:'+server.address().port+'/devtools/browser/fixture'));
    server.on('connection',ws => ws.on('message',raw => {
      const message = JSON.parse(raw);
      ws.send(JSON.stringify({id:message.id,result:{targetInfos:[]}}));
      console.log('polled');
    }));`;
  const child = spawn(process.execPath,['-e',code],{cwd:require('node:path').join(__dirname,'..'),stdio:['ignore','pipe','pipe']});
  t.after(() => child.kill()); // Only this disposable fixture, never Codex.
  const db = openTags(':memory:');t.after(() => db.close());
  const abort = new AbortController();
  const run = superviseHost(child,db,abort.signal);
  if (beforeConnection) await new Promise(resolve => setTimeout(resolve,80));
  else await once(child.stdout,'data');
  abort.abort();
  await Promise.race([run,new Promise((_,reject) => {const timer=setTimeout(() => reject(Error('stop stalled')),2000);timer.unref();})]);
  assert.equal(child.exitCode,null);
  assert.equal(child.signalCode,null);
  assert.equal(process.kill(child.pid,0),true);
});
