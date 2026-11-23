// Host DOM adapter for the macOS ChatGPT/Codex sidebar (26.1029.61003).
(() => {
  const projectPrefix = 'data-app-action-sidebar-project-';
  const threadPrefix = 'data-app-action-sidebar-thread-';
  const projectRow = '[' + projectPrefix + 'row]';
  const projectList = '[' + projectPrefix + 'list-id]';
  const containerAttr = 'data-sidebar-project-container-id';
  const containerSelector = '[' + containerAttr + ']';
  const sidebar = '[data-app-action-sidebar-scroll],[data-sidebar-navigation-root],[data-app-shell-page-sidebar]';
  const headerSelector = '[data-app-shell-main-titlebar]';
  const codexComposer = '[data-codex-composer-root]';
  const chatComposer = 'form[data-chatgpt-composer]';
  const portalId = 'data-above-composer-conversation-id';
  const excluded = '[inert],[hidden],[aria-hidden="true"],dialog,[role="dialog"],[data-right-panel-composer-overlay-content],[data-browser-sidebar-conversation-id]';
  const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
  const lastActive = new WeakMap();
  const observedAttributes = [
    projectPrefix + 'row', projectPrefix + 'collapsed', projectPrefix + 'id', projectPrefix + 'label', projectPrefix + 'list-id',
    threadPrefix + 'active', threadPrefix + 'title', containerAttr, 'data-sidebar-project-kind',
    'aria-current', 'aria-hidden', 'hidden', 'inert', portalId, 'data-composer-placement',
    'data-app-shell-main-titlebar', 'data-app-shell-page-header', 'data-codex-composer-root', 'data-chatgpt-composer'
  ];
  const anchorsSelector = [projectRow, projectList, containerSelector, headerSelector, codexComposer, chatComposer,
    '[data-app-shell-page-header]', '[' + portalId + ']'].join(',');

  function unique(items) {
    return items.length === 1 ? items[0] : null;
  }

  function visible(node) {
    return !node.closest(excluded);
  }

  function groupFor(row) {
    // The icon *inside* the project button repeats the container ID.
    // Only its surrounding group owns the sibling list of sessions.
    const container = row.parentElement?.closest(containerSelector);
    return container?.getAttribute(containerAttr).startsWith('project:') ? container : null;
  }

  function describe(row) {
    const raw = row.getAttribute(projectPrefix + 'id');
    const name = row.getAttribute(projectPrefix + 'label')?.trim();
    if (!raw?.trim() || !name || /[\x00-\x1f\x7f]/.test(raw)) return null;
    const container = groupFor(row);
    const icon = row.querySelector('[data-sidebar-project-drop-zone="project-icon"]');
    // Codex marks its folder icon with local/remote kind. The ChatGPT project
    // renderer uses the same row component but doesn't set a drop zone.
    const kind = icon?.getAttribute('data-sidebar-project-kind')
      || (container?.matches('[role="listitem"]') && container.getAttribute('data-sidebar-project-kind'))
      || 'chatgpt';
    const id = JSON.stringify([kind, raw]);
    if (id.length > 4096) return null;
    return { id, raw, kind, name, row, container };
  }

  function routeInfo(url) {
    if (url.protocol !== 'app:' || url.host !== '-') return null;
    const path = url.pathname;
    const chat = /^(?:\/g\/([^/]+))?\/c\/([^/]+)\/?$/.exec(path);
    if (chat && uuid.test(chat[2])) return { host:'@chatgpt', id:'chatgpt:' + chat[2], project:chat[1] };
    const local = /^\/local\/([^/]+)\/?$/.exec(path);
    if (local && uuid.test(local[1])) return { host:url.searchParams.get('hostId'), id:local[1] };
    const remote = /^\/remote\/([a-zA-Z0-9_-]{1,160})\/?$/.exec(path);
    return remote ? { host:'@codex-cloud', id:'remote:' + remote[1] } : null;
  }

  function titleLink(row) {
    return row.querySelector('[data-thread-title]')?.closest('a[data-interactive-row-link]');
  }

  function routeProject(row, target, byRaw) {
    if (target.host !== '@chatgpt') return null;
    const href = titleLink(row)?.getAttribute('href');
    if (!href) return null;
    let route;
    try { route = routeInfo(new URL(href, 'app://-/')); } catch { return null; }
    return route?.id === target.id ? byRaw.get(route.project) : null;
  }

  function composerEvidence(doc, target) {
    const chat = target.host === '@chatgpt';
    // The host writes chatgpt:<UUID> for chat and the bare UUID for local Codex.
    const expected = target.id;
    const editors = Array.from(doc.querySelectorAll(chat ? chatComposer : codexComposer)).filter(visible);
    const composer = unique(editors);
    if (editors.length > 1 || composer?.getAttribute('data-composer-placement') === 'home') return null;
    const ports = composer ? Array.from(composer.querySelectorAll('[' + portalId + ']')).filter(visible) : [];
    if (ports.some(port => port.getAttribute(portalId) !== expected)) return null;
    return { composer, confirmed:ports.length > 0 };
  }

  function pageIdentity(doc, rows, membership, chatProjects, projects, known) {
    const url = new URL(doc.URL);
    const route = routeInfo(url);
    // The Electron shell can also use an in-memory router with index.html as
    // its fixed URL. Only explicit navigation evidence can identify a thread.
    if (url.protocol === 'app:' && !route && !['/', '/index.html'].includes(url.pathname)) return null;
    const marked = rows.filter(({ row }) => visible(row) && (
      row.hasAttribute(threadPrefix + 'active')
        ? row.getAttribute(threadPrefix + 'active') === 'true'
        : titleLink(row)?.getAttribute('aria-current') === 'page' || row.getAttribute('aria-current') === 'page'
    ));
    const markedKeys = new Set(marked.map(entry => entry.target.key));
    if (markedKeys.size > 1) return null;
    let selected = marked[0];
    if (route) {
      const matches = ({ target }) => target.id === route.id && (!route.host || route.host === target.host);
      if (selected && !matches(selected)) return null; // midway through navigation
      if (!selected) {
        const matchesRoute = rows.filter(matches);
        if (new Set(matchesRoute.map(entry => entry.target.key)).size > 1) return null;
        selected = matchesRoute[0];
      }
    }
    const previous = lastActive.get(doc);
    const routedTarget = route?.host && { host:route.host, id:route.id, key:JSON.stringify([route.host, route.id]) };
    const target = selected?.target ?? (routedTarget || previous?.target);
    if (!target || (route && (route.id !== target.id || (route.host && route.host !== target.host)))) return null;

    const evidence = composerEvidence(doc, target);
    if (!evidence) return null;
    const { composer, confirmed } = evidence;
    // A collapsed group can unmount the active row. Keep only the previously
    // observed assignment, and only while the editor or explicit route still
    // identifies the same session. Re-expanding must establish membership anew.
    const same = previous?.target.key === target.key;
    const proven = Boolean(routedTarget) || (confirmed && same && composer === previous.composer);
    if (!selected && !proven) return null;
    const sidebarProject = membership.get(selected?.row);
    const urlProject = chatProjects.get(route?.project);
    if (known.get(target.key) === null || (sidebarProject && urlProject && sidebarProject.id !== urlProject.id)) {
      return null;
    }
    let project = sidebarProject ?? urlProject ?? null;
    if (!project && same && proven && previous.project && !known.has(target.key)) {
      project = projects.find(item => item.id === previous.project.id &&
        item.row.getAttribute(projectPrefix + 'collapsed') === 'true') ?? null;
    }
    const header = unique(Array.from(doc.querySelectorAll(headerSelector)).filter(visible));
    const title = selected?.row.querySelector('[data-thread-title]')?.textContent.trim() ?? (same ? previous.title : '');
    return { target, title, project, header:header?.querySelector('[data-app-shell-page-header]') ?? header, composer };
  }

  function scan(doc, rows) {
    const projects = Array.from(doc.querySelectorAll(projectRow))
      .filter(row => row.closest(sidebar) && visible(row)).map(describe).filter(Boolean);
    const byContainer = new Map(), byRaw = new Map(), chatProjects = new Map();
    function record(map, key, project) {
      if (!key) return;
      if (map.has(key) && map.get(key)?.id !== project.id) map.set(key, null);
      else map.set(key, project);
    }
    for (const project of projects) {
      record(byContainer, project.container, project);
      record(byRaw, project.raw, project);
      if (project.kind === 'chatgpt') record(chatProjects, project.raw, project);
    }
    const known = new Map();
    for (const { row, target } of rows) {
      const container = row.closest(containerSelector);
      const list = row.closest(projectList);
      let project = byContainer.get(container);
      if (list) {
        const parent = byRaw.get(list.getAttribute(projectPrefix + 'list-id'));
        if (parent && (!project || parent.id === project.id)) project = parent;
        else if (project?.raw !== list.getAttribute(projectPrefix + 'list-id')) project = null;
      }
      const linked = routeProject(row, target, chatProjects);
      if (project) record(known, target.key, project);
      if (linked) record(known, target.key, linked);
    }
    const membership = new Map();
    for (const { row, target } of rows) {
      const project = known.get(target.key);
      if (project) membership.set(row, project);
    }
    const active = pageIdentity(doc, rows, membership, chatProjects, projects, known);
    if (active) {
      lastActive.set(doc, {
        target:active.target, title:active.title, project:active.project && { id:active.project.id }, composer:active.composer
      });
    } else {
      lastActive.delete(doc);
    }
    return { projects, membership, active };
  }

  globalThis.CodexIdentityHost = { scan, observedAttributes, anchorsSelector };
})();
