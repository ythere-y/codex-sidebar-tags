const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { JSDOM } = require('jsdom');

const source = readFileSync(join(__dirname, '../desktop/filter-bar.js'), 'utf8');
const tags = ['甲', '乙'].map(name => ({ value:name, label:name, color:'#2563eb' }));

function fixture(t) {
  const dom = new JSDOM('<aside data-app-action-sidebar-scroll><div id="one">一</div><div id="two">二</div></aside>',
    { runScripts:'outside-only' });
  const { window } = dom, doc = window.document;
  t.after(() => window.close());
  window.eval(source);
  const scope = doc.querySelector('aside');
  const rows = [...doc.querySelectorAll('aside div')];
  // Watch the strip the way the renderer's observer does: any mutation inside
  // the sidebar costs another render pass.
  const watcher = new window.MutationObserver(() => {});
  watcher.observe(scope, { subtree:true, childList:true, attributes:true });
  return { window, doc, scope, rows, api:window.CodexSidebarFilters, watcher };
}
const bar = doc => doc.querySelector('[data-cst-filter-bar]');
const chipText = (doc, id) => doc.querySelector(`[data-cstf-facet=${id}] .cstf-value`).textContent;

test('a settled strip makes no further DOM changes, so the sidebar observer stops re-rendering', t => {
  const { doc, scope, api, watcher } = fixture(t);
  const facet = api.facet({ id:'tag', rank:1, title:'标签', anyLabel:'全部标签' });
  const run = value => facet.apply([{ scope, items:tags }], value, () => {});
  run('');
  watcher.takeRecords();
  run('');
  run('');
  assert.deepEqual(watcher.takeRecords(), [], '无变化时不应再触碰 DOM');
  run('甲');
  assert.ok(watcher.takeRecords().length > 0);
  run('甲');
  assert.deepEqual(watcher.takeRecords(), []);
  assert.equal(chipText(doc, 'tag'), '甲');
});

test('a foreign child in the strip is discarded instead of re-appended forever', t => {
  const { doc, scope, api, window, watcher } = fixture(t);
  const facet = api.facet({ id:'tag', rank:1, title:'标签', anyLabel:'全部标签' });
  const run = () => facet.apply([{ scope, items:tags }], '甲', () => {});
  run();
  const intruder = window.document.createElement('b');
  bar(doc).append(intruder);
  run();
  assert.equal(intruder.isConnected, false, '外来节点应被清掉，否则每一轮都要重排');
  watcher.takeRecords();
  run();
  assert.deepEqual(watcher.takeRecords(), []);
});

test('stopping one facet twice keeps the other facet styled and usable', t => {
  const { doc, scope, api } = fixture(t);
  const tagFacet = api.facet({ id:'tag', rank:1, title:'标签', anyLabel:'全部标签' });
  const colorFacet = api.facet({ id:'color', rank:2, title:'颜色', anyLabel:'全部颜色' });
  const colors = [{ value:'#dc2626', label:'红色', color:'#dc2626' }];
  tagFacet.apply([{ scope, items:tags }], '', () => {});
  colorFacet.apply([{ scope, items:colors }], '', () => {});
  assert.deepEqual([...doc.querySelectorAll('[data-cstf-facet]')].map(node => node.dataset.cstfFacet), ['tag','color']);
  colorFacet.stop();
  colorFacet.stop();
  assert.ok(doc.querySelector('[data-cstf-facet=tag]'), '另一个筛选的胶囊不应被连带移除');
  assert.ok(doc.head.querySelector('style'), '共用样式表不应被提前移除');
  tagFacet.apply([{ scope, items:tags }], '乙', () => {});
  assert.equal(chipText(doc, 'tag'), '乙');
  assert.ok(doc.head.querySelector('style'));
  tagFacet.stop();
  assert.equal(bar(doc), null);
  assert.equal(doc.head.querySelector('style'), null);
});

