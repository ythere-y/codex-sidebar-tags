// Evaluated as a function in an isolated world of the desktop app's main frame.
(function installSidebarTags() {
  if (globalThis.__cst) return;
  const prefix = 'data-app-action-sidebar-thread-';
  const codexRow = '[' + prefix + 'row]';
  const chatKey = 'data-sidebar-chatgpt-conversation-key';
  const projectChatId = 'data-cst-project-chat-id';
  const codexThreadId = 'data-cst-codex-thread-id';
  const sidebar = '[data-app-action-sidebar-scroll], [data-sidebar-navigation-root], [data-app-shell-page-sidebar], [data-sidebar-project-container-id]';
  const rowAdapter = globalThis.CodexSidebarRows;
  const invalid = Symbol('conflicting identity');
  const resolver = globalThis.CodexResolveEntry.create({
    describe:row => rowAdapter.describe(row),
    identity:directIdentity,
    fromHref:titleLinkTarget,
    canNavigate:row => evidence(row) !== invalid,
    refresh:refreshIdentity,
    onResolved:edit,
  });
  const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  const scrollSel = '[data-app-action-sidebar-scroll]';
  const key = (host, id) => JSON.stringify([host, id]);
  const owners = new Map();
  const customTagColors = new Map();
  const filters = globalThis.CodexSidebarFilters;
  const tagFilter = filters.facet({ id:'tag', rank:1, title:'标签', anyLabel:'全部标签' });
  const progressFacet = filters.facet({ id:'progress', rank:3, title:'进度', anyLabel:'全部进度' });
  let progressByKey = new Map(), progressColors = {}, progressFilter = '';
  let labels = new Map(), names = [], filter = '', editor, pending, seq = 0;
  let identityRefresh;
  function refreshIdentity() {
    if (identityRefresh) return identityRefresh.promise;
    const id = ++seq;
    const promise = new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (identityRefresh?.id !== id) return;
        identityRefresh = null;
        reject(Error('重新读取会话标识超时，请重试。'));
      }, 5000);
      identityRefresh = {id, resolve, reject, timer};
    });
    identityRefresh.promise = promise;
    return promise;
  }
  function finishIdentityRefresh(id, message) {
    if (identityRefresh?.id !== id) return;
    const request = identityRefresh;
    identityRefresh = null;
    clearTimeout(request.timer);
    if (message) request.reject(Error(message)); else request.resolve();
  }
  const identityHost = globalThis.CodexIdentityHost;
  function scanIdentity(rows) {
    if (!rows) {
      rows = [];
      for (const row of owners.keys()) {
        const target = row.isConnected && identity(row);
        if (target) rows.push({row, target});
      }
    }
    return {...identityHost.scan(document, rows), rows};
  }
  const visual = identityHost && globalThis.CodexIdentityUI?.create({
    scan: scanIdentity,
    save(change) {
      if (pending) return Promise.reject(Error('正在保存其他更改'));
      return new Promise((resolve, reject) => {
        pending = {token: ++seq, change, resolve, reject};
      });
    },
  });
  function element(tag, text) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    return node;
  }
  function target(host, id) {
    return { host, id, key:key(host,id) };
  }

  function titleLinkTarget(href) {
    let url;
    try { url = new URL(href, 'app://-/'); } catch { return; }
    if (url.protocol !== 'app:' || url.host !== '-' || url.username || url.password) return;
    const chat = /^(?:\/g\/[^/]+)?\/c\/([^/]+)\/?$/.exec(url.pathname);
    if (chat && uuid.test(chat[1])) return target('@chatgpt', 'chatgpt:' + chat[1].toLowerCase());
    const local = /^\/local\/([^/]+)\/?$/.exec(url.pathname);
    if (local && uuid.test(local[1])) {
      const hosts = url.searchParams.getAll('hostId');
      const host = hosts[0] ?? 'local';
      if (hosts.length <= 1 && host.trim() === host && host && host.length <= 512 && !/[\x00-\x1f\x7f]/.test(host)) {
        return target(host, local[1]);
      }
    }
    const remote = /^\/remote\/([a-zA-Z0-9_-]{1,160})\/?$/.exec(url.pathname);
    if (remote) return target('@codex-cloud', 'remote:' + remote[1]);
  }

  function evidence(row, entry = rowAdapter.describe(row)) {
    if (!entry) return invalid;
    const {title, link} = entry;
    const signals = [];
    const codex = title.closest(codexRow + ',[' + prefix + 'id]');
    if (codex) {
      const raw = codex.getAttribute(prefix + 'id');
      const kind = codex.getAttribute(prefix + 'kind') ?? raw?.split(':', 1)[0];
      const host = codex.getAttribute(prefix + 'host-id');
      if (raw) {
        if (kind === 'remote' && /^remote:[a-zA-Z0-9_-]{1,160}$/.test(raw)) {
          signals.push(target('@codex-cloud', raw));
        } else if (kind === 'local' && raw.startsWith('local:') && uuid.test(raw.slice(6)) && host?.trim()) {
          signals.push(target(host, raw.slice(6)));
        } else if (kind === 'local' && raw.startsWith('local:client-new-thread:') && uuid.test(raw.slice(24)) && host?.trim()) {
          codex.dispatchEvent(new Event('cst-verify-project-row', {bubbles:true}));
          const id = codex.getAttribute(codexThreadId);
          if (codex.hasAttribute('data-cst-chat-id-conflict') || !id || !uuid.test(id)) return invalid;
          signals.push(target(host,id));
        } else return invalid;
      }
    } else {
      const raw = title.closest('[' + chatKey + ']')?.getAttribute(chatKey);
      if (raw != null) {
        if (!raw.startsWith('chatgpt:conversation:') || !uuid.test(raw.slice(21))) return invalid;
        signals.push(target('@chatgpt', 'chatgpt:' + raw.slice(21).toLowerCase()));
      }
      const wrapper = title.closest('[role=listitem]');
      const bridge = wrapper && !wrapper.matches('[data-sidebar-project-container-id]') ? wrapper : row;
      bridge.dispatchEvent(new Event('cst-verify-project-row', {bubbles:true}));
      if (bridge.hasAttribute('data-cst-chat-id-conflict')) return invalid;
      const id = bridge.getAttribute(projectChatId);
      if (id != null) {
        if (!uuid.test(id)) return invalid;
        signals.push(target('@chatgpt', 'chatgpt:' + id.toLowerCase()));
      }
    }
    const href = link?.getAttribute('href');
    if (href != null) {
      const routed = href && titleLinkTarget(href);
      if (!routed) return invalid;
      // A local route can omit the selected host. The native row still
      // distinguishes the same UUID on two different machines.
      const native = signals[0];
      const implicitHost = codex && native && native.id === routed.id &&
        uuid.test(native.id) && !new URL(href, 'app://-/').searchParams.has('hostId');
      signals.push(implicitHost ? native : routed);
    }
    if (signals.some(signal => signal.key !== signals[0].key)) return invalid;
    return signals[0];
  }
  function directIdentity(row) {
    const found = evidence(row);
    return found === invalid ? null : found;
  }
  function identity(row, entry) {
    const found = evidence(row, entry);
    return found === invalid ? null : found || resolver.target(row);
  }
  function tagHue(name) {
    let hash = 2166136261;
    for (const ch of name) hash = Math.imul(hash ^ ch.codePointAt(0), 16777619);
    return (hash >>> 0) % 360;
  }
  function colorTag(node, name, custom = customTagColors.get(name)) {
    node.style.setProperty('--cst-hue', String(tagHue(name)));
    if (custom) node.style.setProperty('--cst-tag-color', custom);
    else node.style.removeProperty('--cst-tag-color');
  }
  // The colour a label shows in the filter strip: its own, or the one derived
  // from its name, matching the chips on the rows.
  const tagColor = name => customTagColors.get(name) || 'hsl(' + tagHue(name) + ' 74% 49%)';
  function automaticHex(name) {
    // The browser serializes the automatic HSL color as sRGB for the native picker.
    const swatch = element('span');
    swatch.style.color = 'hsl(' + tagHue(name) + ', 74%, 49%)';
    return '#' + swatch.style.color.match(/\d+/g).map(v => Number(v).toString(16).padStart(2, '0')).join('');
  }
  function tagPalette(before, choices, edits) {
    const initial = new Map(customTagColors);
    const labelsByName = new Map(choices.map(([name,box]) => [name,box.parentElement]));
    const details = element('details');
    details.className = 'cst-palette';
    details.append(element('summary', '标签配色 · 所有会话'));
    const controls = element('div');
    const select = element('select');
    select.setAttribute('aria-label', '选择要配色的标签');
    select.append(...choices.map(([name]) => new Option(name, name)));
    select.value = (choices.find(([,box]) => box.checked) || choices[0])[0];
    const picker = element('input');
    picker.type = 'color'; picker.setAttribute('aria-label', '选择标签颜色');
    const hex = element('input');
    hex.type = 'text'; hex.placeholder = '自动';
    hex.setAttribute('aria-label', '十六进制标签颜色');
    hex.pattern = '#[0-9a-fA-F]{6}'; hex.maxLength = 7;
    hex.title = '输入六位十六进制颜色，例如 #3182CE';
    const reset = element('button', '恢复自动配色');
    reset.type = 'button';
    const refresh = () => {
      const name = select.value;
      const value = edits.has(name) ? edits.get(name) : initial.get(name);
      hex.value = value || '';
      picker.value = value || automaticHex(name);
    };
    const setColor = value => {
      const name = select.value;
      if (value === (initial.get(name) || null)) edits.delete(name);
      else edits.set(name, value);
      colorTag(labelsByName.get(name), name, value);
      refresh();
    };
    select.onchange = refresh;
    picker.oninput = () => setColor(picker.value);
    hex.oninput = () => {
      if (hex.validity.valid) setColor(hex.value.toLowerCase() || null);
    };
    reset.onclick = () => setColor(null);
    refresh();
    controls.append(select, picker, hex, reset);
    details.append(controls);
    before.before(details);
  }
  const style = element('style');
  style.textContent = `
    [data-cst-edit] {
      display:inline-flex; align-items:center; justify-content:flex-start; gap:2px;
      box-sizing:border-box; width:auto; min-width:0; max-width:min(9em, 45%); flex:0 0 auto;
      height:22px; vertical-align:middle; margin:0; margin-inline-end:var(--cst-gap-adjust, 2px); padding:0; border:0;
      font:500 11px/1.2 system-ui; color:inherit; background:transparent; cursor:pointer;
    }
    [data-cst-edit][data-tags="[]"][data-progress=""] {width:16px}
    [data-cst-edit] .cst-plus {
      display:grid; place-items:center; box-sizing:border-box; width:16px; height:18px;
      border-radius:5px; font:400 16px/1 system-ui; color:color-mix(in srgb, currentColor 65%, transparent);
    }
    [data-cst-edit]:hover .cst-plus {background:color-mix(in srgb, currentColor 10%, transparent); color:inherit}
    [data-cst-edit] .cst-chip, [data-cst-editor] .cst-option {
      --cst-ink:color-mix(in srgb, var(--cst-tag-color,hsl(var(--cst-hue) 74% 49%)) 54%, CanvasText);
      --cst-wash:color-mix(in srgb, var(--cst-tag-color,hsl(var(--cst-hue) 80% 55%)) 14%, Canvas);
      color:var(--cst-ink); background:var(--cst-wash);
    }
    [data-cst-edit] .cst-chip {
      min-width:0; padding:2px 5px; border-radius:5px;
      overflow:hidden; text-overflow:ellipsis; white-space:nowrap;
    }
    [data-cst-edit] .cst-count {flex:none; font-size:10px; opacity:.72}
    [data-cst-edit] .cst-progress {border-radius:12px; flex-shrink:0}
    [data-cst-hidden],[data-cst-progress-hidden]{display:none!important}
    [data-cst-editor] .cst-progress-select {width:100%; padding:5px; font:inherit; color:CanvasText; background:Canvas}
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
    .cst-palette summary {cursor:pointer; font-size:12px}
    .cst-palette > div {display:grid; grid-template-columns:1fr 28px 6em; gap:6px; margin-top:6px; align-items:center}
    .cst-palette select,.cst-palette button,.cst-palette input[type=color] {
      min-width:0; height:28px; font:inherit; color:CanvasText; background:Canvas;
      border:1px solid var(--cst-line); border-radius:5px;
    }
    .cst-palette input[type=color] {width:28px; padding:2px; cursor:pointer}
    .cst-palette button {grid-column:1 / -1; justify-self:start; cursor:pointer; font-size:12px}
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
  function validateEditorTags() {
    if (!editor) return true;
    editor.staleTags ||= [...editor.catalog].some(name => !names.includes(name));
    if (!editor.staleTags) return true;
    editor.save.disabled = true;
    editor.status.textContent = '标签已在其他窗口删除或重命名。输入内容已保留，请取消后重新打开编辑。';
    return false;
  }
  function edit(row, button) {
    if (pending) return;
    closeEditor();
    resolver.close();
    const target = identity(row);
    if (!target) return resolver.open(row, button);
    const selected = new Set(labels.get(target.key) || []);
    const catalog = new Set(names);
    const panel = element('dialog');
    panel.dataset.cstEditor = '';
    panel.setAttribute('aria-label','编辑标签和进度');
    const form = element('form'), choices = [], colorEdits = new Map();
    form.append(element('h2', '编辑标签和进度'));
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
    const originalProgress = progressByKey.get(target.key) || '';
    const progressInput = element('select');
    progressInput.className = 'cst-progress-select';
    const progressField = element('label'), progressCaption = element('span', '对话进度');
    progressCaption.className = 'cst-input-label';
    progressInput.append(new Option('未标注', ''), ...Object.keys(progressColors).map(name => new Option(name, name)));
    progressInput.value = originalProgress;
    progressField.append(progressCaption, progressInput);
    form.append(field);
    if (Object.keys(progressColors).length) form.append(progressField);
    form.append(footer);
    if (choices.length) tagPalette(footer, choices, colorEdits);
    visual?.addSessionSettings(form, target);
    panel.append(form); document.body.append(panel);
    editor = { panel, row, target, button, status, save, cancel, catalog };
    panel.addEventListener('cancel', e => { e.preventDefault(); if (!pending) closeEditor(true); });
    panel.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Escape' && !e.isComposing && !pending) closeEditor(true);
      if (e.key === 'Enter' && e.isComposing) e.preventDefault();
    });
    form.onsubmit = e => {
      e.preventDefault();
      if (!validateEditorTags()) return;
      if (pending || !row.isConnected || identity(row)?.key !== target.key) return closeEditor();
      const chosen = new Set(choices.filter(([, box]) => box.checked).map(([name]) => name));
      if (input.value.trim()) chosen.add(input.value.trim());
      const add = [...chosen].filter(n => !selected.has(n));
      const remove = [...selected].filter(n => !chosen.has(n));
      const progressChanged = progressInput.value !== originalProgress;
      if (!add.length && !remove.length && !colorEdits.size && !progressChanged) return closeEditor(true);
      const change = { host: target.host, id: target.id, add, remove };
      if (catalog.size) change.expectedTags = [...catalog];
      if (progressChanged) {
        change.progress = progressInput.value || null;
        change.expectedProgress = originalProgress || null;
      }
      if (colorEdits.size) change.tagColors = Array.from(colorEdits, ([tag,color]) => ({tag,color}));
      pending = { token: ++seq, change };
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

  let frame = null;
  const unmarkedRows = new Map();
  function render(identities) {
    if (frame !== null) { window.cancelAnimationFrame(frame); frame = null; }
    // Our own chips, filters and badges change the observed sidebar too.
    observer.disconnect();
    try { paint(identities); } finally { observer.observe(document.documentElement, observation); }
  }
  function paint(identities) {
    if (editor && (!editor.row.isConnected || identity(editor.row)?.key !== editor.target.key)) closeEditor();
    const wanted = new Set(), scopeRows = new Map(), rows = [], scopesWithProgress = new Set();
    unmarkedRows.clear();
    for (const entry of rowAdapter.scan(document)) {
      const {row, title, link} = entry;
      const target = identity(row, entry);
      if (!link && !title.closest('[' + prefix + 'id],[' + chatKey + ']')) {
        unmarkedRows.set(entry, target?.key);
      }
      wanted.add(row);
      if (target) rows.push({row, target});
      const scope = row.closest(filters.scopeSelector);
      if (scope) {
        if (!scopeRows.has(scope)) scopeRows.set(scope, []);
        scopeRows.get(scope).push(row);
      }
      const tags = (target && labels.get(target.key)) || [];
      const progress = (target && progressByKey.get(target.key)) || '';
      if (scope && progress) scopesWithProgress.add(scope);
      let button = owners.get(row);
      if (!button) {
        button = element('button'); button.type = 'button'; button.dataset.cstEdit = '';
        button.setAttribute('aria-label','编辑标签');
        for (const type of ['pointerdown','mousedown','keydown','keyup','dblclick']) button.addEventListener(type, e => e.stopPropagation());
        button.onclick = e => { e.preventDefault(); e.stopPropagation(); edit(row, button); };
        owners.set(row, button);
      }
      const tagSignature = JSON.stringify(tags);
      const tagColor = customTagColors.get(tags[0]) || '';
      if (button.dataset.tags !== tagSignature || button.dataset.tagColor !== tagColor || button.dataset.progress !== progress) {
        button.dataset.tags = tagSignature;
        button.dataset.tagColor = tagColor;
        button.dataset.progress = progress;
        if (tags.length) {
          const chip = element('span', tags[0]);
          chip.className = 'cst-chip';
          colorTag(chip, tags[0]);
          button.replaceChildren(chip);
          if (tags.length > 1) {
            const count = element('span', '+' + (tags.length - 1));
            count.className = 'cst-count'; button.append(count);
          }
        } else if (!progress) {
          const plus = element('span', '+');
          plus.className = 'cst-plus'; plus.setAttribute('aria-hidden','true');
          button.replaceChildren(plus);
        } else button.replaceChildren();
        if (progress) {
          const badge = element('span', progress);
          badge.className = 'cst-chip cst-progress';
          colorTag(badge, progress, progressColors[progress]);
          button.append(badge);
        }
        button.title = [...tags, ...(progress ? ['进度：' + progress] : [])].join('、') || '编辑标签和进度';
        button.setAttribute('aria-label', progress ? '编辑标签和进度，' + button.title : tags.length ? '编辑标签，' + button.title : '添加标签');
        button.setAttribute('aria-haspopup','dialog');
      }
      // Keep the edit control out of the host's navigation link.
      const anchor = link || title;
      if (anchor.previousSibling !== button) {
        anchor.before(button);
        const parentStyle = getComputedStyle(anchor.parentElement);
        const gap = parseFloat(parentStyle.columnGap) || 0;
        button.style.setProperty('--cst-gap-adjust', (2 - gap) + 'px');
      }
      row.toggleAttribute('data-cst-hidden', Boolean(scope && filter && !tags.includes(filter)));
      row.toggleAttribute('data-cst-progress-hidden', Boolean(scope && progressFilter && (progress || '未标注') !== progressFilter));
    }
    for (const [row, button] of owners) if (!wanted.has(row)) {
      button.remove(); row.removeAttribute('data-cst-hidden'); row.removeAttribute('data-cst-progress-hidden'); owners.delete(row);
    }
    const choices = names.map(name => ({ value:name, label:name, color:tagColor(name) }));
    // A label removed in another window must stay listed while it is the
    // active filter, or the hidden rows could not be brought back.
    if (filter && !names.includes(filter)) choices.push({ value:filter, label:filter, color:tagColor(filter) });
    tagFilter.apply([...scopeRows.keys()].map(scope => ({ scope, items:choices })), filter,
      next => { filter = next; render(); });
    const progressChoices = Object.entries(progressColors).map(([name,color]) => ({value:name, label:name, color}));
    progressChoices.unshift({value:'未标注', label:'未标注'});
    progressFacet.apply([...scopeRows.keys()].filter(scope => scopesWithProgress.has(scope) || progressFilter)
      .map(scope => ({scope, items:progressChoices})), progressFilter,
      next => { progressFilter = next; render(); });
    const liveButtons = new Set(owners.values());
    for (const button of document.querySelectorAll('[data-cst-edit]')) if (!liveButtons.has(button)) button.remove();
    for (const row of document.querySelectorAll('[data-cst-hidden]')) if (!wanted.has(row)) row.removeAttribute('data-cst-hidden');
    for (const row of document.querySelectorAll('[data-cst-progress-hidden]')) if (!wanted.has(row)) row.removeAttribute('data-cst-progress-hidden');
    if (visual) {
      const view = scanIdentity(rows);
      if (identities) visual.update(identities, view);
      else visual.render(view);
    }
    // Both filters have settled, so the strip can report the combined result.
    filters.summarize([...scopeRows].map(([scope, inScope]) => ({ scope, rows:inScope })));
  }

  const observed = [rowAdapter.selector, sidebar, scrollSel, '[data-cst-edit]', filters.barSelector, identityHost?.anchorsSelector].filter(Boolean).join(',');
  const observer = new MutationObserver(changes => {
    const relevant = changes.some(m => {
      if (m.type === 'attributes') {
        if (m.target.closest(sidebar) || m.attributeName.startsWith('data-')) return true;
        if (m.attributeName === 'href') return false;
        return m.target.matches(observed) || Boolean(m.target.querySelector(observed));
      }
      const parent = m.target.nodeType === 1 ? m.target : m.target.parentElement;
      if (parent?.closest(sidebar)) return true;
      return [...m.addedNodes,...m.removedNodes].some(n => n.nodeType === 1 && (n.matches(observed) || n.querySelector(observed)));
    });
    if (!relevant || frame !== null) return;
    if (!window.requestAnimationFrame) { render(); return; }
    frame = window.requestAnimationFrame(() => { frame = null; render(); });
  });
  const observation = {subtree:true,childList:true,attributes:true,
    attributeFilter:['kind','id','host-id','row'].map(s => prefix+s).concat('data-thread-title','data-app-action-sidebar-scroll',chatKey,projectChatId,codexThreadId,'data-cst-chat-id-conflict','href',rowAdapter.observedAttributes,'data-interactive-row-link','data-sidebar-cycle-item',identityHost?.observedAttributes || [])};
  const changedRoute = () => render();
  window.addEventListener('popstate', changedRoute);
  window.addEventListener('hashchange', changedRoute);
  window.navigation?.addEventListener('currententrychange', changedRoute);
  let lastProjectRefresh = Date.now();
  globalThis.__cst = {
    identityRefreshed(id) { finishIdentityRefresh(id); },
    identityRefreshFailed(id, message) { finishIdentityRefresh(id, message || '无法重新读取会话标识，请重试。'); },
    poll() {
      if (identityRefresh) return {refreshIdentity:identityRefresh.id};
      // A recycled React row can keep identical text and produce no DOM mutation.
      if (unmarkedRows.size && Date.now() - lastProjectRefresh >= 2000) {
        lastProjectRefresh = Date.now();
        for (const [entry, oldKey] of unmarkedRows) {
          if (!entry.row.isConnected || identity(entry.row, entry)?.key !== oldKey) {
            render();
            break;
          }
        }
      }
      return pending ? {token:pending.token, change:pending.change} : null;
    },
    coverage() {
      const entries = rowAdapter.scan(document);
      let mounted = 0, identified = 0;
      for (const entry of entries) {
        const anchor = entry.link || entry.title;
        const button = owners.get(entry.row);
        if (button?.isConnected && anchor.previousSibling === button) mounted++;
        if (identity(entry.row, entry)) identified++;
      }
      const gaps = rowAdapter.unmatchedCount(document, entries);
      return {mounted, identified, gaps, total:entries.length + gaps};
    },
    count: () => owners.size,
    update(rows, token, identities, progress) {
      if (progress) {
        progressColors = progress.colors;
        progressByKey = new Map(progress.sessions.map(item => [key(item.host,item.id), item.progress]));
      }
      labels = new Map(); names = [...new Set(rows.map(r => r.tag))];
      customTagColors.clear();
      for (const r of rows) if (/^#[0-9a-f]{6}$/i.test(r.tagColor)) {
        customTagColors.set(r.tag, r.tagColor.toLowerCase());
      }
      for (const r of rows) if (r.host) {
        const k = key(r.host,r.id);
        if (!labels.has(k)) labels.set(k,[]);
        labels.get(k).push(r.tag);
      }
      if (pending && pending.token === token) {
        const accepted = pending;
        pending = null;
        if (accepted.resolve) accepted.resolve();
        else closeEditor(true);
      }
      validateEditorTags();
      render(identities);
    },
    fail(token, message) {
      if (pending?.token !== token) return;
      const failed = pending;
      pending = null;
      if (failed.reject) { failed.reject(Error('保存失败，请重试。')); return; }
      if (editor) {
        for (const field of editor.panel.querySelector('form').elements) field.disabled = false;
        editor.status.textContent = message || '保存失败，请重试。';
        validateEditorTags();
      }
    },
    stop() {
      observer.disconnect();
      if (frame !== null) window.cancelAnimationFrame(frame);
      document.dispatchEvent(new Event('cst-stop-project-rows'));
      window.removeEventListener('popstate', changedRoute);
      window.removeEventListener('hashchange', changedRoute);
      window.navigation?.removeEventListener('currententrychange', changedRoute);
      if (identityRefresh) finishIdentityRefresh(identityRefresh.id, '侧栏增强已停止');
      resolver.stop(); visual?.stop(); tagFilter.stop(); progressFacet.stop(); closeEditor();
      pending?.reject?.(Error('侧栏增强已停止'));
      pending = null;
      for (const n of document.querySelectorAll('[data-cst-edit],' + filters.selector)) n.remove();
      for (const r of document.querySelectorAll('[data-cst-hidden]')) r.removeAttribute('data-cst-hidden');
      for (const r of document.querySelectorAll('[data-cst-progress-hidden]')) r.removeAttribute('data-cst-progress-hidden');
      style.remove(); delete globalThis.__cst;
    }
  };
  render();
})
