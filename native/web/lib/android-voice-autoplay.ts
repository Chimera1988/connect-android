const starters=new WeakMap<HTMLAudioElement,()=>void>();

export function registerAndroidVoice(audio:HTMLAudioElement,start:()=>void) {
  starters.set(audio,start);
  return ()=>{if(starters.get(audio)===start)starters.delete(audio);};
}

export function playNextAndroidVoice(audio:HTMLAudioElement,foreground:boolean) {
  if(!foreground||!audio.isConnected||document.visibilityState!=='visible')return;
  const next=audio.closest('.message-day-group')?.nextElementSibling;
  if(!next?.matches('.message-day-group')||next.querySelector('.date-separator,.message-select-check'))return;
  const voice=next.querySelector<HTMLAudioElement>('audio[data-connect-queued-voice]');
  if(voice)starters.get(voice)?.();
}
