const { test } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');

test('changes and resets a shared tag color without editing associations; cancel discards a draft', t => {
  const dom = new JSDOM('<aside data-app-action-sidebar-scroll></aside>', {runScripts:'outside-only'});
  const w = dom.window, doc = w.document;
  t.after(() => { w.__cst?.stop(); w.close(); });
  const rows = [1, 2].map(index => {
    const id = '00000000-0000-4000-8000-00000000000' + index;
    const row = doc.createElement('div');
    for (const [key,value] of Object.entries({row:'',kind:'local',id:'local:'+id,'host-id':'localhost'})) {
      row.setAttribute('data-app-action-sidebar-thread-' + key, value);
    }
    row.innerHTML = '<span data-thread-title>测试</span>';
    doc.querySelector('aside').append(row);
    return {host:'localhost',id,tag:'待复核'};
  });
  require('./install-renderer.cjs')(w)();
  const api = w.__cst;
  api.update(rows);
  const open = () => { doc.querySelector('[data-cst-edit]').click(); doc.querySelector('dialog summary').click(); };
  const hex = () => doc.querySelector('[aria-label="十六进制标签颜色"]');
  const update = (node, val) => { node.value = val; node.dispatchEvent(new w.Event('input')); };
  const chipColors = () => [...doc.querySelectorAll('.cst-chip')].map(n => n.style.getPropertyValue('--cst-tag-color'));
  const automaticHue = doc.querySelector('.cst-chip').style.getPropertyValue('--cst-hue');
  assert.ok(automaticHue);
  open();
  update(hex(), '#a12563');
  const composingEnter = new w.KeyboardEvent('keydown', { key:'Enter', isComposing:true, bubbles:true, cancelable:true });
  hex().dispatchEvent(composingEnter);
  assert.ok(composingEnter.defaultPrevented);
  doc.querySelector('dialog form').requestSubmit();
  const pending = api.poll();
  assert.deepEqual(JSON.parse(JSON.stringify(pending.change)), {
    host:rows[0].host,id:rows[0].id,add:[],remove:[],expectedTags:['待复核'],tagColors:[{tag:'待复核',color:'#a12563'}]
  });
  api.update(rows.map(r => ({...r, tagColor:'#A12563'})),pending.token);
  assert.deepEqual(chipColors(), ['#a12563','#a12563']);
  open(); update(hex(), '#123456');
  [...doc.querySelectorAll('dialog button')].find(b => b.textContent === '取消').click();
  assert.equal(api.poll(), null);
  assert.deepEqual(chipColors(), ['#a12563','#a12563']);
  open();
  [...doc.querySelectorAll('dialog button')].find(b => b.textContent === '恢复自动配色').click();
  doc.querySelector('dialog form').requestSubmit();
  assert.deepEqual(JSON.parse(JSON.stringify(api.poll().change.tagColors)), [{tag:'待复核',color:null}]);
  api.update(rows,api.poll().token);
  assert.deepEqual(chipColors(), ['', '']);
  assert.equal(doc.querySelector('.cst-chip').style.getPropertyValue('--cst-hue'), automaticHue);
});
