const fs = require('node:fs');
const path = require('node:path');
const { openTags, tagsFile, inspectClassifications, validTask } = require('./storage.cjs');

function sidebarTarget({kind, id, hostId}) {
  if (typeof id !== 'string') throw Error('缺少来源提供的会话 ID');
  if (kind === 'chatgpt' && hostId === undefined) {
    const target = {host:'@chatgpt', id:'chatgpt:' + id.toLowerCase()};
    if (validTask(target.host, target.id)) return target;
  }
  if (kind === 'codex') {
    if (id.startsWith('remote:') && validTask('@codex-cloud', id)) return {host:'@codex-cloud', id};
    if (typeof hostId === 'string' && hostId.trim() === hostId && !/\p{Cc}/u.test(hostId)
        && hostId !== '@chatgpt' && hostId !== '@codex-cloud' && validTask(hostId, id)) {
      return {host:hostId, id};
    }
  }
  throw Error('无法确认会话来源、主机或 ID');
}

function main() {
  if (process.platform !== 'darwin') throw Error('请在运行侧栏插件的 Mac 本机整理对话');
  const command = process.argv[2];
  if (!['inspect', 'apply'].includes(command)) throw Error('用法：organize.cjs inspect|apply，标准输入为 JSON 数组');
  const raw = fs.readFileSync(0, 'utf8');
  if (Buffer.byteLength(raw, 'utf8') > 4 * 1024 * 1024) throw Error('标准输入超出大小限制');
  const batch = JSON.parse(raw);
  if (!Array.isArray(batch) || (command === 'apply' && !batch.length)) throw Error('需要会话数组');
  const fields = ['kind', 'id', 'hostId'];
  if (command === 'apply') fields.push('category', 'tags', 'color', 'expectedColor', 'progress', 'expectedProgress');
  const seen = new Set();
  const items = batch.map(item => {
    if (!item || Object.keys(item).some(key => !fields.includes(key))) throw Error('提交了无法识别的字段');
    const target = sidebarTarget(item);
    const key = JSON.stringify([target.host, target.id]);
    if (seen.has(key)) throw Error('同一批次含有重复的会话标识');
    seen.add(key);
    if (command === 'inspect') return target;
    const {category, tags, color, expectedColor, progress, expectedProgress} = item;
    return {...target, category, tags, color, expectedColor, progress, expectedProgress};
  });
  const file = tagsFile();
  if (command === 'inspect') return inspectClassifications(file, items);
  process.umask(0o077);
  fs.mkdirSync(path.dirname(file), {recursive:true, mode:0o700});
  const db = openTags(file);
  try { return {sessions:db.classify(items)}; } finally { db.close(); }
}

try {
  console.log(JSON.stringify(main()));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
