// Resolve an anchorless row only after the user explicitly opens that conversation.
// The short-lived binding is valid only while the host identifies it as active.
(() => {
  const active = '[aria-current="page"],[data-app-action-sidebar-thread-active="true"]';
  const portal = 'data-above-composer-conversation-id';
  const hidden = '[hidden],[inert],[aria-hidden="true"],dialog,[data-right-panel-composer-overlay-content],[data-browser-sidebar-conversation-id]';
  const sourceAttributes = ['data-sidebar-chatgpt-conversation-key', 'data-pinned-content-tab-drop-key',
    'data-app-action-sidebar-thread-id', 'data-app-action-sidebar-thread-host-id', 'data-app-action-sidebar-thread-kind'];
  const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

  function create({describe, identity, fromHref, onResolved, canNavigate, refresh}) {
    let opened, binding;
    function snapshot(row) {
      if (!row.isConnected) return null;
      const entry = describe(row);
      if (!entry) return null;
      // Native source attributes identify the original row even when absent.
      // Generated bridge markers are deliberately excluded: retry refreshes them.
      const sources = sourceAttributes.map(name => {
        const node = entry.title.closest('[' + name + ']');
        return {node, name, value:node?.getAttribute(name)};
      });
      return { row, parent:row.parentElement, title:entry.title, text:entry.title.textContent,
        link:entry.link, href:entry.link?.getAttribute('href'), sources };
    }
    function unchanged(before) {
      const now = snapshot(before.row);
      return now && now.parent === before.parent && now.title === before.title && now.text === before.text &&
        now.link === before.link && now.href === before.href && before.sources.every(({node,name,value}) =>
          now.title.closest('[' + name + ']') === node && node?.getAttribute(name) === value);
    }
    function selected({row, title, link}) {
      return [row, title, link, title.closest(active)].some(el => el && row.contains(el) && el.matches(active));
    }
    function pageTarget(row) {
      const route = fromHref(document.URL);
      if (!route && !['/', '/index.html'].includes(location.pathname)) return null;
      // A shell can keep index.html in the URL. A visible primary composer's
      // committed ID is sufficient there; Codex also needs an explicit host.
      const editors = Array.from(document.querySelectorAll('form[data-chatgpt-composer],[data-codex-composer-root]'))
        .filter(el => !el.closest(hidden));
      if (editors.length > 1 || editors[0]?.dataset.composerPlacement === 'home') return null;
      const composer = editors[0];
      const ids = new Set(Array.from(composer?.querySelectorAll('[' + portal + ']') || [])
        .filter(el => !el.closest(hidden)).map(el => el.getAttribute(portal)));
      if (ids.size > 1) return null;
      const [id] = ids;
      if (composer && route && (route.host === '@chatgpt') !== composer.matches('form[data-chatgpt-composer]')) return null;
      if (!ids.size) return route;
      if (route) return route.id === id ? route : null;
      if (composer.matches('form[data-chatgpt-composer]') && id.startsWith('chatgpt:') && uuid.test(id.slice(8))) {
        return fromHref('/c/' + id.slice(8));
      }
      const host = row.closest('[data-app-action-sidebar-thread-host-id]')?.getAttribute('data-app-action-sidebar-thread-host-id');
      if (host && composer.matches('[data-codex-composer-root]') && uuid.test(id)) {
        return fromHref('/local/' + id + '?hostId=' + encodeURIComponent(host));
      }
      return null;
    }
    function target(row) {
      if (binding?.before.row !== row) return null;
      if (canNavigate(row) && unchanged(binding.before) && selected(binding.before) && pageTarget(row)?.key === binding.target.key) {
        return binding.target;
      }
      binding = null;
      return null;
    }
    function close(focus = false) {
      if (!opened) return;
      const {panel, button, timer, interrupt} = opened;
      clearInterval(timer);
      document.removeEventListener('pointerdown', interrupt, true);
      document.removeEventListener('keydown', interrupt, true);
      opened = null;
      panel.remove();
      if (focus && button.isConnected) button.focus();
    }
    function open(row, button) {
      close();
      const before = snapshot(row);
      if (!before) return;
      const panel = document.createElement('dialog');
      panel.dataset.cstEditor = '';
      panel.setAttribute('aria-label','打开对话以编辑标签');
      const form = document.createElement('form');
      const heading = document.createElement('h2');
      heading.textContent = '编辑标签';
      const status = document.createElement('div');
      status.setAttribute('role','status');
      status.textContent = '需要打开这条对话，才能读取它的会话标识。';
      const footer = document.createElement('footer');
      const cancel = document.createElement('button'), resolve = document.createElement('button');
      cancel.type = resolve.type = 'button';
      cancel.textContent = '取消';
      resolve.textContent = '打开对话并编辑';
      cancel.onclick = () => close(true);
      footer.append(cancel, resolve);
      form.append(heading,status,footer);
      panel.append(form);
      document.body.append(panel);
      const bounds = button.getBoundingClientRect();
      panel.style.left = Math.max(8,Math.min(bounds.left,innerWidth - 312)) + 'px';
      panel.style.top = Math.max(8,Math.min(bounds.bottom + 6,innerHeight - 168)) + 'px';
      panel.addEventListener('cancel',e => { e.preventDefault(); close(true); });
      panel.addEventListener('keydown',e => {
        e.stopPropagation();
        if (e.key === 'Escape') close(true);
      });
      function interrupt(event) {
        if (!panel.contains(event.target)) close();
      }
      const session = opened = {panel,button,interrupt};
      if (panel.showModal) panel.showModal(); else panel.open = true;

      const blockedMessage = '会话标识还未一致。请等待列表更新后点击重新识别。';
      let retry = !canNavigate(row);
      if (retry) { status.textContent = blockedMessage; resolve.textContent = '重新识别'; }
      let activated = false;
      const previousKeys = new Set();
      function attempt() {
        if (!unchanged(before)) {
          status.textContent = '侧栏已更新，请关闭后重新点击该对话的「+」。';
          resolve.disabled = true;
          return;
        }
        const finish = resolved => {
          if (resolved) binding = {before, target:resolved};
          close();
          onResolved(row,button);
        };
        if (identity(row)) return finish();
        if (!canNavigate(row)) {
          status.textContent = blockedMessage;
          resolve.textContent = '重新识别';
          retry = true;
          return;
        }
        const href = before.link?.getAttribute('href');
        if (href != null && (!href || !fromHref(href))) {
          status.textContent = '无法确认此链接指向的会话。请手动打开对话后重试。';
          return;
        }
        const wasSelected = selected(before);
        const initial = pageTarget(row);
        if (!activated || !wasSelected || !initial) {
          previousKeys.add(initial?.key);
          previousKeys.add(fromHref(document.URL)?.key);
        }
        // A previous click can select this row before its composer loads.
        // Retrying must not turn that old page into evidence for this row.
        const activation = {wasSelected:wasSelected && !activated, previousKeys:new Set(previousKeys)};
        const started = Date.now();
        const check = () => {
          if (opened !== session) return;
          if (!unchanged(before)) { close(); return; }
          if (identity(row)) return finish();
          if (!canNavigate(row)) {
            clearInterval(session.timer);
            status.textContent = blockedMessage;
            resolve.disabled = false;
            resolve.textContent = '重新识别';
            retry = true;
            return;
          }
          const current = pageTarget(row);
          // While navigation settles the sidebar may already select the new
          // row while the URL or composer still belongs to the previous one.
          if (current && selected(before) && (activation.wasSelected || !activation.previousKeys.has(current.key))) return finish(current);
          if (Date.now() - started >= 5000) {
            clearInterval(session.timer);
            status.textContent = '尚未确认该会话的标识。请等待对话加载后重试。';
            resolve.disabled = false;
            resolve.textContent = '重新识别';
            retry = true;
          }
        };
        if (!wasSelected || !initial) {
          // Use only the native title/link. Opening a label must never trigger
          // neighboring archive, pin, context menu or delete controls.
          const trigger = before.link || before.title;
          if (trigger.closest('a[href]') && !fromHref(trigger.closest('a[href]').getAttribute('href'))) {
            status.textContent = '无法确认此链接指向的会话。请手动打开对话后重试。';
            return;
          }
          if (panel.close && panel.show) { panel.close(); panel.show(); }
          activated = true;
          trigger.click();
        }
        resolve.disabled = true;
        status.textContent = '正在等待这条对话的会话标识…';
        document.addEventListener('pointerdown', interrupt, true);
        document.addEventListener('keydown', interrupt, true);
        session.timer = setInterval(check,100);
        check();
      }
      resolve.onclick = () => {
        if (!retry || !refresh || !unchanged(before)) return attempt();
        // The main-world bridge can be stale or gone while the isolated
        // editor survives. Ask the launcher to reinstall it before reading IDs.
        resolve.disabled = true;
        status.textContent = '正在重新读取会话标识…';
        Promise.resolve().then(() => refresh(row)).then(() => {
          if (opened !== session) return;
          resolve.disabled = false;
          attempt();
        }, error => {
          if (opened !== session) return;
          resolve.disabled = false;
          resolve.textContent = '重新识别';
          status.textContent = error?.message || '无法重新读取会话标识，请重试。';
        });
      };
      resolve.focus();
    }
    return {open, close, target, stop() { close(); binding = null; }};
  }
  globalThis.CodexResolveEntry = {create};
})();
