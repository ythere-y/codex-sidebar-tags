const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { JSDOM } = require('jsdom');

const script = readFileSync(join(__dirname, '../desktop/identity-ui.js'), 'utf8');
const bar = readFileSync(join(__dirname, '../desktop/filter-bar.js'), 'utf8');
function fixture(t, save = async () => {}) {
  const dom = new JSDOM('<aside data-app-action-sidebar-scroll><div id="project"><button id="p">Atlas</button><div id="one">Task one</div></div><div id="two">Task two</div></aside><header></header><form id="composer"><div contenteditable="true">draft</div></form>', { runScripts:'outside-only' });
  const { window } = dom, doc = window.document;
  const project = { id:'p1', name:'Atlas', row:doc.querySelector('#p'), container:doc.querySelector('#project') };
  const rows = ['one', 'two'].map(id => ({ row:doc.getElementById(id), target:{ host:'localhost', id } }));
  const view = { projects:[project], membership:new Map([[rows[0].row, project]]), rows,
    active:{ target:rows[0].target, project, title:'Task one', header:doc.querySelector('header'), composer:doc.querySelector('#composer') } };
  window.eval(bar);
  window.eval(script);
  const ui = window.CodexIdentityUI.create({ scan:() => view, save });
  t.after(() => { ui.stop(); window.close(); });
  return { window, doc, ui, view, rows, project };
}
const purple = '#9333ea', red = '#dc2626';
// Drive the shared filter strip the way a user does: open the chip menu, pick
// an entry, or press the chip's clear button.
function pickFilter(doc, facet, label) {
  doc.querySelector(`[data-cstf-facet=${facet}] .cstf-chip`).click();
  const menu = doc.querySelector('[data-cst-filter-menu]');
  const item = [...menu.querySelectorAll('.cstf-item')].find(node => node.textContent === label);
  assert.ok(item, '菜单缺少选项：' + label);
  item.click();
}
const clearFilter = (doc, facet) => doc.querySelector(`[data-cstf-facet=${facet}] .cstf-clear`).click();

test('effective color follows project membership, session override and navigation cleanup', t => {
  const { doc, ui, rows, view } = fixture(t);
  const project = { key:'p1', color:purple, icon:'🛰' };
  const overridden = { host:'localhost', id:'one', color:red };
  ui.update({ projects:[project], sessions:[overridden] });
  const [first, second] = rows.map(r => r.row);
  assert.equal(first.style.getPropertyValue('--csti-color'), red);
  assert.equal(second.hasAttribute('data-csti-row'), false);
  assert.match(doc.querySelector('header').textContent, /🛰.*Atlas/);
  assert.equal(view.active.composer.style.getPropertyValue('--csti-color'), red);
  assert.equal(view.active.composer.querySelector('[contenteditable]').textContent, 'draft');
  ui.update({ projects:[project], sessions:[] });
  assert.equal(first.style.getPropertyValue('--csti-color'), purple);
  view.membership.clear(); view.active = null;
  ui.render();
  assert.equal(first.hasAttribute('data-csti-row'), false);
  assert.equal(doc.querySelector('header').textContent, '');
  assert.equal(doc.querySelector('#composer').hasAttribute('data-csti-composer'), false);
  ui.stop();
  assert.equal(doc.querySelector('[data-csti-project-edit]'), null);
});

test('effective-color filter combines with existing label filtering and respects unrecognized rows', t => {
  const { doc, ui, rows } = fixture(t);
  const scope = doc.querySelector('aside');
  const unknown = doc.createElement('div'); scope.append(unknown);
  rows[0].row.setAttribute('data-cst-hidden','');
  ui.update({ projects:[{ key:'p1', color:purple, icon:null }], sessions:[{ host:'localhost', id:'two',color:red }] });
  pickFilter(doc, 'color', '红色');
  assert.equal(rows[0].row.hasAttribute('data-csti-filtered'), true);
  assert.equal(rows[1].row.hasAttribute('data-csti-filtered'), false);
  assert.equal(unknown.hasAttribute('data-csti-filtered'), false);
  const chip = doc.querySelector('[data-cstf-facet=color]');
  assert.equal(chip.querySelector('.cstf-value').textContent, '红色');
  assert.equal(chip.style.getPropertyValue('--cstf-color'), red);
  clearFilter(doc, 'color');
  assert.equal(rows[0].row.hasAttribute('data-csti-filtered'), false);
  assert.equal(rows[0].row.hasAttribute('data-cst-hidden'), true);
  assert.equal(chip.hasAttribute('data-cstf-active'), false);
  assert.equal(chip.querySelector('.cstf-value').textContent, '');
});

test('an uncolored sidebar shows no filter strip, and "无颜色" keeps only uncolored rows', t => {
  const { doc, ui, rows } = fixture(t);
  ui.update({ projects:[], sessions:[] });
  assert.equal(doc.querySelector('[data-cst-filter-bar]'), null);
  ui.update({ projects:[], sessions:[{ host:'localhost', id:'one', color:red }] });
  pickFilter(doc, 'color', '无颜色');
  assert.equal(rows[0].row.hasAttribute('data-csti-filtered'), true);
  assert.equal(rows[1].row.hasAttribute('data-csti-filtered'), false);
  // The choice survives its last colored row going away, so it can be cleared.
  ui.update({ projects:[], sessions:[] });
  assert.equal(doc.querySelector('[data-cstf-facet=color] .cstf-value').textContent, '无颜色');
  clearFilter(doc, 'color');
  assert.equal(doc.querySelector('[data-cst-filter-bar]'), null);
  assert.equal(rows[0].row.hasAttribute('data-csti-filtered'), false);
});

