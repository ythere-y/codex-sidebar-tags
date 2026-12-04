const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const progressColors = require('./progress.json');
const legacyProgress = new Map([
  ['待下一步', '进行中'], ['受阻', '阻塞'], ['待反馈', '阻塞'],
  ['待验收', '等验证'], ['已有结论', '完成'], ['已完成', '完成'],
]);

function canonicalProgress(value) {
  return legacyProgress.get(value) ?? value;
}

// The read-only library can open before the launcher migrates the database.
function progressRow(row) {
  if (row) row.progress = canonicalProgress(row.progress);
  return row;
}

const tagsFile = () => path.join(os.homedir(), 'Library', 'Application Support', 'codex-sidebar-tags', 'tags.sqlite');

function validTask(host, id) {
  if (typeof host !== 'string' || !host.trim() || host.trim() !== host || host.length > 512 || /\p{Cc}/u.test(host) || typeof id !== 'string') return false;
  const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
  if (host === '@chatgpt' && id.startsWith('chatgpt:')) return uuid.test(id.slice(8));
  if (host === '@codex-cloud' && id.startsWith('remote:')) return /^remote:[A-Za-z0-9_-]{1,160}$/.test(id);
  return uuid.test(id);
}

function checkColor(color) {
  if (color !== null && (typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color))) {
    throw Error('颜色须为六位十六进制色值');
  }
}

function validText(value, limit) {
  return typeof value === 'string' && value.trim() !== '' && value.length <= limit && !/\p{Cc}/u.test(value);
}

function validTag(name) {
  return typeof name === 'string' && name.length > 0 && name.length <= 48 && name.trim() === name && !/\p{Cc}/u.test(name);
}

function validateTagManagement(command) {
  if (!command || typeof command !== 'object' || Array.isArray(command)) throw Error('需要标签管理命令');
  const fields = command.action === 'rename' ? ['action', 'name', 'newName']
    : command.action === 'delete' ? ['action', 'names'] : null;
  if (!fields) throw Error('未知的标签管理操作');
  if (Object.keys(command).some(key => !fields.includes(key))) throw Error('标签管理命令含有无法识别的字段');
  const names = command.action === 'rename' ? [command.name, command.newName] : command.names;
  if (!Array.isArray(names) || !names.length || names.some(name => !validTag(name))) {
    throw Error('每个标签须为 1–48 个字符，且不能含控制符或首尾空白');
  }
  if (command.action === 'delete' && new Set(names).size !== names.length) throw Error('删除列表含有重复标签');
}

function checkDatabasePath(file) {
  if (file === ':memory:' || file === '') return false;
  const dir = path.dirname(file);
  if (fs.lstatSync(dir, {throwIfNoEntry:false})?.isSymbolicLink() ||
      fs.lstatSync(file, {throwIfNoEntry:false})?.isSymbolicLink()) {
    throw Error('数据库路径不能为符号链接');
  }
  for (const suffix of ['-wal', '-shm', '-journal']) {
    if (fs.lstatSync(file + suffix, {throwIfNoEntry:false})?.isSymbolicLink()) {
      throw Error('数据库附属文件不能为符号链接');
    }
  }
  return true;
}

function tightenPermissions(file) {
  const dir = path.dirname(file);
  if (path.basename(dir) === 'codex-sidebar-tags') {
    try { fs.chmodSync(dir, 0o700); } catch {}
  }
  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    if (fs.lstatSync(file + suffix, {throwIfNoEntry:false})?.isFile()) {
      try { fs.chmodSync(file + suffix, 0o600); } catch {}
    }
  }
}

