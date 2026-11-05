// Evaluated as a function in an isolated world of the desktop app's main frame.
(function installSidebarTags() {
  if (globalThis.__cst) return;
  const prefix = 'data-app-action-sidebar-thread-';
  const rowSel = '[' + prefix + 'row]';
  const scrollSel = '[data-app-action-sidebar-scroll]';
  const key = (host, id) => JSON.stringify([host, id]);
  const owners = new Map();
  const bars = new Map();
  let labels = new Map(), names = [], filter = '', editor, pending, seq = 0;
  function element(tag, text) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    return node;
  }
  function identity(row) {
    if (!row.matches(rowSel) || row.getAttribute(prefix + 'kind') !== 'local') return;
    const id = /^local:([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})$/i.exec(row.getAttribute(prefix + 'id'))?.[1];
    const host = row.getAttribute(prefix + 'host-id');
    if (id && host?.trim()) return { host, id, key: key(host, id) };
  }
  const style = element('style');
  style.textContent = `
    [data-cst-edit]{font:inherit;font-size:11px;color:inherit;border:1px solid currentColor;border-radius:6px;padding:0 4px;margin-inline:4px;cursor:pointer;background:transparent;flex:none;max-width:10em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    [data-cst-hidden]{display:none!important}
    [data-cst-bar]{display:block;margin:4px 8px;font:inherit;font-size:12px;max-width:90%;color:inherit;background:Canvas}
    [data-cst-editor]{position:fixed;inset:auto;margin:0;padding:14px;border:1px solid GrayText;border-radius:10px;color:CanvasText;background:Canvas;z-index:2147483647;font:14px/1.5 system-ui;width:min(260px,90vw);max-height:75vh;overflow:auto}
    [data-cst-editor] strong,[data-cst-editor] label{display:block}
    [data-cst-editor] input[type=text]{box-sizing:border-box;width:100%;border:1px solid GrayText;margin:8px 0;padding:4px;background:Field;color:FieldText}
    [data-cst-editor] button{margin-inline-end:8px;cursor:pointer;padding:2px 6px}
  `;
  document.head.append(style);
  function closeEditor(focus = false) {
    if (!editor) return;
    const { panel, button } = editor;
    editor = null;
    panel.remove();
    if (focus && button.isConnected) button.focus();
  }
  function edit(row, button) {
    if (pending) return;
    const target = identity(row);
    if (!target) return;
    closeEditor();
    const selected = new Set(labels.get(target.key) || []);
    const panel = element('dialog');
    panel.dataset.cstEditor = '';
    panel.setAttribute('aria-label','编辑标签');
    const form = element('form'), choices = [];
    form.append(element('strong', '编辑标签'));
    for (const name of names) {
      const label = element('label'), box = element('input');
      box.type = 'checkbox'; box.checked = selected.has(name);
      label.append(box, document.createTextNode(' ' + name)); form.append(label);
      choices.push([name, box]);
    }
    const input = element('input');
    input.type = 'text'; input.placeholder = '新标签'; input.maxLength = 48;
    input.setAttribute('aria-label','新标签');
    const save = element('button','保存'), cancel = element('button','取消');
    save.type = 'submit'; cancel.type = 'button';
    cancel.onclick = () => closeEditor(true);
    const status = element('p'); status.setAttribute('role','status');
    form.append(input, save, cancel, status);
    panel.append(form); document.body.append(panel);
    editor = { panel, row, target, button, status, save, cancel };
    panel.addEventListener('cancel', e => { e.preventDefault(); if (!pending) closeEditor(true); });
    panel.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Escape' && !e.isComposing && !pending) closeEditor(true);
      if (e.key === 'Enter' && e.isComposing) e.preventDefault();
    });
    form.onsubmit = e => {
      e.preventDefault();
      if (pending || !row.isConnected || identity(row)?.key !== target.key) return closeEditor();
      const chosen = new Set(choices.filter(([, box]) => box.checked).map(([name]) => name));
      if (input.value.trim()) chosen.add(input.value.trim());
      const add = [...chosen].filter(n => !selected.has(n));
      const remove = [...selected].filter(n => !chosen.has(n));
      if (!add.length && !remove.length) return closeEditor(true);
      pending = { token: ++seq, change: { host: target.host, id: target.id, add, remove } };
      for (const field of form.elements) field.disabled = true;
      status.textContent = '正在保存…';
    };
    if (panel.showModal) panel.showModal(); else panel.open = true;
    const rect = button.getBoundingClientRect();
    panel.style.left = Math.max(0, Math.min(rect.left, innerWidth - panel.offsetWidth)) + 'px';
    panel.style.top = Math.max(0, Math.min(rect.bottom + 2, innerHeight - panel.offsetHeight)) + 'px';
    input.focus();
  }

  function render() {
    if (editor && (!editor.row.isConnected || identity(editor.row)?.key !== editor.target.key)) closeEditor();
    const wanted = new Set(), scopes = new Set();
    for (const row of document.querySelectorAll(rowSel)) {
      const target = identity(row);
      const titles = row.querySelectorAll('[data-thread-title]');
      if (!target || titles.length !== 1 || titles[0].closest(rowSel) !== row) continue;
      wanted.add(row);
      const scope = row.closest(scrollSel);
      if (scope) scopes.add(scope);
      const tags = labels.get(target.key) || [];
      let button = owners.get(row);
      if (!button) {
        button = element('button'); button.type = 'button'; button.dataset.cstEdit = '';
        button.setAttribute('aria-label','编辑标签');
        for (const type of ['pointerdown','mousedown','keydown','keyup','dblclick']) button.addEventListener(type, e => e.stopPropagation());
        button.onclick = e => { e.preventDefault(); e.stopPropagation(); edit(row, button); };
        owners.set(row, button);
      }
      const summary = tags.length ? tags[0] + (tags.length > 1 ? ' +' + (tags.length-1) : '') : '+ 标签';
      if (button.textContent !== summary) button.textContent = summary;
      button.title = tags.join('、') || '编辑标签';
      if (titles[0].nextSibling !== button) titles[0].after(button);
      row.toggleAttribute('data-cst-hidden', Boolean(scope && filter && !tags.includes(filter)));
    }
    for (const [row, button] of owners) if (!wanted.has(row)) {
      button.remove(); row.removeAttribute('data-cst-hidden'); owners.delete(row);
    }
    for (const scope of scopes) {
      let bar = bars.get(scope);
      if (!bar) {
        bar = element('select'); bar.dataset.cstBar = '';
        bar.setAttribute('aria-label','按标签筛选已加载任务');
        bar.onchange = () => { filter = bar.value; render(); };
        bars.set(scope, bar);
      }
      const signature = JSON.stringify(names);
      if (bar.dataset.names !== signature) {
        bar.replaceChildren(new Option('全部标签 · 已加载任务', ''), ...names.map(n => new Option(n,n)));
        bar.dataset.names = signature;
      }
      bar.value = filter;
      if (bar.parentNode !== scope) scope.prepend(bar);
    }
    for (const [scope,bar] of bars) if (!scopes.has(scope)) { bar.remove(); bars.delete(scope); }
    for (const button of document.querySelectorAll('[data-cst-edit]')) if (owners.get(button.closest(rowSel)) !== button) button.remove();
    for (const row of document.querySelectorAll('[data-cst-hidden]')) if (!wanted.has(row)) row.removeAttribute('data-cst-hidden');
    for (const bar of document.querySelectorAll('[data-cst-bar]')) if (bars.get(bar.parentNode) !== bar) bar.remove();
  }

  const observed = [rowSel, scrollSel, '[data-cst-edit]', '[data-cst-bar]'].join(',');
  const observer = new MutationObserver(changes => {
    const relevant = changes.some(m => m.type === 'attributes' || m.target.closest?.(rowSel) ||
      [...m.addedNodes,...m.removedNodes].some(n => n.nodeType === 1 && (n.matches(observed) || n.querySelector(observed))));
    if (relevant) render();
  });
  observer.observe(document.documentElement,{subtree:true,childList:true,attributes:true,
    attributeFilter:['kind','id','host-id','row'].map(s => prefix+s).concat('data-thread-title','data-app-action-sidebar-scroll')});
  globalThis.__cst = {
    poll: () => pending || null,
    count: () => owners.size,
    update(rows, token) {
      labels = new Map(); names = [...new Set(rows.map(r => r.tag))];
      for (const r of rows) if (r.host) {
        const k = key(r.host,r.id);
        if (!labels.has(k)) labels.set(k,[]);
        labels.get(k).push(r.tag);
      }
      if (pending && pending.token === token) { pending = null; closeEditor(true); }
      render();
    },
    fail(token) {
      if (pending?.token !== token) return;
      pending = null;
      if (editor) {
        for (const field of editor.panel.querySelector('form').elements) field.disabled = false;
        editor.status.textContent = '保存失败，请重试。';
      }
    },
    stop() {
      observer.disconnect(); closeEditor();
      for (const n of document.querySelectorAll('[data-cst-edit],[data-cst-bar]')) n.remove();
      for (const r of document.querySelectorAll('[data-cst-hidden]')) r.removeAttribute('data-cst-hidden');
      style.remove(); delete globalThis.__cst;
    }
  };
  render();
})
