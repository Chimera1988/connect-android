const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {join}=require('node:path');
const ts=require('typescript');
const {chromium}=require('playwright-core');
const read=path=>fs.readFileSync(join(__dirname,'..',path),'utf8');

test('only recorded voice notes participate in Android WebView autoplay',()=>{
  const page=read('web/app/page.tsx');
  assert.match(page,/attachment_kind==='audio' \? <div className="connect-audio-download"><VoicePlayer [^\n]*?\bvoiceNote(?:\s|=)/);
  assert.doesNotMatch(page,/isPlayableAudioFile\(m\) \? <VoicePlayer [^\n]*?\bvoiceNote(?:\s|=)/);
  assert.match(page,/playNextAndroidVoice\(e.currentTarget,inlineVideoForeground\)/);
  assert.match(read('src/App.tsx'),/mediaPlaybackRequiresUserAction=\{false\}/);
});

test('real audio advances to the next voice but not after text, backgrounding, or chat exit',async()=>{
  const bundle=ts.transpileModule(read('web/lib/android-voice-autoplay.ts'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});
  try {
    const page=await browser.newPage();
    const row=(id,day='')=>`<div class="message-day-group">${day}<audio data-connect-queued-voice id="${id}" preload="none"></audio><button id="play-${id}">${id}</button></div>`;
    await page.setContent('<section class="message-stream">'+row('a')+row('b')+'<div class="message-day-group">Текст</div>'+row('c')+row('d')+row('e','<div class="date-separator connect-message-date" role="separator" aria-label="Завтра"><span><time dateTime="2026-12-21">Завтра</time></span></div>')+'</section>');
    await page.addScriptTag({content:'var exports={};\n'+bundle});
    await page.evaluate(()=>{
      const sample=new ArrayBuffer(4044),v=new DataView(sample);
      for(const [at,text] of [[0,'RIFF'],[8,'WAVE'],[12,'fmt '],[36,'data']])for(let i=0;i<text.length;i++)v.setUint8(at+i,text.charCodeAt(i));
      for(const [at,value] of [[4,4036],[16,16],[24,8000],[28,16000],[40,4000]])v.setUint32(at,value,true);
      for(const [at,value] of [[20,1],[22,1],[32,2],[34,16]])v.setUint16(at,value,true);
      const url=URL.createObjectURL(new Blob([sample],{type:'audio/wav'}));
      const {registerAndroidVoice,playNextAndroidVoice}=window.exports;
      window.played=[];window.ended=[];window.foreground=true;
      for(const audio of document.querySelectorAll('audio')){
        audio.src=url;
        const play=()=>{void audio.play();};
        registerAndroidVoice(audio,play);
        document.getElementById('play-'+audio.id).addEventListener('click',play);
        audio.addEventListener('playing',()=>window.played.push(audio.id));
        audio.addEventListener('ended',()=>{window.ended.push(audio.id);playNextAndroidVoice(audio,window.foreground);});
      }
    });
    await page.click('#play-a');
    await page.waitForFunction(()=>window.ended.includes('b'));
    assert.deepEqual(await page.evaluate(()=>window.played),['a','b']);
    await page.evaluate(()=>{window.foreground=false;});
    await page.click('#play-c');
    await page.waitForFunction(()=>window.ended.includes('c'));
    assert.deepEqual(await page.evaluate(()=>window.played),['a','b','c']);
    await page.evaluate(()=>{window.foreground=true;});
    await page.click('#play-d');
    await page.waitForFunction(()=>window.ended.includes('d'));
    assert.deepEqual(await page.evaluate(()=>window.played),['a','b','c','d']);
    assert.equal(await page.locator('#e').evaluate(audio=>audio.paused),true);
    assert.equal(await page.evaluate(()=>{
      const audio=document.querySelector('#c');
      document.querySelector('.message-stream').remove();
      window.exports.playNextAndroidVoice(audio,true);
      return document.querySelectorAll('audio').length;
    }),0);
  } finally {await browser.close();}
});
