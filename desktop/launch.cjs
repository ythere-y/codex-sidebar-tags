const { spawn, execFileSync } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createInterface } = require('node:readline');
const { Script } = require('node:vm');
const { setTimeout: sleep } = require('node:timers/promises');
// node:sqlite is flag-gated before 22.13, so refuse the host's bundled Node
// with the documented message instead of a builtin-module stack trace.
const supportedNode = (version = process.versions.node) => {
  const [major, minor] = version.split('.').map(Number);
  return major > 22 || (major === 22 && minor >= 13);
};
if (require.main === module && !supportedNode()) {
  console.error('需要 Node.js 22.13 或以上版本，当前为 ' + process.versions.node + '。');
  process.exit(1);
}
const { openTags, tagsFile } = require('./storage.cjs');

const app = '/Applications/ChatGPT.app/Contents';
const binary = path.join(app, 'MacOS/ChatGPT');
let installExpression;
let projectBridgeExpression;
function loadRenderer() {
  if (!installExpression) {
    const read = name => fs.readFileSync(path.join(__dirname, name), 'utf8');
    const modules = ['sidebar-rows.js', 'resolve-entry.js', 'identity-host.js', 'filter-bar.js', 'identity-ui.js'].map(read).join('\n;\n');
    installExpression = `(() => {\n${modules}\n;\n(${read('renderer.js')})()\n})()`;
  }
  return installExpression;
}
function loadProjectBridge() {
  if (!projectBridgeExpression) {
    const source = fs.readFileSync(path.join(__dirname,'project-row-keys.js'),'utf8');
    // Only the page's own JS world can resolve the identity of an anchorless
    // project list item. Keep all editors, storage and IPC in the isolated world.
    projectBridgeExpression = `(() => {
      document.dispatchEvent(new Event('cst-stop-project-rows'));
      const scan = (${source});
      const refresh = () => scan();
      const verify = event => {
        if (event.target instanceof Element && event.target.matches('[role=listitem], .sidebar-item, [data-sidebar-cycle-item], [data-app-action-sidebar-thread-row]')) scan(event.target);
      };
      const stop = () => {
        document.removeEventListener('cst-verify-project-row', verify, true);
        document.removeEventListener('cst-refresh-project-rows', refresh);
        document.querySelectorAll('[data-cst-project-chat-id],[data-cst-codex-thread-id],[data-cst-chat-id-conflict]').forEach(row => {
          row.removeAttribute('data-cst-project-chat-id');
          row.removeAttribute('data-cst-codex-thread-id');
          row.removeAttribute('data-cst-chat-id-conflict');
        });
      };
      document.addEventListener('cst-verify-project-row', verify, true);
      document.addEventListener('cst-refresh-project-rows', refresh);
      document.addEventListener('cst-stop-project-rows', stop, {once:true});
      refresh();
    })()`;
  }
  return projectBridgeExpression;
}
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
// A destroyed isolated world is reported by name, not by a code, so the one
// retryable CDP failure has to be recognised from the message.
const lostWorld = message => /context with specified id|Cannot find context|[Ee]xecution context was destroyed|target (?:navigated|closed|crashed)|Inspected target navigated/i.test(message);
async function syncWindow(client, state, db, shared) {
  const send = (method,params) => client.send(method,params,state.session);
  const { frameTree } = await send('Page.getFrameTree');
  const frame = frameTree.frame;
  if (!isHost(frame.url)) return;
  // Page.createIsolatedWorld allocates a new world on every call; worldName is
  // only a label. Reuse the one we made, or the renderer would be injected
  // again on every tick and each copy would strip the previous copy's buttons.
  const world = async () => {
    if (state.world == null) {
      const { executionContextId } = await send('Page.createIsolatedWorld',{frameId:frame.id,worldName:'codex-sidebar-tags'});
      state.world = executionContextId;
    }
    return state.world;
  };
  const guard = expression => `location.protocol === 'app:' && location.host === '-' && window === top ? (${expression}) : null`;
  const evaluate = async (expression, pageWorld = false) => {
    const run = async () => {
      const contextId = pageWorld ? undefined : await world();
      const res = await send('Runtime.evaluate',{...(pageWorld ? {} : {contextId}),returnByValue:true,
        expression:guard(expression)});
      if (res.exceptionDetails) {
        const detail = res.exceptionDetails.exception?.description || res.exceptionDetails.text;
        throw Error('任务行增强脚本执行失败：' + String(detail || '未知错误').split('\n')[0]);
      }
      return res.result.value;
    };
    try { return await run(); }
    catch (error) {
      // A navigation or reload discards the world. Make a fresh one and retry
      // once; the renderer reinstalls itself because __cst is gone with it.
      if (pageWorld || state.world == null || !lostWorld(error.message)) throw error;
      state.world = null;
      return run();
    }
  };
  const active = await evaluate('typeof globalThis.__cst !== "undefined"');
  if (!active) {
    await evaluate(loadProjectBridge(), true);
    await evaluate(loadRenderer());
    state.revision = -1;
    state.appliedToken = null;
  }
  const message = await evaluate('globalThis.__cst.poll()');
  if (Number.isSafeInteger(message?.refreshIdentity) && message.refreshIdentity > 0) {
    const request = message.refreshIdentity;
    try {
      await evaluate(loadProjectBridge(), true);
      await evaluate(`globalThis.__cst.identityRefreshed(${request})`);
    } catch (error) {
      await evaluate(`globalThis.__cst.identityRefreshFailed(${request},${JSON.stringify(error.message)})`);
    }
    return;
  }
  if (message && typeof message === 'object' && Number.isSafeInteger(message.token) && message.token !== state.appliedToken) {
    try {
      if (!message.change || typeof message.change !== 'object') throw Error('无效的侧栏更改消息');
      db.apply(message.change);
      state.appliedToken = message.token;
      shared.revision++;
    }
    catch (error) {
      console.error('保存侧栏设置失败：' + error.message);
      await evaluate('globalThis.__cst.fail('+JSON.stringify(message.token)+','+JSON.stringify(error.message)+')');
      return;
    }
  }
  // data_version observes commits from the skill on a separate connection.
  const dataVersion = db.dataVersion();
  const revision = shared.revision;
  if (message || state.revision !== revision || state.dataVersion !== dataVersion) {
    const rows = JSON.stringify(db.rows());
    const identities = JSON.stringify(db.identities());
    const progress = JSON.stringify(db.progressSnapshot());
    const token = JSON.stringify(message?.token ?? null);
    await evaluate(`globalThis.__cst.update(${rows},${token},${identities},${progress})`);
    state.revision = revision;
    state.dataVersion = dataVersion;
  }
  if (!state.reported && await evaluate('globalThis.__cst.count()')) {
    state.reported = true;
    console.log('已在当前窗口的任务标题左侧加入标签入口。');
  }
  if (shared.diagnose) {
    const counts = await evaluate('globalThis.__cst.coverage()');
    const signature = JSON.stringify(counts);
    if (state.coverage !== signature) {
      state.coverage = signature;
      console.log(`当前侧栏会话：${counts.mounted}/${counts.total} 行有标签入口，${counts.identified} 行已确认身份，${counts.gaps} 行缺少挂载位置。`);
    }
  }
}
const endpointIn = text => /DevTools listening on (ws:\/\/127\.0\.0\.1:\d+\/devtools\/browser\/[\w-]+)/.exec(text)?.[1];