// Preview also works before the first launch and on a membership-only database.
function inspectClassifications(file, targets) {
  checkDatabasePath(file);
  if (!fs.statSync(file, {throwIfNoEntry:false})) return {catalog:[], sessions:(targets ?? []).map(target => ({...target, tags:[], color:null}))};
  const db = new DatabaseSync(file, {readOnly:true});
  try {
    db.exec('BEGIN');
    const tables = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(row => row.name));
    const catalog = tables.has('tag_colors')
      ? db.prepare('SELECT name, color FROM tags LEFT JOIN tag_colors ON tag=name ORDER BY name').all()
      : tables.has('tags') ? db.prepare('SELECT name, NULL AS color FROM tags ORDER BY name').all() : [];
    const tags = tables.has('task_tags') && db.prepare('SELECT tag FROM task_tags WHERE host=? AND task=? ORDER BY tag');
    const color = tables.has('session_colors') && db.prepare('SELECT color FROM session_colors WHERE host=? AND id=?');
    const progress = tables.has('session_progress') && db.prepare('SELECT progress FROM session_progress WHERE host=? AND id=?');
    if (targets === undefined) {
      const sources = [];
      if (tags) sources.push('SELECT host, task AS id FROM task_tags');
      if (color) sources.push('SELECT host, id FROM session_colors');
      if (progress) sources.push('SELECT host, id FROM session_progress');
      targets = sources.length ? db.prepare('SELECT DISTINCT host, id FROM (' + sources.join(' UNION ALL ') + ') ORDER BY host, id').all() : [];
    }
    const sessions = targets.map(({host,id}) => ({
      host, id, tags:tags ? tags.all(host, id).map(row => row.tag) : [],
      color:color ? color.get(host, id)?.color ?? null : null,
      ...(progress && progressRow(progress.get(host, id))),
    }));
    return {catalog, sessions};
  } finally { db.close(); }
}

