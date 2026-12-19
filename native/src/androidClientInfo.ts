import {NativeModules} from 'react-native';
import * as Updates from 'expo-updates';
import {readInstalledAppIdentity} from './installedAppIdentity';
import {formatAndroidClientInfo} from '../web/lib/connect-client-info';

// Identity is local package metadata from the existing APK module, not an OTA manifest.
// Bound the optional diagnostic lookup so an unavailable APK bridge cannot stall startup.
const makeInfo=(version:unknown)=>formatAndroidClientInfo(version,Updates.updateId,Updates.isEmbeddedLaunch,__DEV__);
let currentInfo=makeInfo(null);
export const androidClientInfoNow=()=>currentInfo;
export const androidClientInfo=new Promise<unknown>(resolve=>{
  const timeout=setTimeout(()=>resolve(null),500);
  void readInstalledAppIdentity(NativeModules.ConnectIncomingCallModule).then(
    identity=>{clearTimeout(timeout);resolve(identity.version);},
    ()=>{clearTimeout(timeout);resolve(null);},
  );
}).then(version=>(currentInfo=makeInfo(version)));
