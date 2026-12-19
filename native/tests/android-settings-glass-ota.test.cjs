const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const test = require('node:test');
const {chromium} = require('playwright-core');
const read = path => readFileSync(join(__dirname,'..','web',path),'utf8');

test('Android settings share the dock shape without changing game controls', async () => {
  const {posix} = require('node:path');
  const css = [...read('hybrid/main.tsx').matchAll(/import '([^']+\.css)';/g)]
    .map(([,name]) => read(posix.normalize('hybrid/'+name))).join('\n');
  const settings = read('app/page.tsx');
  assert.match(settings,/stickers: 'smile',[\s\S]*usage: 'database',[\s\S]*notifications: 'bell',[\s\S]*data: 'archive'/);
  assert.doesNotMatch(settings,/className="icon-btn new-chat"/);
  assert.match(settings,/settingsPage==='about' && <ConnectOtaSettings\/>/);
  const games = read('components/ConnectSonicRunner.tsx').match(/<style>\{\x60([\s\S]*?)\x60\}<\/style>/)?.[1];
  assert.ok(games,'include the shortcut portal’s actual late-loading styles');
  const html = `<div class="main-view">
    <header class="simple-header"><button class="icon-btn">Назад</button></header>
    <div class="settings-content">
      <div class="settings-menu"><div class="settings-segment-start settings-segment-end"><button class="settings-menu-row"><span class="setting-icon"><svg width="19" height="19"></svg></span>О приложении</button></div>
        <div class="connect-runner-settings-item"><button class="settings-menu-row">Если скучно</button></div></div>
      <button class="logout-button">Выйти из аккаунта</button>
      <div class="settings-group data-settings"><button class="settings-action">Экспорт</button>
        <div class="connect-cache-row"><button>Очистить кеш</button></div>
        <div class="connect-notifications"><select><option>Звук</option></select><button>Подключить</button></div>
      </div>
      <div class="theme-buttons"><button>Тёмная</button></div>
      <button class="connect-theme-choice"><span class="connect-theme-thumbnail"></span>Волны</button>
      <section class="connect-admin-usage"><div class="connect-usage-summary">Итого</div><div class="connect-usage-panel">
        <div class="connect-usage-toolbar"><button>Обновить</button></div><div class="connect-usage-limit"><select><option>1 ГБ</option></select></div>
      </div></section>
    </div>
    <section class="connect-minigames-root"><header class="connect-runner-head"><div class="connect-minigames-return"><button>К играм</button></div></header>
      <div class="connect-minigames-list"><button class="connect-minigames-card">Соник</button></div>
      <div class="connect-runner-actions"><button>Играть</button></div>
    </section>
  </div>`;
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});
  try {
    for(const [width,theme] of [[320,'dark'],[390,'light']]) {
      const page = await browser.newPage({viewport:{width,height:820},hasTouch:true,isMobile:true});
      await page.setContent(`<meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}\n${games}</style>
        <main class="connect-app ${theme}" data-connect-pwa-list-parity="true" style="--accent:#198f78">${html}<nav class="bottom-nav"></nav><div class="search-field"></div></main>
        <div class="connect-settings-invite" style="border-radius:var(--connect-invite-frame-radius,18px);box-shadow:var(--connect-invite-shadow,0 12px 60px #0009)"><button style="border-radius:var(--connect-invite-control-radius,10px)">Закрыть</button></div>`);
      const radius = selector=>page.locator(selector).evaluate(el=>parseFloat(getComputedStyle(el).borderTopLeftRadius));
      for(const selector of ['.connect-runner-settings-item','.logout-button','.simple-header .icon-btn','.settings-action',
        '.connect-cache-row button','.connect-notifications select','.connect-notifications button','.theme-buttons button',
        '.connect-usage-toolbar button','.connect-usage-limit select','.connect-minigames-return button','.connect-settings-invite button'])
        assert.equal(await radius(selector),999,selector);
      for(const selector of ['.settings-group.data-settings','.connect-usage-summary','.connect-usage-panel','.connect-minigames-card','.connect-settings-invite'])
        assert.equal(await radius(selector),32,selector);
      assert.equal(await radius('.connect-theme-choice'),24);
      assert.equal(await page.locator('.settings-menu-row .setting-icon svg').first().evaluate(el=>el.clientWidth),24);
      assert.equal(await radius('.connect-runner-actions button'),15);
      const shadow = selector=>page.locator(selector).evaluate(el=>getComputedStyle(el).boxShadow);
      const isOuter = value=>value !== 'none' && value.split(/,(?![^()]*\))/).some(part=>!part.includes('inset'));
      for(const selector of ['.settings-segment-start','.connect-runner-settings-item','.logout-button','.data-settings','.settings-action',
        '.connect-usage-panel','.connect-settings-invite'])
        assert.ok(!isOuter(await shadow(selector)),selector+' must not cast a shadow outside its edges');
      assert.ok(isOuter(await shadow('.search-field')),'leave shadow elsewhere in the app');
      const surface = await page.locator('.settings-segment-start').evaluate(el=>{
        const s=getComputedStyle(el);
        return [s.backgroundImage,s.backdropFilter,s.borderTopWidth,s.boxShadow];
      });
      assert.match(surface[0],/gradient/,'card still has a glass tint');
      assert.match(surface[1],/blur/,'card still blurs the wallpaper');
      assert.equal(surface[2],'1px','card still has a border');
      assert.match(surface[3],/inset/,'card retains its inner highlight');
      await page.locator('.connect-app').evaluate(el=>el.removeAttribute('data-connect-pwa-list-parity'));
      assert.equal(await radius('.connect-runner-settings-item'),22);
      assert.ok(isOuter(await shadow('.settings-segment-start')),'unscoped fallback keeps its existing shadow');
      assert.ok(isOuter(await shadow('.connect-settings-invite')),'unscoped fallback keeps the invitation shadow');
      assert.equal(await radius('.logout-button'),18);
      assert.equal(await radius('.connect-settings-invite'),18);
      assert.equal(await radius('.connect-minigames-card'),17);
      await page.close();
    }
  } finally {await browser.close();}
});