function openTags(file) {
  const onDisk = checkDatabasePath(file);
  const db = new DatabaseSync(file);
  try {
    db.exec(`
      PRAGMA busy_timeout=3000;
      PRAGMA journal_mode=WAL;
      PRAGMA foreign_keys=ON;
      CREATE TABLE IF NOT EXISTS tags (name TEXT PRIMARY KEY NOT NULL);
      CREATE TABLE IF NOT EXISTS tag_colors (
        tag TEXT PRIMARY KEY NOT NULL REFERENCES tags(name), color TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS task_tags (
        host TEXT NOT NULL, task TEXT NOT NULL, tag TEXT NOT NULL REFERENCES tags(name),
        PRIMARY KEY(host, task, tag)
      );
      CREATE TABLE IF NOT EXISTS project_identities (
        key TEXT PRIMARY KEY NOT NULL, color TEXT, icon TEXT,
        CHECK(color IS NOT NULL OR icon IS NOT NULL)
      );
      CREATE TABLE IF NOT EXISTS session_colors (
        host TEXT NOT NULL, id TEXT NOT NULL, color TEXT NOT NULL, PRIMARY KEY(host, id)
      );
      CREATE TABLE IF NOT EXISTS session_progress (
        host TEXT NOT NULL, id TEXT NOT NULL, progress TEXT NOT NULL, PRIMARY KEY(host, id)
      );
    `);
    if (onDisk) tightenPermissions(file);
  } catch (error) {
    db.close();
    throw error;
  }
  const create = db.prepare('INSERT OR IGNORE INTO tags VALUES (?)');
  const link = db.prepare('INSERT OR IGNORE INTO task_tags VALUES (?, ?, ?)');
  const unlink = db.prepare('DELETE FROM task_tags WHERE host=? AND task=? AND tag=?');
  const list = db.prepare(`SELECT host, task AS id, name AS tag, tag_colors.color AS tagColor
    FROM tags LEFT JOIN task_tags ON tags.name=task_tags.tag
    LEFT JOIN tag_colors ON tags.name=tag_colors.tag ORDER BY tags.name`);
  const setTagColor = db.prepare(`INSERT INTO tag_colors(tag, color) VALUES (?, ?)
    ON CONFLICT(tag) DO UPDATE SET color=excluded.color`);
  const clearTagColor = db.prepare('DELETE FROM tag_colors WHERE tag=?');
  const setProject = db.prepare(`INSERT INTO project_identities(key, color, icon) VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET color=excluded.color, icon=excluded.icon`);
  const getProject = db.prepare('SELECT color, icon FROM project_identities WHERE key=?');
  const clearProject = db.prepare('DELETE FROM project_identities WHERE key=?');
  const listProjects = db.prepare('SELECT key, color, icon FROM project_identities ORDER BY key');
  const setSession = db.prepare(`INSERT INTO session_colors(host, id, color) VALUES (?, ?, ?)
    ON CONFLICT(host, id) DO UPDATE SET color=excluded.color`);
  const clearSession = db.prepare('DELETE FROM session_colors WHERE host=? AND id=?');
  const listSessions = db.prepare('SELECT host, id, color FROM session_colors ORDER BY host, id');
  const getSession = db.prepare('SELECT color FROM session_colors WHERE host=? AND id=?');
  const version = db.prepare('PRAGMA data_version');
  const getProgress = db.prepare('SELECT progress FROM session_progress WHERE host=? AND id=?');
  const listProgress = db.prepare('SELECT host, id, progress FROM session_progress ORDER BY host,id');
  const setProgress = db.prepare(`INSERT INTO session_progress VALUES (?,?,?)
    ON CONFLICT(host,id) DO UPDATE SET progress=excluded.progress`);
  const clearProgress = db.prepare('DELETE FROM session_progress WHERE host=? AND id=?');
  const findTag = db.prepare('SELECT name FROM tags WHERE name=?');
  const insertTag = db.prepare('INSERT INTO tags(name) VALUES (?)');
  const renameLinks = db.prepare('UPDATE task_tags SET tag=? WHERE tag=?');
  const renameTagColor = db.prepare('UPDATE tag_colors SET tag=? WHERE tag=?');
  const deleteLinks = db.prepare('DELETE FROM task_tags WHERE tag=?');
  const deleteTag = db.prepare('DELETE FROM tags WHERE name=?');

  transaction(() => {
    const rename = db.prepare('UPDATE session_progress SET progress=? WHERE progress=?');
    for (const [oldName, name] of legacyProgress) rename.run(name, oldName);
  });

  function saveProgress(host, id, progress, expected) {
    if (progress === undefined && expected === undefined) return {};
    progress = canonicalProgress(progress);
    expected = canonicalProgress(expected);
    if (progress !== null && (typeof progress !== 'string' || !Object.hasOwn(progressColors, progress)))
      throw Error('无效的进度，可选值：' + Object.keys(progressColors).join('、'));
    if (expected !== undefined && expected !== null && (typeof expected !== 'string' || !Object.hasOwn(progressColors, expected)))
      throw Error('无效的原进度');
    const current = canonicalProgress(getProgress.get(host, id)?.progress) ?? null;
    if (current === progress) return {progress:current, progressChanged:false};
    if (expected !== undefined && expected !== current) return {progress:current, progressChanged:false, progressConflict:true};
    if (progress === null) clearProgress.run(host, id);
    else setProgress.run(host, id, progress);
    return {progress, progressChanged:true};
  }

  function transaction(write) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = write();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      // A failing ROLLBACK must not replace the error that caused it, and must
      // not leave the transaction open for every later save.
      try { db.exec('ROLLBACK'); } catch {}
      throw error;
    }
  }

  function classify(changes) {
    return transaction(() => changes.map(({host, id, category, tags = [], color, expectedColor, progress, expectedProgress}) => {
      if (!validTask(host, id)) throw Error('无效的任务标识');
      if (!Array.isArray(tags)) throw Error('tags 须为数组');
      const names = [...new Set(category === undefined ? tags : [category, ...tags])];
      if (names.some(name => !validTag(name) || !validText(name, 48))) throw Error('标签须为 1–48 个字符');
      if (color !== undefined) {
        if (color === null) throw Error('会话颜色须为六位十六进制色值');
        checkColor(color);
      }
      if (expectedColor !== undefined) {
        if (color === undefined) throw Error('重新配色时需要指定颜色');
        checkColor(expectedColor);
      }
      if (!names.length && color === undefined && progress === undefined) throw Error('请提供分类、标签、颜色或进度');

      const addedTags = [];
      for (const name of names) {
        const created = create.run(name).changes;
        if (created && name === category && color) setTagColor.run(name, color);
        if (link.run(host, id, name).changes) addedTags.push(name);
      }
      const previous = getSession.get(host, id)?.color ?? null;
      let saved = previous;
      // Compare inside the same write transaction that links the tags.
      if (color && previous?.toLowerCase() !== color.toLowerCase()
          && (previous?.toLowerCase() ?? null) === (expectedColor?.toLowerCase() ?? null)) {
        setSession.run(host, id, color);
        saved = color;
      }
      const expected = progress !== undefined && expectedProgress === undefined ? null : expectedProgress;
      return {host, id, addedTags, color:saved, colorChanged:saved !== previous, ...saveProgress(host, id, progress, expected)};
    }));
  }

  function manageTags(command) {
    validateTagManagement(command);
    return transaction(() => {
      const names = command.action === 'rename' ? [command.name] : command.names;
      // Read existence and conflicts while holding the write lock, so another
      // connection cannot create a destination or remove a source in between.
      for (const name of names) {
        if (!findTag.get(name)) throw Error('标签不存在：' + name);
      }
      if (command.action === 'rename') {
        const {name, newName} = command;
        if (name === newName) return {renamed:{from:name, to:newName}, affectedLinks:0};
        if (findTag.get(newName)) throw Error('标签已存在：' + newName);
        // Existing schemas have immediate foreign keys without ON UPDATE
        // CASCADE. Create the destination before moving its links and color.
        insertTag.run(newName);
        const affectedLinks = renameLinks.run(newName, name).changes;
        renameTagColor.run(newName, name);
        deleteTag.run(name);
        return {renamed:{from:name, to:newName}, affectedLinks};
      }
      let affectedLinks = 0;
      for (const name of names) {
        affectedLinks += deleteLinks.run(name).changes;
        clearTagColor.run(name);
        deleteTag.run(name);
      }
      return {deleted:[...names], affectedLinks};
    });
  }

  function patchProject(change) {
    const { key } = change;
    const hasColor = Object.hasOwn(change, 'color');
    const hasIcon = Object.hasOwn(change, 'icon');
    if (!validText(key, 4096)) throw Error('无效的项目标识');
    if (!hasColor && !hasIcon) throw Error('缺少项目颜色或图标');
    if (hasColor) checkColor(change.color);
    if (hasIcon && change.icon !== null && !validText(change.icon, 64)) throw Error('无效的项目图标');
    transaction(() => {
      const current = getProject.get(key);
      const color = hasColor ? change.color : current?.color ?? null;
      const icon = hasIcon ? change.icon : current?.icon ?? null;
      if (color === null && icon === null) clearProject.run(key);
      else setProject.run(key, color, icon);
    });
  }

  function apply(change) {
    if (change.type === 'projectIdentity') return patchProject(change);
    const { host, id, add, remove, tagColors = [], expectedTags } = change;
    if (!validTask(host, id)) throw Error('无效的任务标识');
    if (change.type === 'sessionColor') {
      checkColor(change.color);
      if (change.color === null) clearSession.run(host, id);
      else setSession.run(host, id, change.color);
      return;
    }
    if (change.type !== undefined) throw Error('未知的更改类型');
    for (const group of [add, remove]) {
      if (!Array.isArray(group) || group.some(name => !validTag(name))) throw Error('每个标签须为 1–48 个字符');
    }
    if (expectedTags !== undefined && (!Array.isArray(expectedTags) || [...expectedTags].some(name => !validTag(name)))) {
      throw Error('无效的原标签列表');
    }
    if (!Array.isArray(tagColors)) throw Error('无效的标签颜色列表');
    for (const item of tagColors) {
      if (!validTag(item?.tag)) throw Error('无效的标签名');
      checkColor(item.color);
    }
    transaction(() => {
      if (expectedTags?.some(name => !findTag.get(name))) {
        throw Error('标签列表已更改，请重新打开编辑器。');
      }
      const result = saveProgress(host, id, change.progress, change.expectedProgress);
      if (result.progressConflict) throw Error('进度已在另一处更新，请重新打开编辑器');
      for (const name of remove) unlink.run(host, id, name);
      for (const name of add) { create.run(name); link.run(host, id, name); }
      for (const {tag, color} of tagColors) {
        if (color === null) clearTagColor.run(tag);
        else setTagColor.run(tag, color);
      }
    });
  }
  return {
    apply, classify, manageTags,
    dataVersion: () => version.get().data_version,
    rows: () => list.all(),
    identities: () => ({ projects:listProjects.all(), sessions:listSessions.all() }),
    progressSnapshot: () => ({colors:progressColors, sessions:listProgress.all().map(progressRow)}),
    close: () => db.close(),
  };
}
module.exports = { openTags, tagsFile, inspectClassifications, validTask, validateTagManagement };
