const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const ts=require('typescript');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');

function loadHelper(){
 const source=read('web/lib/connect-client-info.ts');
 const exports={};
 new Function('exports',ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText)(exports);
 return exports;
}
const OTA='01234567-89ab-cdef-0123-456789abcdef';
const CLIENT_INFO=' connect-android/3.0.9 ota/'+OTA;
const SUPABASE='https://project.supabase.co';
const CONNECT='https://connect.example';

test('installed APK version and running Expo update produce only allowlisted ASCII',()=>{
 const {formatAndroidClientInfo}=loadHelper();
 assert.equal(formatAndroidClientInfo('3.0.9',OTA,false,false),CLIENT_INFO);
 assert.equal(formatAndroidClientInfo('3.0.9',OTA,true,false),' connect-android/3.0.9 ota/embedded');
 assert.equal(formatAndroidClientInfo('3.0.9',OTA,true,true),' connect-android/3.0.9 ota/dev');
 assert.equal(formatAndroidClientInfo('bad\r\nAuthorization',null,false,false),' connect-android/unknown ota/unknown');
 assert.equal(formatAndroidClientInfo('3.0.9','</script>',false,false),' connect-android/3.0.9 ota/unknown');
});

test('Supabase SDK routes keep headers; adding a tag is idempotent and preserves input and options',()=>{
 const {tagSdkRequest}=loadHelper();
 const input=new Request(SUPABASE+'/rest/v1/messages',{method:'POST',headers:{'X-Client-Info':'supabase-js-web/2.57.0',Authorization:'Bearer fixture'},body:'fixture'});
 const signal=new AbortController().signal;
 const opts={cache:'no-store',signal};
 const tagged=tagSdkRequest(input,opts,CLIENT_INFO,SUPABASE,CONNECT);
 assert.equal(tagged.headers.get('x-client-info'),'supabase-js-web/2.57.0'+CLIENT_INFO);
 assert.equal(tagged.headers.get('authorization'),'Bearer fixture');
 assert.equal(input.headers.get('x-client-info'),'supabase-js-web/2.57.0');
 assert.equal(tagged.signal,signal);
 assert.equal(tagged.cache,'no-store');
 assert.equal(tagSdkRequest(input,tagged,CLIENT_INFO,SUPABASE,CONNECT),tagged);
 const rest=tagSdkRequest('/supabase/rest/v1/profiles',{headers:[['x-client-info','supabase-js-react-native/2.57.0 connect-android/3.0.8 ota/embedded']]},CLIENT_INFO,SUPABASE,CONNECT);
 assert.equal(rest.headers.get('x-client-info'),'supabase-js-react-native/2.57.0'+CLIENT_INFO);
});

test('ordinary web requests, unknown boot data or absent SDK headers are not modified',()=>{
 const {tagSdkRequest}=loadHelper();
 const opts={headers:{'X-Client-Info':'supabase-js-web/2.57.0'}};
 for(const target of ['/api/push/read','https://foreign.example/supabase/rest/v1/messages','https://project.supabase.co.foreign.example/rest/v1/messages'])
  assert.equal(tagSdkRequest(target,opts,CLIENT_INFO,SUPABASE,CONNECT),opts);
 assert.equal(tagSdkRequest('/supabase/rest/v1/messages',opts,'script\r\n',SUPABASE,CONNECT),opts);
 assert.equal(tagSdkRequest('/supabase/rest/v1/messages',undefined,CLIENT_INFO,SUPABASE,CONNECT),undefined);
});

test('existing native APK and running update provide read-only boot data; both SDK transports stay behind logout fences',()=>{
 const native=read('src/androidClientInfo.ts'),app=read('src/App.tsx'),backend=read('src/backend.ts'),runtime=read('web/hybrid/runtime.ts');
 assert.match(native,/readInstalledAppIdentity\(NativeModules\.ConnectIncomingCallModule\)/);
 assert.match(native,/Updates\.updateId,Updates\.isEmbeddedLaunch,__DEV__/);
 assert.doesNotMatch(native,/Updates\.useUpdates|expoConfig|sessionId|deviceId/);
 assert.match(app,/Object\.defineProperty\(window,'__CONNECT_CLIENT_INFO__',\{value:/);
 assert.match(app,/source=useMemo\(\(\)=>initial===undefined\|\|clientInfo===null\?null:/);
 assert.match(app,/injectedJavaScriptBeforeContentLoaded=\{injected\}/);
 assert.match(backend,/if\(sessionBlocked\)[\s\S]*tagSdkRequest\(requested,init,androidClientInfoNow\(\)/);
 assert.doesNotMatch(backend,/await androidClientInfo/);
 assert.match(runtime,/window\.fetch=fencedSessionFetch\(window\.fetch\.bind\(window\)/);
 for(const file of ['web/app/page.tsx','web/hybrid/runtime.ts','web/components/ConnectCallBridge.tsx','web/components/ConnectCallsHub.tsx','web/components/InvitationCodes.tsx'])
  assert.match(read(file),/tagWebSdkRequest\(input,init,(?:prefix|url|supabaseUrl)\)/,file);
});

test('existing auth verification label is only the exact Android release tag',()=>{
 const {androidAccountClientInfo}=loadHelper();
 assert.equal(androidAccountClientInfo(' connect-android/3.0.10 ota/embedded'),'connect-android/3.0.10 ota/embedded');
 assert.equal(androidAccountClientInfo(' connect-android/unknown ota/unknown'),'connect-android/unknown ota/unknown');
 for(const value of [undefined,'connect-pwa/3.0.0 build/abcdef0','sdk connect-android/3.0.10 ota/embedded','connect-android/3.0.10 ota/evil','connect-android/3.0.10 ota/embedded\nAuthorization'])assert.equal(androidAccountClientInfo(value),null);
 const source=read('web/app/page.tsx');assert.match(source,/X-Connect-Client-Info/);assert.match(source,/settingsPage==='devices' && <DeviceSettings key=\{user.id\}/);
 const ui=read('web/components/DeviceSettings.tsx');assert.doesNotMatch(ui,/setInterval\(/);assert.match(ui,/method:'DELETE'/);assert.match(ui,/device\?\.current/);assert.match(ui,/request\?\.abort\(\)/);
});