test('Android chat and profile bars use the dock pill; profile cards share its softer frame', async () => {
  const {posix}=require('node:path');
  const css = [...read('hybrid/main.tsx').matchAll(/import '([^']+\.css)';/g)]
    .map(([,name])=>read(posix.normalize('hybrid/'+name))).join('\n');
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});
  try {
    for(const [width,theme] of [[320,'dark'],[390,'light']]) {
      const page = await browser.newPage({viewport:{width,height:820},hasTouch:true,isMobile:true});
      await page.setContent(`<meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style>
        <main class="connect-app ${theme}" data-connect-pwa-list-parity="true">
          <div class="chat-view"><header class="chat-header"><button class="back-btn">Назад</button></header></div>
          <div class="profile-view"><header class="profile-top"><button class="icon-btn">Назад</button><strong>Профиль</strong></header>
            <div class="profile-content"><section class="profile-hero"><span class="person-avatar avatar-lg"></span></section>
              <nav class="connect-profile-library-links"><button class="connect-profile-library-link">Фото</button><button class="connect-profile-library-link">Видео</button><button class="connect-profile-library-link">Музыка</button></nav>
              <section class="profile-about">О себе</section>
              <form class="profile-edit connect-profile-edit-inline"><section class="connect-profile-edit-section">Имя</section></form>
            </div>
          </div>
          <nav class="bottom-nav"></nav>
        </main>`);
      const radius = selector=>page.locator(selector).evaluateAll(els=>els.map(el=>parseFloat(getComputedStyle(el).borderTopLeftRadius)));
      for(const selector of ['.chat-header','.profile-top','.bottom-nav'])
        assert.deepEqual(await radius(selector),[999],selector);
      for(const selector of ['.profile-hero','.profile-about','.connect-profile-edit-section'])
        assert.deepEqual(await radius(selector),[32],selector);
      assert.deepEqual(await radius('.connect-profile-library-link'),[999,999,999]);
      assert.equal(await page.locator('.profile-top').evaluate(el=>getComputedStyle(el).borderTopWidth),'1px');
      for(const header of ['.chat-header','.profile-top']){
        const box=await page.locator(header).boundingBox();
        assert.ok(box.x>0&&width-(box.x+box.width)>0,header+' is inset on both sides');
      }
      await page.locator('.connect-app').evaluate(el=>el.removeAttribute('data-connect-pwa-list-parity'));
      assert.deepEqual(await radius('.profile-top'),[0]);
      assert.deepEqual(await radius('.chat-header'),[19]);
      assert.deepEqual(await radius('.profile-hero'),[24]);
      assert.deepEqual(await radius('.connect-profile-library-link'),[20,20,20]);
      await page.close();
    }
  } finally {await browser.close();}
});

