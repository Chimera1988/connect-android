const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const ts=require('typescript');
const page=fs.readFileSync(path.resolve(__dirname,'../web/app/page.tsx'),'utf8');
const libPath=path.resolve(__dirname,'../web/lib/android-viewport.ts');
const transpile=source=>ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
const lib={};
if(fs.existsSync(libPath))new Function('exports',transpile(fs.readFileSync(libPath,'utf8')))(lib);
const viewportSource=page.slice(page.indexOf('  // The visual viewport shrinks'),page.indexOf('  useEffect(() => { activeChatRef.current'));
function harness({nativeHeight=1010.2,innerHeight=1010,visual=true}={}){
 const pending=new Map(),frames=[],effects=[];let id=0;
 const win=new EventTarget();
 win.innerHeight=innerHeight;win.visualViewport=visual?Object.assign(new EventTarget(),{height:innerHeight,offsetTop:0}):null;
 if(nativeHeight!==null)win.__CONNECT_ANDROID_VIEWPORT__={height:nativeHeight,top:0};
 win.requestAnimationFrame=fn=>{pending.set(++id,fn);return id;};
 win.cancelAnimationFrame=key=>pending.delete(key);
 new Function('useEffect','window','setFrame','observeAndroidViewportFrame',transpile(viewportSource))(fn=>effects.push(fn),win,value=>frames.push(value),lib.observeAndroidViewportFrame);
 const cleanup=effects[0]();
 const emit=(kind,target=win)=>target.dispatchEvent(new Event(kind));
 const flush=()=>{const jobs=[...pending.values()];pending.clear();for(const fn of jobs)fn(0);};
 return {win,frames,pending,cleanup,emit,flush};
}
test('actual Android page ignores duplicate viewport scroll/resize and subpixel native jitter',()=>{
 const h=harness();assert.equal(h.frames.length,1);
 for(let i=0;i<30;i++){
   h.win.__CONNECT_ANDROID_VIEWPORT__.height=i%2?1010.1:1010.6;
   h.emit('resize',h.win.visualViewport);h.emit('scroll',h.win.visualViewport);h.emit('connect:android-viewport');
   h.flush();
 }
 assert.equal(h.frames.length,1,'unchanged tablet shell must not re-render/restore scroll anchor');
 h.win.__CONNECT_ANDROID_VIEWPORT__.height=650;h.emit('connect:android-viewport');h.emit('resize',h.win.visualViewport);
 h.flush();assert.equal(h.frames.length,2,'real keyboard resize is applied once');assert.equal(h.frames.at(-1).height,650);
 h.win.__CONNECT_ANDROID_VIEWPORT__.height=1010;h.emit('connect:android-viewport');h.flush();
 assert.equal(h.frames.length,3);assert.equal(h.frames.at(-1).height,1010);
 h.cleanup();
});
test('native viewport bursts keep only the latest measurement and clean up scheduled work',()=>{
 const h=harness();
 for(const height of [900,850,755,700]){h.win.__CONNECT_ANDROID_VIEWPORT__.height=height;h.emit('connect:android-viewport');}
 assert.equal(h.pending.size,1);h.flush();assert.equal(h.frames.length,2);assert.equal(h.frames[1].height,700);
 h.win.innerHeight=700;h.emit('resize');h.flush();assert.equal(h.frames.length,3);assert.equal(h.frames[2].layoutHeight,700);
 h.emit('orientationchange');h.cleanup();assert.equal(h.pending.size,0);h.emit('connect:android-viewport');h.flush();assert.equal(h.frames.length,3);
});
test('Android native viewport still works when an old WebView has no visualViewport',()=>{
 const h=harness({nativeHeight:580,innerHeight:900,visual:false});assert.equal(h.frames.length,1);assert.equal(h.frames[0].height,580);
 h.win.__CONNECT_ANDROID_VIEWPORT__.height=900;h.emit('connect:android-viewport');h.flush();assert.equal(h.frames.at(-1).height,900);h.cleanup();
});
test('scroll restoration yields to a pending capture of the user’s new position',()=>{
 const src=page.slice(page.indexOf('  function restoreChatAnchor()'),page.indexOf('  const [chatReadingEntry'));
 const root={scrollTop:300,scrollHeight:1000,contains:()=>true,getBoundingClientRect:()=>({top:0})};
 const node={getBoundingClientRect:()=>({top:20})};
 const captureFrame={current:42};
 const restore=new Function('scrollRef','viewportAnchor','activeChatRef','chatPositionedRef','document','scrollCheckFrame',transpile(src)+';return restoreChatAnchor;')({current:root},{current:{chatId:'chat',items:[{id:'one',top:100}],bottom:false}},{current:'chat'},{current:'chat'},{getElementById:()=>node},captureFrame);
 restore();assert.equal(root.scrollTop,300,'stale old anchor may not jump the message while user scroll capture is queued');
 captureFrame.current=null;restore();assert.equal(root.scrollTop,220,'ordinary real layout change still preserves the anchor');
});
