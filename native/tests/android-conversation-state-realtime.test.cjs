const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const ts=require('typescript');
const page=fs.readFileSync(path.resolve(__dirname,'../web/app/page.tsx'),'utf8');
const lib={};
new Function('exports',ts.transpileModule(fs.readFileSync(path.resolve(__dirname,'../web/lib/conversation-state-sync.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText)(lib);
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const row=(u,read)=>({conversation_id:'chat',user_id:u,last_read_at:read,last_delivered_at:read,typing_until:null,recording_until:null,activity_kind:null,activity_until:null});
test('inbox summary no longer polls all conversation states, leaving other inbox logic intact',()=>{
 const source=page.slice(page.indexOf('// A small server-side inbox summary'),page.indexOf('  useEffect(() => {\n    if (!supabase || !activeChat'));
 assert.match(source,/rpc\('connect_pwa_inbox_summary'/);
 assert.doesNotMatch(source,/from\('conversation_user_state'\)\.select\('\*'\)/);
 assert.match(source,/markDelivered\(id,iso\)/);
 assert.match(source,/dismissConversationNotifications\(id,at\)/);
});
test('real Android state effect opens a private account topic and immediately reconciles other-device reads',async()=>{
 const source=page.slice(page.indexOf('// Private account state realtime'),page.indexOf('// A small server-side inbox summary'));
 assert.ok(source.startsWith('// Private account state realtime'),'missing dedicated realtime effect');
 const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
 const effects=[],intervals=[],callbacks={},seen={query:0,topic:null,config:null,removed:0,rows:[],peer:{},dismissed:[],unread:{chat:2}};
 const readCache={current:{}},stateRowsRef={current:{owner:'owner',rows:[]}},activePreviewUser={current:'owner'};
 const pwaInboxSummary={current:{owner:'owner',lastIncoming:{chat:'2026-12-25T10:00:00Z'}}};
 const channel={on(type,event,fn){assert.equal(type,'broadcast');assert.deepEqual(event,{event:'state'});callbacks.event=fn;return channel;},subscribe(fn){callbacks.status=fn;return channel;}};
 const supabase={getChannels:()=>[],channel(topic,config){seen.topic=topic;seen.config=config;return channel;},removeChannel(){seen.removed++;return Promise.resolve();},
  realtime:{isConnected:()=>true},from(table){assert.equal(table,'conversation_user_state');return{select(columns){assert.equal(columns,'*');return{abortSignal(){seen.query++;return Promise.resolve({data:[],error:null});}};}};}};
 const doc={visibilityState:'visible',addEventListener(name,fn){callbacks[name]=fn;},removeEventListener(){}};
 const win={addEventListener(name,fn){callbacks[name]=fn;},removeEventListener(){},setInterval(fn){intervals.push(fn);return intervals.length;},clearInterval(){},
  ConnectAndroid:{dismissConversationNotifications:(...args)=>seen.dismissed.push(args)}};
 const names=['useEffect','createConversationStateSync','supabase','user','hydratedOwner','activePreviewUser','stateRowsRef','setConversationStateRows','setPeerStates','readCache','pwaInboxSummary','setUnread','chatSyncDeadline','chatTimeKey','inlineVideoForeground','document','window','navigator'];
 const values=[fn=>effects.push(fn),lib.createConversationStateSync,supabase,{id:'owner'},'owner',activePreviewUser,stateRowsRef,v=>seen.rows=v.rows,v=>seen.peer=v,readCache,pwaInboxSummary,fn=>seen.unread=fn(seen.unread),(load,signal)=>load(signal),value=>value,true,doc,win,{onLine:true}];
 new Function(...names,js)(...values);
 const clean=effects[0]();await tick();
 assert.equal(seen.topic,'connect-state:owner');assert.deepEqual(seen.config,{config:{private:true}});
 callbacks.status('SUBSCRIBED');await tick();
 const own=row('owner','2026-12-25T10:01:00Z');callbacks.event({payload:own});
 assert.equal(readCache.current.chat,own.last_read_at);assert.equal(seen.unread.chat,0);assert.deepEqual(seen.dismissed,[['chat',own.last_read_at]]);
 const peer=row('peer','2026-12-25T10:02:00Z');callbacks.event({payload:peer});assert.equal(seen.peer.chat.read,peer.last_read_at);
 clean();assert.equal(seen.removed,1);
 callbacks.event({payload:row('peer','2026-12-25T10:03:00Z')});assert.equal(seen.peer.chat.read,peer.last_read_at);
});
