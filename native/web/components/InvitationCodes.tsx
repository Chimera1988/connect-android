'use client';

import { useEffect, useRef, useState } from 'react';
import ConnectInterfaceIcon from './ConnectInterfaceIcon';
import { createClient, type SupabaseClient, type Session } from '@supabase/supabase-js';
import {tagWebSdkRequest} from '../lib/connect-client-info';

type Invite = { id:string;email:string;created_at:string;expires_at:string;redeemed_at:string|null;revoked_at:string|null;invite_type:'normal'|'hidden' };
const url=process.env.NEXT_PUBLIC_SUPABASE_URL||'';
const key=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY||'';
let auth:SupabaseClient|null=null;
function client(){if(!auth&&url&&key)auth=createClient(url,key,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false},global:{fetch:(input,init)=>{const raw=typeof input==='string'?input:input instanceof URL?input.toString():input.url;const proxied=typeof window!=='undefined'&&window.location.hostname==='connect-chat.duckdns.org'&&raw.startsWith(url+'/')?'/supabase'+raw.slice(url.length):raw;return fetch(proxied,tagWebSdkRequest(input,init,url))}}});return auth;}
const panel:React.CSSProperties={position:'fixed',inset:0,zIndex:99999,background:'rgba(0,0,0,.8)',display:'flex',alignItems:'center',justifyContent:'center',padding:16};
const card:React.CSSProperties={width:'100%',maxWidth:420,maxHeight:'85vh',overflowY:'auto',background:'#171c27',color:'#fff',borderRadius:'var(--connect-invite-frame-radius,18px)',padding:22,boxShadow:'var(--connect-invite-shadow,0 12px 60px #0009)'};
const field:React.CSSProperties={display:'block',width:'100%',padding:13,borderRadius:'var(--connect-invite-control-radius,10px)',background:'#262d3a',color:'#fff',border:'1px solid #454b59',fontSize:16,boxSizing:'border-box',margin:'12px 0'};
const btn:React.CSSProperties={padding:'11px 15px',borderRadius:'var(--connect-invite-control-radius,10px)',background:'#526bfa',border:0,color:'#fff',fontWeight:600,cursor:'pointer'};
export default function InvitationCodes(){
 const [signed,setSigned]=useState(false),[admin,setAdmin]=useState(false),[open,setOpen]=useState(false),[email,setEmail]=useState(''),[password,setPassword]=useState(''),[confirm,setConfirm]=useState(''),[code,setCode]=useState(''),[issued,setIssued]=useState(''),[invites,setInvites]=useState<Invite[]>([]),[error,setError]=useState(''),[busy,setBusy]=useState(false),[mode,setMode]=useState<'normal'|'hidden'>('normal');
 const owner=useRef<string|null>(null),generation=useRef(0);
 useEffect(()=>{
  let live=true;const c=client();if(!c)return;
  // INITIAL_SESSION and later events carry the local session. No server work
  // is needed for an invitations panel that the user has not opened.
  const sync=(session:Session|null)=>{
   if(!live)return;const next=session?.user.id??null;
   if(owner.current!==next){owner.current=next;++generation.current;setOpen(false);setAdmin(false);setIssued('');setInvites([]);setError('');}
   setSigned(!!session);
  };
  const {data:{subscription}}=c.auth.onAuthStateChange((_event,session)=>sync(session));
  return()=>{live=false;++generation.current;subscription.unsubscribe()};
 },[]);
 useEffect(()=>{
  const openAdmin=(kind:'normal'|'hidden')=>{
   if(!owner.current)return;
   const epoch=++generation.current;setMode(kind);setIssued('');setInvites([]);setAdmin(false);setError('');setOpen(true);
   void load().catch(e=>{if(generation.current===epoch)setError(String(e instanceof Error?e.message:e))});
  };
  const openInvites=()=>openAdmin('normal'),openHidden=()=>openAdmin('hidden');
  const openRegistration=()=>{if(owner.current)return;setOpen(true);setError('')};
  window.addEventListener('connect:open-invitations',openInvites);window.addEventListener('connect:open-hidden-invitations',openHidden);window.addEventListener('connect:open-registration-invite',openRegistration);
  return()=>{window.removeEventListener('connect:open-invitations',openInvites);window.removeEventListener('connect:open-hidden-invitations',openHidden);window.removeEventListener('connect:open-registration-invite',openRegistration)};
 },[]);
 async function request(path:string,method:string,body?:object){const c=client();const {data:{session}}=await c!.auth.getSession();const r=await fetch(path,{method,headers:{'Content-Type':'application/json',...(session?{authorization:`Bearer ${session.access_token}`}:{})},body:body?JSON.stringify(body):undefined});const data=await r.json();if(!r.ok)throw Error(data.error||'Ошибка запроса');return data;}
 async function load(){const epoch=generation.current;const d=await request('/api/admin/invite','GET');if(epoch!==generation.current)return;if(d.admin!==true)throw Error('Доступно только администратору');setAdmin(true);setInvites(d.invitations||[])}
 async function create(){const epoch=generation.current;setBusy(true);setError('');try{const d=await request('/api/admin/invite','POST',{email,invite_type:mode});if(epoch===generation.current){setIssued(d.code);await load()}}catch(e){setError(String(e instanceof Error?e.message:e))}finally{setBusy(false)}}
 async function revoke(id:string){const epoch=generation.current;setBusy(true);setError('');try{await request('/api/admin/invite','DELETE',{id});if(epoch===generation.current)await load()}catch(e){setError(String(e instanceof Error?e.message:e))}finally{setBusy(false)}}
 async function register(){if(password!==confirm){setError('Пароли не совпадают');return}setBusy(true);setError('');try{const d=await request('/api/invite/redeem','POST',{code,password});setIssued('');setOpen(false);setCode('');setPassword('');setConfirm('');alert(`Аккаунт ${d.email} создан. Теперь войдите в Connect со своим паролем.`)}catch(e){setError(String(e instanceof Error?e.message:e))}finally{setBusy(false)}}
 return <>


 {open&&<div style={panel}><div style={card} role="dialog" className={signed?'connect-settings-invite':undefined} aria-modal="true" aria-label="Приглашения Connect"><button onClick={()=>{++generation.current;setAdmin(false);setInvites([]);setIssued('');setOpen(false)}} style={{float:'right',...btn,background:'#343b4b',display:'inline-flex',alignItems:'center',gap:6}}>Закрыть <ConnectInterfaceIcon name="close" size={15}/></button>
 <h2 style={{margin:'5px 0 20px'}}>{signed?(mode==='hidden'?'Коды для скрытых':'Приглашения'):'Регистрация по коду'}</h2>
 {signed?(admin?<><p>{mode==='hidden'?'Этот код создаст скрытого участника. В его контактах будет только администратор.':'Создайте одноразовый код на 24 часа для email пользователя.'}</p><input style={field} type="email" placeholder="Email нового пользователя" value={email} onChange={e=>setEmail(e.target.value)}/><button style={btn} disabled={busy||!email.includes('@')} onClick={()=>void create()}>Создать код</button>{issued&&<><p>Код для передачи пользователю:</p><input style={field} readOnly value={issued}/><button style={btn} onClick={()=>void navigator.clipboard.writeText(issued)}>Скопировать</button> <button style={btn} onClick={()=>void(navigator.share?navigator.share({text:`Приглашение в Connect: ${issued}`}).catch(()=>{}):navigator.clipboard.writeText(issued))}>Поделиться</button></>}
 <h3>Последние приглашения</h3>{invites.filter(x=>(x.invite_type||'normal')===mode).map(x=><div key={x.id} style={{padding:'10px 0',borderTop:'1px solid #343b4b',fontSize:13}}><div>{x.email}</div><div style={{opacity:.7}}>{x.redeemed_at?'Использован':x.revoked_at?'Отозван':new Date(x.expires_at)<new Date()?'Истёк':'Активен'} · до {new Date(x.expires_at).toLocaleString('ru-RU')}</div>{!x.redeemed_at&&!x.revoked_at&&new Date(x.expires_at)>new Date()&&<button style={{...btn,background:'#663b48',marginTop:5}} disabled={busy} onClick={()=>void revoke(x.id)}>Отозвать</button>}</div>)}</>:<p>{error?'Список недоступен':'Загрузка приглашений…'}</p>):
 <form onSubmit={e=>{e.preventDefault();void register()}}><p>Введите код администратора и придумайте пароль. Email уже закреплён за кодом.</p><input style={field} autoCapitalize="characters" autoComplete="off" placeholder="Код приглашения" required value={code} onChange={e=>setCode(e.target.value)}/><input style={field} type="password" autoComplete="new-password" placeholder="Пароль (от 8 символов)" minLength={8} required value={password} onChange={e=>setPassword(e.target.value)}/><input style={field} type="password" autoComplete="new-password" placeholder="Повторите пароль" minLength={8} required value={confirm} onChange={e=>setConfirm(e.target.value)}/><button style={btn} type="submit" disabled={busy}>Создать аккаунт</button></form>}
 {error&&<p role="alert" style={{color:'#ff9c9c'}}>{error}</p>}
 </div></div>}
 </>;
}
