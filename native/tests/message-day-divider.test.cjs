const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');
const read=path=>fs.readFileSync('web/'+path,'utf8');
const loaded={};
const {outputText}=ts.transpileModule(read('lib/message-day-divider.ts'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}});
new Function('exports',outputText)(loaded);
const {messageDayDivider}=loaded;
const zone=(t,tz)=>{const saved=process.env.TZ;process.env.TZ=tz;t.after(()=>{if(saved===undefined)delete process.env.TZ;else process.env.TZ=saved;});};

test('first loaded message gets a date, local midnight splits even within the same UTC day, same-day prepend moves rather than duplicates it',t=>{
  zone(t,'Europe/Moscow');
  const now=Date.parse('2026-12-20T08:00:00Z');
  const previous='2026-12-19T20:55:00Z',current='2026-12-19T21:05:00Z',earlier='2026-12-19T21:02:00Z';
  assert.deepEqual(messageDayDivider(current,undefined,now),{day:'2026-12-20',label:'Сегодня'});
  assert.deepEqual(messageDayDivider(current,previous,now),{day:'2026-12-20',label:'Сегодня'});
  assert.deepEqual(messageDayDivider(previous,undefined,now),{day:'2026-12-19',label:'Вчера'});
  assert.equal(messageDayDivider(current,earlier,now),null);
  assert.equal(messageDayDivider('bad date',previous,now),null);
});
test('calendar yesterday survives a DST change; only past years need a year in the label',t=>{
  zone(t,'America/Los_Angeles');
  const now=Date.parse('2026-03-08T07:20:00-07:00');
  assert.deepEqual(messageDayDivider('2026-03-07T07:30:00-08:00',undefined,now),{day:'2026-03-07',label:'Вчера'});
  assert.match(messageDayDivider('2025-12-28T07:30:00-08:00',undefined,now).label,/2025/);
  assert.doesNotMatch(messageDayDivider('2026-02-01T07:30:00-08:00',undefined,now).label,/2026/);
});
test('date is accessible and does not change keyed scroll anchors or unread markers',()=>{
  const page=read('app/page.tsx');
  const css=read('app/liquid-glass.css');
  assert.match(page,/messageDayDivider\(m\.created_at,visibleMessages\[index-1\]\?\.created_at,clock\)/);
  const start=page.indexOf('id={"msg-"+m.id} className="message-day-group"');
  assert.ok(start>0);
  const wrapper=page.slice(start,start+1000);
  assert.match(wrapper,/Новые сообщения/);
  assert.match(wrapper,/className="date-separator connect-message-date" role="separator" aria-label=\{divider.label\}/);
  assert.match(wrapper,/<time dateTime=\{divider.day\}>\{divider.label\}<\/time>/);
  assert.match(css,/\.date-separator\.connect-message-date span\s*\{[^}]*background: var\(--panel\);[^}]*color: var\(--text\)/);
});
