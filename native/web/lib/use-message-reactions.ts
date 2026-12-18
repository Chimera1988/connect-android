import {useEffect,useMemo,useRef,useState} from 'react';
import type {SupabaseClient} from '@supabase/supabase-js';
import {nextReaction,reactionGroups,type ReactionEmoji,type ReactionRow} from './message-reactions';

const TABLE = 'connect_message_reactions';
const EMPTY: ReactionRow[] = [];

export function useMessageReactions(client: SupabaseClient | null, chat: string | null, user: string | null, messageKey: string) {
  const scope = chat && user ? user + ':' + chat : '';
  const [snapshot,setSnapshot] = useState<{scope:string; rows:ReactionRow[]}>({scope:'',rows:EMPTY});
  const [loading,setLoading] = useState(true);
  const scopeNow = useRef(scope);
  scopeNow.current = scope;
  const refresh = useRef<() => void>(()=>{});
  const onChange = useRef<() => void>(()=>{});
  const pending = useRef(new Set<string>());
  const rows = snapshot.scope === scope && scope ? snapshot.rows : EMPTY;
  const groups = useMemo(()=>reactionGroups(rows,user || ''),[rows,user]);

  useEffect(()=>{
    if (!client || !chat || !scope) return;
    let active = true;
    const queue = () => {if(active) onChange.current();};
    const channel = client.channel('connect-reactions-'+chat)
      .on('postgres_changes',{event:'INSERT',schema:'public',table:TABLE,filter:'conversation_id=eq.'+chat},queue)
      .on('postgres_changes',{event:'UPDATE',schema:'public',table:TABLE,filter:'conversation_id=eq.'+chat},queue)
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
    const batches = Array.from({length:Math.ceil(ids.length/100)},(_,index)=>ids.slice(index*100,(index+1)*100));
    let active=true;
    let version=0;
    let timer:number|undefined;
    const load=async()=>{
      const generation=++version;
      const results=await Promise.all(batches.map(batch=>client.from(TABLE)
        .select('message_id,user_id,emoji').eq('conversation_id',chat).in('message_id',batch).not('emoji','is',null)));
      if(!active || generation!==version) return;
      if(results.every(result=>!result.error)){
        setSnapshot({scope,rows:results.flatMap(result=>result.data || [])});
        setLoading(false);
      } else {
        // Keep chat and its action menu working if the backend is unavailable.
        setLoading(false);
      }
    };
    const immediate=()=>{
      window.clearTimeout(timer);
      void load().catch(()=>{if(active)setLoading(false);});
    };
    refresh.current=immediate;
    onChange.current=()=>{
      // Ignore an older response while a newer Realtime notification is pending.
      version++;
      window.clearTimeout(timer);
      timer=window.setTimeout(immediate,140);
    };
    immediate();
    return ()=>{
      active=false;
      window.clearTimeout(timer);
      refresh.current=()=>{};
      onChange.current=()=>{};
    };
  },[client,chat,scope,messageKey]);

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
      refresh.current();
    } finally {pending.current.delete(key);}
  }
  return {groups,react,ready:!loading && snapshot.scope===scope && !!scope};
}
