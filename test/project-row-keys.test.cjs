const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { JSDOM } = require('jsdom');

const scanSource = readFileSync(join(__dirname, '../desktop/project-row-keys.js'), 'utf8');
const id = '00000000-0000-4000-8000-000000000001';
const other = '00000000-0000-4000-8000-000000000002';
const marker = 'data-cst-project-chat-id';
const itemHtml = '<div role="listitem"><div class="sidebar-item"><span data-thread-title>Same title</span></div></div>';

function fixture(t, count = 1) {
  const dom = new JSDOM('<aside data-app-action-sidebar-scroll><div data-sidebar-project-container-id="project:g-p-example">' +
    itemHtml.repeat(count) + '</div></aside>', { runScripts:'outside-only', url:'app://-/index.html' });
  t.after(() => dom.window.close());
  return { scan:dom.window.eval(scanSource), rows:[...dom.window.document.querySelectorAll('[role=listitem]')] };
}

function branch(row, item, props = {children:{}}) {
  return { stateNode:row, tag:5, memoizedProps:props, return:{
    tag:0, memoizedProps:{ children:props.children, item },
    return:{ tag:5, stateNode:row.parentElement },
  } };
}
function bind(row, host) {
  row.__reactFiber$fixture = host;
  row.__reactProps$fixture = host.memoizedProps;
}
const server = value => ({ kind:'server', conversation:{ id:value,
  get messages() { throw Error('Conversation content must not be read'); },
} });

test('project-only ChatGPT wrappers publish source IDs independently of their displayed titles', t => {
  const { scan, rows:[a,b] } = fixture(t,2);
  bind(a,branch(a, server(id)));
  bind(b,branch(b, {kind:'optimistic',conversationId:other}));
  assert.equal(scan(),2);
  assert.equal(a.getAttribute(marker),id);
  assert.equal(b.getAttribute(marker),other);
  // A later React commit reuses a DOM node. The committed props select the new branch.
  const next = branch(a,server(other));
  a.__reactFiber$fixture.alternate = next;
  next.alternate = a.__reactFiber$fixture;
  a.__reactProps$fixture = next.memoizedProps;
  assert.equal(scan(a),1);
  assert.equal(a.getAttribute(marker),other);
  b.closest('[data-sidebar-project-container-id]').removeAttribute('data-sidebar-project-container-id');
  assert.equal(scan(),0);
  assert.equal(a.hasAttribute(marker),false);
  assert.equal(b.hasAttribute(marker),false);
});

test('ambiguous alternates, nested wrappers, untrusted IDs and conflicting native keys clear the marker', t => {
  const { scan, rows:[row] } = fixture(t);
  const host = branch(row, server(id));
  bind(row,host);
  assert.equal(scan(row),1);
  host.alternate = branch(row,server(other),host.memoizedProps);
  assert.equal(scan(row),0);
  assert.equal(row.hasAttribute(marker),false);
  host.alternate = branch(row,server(id),host.memoizedProps);
  assert.equal(scan(row),1);
  host.alternate = null;
  row.setAttribute('data-sidebar-chatgpt-conversation-key','chatgpt:conversation:' + other);
  assert.equal(scan(row),0);
  row.removeAttribute('data-sidebar-chatgpt-conversation-key');
  const title = row.querySelector('[data-thread-title]');
  const link = row.ownerDocument.createElement('a');
  link.setAttribute('data-interactive-row-link','');
  link.href = 'https://example.com/c/' + id;
  title.before(link); link.append(title);
  assert.equal(scan(row),0);
  link.href = '/g/p/c/' + id;
  assert.equal(scan(row),1);
  const wrapper = host.return;
  host.return = { tag:5, stateNode:row.parentElement, return:wrapper };
  assert.equal(scan(row),0);
  host.return = wrapper;
  wrapper.memoizedProps.item = server('invalid');
  assert.equal(scan(row),0);
  wrapper.memoizedProps.item = server(id);
  row.setAttribute('data-app-action-sidebar-thread-row','');
  assert.equal(scan(row),0);
  assert.equal(row.hasAttribute(marker),false);
});

test('a single-row check ignores siblings and never trusts a cloned DOM marker', t => {
  const { scan, rows:[a,b] } = fixture(t,2);
  bind(a,branch(a,server(id)));
  assert.equal(scan(a),1);
  b.setAttribute(marker,other);
  assert.equal(scan(a),1);
  assert.equal(b.getAttribute(marker),other);
  assert.equal(scan(b),0);
  assert.equal(b.hasAttribute(marker),false);
  const clone = a.cloneNode(true);
  a.after(clone);
  assert.equal(scan(),1);
  assert.equal(clone.hasAttribute(marker),false);
  a.remove();
  assert.equal(scan(a),0);
});