function spawnHost(executable, args) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(),'sidebar-tags-host-'));
  const endpointFile = path.join(directory,'startup.log');
  const descriptor = fs.openSync(endpointFile,'wx',0o600);
  let child;
  try {
    // A pipe owned by Tags can block or break after Tags exits. The host keeps
    // its own descriptor; unlinking the file removes it when the host closes it.
    child = spawn(executable,args,{detached:true,stdio:['ignore','ignore',descriptor]});
  } catch (error) {
    fs.rmSync(directory,{recursive:true,force:true});
    throw error;
  } finally { fs.closeSync(descriptor); }
  return {child,endpointFile,cleanup:() => fs.rmSync(directory,{recursive:true,force:true})};
}

async function endpointFromFile(child, file, signal) {
  const descriptor = fs.openSync(file,'r');
  const buffer = Buffer.alloc(8192);
  let offset = 0, pending = '', failure;
  const onError = error => { failure = error; };
  child.on('error',onError);
  try {
    const deadline = Date.now()+18000;
    while (Date.now()<deadline) {
      signal?.throwIfAborted();
      if (failure) throw failure;
      const read = fs.readSync(descriptor,buffer,0,buffer.length,offset);
      if (read) {
        offset += read;
        pending += buffer.toString('utf8',0,read);
        const end = pending.lastIndexOf('\n');
        if (end !== -1) {
          const endpoint = endpointIn(pending.slice(0,end+1));
          if (endpoint) return endpoint;
          pending = pending.slice(end+1);
        }
        pending = pending.slice(-8192);
      } else {
        if (child.exitCode !== null || child.signalCode !== null) throw Error('Codex 在建立调试连接前退出。');
        await sleep(50,null,{signal});
      }
    }
    throw Error('未获得桌面调试连接。请先完全退出 Codex，再次启动。');
  } finally {
    child.off('error',onError);
    fs.closeSync(descriptor);
  }
}

