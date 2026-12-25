'use client';
import {useCallback,useLayoutEffect,useRef,useState} from 'react';
type Device={id:string;platform:'pwa'|'android'|'unknown';model:string|null;appVersion:string|null;build:string|null;ota:string|null;lastSeen:string;createdAt:string;current:boolean};
type SessionResult={data:{session:{user:{id:string};access_token:string}|null}};
export default function DeviceSettings({userId,getSession}:{userId:string;getSession:()=>Promise<SessionResult>}){
 const [devices,setDevices]=useState<Device[]|null>(null);
 const [selected,setSelected]=useState<Device|null>(null);
 const [busy,setBusy]=useState(false);
 const [feedback,setFeedback]=useState('');
 const active=useRef<AbortController|null>(null);
 const getSessionRef=useRef(getSession);
 useLayoutEffect(()=>{getSessionRef.current=getSession;},[getSession]);
 const update=useCallback(async(device?:Device)=>{
  if(active.current||device?.current)return;
  const controller=new AbortController();
  active.current=controller;
  const {signal}=controller;
  const timer=setTimeout(()=>{if(active.current!==controller)return;active.current=null;controller.abort();setBusy(false);setFeedback('Сервер не ответил. Обновите список.');},15000);
  setBusy(true);setFeedback('');
  let removed=false;
  try{
   const {data:{session}}=await getSessionRef.current();
   if(signal.aborted)return;
   if(!session?.access_token||session.user.id!==userId){setDevices(null);setSelected(null);setFeedback('Сеанс изменился. Откройте настройки заново.');return;}
   const headers={Authorization:`Bearer ${session.access_token}`};
   const init:RequestInit={signal,headers,cache:'no-store',credentials:'same-origin'};
   if(device){
    const response=await fetch('/api/account/devices',{...init,method:'DELETE',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({id:device.id})});
    if(signal.aborted)return;
    if(!response.ok||!(await response.json()).ok)throw new Error('device-revoke');
    if(signal.aborted)return;
    removed=true;setSelected(null);setDevices(rows=>rows?.filter(row=>row.id!==device.id)??null);
   }
   const response=await fetch('/api/account/devices',init);
   if(response.status===401||response.status===403){if(!signal.aborted){setDevices(null);setSelected(null);setFeedback('Сеанс изменился. Откройте настройки заново.');}return;}
   if(!response.ok)throw new Error('device-list');
   const {devices:rows}=await response.json();
   if(!Array.isArray(rows))throw new Error('device-list');
   if(!signal.aborted){setDevices([...rows].sort((a,b)=>Number(b.current)-Number(a.current)));if(removed)setFeedback('Сеанс завершён.');}
  }catch{if(active.current===controller)setFeedback(removed?'Сеанс завершён, но обновить список не удалось.':device?'Не удалось завершить сеанс.':'Не удалось загрузить список.');}
  finally{clearTimeout(timer);if(active.current===controller){active.current=null;setBusy(false);}}
 },[userId]);
 useLayoutEffect(()=>{void update();return ()=>{const request=active.current;active.current=null;request?.abort();};},[update]);
 const label=(d:Device)=>[d.platform==='pwa'?'Веб-приложение':d.platform==='android'?'Android':'Неизвестный клиент',d.model&&(d.model!=='Android'||d.platform!=='android')?d.model:null].filter(Boolean).join(' · ');
 const seen=(value:string)=>{const date=new Date(value);return Number.isFinite(date.getTime())?date.toLocaleString('ru-RU',{dateStyle:'short',timeStyle:'short'}):'неизвестно';};
 return <>
 <div className="settings-group data-settings" aria-busy={busy}>
  <strong>Активные сеансы</strong>
  <p className="settings-hint">Здесь показаны сеансы аккаунта, а не статус онлайн. Версия появится после открытия обновлённого Connect.</p>
  <button type="button" className="settings-action secondary" disabled={busy||!!selected} onClick={()=>void update()}>Обновить</button>
  {busy&&!devices&&<p role="status" className="settings-hint">Загрузка…</p>}
  {devices?.length===0&&<p className="settings-hint">Нет сохранённых сеансов.</p>}
  {feedback&&<p role="status" className="settings-hint">{feedback}</p>}
 </div>
 {devices?.map(d=><div key={d.id} className="settings-group data-settings">
   <strong>{label(d)}</strong>{d.current&&<span> · Это устройство</span>}
   <p className="settings-hint" style={{overflowWrap:'anywhere'}}>Версия: {d.appVersion??'неизвестно'}{d.build?` · сборка ${d.build.slice(0,8)}`:''}{d.ota?` · OTA ${d.ota==='embedded'?'встроенное':d.ota}`:''}<br/>Последняя активность: {seen(d.lastSeen)}<br/>Вход: {seen(d.createdAt)}</p>
   {!d.current&&<button type="button" className="settings-action secondary" disabled={busy||!!selected} onClick={()=>setSelected(d)}>Завершить сеанс</button>}
   {selected&&selected.id===d.id&&<div><p>Завершить этот сеанс? Переписки и остальные сеансы сохранятся. На старых устройствах для восстановления уведомлений может понадобиться открыть Connect.</p><button type="button" className="settings-action secondary" disabled={busy} onClick={()=>setSelected(null)}>Отмена</button><button type="button" className="settings-action" disabled={busy} onClick={()=>void update(selected)}>Подтвердить</button></div>}
 </div>)}
 </>;
}