test('linked projects use a sortable key corroborated by its immediate ChatGPT item', t => {
  const { scan, rows:[row] } = fixture(t);
  function linked(key, target) {
    const host = branch(row,key);
    const inner = host.return;
    const outer = { tag:0, return:inner.return, memoizedProps:{
      children:inner.memoizedProps.children, item:{kind:'chatgpt',key,target}
    } };
    inner.return = outer;
    return {host,inner,outer};
  }
  const key = 'chatgpt:conversation:' + id;
  const {host,inner,outer} = linked(key,server(id));
  bind(row,host);
  assert.equal(scan(),1);
  assert.equal(row.getAttribute(marker),id);
  const next = linked('chatgpt:conversation:' + other,{kind:'optimistic',conversationId:other});
  host.alternate = next.host;
  row.__reactProps$fixture = next.host.memoizedProps;
  assert.equal(scan(row),1);
  assert.equal(row.getAttribute(marker),other);
  row.__reactProps$fixture = host.memoizedProps;
  outer.memoizedProps.item.target = server(other);
  assert.equal(scan(row),0);
  assert.equal(row.hasAttribute(marker),false);
  outer.memoizedProps.item.target = server(id);
  outer.memoizedProps.item.kind = 'codex';
  assert.equal(scan(row),0);
  outer.memoizedProps.item.kind = 'chatgpt';
  outer.memoizedProps.item.key = 'chatgpt:conversation:' + other;
  assert.equal(scan(row),0);
  outer.memoizedProps.item.key = key;
  inner.return = { tag:5, stateNode:row.parentElement, return:outer };
  assert.equal(scan(row),0);
});

test('custom, pinned and recent list rows publish committed keys even without a project or link', t => {
  const { scan, rows:[custom,pinned,recent,plain] } = fixture(t,4);
  custom.parentElement.removeAttribute('data-sidebar-project-container-id');
  function mount(row, value, kind = 'server') {
    const key = 'chatgpt:conversation:' + value;
    const host = branch(row,key);
    const wrapper = host.return;
    wrapper.type = function Sortable() {};
    const version = [null,kind,value,'/c/'+value,kind === 'optimistic' ? null : {id:value}];
    const record = {item:key,itemWrapper:wrapper.type,rowVersion:version,renderContent() {}};
    wrapper.return = {tag:15, memoizedProps:record, return:wrapper.return};
    bind(row,host);
    return {wrapper,record,version};
  }
  const {record,wrapper,version} = mount(custom,id);
  mount(pinned,other,'pinned');
  pinned.setAttribute('data-pinned-content-tab-drop-key','chatgpt:conversation:' + other);
  mount(recent,id,'optimistic');
  recent.setAttribute('data-sidebar-chatgpt-conversation-key','chatgpt:conversation:' + id);
  const memo = mount(plain,other).wrapper.return;
  plain.__reactFiber$fixture.return = memo;
  memo.memoizedProps.itemWrapper = undefined;
  assert.equal(scan(),4);
  assert.deepEqual([custom,pinned,recent,plain].map(row=>row.getAttribute(marker)),[id,other,id,other]);
  // Reusing a row with mismatched list data must not silently fall through to a stale href.
  record.item = 'chatgpt:conversation:' + other;
  assert.equal(scan(custom),0);
  assert.equal(custom.hasAttribute('data-cst-chat-id-conflict'),true);
  record.item = wrapper.memoizedProps.item;
  version[4] = {id:other};
  assert.equal(scan(custom),0);
  version[4] = {id};
  assert.equal(scan(custom),1);
  assert.equal(custom.hasAttribute('data-cst-chat-id-conflict'),false);
  pinned.setAttribute('data-pinned-content-tab-drop-key','chatgpt:conversation:' + id);
  assert.equal(scan(pinned),0);
  assert.equal(pinned.hasAttribute('data-cst-chat-id-conflict'),true);
});

test('direct ChatGPT sidebar views bind the exact record across inner wrappers without requiring a title attribute', t => {
  const { scan, rows:[a,b] } = fixture(t,2);
  const nav = a.closest('aside');
  const inner = a.querySelector('.sidebar-item');
  inner.querySelector('span').removeAttribute('data-thread-title');
  nav.append(inner);
  const inner2 = b.querySelector('.sidebar-item');
  function mount(row, value, optimistic = false) {
    const route = '/c/' + value;
    const conversation = optimistic ? undefined : {id:value};
    const parent = {tag:0,memoizedProps:{activeServerConversationId:null,route,
      ...(optimistic ? {conversationId:value} : {conversation})}};
    const view = {tag:0,memoizedProps:{conversationOrigin:undefined,statusState:{},isGrouped:false,
      route,conversation,conversationId:conversation?.id,...(optimistic ? {stateConversationId:value} : {})},return:parent};
    const host = {tag:5,stateNode:row,memoizedProps:{children:{}},return:view};
    bind(row,host);
    return {view,parent};
  }
  const draft = mount(inner,id,true);
  const {view,parent} = mount(inner2,other);
  assert.equal(scan(),2);
  assert.equal(inner.getAttribute(marker),id);
  assert.equal(b.getAttribute(marker),other);
  const clientId = 'local-chatgpt:' + id;
  draft.parent.memoizedProps.conversationId = draft.view.memoizedProps.stateConversationId = clientId;
  assert.equal(scan(inner),0);
  assert.equal(inner.hasAttribute('data-cst-chat-id-conflict'),false);
  draft.view.memoizedProps.conversationId = other;
  draft.view.memoizedProps.conversation = {id:other};
  assert.equal(scan(inner),1);
  assert.equal(inner.getAttribute(marker),other);
  // A previously mounted editor must not inherit a competing parent.
  parent.memoizedProps.conversation = {id};
  assert.equal(scan(b),0);
  assert.equal(b.hasAttribute('data-cst-chat-id-conflict'),true);
  parent.memoizedProps.conversation = view.memoizedProps.conversation;
  const wrapper = branch(b,server(id));
  bind(b,wrapper);
  assert.equal(scan(b),0);
  assert.equal(b.hasAttribute('data-cst-chat-id-conflict'),true);
  // Invalid data elsewhere in the tree cannot give an orphan element an ID.
  nav.after(inner);
  assert.equal(scan(inner),0);
});
