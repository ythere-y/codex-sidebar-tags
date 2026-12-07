// Run in the main world so committed React row props can supply the ID absent
// from an Electron sidebar link. The editor and storage stay isolated.
(function readProjectRowKeys(onlyRow) {
  const marker = 'data-cst-project-chat-id';
  const codexMarker = 'data-cst-codex-thread-id';
  const conflictMarker = 'data-cst-chat-id-conflict';
  const conflict = Symbol('inconsistent row identity');
  const listItem = '[role="listitem"]';
  const nativeRow = '.sidebar-item,[data-sidebar-cycle-item]';
  const sidebar = '[data-app-action-sidebar-scroll],[data-sidebar-navigation-root],[data-app-shell-page-sidebar]';
  const container = '[data-sidebar-project-container-id]';
  const codex = '[data-app-action-sidebar-thread-row]';
  const prefix = 'chatgpt:conversation:';
  const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
  const normalize = value => typeof value === 'string' && uuid.test(value) ? value.toLowerCase() : null;
  const provisional = value => typeof value === 'string' && value.startsWith('local-chatgpt:') && uuid.test(value.slice(14));
  const boundary = fiber => !fiber || fiber.stateNode?.nodeType || [3, 4, 5, 26, 27].includes(fiber.tag);

  function conversationId(item) {
    return normalize(item?.kind === 'server' || item?.kind === 'pinned' ? item.conversation?.id
      : item?.kind === 'optimistic' ? item.conversationId : null);
  }

  function listRecord(props, key) {
    // SR2c's memoized record is shared by custom sections, pinned and recent.
    // Its version describes the item, including its ID, even when no link exists.
    if (typeof props?.renderContent !== 'function' || !Array.isArray(props.rowVersion)) return null;
    const [,kind,rawId,,conversation] = props.rowVersion;
    if (!['server','pinned','optimistic'].includes(kind) || !key.startsWith(prefix)) return null;
    // A new client chat has a temporary local-chatgpt:<UUID> identity. Its
    // rendered view can supply the server ID once the first sync completes.
    if (kind === 'optimistic' && provisional(rawId)) {
      return key === prefix + rawId && props.item === key ? null : conflict;
    }
    const id = normalize(rawId);
    if (!id || normalize(key.slice(prefix.length)) !== id || props.item !== key) return conflict;
    if (kind !== 'optimistic' && normalize(conversation?.id) !== id) return conflict;
    return id;
  }

  function wrapperId(fiber, project) {
    const children = fiber.memoizedProps?.children;
    if (!children) return null;
    let owner = fiber.return;
    for (let depth = 0; !boundary(owner) && depth < 8; depth++, owner = owner.return) {
      const props = owner.memoizedProps;
      if (!props || !Object.hasOwn(props, 'item')) continue;
      const item = props.item;
      // Without an itemWrapper, SR2c itself renders the listitem div.
      if (typeof item === 'string' && props.itemWrapper == null && props.renderContent) {
        return listRecord(props,item);
      }
      if (props.children !== children) return null;
      if (typeof item !== 'string') return project ? conversationId(item) : null;
      if (!item.startsWith(prefix) || boundary(owner.return)) return null;
      const parent = owner.return.memoizedProps;
      if (owner.type && parent?.itemWrapper === owner.type) return listRecord(parent,item);
      // A linked folder's section wrapper passes its key through a sortable
      // component. The original project item also carries the conversation.
      if (!project || parent?.children !== children || parent.item?.kind !== 'chatgpt') return null;
      const id = conversationId(parent.item.target);
      return id && parent.item.key === item && normalize(item.slice(prefix.length)) === id ? id : conflict;
    }
    return null;
  }

  function viewId(fiber, limit) {
    // The actual ChatGPT row view receives its conversation and ID from its
    // direct server/optimistic owner. Scroll decorations can add host elements
    // below this pair. Never walk into the containing list's own components.
    for (let owner = fiber.return, depth = 0; owner && depth < 48; owner = owner.return, depth++) {
      if ([3,4].includes(owner.tag) || (limit && owner.stateNode === limit)) break;
      const props = owner.memoizedProps;
      if (!props || !Object.hasOwn(props,'conversationOrigin') || !Object.hasOwn(props,'statusState') ||
          !Object.hasOwn(props,'conversationId') || !Object.hasOwn(props,'isGrouped')) continue;
      const parent = owner.return?.memoizedProps;
      if (!parent || !Object.hasOwn(parent,'activeServerConversationId') || !Object.hasOwn(parent,'route') ||
          props.route !== parent.route) return null;
      if (props.stateConversationId != null) {
        if (props.stateConversationId !== parent.conversationId) return conflict;
        if (!provisional(props.stateConversationId)) return normalize(props.stateConversationId);
        if (props.conversationId == null && props.conversation == null) return null;
        const id = normalize(props.conversationId);
        return id && normalize(props.conversation?.id) === id ? id : conflict;
      }
      const id = normalize(props.conversationId);
      return id && parent.conversation === props.conversation && normalize(props.conversation?.id) === id ? id : conflict;
    }
    return null;
  }

  function currentId(row, resolve) {
    const ids = new Set();
    for (const key of Object.keys(row)) {
      if (!key.startsWith('__reactFiber$')) continue;
      const host = row[key];
      if (host?.stateNode !== row) continue;
      // The Fiber attached to the DOM node can be its old alternate. React's
      // host props pointer follows the commit, even if the visible title stays.
      const props = row['__reactProps$' + key.slice('__reactFiber$'.length)];
      if (!props) return null;
      const candidates = [host,host.alternate].filter(fiber => fiber?.stateNode === row && fiber.memoizedProps === props);
      if (!candidates.length) return null;
      for (const fiber of candidates) ids.add(resolve(fiber));
    }
    return ids.size > 1 ? conflict : ids.values().next().value ?? null;
  }

  function codexId(row) {
    const key = row.getAttribute('data-app-action-sidebar-thread-id');
    const host = row.getAttribute('data-app-action-sidebar-thread-host-id');
    if (row.getAttribute('data-app-action-sidebar-thread-kind') !== 'local' || !host?.trim() ||
        !key?.startsWith('local:client-new-thread:') || !normalize(key.slice(24))) return null;
    const limit = row.parentElement?.closest(listItem + ',' + sidebar);
    return currentId(row, fiber => {
      // The shell keeps the client key for list stability after creating the
      // thread. Its owning row component carries the actual conversation ID.
      // Read only that row's committed mapping, retaining the exact host/key.
      for (let owner = fiber.return, depth = 0; owner && depth < 48; owner = owner.return, depth++) {
        if ([3,4].includes(owner.tag) || owner.stateNode === limit) break;
        const props = owner.memoizedProps;
        if (!props || !Object.hasOwn(props,'sidebarThreadKey')) continue;
        if (props.sidebarThreadKey !== key || props.hostId !== host || props.isAeonThread !== false) return conflict;
        return normalize(props.conversationId);
      }
      return null;
    });
  }

  function read(row) {
    if (!row.isConnected || !row.closest(sidebar)) return null;
    if (row.matches(codex)) return codexId(row);
    if (row.closest(codex) || row.querySelector(codex)) return null;
    const isItem = row.matches(listItem);
    if (!isItem && (!row.matches(nativeRow) || row.closest(listItem))) return null;
    const title = row.querySelector('[data-thread-title]');
    if (isItem && ((title && title.closest(listItem) !== row) || row.querySelector(listItem))) return null;
    const project = row.closest(container);
    if (project === row) return null;
    const owned = isItem ? currentId(row, fiber => wrapperId(fiber, project?.getAttribute('data-sidebar-project-container-id')?.startsWith('project:'))) : null;
    const inner = isItem ? (title?.closest(nativeRow) ?? row.querySelector(nativeRow)) : row;
    const view = inner && row.contains(inner) ? currentId(inner, fiber => viewId(fiber,isItem ? row : row.closest(sidebar))) : null;
    if (owned === conflict || view === conflict || (owned && view && owned !== view)) return conflict;
    const id = owned || view;
    if (!id) return null;
    for (const attr of ['data-sidebar-chatgpt-conversation-key','data-pinned-content-tab-drop-key']) {
      const key = row.getAttribute(attr);
      if (key != null && key.toLowerCase() !== prefix + id) return conflict;
    }
    const href = (title?.closest('a[data-interactive-row-link]') ?? row.querySelector('a[data-interactive-row-link]'))?.getAttribute('href');
    if (href != null) {
      let url;
      try { url = new URL(href, 'app://-/'); } catch { return conflict; }
      const linked = /^(?:\/g\/[^/]+)?\/c\/([^/]+)\/?$/.exec(url.pathname);
      if (url.protocol !== 'app:' || url.host !== '-' || url.username || url.password || linked?.[1].toLowerCase() !== id) return conflict;
    }
    return id;
  }

  function refresh(row) {
    const id = read(row);
    const confirmed = typeof id === 'string';
    const target = row.matches(codex) ? codexMarker : marker;
    if (confirmed) {
      if (row.getAttribute(target) !== id) row.setAttribute(target,id);
    } else if (row.hasAttribute(target)) row.removeAttribute(target);
    const obsolete = target === marker ? codexMarker : marker;
    if (row.hasAttribute(obsolete)) row.removeAttribute(obsolete);
    row.toggleAttribute(conflictMarker,id === conflict);
    return Number(confirmed);
  }
  if (arguments.length) {
    return onlyRow?.nodeType === 1 && onlyRow.ownerDocument === document ? refresh(onlyRow) : 0;
  }
  let count = 0;
  for (const row of document.querySelectorAll(':is(' + sidebar + ') :is(' + listItem + ',' + nativeRow + ',' + codex + '),[' + marker + '],[' + codexMarker + '],[' + conflictMarker + ']')) {
    if (row.matches(codex) || row.matches(listItem) || !row.closest(listItem) || row.hasAttribute(marker) || row.hasAttribute(codexMarker) || row.hasAttribute(conflictMarker)) count += refresh(row);
  }
  return count;
})
