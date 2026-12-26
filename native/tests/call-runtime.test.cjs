const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const read=n=>fs.readFileSync(require.resolve('../plugins/telecom/'+n+'.kt'),'utf8');
test('Application owns restoration before React initialization',()=>{
 const plugin=fs.readFileSync(require.resolve('../plugins/withConnectTelecom'),'utf8');
 assert.match(plugin,/ConnectCallScreen.install\(this\)/);
 const screen=read('ConnectCallScreen');assert.doesNotMatch(screen,/import .*React|import .*WebView|hasActiveReactInstance|currentActivity/);assert.match(screen,/ACTION_USER_PRESENT/);assert.match(screen,/onActivityResumed/);
 assert.doesNotMatch(screen,/\.incoming\(|sounds\.|startForegroundService/);
});
test('Telecom remains the normal focus owner and can resume native capture',()=>{
 assert.doesNotMatch(read('ConnectCallAudio'),/requestAudioFocus|abandonAudioFocus|manager.mode\s*=/);
 const telecom=read('ConnectCallConnectionService');assert.match(telecom,/onConnectionServiceFocusGained/);assert.match(telecom,/onConnectionServiceFocusLost/);assert.match(telecom,/connectionServiceFocusReleased/);
 const service=read('ConnectCallService');assert.match(service,/peer\?\.setAudioRecording\(available\)/);assert.match(service,/peer\?\.setAudioPlayout\(available\)/);assert.match(service,/ConnectCallConnectionService.answered\(machine.id\)/);
});
test('notification always retains stable native answer, decline and open actions',()=>{
 const service=read('ConnectCallService');assert.match(service,/CallStyle.forIncomingCall/);assert.match(service,/pending\(this, "decline", machine.id\)/);assert.match(service,/pending\(this, "answer", machine.id\)/);assert.match(service,/setContentIntent\(open\)/);assert.match(service,/setFullScreenIntent\(open,\s*true\)/);
 assert.match(read('ConnectCallScreen'),/setData\(Uri.parse\("connect:\/\/native-call\/\$id"\)\)/);
 assert.match(read('ConnectIncomingCallActivity'),/onWindowFocusChanged/);assert.match(read('ConnectIncomingCallActivity'),/STALE_INTENT/);
});
test('callback exceptions are staged and diagnostics never copy exception messages',()=>{
 const service=read('ConnectCallService');assert.doesNotMatch(service,/Не удалось открыть аудиоустройство/);assert.match(service,/failedOperation\(error,"native-callback","CALLBACK"\)/);
 const diag=read('ConnectCallDiagnostics');const exception=diag.slice(diag.indexOf('fun exception'),diag.indexOf('fun export'));
 assert.doesNotMatch(exception,/\.message|\.toString\(\)/);assert.match(exception,/javaClass.simpleName/);
 assert.match(service,/guardOwner=incoming&&result !in listOf/);
});
test('bootstrap cannot consume the incoming notification entry or its first full-screen alert',()=>{
 const service=read('ConnectCallService');assert.match(service,/BOOTSTRAP_NOTIFICATION = 0x434f4f/);assert.match(service,/NOTIFICATION = 0x434f4e/);
 assert.match(service,/startForeground\(BOOTSTRAP_NOTIFICATION,notice/);assert.match(service,/startForeground\(NOTIFICATION,notification\(ringing\)/);
 assert.match(service,/incomingAlerts.canPresent\(machine.id\)/);assert.match(service,/FOREGROUND_SERVICE_IMMEDIATE/);
 assert.match(read('ConnectCallConnectionService'),/onShowIncomingCallUi\(\).*ConnectCallService.showIncomingUi\(id\)/);
 const focus=service.slice(service.indexOf('private fun applyFocus'),service.indexOf('private fun applyAudioState'));
 assert.doesNotMatch(focus,/stopSignals|stopIncoming/);assert.match(focus,/RINGING_FOCUS_INDEPENDENT/);
});
test('Android 15 call PendingIntent opts in only for explicit immutable native Activity',()=>{
 const screen=read('ConnectCallScreen');assert.match(screen,/Build.VERSION.SDK_INT>=35/);assert.match(screen,/setPendingIntentCreatorBackgroundActivityStartMode/);assert.match(screen,/FLAG_IMMUTABLE/);
 assert.match(screen,/ConnectIncomingCallActivity::class.java/);assert.doesNotMatch(screen,/getBroadcast|getService|\.send\(/);
});
test('MediaPlayer cannot silently replace custom URI with a system tone and reports fallback',()=>{
 const audio=read('ConnectCallAudio');assert.match(audio,/MediaPlayer\(\)/);assert.match(audio,/prepareAsync\(\)/);assert.doesNotMatch(audio,/RingtoneManager.getRingtone/);
 assert.match(audio,/URI_ACCESS_DENIED/);assert.match(audio,/FALLBACK_REQUESTED/);assert.match(audio,/ringWarning/);assert.match(audio,/generation!=token/);
 assert.match(audio,/VibrationAttributes.USAGE_RINGTONE/);assert.match(audio,/Build.VERSION.SDK_INT<=30\)systemSetting\("vibrate_when_ringing"\)/);
 assert.match(read('ConnectIncomingAlerts'),/CONNECT_VIBRATION_OFF/);assert.match(read('ConnectIncomingAlerts'),/SYSTEM_RING_VIBRATION_OFF/);
});

test('native callee termination never uses an unverified legacy finish',()=>{
 const service=read('ConnectCallService');
 const recover=service.slice(service.indexOf('private fun recover('),service.indexOf('private fun valid('));
 assert.match(recover,/user==item\.optString\("caller_id"\)/);
 assert.doesNotMatch(recover,/item\.optString\("callee_id"\)/);
 assert.match(service,/val acceptingWitness = machine\.answerFingerprint\(\)/);
 assert.match(service,/finishServer\(id,"hangup",acceptingOwner,expectedAnswerHash=acceptingWitness,guardOwner=true\)/);
 assert.match(service,/guardOwner=incoming&&result !in listOf\(ConnectCallState\.Phase\.DECLINED/);
 assert.match(service,/response\.optString\("status"\) in listOf\("ended","declined","missed","busy","failed"\)/);
});

test('legacy tablet audio is selected before Telecom request, not after a denial',()=>{
 const s=read('ConnectCallService'), policy=read('ConnectLegacyCallPolicy'), conn=read('ConnectCallConnectionService');
 assert.match(policy,/sdk in 29\.\.33 && !telephony && !telecom && !connectionService/);
 assert.match(s,/android\.software\.connectionservice/);assert.match(s,/android\.software\.telecom/);
 assert.match(s,/FEATURE_TELEPHONY/);assert.match(s,/appAudio=legacyAppAudio\(\)/);
 const dispatch=s.slice(s.indexOf('private fun telecom(isIncoming'),s.indexOf('private fun applyFocus'));
 assert.ok(dispatch.indexOf('if(appAudio)')<dispatch.indexOf('manager.addNewIncomingCall'));
 const denial=dispatch.slice(dispatch.indexOf('catch (error: SecurityException)'));
 assert.doesNotMatch(denial,/beginAppAudio|appAudio=true/);
 assert.match(conn,/!ConnectCallService.acceptsTelecomConnection\(id\)/);
 assert.match(s,/if \(s != null && s.machine.id == id && !s.appAudio\) s.end/);
});
test('app audio requests focus only for user dial or accept and releases its own request',()=>{
 const s=read('ConnectCallService'),a=read('ConnectAppCallAudio');
 const incoming=s.slice(s.indexOf('private fun receive('),s.indexOf('private fun dial('));
 assert.doesNotMatch(incoming,/beginAppAudio\(|startAppAudio\(|microphoneForeground\(/);
 assert.match(incoming,/if\(appAudio\)presentIncoming\(id,"APP_AUDIO"\)/);
 for(const [start,stop] of [['private fun dial(','private fun accept('],['private fun accept(','private fun gathered(']]){
   const f=s.slice(s.indexOf(start),s.indexOf(stop));
   assert.ok(f.indexOf('microphoneForeground()')<f.indexOf('beginAppAudio()'));
 }
 assert.match(a,/setAcceptsDelayedFocusGain\(false\)/);assert.match(a,/AUDIOFOCUS_REQUEST_GRANTED/);
 assert.match(a,/if\(!idle\(\)\)return false/);assert.match(a,/audio\.abandonAudioFocusRequest\(old\)/);
 assert.match(s,/"APP_AUDIO_FOCUS" to \{releaseAppAudio\(\)\}/);
 assert.match(s,/incoming && finishWitness==null && result==ConnectCallState.Phase.FAILED/);
});
