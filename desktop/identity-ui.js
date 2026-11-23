// Loaded in the same isolated world as the sidebar adapter.
(() => {
  const palette = new Map([
    ['#9333ea', '紫色'], ['#2563eb', '蓝色'], ['#0d9488', '青色'], ['#16a34a', '绿色'],
    ['#eab308', '黄色'], ['#ea580c', '橙色'], ['#dc2626', '红色'], ['#db2777', '粉色']
  ]);
  const css = `
    [data-csti-project-row] {padding-inline-start:26px!important;anchor-name:var(--csti-anchor)}
    [data-csti-project-row][data-csti-colored] {box-shadow:inset 4px 0 var(--csti-color)}
    [data-csti-project-edit] {
      position:absolute; position-anchor:var(--csti-anchor); left:anchor(left); top:anchor(center); transform:translate(3px,-50%);
      display:grid; place-items:center; width:21px; height:21px; z-index:1;
      padding:0; border:0; border-radius:5px; font:13px/1 system-ui;
      background:color-mix(in srgb,var(--csti-color,CanvasText) 12%,Canvas);
      color:color-mix(in srgb,var(--csti-color,CanvasText) 58%,CanvasText);
      cursor:pointer; -webkit-app-region:no-drag;
    }
    [data-csti-row] {box-shadow:inset 5px 0 var(--csti-color)!important;
      background-image:linear-gradient(color-mix(in srgb,var(--csti-color) 7%,transparent),color-mix(in srgb,var(--csti-color) 7%,transparent))!important}
    [data-csti-filtered]{display:none!important}
    [data-csti-badge],[data-csti-composer-badge]{box-sizing:border-box;display:inline-flex;align-items:center;flex:0 1 auto;
      min-width:0;max-width:min(17em,38vw);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
      border-inline-start:3px solid var(--csti-color,currentColor);border-radius:5px;
      padding:3px 7px;margin-inline-end:6px;font:550 12px/1.4 system-ui;
      color:color-mix(in srgb,var(--csti-color,CanvasText) 48%,CanvasText);
      background:color-mix(in srgb,var(--csti-color,CanvasText) 12%,Canvas);pointer-events:none}
    [data-csti-composer]{anchor-name:--csti-active-composer}
    [data-csti-composer-badge]{position:absolute;position-anchor:--csti-active-composer;
      top:anchor(top);left:calc(anchor(left) + 14px);transform:translateY(-62%);
      max-width:min(15em,35vw);z-index:1;background:Canvas;font-size:10px;padding:0 5px}
    [data-csti-composer][data-csti-colored]{outline:2px solid color-mix(in srgb,var(--csti-color) 75%,CanvasText);outline-offset:-2px}
    [data-csti-dialog] {box-sizing:border-box;position:fixed;inset:auto;margin:0;padding:0;
      width:min(300px,calc(100vw - 16px));max-height:calc(100vh - 16px);overflow:auto;
      border:1px solid color-mix(in srgb,CanvasText 18%,Canvas);border-radius:14px;
      color:CanvasText;background:Canvas;box-shadow:0 14px 40px #0003;z-index:2147483647;font:13px/1.45 system-ui}
    [data-csti-dialog]::backdrop{background:transparent}
    [data-csti-dialog] form{display:grid;gap:12px;padding:16px;margin:0}
    [data-csti-dialog] h2{font:600 15px/1.4 system-ui;margin:0;overflow-wrap:anywhere}
    [data-csti-dialog] fieldset{margin:0;padding:0;border:0;min-width:0}
    [data-csti-dialog] legend{margin:0 0 6px;padding:0;font-weight:600}
    [data-csti-dialog] .csti-options{display:flex;align-items:center;gap:5px;flex-wrap:wrap}
    [data-csti-dialog] button,[data-csti-session-edit] {font:inherit;color:inherit;background:transparent;border:0;border-radius:6px;padding:4px 7px;cursor:pointer}
    [data-csti-session-edit]{justify-self:start;text-decoration:underline;text-underline-offset:3px}
    [data-csti-dialog] button:hover,[data-csti-session-edit]:hover{background:color-mix(in srgb,CanvasText 10%,Canvas)}
    [data-csti-dialog] button[type=submit]{background:CanvasText;color:Canvas;padding-inline:12px}
    [data-csti-dialog] .csti-swatch{width:23px;height:23px;padding:0;background:var(--swatch);color:white;border:1px solid #0002;line-height:1}
    [data-csti-dialog] .csti-swatch[aria-pressed=true]{outline:2px solid CanvasText;outline-offset:1px}
    [data-csti-dialog] .csti-default[aria-pressed=true]{font-weight:650;text-decoration:underline}
    [data-csti-dialog] label{display:flex;align-items:center;gap:8px;margin-top:8px}
    [data-csti-dialog] input[type=color]{box-sizing:border-box;padding:1px;width:32px;height:23px}
    [data-csti-dialog] input[type=text]{width:7em;padding:4px 8px;border:1px solid color-mix(in srgb,CanvasText 24%,Canvas);border-radius:6px;background:Canvas;color:CanvasText;font:inherit}
    [data-csti-dialog] footer{display:flex;gap:5px;align-items:center;justify-content:flex-end}
    [data-csti-dialog] [role=status]{margin-inline-end:auto;font-size:12px}
    [data-csti-dialog] :focus-visible,[data-csti-project-edit]:focus-visible,[data-csti-session-edit]:focus-visible{outline:2px solid Highlight;outline-offset:2px}
  `;
  const el = (name, text) => {
    const node = document.createElement(name);
    if (text) node.textContent = text;
    return node;
  };
  function button(label) {
    const node = el('button', label);
    node.type = 'button';
    return node;
  }
  function property(node, name, value) {
    if (node.style.getPropertyValue(name) === (value || '')) return;
    if (value) node.style.setProperty(name, value);
    else node.style.removeProperty(name);
  }
  function attr(node, name, value) {
    if (node.getAttribute(name) !== value) node.setAttribute(name, value);
  }
  function setText(node, text) {
    if (node.textContent !== text) node.textContent = text;
  }
  function validatedColor(value) {
    return /^#[a-f0-9]{6}$/i.test(value || '') ? value.toLowerCase() : null;
  }
  const targetKey = target => JSON.stringify([target.host, target.id]);
  const filterBar = globalThis.CodexSidebarFilters;
  const scroll = filterBar.scopeSelector;
  function create({ scan, save }) {
    const style = el('style', css);
    document.head.append(style);
    const triggers = new Map(), styledRows = new Set();
    const colorFacet = filterBar.facet({ id:'color', rank:2, title:'颜色', anyLabel:'全部颜色' });
    const badge = el('span');
    badge.dataset.cstiBadge = '';
    const composerBadge = el('span');
    composerBadge.dataset.cstiComposerBadge = '';
    let projects = new Map(), sessions = new Map(), composer, editor, nextAnchor = 0, colorFilter = '';

    function closeEditor(restoreFocus = true) {
      if (!editor) return;
      const { opener, panel } = editor;
      editor = null;
      panel.remove();
      if (restoreFocus && opener.isConnected) opener.focus();
    }
    function open(opener, target, project = null, projectEditor = false) {
      const id = projectEditor ? project.id : targetKey(target);
      const original = projects.get(project?.id);
      const originalColor = projectEditor ? original?.color : sessions.get(id);
      let color = originalColor || null, busy = false;
      closeEditor(false);
      const panel = el('dialog'), form = el('form');
      panel.dataset.cstiDialog = '';
      const heading = projectEditor ? '项目外观 · ' + project.name : '会话颜色';
      panel.setAttribute('aria-label', heading);
      form.append(el('h2', heading));
      const field = el('fieldset'), options = el('div');
      options.className = 'csti-options';
      field.append(el('legend','颜色'), options);
      const choices = new Map();
      for (const [hex, name] of palette) {
        const swatch = button('');
        swatch.className = 'csti-swatch';
        swatch.style.setProperty('--swatch',hex);
        swatch.title = name;
        swatch.setAttribute('aria-label', name);
        swatch.onclick = () => pick(hex);
        options.append(swatch);
        choices.set(hex,swatch);
      }
      const custom = el('input');
      custom.type = 'color';
      custom.oninput = () => pick(custom.value);
      const customLabel = el('label','自选颜色');
      customLabel.append(custom);
      const defaultLabel = project ? '跟随项目' + (original?.color ? ' · ' + (palette.get(original.color) || original.color) : '') : '使用默认颜色';
      const reset = button(projectEditor ? '清除颜色' : defaultLabel);
      reset.className = 'csti-default';
      reset.onclick = () => pick(null);
      function pick(value) {
        color = value;
        for (const [hex, choice] of choices) {
          choice.setAttribute('aria-pressed', String(hex === value));
          setText(choice, hex === value ? '✓' : '');
        }
        custom.value = value || validatedColor(original?.color) || '#9333ea';
        reset.setAttribute('aria-pressed', String(!value));
      }
      field.append(customLabel,reset);
      pick(color);
      form.append(field);
      const icon = el('input');
      if (projectEditor) {
        const icons = el('fieldset'), presets = el('div');
        presets.className = 'csti-options';
        icons.append(el('legend','项目图标'), presets);
        icon.type = 'text'; icon.maxLength = 24; icon.value = original?.icon || '';
        for (const [glyph, label] of [['◆','菱形'],['▤','文档'],['★','星星'],['⚑','旗帜'],['⬢','六边形'],['','清除']]) {
          const item = button(glyph || label);
          item.title = label;
          item.setAttribute('aria-label',label);
          item.onclick = () => { icon.value = glyph; };
          presets.append(item);
        }
        const label = el('label','自定义图标或 emoji');
        label.append(icon); icons.append(label); form.append(icons);
      }
      const footer = el('footer'), status = el('span'), cancel = button('取消'), submit = button('保存');
      status.setAttribute('role','status'); submit.type = 'submit';
      cancel.onclick = () => closeEditor();
      footer.append(status,cancel,submit); form.append(footer); panel.append(form); document.body.append(panel);
      // Sidebar rows can be recycled while a dialog is open. Validate against the live host before saving.
      const valid = view => opener.isConnected && (projectEditor
        ? view.projects.some(p => p.id === id && p.row === project.row)
        : view.rows.some(r => targetKey(r.target) === id));
      const current = { panel, opener, valid };
      editor = current;
      panel.addEventListener('cancel', e => { e.preventDefault(); if (!busy) closeEditor(); });
      panel.onkeydown = e => {
        e.stopPropagation();
        if (e.key === 'Escape' && !e.isComposing && !busy) { e.preventDefault(); closeEditor(); }
        if (e.key === 'Enter' && e.isComposing) e.preventDefault();
      };
      form.onsubmit = async e => {
        e.preventDefault();
        if (busy) return;
        if (!valid(scan())) return closeEditor(false);
        const symbol = icon.value.trim() || null;
        if (color === (originalColor || null) && (!projectEditor || symbol === (original?.icon || null))) return closeEditor();
        // Omit untouched project fields so a concurrent edit in another window is preserved.
        const change = projectEditor ? { type:'projectIdentity',key:id }
          : { type:'sessionColor',host:target.host,id:target.id,color };
        if (projectEditor) {
          if (color !== (originalColor || null)) change.color = color;
          if (symbol !== (original?.icon || null)) change.icon = symbol;
        }
        busy = true;
        for (const input of form.elements) input.disabled = true;
        setText(status, '正在保存…');
        try {
          await save(change);
          if (current === editor) closeEditor();
        } catch {
          if (current !== editor) return;
          busy = false;
          for (const input of form.elements) input.disabled = false;
          setText(status, '保存失败，请重试。');
        }
      };
      if (panel.showModal) panel.showModal(); else panel.open = true;
      const rect = opener.getBoundingClientRect();
      panel.style.left = Math.max(8, Math.min(rect.left,innerWidth-panel.offsetWidth-8)) + 'px';
      panel.style.top = Math.max(8, Math.min(rect.bottom+4,innerHeight-panel.offsetHeight-8)) + 'px';
      (choices.get(color) || reset).focus();
    }

    function addSessionSettings(form, target) {
      const edit = button('会话颜色…');
      edit.dataset.cstiSessionEdit = ''; edit.setAttribute('aria-haspopup','dialog');
      edit.onclick = () => {
        const view = scan();
        const item = view.rows.find(r => targetKey(r.target) === targetKey(target));
        if (item) open(edit, target, view.membership.get(item.row));
      };
      const footer = form.querySelector('footer');
      if (footer) footer.before(edit); else form.append(edit);
    }

    function clearProject(row, control) {
      control.remove();
      row.removeAttribute('data-csti-project-row');
      row.removeAttribute('data-csti-colored');
      property(row,'--csti-color',null);
      property(row,'--csti-anchor',null);
    }
    function projectControls(view) {
      const live = new Set();
      for (const project of view.projects) {
        const { row, id, name } = project;
        if (!row?.parentElement) continue;
        live.add(row);
        let control = triggers.get(row);
        if (!control) {
          control = button('');
          control.dataset.cstiProjectEdit = '';
          control.setAttribute('aria-haspopup','dialog');
          const anchor = '--csti-project-' + (++nextAnchor);
          control.style.setProperty('--csti-anchor',anchor);
          control.onclick = e => {
            e.stopPropagation(); e.preventDefault();
            const current = scan().projects.find(p => p.row === row);
            if (current) open(control, null, current, true);
          };
          for (const type of ['pointerdown','mousedown','keydown','keyup','dblclick']) control.addEventListener(type, e => e.stopPropagation());
          triggers.set(row,control);
        }
        const info = projects.get(id);
        row.toggleAttribute('data-csti-project-row',true);
        property(row,'--csti-anchor', control.style.getPropertyValue('--csti-anchor'));
        property(row,'--csti-color',info?.color);
        property(control,'--csti-color',info?.color);
        row.toggleAttribute('data-csti-colored',Boolean(info?.color));
        attr(control,'aria-label','设置项目外观：' + name);
        attr(control,'title','设置项目外观：' + name);
        setText(control, info?.icon || '◈');
        if (row.nextSibling !== control) row.after(control);
      }
      for (const [row,control] of triggers) if (!live.has(row)) {
        clearProject(row,control); triggers.delete(row);
      }
    }
    function paintActive(active) {
      const info = projects.get(active?.project?.id);
      const color = active?.target && (sessions.get(targetKey(active.target)) || info?.color);
      const visible = active && (info?.icon || color);
      const name = active?.project?.name || palette.get(color) || color;
      const label = (info?.icon ? info.icon + ' ' : '') + (name || '');
      const nextComposer = visible && active.composer;
      if (composer && composer !== nextComposer) {
        composer.removeAttribute('data-csti-composer');
        composer.removeAttribute('data-csti-colored');
        property(composer,'--csti-color',null);
      }
      composer = nextComposer;
      if (composer?.parentNode) {
        composer.toggleAttribute('data-csti-composer',true);
        composer.toggleAttribute('data-csti-colored',Boolean(color));
        property(composer,'--csti-color',color);
        setText(composerBadge, label);
        property(composerBadge,'--csti-color',color);
        if (composer.nextSibling !== composerBadge) composer.after(composerBadge);
      } else if (composerBadge.parentNode) composerBadge.remove();
      if (visible && active.header) {
        setText(badge, label);
        property(badge,'--csti-color',color);
        attr(badge,'title',[name, active.title].filter(Boolean).join(' / '));
        if (badge.parentNode !== active.header) active.header.prepend(badge);
      } else if (badge.parentNode) badge.remove();
    }
    function clearRow(row) {
      row.removeAttribute('data-csti-row'); row.removeAttribute('data-csti-filtered');
      property(row,'--csti-color',null);
    }
    function clearClones(liveRows) {
      // The shell can clone already-decorated sidebar subtrees. The new nodes
      // carry our attributes but do not have our event handlers or ownership.
      const selector = '[data-csti-project-edit],[data-csti-project-row],[data-csti-row],[data-csti-filtered],'
        + '[data-csti-composer],[data-csti-badge],[data-csti-composer-badge]';
      for (const node of document.querySelectorAll(selector)) {
        if (node.hasAttribute('data-csti-project-edit')) {
          if (triggers.get(node.previousElementSibling) !== node) node.remove();
        } else if (node.hasAttribute('data-csti-project-row')) {
          if (!triggers.has(node)) {
            node.removeAttribute('data-csti-project-row'); node.removeAttribute('data-csti-colored');
            property(node,'--csti-anchor',null); property(node,'--csti-color',null);
          }
        } else if (node.hasAttribute('data-csti-badge') || node.hasAttribute('data-csti-composer-badge')) {
          if (node !== badge && node !== composerBadge) node.remove();
        } else if (node.hasAttribute('data-csti-composer')) {
          if (node !== composer) {
            node.removeAttribute('data-csti-composer'); node.removeAttribute('data-csti-colored');
            property(node,'--csti-color',null);
          }
        } else if (!liveRows.has(node)) clearRow(node);
      }
    }
    function render(view = scan()) {
      if (editor && !editor.valid(view)) closeEditor(false);
      projectControls(view);
      const live = new Set(), grouped = new Map();
      for (const { row, target } of view.rows) {
        const color = sessions.get(targetKey(target)) || projects.get(view.membership.get(row)?.id)?.color;
        const scope = row.closest(scroll);
        if (scope) {
          if (!grouped.has(scope)) grouped.set(scope,[]);
          grouped.get(scope).push({ row,color });
        } else row.toggleAttribute('data-csti-filtered',false);
        row.toggleAttribute('data-csti-row',Boolean(color));
        property(row,'--csti-color',color);
        live.add(row); styledRows.add(row);
      }
      for (const row of styledRows) if (!live.has(row)) { clearRow(row); styledRows.delete(row); }
      const entries = [];
      for (const [scope, rows] of grouped) {
        const colors = new Set(rows.map(r => r.color).filter(Boolean));
        // Offer the filter only where there is something to filter. A scope
        // that already has the chip keeps the active choice listed after its
        // last matching row scrolls away, so it can still be cleared.
        const standing = colorFacet.shows(scope);
        if (colorFilter && colorFilter !== 'none' && standing) colors.add(colorFilter);
        const offered = colors.size || (colorFilter && standing);
        const items = offered
          ? [...colors].sort().map(hex => ({ value:hex, label:palette.get(hex) || hex, color:hex }))
            .concat({ value:'none', label:'无颜色', color:null })
          : [];
        entries.push({ scope, items });
        const active = offered ? colorFilter : '';
        for (const { row, color } of rows) {
          row.toggleAttribute('data-csti-filtered', Boolean(active && (color || 'none') !== active));
        }
      }
      colorFacet.apply(entries, colorFilter, next => { colorFilter = next; render(); });
      paintActive(view.active);
      clearClones(live);
    }
    function update(snapshot, view) {
      projects = new Map((snapshot?.projects || []).map(p => [p.key, { icon:p.icon, color:validatedColor(p.color) }]));
      sessions = new Map((snapshot?.sessions || []).map(s => [targetKey(s),validatedColor(s.color)]));
      render(view);
    }
    function stop() {
      closeEditor(false); paintActive(null);
      for (const [row,control] of triggers) clearProject(row,control);
      for (const row of styledRows) clearRow(row);
      colorFacet.stop();
      triggers.clear(); styledRows.clear(); style.remove();
    }
    return { render, update, addSessionSettings, stop };
  }
  globalThis.CodexIdentityUI = { create };
})();
