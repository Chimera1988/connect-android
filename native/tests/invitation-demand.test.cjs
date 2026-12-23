const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const ts=require('typescript');
const read=p=>fs.readFileSync('web/'+p,'utf8');
const source=read('components/InvitationCodes.tsx');
function mount(response=async()=>({ok:true,json:async()=>({admin:true,invitations:[]})})){
 const effects=[],listeners=new Map(),fetches=[],states=[];let authCallback;
 const session={access_token:'test',user:{id:'demo'}};
 const fakeClient={auth:{getSession:async()=>({data:{session}}),onAuthStateChange:fn=>{authCallback=fn;return {data:{subscription:{unsubscribe(){}}}}}}};
 const start=source.indexOf('export default function InvitationCodes()');
 const end=source.indexOf('\n return <>',start);
 const block=source.slice(start,end)+'\n}';
 const compiled=ts.transpileModule(block,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
 const exports={}; const react={useEffect:fn=>effects.push(fn),useRef:value=>({current:value}),useState:value=>{const cell={value};states.push(cell);return [value,x=>cell.value=x]}};
 const window={addEventListener:(k,v)=>listeners.set(k,v),removeEventListener:k=>listeners.delete(k)};
 const f=async(path,init)=>{fetches.push([path,init]);return response()};
 new Function('exports','useEffect','useState','useRef','client','window','fetch',compiled)(exports,react.useEffect,react.useState,react.useRef,()=>fakeClient,window,f);
 exports.default();effects.forEach(fn=>fn());return {fetches,states,session,authCallback,listeners};
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test('closed invitations do not fetch codes on mount or any auth events',async()=>{
 const h=mount();for(const e of ['INITIAL_SESSION','SIGNED_IN','TOKEN_REFRESHED','SIGNED_IN','USER_UPDATED']){h.authCallback(e,h.session);await tick()}
 assert.equal(h.fetches.length,0,'closed modal must make no invitations requests');
});
test('Android consumes the verified administrator capability without loading invitations',()=>{const page=read('app/page.tsx');assert.match(page,/setAdmin\(result\.admin===true\)/);assert.doesNotMatch(page,/if\(user\)void authenticatedRequest\('\/api\/admin\/invite'\)/);});
test('a requested invitations panel loads its list once, only while signed in',async()=>{
 const h=mount();h.listeners.get('connect:open-invitations')();await tick();assert.equal(h.fetches.length,0);
 h.authCallback('INITIAL_SESSION',h.session);await tick();h.listeners.get('connect:open-invitations')();await tick();assert.equal(h.fetches.length,1);assert.equal(h.fetches[0][0],'/api/admin/invite');assert.equal(h.fetches[0][1].headers.authorization,'Bearer test');
 h.authCallback('TOKEN_REFRESHED',h.session);await tick();assert.equal(h.fetches.length,1);
 h.authCallback('SIGNED_OUT',null);h.listeners.get('connect:open-hidden-invitations')();await tick();assert.equal(h.fetches.length,1);
});
test('denied or stale invitations cannot reveal the controls or previous account data',async()=>{
 const denied=mount(async()=>({ok:false,json:async()=>({error:'denied'})}));
 denied.authCallback('INITIAL_SESSION',denied.session);denied.listeners.get('connect:open-invitations')();await tick();assert.equal(denied.states[1].value,false);assert.equal(denied.states[9].value,'denied');
 let finish;const stale=mount(()=>new Promise(resolve=>{finish=resolve}));
 stale.authCallback('INITIAL_SESSION',stale.session);stale.listeners.get('connect:open-invitations')();await tick();stale.authCallback('SIGNED_OUT',null);
 finish({ok:true,json:async()=>({admin:true,invitations:[{id:'secret'}]})});await tick();assert.equal(stale.states[1].value,false);assert.equal(stale.states[2].value,false);assert.deepEqual(stale.states[8].value,[]);
});