function debugEndpoint(child, signal, file) {
  if (file) return endpointFromFile(child,file,signal);
  return new Promise((resolve,reject) => {
    const reader = createInterface({input:child.stderr});
    const fail = () => finish(Error('未获得桌面调试连接。请先用 ⌘Q 完全退出 ChatGPT，再次启动。'));
    const abort = () => finish(Object.assign(Error('侧栏增强已停止'), {name:'AbortError'}));
    const timer = setTimeout(fail,18000);
    function finish(err,url) {
      clearTimeout(timer); reader.off('line',line); child.off('exit',fail); child.off('error',fail);
      signal?.removeEventListener('abort',abort);
      reader.close();
      child.stderr.resume();
      err ? reject(err) : resolve(url);
    }
    function line(s) {
      const url = endpointIn(s);
      if (url) finish(null,url);
    }
    reader.on('line',line); child.once('exit',fail); child.once('error',fail);
    signal?.addEventListener('abort',abort,{once:true});
    if (signal?.aborted) abort();
  });
}

async function detachWindows(client, states) {
  let failures = 0;
  await Promise.all([...states.values()].map(async state => {
    const guard = expression => `location.protocol === 'app:' && location.host === '-' && window === top ? (${expression}) : null`;
    if (state.world != null) {
      try {
        await client.send('Runtime.evaluate', {contextId:state.world,expression:guard('globalThis.__cst?.stop()'),returnByValue:true},state.session);
      } catch { failures++; }
    }
    try {
      await client.send('Runtime.evaluate', {expression:guard("document.dispatchEvent(new Event('cst-stop-project-rows'))"),returnByValue:true},state.session);
    } catch { failures++; }
    await client.send('Target.detachFromTarget',{sessionId:state.session}).catch(() => {});
  }));
  states.clear();
  return failures;
}
function installSkill(keepInstalled = false) {
  const name = 'organize-sidebar-chats';
  const source = fs.realpathSync(path.join(__dirname, '..', 'skills', name));
  const skills = path.join(process.env.CODEX_HOME || path.join(os.homedir(), '.codex'), 'skills');
  const destination = path.join(skills, name);
  fs.mkdirSync(skills, {recursive:true});
  try {
    fs.symlinkSync(source, destination, 'dir');
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    if (!fs.existsSync(destination) || fs.realpathSync(destination) !== source) {
      const descriptor = path.join(destination, 'SKILL.md');
      if (keepInstalled && fs.existsSync(descriptor) &&
          fs.readFileSync(descriptor).equals(fs.readFileSync(path.join(source, 'SKILL.md')))) return destination;
      throw Error('Skill 安装位置已被占用，请检查 ' + destination);
    }
  }
  return destination;
}
async function main() {
  if (process.argv.includes('--install-skill')) {
    console.log('已安装对话整理 Skill：' + installSkill());
    return;
  }
  const version = checkHost();
  console.log('ChatGPT '+version+' · macOS 侧栏标签');
  if (process.argv.includes('--check')) {
    new Script(loadProjectBridge(), {filename:'project-row-keys.js'});
    new Script(loadRenderer(), {filename:'sidebar-tags-renderer.js'});
    const check = openTags(':memory:');
    try { check.rows(); check.identities(); } finally { check.close(); }
    console.log('预检通过：宿主路径、应用标识、渲染脚本语法、SQLite 表结构。');
    return;
  }
  // Finder-launched hosts can have a different process name from their bundle executable.
  const registered = execFileSync('/usr/bin/lsappinfo', ['find', 'bundleid=com.openai.codex'], {encoding:'utf8'});
  if (registered.trim()) throw Error('请先在 ChatGPT 中按 ⌘Q 完全退出，再运行启动器。');
  try {
    execFileSync('/usr/bin/pgrep',['-x','ChatGPT'],{stdio:'ignore'});
    throw Error('请先在 ChatGPT 中按 ⌘Q 完全退出，再运行启动器。');
  } catch (err) { if (err.status !== 1) throw err; }
  process.umask(0o077);
  try { installSkill(true); } catch (error) { console.error('未能安装对话整理 Skill：' + error.message); }
  const file = tagsFile();
  fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});
  const db = openTags(file);
  const {child,endpointFile,cleanup} = spawnHost(binary,['--remote-debugging-address=127.0.0.1','--remote-debugging-port=0']);
  const controller = new AbortController();
  const stop = () => controller.abort();
  process.once('SIGINT',stop); process.once('SIGTERM',stop);
  try {
    await superviseHost(child,db,controller.signal,endpointFile);
  } finally {
    process.removeListener('SIGINT',stop); process.removeListener('SIGTERM',stop);
    db.close();
    cleanup();
  }
}

