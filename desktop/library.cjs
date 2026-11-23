const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { tagsFile, inspectClassifications } = require('./storage.cjs');
const progressColors = require('../skills/organize-sidebar-chats/scripts/progress.json');

function readLibrary(file, index) {
  const {catalog, sessions} = inspectClassifications(file);
  const local = new Map();
  for (const session of sessions) {
    session.title = null;
    if (session.host === 'local') local.set(session.id, session);
  }
  // The local title index is append-only. Remote machines can use the same UUID.
  if (local.size) {
    let data = '';
    try { data = fs.readFileSync(index, 'utf8'); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    for (const line of data.split('\n')) {
      let entry;
      try { entry = JSON.parse(line); } catch { continue; }
      const session = local.get(entry?.id);
      if (session && typeof entry.thread_name === 'string' && entry.thread_name.trim()) {
        session.title = entry.thread_name;
      }
    }
  }
  return {catalog:catalog.map(row => ({...row})), sessions};
}

if (require.main === module) {
  try {
    const home = process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
    const library = readLibrary(tagsFile(), path.join(home, 'session_index.jsonl'));
    library.progressOptions = Object.entries(progressColors).map(([name,color]) => ({name,color}));
    console.log(JSON.stringify(library));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = { readLibrary };
