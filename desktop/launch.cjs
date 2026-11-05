const { spawn, execFileSync } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createInterface } = require('node:readline');
const { setTimeout: sleep } = require('node:timers/promises');
const { openTags } = require('./storage.cjs');

const app = '/Applications/ChatGPT.app/Contents';
const binary = path.join(app, 'MacOS/ChatGPT');
const source = fs.readFileSync(path.join(__dirname, 'renderer.js'), 'utf8');
const isHost = raw => {
  try { const u = new URL(raw); return u.protocol === 'app:' && u.host === '-' && !u.username && !u.password; }
  catch { return false; }
};
function checkHost() {
  const plist = path.join(app,'Info.plist');
  const read = key => execFileSync('/usr/libexec/PlistBuddy',['-c','Print '+key,plist],{encoding:'utf8'}).trim();
  if (read('CFBundleIdentifier') !== 'com.openai.codex') throw Error('应用标识不符合预期');
  fs.accessSync(binary, fs.constants.X_OK);
  return read('CFBundleShortVersionString');
}
class Client {
  constructor(socket) {
    this.ws = socket; this.pending = new Map(); this.seq = 0;
    socket.addEventListener('message', event => {
      const msg = JSON.parse(event.data);
      const item = this.pending.get(msg.id);
      if (item) msg.error ? item.reject(Error(msg.error.message)) : item.resolve(msg.result);
    });
    socket.addEventListener('close', () => {
      for (const item of this.pending.values()) item.reject(Error('桌面连接已关闭'));
    });
  }
  async send(method, params = {}, sessionId) {
    const id = ++this.seq;
    let timer;
    try {
      return await new Promise((resolve,reject) => {
        this.pending.set(id,{resolve,reject});
        timer = setTimeout(() => reject(Error('桌面连接超时')),4000);
        this.ws.send(JSON.stringify({id,method,params,sessionId}));
      });
    } finally { clearTimeout(timer); this.pending.delete(id); }
  }
}
async function syncWindow(client, state, db, shared) {
  const send = (method,params) => client.send(method,params,state.session);
  const { frameTree } = await send('Page.getFrameTree');
  const frame = frameTree.frame;
  if (!isHost(frame.url)) return;
  const { executionContextId } = await send('Page.createIsolatedWorld',{frameId:frame.id,worldName:'codex-sidebar-tags'});
  const evaluate = async expression => {
    const res = await send('Runtime.evaluate',{contextId:executionContextId,returnByValue:true,
      expression:`location.protocol === 'app:' && location.host === '-' && window === top ? (${expression}) : null`});
    if (res.exceptionDetails) throw Error('任务行增强脚本执行失败');
    return res.result.value;
  };
  const active = await evaluate('typeof globalThis.__cst !== "undefined"');
  if (!active) {
    await evaluate('(' + source + ')()');
    state.revision = -1;
  }
  const message = await evaluate('globalThis.__cst.poll()');
  if (message) {
    try { db.apply(message.change); shared.revision++; }
    catch { await evaluate('globalThis.__cst.fail('+JSON.stringify(message.token)+')'); return; }
  }
  if (message || state.revision !== shared.revision) {
    await evaluate('globalThis.__cst.update('+JSON.stringify(db.rows())+','+JSON.stringify(message?.token ?? null)+')');
    state.revision = shared.revision;
  }
  if (!state.reported && await evaluate('globalThis.__cst.count()')) {
    state.reported = true;
    console.log('已在当前窗口的任务标题左侧加入标签入口。');
  }
}
function debugEndpoint(child) {
  return new Promise((resolve,reject) => {
    const reader = createInterface({input:child.stderr});
    const fail = () => finish(Error('未获得桌面调试连接。请先用 ⌘Q 完全退出 ChatGPT，再次启动。'));
    const timer = setTimeout(fail,18000);
    function finish(err,url) {
      clearTimeout(timer); reader.off('line',line); child.off('exit',fail); child.off('error',fail);
      err ? reject(err) : resolve(url);
    }
    function line(s) {
      const url = /DevTools listening on (ws:\/\/127\.0\.0\.1:\d+\/devtools\/browser\/[\w-]+)\s*$/.exec(s)?.[1];
      if (url) finish(null,url);
    }
    reader.on('line',line); child.once('exit',fail); child.once('error',fail);
  });
}
async function main() {
  const version = checkHost();
  console.log('ChatGPT '+version+' · macOS 侧栏标签');
  if (process.argv.includes('--check')) { console.log('宿主路径、应用标识及 SQLite 模块检查通过。'); return; }
  try {
    execFileSync('/usr/bin/pgrep',['-x','ChatGPT'],{stdio:'ignore'});
    throw Error('请先在 ChatGPT 中按 ⌘Q 完全退出，再运行启动器。');
  } catch (err) { if (err.status !== 1) throw err; }
  process.umask(0o077);
  const dataDir = path.join(os.homedir(),'Library','Application Support','codex-sidebar-tags');
  fs.mkdirSync(dataDir,{recursive:true,mode:0o700});
  const db = openTags(path.join(dataDir,'tags.sqlite'));
  const child = spawn(binary,['--remote-debugging-address=127.0.0.1','--remote-debugging-port=0'],{stdio:['ignore','ignore','pipe']});
  let ws, stopped = false;
  const stop = () => { stopped = true; child.kill('SIGTERM'); };
  process.once('SIGINT',stop); process.once('SIGTERM',stop);
  try {
    ws = new WebSocket(await debugEndpoint(child));
    await Promise.race([once(ws,'open'),sleep(6000,null,{ref:false}).then(() => { throw Error('连接桌面调试端口超时'); })]);
    const client = new Client(ws), states = new Map(), shared = { revision: 0 };
    console.log('已连接桌面应用，等待可识别的本地任务。退出应用会同时关闭本次调试端口。');
    while (!stopped && ws.readyState === WebSocket.OPEN) {
      const {targetInfos} = await client.send('Target.getTargets');
      const targets = targetInfos.filter(t => t.type === 'page' && isHost(t.url));
      for (const id of states.keys()) if (!targets.some(t => t.targetId === id)) {
        const old = states.get(id);
        await client.send('Target.detachFromTarget',{sessionId:old.session}).catch(() => {});
        states.delete(id);
      }
      for (const target of targets) {
        let state = states.get(target.targetId);
        try {
          if (!state) {
            const {sessionId} = await client.send('Target.attachToTarget',{targetId:target.targetId,flatten:true});
            state = {session:sessionId, revision:-1}; states.set(target.targetId,state);
          }
          await syncWindow(client,state,db,shared);
          state.warned = false;
        } catch (e) {
          if (!state?.warned) console.error('等待窗口重新就绪：'+e.message);
          if (state) state.warned = true;
          if (/session/i.test(e.message)) states.delete(target.targetId);
        }
      }
      await sleep(650);
    }
  } finally {
    ws?.close();
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
    db.close();
  }
}
if (require.main === module) main().catch(e => { console.error(e.message); process.exitCode=1; });
module.exports = { isHost, syncWindow, debugEndpoint };
