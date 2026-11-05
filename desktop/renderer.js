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
  function colorTag(node, name) {
    let hash = 2166136261;
    for (const ch of name) hash = Math.imul(hash ^ ch.codePointAt(0), 16777619);
    node.style.setProperty('--cst-hue', String((hash >>> 0) % 360));
  }
  const style = element('style');
  style.textContent = `
    [data-cst-edit] {
      display:inline-flex; align-items:center; justify-content:flex-start; gap:2px;
      box-sizing:border-box; width:60px; min-width:60px; max-width:60px; flex:0 0 60px;
      height:22px; vertical-align:middle; margin:0 4px 0 0; padding:0; border:0;
      font:500 11px/1.2 system-ui; color:inherit; background:transparent; cursor:pointer;
    }
    [data-cst-edit] .cst-plus {
      display:grid; place-items:center; box-sizing:border-box; width:18px; height:18px;
      border-radius:5px; font:400 16px/1 system-ui; color:color-mix(in srgb, currentColor 65%, transparent);
    }
    [data-cst-edit]:hover .cst-plus {background:color-mix(in srgb, currentColor 10%, transparent); color:inherit}
    [data-cst-edit] .cst-chip, [data-cst-editor] .cst-option {
      --cst-ink:color-mix(in srgb, hsl(var(--cst-hue) 74% 49%) 54%, CanvasText);
      --cst-wash:color-mix(in srgb, hsl(var(--cst-hue) 80% 55%) 14%, Canvas);
      color:var(--cst-ink); background:var(--cst-wash);
    }
    [data-cst-edit] .cst-chip {
      min-width:0; padding:2px 5px; border-radius:5px;
      overflow:hidden; text-overflow:ellipsis; white-space:nowrap;
    }
    [data-cst-edit] .cst-count {flex:none; font-size:10px; opacity:.72}
    [data-cst-hidden]{display:none!important}
    [data-cst-bar]{display:block;margin:4px 8px;font:inherit;font-size:12px;max-width:90%;color:inherit;background:Canvas}
    [data-cst-editor] {
      --cst-line:color-mix(in srgb, CanvasText 14%, Canvas);
      box-sizing:border-box; position:fixed; inset:auto; margin:0; padding:0;
      width:min(304px, calc(100vw - 16px)); max-height:calc(100vh - 16px); overflow:auto;
      border:1px solid var(--cst-line); border-radius:14px; color:CanvasText; background:Canvas;
      box-shadow:0 12px 36px #0003, 0 2px 6px #0001; z-index:2147483647;
      font:13px/1.45 -apple-system, system-ui, sans-serif; text-align:start;
    }
    [data-cst-editor]::backdrop {background:transparent}
    [data-cst-editor] form {margin:0; padding:16px; display:grid; gap:12px}
    [data-cst-editor] h2 {line-height:1.3; font-family:inherit; font-size:15px; font-weight:650; margin:0}
    [data-cst-editor] fieldset {margin:0; padding:0; border:0; min-width:0}
    [data-cst-editor] legend, [data-cst-editor] .cst-input-label {
      display:block; margin:0 0 6px; padding:0; font-size:12px; font-weight:550;
    }
    [data-cst-editor] .cst-options {display:flex; flex-wrap:wrap; gap:6px; max-height:156px; overflow:auto; padding:2px}
    [data-cst-editor] .cst-option {
      display:inline-flex; align-items:center; gap:5px; min-width:0; max-width:100%; box-sizing:border-box;
      padding:4px 8px; border:1px solid transparent; border-radius:7px; cursor:pointer;
    }
    [data-cst-editor] .cst-option span {overflow:hidden; text-overflow:ellipsis; white-space:nowrap}
    [data-cst-editor] .cst-option:has(:checked) {border-color:var(--cst-ink)}
    [data-cst-editor] input[type=checkbox] {appearance:auto; width:13px; height:13px; margin:0; flex:none; accent-color:var(--cst-ink)}
    [data-cst-editor] input[type=text] {
      box-sizing:border-box; width:100%; padding:8px 10px; font:inherit;
      border:1px solid var(--cst-line); border-radius:7px; color:CanvasText; background:Canvas;
    }
    [data-cst-editor] footer {display:flex; align-items:center; justify-content:flex-end; gap:6px; padding-top:10px; border-top:1px solid var(--cst-line)}
    [data-cst-editor] footer button {border:0; padding:5px 11px; border-radius:6px; font:inherit; cursor:pointer; color:inherit; background:transparent}
    [data-cst-editor] footer button:hover {background:var(--cst-line)}
    [data-cst-editor] footer button[type=submit] {color:Canvas; background:CanvasText; font-weight:600}
    [data-cst-editor] :disabled {opacity:.55; cursor:default}
    [data-cst-editor] [role=status] {font-size:12px; margin:0 auto 0 0}
    [data-cst-editor] :focus-visible, [data-cst-edit]:focus-visible {outline:2px solid Highlight; outline-offset:1px}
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
    form.append(element('h2', '编辑标签'));
    if (names.length) {
      const group = element('fieldset');
      group.append(element('legend', '已有标签'));
      const options = element('div');
      options.className = 'cst-options';
      for (const name of names) {
        const label = element('label'), box = element('input');
        label.className = 'cst-option'; label.title = name;
        colorTag(label, name);
        box.type = 'checkbox'; box.checked = selected.has(name);
        label.append(box, element('span', name)); options.append(label);
        choices.push([name, box]);
      }
      group.append(options); form.append(group);
    }
    const field = element('label'), caption = element('span', '新建标签');
    caption.className = 'cst-input-label';
    const input = element('input');
    input.type = 'text'; input.placeholder = '输入标签名称'; input.maxLength = 48;
    field.append(caption, input);
    const save = element('button','保存'), cancel = element('button','取消');
    save.type = 'submit'; cancel.type = 'button';
    cancel.onclick = () => closeEditor(true);
    const status = element('span'); status.setAttribute('role','status');
    const footer = element('footer');
    footer.append(status, cancel, save);
    form.append(field, footer);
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
    const gap = 6;
    const top = rect.bottom + gap + panel.offsetHeight <= innerHeight - gap
      ? rect.bottom + gap : rect.top - panel.offsetHeight - gap;
    panel.style.left = Math.max(gap, Math.min(rect.left, innerWidth - panel.offsetWidth - gap)) + 'px';
    panel.style.top = Math.max(gap, top) + 'px';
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
      const tagSignature = JSON.stringify(tags);
      if (button.dataset.tags !== tagSignature) {
        button.dataset.tags = tagSignature;
        if (tags.length) {
          const chip = element('span', tags[0]);
          chip.className = 'cst-chip';
          colorTag(chip, tags[0]);
          button.replaceChildren(chip);
          if (tags.length > 1) {
            const count = element('span', '+' + (tags.length - 1));
            count.className = 'cst-count'; button.append(count);
          }
        } else {
          const plus = element('span', '+');
          plus.className = 'cst-plus'; plus.setAttribute('aria-hidden','true');
          button.replaceChildren(plus);
        }
        button.title = tags.join('、') || '编辑标签';
        button.setAttribute('aria-label', tags.length ? '编辑标签，' + button.title : '添加标签');
        button.setAttribute('aria-haspopup','dialog');
      }
      if (titles[0].previousSibling !== button) titles[0].before(button);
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
