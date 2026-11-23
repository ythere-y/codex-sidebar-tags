// Load the same row discovery and recovery modules as the desktop launcher.
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
module.exports = function loadRenderer(window) {
  const source = name => readFileSync(join(__dirname, '../desktop', name), 'utf8');
  window.eval(source('sidebar-rows.js'));
  window.eval(source('resolve-entry.js'));
  window.eval(source('filter-bar.js'));
  return window.eval(source('renderer.js'));
};
