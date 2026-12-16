const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const ts = require('typescript');
const { chromium } = require('playwright-core');
const root = path.join(__dirname, '..');

function runnerFixture() {
  const sources = {};
  for (const [id, file] of Object.entries({
    react: 'react/cjs/react.production.js',
    'react/jsx-runtime': 'react/cjs/react-jsx-runtime.production.js',
    'react-dom': 'react-dom/cjs/react-dom.production.js',
    'react-dom/client': 'react-dom/cjs/react-dom-client.production.js',
    scheduler: 'scheduler/cjs/scheduler.production.js',
  })) sources[id] = fs.readFileSync(path.join(root, 'node_modules', file), 'utf8');
  for (const [id, name] of [['runner', 'ConnectSonicRunner'], ['./runner-heroes', 'runner-heroes']]) {
    const file = path.join(root, 'web', 'components', name + (id === 'runner' ? '.tsx' : '.ts'));
    if (fs.existsSync(file)) sources[id] = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    if (id === 'runner') sources[id] += '\nmodule.exports.renderScene = drawScene; module.exports.createGame = newGame;';
  }
  return `<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
  <style>body{margin:0}.connect-app{--bg:#0d141e;--text:#fff;--muted:#aab8ca;--accent:#007cec;--wave-secondary:#246ea8}.main-view{height:100dvh;position:relative}*,*::before,*::after{box-sizing:border-box}</style>
  <div class="connect-app"><div class="main-view"><div class="settings-content"><div class="settings-menu"></div></div></div></div><div id="mount"></div>
  <script>
    const modules = {${Object.entries(sources).map(([id, source]) => JSON.stringify(id) + ':(require,module,exports)=>{\n' + source + '\n}').join(',')}};
    const cache = {};
    function load(id) { if (!cache[id]) { const module = cache[id] = {exports:{}}; modules[id](load,module,module.exports); } return cache[id].exports; }
    window.renderRunnerScene = (canvas, score) => {
      const {renderScene, createGame} = load('runner');
      const game = {...createGame(), score};
      game.rings = [{x: 177, y: 306, taken: false, id: 1}];
      renderScene(canvas.getContext('2d'), canvas.width, canvas.height, game, 'running', 'sonic');
    };
    load('react-dom/client').createRoot(document.getElementById('mount')).render(load('react').createElement(load('runner').default));
  </script></html>`;
}
module.exports = runnerFixture;
if (require.main === module) test('Android WebView UI → choose any hero → play → change hero', { timeout: 45000 }, async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage({ viewport: { width: 320, height: 640 }, hasTouch: true, isMobile: true });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('http://runner.test/', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body: runnerFixture() }));
    await page.addInitScript(() => localStorage.setItem('connect-sonic-runner-best-v1', '7110'));
    await page.goto('http://runner.test/');
    await page.getByRole('button', { name: /Если скучно/ }).tap();
    await page.getByRole('button', { name: /^Соник/ }).tap();
    const picker = page.getByRole('heading', { name: 'Выбери героя' });
    await picker.waitFor({ timeout: 3500 });
    assert.equal(await page.locator('.connect-runner-frame canvas').count(), 0);
    const portraits = new Set(await page.locator('.connect-runner-hero canvas').evaluateAll(canvases => canvases.map(c => c.toDataURL())));
    assert.equal(portraits.size, 5, 'each hero must have a distinct pixel sprite');
    const colors = {
      'Соник': [20, 104, 234], 'Тейлз': [251, 164, 55], 'Наклз': [235, 64, 84],
      'Шедоу': [51, 52, 75], 'Эми Роуз': [243, 120, 185],
    };
    for (const name of ['Соник', 'Тейлз', 'Наклз', 'Шедоу', 'Эми Роуз']) {
      const choice = page.getByRole('button', { name, exact: true });
      await choice.tap();
      assert.equal(await choice.getAttribute('aria-pressed'), 'true');
      await page.getByRole('button', { name: /Играть/ }).tap();
      assert.equal(await picker.count(), 0);
      assert.equal(await page.getByText('7110', { exact: true }).count(), 1);
      const canvas = page.getByLabel('Игровое поле: ' + name + '. Нажмите, чтобы прыгнуть.');
      await canvas.waitFor();
      await page.waitForFunction(expected => {
        const c = document.querySelector('.connect-runner-frame canvas');
        if (!c) return false;
        const scale = Math.min(window.devicePixelRatio || 1, 2);
        const ground = c.height - 59 * scale;
        const pixels = c.getContext('2d').getImageData(57 * scale, ground - 58 * scale, 54 * scale, 58 * scale).data;
        for (let i = 0; i < pixels.length; i += 4) {
          if (pixels[i + 3] === 255 && expected.every((channel, j) => Math.abs(channel - pixels[i + j]) < 22)) return true;
        }
        return false;
      }, colors[name], { timeout: 3500 });
      await page.getByRole('button', { name: /Начать/ }).tap();
      await page.getByRole('button', { name: /Прыжок/ }).waitFor();
      await canvas.tap();
      await page.getByRole('button', { name: 'Сменить героя' }).tap();
      await picker.waitFor();
    }
    await page.getByRole('button', { name: 'Закрыть' }).tap();
    assert.equal(await picker.count(), 0);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

if (require.main === module) test('Android runner lighting blends continuously from day to night and back by score', async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage({ viewport: { width: 320, height: 640 } });
    await page.setContent(runnerFixture());
    const frames = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 320; canvas.height = 420;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      const rgb = (x, y) => Array.from(ctx.getImageData(x, y, 1, 1).data.slice(0, 3));
      return Array.from({length: 42}, (_, i) => i * 250).map(score => {
        window.renderRunnerScene(canvas, score);
        return { sky: rgb(3, 10), grass: rgb(3, 358), ring: rgb(176, 296) };
      });
    });
    const [day, night, nextDay] = [frames[0], frames[20], frames[40]];
    const light = rgb => rgb[0] + rgb[1] + rgb[2];
    assert.ok(light(day.sky) - light(night.sky) > 250, 'the sky is visibly dark by 5000 points');
    assert.ok(light(day.grass) - light(night.grass) > 100, 'the scenery darkens, not just the sky');
    assert.deepEqual(nextDay, day, 'the scene returns to its starting daylight at 10000');
    assert.deepEqual(frames[41], frames[1], 'day and night repeat on a longer run');
    for (const [offset, frame] of frames.slice(1).entries()) {
      for (const layer of ['sky', 'grass']) {
        assert.ok(frame[layer].every((v, j) => Math.abs(v - frames[offset][layer][j]) < 26),
          'lighting should not snap between neighboring scores');
      }
    }
    assert.ok(new Set(frames.slice(0, 21).map(frame => frame.sky.join(','))).size >= 15, 'many dusk shades appear during the fade');
    assert.deepEqual(night.ring, day.ring, 'the gold ring is not dimmed with the background');
    assert.ok(day.ring[0] >= 240 && day.ring[1] >= 200, 'the sampled pixel belongs to the gold ring');
  } finally { await browser.close(); }
});
