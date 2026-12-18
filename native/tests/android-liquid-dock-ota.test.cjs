const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const test = require('node:test');
const ts = require('typescript');
const { chromium } = require('playwright-core');
const source = path => readFileSync(join(__dirname,'..','web',path),'utf8');

test('the installed WebView activates visual parity and binds only the dock drag', () => {
  const page = source('app/page.tsx');
  assert.match(page, /data-connect-pwa-list-parity=\{isNativeMediaRuntime\(\) \? 'true'/);
  assert.match(page, /if\s*\(!dock\s*\|\|\s*!globalThis\.CSS\?\.supports/);
  assert.match(page, /if\(!user\?\.id \|\| isNativeMediaRuntime\(\)\)return;\s*const shell=shellRef\.current;/, 'do not enable PWA back/forward swipe in Android');
  assert.match(page, /return enablePwaDockDrag\(dock\)/);
  assert.match(page, /<nav[^>]*ref=\{bindPwaDockDrag\}[^>]*className="bottom-nav"/);
});

test('Android WebView touch drags only the active glass and navigates on release', async () => {
  const compiled = ts.transpileModule(source('lib/pwa-dock-drag.ts'), {
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}
  }).outputText;
  // Use the real cascade, including the later icon sheet that used to paint a second capsule.
  const {posix} = require('node:path');
  const css = [...source('hybrid/main.tsx').matchAll(/import '([^']+\.css)';/g)]
    .map(([,name]) => source(posix.normalize('hybrid/'+name))).join('\n');
  const hub = source('components/ConnectCallsHub.tsx');
  const start = hub.indexOf('.connect-app .bottom-nav>.connect-calls-tab {');
  const end = hub.indexOf('.connect-app .bottom-nav>.connect-calls-tab svg');
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});
  try {
    const page = await browser.newPage({viewport:{width:360,height:720},isMobile:true,hasTouch:true});
    await page.setContent(`<meta name="viewport" content="width=device-width, initial-scale=1">
      <style>${css}${hub.slice(start,end)}</style>
      <div class="connect-app" data-connect-pwa-list-parity="true"><div class="main-view"></div>
        <nav class="bottom-nav"><button class="nav-tab selected">Чаты</button>
          <button class="nav-tab">Контакты</button><button class="nav-tab">Настройки</button>
          <button class="nav-tab connect-calls-tab">Звонки</button></nav>
      </div>`);
    await page.addScriptTag({content:`const exports={}; ${compiled}
      const nav=document.querySelector('nav');
      window.detach=exports.enablePwaDockDrag(nav);
      window.clicks=[];
      for(const b of nav.querySelectorAll('button')) b.addEventListener('click', () => {
        window.clicks.push(b.textContent);
        for(const c of nav.querySelectorAll('button')) {
          if(b.classList.contains('connect-calls-tab') && c!==b) continue;
          c.classList.toggle('selected',c===b);
        }
      });`});
    const client = await page.context().newCDPSession(page);
    const dock = page.locator('nav');
    const locate = name => page.getByRole('button',{name});
    const at = async name => {
      const r = await locate(name).boundingBox();
      return {x:r.x+r.width/2,y:r.y+r.height/2,id:1};
    };
    const tsend = (type,p) => client.send('Input.dispatchTouchEvent',{type,touchPoints:p?[p]:[]});
    const clicks = () => page.evaluate(() => window.clicks);
    const align = async name => {
      const {x} = await at(name);
      await page.waitForFunction(x => {
        const el=document.querySelector('nav'),style=getComputedStyle(el,'::before');
        return Math.abs(el.getBoundingClientRect().left+el.clientLeft+parseFloat(style.left)+
          parseFloat(style.width)/2+new DOMMatrixReadOnly(style.transform).m41-x)<3;
      },x,{timeout:2000});
    };
    const slide = async (from,to) => {
      const p=await at(from),q=await at(to);
      await tsend('touchStart',p);
      for(let step=1;step<=4;step++) {
        await tsend('touchMove',{...p,x:p.x+(q.x-p.x)*step/4});
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      }
      return q;
    };
    await align('Чаты');
    const roundedEnds = el => {
      const css = getComputedStyle(el), halfHeight = el.getBoundingClientRect().height/2;
      return [css.borderTopLeftRadius, css.borderTopRightRadius,
        css.borderBottomLeftRadius, css.borderBottomRightRadius]
        .every(value => parseFloat(value) >= halfHeight);
    };
    assert.equal(await dock.evaluate(roundedEnds),true,'Android dock end caps match the pill-shaped slider');
    const selected = page.getByRole('button',{name:'Чаты'});
    const paint = el => {
      const s=getComputedStyle(el);
      return [s.backgroundImage,s.boxShadow,s.borderTopColor];
    };
    assert.deepEqual(await selected.evaluate(paint),['none','none','rgba(0, 0, 0, 0)'],
      'only the moving glass paints a highlight; the active button has no second tile');
    await dock.evaluate(el => el.parentElement.removeAttribute('data-connect-pwa-list-parity'));
    assert.notEqual((await selected.evaluate(paint))[0],'none','non-PWA still has its own selected button');
    assert.equal(await dock.evaluate(roundedEnds),false,'non-PWA dock keeps its original corners');
    await dock.evaluate(el => el.parentElement.setAttribute('data-connect-pwa-list-parity','true'));
    await align('Чаты');
    await slide('Чаты','Звонки');
    // Chromium coalesces touchmove until the next frame, so wait on the drawn position.
    await align('Звонки');
    assert.deepEqual(await clicks(),[],'no change while holding the glass');
    assert.equal(await selected.evaluate(el => getComputedStyle(el).color),
      await locate('Контакты').evaluate(el => getComputedStyle(el).color),
      'while dragging, the old icon no longer draws a separate accent');
    await tsend('touchEnd');
    await align('Звонки');
    assert.deepEqual(await clicks(),['Звонки'],'one existing Calls click, no ghost click');

    await slide('Звонки','Чаты');
    await tsend('touchCancel');
    await align('Звонки');
    assert.deepEqual(await clicks(),['Звонки'],'cancel returns to the current tab');
    const outside=await slide('Звонки','Чаты');
    await tsend('touchMove',{...outside,y:outside.y-45});
    await tsend('touchEnd');
    await align('Звонки');
    assert.deepEqual(await clicks(),['Звонки'],'releasing above the dock cancels the gesture');
    await slide('Контакты','Настройки');
    await tsend('touchEnd');
    assert.deepEqual(await clicks(),['Звонки'],'swipe from an inactive tab does nothing');
    const verticalStart=await at('Звонки');
    await tsend('touchStart',verticalStart);
    await tsend('touchMove',{...verticalStart,y:verticalStart.y-30});
    await tsend('touchEnd');
    assert.deepEqual(await clicks(),['Звонки'],'vertical gesture does not change tabs');
    await locate('Контакты').tap();
    await align('Контакты');
    assert.deepEqual(await clicks(),['Звонки','Контакты'],'an ordinary tap still works');
    await locate('Настройки').focus();
    await page.keyboard.press('Enter');
    await align('Настройки');
    assert.deepEqual(await clicks(),['Звонки','Контакты','Настройки'],'keyboard still activates tabs');

    await page.emulateMedia({reducedMotion:'reduce'});
    await slide('Настройки','Чаты');
    assert.deepEqual(await clicks(),['Звонки','Контакты','Настройки']);
    await tsend('touchEnd');
    await align('Чаты');
    assert.deepEqual(await clicks(),['Звонки','Контакты','Настройки','Чаты']);
    await page.evaluate(() => window.detach());
    assert.equal(await dock.getAttribute('data-connect-dock-drag'),null);
  } finally { await browser.close(); }
});
