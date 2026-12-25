const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const ts=require('typescript');
const filename=path.resolve(__dirname,'../web/lib/conversation-state-sync.ts');
const moduleExports={};
new Function('exports',ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText)(moduleExports);
const {createConversationStateSync,projectConversationActivity}=moduleExports;
const iso=t=>new Date(t).toISOString();
const row=(u='peer',extra={})=>({conversation_id:'chat',user_id:u,last_read_at:iso(1000),last_delivered_at:iso(2000),typing_until:null,recording_until:null,activity_kind:null,activity_until:null,...extra});
const flush=()=>new Promise(resolve=>setImmediate(resolve));
function setup(){
 let now=0,visible=true,connected=true,loads=[],connections=[],applied=[];
 let sync=createConversationStateSync({
   now:()=>now,visible:()=>visible,connected:()=>connected,
   load:signal=>new Promise(resolve=>loads.push({signal,resolve})),
   subscribe:(event,status)=>{const channel={event,status,closed:false};connections.push(channel);return()=>{channel.closed=true;};},
   onRows:rows=>applied.push(rows),
 });
 return {sync,loads,connections,applied,latest:()=>applied.at(-1),advance:t=>{now+=t;},show:v=>visible=v,connect:v=>connected=v,
  finish:(rows=[],error=null)=>{const pending=loads.find(x=>!x.done);assert.ok(pending);pending.done=true;pending.resolve({data:rows,error});},
 };
}
test('fallback polls once at entry and every 7 seconds until a joined snapshot proves health',async()=>{
 const h=setup();const initial=h.sync.tick();assert.equal(h.connections.length,1);assert.equal(h.loads.length,1);
 h.finish([row()]);await initial;
 h.advance(6999);await h.sync.tick();assert.equal(h.loads.length,1);
 h.advance(1);const fallback=h.sync.tick();assert.equal(h.loads.length,2);
 h.finish([row()]);await fallback;
 h.connections[0].status('SUBSCRIBED');await flush();assert.equal(h.loads.length,3);
 h.finish([row()]);await flush();
 h.advance(59000);await h.sync.tick();assert.equal(h.loads.length,3);
 h.advance(1000);let reconcile=h.sync.tick();assert.equal(h.loads.length,4);h.finish([]);await reconcile;assert.deepEqual(h.latest(),[]);
 h.sync.dispose();
});
test('broadcast rows are applied immediately, merged with snapshots begun earlier, and read markers never regress',async()=>{
 const h=setup();const initial=h.sync.tick();
 h.connections[0].status('SUBSCRIBED');
 h.connections[0].event(row('peer',{last_read_at:iso(5000),activity_kind:'voice',activity_until:iso(9000)}));
 assert.equal(h.latest()[0].last_read_at,iso(5000));
 h.finish([row()]);await initial;await flush();
 assert.equal(h.latest()[0].activity_kind,'voice');
 // Joining during a pre-join fetch requires one post-join snapshot.
 assert.equal(h.loads.length,2);
 h.connections[0].event(row('peer',{last_read_at:iso(3000)}));
 h.finish([row('peer',{last_read_at:iso(2000),activity_kind:'voice',activity_until:iso(9000)})]);await flush();
 assert.equal(h.latest()[0].last_read_at,iso(5000));
 assert.equal(h.latest()[0].activity_kind,null);
 h.sync.dispose();
});
test('disconnect returns to quick fallback while hidden entry and stale callbacks cannot read or update state',async()=>{
 const h=setup();h.sync.tick();h.finish([row()]);await flush();
 h.connections[0].status('SUBSCRIBED');h.finish([row()]);await flush();
 h.connections[0].status('CHANNEL_ERROR');await flush();assert.equal(h.loads.length,3);
 h.finish([row()]);await flush();
 h.advance(7000);h.sync.tick();assert.equal(h.loads.length,4);
 h.show(false);h.sync.resume();assert.ok(h.loads[3].signal.aborted);assert.ok(h.connections[0].closed);
 const seen=h.applied.length;
 h.connections[0].event(row());h.finish([row()]);await flush();assert.equal(h.applied.length,seen);
 h.advance(120000);await h.sync.tick();assert.equal(h.loads.length,4);
 h.show(true);h.sync.resume();await flush();assert.equal(h.connections.length,2);assert.equal(h.loads.length,5);
 h.finish([row()]);await flush();h.sync.dispose();assert.ok(h.connections[1].closed);
});
test('failed snapshots retry without a healthy polling gap even after joining',async()=>{
 const h=setup();h.sync.tick();h.connections[0].status('SUBSCRIBED');h.finish([],new Error('offline'));await flush();
 assert.equal(h.loads.length,2);h.finish([],new Error('offline'));await flush();
 h.advance(13999);void h.sync.tick();await flush();assert.equal(h.loads.length,2);
 h.advance(1);h.sync.tick();assert.equal(h.loads.length,3);h.finish([row()]);await flush();h.sync.dispose();
});
test('local projection expires legacy typing and voice without any fetch and ignores other chats and self',()=>{
 const rows=[row('owner',{typing_until:iso(99999)}),row('peer',{typing_until:iso(9000),recording_until:iso(12000),activity_kind:'file',activity_until:iso(20000)}),{...row('other'),conversation_id:'elsewhere',typing_until:iso(99999)}];
 const first=projectConversationActivity(rows,'owner','chat',8000);assert.equal(first.activity.kind,'file');assert.ok(first.typing);assert.ok(first.recording);assert.equal(first.nextExpiry,9000);
 const second=projectConversationActivity(rows,'owner','chat',9000);assert.equal(second.typing,false);assert.equal(second.recording,true);assert.equal(second.nextExpiry,12000);
 assert.deepEqual(projectConversationActivity(rows,'owner','chat',20000),{activity:null,typing:false,recording:false,nextExpiry:null});
 assert.deepEqual(projectConversationActivity(rows,'owner',null,8000),{activity:null,typing:false,recording:false,nextExpiry:null});
});

test('same-millisecond microsecond receipt never regresses',async()=>{
 const h=setup();h.sync.tick();h.finish([row('peer',{last_read_at:'2026-12-25T10:00:00.123900+00:00'})]);await flush();
 h.connections[0].event(row('peer',{last_read_at:'2026-12-25T10:00:00.123100Z'}));
 assert.equal(h.latest()[0].last_read_at,'2026-12-25T10:00:00.123900+00:00');h.sync.dispose();
});
test('resume while async channel removal is pending keeps one subscription and does not lose fallback',async()=>{
 let active=true,release,subscriptions=0,loads=0;
 const sync=createConversationStateSync({visible:()=>active,connected:()=>true,load:async()=>{loads++;return {data:[],error:null};},
  subscribe:()=>{subscriptions++;return()=>new Promise(resolve=>release=resolve);},onRows:()=>{}});
 await sync.tick();assert.equal(subscriptions,1);
 active=false;sync.resume();active=true;sync.resume();await flush();
 assert.equal(subscriptions,1);assert.equal(loads,2);release();await flush();
 await sync.tick();assert.equal(subscriptions,2);sync.dispose();
});