test('an open menu closes when its choices change underneath it', t => {
  const { doc, scope, api } = fixture(t);
  const facet = api.facet({ id:'tag', rank:1, title:'标签', anyLabel:'全部标签' });
  const run = items => facet.apply([{ scope, items }], '', () => {});
  run(tags);
  const chip = doc.querySelector('[data-cstf-facet=tag] .cstf-chip');
  chip.click();
  assert.equal(chip.getAttribute('aria-expanded'), 'true');
  assert.deepEqual([...doc.querySelectorAll('[data-cst-filter-menu] .cstf-item')].map(node => node.textContent),
    ['全部标签', '甲', '乙']);
  run(tags.slice(0, 1));
  assert.equal(doc.querySelector('[data-cst-filter-menu]'), null, '选项变化后仍开着的菜单可能选中已消失的标签');
  assert.equal(chip.getAttribute('aria-expanded'), 'false');
  chip.click();
  assert.deepEqual([...doc.querySelectorAll('[data-cst-filter-menu] .cstf-item')].map(node => node.textContent),
    ['全部标签', '甲']);
  chip.click();
  assert.equal(doc.querySelector('[data-cst-filter-menu]'), null, '再次点击胶囊应收起菜单');
});

test('the menu picks a value, moves focus with the arrow keys and leaves on Escape', t => {
  const { doc, scope, api, window } = fixture(t);
  const facet = api.facet({ id:'tag', rank:1, title:'标签', anyLabel:'全部标签' });
  const picked = [];
  let value = '';
  const run = () => facet.apply([{ scope, items:tags }], value, next => { value = next; run(); picked.push(next); });
  run();
  const chip = () => doc.querySelector('[data-cstf-facet=tag] .cstf-chip');
  chip().click();
  const items = [...doc.querySelectorAll('[data-cst-filter-menu] .cstf-item')];
  assert.equal(doc.activeElement, items[0], '打开时焦点应落在当前选项上');
  const press = key => doc.querySelector('[data-cst-filter-menu]')
    .dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles:true, cancelable:true }));
  press('ArrowUp');
  assert.equal(doc.activeElement, items.at(-1), '上下键应在选项间循环');
  press('ArrowDown');
  assert.equal(doc.activeElement, items[0]);
  press('Escape');
  assert.equal(doc.querySelector('[data-cst-filter-menu]'), null);
  assert.equal(doc.activeElement, chip(), 'Esc 后焦点应回到胶囊');
  chip().click();
  [...doc.querySelectorAll('[data-cst-filter-menu] .cstf-item')].find(node => node.textContent === '乙').click();
  assert.deepEqual(picked, ['乙']);
  assert.equal(chipText(doc, 'tag'), '乙');
  doc.querySelector('[data-cstf-facet=tag] .cstf-clear').click();
  assert.deepEqual(picked, ['乙', '']);
  assert.equal(chipText(doc, 'tag'), '');
});

test('the summary counts what survives both filters and clears itself when nothing is filtered', t => {
  const { doc, scope, rows, api } = fixture(t);
  const facet = api.facet({ id:'tag', rank:1, title:'标签', anyLabel:'全部标签' });
  const summary = () => doc.querySelector('[data-cst-filter-bar] .cstf-summary').textContent;
  facet.apply([{ scope, items:tags }], '', () => {});
  api.summarize([{ scope, rows }]);
  assert.equal(summary(), '');
  rows[0].setAttribute('data-cst-hidden', '');
  facet.apply([{ scope, items:tags }], '甲', () => {});
  api.summarize([{ scope, rows }]);
  assert.equal(summary(), '显示 1 / 2');
  // The other filter's attribute counts the same way.
  rows[1].setAttribute('data-csti-filtered', '');
  api.summarize([{ scope, rows }]);
  assert.equal(summary(), '显示 0 / 2');
  facet.apply([{ scope, items:tags }], '', () => {});
  assert.equal(summary(), '');
});

test('a scope with nothing to offer gets no chip, even while another scope has a selection', t => {
  const { doc, scope, api } = fixture(t);
  const other = doc.createElement('aside');
  other.setAttribute('data-app-action-sidebar-scroll', '');
  doc.body.append(other);
  const facet = api.facet({ id:'color', rank:2, title:'颜色', anyLabel:'全部颜色' });
  facet.apply([{ scope, items:[{ value:'#dc2626', label:'红色', color:'#dc2626' }] }, { scope:other, items:[] }],
    '#dc2626', () => {});
  assert.ok(scope.querySelector('[data-cstf-facet=color]'));
  assert.equal(other.querySelector('[data-cst-filter-bar]'), null);
  assert.equal(doc.querySelectorAll('[data-cst-filter-bar]').length, 1);
});
