const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const ts = require('typescript');
const { chromium } = require('playwright-core');
const read = file => fs.readFileSync(path.join(__dirname,'..',file),'utf8');

test('Android calls the same reaction store without modifying the OTA runtime', () => {
  const page = read('web/app/page.tsx');
  assert.match(page,/const reactionChat = authGate==='verified' \? activeChat : null/);
  assert.match(page,/onTouchStart=\{e => touchStart\(e, m\)\}/);
  assert.match(page,/canReact\(menuMessage\).*connect-reaction-picker/);
  assert.match(page,/chooseReaction\(menuMessage,emoji\)/);
  assert.match(page,/chooseReaction\(m,emoji\)/);
  const transport = read('web/lib/use-message-reactions.ts');
  assert.match(transport,/TABLE = 'connect_message_reactions'/);
  assert.match(transport,/event:'UPDATE'.*filter:'conversation_id=eq\.'/);
  assert.match(transport,/onConflict:'message_id,user_id'/);
  const module={exports:{}};
  new Function('exports',ts.transpileModule(read('web/lib/message-reactions.ts'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText)(module.exports);
  const {MESSAGE_REACTIONS,reactionGroups,nextReaction}=module.exports;
  assert.deepEqual([...MESSAGE_REACTIONS],['👍','❤️','😂','🔥','😮','😢']);
  const groups=reactionGroups([{message_id:'m',user_id:'a',emoji:'👍'},{message_id:'m',user_id:'b',emoji:'👍'}],'a').get('m');
  assert.deepEqual(groups,[{emoji:'👍',count:2,mine:true}]);
  assert.equal(nextReaction(groups,'👍'),null);
  assert.equal(nextReaction(groups,'🔥'),'🔥');
  const app=JSON.parse(read('app.json')).expo;
  assert.equal(app.android.versionCode,28);
  assert.equal(app.runtimeVersion,'connect-android-ota-v3-sdk58');
});

test('the packaged Android menu fits six touch targets on a 320px WebView', {timeout:30000}, async()=>{
  const html=read('web/dist/index.html');
  assert.match(html,/connect_message_reactions/);
  assert.match(html,/connect-reaction-picker/);
  const css=[...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map(([,s])=>s).join('\n');
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});
  try {
    const page=await browser.newPage({viewport:{width:320,height:560},hasTouch:true,isMobile:true,reducedMotion:'reduce'});
    await page.setContent(`<meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style>
      <main class="connect-app dark" data-connect-pwa-list-parity="true" style="--accent:#198f78;--menu:#223344;--text:#fff;--border:#8790a3">
      <div class="context-overlay"><div class="floating-menu menu-right" style="top:12px">
      <div class="connect-reaction-picker" role="group" aria-label="Выбрать реакцию">
      ${['👍','❤️','😂','🔥','😮','😢'].map(e=>`<button aria-label="Реакция ${e}" aria-pressed="${e==='👍'}">${e}</button>`).join('')}
      </div><button type="button">Ответить</button></div></div></main>`);
    const picker=page.getByRole('group',{name:'Выбрать реакцию'});
    const buttons=await picker.getByRole('button').evaluateAll(nodes=>nodes.map(el=>{
      const b=el.getBoundingClientRect();return {left:b.left,right:b.right,width:b.width,height:b.height};}));
    assert.equal(buttons.length,6);
    assert.ok(buttons.every((b,i)=>b.left>=0 && b.right<=320 && b.width>=36 && b.height>=42 && (!i||b.left>=buttons[i-1].right)),JSON.stringify(buttons));
    const reply=page.getByRole('button',{name:'Ответить'});
    await reply.tap(); await picker.getByRole('button',{name:'Реакция 🔥'}).tap();
  } finally {await browser.close();}
});