test('Android journal rounds every call card like Contacts and keeps redial tappable', async () => {
  const {posix}=require('node:path');
  const css = [...read('hybrid/main.tsx').matchAll(/import '([^']+\.css)';/g)]
    .map(([,name])=>read(posix.normalize('hybrid/'+name))).join('\n');
  const component = read('components/ConnectCallsHub.tsx');
  assert.match(component,/connect-call-history-screen connect-pwa-call-journal/);
  const calls = component.match(/<style>\{\x60([\s\S]*?)\x60\}<\/style>/)?.[1];
  assert.ok(calls,'include call journal component styles');
  const row = `<div class="connect-call-history-item"><span class="connect-call-history-avatar">А</span>
    <div class="connect-call-history-details"><strong>Контакт</strong><small>Исходящий · 0:11</small></div>
    <div class="connect-call-history-actions"><div class="connect-call-history-date"><time>19 дек. 2026 г.</time><span>10:00</span></div>
    <button class="connect-call-redial" aria-label="Перезвонить">☎</button></div></div>`;
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});
  try {
    for(const [width,theme] of [[320,'dark'],[390,'light']]) {
      const page = await browser.newPage({viewport:{width,height:820},hasTouch:true,isMobile:true});
      await page.setContent(`<meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}\n${calls}</style>
        <main class="connect-app ${theme}" data-connect-pwa-list-parity="true" style="--accent:#198f78">
          <div class="main-view"><section class="connect-call-history-screen connect-pwa-call-journal">
            <div class="connect-call-history-scroll"><div class="connect-call-history-list">${row.repeat(3)}</div></div>
          </section></div><nav class="bottom-nav"></nav>
        </main>`);
      const cards = page.locator('.connect-call-history-item');
      const corners = await cards.evaluateAll(els=>els.map(el=>{
        const s=getComputedStyle(el);
        return ['borderTopLeftRadius','borderTopRightRadius','borderBottomLeftRadius','borderBottomRightRadius'].map(k=>parseFloat(s[k]));
      }));
      assert.deepEqual(corners,[[32,32,32,32],[32,32,32,32],[32,32,32,32]]);
      const boxes = await Promise.all([0,1,2].map(i=>cards.nth(i).boundingBox()));
      assert.deepEqual(boxes.slice(1).map((box,i)=>box.y-boxes[i].y-boxes[i].height),[6,6]);
      assert.ok(boxes.every(box=>box.x>=0&&box.x+box.width<=width));
      const redial = page.getByRole('button',{name:'Перезвонить'}).nth(1);
      await redial.evaluate(el=>el.addEventListener('click',()=>el.dataset.clicked='yes'));
      await redial.tap({timeout:2000});
      assert.equal(await redial.getAttribute('data-clicked'),'yes');
      await page.close();
    }
  } finally {await browser.close();}
});
