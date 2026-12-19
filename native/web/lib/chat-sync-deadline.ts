/** A session/hybrid WebView can leave a network promise pending on suspend. */
export function chatSyncDeadline<T>(load:(signal:AbortSignal)=>PromiseLike<T>,parent:AbortSignal):Promise<T>{
  return new Promise((resolve,reject)=>{
    const controller=new AbortController();
    const stop=(error:unknown)=>{controller.abort(error);finish();reject(error);};
    const cancel=()=>stop(parent.reason??new DOMException('Запрос отменён','AbortError'));
    const timer=setTimeout(()=>stop(new DOMException('Сервер не ответил вовремя','TimeoutError')),15000);
    function finish(){clearTimeout(timer);parent.removeEventListener('abort',cancel);}
    if(parent.aborted){cancel();return;}
    parent.addEventListener('abort',cancel,{once:true});
    Promise.resolve().then(()=>{if(controller.signal.aborted)throw controller.signal.reason;return load(controller.signal);})
      .then(value=>{finish();resolve(value);},error=>{finish();reject(error);});
  });
}
