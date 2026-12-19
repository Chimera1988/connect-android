import { chatSyncDeadline } from './chat-sync-deadline';
import {useEffect,useMemo,useRef,useState} from 'react';
import type {SupabaseClient} from '@supabase/supabase-js';
import {nextReaction,reactionGroups,type ReactionEmoji,type ReactionRow} from './message-reactions';

const TABLE = 'connect_message_reactions';
const EMPTY: ReactionRow[] = [];

export function useMessageReactions(client: SupabaseClient | null, chat: string | null, user: string | null, messageKey: string, incremental=false) {
  const scope = chat && user ? user + ':' + chat : '';
  const [snapshot,setSnapshot] = useState<{scope:string; rows:ReactionRow[]}>({scope:'',rows:EMPTY});
  const [loading,setLoading] = useState(true);
  const scopeNow = useRef(scope);
  scopeNow.current = scope;
  const refresh=useRef<(messageId?:string)=>void>(()=>{});
  const onChange=useRef<(messageId?:string)=>void>(()=>{});
  const pending = useRef(new Set<string>());
  const rows = snapshot.scope === scope && scope ? snapshot.rows : EMPTY;
  const groups = useMemo(()=>reactionGroups(rows,user || ''),[rows,user]);

  useEffect(()=>{
    if (!client || !chat || !scope) return;
    let active = true;
    const queue = () => {if(active) onChange.current();};
    const changed=(payload:{new:Record<string,unknown>})=>{
      if(active)onChange.current(typeof payload.new?.message_id==='string'?payload.new.message_id:undefined);
    };
    const channel = client.channel('connect-reactions-'+chat)
      .on('postgres_changes',{event:'INSERT',schema:'public',table:TABLE,filter:'conversation_id=eq.'+chat},changed)
      .on('postgres_changes',{event:'UPDATE',schema:'public',table:TABLE,filter:'conversation_id=eq.'+chat},changed)
      .subscribe(status=>{if(status==='SUBSCRIBED') queue();});
    const onVisible = () => {if (document.visibilityState==='visible') queue();};
    document.addEventListener('visibilitychange',onVisible);
    window.addEventListener('online',queue);
    return ()=>{
      active = false;
      document.removeEventListener('visibilitychange',onVisible);
      window.removeEventListener('online',queue);
      void client.removeChannel(channel);
    };
  },[client,chat,scope]);

  useEffect(()=>{
    if (!client || !chat || !scope || !messageKey) return;
    const ids = messageKey.split(',');
    const known=new Set(ids);
    const queued=new Set<string>();
    const controller=new AbortController();
    let active=true, full=true, running=false, version=0, failures=0, retryAt=0;
    let timer:number|undefined;
    const schedule=(delay=140)=>{
      window.clearTimeout(timer);
      if(active&&!running)timer=window.setTimeout(()=>void load(),Math.max(delay,retryAt-Date.now()));
    };
    const load=async()=>{
      if(!active||running||(!full&&!queued.size))return;
      if(incremental&&(document.visibilityState==='hidden'||navigator.onLine===false))return;
      if(Date.now()<retryAt){schedule();return;}
      running=true;
      const entire=full;
      const selected=entire?ids:[...queued];
      const selectedSet=new Set(selected);
      const generation=version;
      full=false;queued.clear();
      try{
        const batches=Array.from({length:Math.ceil(selected.length/100)},(_,index)=>selected.slice(index*100,(index+1)*100));
        const results=await Promise.all(batches.map(batch=>chatSyncDeadline(signal=>client.from(TABLE)
          .select('message_id,user_id,emoji').eq('conversation_id',chat).in('message_id',batch).not('emoji','is',null).abortSignal(signal),controller.signal)));
        if(!active)return;
        if(results.some(result=>result.error))throw Error('Reaction snapshot unavailable');
        failures=0;retryAt=0;
        if(generation!==version){if(entire)full=true;else selected.forEach(id=>queued.add(id));return;}
        setSnapshot(prev=>({scope,rows:[
          ...(prev.scope===scope?prev.rows.filter(row=>known.has(row.message_id)&&!selectedSet.has(row.message_id)):[]),
          ...results.flatMap(result=>result.data||[]),
        ]}));
      }catch{
        if(!active)return;
        failures=Math.min(5,failures+1);retryAt=Date.now()+Math.min(30000,1000*2**failures);
        if(entire)full=true;else selected.forEach(id=>queued.add(id));
      }finally{
        running=false;if(active){setLoading(false);if(full||queued.size)schedule();}
      }
    };
    const request=(id?:string)=>{
      if(!active)return;
      if(incremental&&id){if(!known.has(id))return;queued.add(id);}else full=true;
      version++;schedule();
    };
    refresh.current=request;
    onChange.current=request;
    void load();
    return ()=>{
      active=false;controller.abort();window.clearTimeout(timer);refresh.current=()=>{};onChange.current=()=>{};
    };
  },[client,chat,scope,messageKey,incremental]);

  async function react(messageId: string, emoji: ReactionEmoji) {
    if (!client || !chat || !user || !scope || !messageKey.split(',').includes(messageId)) return;
    const key=scope+':'+messageId;
    if(pending.current.has(key)) return;
    pending.current.add(key);
    const value=nextReaction(groups.get(messageId),emoji);
    try {
      const {error}=await client.from(TABLE).upsert({message_id:messageId,conversation_id:chat,user_id:user,emoji:value},
        {onConflict:'message_id,user_id'});
      if(error) throw error;
      if(scopeNow.current!==scope) return;
      setSnapshot(prev=>({scope,rows:[
        ...(prev.scope===scope ? prev.rows.filter(row=>row.message_id!==messageId || row.user_id!==user) : []),
        {message_id:messageId,user_id:user,emoji:value},
      ]}));
      refresh.current(messageId);
    } finally {pending.current.delete(key);}
  }
  return {groups,react,ready:!loading && snapshot.scope===scope && !!scope};
}
