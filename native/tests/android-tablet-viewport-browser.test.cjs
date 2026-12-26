const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const ts=require('typescript');
const {chromium}=require('playwright-core');
const source=file=>fs.readFileSync(path.resolve(__dirname,'../web',file),'utf8');

test('tablet WebView viewport bursts leave chat and sticker geometry stable while a genuine keyboard resize still applies',async()=>{
 const css=[...source('hybrid/main.tsx').matchAll(/import '([^']+\.css)';/g)]
    .map(([,name])=>source(path.posix.normalize('hybrid/'+name))).join('\n');
 const compiled=ts.transpileModule(source('lib/android-viewport.ts'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
 const image='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><circle cx="16" cy="16" r="13" fill="#37aeff"/></svg>');
 const rows=Array.from({length:24},(_,i)=>'<div id="msg-'+i+'" class="message-day-group"><div class="message-row incoming"><div class="bubble received sticker-bubble"><div class="bubble-body"><img class="sent-sticker" src="'+image+'" alt="Стикер"></div><div class="bubble-meta">12:00</div></div></div></div>').join('');
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});
 try{
  const page=await browser.newPage({viewport:{width:800,height:1100},deviceScaleFactor:1.5,isMobile:true,hasTouch:true});
  await page.setContent('<meta name="viewport" content="width=device-width, initial-scale=1"><style>'+css+'</style><div class="connect-app dark" data-visual-scene="waves" data-connect-pwa-list-parity="true"><div class="chat-view"><header class="chat-header">Чат</header><div class="message-scroll"><div class="message-stream">'+rows+'</div></div><div class="chat-composer"><div class="sticker-picker"><div class="sticker-picker-tabs">Наборы</div><div class="sticker-grid"><button class="sticker-choice" type="button"><img src="'+image+'" alt="Стикер"></button></div></div><div class="compose-line"><input placeholder="Сообщение…"></div></div></div></div>');
  await page.addScriptTag({content:`const exports={}; ${compiled}
   const shell=document.querySelector('.connect-app'),scroll=document.querySelector('.message-scroll');
   window.__CONNECT_ANDROID_VIEWPORT__={height:1000,top:0};window.frameUpdates=0;
   window.detachViewport=exports.observeAndroidViewportFrame(window,frame=>{
     window.frameUpdates++;shell.style.height=frame.height+'px';shell.style.top=frame.top+'px';
     shell.classList.toggle('keyboard-open',exports.viewportKeyboardOpen(frame));
   });
   window.geometry=()=>{const sticker=document.querySelector('#msg-3 .sent-sticker').getBoundingClientRect(),box=shell.getBoundingClientRect();return {frames:window.frameUpdates,scroll:scroll.scrollTop,shellHeight:box.height,shellWidth:box.width,sticker:[sticker.x,sticker.y,sticker.width,sticker.height]};};
   window.burst=async()=>{for(let i=0;i<8;i++){window.__CONNECT_ANDROID_VIEWPORT__.height=i%2?1000.4:1000.8;window.visualViewport.dispatchEvent(new Event('resize'));window.visualViewport.dispatchEvent(new Event('scroll'));window.dispatchEvent(new Event('connect:android-viewport'));await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));}};
   window.keyboard=async()=>{window.__CONNECT_ANDROID_VIEWPORT__.height=650;window.dispatchEvent(new Event('connect:android-viewport'));window.dispatchEvent(new Event('resize'));await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));};
   scroll.scrollTop=300;`});
  const before=await page.evaluate(()=>window.geometry());assert.equal(before.frames,1);assert.equal(before.shellHeight,1000);assert.ok(before.shellWidth<=600);assert.equal(before.sticker[2],152);assert.equal(before.sticker[3],152);
  await page.evaluate(()=>window.burst());assert.deepEqual(await page.evaluate(()=>window.geometry()),before);
  await page.evaluate(()=>window.keyboard());const after=await page.evaluate(()=>window.geometry());
  assert.equal(after.frames,2);assert.equal(after.shellHeight,650);assert.equal(after.sticker[2],152);assert.equal(after.sticker[3],152);
  assert.equal(await page.locator('.chat-composer input').isVisible(),true);assert.equal(await page.locator('.sticker-picker .sticker-choice').isVisible(),true);
  await page.evaluate(()=>window.detachViewport());
 }finally{await browser.close();}
});
