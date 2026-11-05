const { DatabaseSync } = require('node:sqlite');

function openTags(file) {
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA busy_timeout=3000;
    PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS tags (name TEXT PRIMARY KEY NOT NULL);
    CREATE TABLE IF NOT EXISTS task_tags (
      host TEXT NOT NULL, task TEXT NOT NULL, tag TEXT NOT NULL REFERENCES tags(name),
      PRIMARY KEY(host, task, tag)
    );
  `);
  const create = db.prepare('INSERT OR IGNORE INTO tags VALUES (?)');
  const link = db.prepare('INSERT OR IGNORE INTO task_tags VALUES (?, ?, ?)');
  const unlink = db.prepare('DELETE FROM task_tags WHERE host=? AND task=? AND tag=?');
  const list = db.prepare('SELECT host, task AS id, name AS tag FROM tags LEFT JOIN task_tags ON name=tag ORDER BY name');
  function apply({host, id, add, remove}) {
    if (typeof host !== 'string' || !host.trim() || host.length > 512 ||
        typeof id !== 'string' || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id)) throw Error('无效的任务标识');
    for (const group of [add, remove]) {
      if (!Array.isArray(group) || group.some(s => typeof s !== 'string' || !s.trim() || s !== s.trim() || s.length > 48)) throw Error('每个标签须为 1–48 个字符');
    }
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const name of remove) unlink.run(host, id, name);
      for (const name of add) { create.run(name); link.run(host, id, name); }
      db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
  }
  return { apply, rows: () => list.all(), close: () => db.close() };
}
module.exports = { openTags };
