const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
test('the shipped WebView loads 30 messages per initial/history page',()=>{
 const s=read('web/app/page.tsx');
 assert.match(s,/const historyPageSize=30/);
 assert.match(s,/limit\(historyPageSize-unreadBeforeSize\)/);
 assert.match(s,/limit\(scrollPageSize\)/);
 assert.match(s,/snapshot\.messages\.slice\(offset,offset\+historyPageSize\)/);
});
test('hybrid inbox uses compact RPC and history subscribes with a fallback and releases resources',()=>{
 const s=read('web/app/page.tsx');
 assert.match(s,/rpc\('connect_pwa_inbox_summary'/);
 assert.match(s,/if\(!inboxResult\.summary\)void seedInboxHistory/);
 assert.doesNotMatch(s,/const \{data:seenProfiles\}/);
 assert.match(s,/realtime\?30000:5000/);
 assert.match(s,/inboxWork\.abort\(\)/);
 assert.match(s,/removeEventListener\('connect:native-lifecycle',onVisible\)/);
});
test('WebView does not duplicate native outgoing call push probes',()=>{
 assert.match(read('web/components/ConnectCallsHub.tsx'),/const onDial = \(\) => \{\s*if\(window\.ConnectAndroid\)return/);
});
