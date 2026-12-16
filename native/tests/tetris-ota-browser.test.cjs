const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { chromium } = require('playwright-core');

test('packaged Android WebView plays Tetris offline and preserves the game when expanded', { timeout: 30000 }, async () => {
  const built = fs.readFileSync(path.join(__dirname, '../web/dist/index.html'), 'utf8');
  assert.match(built, /frame-src 'none'/, 'the shipped WebView CSP remains intact');
  const html = built.replace('</head>','<style>#root{display:none}</style></head>').replace('<div id="root">', '<section class="connect-app"><div class="main-view"><div class="settings-content"><div class="settings-menu"></div></div></div><nav class="bottom-nav" aria-label="Основная навигация">Настройки</nav></section><div id="root">');
  assert.notEqual(html,built);
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});
  try {
    const page = await browser.newPage({viewport:{width:360,height:720},hasTouch:true,isMobile:true});
    const requests=[], commands=[], errors=[];
    page.on('pageerror', e => errors.push(e.message));
    await page.exposeFunction('recordCommand', command => commands.push(command));
    await page.addInitScript(() => {
      window.__CONNECT_NONCE__='test-webview';
      window.ReactNativeWebView={postMessage(text) {
        const {id,command}=JSON.parse(text);
        void window.recordCommand(command);
        queueMicrotask(() => window.__connectReceive('response',{id,ok:true,result:{}}));
      }};
      localStorage.setItem('mine-demo-best-1','29');
    });
    await page.route('**/*', route => {
      if(route.request().isNavigationRequest() && route.request().url()==='http://localhost:8775/')
        return route.fulfill({contentType:'text/html; charset=utf-8',body:html});
      const url=route.request().url();
      if(/mine-tetris|game\.mjs|engine\.mjs|stone\.svg/.test(url))requests.push(url);
      return route.abort();
    });
    await page.goto('http://localhost:8775/');
    await page.getByRole('button',{name:/Если скучно/}).tap({timeout:5000});
    const card=page.getByRole('button',{name:/^Тетрис в шахте/});
    assert.ok(await card.isVisible(),'Android settings contains the Tetris choice');
    await page.evaluate(() => { const values=[.99,.99,0,.25,.99,.99]; let i=0; Math.random=()=>values[i++%values.length]; });
    await card.tap();
    assert.equal(await page.locator('iframe').count(),0);
    const start=page.getByRole('button',{name:'Играть',exact:true});
    await start.tap();
    const canvas=page.locator('#board');
    const before=await canvas.boundingBox();
    assert.ok(before);
    const texture=await canvas.evaluate(c=>{
      const ctx=c.getContext('2d');
      return [4,12].map(y=>Array.from(ctx.getImageData(4*24+11,y,1,1).data));
    });
    assert.ok(texture[0][1]>texture[0][0] && texture[1][0]>texture[1][1]+20,'the first piece is grass-topped brown earth');
    const col=()=>canvas.evaluate(c=>{
      const d=c.getContext('2d').getImageData(0,0,240,480).data;
      for(let x=0;x<10;x++)for(let y=0;y<4;y++)if(d[((y*24+12)*240+x*24+12)*4]>45)return x;
      return -1;
    });
    const first=await col();
    const cdp=await page.context().newCDPSession(page);
    const drag=async dx=>{
      const p=i=>[{x:before.x+before.width/2+dx*i/4,y:before.y+before.height/2,id:1}];
      await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:p(0)});
      for(let i=1;i<=4;i++)await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:p(i)});
      await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    };
    await drag(before.width*.24);
    assert.equal(await col(),first+2);
    await drag(-before.width*.24);
    assert.equal(await col(),first);
    await cdp.detach();
    await page.getByRole('button',{name:'Сброс',exact:true}).tap();
    const score=await page.locator('#score').innerText();
    assert.ok(Number(score)>29);
    const dock=page.getByRole('navigation',{name:'Основная навигация'});
    const expand=page.getByRole('button',{name:'На весь экран',exact:true});
    assert.equal(await dock.isVisible(),true);
    await expand.tap();
    assert.equal(await dock.isVisible(),false);
    await page.waitForFunction(h=>document.querySelector('.connect-native-mine-tetris').shadowRoot.querySelector('#board').getBoundingClientRect().height>h,before.height);
    assert.equal(await page.locator('#score').innerText(),score);
    assert.ok(await page.getByRole('button',{name:'Сброс',exact:true}).evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight));
    await page.evaluate(()=>window.dispatchEvent(new Event('connect:android-back')));
    await expand.waitFor();
    assert.equal(await page.locator('#score').innerText(),score);
    await page.evaluate(()=>window.dispatchEvent(new Event('connect:android-back')));
    await card.waitFor();
    await card.tap();
    assert.equal(await page.locator('#best').innerText(),score);
    assert.equal(await page.locator('#score').innerText(),'0');
    assert.deepEqual(requests,[]);
    assert.deepEqual(errors,[]);
    assert.ok(commands.includes('bridge:ready'));
  } finally { await browser.close(); }
});
