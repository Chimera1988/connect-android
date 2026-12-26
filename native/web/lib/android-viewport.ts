export type AndroidViewportFrame={height:number;top:number;layoutHeight:number};
type AndroidViewportWindow=Window&{__CONNECT_ANDROID_VIEWPORT__?:{height:number;top:number}};

export function viewportKeyboardOpen(frame:AndroidViewportFrame|null):boolean{
  return Boolean(frame&&frame.layoutHeight-frame.height-frame.top>130);
}

/** Native IME geometry wins when available, otherwise use Chromium's
 * visual viewport. The layout viewport is part of the same sample so
 * keyboard mode is never calculated using a different resize's height. */
function measure(w:AndroidViewportWindow):AndroidViewportFrame|null{
  const vv=w.visualViewport,native=w.__CONNECT_ANDROID_VIEWPORT__;
  const valid=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n)&&n>0;
  const fromNative=valid(native?.height);
  const height=fromNative?native!.height:valid(vv?.height)?vv!.height:w.innerHeight;
  if(!valid(height))return null;
  const top=!fromNative&&Number.isFinite(vv?.offsetTop)?vv!.offsetTop:0;
  return {height,top,layoutHeight:valid(w.innerHeight)?w.innerHeight:height};
}

/** A WebView may deliver one native layout notification and several visual
 * viewport notifications for the same geometry. Publish at most once per
 * frame, ignoring stable/subpixel samples (one CSS px), not actual IME
 * or orientation changes. This avoids pointless anchor restoration. */
export function observeAndroidViewportFrame(w:AndroidViewportWindow,publish:(frame:AndroidViewportFrame)=>void):()=>void{
  const vv=w.visualViewport;
  let previous:AndroidViewportFrame|null=null,queued:number|null=null,disposed=false;
  const update=()=>{
    queued=null;
    if(disposed)return;
    const next=measure(w);
    if(!next)return;
    if(previous&&Math.abs(previous.height-next.height)<=1&&Math.abs(previous.top-next.top)<=1&&
      Math.abs(previous.layoutHeight-next.layoutHeight)<=1&&viewportKeyboardOpen(previous)===viewportKeyboardOpen(next))return;
    previous=next;publish(next);
  };
  const schedule=()=>{if(!disposed&&queued===null)queued=w.requestAnimationFrame(update);};
  update();
  w.addEventListener('connect:android-viewport',schedule);
  w.addEventListener('resize',schedule);w.addEventListener('orientationchange',schedule);
  vv?.addEventListener('resize',schedule);vv?.addEventListener('scroll',schedule);
  return ()=>{
    disposed=true;if(queued!==null)w.cancelAnimationFrame(queued);
    w.removeEventListener('connect:android-viewport',schedule);
    w.removeEventListener('resize',schedule);w.removeEventListener('orientationchange',schedule);
    vv?.removeEventListener('resize',schedule);vv?.removeEventListener('scroll',schedule);
  };
}
