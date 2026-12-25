// Conversation states are delivered by an authenticated private Broadcast topic.
// The REST snapshot remains authoritative for deletions and missed events.
export type ConversationStateRow = {
  conversation_id:string; user_id:string;
  last_read_at:string|null; last_delivered_at:string|null;
  typing_until:string|null; recording_until:string|null;
  activity_kind:string|null; activity_until:string|null;
};
type Subscription={close?:()=>void|PromiseLike<unknown>};
type Snapshot={data:unknown;error:unknown};
type Options={
  load:(signal:AbortSignal)=>PromiseLike<Snapshot>;
  subscribe:(event:(row:unknown)=>void,status:(status:string)=>void)=>()=>void|PromiseLike<unknown>;
  onRows:(rows:ConversationStateRow[])=>void;
  visible:()=>boolean;
  connected:()=>boolean;
  now?:()=>number;
};
const FAST=7000, HEALTHY=60000;
const fields=['last_read_at','last_delivered_at','typing_until','recording_until','activity_kind','activity_until'] as const;
const key=(r:ConversationStateRow)=>JSON.stringify([r.conversation_id,r.user_id]);
function parseRow(value:unknown):ConversationStateRow|null{
  if(!value||typeof value!=='object')return null;
  const r=value as Record<string,unknown>;
  if(typeof r.conversation_id!=='string'||!r.conversation_id||typeof r.user_id!=='string'||!r.user_id)return null;
  if(fields.some(field=>r[field]!==null&&typeof r[field]!=='string'))return null;
  const {conversation_id,user_id}=r;
  return {conversation_id,user_id,last_read_at:r.last_read_at as string|null,last_delivered_at:r.last_delivered_at as string|null,
    typing_until:r.typing_until as string|null,recording_until:r.recording_until as string|null,activity_kind:r.activity_kind as string|null,activity_until:r.activity_until as string|null};
}
function later(a:string|null,b:string|null):string|null{
  if(!a)return b;if(!b)return a;
  const am=Date.parse(a),bm=Date.parse(b);
  if(!Number.isFinite(am))return b;if(!Number.isFinite(bm))return a;
  if(am!==bm)return am>bm?a:b;
  // Postgres receipts may contain precision finer than JS milliseconds.
  const fraction=(v:string)=>(/T\d\d:\d\d:\d\d\.(\d+)/.exec(v)?.[1]||'').padEnd(6,'0').slice(0,6);
  return fraction(a)>fraction(b)?a:b;
}
function mergeReceipt(old:ConversationStateRow|undefined,row:ConversationStateRow):ConversationStateRow{
  if(!old)return row;
  return {...row,last_read_at:later(old.last_read_at,row.last_read_at),last_delivered_at:later(old.last_delivered_at,row.last_delivered_at)};
}
export function projectConversationActivity(rows:ConversationStateRow[],owner:string,chat:string|null,now:number){
  const active=rows.filter(r=>chat!==null&&r.conversation_id===chat&&r.user_id!==owner);
  const expiry=(value:string|null)=>value?Date.parse(value):NaN;
  const activityRow=active.find(r=>r.activity_kind&&['typing','voice','video','sticker','file'].includes(r.activity_kind)&&expiry(r.activity_until)>now);
  const activity=activityRow&&chat?{chat,kind:activityRow.activity_kind!,until:expiry(activityRow.activity_until)}:null;
  const typing=active.some(r=>expiry(r.typing_until)>now),recording=active.some(r=>expiry(r.recording_until)>now);
  const times=active.flatMap(r=>[expiry(r.typing_until),expiry(r.recording_until),expiry(r.activity_until)]).filter(t=>t>now);
  return {activity,typing,recording,nextExpiry:times.length?Math.min(...times):null};
}
export function createConversationStateSync(options:Options){
  const now=options.now??Date.now;
  let rows=new Map<string,ConversationStateRow>();
  let disposed=false,visible=false,joined=false,ready=false,joinEpoch=0,nextAt=0,retryChannelAt=0,failures=0;
  let channel:Subscription|null=null,closing:Promise<unknown>|null=null;
  type Pending={abort:AbortController;events:Map<string,ConversationStateRow>;epoch:number;joined:boolean;forceAfter:boolean;promise:Promise<void>};
  let pending:Pending|null=null;
  const emit=()=>options.onRows([...rows.values()]);
  function detach(){
    const old=channel;channel=null;
    if(!old?.close)return;
    try{
      const work=old.close();
      if(work&&typeof work.then==='function'){
        const wait=Promise.resolve(work).catch(()=>{});
        closing=wait;
        void wait.finally(()=>{if(closing===wait)closing=null;});
      }
    }catch{/* No further callbacks from this channel can be accepted. */}
  }
  function pause(){
    visible=false;joined=false;ready=false;joinEpoch++;nextAt=0;retryChannelAt=0;failures=0;
    const old=pending;pending=null;old?.abort.abort();
    detach();
  }
  function force(afterJoin=false){
    nextAt=0;
    // A snapshot started before the subscription joined cannot prove there
    // was no gap. Take exactly one follow-up snapshot after it settles.
    if(pending&&afterJoin)pending.forceAfter=true;
    void tick();
  }
  function join(){
    if(channel||closing||now()<retryChannelAt)return;
    const current:Subscription={};channel=current;
    try{
      current.close=options.subscribe(value=>{
        if(disposed||channel!==current||!visible||!options.visible())return;
        const row=parseRow(value);if(!row)return;
        const id=key(row),merged=mergeReceipt(rows.get(id),row);
        rows.set(id,merged);pending?.events.set(id,merged);emit();
      },status=>{
        if(disposed||channel!==current||!visible||!options.visible())return;
        if(status==='SUBSCRIBED'){
          joined=true;ready=false;joinEpoch++;force(true);
        }else{
          const wasJoined=joined||ready;
          joined=false;ready=false;joinEpoch++;
          if(status==='CLOSED'){
            retryChannelAt=now()+FAST;
            // Avoid reentrant teardown before subscribe has returned a closer.
            void Promise.resolve().then(()=>{if(channel===current)detach();});
          }
          if(wasJoined)force(true);
        }
      });
    }catch{
      if(channel===current)channel=null;
      joined=false;ready=false;retryChannelAt=now()+FAST;
    }
  }
  async function snapshot(p:Pending){
    try{
      const result=await options.load(p.abort.signal);
      if(disposed||pending!==p||!visible||!options.visible()||p.abort.signal.aborted)return;
      if(result.error||!Array.isArray(result.data))throw new Error('conversation state snapshot failed');
      const next=new Map<string,ConversationStateRow>();
      for(const value of result.data){
        const row=parseRow(value);if(!row)continue;
        const id=key(row);next.set(id,mergeReceipt(rows.get(id),row));
      }
      // Broadcasts delivered during this request are newer than (or overlap)
      // the snapshot; do not overwrite an immediate receipt or activity clear.
      for(const [id,row] of p.events)next.set(id,mergeReceipt(next.get(id),row));
      rows=next;emit();failures=0;
      ready=p.joined&&joined&&p.epoch===joinEpoch&&options.connected();
    }catch{
      if(pending===p){ready=false;failures=Math.min(5,failures+1);}
    }finally{
      if(pending===p){
        pending=null;nextAt=now()+(failures?Math.min(HEALTHY,FAST*2**(failures-1)):ready?HEALTHY:FAST);
        if(p.forceAfter){nextAt=0;void tick();}
      }
    }
  }
  function tick():Promise<void>{
    if(disposed)return Promise.resolve();
    if(!options.visible()){
      if(visible)pause();
      return Promise.resolve();
    }
    if(!visible){visible=true;nextAt=0;}
    join();
    if(ready&&!options.connected()){ready=false;nextAt=0;}
    if(pending)return pending.promise;
    if(now()<nextAt)return Promise.resolve();
    const p:Pending={abort:new AbortController(),events:new Map(),epoch:joinEpoch,joined,forceAfter:false,promise:Promise.resolve()};
    pending=p;
    p.promise=snapshot(p);
    return p.promise;
  }
  return {
    tick,
    resume(){if(disposed)return;if(!options.visible()){if(visible)pause();return;}force();},
    dispose(){if(disposed)return;disposed=true;pause();}
  };
}
