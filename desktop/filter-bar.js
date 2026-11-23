// One control strip at the top of the host sidebar. The label filter in
// renderer.js and the colour filter in identity-ui.js each register a chip
// here, so the sidebar keeps a single row of controls instead of two stacked
// native selects. This module owns the strip, its menus and their cleanup.
(() => {
  const barAttr = 'data-cst-filter-bar';
  const menuAttr = 'data-cst-filter-menu';
  // Both filters hide rows with their own attribute. The strip is the one place
  // that reports the combined result back to the user.
  const hiddenRow = '[data-cst-hidden],[data-csti-filtered],[data-cst-progress-hidden]';
  const css = `
    [${barAttr}] {
      --cstf-line:color-mix(in srgb, CanvasText 15%, transparent);
      --cstf-fill:color-mix(in srgb, CanvasText 5%, transparent);
      box-sizing:border-box; display:flex; align-items:center; flex-wrap:wrap; gap:5px;
      margin:7px 10px 5px; padding:0; max-width:100%;
      font:500 11px/1 -apple-system, system-ui, sans-serif; color:CanvasText;
      -webkit-app-region:no-drag;
    }
    [${barAttr}] .cstf-facet {
      display:inline-flex; align-items:stretch; min-width:0; max-width:100%;
      border-radius:999px; background:var(--cstf-fill);
      box-shadow:inset 0 0 0 1px var(--cstf-line);
    }
    [${barAttr}] .cstf-facet[data-cstf-active] {
      --cstf-line:color-mix(in srgb, var(--cstf-color, CanvasText) 40%, transparent);
      --cstf-fill:color-mix(in srgb, var(--cstf-color, CanvasText) 13%, Canvas);
      color:color-mix(in srgb, var(--cstf-color, CanvasText) 52%, CanvasText);
    }
    [${barAttr}] button {
      margin:0; border:0; padding:0; background:transparent; color:inherit;
      font:inherit; cursor:pointer; -webkit-app-region:no-drag;
    }
    [${barAttr}] .cstf-chip {
      display:inline-flex; align-items:center; gap:4px; min-width:0; height:22px;
      padding-inline:8px; border-radius:999px;
    }
    [${barAttr}] .cstf-facet[data-cstf-active] .cstf-chip {padding-inline-end:4px}
    [${barAttr}] .cstf-chip:hover {background:color-mix(in srgb, CanvasText 7%, transparent)}
    [${barAttr}] .cstf-dot {
      flex:none; width:7px; height:7px; border-radius:50%;
      background:var(--cstf-color, currentColor); box-shadow:inset 0 0 0 1px #0000001f;
    }
    [${barAttr}] .cstf-label {display:inline-flex; align-items:baseline; min-width:0; gap:0}
    [${barAttr}] .cstf-kind {flex:none; white-space:nowrap}
    [${barAttr}] .cstf-facet[data-cstf-active] .cstf-kind {opacity:.6; font-weight:450}
    [${barAttr}] .cstf-value {
      min-width:0; max-width:6.5em; overflow:hidden; text-overflow:ellipsis;
      white-space:nowrap; font-weight:600;
    }
    [${barAttr}] .cstf-value:not(:empty)::before {content:'·'; margin-inline:.3em; opacity:.45; font-weight:450}
    [${barAttr}] .cstf-caret {flex:none; font-size:9px; opacity:.5; margin-inline-start:2px}
    [${barAttr}] .cstf-clear {
      display:grid; place-items:center; flex:none; width:17px; margin-inline-end:2px;
      border-radius:999px; font-size:9px; opacity:.6;
    }
    [${barAttr}] .cstf-clear:hover {opacity:1; background:color-mix(in srgb, CanvasText 12%, transparent)}
    [${barAttr}] .cstf-facet:not([data-cstf-active]) .cstf-dot,
    [${barAttr}] .cstf-facet:not([data-cstf-active]) .cstf-clear {display:none}
    [${barAttr}] .cstf-facet[data-cstf-empty] .cstf-dot {
      background:transparent; box-shadow:inset 0 0 0 1.5px color-mix(in srgb, CanvasText 45%, transparent);
    }
    [${barAttr}] .cstf-summary {
      flex:none; margin-inline-start:auto; font-size:10px; font-weight:450;
      white-space:nowrap; color:color-mix(in srgb, CanvasText 52%, Canvas);
    }
    [${barAttr}] :focus-visible {outline:2px solid Highlight; outline-offset:1px}
    [${menuAttr}] {
      box-sizing:border-box; position:fixed; inset:auto; margin:0; padding:5px;
      width:max-content; min-width:148px; max-width:min(248px, calc(100vw - 16px));
      max-height:min(50vh, calc(100vh - 16px)); overflow:auto;
      border:1px solid color-mix(in srgb, CanvasText 16%, Canvas); border-radius:11px;
      color:CanvasText; background:Canvas; box-shadow:0 12px 32px #0003, 0 1px 3px #0002;
      z-index:2147483647; font:12px/1.4 -apple-system, system-ui, sans-serif;
      -webkit-app-region:no-drag;
    }
    [${menuAttr}]::backdrop {background:transparent}
    [${menuAttr}] .cstf-item {
      display:flex; align-items:center; gap:7px; box-sizing:border-box; width:100%;
      margin:0; padding:5px 8px; border:0; border-radius:7px;
      font:inherit; color:inherit; background:transparent; text-align:start; cursor:pointer;
    }
    [${menuAttr}] .cstf-item:hover {background:color-mix(in srgb, CanvasText 8%, Canvas)}
    [${menuAttr}] .cstf-item[aria-checked=true] {font-weight:600}
    [${menuAttr}] .cstf-item[aria-checked=true]::after {content:'✓'; margin-inline-start:auto; padding-inline-start:6px}
    [${menuAttr}] .cstf-item-text {min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap}
    [${menuAttr}] .cstf-swatch {
      flex:none; width:11px; height:11px; border-radius:50%;
      background:var(--cstf-color, CanvasText); box-shadow:inset 0 0 0 1px #0000002b;
    }
    [${menuAttr}] .cstf-swatch-none {background:transparent; box-shadow:inset 0 0 0 1.5px color-mix(in srgb, CanvasText 42%, Canvas)}
    [${menuAttr}] .cstf-swatch-any {visibility:hidden}
    [${menuAttr}] .cstf-note {
      margin:5px 4px 1px; padding-top:5px; font-size:10px; line-height:1.35;
      border-top:1px solid color-mix(in srgb, CanvasText 11%, Canvas);
      color:color-mix(in srgb, CanvasText 52%, Canvas);
    }
    [${menuAttr}] :focus-visible {outline:2px solid Highlight; outline-offset:-2px}
  `;
  const el = (name, text, className) => {
    const node = document.createElement(name);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
  };
  const setText = (node, text) => { if (node.textContent !== text) node.textContent = text; };
  const attr = (node, name, value) => { if (node.getAttribute(name) !== value) node.setAttribute(name, value); };
  function property(node, name, value) {
    if (node.style.getPropertyValue(name) === (value || '')) return;
    if (value) node.style.setProperty(name, value);
    else node.style.removeProperty(name);
  }

  const strips = new Map();    // scope -> { node, summary, chips:Map(facet id -> chip) }
  const ranks = new Map();     // facet id -> display order
  let sheet = null, live = 0, open = null, nextMenu = 0;

  function install() {
    if (sheet?.isConnected) return;
    sheet = el('style', css);
    document.head.append(sheet);
  }
  function strip(scope) {
    // Re-check the stylesheet here too: the host can replace document.head,
    // and the strip must never come back unstyled.
    install();
    let found = strips.get(scope);
    if (!found) {
      const node = el('div');
      node.setAttribute(barAttr, '');
      node.setAttribute('role', 'group');
      node.setAttribute('aria-label', '侧栏筛选');
      // The host binds its own sidebar shortcuts; typing in a menu must not
      // reach them. Pointer events stay untouched so menus light-dismiss.
      for (const type of ['keydown', 'keyup', 'dblclick']) node.addEventListener(type, e => e.stopPropagation());
      const summary = el('span', '', 'cstf-summary');
      summary.setAttribute('role', 'status');
      found = { node, summary, chips:new Map(), rows:[] };
      strips.set(scope, found);
    }
    if (found.node.parentNode !== scope) scope.prepend(found.node);
    return found;
  }
  function arrange(bar) {
    const wanted = [...bar.chips]
      .sort((a, b) => (ranks.get(a[0]) ?? 0) - (ranks.get(b[0]) ?? 0))
      .map(([, chip]) => chip);
    wanted.push(bar.summary);
    const current = [...bar.node.children];
    // Only touch the DOM on a real change: every mutation here comes back as a
    // sidebar observation and would otherwise re-render forever. replaceChildren
    // also discards anything foreign, which append would re-detect every pass.
    if (current.length === wanted.length && wanted.every((node, i) => current[i] === node)) return;
    bar.node.replaceChildren(...wanted);
  }
  function retire(scope) {
    const bar = strips.get(scope);
    if (!bar || bar.chips.size) return;
    bar.node.remove();
    strips.delete(scope);
  }
  // Each facet hides rows before it hands its chip over, so the count is
  // recomputed on every change rather than only once per sidebar scan.
  function recount(bar) {
    const filtering = [...bar.chips.values()].some(chip => chip.hasAttribute('data-cstf-active'));
    if (!filtering || !bar.rows.length) return setText(bar.summary, '');
    let shown = 0;
    for (const row of bar.rows) if (!row.matches(hiddenRow)) shown++;
    setText(bar.summary, `显示 ${shown} / ${bar.rows.length}`);
  }
  function closeMenu(restoreFocus = false) {
    if (!open) return;
    const { node, chip } = open;
    open = null;
    attr(chip, 'aria-expanded', 'false');
    if (node.hidePopover && node.isConnected) { try { node.hidePopover(); } catch {} }
    node.remove();
    if (restoreFocus && chip.isConnected) chip.focus();
  }
  function openMenu(facet, slot) {
    const chip = slot.chip;
    if (open?.chip === chip) return closeMenu(true);
    closeMenu();
    const node = el('div');
    node.setAttribute(menuAttr, '');
    node.id = 'cstf-menu-' + (++nextMenu);
    if ('popover' in node) node.popover = 'auto';
    const list = el('div', '', 'cstf-list');
    list.setAttribute('role', 'menu');
    list.setAttribute('aria-label', facet.title);
    node.append(list);
    attr(chip, 'aria-controls', node.id);
    const items = [];
    for (const choice of [{ value:'', label:facet.anyLabel, any:true }, ...slot.items]) {
      const item = el('button', '', 'cstf-item');
      item.type = 'button';
      item.setAttribute('role', 'menuitemradio');
      item.setAttribute('aria-checked', String(choice.value === facet.value));
      item.title = choice.label;
      const swatch = el('span', '', 'cstf-swatch');
      if (choice.any) swatch.classList.add('cstf-swatch-any');
      else if (choice.color) property(swatch, '--cstf-color', choice.color);
      else swatch.classList.add('cstf-swatch-none');
      item.append(swatch, el('span', choice.label, 'cstf-item-text'));
      item.onclick = () => { closeMenu(true); facet.pick(choice.value); };
      list.append(item);
      items.push(item);
    }
    const note = el('p', '只筛选侧栏已加载的会话', 'cstf-note');
    note.id = node.id + '-note';
    list.setAttribute('aria-describedby', note.id);
    node.append(note);
    node.addEventListener('keydown', event => {
      event.stopPropagation();
      if (event.isComposing) return;
      const step = { ArrowDown:1, ArrowUp:-1 }[event.key];
      if (step) {
        event.preventDefault();
        const at = items.indexOf(document.activeElement);
        items[(at + step + items.length * 2) % items.length].focus();
      } else if (event.key === 'Escape' || event.key === 'Tab') {
        event.preventDefault();
        closeMenu(true);
      }
    });
    node.addEventListener('toggle', event => { if (event.newState === 'closed' && open?.node === node) closeMenu(); });
    document.body.append(node);
    open = { node, chip };
    attr(chip, 'aria-expanded', 'true');
    if (node.showPopover) { try { node.showPopover(); } catch {} }
    const box = chip.getBoundingClientRect();
    const gap = 5;
    const below = box.bottom + gap;
    const top = below + node.offsetHeight <= innerHeight - gap ? below : box.top - node.offsetHeight - gap;
    node.style.left = Math.max(gap, Math.min(box.left, innerWidth - node.offsetWidth - gap)) + 'px';
    node.style.top = Math.max(gap, top) + 'px';
    (items.find(item => item.getAttribute('aria-checked') === 'true') || items[0]).focus();
  }

  // A facet is one chip: a title, the choices it offers per sidebar scope, and
  // the single selected value shared by every scope in the window.
  function facet({ id, rank, title, anyLabel }) {
    install();
    live++;
    ranks.set(id, rank);
    const slots = new Map();   // scope -> { wrap, chip, dot, value, items }
    const state = { title, anyLabel, value:'', pick: () => {} };
    let stopped = false;

    function build() {
      const wrap = el('span', '', 'cstf-facet');
      wrap.dataset.cstfFacet = id;
      const chip = el('button', '', 'cstf-chip');
      chip.type = 'button';
      chip.setAttribute('aria-haspopup', 'menu');
      chip.setAttribute('aria-expanded', 'false');
      const dot = el('span', '', 'cstf-dot');
      dot.setAttribute('aria-hidden', 'true');
      const label = el('span', '', 'cstf-label');
      const value = el('span', '', 'cstf-value');
      label.append(el('span', title, 'cstf-kind'), value);
      const caret = el('span', '▾', 'cstf-caret');
      caret.setAttribute('aria-hidden', 'true');
      chip.append(dot, label, caret);
      const clear = el('button', '✕', 'cstf-clear');
      clear.type = 'button';
      const slot = { wrap, chip, dot, value, items:[] };
      chip.onclick = event => { event.preventDefault(); openMenu(state, slot); };
      clear.onclick = event => { event.preventDefault(); state.pick(''); };
      attr(clear, 'aria-label', '清除' + title + '筛选');
      attr(clear, 'title', '清除' + title + '筛选');
      wrap.append(chip, clear);
      return slot;
    }
    function paint(slot) {
      const chosen = state.value ? slot.items.find(item => item.value === state.value) : null;
      // A tag can disappear from another window while it is still selected here.
      const label = state.value ? (chosen?.label ?? state.value) : '';
      slot.wrap.toggleAttribute('data-cstf-active', Boolean(state.value));
      slot.wrap.toggleAttribute('data-cstf-empty', Boolean(state.value) && !chosen?.color);
      property(slot.wrap, '--cstf-color', chosen?.color || '');
      setText(slot.value, label);
      attr(slot.chip, 'aria-label', state.value ? title + '筛选：' + label + '，更改或清除' : '按' + title + '筛选');
      attr(slot.chip, 'title', state.value ? title + '：' + label : '按' + title + '筛选侧栏已加载的会话');
    }
    // entries: [{ scope, items:[{ value, label, color }] }]
    function apply(entries, value, onPick) {
      state.value = value || '';
      state.pick = next => { if (next !== state.value) onPick(next); };
      const kept = new Set();
      for (const { scope, items } of entries) {
        // An empty list means this scope has nothing to filter, even while
        // another scope holds a selection: no chip is shown there.
        if (!items.length) continue;
        kept.add(scope);
        const bar = strip(scope);
        let slot = slots.get(scope);
        if (!slot) { slot = build(); slots.set(scope, slot); }
        slot.items = items;
        // An open menu holds a snapshot of the choices. Close it rather than
        // let a vanished entry be picked.
        const listed = items.map(item => [item.value, item.label, item.color].join('\u0000')).join('\u0001');
        if (slot.listed !== listed) {
          if (slot.listed !== undefined && open?.chip === slot.chip) closeMenu(true);
          slot.listed = listed;
        }
        bar.chips.set(id, slot.wrap);
        if (slot.wrap.parentNode !== bar.node) bar.node.append(slot.wrap);
        paint(slot);
        arrange(bar);
        recount(bar);
      }
      for (const [scope, slot] of slots) if (!kept.has(scope)) {
        slot.wrap.remove();
        slots.delete(scope);
        const bar = strips.get(scope);
        if (bar) { bar.chips.delete(id); arrange(bar); recount(bar); retire(scope); }
      }
      if (open && !open.chip.isConnected) closeMenu();
      sweep();
    }
    function stop() {
      // One facet must not be able to tear down the shared strip twice: the
      // second pass would take the stylesheet and the other facet's chips.
      if (stopped) return;
      stopped = true;
      for (const [scope, slot] of slots) {
        slot.wrap.remove();
        const bar = strips.get(scope);
        if (bar) { bar.chips.delete(id); retire(scope); }
      }
      slots.clear();
      ranks.delete(id);
      if (open && !open.chip.isConnected) closeMenu();
      if (--live > 0) return;
      closeMenu();
      for (const bar of strips.values()) bar.node.remove();
      strips.clear();
      for (const node of document.querySelectorAll(`[${barAttr}],[${menuAttr}]`)) node.remove();
      sheet?.remove();
      sheet = null;
    }
    return { apply, stop, shows:scope => slots.has(scope) };
  }

  // The host shell can clone a decorated sidebar subtree. Copies carry our
  // attributes without our handlers, so only the nodes we track may stay.
  function sweep() {
    for (const node of document.querySelectorAll(`[${barAttr}]`)) {
      if (strips.get(node.parentNode)?.node !== node) node.remove();
    }
    for (const node of document.querySelectorAll(`[${menuAttr}]`)) {
      if (open?.node !== node) node.remove();
    }
  }
  // rows: every scanned sidebar row, so the count reflects both filters.
  function summarize(entries) {
    for (const { scope, rows } of entries) {
      const bar = strips.get(scope);
      if (!bar) continue;
      bar.rows = rows;
      recount(bar);
    }
  }
  globalThis.CodexSidebarFilters = {
    facet, summarize,
    // The strip must land on the same ancestor for every facet, or the chips
    // would end up in two different containers.
    scopeSelector:'[data-app-action-sidebar-scroll],[data-sidebar-navigation-root],[data-app-shell-page-sidebar]',
    barSelector:`[${barAttr}]`,
    selector:`[${barAttr}],[${menuAttr}]`,
  };
})();