test('a recycled project editor closes before its change can be saved', t => {
  const edits = [];
  const { doc, ui, view } = fixture(t, async change => { edits.push(change); });
  ui.update({ projects:[], sessions:[] });
  doc.querySelector('[data-csti-project-edit]').click();
  const dialog = doc.querySelector('dialog');
  assert.ok(dialog);
  view.projects[0] = { ...view.projects[0], id:'p2' };
  dialog.querySelector('form').requestSubmit();
  assert.equal(doc.querySelector('dialog'), null);
  assert.deepEqual(edits, []);
});

test('ungrouped session can save any color and retry a failed reset without discarding tag edits', async t => {
  const changes = [];
  let reject = false;
  const { doc, ui, rows } = fixture(t, async change => {
    if (reject) throw Error('offline');
    changes.push(change);
  });
  ui.update({ projects:[], sessions:[] });
  const tagForm = doc.createElement('form'); rows[1].row.after(tagForm);
  const draft = doc.createElement('input'); draft.value = 'existing draft'; tagForm.append(draft);
  ui.addSessionSettings(tagForm, rows[1].target);
  tagForm.querySelector('button').click();
  const color = doc.querySelector('[data-csti-dialog] input[type=color]');
  color.value = '#1234ab'; color.dispatchEvent(new doc.defaultView.Event('input'));
  color.form.requestSubmit();
  await new Promise(done => setTimeout(done,0));
  assert.deepEqual({ ...changes[0] }, { type:'sessionColor',host:'localhost',id:'two',color:'#1234ab' });
  assert.equal(draft.value,'existing draft');
  ui.update({ projects:[], sessions:[{ host:'localhost', id:'two',color:'#1234ab' }] });
  tagForm.querySelector('button').click();
  const dialog = doc.querySelector('[data-csti-dialog]');
  [...dialog.querySelectorAll('button')].find(node => node.textContent.includes('默认')).click();
  reject = true; dialog.querySelector('form').requestSubmit();
  await new Promise(done => setTimeout(done,0));
  assert.match(dialog.querySelector('[role=status]').textContent, /重试/);
  reject = false; dialog.querySelector('form').requestSubmit();
  await new Promise(done => setTimeout(done,0));
  assert.equal(changes[1].color,null);
  assert.equal(draft.value,'existing draft');
});

test('icon-only project is readable at the composer, with no mutation to the prompt', t => {
  const { doc, ui, view } = fixture(t);
  ui.update({ projects:[{ key:'p1', color:null, icon:'⭐' }], sessions:[] });
  assert.equal(view.active.composer.querySelector('[data-csti-composer-badge]'),null);
  assert.equal(view.active.composer.nextElementSibling.textContent,'⭐ Atlas');
  assert.equal(view.active.composer.textContent,'draft');
  assert.equal(doc.querySelectorAll('[data-csti-composer][data-csti-colored]').length,0);
});

test('cloned decorations and hidden rows are cleared, including after rendering an uncolored scope', t => {
  const { doc, ui, view } = fixture(t);
  ui.update({ projects:[{ key:'p1', color:purple,icon:'★' }], sessions:[] });
  pickFilter(doc, 'color', '紫色');
  const clone = doc.querySelector('aside').cloneNode(true);
  doc.body.append(clone);
  const ghostHeader = view.active.header.cloneNode(true);
  doc.body.append(ghostHeader);
  const unstyledRow = clone.querySelector('#two');
  view.rows.push({ row:unstyledRow, target:{ host:'localhost',id:'three' } });
  ui.render();
  assert.equal(clone.querySelector('[data-csti-project-edit],[data-csti-project-row],[data-csti-row],[data-csti-filtered],[data-cst-filter-bar]'),null);
  assert.equal(ghostHeader.textContent,'');
  assert.equal(doc.querySelectorAll('[data-csti-project-edit]').length,1);
  assert.equal(doc.querySelectorAll('[data-cst-filter-bar]').length,1);
});

test('saving an icon leaves a newer color from another window untouched', async t => {
  const changes = [];
  const { doc, ui } = fixture(t, async change => changes.push(change));
  ui.update({ projects:[{ key:'p1',color:purple,icon:'◆' }], sessions:[] });
  doc.querySelector('[data-csti-project-edit]').click();
  const icon = doc.querySelector('dialog input[type=text]');
  icon.value = '📚';
  ui.update({ projects:[{ key:'p1',color:red,icon:'◆' }], sessions:[] });
  icon.form.requestSubmit();
  await new Promise(done => setTimeout(done,0));
  assert.deepEqual({ ...changes[0] },{ type:'projectIdentity',key:'p1',icon:'📚' });
});
