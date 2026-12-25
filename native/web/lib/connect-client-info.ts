/** A release-level label, never an identity. Keep both pieces bounded and ASCII. */
const apkVersion=/^\d{1,5}\.\d{1,5}\.\d{1,5}$/;
const updateId=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const connectSuffix=/ connect-android\/(?:\d{1,5}\.\d{1,5}\.\d{1,5}|unknown) ota\/(?:embedded|dev|unknown|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/;

export function formatAndroidClientInfo(installed:unknown,runningUpdate:unknown,isEmbedded:boolean,isDev:boolean):string {
  const apk=typeof installed==='string'&&apkVersion.test(installed)?installed:'unknown';
  const ota=isDev?'dev':isEmbedded?'embedded':
    typeof runningUpdate==='string'&&updateId.test(runningUpdate)?runningUpdate.toLowerCase():'unknown';
  return ' connect-android/'+apk+' ota/'+ota;
}

/** Preserve every existing header and do not touch requests outside Supabase SDK routes. */
export function tagSdkRequest(input:RequestInfo|URL,init:RequestInit|undefined,tag:unknown,supabase:string,origin:string):RequestInit|undefined {
  if(typeof tag!=='string'||tag.match(connectSuffix)?.[0]!==tag)return init;
  try {
    const raw=typeof input==='string'?input:input instanceof URL?input.toString():input.url;
    const url=new URL(raw,origin);
    const path=url.origin===new URL(supabase).origin?url.pathname:
      url.origin===new URL(origin).origin&&url.pathname.startsWith('/supabase/')?url.pathname.slice('/supabase'.length):'';
    if(!/^\/(?:rest|auth|storage|functions|graphql)\/v1(?:\/|$)/.test(path))return init;
    const headers=new Headers(init?.headers??(typeof Request!=='undefined'&&input instanceof Request?input.headers:undefined));
    const previous=headers.get('X-Client-Info');
    if(!previous)return init;
    const next=previous.replace(connectSuffix,'')+tag;
    if(next===previous)return init;
    headers.set('X-Client-Info',next);
    return {...init,headers};
  } catch {
    // Telemetry must not be a prerequisite for the existing request.
    return init;
  }
}

export function tagWebSdkRequest(input:RequestInfo|URL,init:RequestInit|undefined,supabase:string):RequestInit|undefined {
  if(typeof window==='undefined')return init;
  return tagSdkRequest(input,init,(window as Window & {readonly __CONNECT_CLIENT_INFO__?:string}).__CONNECT_CLIENT_INFO__,supabase,window.location.origin);
}

export function androidAccountClientInfo(tag:unknown):string|null {
  if(typeof tag!=='string')return null;
  const trimmed=tag.trim();
  return (' '+trimmed).match(connectSuffix)?.[0]===' '+trimmed?trimmed:null;
}
