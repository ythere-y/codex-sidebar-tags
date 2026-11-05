// Run as a DevTools Snippet in the desktop renderer, or load in the offline fixture.
(() => {
  const previous = window.codexSidebarTagProbe;
  if (previous) previous.stop();

  const prefix = 'data-app-action-sidebar-thread-';
  const rowSelector = '[' + prefix + 'row]';
  const titleSelector = '[data-thread-title]';
  const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  const labels = new Map();
  const badges = new Map();
  let running = true;

  function identity(row) {
    const host = row.getAttribute(prefix + 'host-id');
    const key = row.getAttribute(prefix + 'id') || '';
    if (!host?.trim() || row.getAttribute(prefix + 'kind') !== 'local' || !key.startsWith('local:')) return null;
    const id = key.slice(6);
    return uuid.test(id) ? { id, key: JSON.stringify([host, id]) } : null;
  }

  // A host that clones a rendered row also clones its badge, but not our ownership.
  function removeUnownedBadges() {
    for (const badge of document.querySelectorAll('[data-cst-probe-badge]')) {
      if (badges.get(badge.closest(rowSelector)) !== badge) badge.remove();
    }
  }

  function sync() {
    removeUnownedBadges();
    const wanted = new Set();
    for (const row of document.querySelectorAll(rowSelector)) {
      const label = labels.get(identity(row)?.key);
      if (!label) continue;
      const titles = row.querySelectorAll(titleSelector);
      if (titles.length !== 1 || titles[0].closest(rowSelector) !== row) continue;
      const title = titles[0];
      wanted.add(row);
      let badge = badges.get(row);
      if (!badge) {
        badge = document.createElement('span');
        badge.setAttribute('data-cst-probe-badge', '');
        badge.style.cssText = 'margin-inline:4px;padding:0 5px;border:1px solid currentColor;border-radius:4px;font-size:11px;white-space:nowrap;pointer-events:none';
        badges.set(row, badge);
      }
      if (badge.textContent !== label) badge.textContent = label;
      if (title.nextSibling !== badge) title.after(badge);
    }
    for (const [row, badge] of badges) {
      if (wanted.has(row)) continue;
      badge.remove();
      badges.delete(row);
    }
  }

  function touchesRows(change) {
    if (change.type === 'attributes' || change.target.closest?.(rowSelector)) return true;
    return [...change.addedNodes, ...change.removedNodes].some(node =>
      node.nodeType === 1 && (node.matches(rowSelector) || node.querySelector(rowSelector))
    );
  }
  const observer = new MutationObserver(changes => {
    if (labels.size && changes.some(touchesRows)) sync();
  });
  observer.observe(document.documentElement, {
    subtree: true, childList: true, attributes: true,
    attributeFilter: ['row', 'kind', 'host-id', 'id'].map(key => prefix + key).concat('data-thread-title')
  });

  function report() {
    const rows = [...document.querySelectorAll(rowSelector)];
    const usable = rows.filter(identity);
    const project = usable.filter(row => row.closest('[data-app-action-sidebar-project-list-id]')).length;
    return { rows: rows.length, identifiable: usable.length, insideProjectList: project, skipped: rows.length - usable.length, marked: badges.size };
  }
  function mark(element, expectedId, label) {
    const row = element?.closest?.(rowSelector);
    const target = row && row.ownerDocument === document && row.isConnected && identity(row);
    if (!running || !target || target.id !== expectedId) throw Error('任务 ID 不匹配，或此行不受支持。');
    if (typeof label !== 'string' || !label.trim()) throw Error('请输入测试标签。');
    labels.set(target.key, label.trim());
    sync();
    return report();
  }
  function stop() {
    running = false;
    observer.disconnect();
    for (const badge of badges.values()) badge.remove();
    labels.clear();
    badges.clear();
    removeUnownedBadges();
    if (window.codexSidebarTagProbe === api) delete window.codexSidebarTagProbe;
  }
  const api = { mark, report, stop };
  window.codexSidebarTagProbe = api;
  return report();
})();
