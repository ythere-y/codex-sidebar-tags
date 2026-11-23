// Find mounted conversation rows independently of the available identity evidence.
(() => {
  const native = '[data-app-action-sidebar-thread-row]';
  const nativeId = '[data-app-action-sidebar-thread-id]';
  const cycle = '[data-sidebar-cycle-item],.sidebar-item';
  const chat = '[data-sidebar-chatgpt-conversation-key]';
  const title = '[data-thread-title]';
  const trigger = '[data-thread-title-trigger]';
  const sidebar = '[data-app-action-sidebar-scroll],[data-sidebar-navigation-root],[data-app-shell-page-sidebar],[data-sidebar-project-container-id]';
  const owner = [native, nativeId, chat, cycle,'[role="listitem"]','li'].join(',');
  const excluded = '[data-app-action-sidebar-project-row],[data-app-action-sidebar-section-toggle],[data-sidebar-destination],[role="menu"],[role="dialog"],dialog,[aria-hidden="true"],[data-cst-edit]';
  const selector = native + ', :is(' + sidebar + ',' + native + ') :is(' + [title,trigger,chat,nativeId,cycle,'a[href]'].join(',') + ')';
  const observedAttributes = ['data-thread-title','data-thread-title-trigger','href','data-interactive-row-link',
    'data-sidebar-navigation-root','data-app-shell-page-sidebar','data-app-action-sidebar-scroll',
    'data-sidebar-cycle-item','data-sidebar-chatgpt-conversation-key','role','aria-hidden'];

  function isConversationLink(link) {
    if (!link.hasAttribute('href') || link.closest(excluded)) return false;
    let url;
    try { url = new URL(link.getAttribute('href'), 'app://-/'); } catch { return false; }
    return url.protocol === 'app:' && url.host === '-' && !url.username && !url.password &&
      /^(?:(?:\/g\/[^/]+)?\/c|\/local|\/remote)\/[^/]+\/?$/.test(url.pathname);
  }

  function rowFor(seed) {
    // A project or section can itself be a list item containing many sessions.
    // A wrapper is a row only while it encloses a single conversation title.
    const nativeRow = seed.closest(native + ',' + nativeId);
    if (nativeRow) return nativeRow;
    const wrapper = seed.closest(owner);
    if (wrapper && !wrapper.hasAttribute('data-sidebar-project-container-id') &&
        wrapper.querySelectorAll(title).length <= 1 && !wrapper.querySelector('[role="list"],ul,ol')) return wrapper;
    const link = seed.closest('a');
    if (link) return link;
    const area = seed.closest(trigger);
    if (area) return area;
    const parent = seed.parentElement;
    const singleChild = parent && Array.from(parent.children).every(child => child === seed || child.matches('[data-cst-edit]'));
    return singleChild && !parent.matches(sidebar) ? parent : seed;
  }

  function sessionListItem(seed) {
    const item = seed.closest('[role="listitem"],li');
    if (!item || item.querySelector('[role="list"],ul,ol') || seed.closest('[aria-expanded]')) return false;
    if (item.closest('[data-app-action-sidebar-project-list-id],[data-sidebar-project-container-id^="project:"]')) return true;
    const section = item.closest('[data-app-action-sidebar-section-heading]');
    if (!section) return false;
    const heading = section.getAttribute('data-app-action-sidebar-section-heading');
    if (['Pinned','Tasks','Chats'].includes(heading)) return true;
    // A named section may contain rows with different renderers. A sibling
    // conversation establishes the type of this list, regardless of its label.
    return !['Projects','Connections','Agents'].includes(heading) &&
      Boolean(item.parentElement?.querySelector(native + ',' + chat + ',' + title));
  }

  function scan(root) {
    const found = new Map();
    const seeds = Array.from(root.querySelectorAll(selector));
    if (root.matches?.(selector)) seeds.unshift(root);
    for (const seed of seeds) {
      if (seed.closest(excluded)) continue;
      const markedTitle = seed.matches(title);
      if (!markedTitle && seed.querySelector(title)) continue;
      const markedTrigger = seed.matches(trigger);
      let link = seed.closest('a');
      if (markedTrigger && !link) {
        link = Array.from(seed.querySelectorAll('a')).find(isConversationLink) || null;
      }
      if (seed.matches('a') && !markedTitle && !markedTrigger && !isConversationLink(seed)) continue;
      const named = seed.matches(native + ',' + nativeId + ',' + chat);
      if (!markedTitle && !markedTrigger && !named && !link && !sessionListItem(seed)) continue;
      if (!markedTitle && !markedTrigger && (named || seed.matches(cycle)) &&
          (seed.querySelector(trigger) || Array.from(seed.querySelectorAll('a')).some(isConversationLink))) continue;
      if (!markedTitle && !markedTrigger && !named && !link && seed.querySelector('a[href]')) continue;

      const row = rowFor(seed);
      const priority = markedTitle ? 4 : link ? 3 : markedTrigger ? 2 : 1;
      if ((found.get(row)?.priority || 0) >= priority) continue;
      found.set(row, { row, title:seed, link, priority });
    }
    return Array.from(found.values());
  }

  function describe(row) {
    return scan(row).find(entry => entry.row === row) || null;
  }

  // Check independent native witnesses instead of using scan().length as both
  // numerator and denominator. Nested wrappers and a title link count once.
  function unmatchedCount(doc, entries) {
    const evidence = new Set();
    for (const node of doc.querySelectorAll(native + ',' +
        ':is(' + sidebar + ',' + native + ') :is(' + [title, trigger, chat, nativeId, 'a[href]'].join(',') + ')')) {
      if (!node.closest(excluded) && (!node.matches('a') || node.matches(title) || isConversationLink(node))) {
        evidence.add(node);
      }
    }
    const nested = new Set();
    for (const node of evidence) {
      for (let parent = node.parentElement; parent; parent = parent.parentElement) {
        if (evidence.has(parent)) nested.add(parent);
      }
    }
    const covered = new Set(entries.flatMap(entry => [entry.title, entry.link, entry.row]));
    let missing = 0;
    for (const node of evidence) {
      if (nested.has(node) || covered.has(node)) continue;
      missing++;
    }
    return missing;
  }

  globalThis.CodexSidebarRows = {scan, describe, unmatchedCount, selector, observedAttributes};
})();