async function superviseHost(child, db, signal, endpointFile) {
  let ws, client;
  const states = new Map(), shared = {revision:0,diagnose:process.argv.includes('--diagnose')};
  try {
    const endpoint = await debugEndpoint(child,signal,endpointFile);
    if (endpointFile) fs.unlinkSync(endpointFile);
    ws = new WebSocket(endpoint);
    await Promise.race([once(ws,'open',{signal}),sleep(6000,null,{ref:false,signal}).then(() => { throw Error('连接桌面调试端口超时'); })]);
    if (signal.aborted) return;
    client = new Client(ws);
    console.log('已连接桌面应用，等待可识别的任务或对话。退出应用会同时关闭本次调试端口。');
    let quiet = null;
    while (!signal.aborted && ws.readyState === WebSocket.OPEN) {
      // One slow poll must never end the loop: the app the user is working in
      // only closes when they quit it or interrupt the launcher themselves.
      try {
        const {targetInfos} = await client.send('Target.getTargets');
        const targets = targetInfos.filter(t => t.type === 'page' && isHost(t.url));
        for (const id of states.keys()) if (!targets.some(t => t.targetId === id)) {
          const old = states.get(id);
          await client.send('Target.detachFromTarget',{sessionId:old.session}).catch(() => {});
          states.delete(id);
        }
        for (const target of targets) {
          if (signal.aborted) break;
          let state = states.get(target.targetId);
          try {
            if (!state) {
              const {sessionId} = await client.send('Target.attachToTarget',{targetId:target.targetId,flatten:true});
              state = {session:sessionId, revision:-1, world:null}; states.set(target.targetId,state);
            }
            await syncWindow(client,state,db,shared);
            state.warned = null;
          } catch (e) {
            if (state?.warned !== e.message) console.error('等待窗口重新就绪：'+e.message);
            if (state) state.warned = e.message;
            if (/session/i.test(e.message)) states.delete(target.targetId);
          }
        }
        quiet = null;
      } catch (e) {
        if (quiet !== e.message) {
          quiet = e.message;
          console.error('暂时无法读取桌面窗口列表，继续重试：'+e.message);
        }
      }
      await sleep(650,null,{signal});
    }
    if (!signal.aborted) console.error('调试连接已断开。Codex 仍在运行；完全退出 Codex 才会关闭调试端口。');
  } catch (error) {
    if (!signal.aborted) throw error;
  } finally {
    if (client && ws.readyState === WebSocket.OPEN) {
      const failures = await detachWindows(client,states);
      if (failures) console.error('部分窗口已无法连接；若仍显示标签增强，请在保存工作后重新打开 Codex。');
    }
    ws?.close();
    // The user owns the host. Ending the adapter must never discard its drafts.
    child.unref();
    child.stdout?.unref?.();
    child.stderr?.unref?.();
    if (signal.aborted) console.log('标签增强已移除，Codex 保持运行。完全退出 Codex 才会关闭调试端口。');
  }
}
if (require.main === module) main().catch(e => { console.error(e.message); process.exitCode=1; });
module.exports = { isHost, syncWindow, debugEndpoint, supportedNode, detachWindows, superviseHost, spawnHost };
