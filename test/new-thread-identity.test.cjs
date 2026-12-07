const {test} = require('node:test');
const assert = require('node:assert/strict');
const {JSDOM} = require('jsdom');
const {syncWindow} = require('../desktop/launch.cjs');
const {openTags} = require('../desktop/storage.cjs');

const temporary = 'local:client-new-thread:00000000-0000-4000-8000-000000000001';
const committed = '00000000-0000-4000-8000-000000000002';
const other = '00000000-0000-4000-8000-000000000003';

// Matches the live native Codex row: its DOM key remains temporary after the
// row owner's conversationId has become the committed UUID. No title matching.
async function fixture(t, host = 'local', conversationId = committed) {
  const dom = new JSDOM(`<aside data-app-action-sidebar-scroll><div role="listitem"><div
    data-app-action-sidebar-thread-row data-app-action-sidebar-thread-kind="local"
    data-app-action-sidebar-thread-id="${temporary}" data-app-action-sidebar-thread-host-id="${host}">
    <span data-thread-title>Same title</span></div></div></aside>`, {url:'app://-/index.html',runScripts:'outside-only'});
  const w = dom.window, doc = w.document;
  const row = doc.querySelector('[data-app-action-sidebar-thread-row]');
  const props = {children:{}};
  const owner = {tag:0,memoizedProps:{conversationId,hostId:host,sidebarThreadKey:temporary,
    isAeonThread:false,threadSummary:undefined},return:{tag:5,stateNode:row.parentElement}};
  const fiber = {tag:5,stateNode:row,memoizedProps:props,return:{tag:0,memoizedProps:{hostId:host},return:owner}};
  row.__reactFiber$fixture = fiber;
  row.__reactProps$fixture = props;
  const db = openTags(':memory:'), state = {session:'new-thread'}, shared = {revision:0};
  const client = {async send(method,params) {
    if(method === 'Page.getFrameTree') return {frameTree:{frame:{url:doc.URL,id:'main'}}};
    if(method === 'Page.createIsolatedWorld') return {executionContextId:1};
    if(method === 'Runtime.evaluate') return {result:{value:w.eval(params.expression)}};
    throw Error(method);
  }};
  const tick = async () => {await syncWindow(client,state,db,shared);await Promise.resolve();};
  t.after(()=>{w.__cst?.stop();w.close();db.close();});
  await tick();
  const open = () => row.querySelector('[data-cst-edit]').click();
  return {w,doc,row,owner,fiber,db,tick,open};
}

for(const host of ['local','remote-ssh-discovered:fixture']) test(`new Codex thread saves to its committed ID on ${host}`, async t => {
  const {doc,row,db,tick,open} = await fixture(t,host);
  open();
  const input=doc.querySelector('[data-cst-editor] input[type=text]');
  assert.ok(input,'a resolved native thread must open the tag editor despite its temporary DOM key');
  input.value='new thread'; input.form.requestSubmit(); await tick();
  assert.deepEqual(db.rows().filter(r=>r.host).map(r=>[r.host,r.id,r.tag]),[[host,committed,'new thread']]);
  assert.equal(row.getAttribute('data-app-action-sidebar-thread-id'),temporary);
});

test('retry recovers after a new thread receives its real ID without changing the DOM key', async t => {
  const {doc,owner,db,tick,open} = await fixture(t,'local',null);
  open();
  assert.equal(doc.querySelector('[data-cst-editor] input[type=text]'),null);
  const retry=doc.querySelector('[data-cst-editor] footer button:last-child');
  owner.memoizedProps.conversationId = committed;
  retry.click(); await tick();
  const input=doc.querySelector('[data-cst-editor] input[type=text]');
  assert.ok(input,'retry must refresh the actual native Codex row mapping');
  input.value='after hydration';input.form.requestSubmit();await tick();
  assert.deepEqual(db.rows().filter(r=>r.host).map(r=>[r.host,r.id,r.tag]),[['local',committed,'after hydration']]);
});

for(const [label,change] of [
  ['different host',p=>{p.hostId='another-host';}],
  ['different temporary row key',p=>{p.sidebarThreadKey='local:client-new-thread:'+other;}],
  ['uncommitted ID',p=>{p.conversationId='client-new-thread:'+other;}],
  ['cloud row',p=>{p.isAeonThread=true;}],
]) test(`new thread rejects ${label}`, async t => {
  const {doc,owner,db,open,tick}=await fixture(t);
  change(owner.memoizedProps);open();
  assert.equal(doc.querySelector('[data-cst-editor] input[type=text]'),null);
  doc.querySelector('[data-cst-editor] footer button:last-child').click();await tick();
  assert.equal(doc.querySelector('[data-cst-editor] input[type=text]'),null);
  assert.deepEqual(db.rows().filter(r=>r.host),[]);
});

test('a recycled temporary row cannot save an editor opened for the previous committed ID', async t => {
  const {doc,owner,db,open,tick}=await fixture(t);open();
  const input=doc.querySelector('[data-cst-editor] input[type=text]');
  assert.ok(input);input.value='must not save';
  owner.memoizedProps.conversationId=other;
  input.form.requestSubmit();await tick();
  assert.deepEqual(db.rows().filter(r=>r.host),[]);
});

test('a cloned native row never inherits the temporary-to-committed mapping', async t => {
  const {w,doc,row,open}=await fixture(t);open();
  assert.ok(doc.querySelector('[data-cst-editor] input[type=text]'));
  doc.querySelector('[data-cst-editor] footer button[type=button]').click();
  const clone=row.cloneNode(true);row.replaceWith(clone);
  w.__cst.update([],null,{sessions:[],projects:[]},{colors:{},sessions:[]});
  clone.querySelector('[data-cst-edit]').click();
  assert.equal(doc.querySelector('[data-cst-editor] input[type=text]'),null);
});

test('native thread identity follows committed host props instead of the old React alternate', async t => {
  const {doc,row,fiber,owner,open}=await fixture(t,'local',null);
  const next={...fiber,memoizedProps:{children:{}},return:{...owner,memoizedProps:{...owner.memoizedProps,conversationId:committed}}};
  next.alternate=fiber;fiber.alternate=next;row.__reactProps$fixture=next.memoizedProps;
  open();
  assert.ok(doc.querySelector('[data-cst-editor] input[type=text]'));
});

test('ambiguous native alternates never choose either committed ID', async t => {
  const {doc,fiber,owner,open}=await fixture(t);
  fiber.alternate={...fiber,return:{...owner,memoizedProps:{...owner.memoizedProps,conversationId:other}}};
  open();
  assert.equal(doc.querySelector('[data-cst-editor] input[type=text]'),null);
});

test('a native mapping cannot override a conflicting row link', async t => {
  const {doc,row,w,open}=await fixture(t);
  const link=doc.createElement('a');link.setAttribute('data-interactive-row-link','');link.href='/local/'+other;
  const title=row.querySelector('[data-thread-title]');title.before(link);link.append(title);
  w.__cst.update([],null,{sessions:[],projects:[]},{colors:{},sessions:[]});
  open();
  assert.equal(doc.querySelector('[data-cst-editor] input[type=text]'),null);
});

test('stopping the enhancer clears generated native thread mappings', async t => {
  const {w,row,open}=await fixture(t);open();
  assert.equal(row.getAttribute('data-cst-codex-thread-id'),committed);
  w.__cst.stop();
  assert.equal(row.hasAttribute('data-cst-codex-thread-id'),false);
  assert.equal(row.hasAttribute('data-cst-chat-id-conflict'),false);
});
