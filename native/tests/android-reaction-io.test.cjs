const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');
const flush=()=>new Promise(r=>setImmediate(r));
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const dir=fs.existsSync('web/lib')?'web/lib':'lib';
function fixture(){
 const states=[], effects=[], handlers=[], reads=[], drains=[];let removed=0;
 function useState(value){const i=states.length;states.push(value);return [value,x=>{states[i]=typeof x==='function'?x(states[i]):x;}];}
 const react={useState,useRef:x=>({current:x}),useMemo:fn=>fn(),useEffect:fn=>effects.push(fn)};
 const module=(name,imports)=>{const exports={};const src=fs.readFileSync(dir+'/'+name,'utf8');const js=ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;Function('require','exports','window','document','navigator',js)(n=>imports[n],exports,{setTimeout,clearTimeout,addEventListener(){},removeEventListener(){}},{visibilityState:'visible',addEventListener(){},removeEventListener(){}},{onLine:true});return exports;};
 const reactions=module('message-reactions.ts',{});
 const api=module('use-message-reactions.ts',{react,'./message-reactions':reactions,'./chat-recovery':{chatDeadline:fn=>fn(undefined)},'./chat-sync-deadline':{chatSyncDeadline:fn=>fn(undefined)}});
 const client={channel:()=>({on(_event,_rule,fn){handlers.push(fn);return this;},subscribe(){return this;}}),removeChannel(){removed++;},from(){return {select(){return this;},eq(){return this;},in(_field,list){reads.push(list);return this;},not(){return this;},abortSignal(){return this;},then(resolve){return new Promise(r=>drains.push(r)).then(resolve);}};}};
 api.useMessageReactions(client,'chat','me','a,b',true);
 const close=effects.map(fn=>fn());
 return {states,reads,drains,updates:id=>handlers[1]({new:{message_id:id}}),close(){close.forEach(fn=>fn?.());assert.equal(removed,1);}};
}
const row=(message_id,emoji)=>({message_id,user_id:'peer',emoji});
test('coalesces reaction events and only reads the affected visible message',async()=>{const f=fixture();try{await flush();assert.deepEqual(f.reads,[['a','b']]);f.drains.shift()({data:[row('a','👍'),row('b','❤️')]});await flush();f.updates('outside');f.updates('a');f.updates('a');await wait(190);assert.deepEqual(f.reads,[['a','b'],['a']]);f.drains.shift()({data:[]});await flush();assert.deepEqual(f.states[0].rows,[row('b','❤️')]);}finally{f.close();}});
test('rejects stale snapshot after new realtime reaction event',async()=>{const f=fixture();try{await flush();f.updates('a');await wait(190);assert.equal(f.reads.length,1);f.drains.shift()({data:[row('a','👍')]});await flush();assert.deepEqual(f.states[0].rows,[]);await wait(190);assert.deepEqual(f.reads,[['a','b'],['a','b']]);f.drains.shift()({data:[row('b','❤️')]});await flush();assert.deepEqual(f.states[0].rows,[row('b','❤️')]);}finally{f.close();}});
