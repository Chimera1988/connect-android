import 'react-native-url-polyfill/auto';
import {NativeModules} from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { createClient } from '@supabase/supabase-js';
import {androidClientInfoNow} from './androidClientInfo';
import {tagSdkRequest} from '../web/lib/connect-client-info';

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL || 'https://tpwkmoxxzjfdsqsomhhr.supabase.co';
export const PUBLIC_KEY = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_tAg8rPwuBNcA2iPF7voc2Q_vsKUpyZa';
const CONNECT_URL = (process.env.EXPO_PUBLIC_CONNECT_URL || 'https://connect-chat.duckdns.org').replace(/\/$/, '');

/** All browser session data stays on the device, inside Android encrypted storage. */
const nativeAuth=NativeModules.ConnectCallCoordinator;
const SESSION_LOCK='connect-native-session-locked-v1';
const AUTH_KEY='sb-'+new URL(SUPABASE_URL).hostname.split('.')[0]+'-auth-token';
let sessionBlocked=false;
export function isNativeSessionLocked(){return sessionBlocked;}
/** Fence native requests immediately, before any asynchronous FCM/network cleanup. */
export async function lockNativeSession(cleanup?:()=>Promise<unknown>){
  sessionBlocked=true;
  await SecureStore.setItemAsync(SESSION_LOCK,'1');
  try{await cleanup?.();}finally{await sessionStore.removeItem(AUTH_KEY);}
}
export async function unlockNativeSession(){
  await SecureStore.deleteItemAsync(SESSION_LOCK);
  sessionBlocked=false;
}
const sessionStore = {
  async getItem(key:string){
    if(await SecureStore.getItemAsync(SESSION_LOCK)==='1'){sessionBlocked=true;return null;}
    if(nativeAuth){try{const value=await nativeAuth.getAuth(key);if(value!==null)return value;}catch{/* Migrate the existing encrypted Expo session if necessary. */}}
    const old=await SecureStore.getItemAsync(key);
    if(old!==null&&nativeAuth)await nativeAuth.setAuth(key,old);
    return old;
  },
  async setItem(key:string,value:string){if(sessionBlocked)throw Error('SESSION_LOCKED');if(nativeAuth)await nativeAuth.setAuth(key,value);else await SecureStore.setItemAsync(key,value);},
  async removeItem(key:string){if(nativeAuth)await nativeAuth.removeAuth(key);await SecureStore.deleteItemAsync(key);},
};

/** Keep the same REST proxy used by the working Connect PWA for restricted networks.
 * Realtime still requires native WebSocket routing; a polling fallback is used for now.
 */
function connectFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  if(sessionBlocked)return Promise.reject(Error('SESSION_LOCKED'));
  const requested = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
  const rewritten = SUPABASE_URL && requested.startsWith(SUPABASE_URL + '/')
    ? CONNECT_URL + '/supabase/' + requested.slice(SUPABASE_URL.length + 1) : requested;
  if(rewritten===requested)return fetch(rewritten,init);
  return fetch(rewritten,tagSdkRequest(requested,init,androidClientInfoNow(),SUPABASE_URL,CONNECT_URL));
}

export const configured = Boolean(SUPABASE_URL && PUBLIC_KEY);
export const db = createClient(SUPABASE_URL || 'https://placeholder.supabase.co', PUBLIC_KEY || 'not-configured', {
  auth: {
    storage: sessionStore,
    persistSession: true,
    autoRefreshToken: false,
    detectSessionInUrl: false,
  },
  global: { fetch: connectFetch },
});

/** Signed storage URLs are passed to native Image, bypassing global.fetch. Proxy these as well. */
export function mediaUrl(url: string) {
  return SUPABASE_URL && url.startsWith(SUPABASE_URL + '/')
    ? CONNECT_URL + '/supabase/' + url.slice(SUPABASE_URL.length + 1) : url;
}

export type Profile = {
  id: string; display_name: string; bio: string | null;
  avatar_path: string | null; is_blocked: boolean;
  online_until?: string | null; last_seen_at?: string | null;
};
export type Conversation = { id: string; user_a: string; user_b: string; created_at: string };
export type Message = {
  id: string; conversation_id: string; sender_id: string;
  body: string; created_at: string; deleted_at: string | null;
  edited_at: string | null; reply_to: string | null;
  attachment_path: string | null; attachment_name: string | null;
  attachment_type: string | null; attachment_size: number | null;
  attachment_kind: string | null;
};
export type Call = {
  id: string; conversation_id: string; caller_id: string; callee_id: string;
  status: string; created_at: string; answered_at: string | null; ended_at: string | null;
};

export const MESSAGE_COLUMNS = 'id,conversation_id,sender_id,body,created_at,deleted_at,edited_at,reply_to,attachment_path,attachment_name,attachment_type,attachment_size,attachment_kind';
