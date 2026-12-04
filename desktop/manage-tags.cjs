const fs = require('node:fs');
const {openTags, tagsFile, validateTagManagement} = require('./storage.cjs');

function main() {
  const limit = 64 * 1024;
  const buffer = Buffer.alloc(limit + 1);
  let length = 0;
  while (length <= limit) {
    const count = fs.readSync(0, buffer, length, buffer.length - length, null);
    if (!count) break;
    length += count;
    if (length > limit) throw Error('标签管理命令超出 64 KiB 大小限制');
  }
  const command = JSON.parse(new TextDecoder('utf-8', {fatal:true}).decode(buffer.subarray(0, length)));
  // Reject malformed input before opening the database or running migrations.
  validateTagManagement(command);
  const file = tagsFile();
  if (!fs.existsSync(file)) throw Error('尚无可管理的标签');
  const db = openTags(file);
  try { return db.manageTags(command); }
  finally { db.close(); }
}

try {
  console.log(JSON.stringify(main()));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
