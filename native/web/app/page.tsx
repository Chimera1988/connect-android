'use client';
// CONNECT_PWA_UNIFIED_CHAT_MEDIA_V1_20261112
// CONNECT_PWA_CHAT_ACTIVITY_STATUS_V1_20261115
// CONNECT_PWA_COMPACT_AUDIO_NO_TRANSCRIPTION_20261112
// CONNECT_PWA_VOICE_VIDEO_GEOMETRY_FIX4_20261112
// CONNECT_PWA_MEDIA_UX_FIX_V3_20261112

import {createSignedMediaCache, isCachedMediaUrl, cacheMediaUrl} from '../lib/media-cache';
import RecordingBar from '../components/ConnectRecordingBar';
import CacheSettings from '../components/ConnectCacheSettings';
import {warmOwnProfileLibraries,warmPeerProfileLibraries} from '../lib/profile-media-index';
import {readNativeCatalog,writeNativeCatalog} from '../lib/native-catalog';
import {chatSyncDeadline} from '../lib/chat-sync-deadline';
import {createConversationStateSync,projectConversationActivity,type ConversationStateRow} from '../lib/conversation-state-sync';
import {seedInboxHistory,releaseHistoryMemory,chatNetworkDue,chatNetworkVerified} from '../lib/chat-history-cache';
import {resolveCachedStorageFile} from '../lib/media-cache';
import {createAvatarDirectoryCache} from '../lib/avatar-directory-cache'; // CONNECT_ANDROID_AVATAR_EGRESS_GUARD_V1
import { settingsMenuSegmentClasses } from '../lib/settings-menu-groups';
import ConnectAdminUsage from '../components/ConnectAdminUsage';
import {mediaIdentity, mediaCacheOwner, mediaCacheEpoch, resolveCachedMedia, installMediaCache, clearCachedMedia, linkMessageMedia, purgeDeletedMedia, storeGeneratedChatPoster} from '../lib/media-cache';
import {readChatWave, prewarmChatWave, getHotChatPoster, rememberChatPoster, forgetUserChatPresentation, isNativeMediaRuntime} from '../lib/chat-media-presentation';
import { prefetchCachedMedia, prefetchChatAudio, prefetchStickerWebp } from '../lib/media-cache'; // CONNECT_PWA_CHAT_SPEED_STICKER_VOICE_V1_20261115
import { readChatHistory, prewarmChatHistory, readOlderChatHistory, readNewerChatHistory, writeChatHistory, wipeChatHistory, dropCachedMessage, dropCachedMessageById, wipeUserHistory } from '../lib/chat-history-cache';
import {compareChatMessages,chatTimeKey} from '../lib/chat-order';
import {messageDayDivider} from '../lib/message-day-divider';
import {playNextAndroidVoice,registerAndroidVoice} from '../lib/android-voice-autoplay';
import { makePhotoPreview, photoPreviewPath, supportsPhotoPreview } from '../lib/chat-thumbnails';
import { connectOptimizeMedia } from '../lib/connect-media-optimizer'; // CONNECT_PWA_SAFE_MEDIA_OPTIMIZATION_V1_20261115
import { prepareStickerFile } from '../lib/sticker-webp'; // CONNECT_PWA_STICKER_WEBP_EDITOR_20261115
import { convertStickerWebpOnServer } from '../lib/sticker-webp-transport'; // CONNECT_PWA_STICKER_BINARY_TRANSPORT_FIX4_20261115
import { composerActivity, visiblePeerActivity, activityTtl, nativeVideoActivity } from '../lib/chat-activity'; // CONNECT_PWA_CHAT_ACTIVITY_STATUS_V1_20261115
import ConnectNotificationSettings from '../components/ConnectNotificationSettings';
import ConnectOtaSettings from '../components/ConnectOtaSettings';
import ConnectPushGuardian from '../components/ConnectPushGuardian'; // CONNECT_PWA_PUSH_GUARDIAN_20261114
import ConnectHiddenMembers from '../components/ConnectHiddenMembers';
import ConnectSplashScreen from '../components/ConnectSplashScreen';
import ConnectProfileMedia, { type ProfileMediaKind } from '../components/ConnectProfileMedia';
import ConnectGalleryViewer from '../components/ConnectGalleryViewer';
import ConnectInterfaceIcon from '../components/ConnectInterfaceIcon';
import {enablePwaDockDrag} from '../lib/pwa-dock-drag';
import {MESSAGE_REACTIONS,type ReactionEmoji} from '../lib/message-reactions';
import {useMessageReactions} from '../lib/use-message-reactions';
import { ConnectMusicStatus } from '../components/ConnectMusicSystem';
import { STICKER_PACKS, stickerFromBody, stickerBody, stickerUrl, type StickerPackId } from '../lib/stickers';
import { loadWallpaper, saveWallpaper, clearWallpaper } from '../lib/wallpaper';

import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {tagWebSdkRequest,androidAccountClientInfo} from '../lib/connect-client-info';
import DeviceSettings from '../components/DeviceSettings';
import { createClient, type User } from '@supabase/supabase-js';
import * as tus from 'tus-js-client';
import type { FormEvent, TouchEvent, KeyboardEvent as ReactKeyboardEvent, CSSProperties } from 'react';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || '';
// On the alternate DuckDNS domain, send Supabase HTTP traffic through Vercel.
// Keep the original Supabase URL for Realtime WebSockets and the primary domain.
const useSupabaseProxy = typeof window !== 'undefined' && window.location.hostname === 'connect-chat.duckdns.org';
const supabaseFetch: typeof fetch = (input, init) => {
  const original = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
  const proxied = useSupabaseProxy && original.startsWith(supabaseUrl + '/')
    ? window.location.origin + '/supabase/' + original.slice(supabaseUrl.length + 1)
    : original;
  // Preserve headers, method and body when the SDK passes a Request object.
  return fetch(input instanceof Request ? new Request(proxied, input) : proxied, tagWebSdkRequest(input,init,supabaseUrl));
};
// Signed media URLs are used directly by <img>, <audio>, <video> and fetch().
// The SDK custom fetch cannot intercept those browser requests, so route them
// through the same-origin Vercel proxy on the DuckDNS domain as well.
function mediaUrl(url:string):string{return cacheMediaUrl(url);}

const CONNECT_LOCAL_LOGOUT_FLAG='connect-local-logout-v1';
function locallyLoggedOut():boolean {try{return localStorage.getItem(CONNECT_LOCAL_LOGOUT_FLAG)==='1';}catch{return false;}}
function clearStoredConnectAuth():void {
  try {
    if(!supabaseUrl)return;
    const host=new URL(supabaseUrl).hostname;
    if(!host.endsWith('.supabase.co'))return;
    const ref=host.slice(0,-'.supabase.co'.length);
    if(!/^[a-z0-9-]{4,64}$/.test(ref))return;
    localStorage.removeItem(`sb-${ref}-auth-token`);
  }catch{/* Storage restrictions must never prevent the screen from locking. */}
}

const supabase = supabaseUrl && supabaseKey
  ? createClient(supabaseUrl, supabaseKey, {
      auth: { detectSessionInUrl: true, persistSession: true, autoRefreshToken: true },
      global: { fetch: supabaseFetch },
    })
  : null;

// Signatures share the same account/session lease as durable media bytes.
const signedMediaLinks=createSignedMediaCache({
  lease:viewer=>viewer===mediaCacheOwner()?mediaCacheEpoch():null,
  cached:async(viewer,bucket,path)=>{
    const identity='/storage/v1/object/sign/'+bucket+'/'+path;
    const local=await resolveCachedMedia(identity,viewer);
    return isCachedMediaUrl(local)?local:null;
  },
  sign:async(_viewer,bucket,path)=>{
    if(!supabase)return;
    const {data,error}=await supabase.storage.from(bucket).createSignedUrl(path,3600);
    return !error&&data?.signedUrl?mediaUrl(data.signedUrl):undefined;
  },
});
function resolveAttachmentMedia(path:string,viewer:string){return signedMediaLinks.resolve(viewer,'connect-attachments',path);}
async function refreshMediaUrl(source:string,force=false):Promise<string|undefined>{
  const identity=mediaIdentity(source),viewer=mediaCacheOwner();
  if(!supabase||!identity||!viewer)return;
  const slash=identity.indexOf('/'),bucket=identity.slice(0,slash);
  if(slash<1||!['connect-avatars','connect-attachments','connect-stickers','connect-profile-media'].includes(bucket))return;
  return signedMediaLinks.resolve(viewer,bucket,identity.slice(slash+1),force);
}

type AlbumItem = {path:string;name:string;kind:'image'|'video'};
const ALBUM_PREFIX = '[[connect-album:';
function parseAlbum(body:string):AlbumItem[] {
  const text=forwardedMessage(body).text;
  if(!text.startsWith(ALBUM_PREFIX)||!text.endsWith(']]'))return [];
  try {const v:unknown=JSON.parse(text.slice(ALBUM_PREFIX.length,-2));
    return Array.isArray(v)&&v.length>0&&v.length<=20&&v.every(x=>x&&typeof x.path==='string'&&typeof x.name==='string'&&(x.kind==='image'||x.kind==='video'))?v as AlbumItem[]:[];
  }catch{return []}
}
const MESSAGE_COLUMNS = 'id,conversation_id,sender_id,body,created_at,edited_at,deleted_at,reply_to,attachment_path,attachment_name,attachment_type,attachment_size,attachment_kind';
// CONNECT_PWA_WEBP_HISTORY_THUMBS_AUDIO_HOLD_V1

type Tab = 'chats' | 'contacts' | 'settings';
type SettingsPage = 'devices' | 'home' | 'appearance' | 'notifications' | 'stickers' | 'members' | 'usage' | 'data' | 'privacy' | 'about';
type VisualScene = 'waves' | 'aurora' | 'moon' | 'sunset' | 'lagoon' | 'nebula' | 'minimal';
const VISUAL_SCENES: ReadonlyArray<{ id: VisualScene; title: string; description: string }> = [
  { id: 'waves', title: 'Волны', description: 'Текущая тема' },
  { id: 'aurora', title: 'Сияние', description: 'Мягкие переливы' },
  { id: 'moon', title: 'Лунный свет', description: 'Холодные линии' },
  { id: 'sunset', title: 'Закат', description: 'Тёплые волны' },
  { id: 'lagoon', title: 'Лагуна', description: 'Бирюзовые потоки' },
  { id: 'nebula', title: 'Туманность', description: 'Фиолетовый свет' },
  { id: 'minimal', title: 'Минимализм', description: 'Без волн и свечения' },
];
type CustomPack = {id:string;name:string;emoji:string;owner_id:string;is_public:boolean;created_at:string};
type CustomSticker = {id:string;pack_id:string;name:string;storage_path:string;position:number};
const IOS_FAVORITE_PACK = 'Избранное из чатов · Connect';
type Profile = { id: string; display_name: string; is_blocked: boolean; bio: string; avatar_path: string | null; last_seen_at: string | null; online_until: string | null };
type Conversation = { id: string; user_a: string; user_b: string; created_at: string };
type Message = {
  id: string; conversation_id: string; sender_id: string; body: string; created_at: string;
  edited_at: string | null; deleted_at: string | null; reply_to: string | null;
  attachment_path: string | null; attachment_name: string | null; attachment_type: string | null;
  attachment_size: number | null; attachment_kind: 'image' | 'video' | 'audio' | 'file' | null;
};
function isPlayableAudioFile(m: Message): boolean {
  if (m.attachment_kind !== 'file') return false;
  return (m.attachment_type || '').toLowerCase().startsWith('audio/') ||
    /\.(?:mp3|m4a|aac|wav|ogg|oga|opus|flac|aif|aiff)$/i.test(m.attachment_name || '');
}

type ChatReadingEntry = { chatId: string; readAt: string; firstUnreadId: string | null; anchorId: string | null };
type Gesture = { id: string; x: number; y: number; dx: number; dy: number; timer: number | null; opened: boolean };
type IconName = 'devices' | 'chats' | 'contacts' | 'settings' | 'smile' | 'back' | 'search' | 'write' | 'send' | 'reply' |
  'edit' | 'copy' | 'trash' | 'close' | 'check' | 'moon' | 'sun' | 'logout' | 'shield' | 'info' | 'chevron' | 'arrow' | 'message' | 'camera' | 'user' | 'plus' | 'mic' | 'stop' | 'file' | 'play' | 'dots' | 'forward' | 'bell' | 'database' | 'archive';

const SETTINGS_ICON_OVERRIDES: Partial<Record<SettingsPage, IconName>> = {
  stickers: 'smile',
  usage: 'database',
  notifications: 'bell',
  data: 'archive',
};

function Icon({ name, size = 22, stroke = 1.9 }: { name: IconName; size?: number; stroke?: number }) {
  if (name === 'back' || name === 'close') return <ConnectInterfaceIcon name={name} size={size}/>;
  const common = { fill: 'none', stroke: 'currentColor', strokeWidth: stroke, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  const paths: Record<Exclude<IconName,'back'|'close'>, React.ReactNode> = {
    chats: <><path d="M4.6 9.8c-1.7 1.5-2.3 3.9-1.5 6.1.3.8.7 1.4 1.2 2l-1 2.6 3.1-.9c1.1.5 2.2.6 3.3.5"/><path d="M12.7 3.3c4.2 0 7.6 3.3 7.6 7.4 0 1.5-.4 2.9-1.1 4.1l.9 3.5-3.5-1.1c-1.2.7-2.6 1.1-4 1.1-4.2 0-7.6-3.3-7.6-7.6s3.4-7.4 7.7-7.4Z"/></>,
    contacts: <><circle cx="7.7" cy="8.2" r="2.3"/><circle cx="16.2" cy="7.9" r="2.55"/><path d="M3.1 18.7v-.6c0-2.7 2.1-4.6 4.6-4.6 1.1 0 2.1.3 2.9.9"/><path d="M11.3 19.3v-.7c0-2.8 2.2-4.7 4.9-4.7s4.9 1.9 4.9 4.7v.7h-9.8Z"/></>,
    settings: <><path d="M10.4 2.4h3.2l.65 2.2c.64.2 1.25.46 1.8.78l2.1-.97 2.25 2.25-.98 2.08c.32.56.58 1.16.77 1.8l2.21.66v3.2l-2.21.65c-.19.65-.45 1.25-.77 1.81l.98 2.08-2.25 2.25-2.1-.97c-.55.32-1.16.58-1.8.77l-.65 2.21h-3.2l-.65-2.21c-.64-.19-1.25-.45-1.81-.77l-2.08.97-2.25-2.25.97-2.08c-.32-.56-.58-1.16-.77-1.81l-2.21-.65v-3.2l2.21-.66c.19-.64.45-1.24.77-1.8l-.97-2.08 2.25-2.25 2.08.97c.56-.32 1.17-.58 1.81-.78z"/><circle cx="12" cy="12.8" r="2.9"/></>,
    search: <><circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.3 15.3 5 5"/></>,
    write: <><path d="M11 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6"/><path d="m12 12 8-8a2.1 2.1 0 0 0-3-3l-8 8-.8 3.8z"/></>,
    send: <><path d="m3.2 3.7 17.5 8.3-17.5 8.3 2.6-8.3z"/><path d="M5.8 12H20"/></>,
    reply: <><path d="M9.5 9 4 14l5.5 5"/><path d="M4 14h9c5 0 7 2 7 6"/></>,
    edit: <><path d="M11 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6"/><path d="m12 12 8-8a2.1 2.1 0 0 0-3-3l-8 8-.8 3.8z"/></>,
    copy: <><rect x="8" y="8" width="12" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h3"/></>,
    trash: <><path d="M4 7h16M9 7V4h6v3M6.5 7l.8 13h9.4l.8-13"/><path d="M10 11v6m4-6v6"/></>,
    check: <path d="m4 12 5.5 5.5L20 6"/>,
    moon: <path d="M20.4 15.8A8.7 8.7 0 0 1 8.2 3.6 8.7 8.7 0 1 0 20.4 15.8Z"/>,
    sun: <><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M19 5l-1.5 1.5m-11 11L5 19"/></>,
    logout: <><path d="M10 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5"/><path d="M13 8l4 4-4 4m4-4H9"/></>,
    shield: <><path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z"/><path d="m9 11 2 2 4-4"/></>,
    devices: <><rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/></>,
    info: <><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7h.01"/></>,
    bell: <><path d="M18 9a6 6 0 0 0-12 0c0 5-1.6 6.6-2.5 8h17C19.6 15.6 18 14 18 9Z"/><path d="M10 20a2 2 0 0 0 4 0"/></>,
    database: <><ellipse cx="12" cy="5.6" rx="8" ry="3.1"/><path d="M4 5.6v12.8c0 1.7 3.6 3.1 8 3.1s8-1.4 8-3.1V5.6M4 12c0 1.7 3.6 3.1 8 3.1s8-1.4 8-3.1"/></>,
    archive: <><rect x="3" y="4" width="18" height="4.5" rx="1"/><path d="M5 8.5v10a1.5 1.5 0 0 0 1.5 1.5h11a1.5 1.5 0 0 0 1.5-1.5v-10M10 12.5h4"/></>,
    chevron: <path d="m9 5 7 7-7 7"/>,
    arrow: <path d="m5 12 14 0m-6-6 6 6-6 6"/>,
    camera: <><path d="M3.6 7h3.1l1.7-2.5h7.2L17.3 7h3.1c.85 0 1.5.65 1.5 1.5v10.4c0 .9-.65 1.6-1.5 1.6H3.6c-.85 0-1.5-.7-1.5-1.6V8.5c0-.85.65-1.5 1.5-1.5Z"/><circle cx="12" cy="13.4" r="3.65"/></>,
    user: <><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></>,
    smile: <><circle cx="12" cy="12" r="9.1"/><circle cx="8.4" cy="9.6" r="1" fill="currentColor" stroke="none"/><circle cx="15.6" cy="9.6" r="1" fill="currentColor" stroke="none"/><path d="M7.8 14.2h8.4c-.7 2.35-2.25 3.8-4.2 3.8s-3.5-1.45-4.2-3.8Z" fill="currentColor" stroke="none"/></>,
    plus: <path d="M12 3.4v17.2M3.4 12h17.2"/>,
    mic: <><rect x="9.2" y="2" width="5.6" height="13.2" rx="2.8"/><path d="M5.3 10.2v1.2a6.7 6.7 0 0 0 13.4 0v-1.2M12 18v4m-3.7 0h7.4"/></>,
    stop: <rect x="5" y="5" width="14" height="14" rx="3"/>,
    file: <><path d="M6 2h8l5 5v15H6zM14 2v5h5"/></>,
    play: <path d="m8 5 11 7-11 7z"/>,
    dots: <><circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/></>,
    forward: <><path d="M13 5l7 7-7 7M20 12H9a5 5 0 0 0-5 5v2"/></>,
    message: <><path d="M20 11.4a7.5 7.5 0 0 1-7.9 7.5 8.2 8.2 0 0 1-3.3-.7L4 20l1.2-4.5A7.6 7.6 0 1 1 20 11.4Z"/><path d="M8 11h8"/></>,
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" {...common}>{paths[name]}</svg>;
}

const avatarColors = ['#2369b1', '#985ab2', '#b56e48', '#327e89', '#6c73b7', '#599467'];
function Avatar({ name, id, size = 'md', url }: { name: string; id?: string; size?: 'sm' | 'md' | 'lg'; url?: string }) {
  let seed = 0; for (const char of id || name) seed += char.charCodeAt(0);
  const color = avatarColors[seed % avatarColors.length];
  return <span className={'person-avatar avatar-' + size} style={{ background: `linear-gradient(140deg,${color},#1b283d)` }} aria-hidden="true">{url ? <img src={url} alt="" loading="lazy"/> : (Array.from(name.trim())[0]?.toLocaleUpperCase('ru-RU') || '?')}</span>;
}
// CONNECT_PWA_ONLINE_BADGES_V1_20261114: reuse the chat header presence lease.
// Offline/native entries render the original Avatar without an extra wrapper.
function PresenceAvatar({ name, id, url, online }: { name:string; id?:string; url?:string; online:boolean }) {
  if (!online) return <Avatar name={name} id={id} url={url}/>;
  return <span className="connect-presence-avatar"><Avatar name={name} id={id} url={url}/><span className="connect-presence-dot" role="img" aria-label="В сети"/></span>;
}

function timeLabel(iso: string) { return new Date(iso).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }); }
function listTimeLabel(iso: string) {
  const date = new Date(iso); const today = new Date();
  if (date.toDateString() === today.toDateString()) return timeLabel(iso);
  const yesterday = new Date(today); yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return 'Вчера';
  return date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
}
function dayKey(iso:string){const d=new Date(iso);return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;}
function dayLabel(iso:string){
  const d=new Date(iso),now=new Date(),yesterday=new Date(now);yesterday.setDate(now.getDate()-1);
  if(dayKey(iso)===dayKey(now.toISOString()))return 'Сегодня';
  if(dayKey(iso)===dayKey(yesterday.toISOString()))return 'Вчера';
  return d.toLocaleDateString('ru-RU',{day:'numeric',month:'long',...(d.getFullYear()!==now.getFullYear()?{year:'numeric' as const}:{})});
}
function formatPresence(p:{last_seen_at:string|null;online_until:string|null}|undefined,now:number){
  if(!p?.last_seen_at)return 'Не был(а) в сети';
  if(p.online_until && new Date(p.online_until).getTime()>now)return 'В сети';
  return 'Был(а) '+dayLabel(p.last_seen_at).toLocaleLowerCase('ru-RU')+' в '+timeLabel(p.last_seen_at);
}
function MessageChecks({delivered,read}:{delivered:boolean;read:boolean}){
  return <span className={'delivery-checks'+(read?' is-read':'')} aria-label={read?'Прочитано':delivered?'Доставлено':'Отправлено'}>
    <svg viewBox="0 0 22 16" width="19" height="15" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="m2 8 4 4 7-8"/>{delivered&&<path d="m8 8 4 4 8-9"/>}</svg>
  </span>;
}
// Forwarding metadata is encoded in the body for compatibility with the current database schema.
const FORWARD_PREFIX = '[[connect-forward:';
function forwardedMessage(body: string): { from: string | null; text: string } {
  if (!body.startsWith(FORWARD_PREFIX)) return { from: null, text: body };
  const end = body.indexOf(']]\n', FORWARD_PREFIX.length);
  if (end < 0) return { from: null, text: body };
  try {
    const from = decodeURIComponent(body.slice(FORWARD_PREFIX.length, end));
    if (!from || from.length > 100) return { from: null, text: body };
    return { from, text: body.slice(end + 3) };
  } catch { return { from: null, text: body }; }
}
function forwardBody(from: string, body: string): string {
  return `${FORWARD_PREFIX}${encodeURIComponent(from.slice(0, 60))}]]\n${forwardedMessage(body).text}`;
}

function messagePreview(m?: Message, selfId?: string) {
  if (!m) return 'Начните переписку';
  return (m.sender_id === selfId ? 'Вы: ' : '') + (m.deleted_at ? 'Нет сообщений' : (isVideoNote(m) ? 'Видеокружок' : parseAlbum(m.body).length ? `Альбом (${parseAlbum(m.body).length})` : (stickerFromBody(forwardedMessage(m.body).text) || (m.attachment_kind==='image' && /^sticker-\d+\.(png|webp|gif|jpe?g)$/i.test(m.attachment_name || ''))) ? 'Стикер' : forwardedMessage(m.body).text || ({image:'Фото',video:'Видео',audio:'Голосовое сообщение',file:'Файл'}[m.attachment_kind || 'file'])).replace(/\s+/g, ' '));
}


function voiceTime(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

let voicePlaybackAttempt=0;
const VoicePlayer = memo(function VoicePlayer({ src, path, byteSize, sentAt, mine, delivered, read, fileName, onSave, voiceNote }: { voiceNote?:boolean; src:string;path:string;byteSize?:number;sentAt:string;mine:boolean;delivered:boolean;read:boolean;fileName?:string;onSave?:()=>void }) {
  const waveOwner=mediaCacheOwner();
  const savedWave=readChatWave(waveOwner,path);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const lastStarted=useRef(0);
  const [playing, setPlaying] = useState(false);
  const [duration, setDuration] = useState(()=>savedWave?.duration||0);
  const [position, setPosition] = useState(0);
  const [bars, setBars] = useState<number[]>(()=>savedWave?.bars||Array(43).fill(0.28));
  const [error, setError] = useState(false);
  const [buffering,setBuffering] = useState(false);
  const [playSrc,setPlaySrc] = useState(src||'');
  const seeking = useRef(false);
  useEffect(()=>{
    let current=true;
    setPlaySrc(src||'');setError(false);
    // Resolve a previously warmed IndexedDB copy before the user presses play.
    // Do not await anything inside the click handler: iOS needs user activation.
    if(waveOwner&&path){
      const identity='/storage/v1/object/sign/connect-attachments/'+path;
      void resolveCachedMedia(identity,waveOwner).then(local=>{
        if(current&&isCachedMediaUrl(local)&&(!audioRef.current||(audioRef.current.paused&&audioRef.current.currentTime===0)))setPlaySrc(local);
      }).catch(()=>{});
    }
    return()=>{current=false;};
  },[src,path,waveOwner]);
  const wavePointer=useRef<{x:number;y:number;started:number}|null>(null);

  // CONNECT_ANDROID_INCOMING_VOICE_WAVE_CACHE_V1_20261116
  useEffect(() => {
    let disposed=false;
    const syncWave=()=>{
      const cached=readChatWave(waveOwner,path);
      if(!cached)return false;
      setBars(cached.bars);
      setDuration(current=>current>0?current:cached.duration);
      return true;
    };
    if(syncWave())return;
    setBars(Array(43).fill(0.28));setDuration(0);
    if(!waveOwner||!path||!src||!byteSize||byteSize>1024*1024||!isNativeMediaRuntime())return;
    const updated=(event:Event)=>{
      const detail=(event as CustomEvent<{user:string;path:string}>).detail;
      if(!disposed&&detail?.user===waveOwner&&detail?.path===path)syncWave();
    };
    window.addEventListener('connect:chat-wave',updated);
    const generate=()=>{
      // The scheduler includes both the cache fill and the decode. Scrolling
      // through a long chat must not download/decode every voice message.
      void prewarmChatWave(waveOwner,path,src,byteSize,async()=>{
        if(mediaCacheOwner()!==waveOwner)return null;
        const identity='/storage/v1/object/sign/connect-attachments/'+path;
        let local=await resolveCachedMedia(identity,waveOwner).catch(()=>identity);
        return isCachedMediaUrl(local)?local:null;
      }).then(()=>{if(!disposed)syncWave();}).catch(()=>{});
    };
    const playback=audioRef.current;playback?.addEventListener('ended',generate);playback?.addEventListener('suspend',generate);
    const detach=()=>{playback?.removeEventListener('ended',generate);playback?.removeEventListener('suspend',generate);};
    const node=playback?.parentElement;
    if(typeof IntersectionObserver==='undefined'||!node){generate();return()=>{disposed=true;detach();window.removeEventListener('connect:chat-wave',updated);};}
    const observer=new IntersectionObserver(entries=>{
      if(entries.some(entry=>entry.isIntersecting)){observer.disconnect();generate();}
    },{root:node.closest('.message-scroll'),rootMargin:'80px 0px'});
    observer.observe(node);
    return()=>{disposed=true;detach();observer.disconnect();window.removeEventListener('connect:chat-wave',updated);};
  }, [src,path,waveOwner,byteSize]);

  async function toggle(auto=false) {
    const audio=audioRef.current;
    if(!audio||buffering)return;
    const canAutoplay=()=>inlineVideoForeground&&document.visibilityState==='visible';
    if(auto&&!canAutoplay())return;
    if(!audio.paused){if(!auto){voicePlaybackAttempt++;audio.pause();}return;}
    const attempt=++voicePlaybackAttempt;
    lastStarted.current=attempt;
    const stillCurrent=()=>audio.isConnected&&attempt===voicePlaybackAttempt&&(!auto||canAutoplay());
    document.querySelectorAll<HTMLAudioElement>('audio[data-connect-voice]').forEach(other=>{
      if(other!==audio)other.pause();
    });
    setError(false);
    setBuffering(true);
    try {
      const identity='/storage/v1/object/sign/connect-attachments/'+path;
      let current=playSrc||src||'';
      if(!current){
        const cached=await resolveCachedMedia(identity,waveOwner).catch(()=>identity);
        current=isCachedMediaUrl(cached)?cached:(await refreshMediaUrl(identity)||'');
        if(!stillCurrent())return;
        if(!current)throw new Error('Voice message URL is not ready');
        audio.src=current;setPlaySrc(current);
      }
      try {
        // For normal, already-signed files play() runs in the user click gesture.
        await audio.play();
      } catch(firstError) {
        if(!stillCurrent())return;
        if((firstError instanceof DOMException&&['NotAllowedError','AbortError'].includes(firstError.name))||!navigator.onLine||audio.error?.code===3||audio.error?.code===4)throw firstError;
        const renewed=await refreshMediaUrl(identity,true);
        if(!stillCurrent())return;
        if(!renewed||renewed===current)throw firstError;
        audio.src=renewed;setPlaySrc(renewed);audio.load();
        await audio.play();
      }
    } catch(error) {
      if(stillCurrent()&&!(auto&&error instanceof DOMException&&error.name==='NotAllowedError'))setError(true);
    } finally {if(audio.isConnected)setBuffering(false);}
  }
  useLayoutEffect(()=>{
    const audio=audioRef.current;
    if(voiceNote&&audio)return registerAndroidVoice(audio,()=>{void toggle(true);});
  });
  function seek(e: React.PointerEvent<HTMLDivElement>) {
    const audio = audioRef.current;
    if (!audio || !Number.isFinite(audio.duration) || audio.duration <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const fraction = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    audio.currentTime = fraction * audio.duration;
    setPosition(audio.currentTime);
  }
  const progress = duration > 0 ? Math.max(0, Math.min(1, position / duration)) : 0;
  return <div className="voice-player">
    <audio ref={audioRef} data-connect-voice data-connect-queued-voice={voiceNote?'':undefined} src={playSrc||undefined} preload="none"
      onLoadedMetadata={e => { setError(false); const d=e.currentTarget.duration; if(Number.isFinite(d))setDuration(d); }}
      onDurationChange={e => { const d=e.currentTarget.duration; if(Number.isFinite(d))setDuration(d); }}
      onTimeUpdate={e => setPosition(e.currentTarget.currentTime)}
      onPlay={() => {setPlaying(true);setError(false);setBuffering(false);}} onPause={() => setPlaying(false)}
      onEnded={e => {setPlaying(false);setPosition(0);if(voiceNote&&lastStarted.current===voicePlaybackAttempt&&e.currentTarget.ended)playNextAndroidVoice(e.currentTarget,inlineVideoForeground);}} onError={() => {setError(true);setBuffering(false);}}/>
    <button type="button" className="voice-play" onClick={e => {e.stopPropagation();void toggle();}} aria-label={playing ? 'Пауза' : 'Воспроизвести голосовое'} disabled={buffering}>
      {playing ? <span className="voice-pause-icon"/> : <Icon name="play" size={21}/>}
    </button>
    <div className="voice-content connect-voice-v4-content">
      <div className={'connect-voice-v4-top'+(fileName?' has-file':'')}>
        {fileName&&<div className="voice-file-name" title={fileName}>{fileName}</div>}
        <div className="voice-wave" role="slider" tabIndex={0} aria-label="Перемотка голосового сообщения" aria-valuemin={0} aria-valuemax={Math.max(0,Math.round(duration))} aria-valuenow={Math.round(position)}
        onPointerDown={e => {e.stopPropagation();seeking.current=false;wavePointer.current={x:e.clientX,y:e.clientY,started:performance.now()};e.currentTarget.setPointerCapture(e.pointerId);}}
        onPointerMove={e => {const p=wavePointer.current;if(!p)return;if(Math.abs(e.clientY-p.y)>Math.abs(e.clientX-p.x)+8){wavePointer.current=null;seeking.current=false;return;}if(Math.abs(e.clientX-p.x)>8)seeking.current=true;if(seeking.current)seek(e);}}
        onPointerUp={e => {const p=wavePointer.current;if(p&&(seeking.current||performance.now()-p.started<480))seek(e);wavePointer.current=null;seeking.current=false;e.stopPropagation();}}
        onPointerCancel={() => {wavePointer.current=null;seeking.current=false;}}
        onKeyDown={e => {const audio=audioRef.current;if(!audio)return;if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();e.stopPropagation();audio.currentTime=Math.max(0,Math.min(duration,audio.currentTime+(e.key==='ArrowRight'?5:-5)));}}}>
        {bars.map((height,i) => <span key={i} className={'voice-bar'+(i / bars.length <= progress ? ' listened' : '')} style={{height:`${Math.round(4+height*22)}px`}}/>)}
        </div>
      </div>
      <div className="voice-bottom connect-voice-v4-bottom"><span>{buffering ? 'Загружаю аудио…' : error ? 'Не удалось воспроизвести' : `${voiceTime(playing || position > 0 ? position : duration)}${playing || position > 0 ? ' / '+voiceTime(duration) : ''}`}</span>{onSave&&<button className="voice-save" type="button" onClick={e=>{e.stopPropagation();onSave();}}>Сохранить</button>}<span className="voice-message-meta">{timeLabel(sentAt)}{mine && <MessageChecks delivered={delivered} read={read}/>}</span></div>
    </div>
  </div>;
});

type CropState = { file: File; url: string };
function AvatarCropper({ url, onCancel, onSave, saving }: { url: string; onCancel: () => void; onSave: (blob: Blob) => void; saving: boolean }) {
  const imgRef = useRef<HTMLImageElement | null>(null);
  const dragRef = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  const pointers = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchRef = useRef<{ distance: number; zoom: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const zoomRef = useRef(zoom); zoomRef.current = zoom;
  const offsetRef = useRef(offset); offsetRef.current = offset;
  const clamp = (x: number, y: number, z: number) => {
    const img = imgRef.current;
    if (!img?.naturalWidth) return { x: 0, y: 0 };
    const base = Math.max(280 / img.naturalWidth, 280 / img.naturalHeight);
    const boundX = Math.max(0, (img.naturalWidth * base * z - 280) / 2);
    const boundY = Math.max(0, (img.naturalHeight * base * z - 280) / 2);
    return { x: Math.max(-boundX, Math.min(boundX, x)), y: Math.max(-boundY, Math.min(boundY, y)) };
  };
  function changeZoom(z: number) {
    const next = Math.max(1, Math.min(4, z));
    setZoom(next); setOffset(prev => clamp(prev.x, prev.y, next));
  }
  function moveStart(e: React.PointerEvent<HTMLDivElement>) {
    e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 1) dragRef.current = { x: e.clientX, y: e.clientY, ox: offsetRef.current.x, oy: offsetRef.current.y };
    if (pointers.current.size === 2) {
      const [a,b] = Array.from(pointers.current.values());
      pinchRef.current = { distance: Math.hypot(a.x-b.x,a.y-b.y), zoom: zoomRef.current };
      dragRef.current = null;
    }
  }
  function move(e: React.PointerEvent<HTMLDivElement>) {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2 && pinchRef.current) {
      const [a,b] = Array.from(pointers.current.values());
      changeZoom(pinchRef.current.zoom * Math.hypot(a.x-b.x,a.y-b.y) / Math.max(1,pinchRef.current.distance));
    } else if (dragRef.current && pointers.current.size === 1) {
      const d = dragRef.current;
      setOffset(clamp(d.ox + e.clientX-d.x, d.oy + e.clientY-d.y, zoomRef.current));
    }
  }
  function moveEnd(e: React.PointerEvent<HTMLDivElement>) {
    pointers.current.delete(e.pointerId); dragRef.current = null; pinchRef.current = null;
  }
  async function save() {
    const img = imgRef.current;
    if (!img?.naturalWidth || saving) return;
    try {
      const canvas = document.createElement('canvas'); canvas.width = canvas.height = 512;
      const ctx = canvas.getContext('2d'); if (!ctx) throw new Error('Canvas недоступен');
      const base = Math.max(280/img.naturalWidth, 280/img.naturalHeight);
      const width = img.naturalWidth*base*zoom*512/280;
      const height = img.naturalHeight*base*zoom*512/280;
      ctx.fillStyle='#fff';ctx.fillRect(0,0,512,512);
      ctx.drawImage(img,(512-width)/2+offset.x*512/280,(512-height)/2+offset.y*512/280,width,height);
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve,'image/jpeg',.88));
      if (!blob) throw new Error('Не удалось обработать фото');
      onSave(blob);
    } catch (e) { setError(e instanceof Error ? e.message : 'Ошибка обработки фото'); }
  }
  return <div className="avatar-crop-overlay" role="dialog" aria-modal="true" aria-label="Редактор аватара">
    <div className="avatar-crop-panel">
      <header><button type="button" onClick={onCancel} disabled={saving}>Отмена</button><strong>Фото профиля</strong><button type="button" disabled={!ready || saving} onClick={()=>void save()}>{saving?'Сохраняю…':'Готово'}</button></header>
      <p>Переместите фотографию, чтобы выбрать нужную область</p>
      <div className="avatar-crop-stage" onPointerDown={moveStart} onPointerMove={move} onPointerUp={moveEnd} onPointerCancel={moveEnd}>
        <img ref={imgRef} src={url} alt="Выбранное фото" draggable={false} onLoad={()=>setReady(true)} onError={()=>setError('Не удалось открыть изображение')} style={ready?{width:`${(imgRef.current?.naturalWidth||280)*Math.max(280/(imgRef.current?.naturalWidth||280),280/(imgRef.current?.naturalHeight||280))*zoom}px`,height:`${(imgRef.current?.naturalHeight||280)*Math.max(280/(imgRef.current?.naturalWidth||280),280/(imgRef.current?.naturalHeight||280))*zoom}px`,transform:`translate(calc(-50% + ${offset.x}px),calc(-50% + ${offset.y}px))`}:undefined}/>
        <div className="avatar-crop-mask" aria-hidden="true"/>
        <div className="avatar-crop-ring" aria-hidden="true"/>
      </div>
      <div className="avatar-crop-zoom"><span>−</span><input aria-label="Увеличение" type="range" min="1" max="4" step=".01" value={zoom} onChange={e=>changeZoom(Number(e.target.value))}/><span>+</span></div>
      <small>Можно увеличивать двумя пальцами. Сохраняется только выбранная область.</small>
      {error && <p className="avatar-crop-error">{error}</p>}
    </div>
  </div>;
}

function PendingAttachment({file,onRemove}:{file:File;onRemove:()=>void}){
  const [url,setUrl]=useState('');
  useEffect(()=>{if(!file.type.startsWith('image/')&&!file.type.startsWith('video/'))return;
    const next=URL.createObjectURL(file);setUrl(next);return()=>URL.revokeObjectURL(next);
  },[file]);
  return <div className="connect-album-preview">
    {url?(file.type.startsWith('image/')?<img src={url} alt={file.name}/>:<video src={url} muted playsInline preload="metadata"/>):<span className="connect-file-placeholder">📎</span>}
    <span className="connect-album-filename" title={file.name}>{file.name}</span>
    <button type="button" onClick={onRemove} aria-label={`Убрать ${file.name}`}><ConnectInterfaceIcon name="close" size={15}/></button>
  </div>;
}

// Use the video's decoded dimensions rather than forcing every preview to 16:9.
// Only change the standalone message thumbnail; album grid cells keep their own layout.
function syncVideoThumbnailSize(video: HTMLVideoElement) {
  const width=video.videoWidth, height=video.videoHeight;
  if(width<=0||height<=0)return;
  const button=video.closest<HTMLButtonElement>('button.connect-media-thumb');
  if(!button||button.closest('.connect-album-grid'))return;
  const ratio=Math.max(0.25,Math.min(4,width/height));
  button.style.setProperty('--connect-video-ratio', `${width} / ${height}`);
  button.style.setProperty('--connect-video-width', `${Math.round(Math.min(300,340*ratio))}px`);
}

type ConnectPhotoSize = { width: number; height: number };
const connectPhotoSizeCache = new Map<string, ConnectPhotoSize>();

function connectPhotoDimensions(path: string): ConnectPhotoSize | null {
  const match = /__img_(\d{1,5})x(\d{1,5})$/.exec(path);
  if (match) {
    const width = Number(match[1]), height = Number(match[2]);
    if (width > 0 && height > 0) return { width, height };
  }
  return connectPhotoSizeCache.get(path) ?? null;
}

function connectPhotoFrameValues(size: ConnectPhotoSize): { width: string; ratio: string } {
  // The image stays proportionate and fits within 280 x 340 CSS pixels.
  const ratio = Math.max(0.35, Math.min(4, size.width / size.height));
  return { width: `${Math.round(Math.min(280, 340 * ratio))}px`, ratio: String(ratio) };
}

function connectPhotoFrameStyle(path: string): CSSProperties | undefined {
  const dimensions = connectPhotoDimensions(path);
  if (!dimensions) return undefined;
  const values = connectPhotoFrameValues(dimensions);
  return { '--connect-photo-width': values.width, '--connect-photo-ratio': values.ratio } as CSSProperties;
}

async function connectImageFileSize(file: File): Promise<ConnectPhotoSize | null> {
  if (!file.type.startsWith('image/')) return null;
  const url = URL.createObjectURL(file);
  try {
    return await new Promise(resolve => {
      const img = new Image();
      img.onload = () => resolve(img.naturalWidth > 0 && img.naturalHeight > 0
        ? { width: img.naturalWidth, height: img.naturalHeight } : null);
      img.onerror = () => resolve(null);
      img.src = url;
    });
  } finally { URL.revokeObjectURL(url); }
}

function connectUpdatePhotoSize(image: HTMLImageElement, path: string) {
  if (!image.naturalWidth || !image.naturalHeight) return;
  const frame = image.closest<HTMLElement>('.attachment-preview.connect-adaptive-photo');
  if (!frame) return;
  const dimensions = { width: image.naturalWidth, height: image.naturalHeight };
  connectPhotoSizeCache.set(path, dimensions);
  const values = connectPhotoFrameValues(dimensions);
  if (frame.style.getPropertyValue('--connect-photo-width') === values.width &&
      frame.style.getPropertyValue('--connect-photo-ratio') === values.ratio) return;

  const scroll = frame.closest<HTMLElement>('.message-scroll');
  const viewport = scroll?.getBoundingClientRect();
  const anchor = scroll && viewport
    ? Array.from(scroll.querySelectorAll<HTMLElement>('.message-day-group'))
        .find(el => el.getBoundingClientRect().bottom > viewport.top + 8)
    : undefined;
  const originalTop = anchor?.getBoundingClientRect().top;
  const nearBottom = scroll ? scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight <= 100 : false;

  frame.style.setProperty('--connect-photo-width', values.width);
  frame.style.setProperty('--connect-photo-ratio', values.ratio);
  // The first view of older files lacks dimensions. Keep the reading position
  // steady while correcting their footprint on image decode.
  if (scroll) {
    if (nearBottom) scroll.scrollTop = scroll.scrollHeight;
    else if (anchor && originalTop !== undefined)
      scroll.scrollTop += anchor.getBoundingClientRect().top - originalTop;
  }
}


type ConnectVideoPreview = { size: ConnectPhotoSize; poster: Blob | null };
const connectVideoSizeCache = new Map<string, ConnectPhotoSize>();

function connectVideoFrameStyle(path: string): CSSProperties | undefined {
  const found = /__vid_(\d{1,5})x(\d{1,5})$/.exec(path);
  const dimensions = found
    ? {width:Number(found[1]),height:Number(found[2])}
    : connectVideoSizeCache.get(path);
  if (!dimensions || dimensions.width <= 0 || dimensions.height <= 0) return undefined;
  const layout = connectPhotoFrameValues(dimensions);
  return { '--connect-video-card-width': layout.width, '--connect-video-card-ratio': layout.ratio } as CSSProperties;
}

function connectUpdateVideoFrame(video: HTMLVideoElement, path: string) {
  if (!video.videoWidth || !video.videoHeight) return;
  const frame = video.closest<HTMLElement>('.attachment-preview.connect-adaptive-video');
  if (!frame) return;
  const size = {width:video.videoWidth,height:video.videoHeight};
  connectVideoSizeCache.set(path, size);
  const values = connectPhotoFrameValues(size);
  if (frame.style.getPropertyValue('--connect-video-card-width') === values.width &&
      frame.style.getPropertyValue('--connect-video-card-ratio') === values.ratio) return;
  const scroll = frame.closest<HTMLElement>('.message-scroll');
  const view = scroll?.getBoundingClientRect();
  const anchor = scroll && view
    ? Array.from(scroll.querySelectorAll<HTMLElement>('.message-day-group'))
        .find(node => node.getBoundingClientRect().bottom > view.top + 8)
    : undefined;
  const originalTop = anchor?.getBoundingClientRect().top;
  const nearBottom = scroll ? scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight <= 100 : false;
  frame.style.setProperty('--connect-video-card-width', values.width);
  frame.style.setProperty('--connect-video-card-ratio', values.ratio);
  // Old videos did not store dimensions: preserve the reading position on first decode.
  if (scroll) {
    if (nearBottom) scroll.scrollTop = scroll.scrollHeight;
    else if (anchor && originalTop !== undefined)
      scroll.scrollTop += anchor.getBoundingClientRect().top - originalTop;
  }
}

async function connectVideoFilePreview(file: File): Promise<ConnectVideoPreview | null> {
  if (!file.type.startsWith('video/')) return null;
  const url = URL.createObjectURL(file);
  return await new Promise(resolve => {
    const video = document.createElement('video');
    video.preload = 'auto'; video.muted = true; video.playsInline = true;
    let settled = false, captured = false;
    let size: ConnectPhotoSize | null = null;
    const timer = window.setTimeout(() => finish(null), 5500);
    function finish(poster: Blob | null) {
      if (settled) return;
      settled = true; window.clearTimeout(timer);
      video.pause(); video.removeAttribute('src'); video.load();
      URL.revokeObjectURL(url);
      resolve(size ? {size, poster} : null);
    }
    function capture() {
      if (!size || captured || video.readyState < 2) return;
      captured = true;
      try {
        const canvas = document.createElement('canvas');
        const scale = Math.min(1, 480 / size.width, 480 / size.height);
        canvas.width = Math.max(1, Math.round(size.width * scale));
        canvas.height = Math.max(1, Math.round(size.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {finish(null);return;}
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(blob => finish(blob && blob.size > 0 ? blob : null), 'image/jpeg', .76);
      } catch { finish(null); }
    }
    video.onloadedmetadata = () => {
      if (video.videoWidth > 0 && video.videoHeight > 0) {
        size = {width: video.videoWidth, height: video.videoHeight};
      }
      try {
        const target = Number.isFinite(video.duration) && video.duration > .3
          ? Math.min(1.2, Math.max(.3, video.duration * .12), video.duration * .8) : 0;
        if (target > 0) video.currentTime = target;
        else if (video.readyState >= 2) capture();
      } catch { if (video.readyState >= 2) capture(); }
    };
    video.onseeked = capture;
    video.onloadeddata = () => {
      if (!Number.isFinite(video.duration) || video.duration <= .3 || video.currentTime > .05)
        capture();
    };
    video.onerror = () => finish(null);
    video.src = url;
    video.load();
  });
}

/** Share one stable IndexedDB-backed JPEG poster across videos, albums and video notes. */
async function cachedChatPoster(path:string):Promise<string|null>{
  if(!supabase||!path)return null;
  if(isNativeMediaRuntime()){
    const viewer=mediaCacheOwner(),identity='/storage/v1/object/sign/connect-attachments/'+path+'__poster.jpg';
    if(viewer){const local=await resolveCachedMedia(identity,viewer).catch(()=>identity);if(isCachedMediaUrl(local))return local;}
    const signed=await resolveAttachmentMedia(path+'__poster.jpg',viewer);
    if(!signed)return null;
    if(viewer)void prefetchCachedMedia(signed,viewer);
    return signed;
  }
  const viewer=mediaCacheOwner();
  const hot=getHotChatPoster(viewer,path);
  if(hot)return hot;
  const identity='/storage/v1/object/sign/connect-attachments/'+path+'__poster.jpg';
  if(viewer){
    const local=await resolveCachedMedia(identity,viewer).catch(()=>identity);
    if(isCachedMediaUrl(local)){rememberChatPoster(viewer,path,local);return local;}
  }
  const signed=await resolveAttachmentMedia(path+'__poster.jpg',viewer);
  if(!signed)return null;
  if(viewer){
    await prefetchCachedMedia(signed,viewer);
    const local=await resolveCachedMedia(identity,viewer).catch(()=>identity);
    if(isCachedMediaUrl(local)){rememberChatPoster(viewer,path,local);return local;}
    // Network fallbacks keep the signing coordinator's original expiry.
  }
  return signed;
}

// CONNECT_PWA_VIDEO_STILLS_FIX4_20261113
/** Save the most recent nonempty decoded frame as a stable attachment poster.
 * PWA only. Cross-origin/tainted video falls back to its uploaded poster.
 */
function preserveVisibleChatFrame(video:HTMLVideoElement,path:string,display:(url:string)=>void,squareCrop=false):boolean{
  if(isNativeMediaRuntime()||!path||!mediaCacheOwner()||video.readyState<2||video.currentTime<.12||!video.videoWidth||!video.videoHeight)return false;
  try{
    const canvas=document.createElement('canvas');
    // Fit the actual pixels, not the intrinsic portrait/landscape frame, to the
    // fixed circular viewport. Other video posters keep their original ratio.
    const width=video.videoWidth,height=video.videoHeight,edge=Math.min(width,height);
    const cropSquare=squareCrop&&edge>0;
    const sourceWidth=cropSquare?edge:width,sourceHeight=cropSquare?edge:height;
    const scale=Math.min(1,420/sourceWidth,420/sourceHeight);
    canvas.width=Math.max(1,Math.round(sourceWidth*scale));
    canvas.height=Math.max(1,Math.round(sourceHeight*scale));
    const ctx=canvas.getContext('2d',{willReadFrequently:true});if(!ctx)return false;
    const x=cropSquare?(width-edge)/2:0,y=cropSquare?(height-edge)/2:0;
    ctx.drawImage(video,x,y,sourceWidth,sourceHeight,0,0,canvas.width,canvas.height);
    // Avoid persisting a decoder's all-black placeholder on iOS.
    const pixels=ctx.getImageData(0,0,canvas.width,canvas.height).data;
    let sampled=0,lit=0;
    for(let i=0;i<pixels.length;i+=128){sampled++;if(pixels[i]+pixels[i+1]+pixels[i+2]>65)lit++;}
    if(sampled&&!lit)return false;
    const url=canvas.toDataURL('image/jpeg',.76);if(url.length<180)return false;
    const viewer=mediaCacheOwner();
    rememberChatPoster(viewer,path,url);
    display(url);
    canvas.toBlob(blob=>{if(blob&&viewer===mediaCacheOwner())void storeGeneratedChatPoster(viewer,path,blob).catch(()=>{});},'image/jpeg',.76);
    return true;
  }catch{return false;}
}

function VideoThumbnail({src,path}:{src:string;path?:string}) {
  const [poster,setPoster]=useState<string|null>(null);
  const [uploadedPoster,setUploadedPoster]=useState<string|null>(()=>path?getHotChatPoster(mediaCacheOwner(),path):null);
  const [failed,setFailed]=useState(false);
  const [posterChecked,setPosterChecked]=useState(false),[near,setNear]=useState(false);
  const frameRef=useRef<HTMLSpanElement|null>(null);
  const videoRef=useRef<HTMLVideoElement|null>(null);
  useEffect(()=>{const frame=frameRef.current;if(!frame)return;const io=new IntersectionObserver(items=>setNear(Boolean(items[0]?.isIntersecting)),{root:frame.closest('.message-scroll'),rootMargin:'120px'});io.observe(frame);return()=>io.disconnect();},[]);
  useEffect(()=>{setPoster(null);setFailed(false)},[src]);
  useEffect(() => {
    setUploadedPoster(path?getHotChatPoster(mediaCacheOwner(),path):null);setPosterChecked(false);
    if (!path || !/__vid_\d{1,5}x\d{1,5}$/.test(path) || !supabase) {setPosterChecked(true);return;}
    if(!near)return;
    let cancelled = false;
    void cachedChatPoster(path).then(url=>{if(!cancelled){if(url)rememberChatPoster(mediaCacheOwner(),path,url);setUploadedPoster(url);setPosterChecked(true);}})
      .catch(()=>{if(!cancelled)setPosterChecked(true);});
    return () => {cancelled = true;};
  }, [path,near]);
  function capture(video:HTMLVideoElement){
    if(!video.videoWidth||!video.videoHeight)return;
    if(!isNativeMediaRuntime()&&path){
      preserveVisibleChatFrame(video,path,url=>{setPoster(url);setUploadedPoster(url);});
      return;
    }
    try{
      const canvas=document.createElement('canvas');
      const scale=Math.min(1,480/video.videoWidth,480/video.videoHeight);
      canvas.width=Math.max(1,Math.round(video.videoWidth*scale));
      canvas.height=Math.max(1,Math.round(video.videoHeight*scale));
      canvas.getContext('2d')?.drawImage(video,0,0,canvas.width,canvas.height);
      const url=canvas.toDataURL('image/jpeg',.78);
      if(url.length>100){setPoster(url);if(path)rememberChatPoster(mediaCacheOwner(),path,url);}
    }catch{setFailed(true)}
  }
  return <span ref={frameRef} className={isNativeMediaRuntime()?"connect-video-preview":"connect-video-preview connect-pwa-frame-fit"}>
    {(uploadedPoster || poster) && <img src={uploadedPoster || poster || ''} alt="Предпросмотр видео" onError={()=>{setUploadedPoster(null);setPosterChecked(true);}}/>}
    {near&&posterChecked&&!uploadedPoster&&!poster&&isNativeMediaRuntime()&&<span className="connect-video-fallback" aria-label="Открыть видео">▶</span>}
    {near&&posterChecked&&!uploadedPoster&&!poster&&!isNativeMediaRuntime()&&<video ref={videoRef} src={src} playsInline muted preload="metadata"
      onLoadedMetadata={e=>{const v=e.currentTarget;if(path)connectUpdateVideoFrame(v,path);else syncVideoThumbnailSize(v);try{v.currentTime=path && Number.isFinite(v.duration) && v.duration>.3 ? Math.min(1.2,Math.max(.3,v.duration*.12),v.duration*.8) : Math.min(.2,Math.max(0,(Number.isFinite(v.duration)?v.duration:1)-.01))}catch{setFailed(true)}}}
      onSeeked={e=>{if(path)connectUpdateVideoFrame(e.currentTarget,path);else syncVideoThumbnailSize(e.currentTarget);capture(e.currentTarget)}}
      onLoadedData={e=>{if(path)connectUpdateVideoFrame(e.currentTarget,path);else syncVideoThumbnailSize(e.currentTarget);if(!poster)capture(e.currentTarget)}}
      onError={()=>setFailed(true)}
      style={poster?{visibility:'hidden'}:undefined}/>}
    {failed&&!poster&&<span className="connect-video-fallback">Видео</span>}
  </span>;
}

// Keep decoder/network ownership outside render; only one visible inline video owns it.
type VisibleVideo={visible:boolean;paused:()=>boolean;activate:(active:boolean)=>void};
const visibleVideos=new Map<HTMLVideoElement,VisibleVideo>();
let preferredVideo:HTMLVideoElement|null=null;
let inlineVideoForeground=true;
if(typeof window!=='undefined')window.addEventListener('connect:native-lifecycle',event=>{inlineVideoForeground=(event as CustomEvent).detail==='active';reconcileVisibleVideos();});
function claimVisibleVideo(video:HTMLVideoElement){preferredVideo=video;reconcileVisibleVideos();}
function reconcileVisibleVideos(){
 const candidates=[...visibleVideos].filter(([,item])=>item.visible&&!item.paused()&&inlineVideoForeground&&document.visibilityState==='visible');
 candidates.sort(([a],[b])=>Number(b===preferredVideo)-Number(a===preferredVideo)||Math.abs(a.getBoundingClientRect().top-innerHeight/2)-Math.abs(b.getBoundingClientRect().top-innerHeight/2));
 const winner=candidates[0]?.[0];for(const[video,item]of visibleVideos)item.activate(video===winner);
}
function useVisibleVideo(ref:{current:HTMLVideoElement|null},src:string,userPaused:{current:boolean},muted:{current:boolean},onBeforeDetach?:(video:HTMLVideoElement)=>void){
  const onBeforeDetachRef=useRef(onBeforeDetach);
  onBeforeDetachRef.current=onBeforeDetach;
  const resumePosition=useRef(0);
 useEffect(()=>{
  const video=ref.current;if(!video)return;let attached=false;
  const resume=()=>{if(resumePosition.current>0&&Number.isFinite(video.duration))video.currentTime=Math.min(resumePosition.current,Math.max(0,video.duration-.05));};
  video.addEventListener('loadedmetadata',resume);
  const item:VisibleVideo={visible:false,paused:()=>userPaused.current,activate(active){
   if(active){video.muted=muted.current;if(!attached){attached=true;video.src=src;video.load();}if(video.paused)void video.play().catch(()=>{});}
   else if(attached){if(!isNativeMediaRuntime())onBeforeDetachRef.current?.(video);resumePosition.current=video.currentTime||resumePosition.current;attached=false;video.pause();video.removeAttribute('src');video.load();}
  }};
  visibleVideos.set(video,item);
  const observer=new IntersectionObserver(entries=>{item.visible=Boolean(entries[0]?.isIntersecting);reconcileVisibleVideos();},{root:video.closest('.message-scroll'),threshold:.35});
  observer.observe(video);document.addEventListener('visibilitychange',reconcileVisibleVideos);
  return()=>{observer.disconnect();document.removeEventListener('visibilitychange',reconcileVisibleVideos);visibleVideos.delete(video);if(preferredVideo===video)preferredVideo=null;item.activate(false);video.removeEventListener('loadedmetadata',resume);reconcileVisibleVideos();};
 },[ref,src,userPaused,muted]);
}

// Connect inline autoplay video and separate audio controls v1
function ConnectSoundGlyph({muted}:{muted:boolean}) {
  return <ConnectInterfaceIcon name={muted ? 'sound-off' : 'sound'} size={19}/>;
}

function ConnectInlineAutoplayVideo({src,path,onOpen}:{src:string;path:string;onOpen:()=>void}) {
  const ref=useRef<HTMLVideoElement|null>(null);
  const soundRef=useRef(true);
  const [muted,setMuted]=useState(true);
  const [poster,setPoster]=useState<string|null>(()=>getHotChatPoster(mediaCacheOwner(),path));
  const [error,setError]=useState(false);
  const [frameReady,setFrameReady]=useState(false);
  const firstFrameStored=useRef(false);
  const freezeFrame=(video:HTMLVideoElement)=>{preserveVisibleChatFrame(video,path,setPoster);};

  useEffect(()=>{
    setPoster(getHotChatPoster(mediaCacheOwner(),path));setError(false);setFrameReady(false);firstFrameStored.current=false;
    if(!supabase || !/__vid_\d{1,5}x\d{1,5}$/.test(path))return;
    let cancelled=false;
    void cachedChatPoster(path).then(url=>{if(!cancelled&&url)setPoster(previous=>previous?.startsWith('data:')?previous:url);}).catch(()=>{});
    return()=>{cancelled=true;};
  },[path]);

  const userPaused=useRef(isNativeMediaRuntime()); // Android: full video only on explicit tap
  useVisibleVideo(ref,src,userPaused,soundRef,freezeFrame);

  return <div className={isNativeMediaRuntime()?"connect-inline-autoplay-video":"connect-inline-autoplay-video connect-pwa-frame-fit"}>
    <button type="button" className="connect-inline-autoplay-video-open" aria-label="Открыть видео на весь экран"
      onClick={event=>{event.stopPropagation();onOpen();}}>
      {!isNativeMediaRuntime()&&(poster?<img className="connect-inline-video-still" src={poster} alt="" aria-hidden="true"/>:<span className="connect-inline-video-still-fallback" aria-hidden="true">▶</span>)}
      <video ref={ref} poster={poster||undefined} muted={muted} loop playsInline preload="none" crossOrigin={isNativeMediaRuntime()?undefined:'anonymous'}
        style={isNativeMediaRuntime()?undefined:{opacity:frameReady?1:0}}
        onLoadedMetadata={event=>connectUpdateVideoFrame(event.currentTarget,path)}
        onEmptied={()=>{if(!isNativeMediaRuntime())setFrameReady(false);}}
        onTimeUpdate={event=>{if(isNativeMediaRuntime())return;const video=event.currentTarget;if(video.currentTime>.12){setFrameReady(true);if(!firstFrameStored.current){firstFrameStored.current=preserveVisibleChatFrame(video,path,setPoster);}}}}
        onError={()=>setError(true)}/>
      {error&&<span className="connect-inline-video-error">Видео недоступно</span>}
    </button>
    <button type="button" className="connect-inline-video-sound" aria-label={muted?'Включить звук':'Выключить звук'}
      title={muted?'Включить звук':'Выключить звук'}
      onClick={event=>{
        event.stopPropagation();const video=ref.current;if(!video)return;
        const next=!video.muted;
        soundRef.current=next;video.muted=next;setMuted(next);
        if(!next){userPaused.current=false;claimVisibleVideo(video);}
      }}><ConnectSoundGlyph muted={muted}/></button>
  </div>;
}

// Video notes use the existing video attachments schema, but have a distinct presentation.
function isVideoNote(m: Message): boolean {
  return m.attachment_kind === 'video' && /^connect-video-note-\d+\.(?:mp4|webm)$/i.test(m.attachment_name || '');
}

// Connect video-note sound control v3: round progress and mute below the circle
function VideoNoteBubble({src,name,path,sentAt,mine,delivered,read}:{src:string;name:string;path:string;sentAt:string;mine:boolean;delivered:boolean;read:boolean}) {
  const [poster,setPoster] = useState<string|undefined>(()=>getHotChatPoster(mediaCacheOwner(),path)||undefined);
  const [videoFrameReady,setVideoFrameReady]=useState(false);
  const firstFrameStored=useRef(false);
  useEffect(()=>{
    let alive=true;
    setPoster(getHotChatPoster(mediaCacheOwner(),path)||undefined);firstFrameStored.current=false;
    if(supabase)void cachedChatPoster(path).then(url=>{if(alive&&url)setPoster(url);}).catch(()=>{});
    return()=>{alive=false;};
  },[path]);
  const ref=useRef<HTMLVideoElement|null>(null);
  const [muted,setMuted]=useState(true);
  const [duration,setDuration]=useState(0);
  const [expanded,setExpanded]=useState(false);
  const [progress,setProgress]=useState(0);
  const userPaused=useRef(isNativeMediaRuntime()),mutedRef=useRef(true); // Android: video note only on tap
  const freezeFrame=(video:HTMLVideoElement)=>{preserveVisibleChatFrame(video,path,setPoster,true);};
  useVisibleVideo(ref,src,userPaused,mutedRef,freezeFrame);
  const circumference=2*Math.PI*47;
  const toggleNote=(event:React.MouseEvent)=>{
    event.stopPropagation();
    const video=ref.current;
    if(!video)return;
    if(!expanded){
      setExpanded(true);
      userPaused.current=false;
      claimVisibleVideo(video);
      void video.play().catch(()=>{});
      return;
    }
    userPaused.current=!video.paused;
    if(!userPaused.current)claimVisibleVideo(video);else reconcileVisibleVideos();
  };
  const closeNote=(event:React.MouseEvent)=>{
    event.stopPropagation();
    setExpanded(false);
    userPaused.current=true;
    ref.current?.pause();
  };
  return <div className={'connect-v4-video-note connect-v5-video-note'+(expanded?' is-expanded':'')+(!isNativeMediaRuntime()?' connect-pwa-frame-fit':'')}>
    <div className="connect-v5-note-stage">
      <div className="connect-v4-note-circle">
        {!isNativeMediaRuntime()&&(poster?<img className="connect-note-still" src={poster} alt="" aria-hidden="true"/>:<span className="connect-note-still connect-note-still-fallback" aria-hidden="true">▶</span>)}
        <video ref={ref} className="connect-v4-note-video" poster={poster} crossOrigin={isNativeMediaRuntime()?undefined:'anonymous'} muted={muted} playsInline loop preload="none" aria-label={name} style={isNativeMediaRuntime()?undefined:{opacity:videoFrameReady?1:0}}
          onLoadedData={()=>{/* Wait for a drawable frame instead of revealing iOS decoder black. */}}
          onEmptied={()=>{if(!isNativeMediaRuntime())setVideoFrameReady(false);}}
          onLoadedMetadata={event=>{const d=event.currentTarget.duration;if(Number.isFinite(d)&&d>0)setDuration(d);}}
          onTimeUpdate={event=>{const v=event.currentTarget,d=v.duration;if(Number.isFinite(d)&&d>0)setProgress(Math.max(0,Math.min(1,v.currentTime/d)));if(!isNativeMediaRuntime()&&v.currentTime>.12){setVideoFrameReady(true);if(!firstFrameStored.current)firstFrameStored.current=preserveVisibleChatFrame(v,path,setPoster,true);}}}
          onSeeked={event=>{const v=event.currentTarget,d=v.duration;if(Number.isFinite(d)&&d>0)setProgress(Math.max(0,Math.min(1,v.currentTime/d)));}}/>
        <button type="button" className="connect-v4-note-hit" aria-label={expanded?'Приостановить или воспроизвести видеокружок':'Увеличить и воспроизвести видеокружок'} onClick={toggleNote}/>
        <svg className="connect-v4-note-progress" viewBox="0 0 100 100" aria-hidden="true" focusable="false">
          <circle className="connect-v4-note-track" cx="50" cy="50" r="47" fill="none" strokeWidth="1.0"/>
          <circle className="connect-v4-note-progress-fill" cx="50" cy="50" r="47" fill="none" strokeWidth="1.0"
            strokeDasharray={circumference} strokeDashoffset={circumference*(1-progress)}/>
        </svg>
        {duration>0&&<span className="connect-v4-note-length">{Math.floor(duration/60)}:{String(Math.floor(duration%60)).padStart(2,'0')}</span>}
      </div>
      {expanded&&<button type="button" className="connect-v4-note-close connect-v5-note-close" aria-label="Свернуть видеокружок" onClick={closeNote}>
        <ConnectInterfaceIcon name="close" size={17}/>
      </button>}
      <button type="button" className="connect-v4-note-sound connect-v5-note-sound" aria-label={muted?'Включить звук видеокружка':'Выключить звук видеокружка'}
        title={muted?'Включить звук':'Выключить звук'} onClick={event=>{
          event.stopPropagation();
          const video=ref.current;if(!video)return;
          const next=!video.muted;
          mutedRef.current=next;video.muted=next;setMuted(next);
          if(!next){userPaused.current=false;claimVisibleVideo(video);}
        }}><ConnectSoundGlyph muted={muted}/></button>
      <span className="connect-v4-note-time connect-v5-note-time">{timeLabel(sentAt)}{mine&&<MessageChecks delivered={delivered} read={read}/>}</span>
    </div>
  </div>;
}

type VideoNotePhase = 'loading'|'ready'|'recording'|'review'|'error';
function VideoNoteRecorder({onClose,onSend,onRecordingChange}:{onClose:()=>void;onSend:(file:File)=>void;onRecordingChange:(recording:boolean)=>void}) {
  const live=useRef<HTMLVideoElement|null>(null);
  const streamRef=useRef<MediaStream|null>(null);
  const recorderRef=useRef<MediaRecorder|null>(null);
  const chunksRef=useRef<Blob[]>([]);
  const timerRef=useRef<number|null>(null);
  const startRef=useRef(0);
  const previewRef=useRef<string|null>(null);
  const savedRef=useRef<File|null>(null);
  const [phase,setPhase]=useState<VideoNotePhase>('loading');
  const [facing,setFacing]=useState<'user'|'environment'>('user');
  const [seconds,setSeconds]=useState(0);
  const [preview,setPreview]=useState<string|null>(null);
  const [error,setError]=useState('');
  function stopCamera(){streamRef.current?.getTracks().forEach(t=>t.stop());streamRef.current=null;}
  function clearClock(){if(timerRef.current!==null){window.clearInterval(timerRef.current);timerRef.current=null;}}
  useEffect(()=>{
    let disposed=false;
    void (async()=>{
      try{
        if(!navigator.mediaDevices?.getUserMedia||typeof MediaRecorder==='undefined')throw Error('Запись видеокружков не поддерживается браузером');
        const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'user',width:{ideal:480},height:{ideal:480}},audio:{echoCancellation:true,noiseSuppression:true}});
        if(disposed){stream.getTracks().forEach(t=>t.stop());return;}
        streamRef.current=stream;
        if(live.current){live.current.srcObject=stream;void live.current.play().catch(()=>{});}
        setPhase('ready');
      }catch(e){if(!disposed){setError(e instanceof Error?e.message:'Не удалось открыть камеру');setPhase('error');}}
    })();
    return()=>{
      disposed=true;clearClock();onRecordingChange(false);
      const recorder=recorderRef.current;
      if(recorder&&recorder.state!=='inactive')try{recorder.onstop=null;recorder.stop();}catch{}
      stopCamera();
      if(previewRef.current)URL.revokeObjectURL(previewRef.current);
    };
  },[]);
  function start(){
    const stream=streamRef.current;if(!stream||phase!=='ready')return;
    try{
      const formats=['video/mp4;codecs=h264,aac','video/mp4','video/webm;codecs=vp8,opus','video/webm;codecs=vp9,opus','video/webm'];
      const mime=formats.find(x=>MediaRecorder.isTypeSupported(x));
      const recorder=new MediaRecorder(stream,{...(mime?{mimeType:mime}:{}),videoBitsPerSecond:isNativeMediaRuntime()?800000:720000,audioBitsPerSecond:isNativeMediaRuntime()?64000:56000});
      chunksRef.current=[];recorderRef.current=recorder;savedRef.current=null;
      recorder.ondataavailable=e=>{if(e.data.size>0)chunksRef.current.push(e.data)};
      recorder.onerror=()=>{onRecordingChange(false);setError('Ошибка записи видео');setPhase('error');clearClock();stopCamera()};
      recorder.onstop=()=>{
        onRecordingChange(false);clearClock();stopCamera();
        const type=recorder.mimeType||chunksRef.current[0]?.type||'video/webm';
        const blob=new Blob(chunksRef.current,{type});
        if(blob.size<100){setError('Видео не записалось. Попробуйте ещё раз.');setPhase('error');return;}
        const ext=type.includes('mp4')?'mp4':'webm';
        savedRef.current=new File([blob],`connect-video-note-${Date.now()}.${ext}`,{type});
        const url=URL.createObjectURL(blob);previewRef.current=url;setPreview(url);setPhase('review');
      };
      recorder.start(1000);startRef.current=Date.now();setSeconds(0);setPhase('recording');onRecordingChange(true);
      timerRef.current=window.setInterval(()=>{
        const time=Math.floor((Date.now()-startRef.current)/1000);
        setSeconds(Math.min(60,time));
        if(time>=60&&recorder.state==='recording')recorder.stop();
      },250);
    }catch(e){onRecordingChange(false);setError(e instanceof Error?e.message:'Не удалось начать запись');setPhase('error')}
  }
  function stop(){if(recorderRef.current?.state==='recording')recorderRef.current.stop()}
  async function flipCamera() {
    if(phase!=='ready' || !streamRef.current) return;
    const nextFacing=facing==='user'?'environment':'user';
    try {
      const stream=await navigator.mediaDevices.getUserMedia({
        video:{facingMode:{ideal:nextFacing},width:{ideal:480},height:{ideal:480}},
        audio:{echoCancellation:true,noiseSuppression:true}
      });
      streamRef.current.getTracks().forEach(track=>track.stop());
      streamRef.current=stream;
      if(live.current){live.current.srcObject=stream;void live.current.play().catch(()=>{});}
      setFacing(nextFacing);setError('');
    } catch(e) {setError('Не удалось переключить камеру: '+(e instanceof Error?e.message:String(e)));}
  }
  function cancel(){onRecordingChange(false);onClose()}
  return <div className="connect-vnote-backdrop" role="dialog" aria-modal="true" aria-label="Запись видеокружка">
    <div className="connect-vnote-panel">
      <div className="connect-vnote-header"><strong>Видеокружок</strong><button type="button" onClick={cancel} aria-label="Закрыть"><ConnectInterfaceIcon name="close" size={17}/></button></div>
      <div className={'connect-vnote-preview'+(phase==='recording'?' is-recording':'')}>
        <video ref={live} autoPlay muted playsInline style={{display:preview?'none':undefined}}/>
        {preview&&<video src={preview} controls playsInline preload="auto"/>}
        {phase==='loading'&&<span className="connect-vnote-hint">Открываем камеру…</span>}
      </div>
      {phase==='recording'&&<p className="connect-vnote-timer">● {Math.floor(seconds/60)}:{String(seconds%60).padStart(2,'0')} / 1:00</p>}
      {phase==='error'&&<p className="connect-vnote-error">{error}</p>}
      <div className="connect-vnote-actions">
        <button type="button" onClick={cancel}>Отмена</button>
        {phase==='ready'&&<button type="button" onClick={()=>void flipCamera()}>↻ Камера</button>}
        {phase==='ready'&&<button type="button" className="connect-vnote-primary" onClick={start}>● Записать</button>}
        {phase==='recording'&&<button type="button" className="connect-vnote-primary" onClick={stop}>■ Остановить</button>}
        {phase==='review'&&<button type="button" className="connect-vnote-primary" onClick={()=>{const file=savedRef.current;if(file)onSend(file)}}>Отправить</button>}
      </div>
    </div>
  </div>;
}

// CONNECT_PWA_NAV_MENUS_CALL_V1_20261114: edge gestures navigate screen history,
// never message swipes or the iOS native system back gesture.
type ConnectGestureView = { tab: Tab; chat: string | null; profile: string | null; media: ProfileMediaKind | null; settings: SettingsPage };
function connectSwipeDirection(edge: 'back' | 'forward', dx: number, dy: number): -1 | 0 | 1 {
  if (Math.abs(dx) < 76 || Math.abs(dy) > Math.abs(dx) * 0.52) return 0;
  if (edge === 'back' && dx > 0) return -1;
  if (edge === 'forward' && dx < 0) return 1;
  return 0;
}

// CONNECT_PWA_DOCK_MOTION_NESTED_GESTURES_V1_20261114: no swipes between root tabs.
function connectAllowHistorySwipe(current: ConnectGestureView | undefined, target: ConnectGestureView, direction: -1 | 1): boolean {
  if (!current) return false;
  // Back and forward belong to nested screens, not primary tab switching.
  const inSubmenu = Boolean(current.profile || current.media || current.settings !== 'home');
  if (inSubmenu) {
    if (current.tab !== target.tab) return false;
    return direction === -1 || Boolean(target.profile || target.media || target.settings !== 'home');
  }
  // A conversation is the only full-screen root child with a back edge gesture.
  if (current.chat) return direction === -1 && !target.chat;
  return false;
}

export default function Home() {
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [visualScene, setVisualScene] = useState<VisualScene>('waves');
  useEffect(()=>{void window.ConnectNative?.request('appearance',{scene:visualScene}).catch(()=>{});},[visualScene]);
  const [tab, setTab] = useState<Tab>('chats');
  const [settingsPage, setSettingsPage] = useState<SettingsPage>('home');
  const [accent, setAccent] = useState('#087dff');
  const [wallpaper, setWallpaper] = useState<string | null>(null);
  const wallpaperInput = useRef<HTMLInputElement | null>(null);
  const [stickerPicker, setStickerPicker] = useState(false);
  const [filePickerOpen,setFilePickerOpen] = useState(false);
  const [videoNoteRecording,setVideoNoteRecording] = useState(false);
  const nativeVideoChat=useRef<string|null>(null);
  const [stickerPack, setStickerPack] = useState<StickerPackId>('speed');
  const [enabledPacks, setEnabledPacks] = useState<StickerPackId[]>(STICKER_PACKS.map(p=>p.id));
  const [stickerFavorites, setStickerFavorites] = useState<string[]>([]);
  const [stickerRecent, setStickerRecent] = useState<string[]>([]);
  const [customPacks,setCustomPacks] = useState<CustomPack[]>([]);
  const [customStickers,setCustomStickers] = useState<CustomSticker[]>([]);
  const [customStickerUrls,setCustomStickerUrls] = useState<Record<string,string>>({});
  const [customPack,setCustomPack] = useState<string>('');
  const [editingStickerPack,setEditingStickerPack] = useState<string|null>(null);
  const [selectedStickerIds,setSelectedStickerIds] = useState<string[]>([]);
  const migratedStickerAttempts=useRef<Set<string>>(new Set());
  const [packName,setPackName] = useState('');
  const [packEmoji,setPackEmoji] = useState('🎨');
  const [packPublic,setPackPublic] = useState(false);
  const [inviteEmail,setInviteEmail] = useState('');
  const [inviteLink,setInviteLink] = useState('');
  const [admin,setAdmin] = useState(false);
  // Sticker input lives inside each pack's label; native iOS picker retains the tap gesture.

  const [user, setUser] = useState<User | null>(null);
  // CONNECT_PWA_AUTH_FAIL_CLOSED_20261117: stored session alone is never authorization.
  const [authGate, setAuthGate] = useState<'checking'|'verified'|'denied'|'offline'>('checking');
  // CONNECT_PWA_SEAMLESS_SESSION_20261118: only a server-verified in-memory session can remain visible.
  const verifiedSessionRef = useRef(false);
  const [connectionStatus,setConnectionStatus] = useState<'online'|'offline'|'reconnecting'>('online');
  const authSequence = useRef(0);
  const passwordRecoveryPending = useRef(false);
  const loginInProgress = useRef(false);
  const [loading, setLoading] = useState(true);
  const [splashVisible, setSplashVisible] = useState(()=>typeof window==='undefined'||!window.__connectNativeCall||window.__connectNativeCall.phase==='idle');
  const [directoryReady, setDirectoryReady] = useState(false);
  const finishSplash = useCallback(() => setSplashVisible(false), []);
  useEffect(()=>{const incoming=(event:Event)=>{if((event as CustomEvent).detail?.phase!=='idle')setSplashVisible(false);};window.addEventListener('connect:native-call',incoming);return()=>window.removeEventListener('connect:native-call',incoming);},[]);
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState(''); const [setup, setSetup] = useState(false);
  const [busy, setBusy] = useState(false); const [notice, setNotice] = useState('');
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [avatarUrls, setAvatarUrls] = useState<Record<string,string>>({});
  const [profileView, setProfileView] = useState<string | null>(null);
  const [profileMediaOpen, setProfileMediaOpen] = useState<ProfileMediaKind | null>(null); /* Connect profile media visible to members v2 */
  const [editName, setEditName] = useState('');
  const [editBio, setEditBio] = useState('');
  const avatarInput = useRef<HTMLInputElement | null>(null);
  const [crop, setCrop] = useState<CropState | null>(null);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeChat, setActiveChat] = useState<string | null>(null);
  const gestureHistory = useRef<{ owner: string; entries: ConnectGestureView[]; cursor: number; restoring: boolean }>({owner:'',entries:[],cursor:-1,restoring:false});
  const [clearedChats, setClearedChats] = useState<Record<string,string>>({});
  const [messages, setMessages] = useState<Message[]>([]);
  const [chatHistoryLoading,setChatHistoryLoading]=useState(false);
  const [historyReadyChat,setHistoryReadyChat]=useState<string|null>(null);
  const [chatDisplayReady,setChatDisplayReady]=useState<string|null>(null);
  useEffect(()=>{
    if(!activeChat||isNativeMediaRuntime())return;
    const timer=window.setTimeout(()=>setChatDisplayReady(activeChat),1400);
    return()=>window.clearTimeout(timer);
  },[activeChat,user?.id]);
  const warmedChatWindows=useRef(new Map<string,number>());
  const [historyHasMore,setHistoryHasMore]=useState(false);
  const [historyLoadingMore,setHistoryLoadingMore]=useState(false);
  const [historyHasNewer,setHistoryHasNewer]=useState(false);
  const historyNewer=useRef(false),historyGeneration=useRef(0),historyPaging=useRef(false),historyAppend=useRef(false),historyTouched=useRef(false);
  const historyOldest=useRef<Message|null>(null),historyNewest=useRef<Message|null>(null);
  function setNewerHistory(value:boolean){historyNewer.current=value;setHistoryHasNewer(value);}
  const olderHistoryAnchor=useRef<{id:string;top:number}|null>(null);
  const [photoPreviews,setPhotoPreviews]=useState<Record<string,string|null>>({});
  const photoPreviewRequests=useRef(new Set<string>());
  const photoPreviewAttempts=useRef(new Map<string,number>());
  const photoPreviewRetryTimers=useRef(new Map<string,number>());
  const [photoPreviewRetry,setPhotoPreviewRetry]=useState(0);
  function retryPhotoPreview(path:string){
    photoPreviewRequests.current.delete(path);
    if((photoPreviewAttempts.current.get(path)||0)>=3||photoPreviewRetryTimers.current.has(path))return;
    const timer=window.setTimeout(()=>{
      photoPreviewRetryTimers.current.delete(path);
      setPhotoPreviewRetry(value=>value+1);
    },10000);
    photoPreviewRetryTimers.current.set(path,timer);
  }
  const activePreviewUser=useRef('');
  activePreviewUser.current=user?.id||'';
  const messagesById=useMemo(()=>new Map(messages.map(m=>[m.id,m])),[messages]);
  const [latest, setLatest] = useState<Record<string, Message>>({});
  const [hydratedOwner,setHydratedOwner]=useState<string|null>(null);
  const [unread, setUnread] = useState<Record<string, number>>({});
  const recentMessagesRef=useRef<Message[]>([]);
  const pwaInboxSummary=useRef<{owner:string;lastIncoming:Record<string,string>}|null>(null);
  const [typing, setTyping] = useState(false);
  const [peerRecording, setPeerRecording] = useState(false);
  const serverDeleted=useRef(new Set<string>());
  useEffect(()=>{serverDeleted.current.clear();},[user?.id]);
  const [peerActivity,setPeerActivity]=useState<{chat:string;kind:string;until:number}|null>(null);
  const activitySupported=useRef(false),activityLast=useRef({chat:'',kind:'',at:0});
  const activityWriteQueue=useRef<Promise<void>>(Promise.resolve());
  useEffect(()=>{let live=true;activitySupported.current=false;if(supabase&&user)void supabase.rpc('connect_unified_capabilities').then(({data})=>{if(live)activitySupported.current=data?.activity===1;});return()=>{live=false;};},[user?.id]);
  const [conversationStateRows,setConversationStateRows]=useState<{owner:string;rows:ConversationStateRow[]}>({owner:'',rows:[]});
  const stateRowsRef=useRef(conversationStateRows);
  const [peerStates, setPeerStates] = useState<Record<string,{delivered:string|null;read:string|null}>>({});
  const [presence, setPresence] = useState<Record<string,{last_seen_at:string|null;online_until:string|null}>>({});
  const [clock, setClock] = useState(Date.now());
  const [draft, setDraft] = useState('');
  const [attachmentUrls, setAttachmentUrls] = useState<Record<string,string>>({});
  function imageInChat(path:string):string|undefined {
    const preview=photoPreviews[path];
    if(!supportsPhotoPreview(path))return attachmentUrls[path];
    if(preview===undefined)return undefined; // Do not download a 10MB original while locating its thumb.
    if(isNativeMediaRuntime()&&preview===null)return undefined;
    return preview||attachmentUrls[path];
  }
  const failedPhotoPreview=(path:string)=>{
    setPhotoPreviews(prev=>({...prev,[path]:null}));
    retryPhotoPreview(path);
  };

  const [mediaViewer, setMediaViewer] = useState<{url:string;path:string;name:string;kind:'image'|'video'} | null>(null);
  const mediaTouchStart = useRef<{x:number;y:number}|null>(null);
  const [savingMedia, setSavingMedia] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [pendingFiles,setPendingFiles]=useState<File[]>([]);
  const [videoNoteOpen,setVideoNoteOpen]=useState(false);
  const [recording, setRecording] = useState(false);
  useEffect(()=>{if(!user?.id)return;const release=installMediaCache(user.id, source=>refreshMediaUrl(source,true));return()=>{signedMediaLinks.clear(user.id);release();};},[user?.id]);
  useEffect(()=>{releaseHistoryMemory();return releaseHistoryMemory;},[user?.id]);
  useEffect(()=>{
    if(!user?.id||!supabase)return;const controller=new AbortController();
    const timer=window.setTimeout(()=>void warmOwnProfileLibraries(supabase!,user.id,mediaUrl,controller.signal),1200);
    return()=>{controller.abort();window.clearTimeout(timer);};
  },[user?.id]);
  useEffect(()=>{
    if(!user?.id||!supabase||!activeChat)return;
    const chat=conversations.find(x=>x.id===activeChat);if(!chat)return;
    const peer=chat.user_a===user.id?chat.user_b:chat.user_a,controller=new AbortController();
    const timer=window.setTimeout(()=>void warmPeerProfileLibraries(supabase!,user.id,peer,mediaUrl,controller.signal),800);
    return()=>{controller.abort();window.clearTimeout(timer);};
  },[user?.id,activeChat,conversations]);

  const [recordSeconds, setRecordSeconds] = useState(0);
  const attachmentInput = useRef<HTMLInputElement | null>(null);
  const filePickerOpenedAt=useRef(0);
  useEffect(()=>{
    const input=attachmentInput.current;
    if(!input)return;
    const cancelFileSelection=()=>setFilePickerOpen(false);
    input.addEventListener('cancel',cancelFileSelection);
    return()=>input.removeEventListener('cancel',cancelFileSelection);
  },[activeChat]);
  useEffect(()=>{
    if(!filePickerOpen)return;
    // Some iOS file pickers do not fire cancel. Regaining focus ends the indicator.
    const onFocus=()=>{if(Date.now()-filePickerOpenedAt.current>800)window.setTimeout(()=>setFilePickerOpen(false),150);};
    window.addEventListener('focus',onFocus);
    return()=>window.removeEventListener('focus',onFocus);
  },[filePickerOpen]);
  const mediaRecorder = useRef<MediaRecorder | null>(null);
  const audioChunks = useRef<Blob[]>([]);
  const recordingStream = useRef<MediaStream | null>(null);
  const recordInterval = useRef<number | null>(null);
  const recordingChat = useRef<string | null>(null);
  const recordingStarted = useRef(0);
  const recordingFinalizing = useRef(false);
  const recordingSend = useRef<((send:boolean)=>void)|null>(null);
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [editing, setEditing] = useState<Message | null>(null);
  const [menuMessage, setMenuMessage] = useState<Message | null>(null);
  const [chatActions, setChatActions] = useState(false);
  const [listActions, setListActions] = useState<string | null>(null);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [chatSearchOpen, setChatSearchOpen] = useState(false);
  const [chatQuery, setChatQuery] = useState('');
  const [searchPosition, setSearchPosition] = useState(0);
  const [forwardIds, setForwardIds] = useState<string[]>([]);
  const [hiddenMessages, setHiddenMessages] = useState<string[]>([]);
  const listHold = useRef<{timer:number|null,x:number,y:number,opened:boolean}|null>(null);
  const [menuTop, setMenuTop] = useState(150);
  const [menuSide, setMenuSide] = useState<'left'|'right'>('left');
  const [swipe, setSwipe] = useState<{ id: string; offset: number } | null>(null);
  const [search, setSearch] = useState('');
  const [frame, setFrame] = useState<{ height: number; top: number } | null>(null);
  const androidBackHandler=useRef<()=>void>(()=>{});
  androidBackHandler.current=()=>{
    if(mediaViewer){setMediaViewer(null);return;}
    if(crop){closeCrop();return;}
    if(videoNoteOpen){setVideoNoteOpen(false);return;}
    if(stickerPicker){setStickerPicker(false);return;}
    if(menuMessage){setMenuMessage(null);return;}
    if(chatActions){setChatActions(false);return;}
    if(forwardIds.length){setForwardIds([]);return;}
    if(selectionMode){setSelectionMode(false);setSelectedIds([]);return;}
    if(chatSearchOpen){setChatSearchOpen(false);setChatQuery('');return;}
    if(recording){finishRecording(false);return;}
    if(profileMediaOpen){setProfileMediaOpen(null);return;}
    if(profileView){setProfileView(null);return;}
    if(activeChat){exitChat();return;}
    if(settingsPage!=='home'){setSettingsPage('home');return;}
    if(tab!=='chats'){switchTab('chats');return;}
    void window.ConnectNative?.request('navigation:exit').catch(()=>{});
  };
  useEffect(()=>{
    const back=()=>androidBackHandler.current();
    window.addEventListener('connect:android-back',back);
    return()=>window.removeEventListener('connect:android-back',back);
  },[]);

  const shellRef = useRef<HTMLDivElement | null>(null);
  const bindPwaDockDrag = useCallback((dock: HTMLElement | null) => {
    if (!dock || !globalThis.CSS?.supports('selector(:has(*))')) return;
    return enablePwaDockDrag(dock);
  }, []);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  type ViewportAnchor = {chatId:string;items:{id:string;top:number}[];bottom:boolean};
  const viewportAnchor = useRef<ViewportAnchor | null>(null);
  const savedChatAnchors = useRef<Record<string,ViewportAnchor>>({});
  const anchorPersistedAt=useRef(0);
  const visibilityFilter = useRef({hiddenMessages,clearedChats});
  visibilityFilter.current = {hiddenMessages,clearedChats};
  function captureChatAnchor() {
    const root = scrollRef.current;
    const chatId = activeChatRef.current;
    if (!root || !chatId || chatPositionedRef.current !== chatId) return;
    const bounds = root.getBoundingClientRect();
    const items:{id:string;top:number}[]=[];
    const nodes=root.querySelectorAll<HTMLElement>('.message-day-group[id]');
    // Ordered rows allow logarithmic viewport lookup. Avoid reading hundreds
    // of layout boxes on every scroll frame in a long conversation.
    const findBoundary=(y:number,bottom:boolean)=>{
      let low=0,high=nodes.length;
      while(low<high){const mid=(low+high)>>>1,rect=nodes[mid].getBoundingClientRect();
        if(bottom?rect.bottom<=y:rect.top<y)low=mid+1;else high=mid;}
      return low;
    };
    const first=findBoundary(bounds.top,true),last=findBoundary(bounds.bottom,false)-1;
    for(let i=first;i<Math.min(first+4,nodes.length);i++){
      items.push({id:nodes[i].id,top:nodes[i].getBoundingClientRect().top-bounds.top});
    }
    const value={chatId,items,bottom:root.scrollHeight-root.clientHeight-root.scrollTop < 24};
    viewportAnchor.current=value; savedChatAnchors.current[chatId]=value;
    if (user?.id && Date.now()-anchorPersistedAt.current>1000) try {
      anchorPersistedAt.current=Date.now();
      sessionStorage.setItem('connect-reading-anchor:'+user.id+':'+chatId,JSON.stringify(value));
    } catch {}
    return {nodes,bounds,first,last};
  }
  function restoreChatAnchor() {
    const root=scrollRef.current, anchor=viewportAnchor.current;
    if (!root || !anchor || anchor.chatId!==activeChatRef.current || chatPositionedRef.current!==anchor.chatId) return;
    if (anchor.bottom) root.scrollTop=root.scrollHeight;
    else for (const saved of anchor.items) {
      const node=document.getElementById(saved.id);
      if (!node || !root.contains(node)) continue;
      root.scrollTop += node.getBoundingClientRect().top-root.getBoundingClientRect().top-saved.top;
      break;
    }
  }
  const [chatReadingEntry, setChatReadingEntry] = useState<ChatReadingEntry | null>(null);
  const [showChatJump, setShowChatJump] = useState(false);
  const chatPositionedRef = useRef<string | null>(null);
  const scrollCheckFrame = useRef<number | null>(null);
  const readReceiptTimer=useRef<number|null>(null);
  const pendingReadReceipt=useRef<{id:string;iso:string}|null>(null);
  const readSyncPending=useRef<Record<string,string>>({});
  const readSyncBusy=useRef<Record<string,boolean>>({});
  function flushVisibleRead(){
    if(readReceiptTimer.current!==null)clearTimeout(readReceiptTimer.current);
    readReceiptTimer.current=null;
    const pending=pendingReadReceipt.current;pendingReadReceipt.current=null;
    if(pending)void markRead(pending.id,pending.iso);
  }
  function queueVisibleRead(id:string,iso:string){
    const pending=pendingReadReceipt.current;
    if(!pending||pending.id!==id||pending.iso<iso)pendingReadReceipt.current={id,iso};
    if(readReceiptTimer.current===null)readReceiptTimer.current=window.setTimeout(flushVisibleRead,200);
  }
  useEffect(()=>()=>{
    if(readReceiptTimer.current!==null)clearTimeout(readReceiptTimer.current);
    readReceiptTimer.current=null;pendingReadReceipt.current=null;
  },[activeChat,user?.id]);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const gesture = useRef<Gesture | null>(null);
  const suppressMessageClick=useRef(0);
  const activeChatRef = useRef<string | null>(null);
  const readCache = useRef<Record<string, string>>({});
  const deliveredCache = useRef<Record<string, string>>({});
  const lastKeypress = useRef(0); const lastTypingSent = useRef(0);
  const previousLast = useRef(''); const stickToBottom = useRef(true);
  const invited = typeof window !== 'undefined' && /type=(invite|recovery)/.test(window.location.hash + window.location.search);

  useEffect(() => {
    try {
      if (localStorage.getItem('connect-theme') === 'light') setTheme('light');
      const storedScene = localStorage.getItem('connect-visual-scene');
      if (VISUAL_SCENES.some(item => item.id === storedScene)) setVisualScene(storedScene as VisualScene);
    } catch { /* Private browsing */ }
  }, []);
  useEffect(() => {
    try {
      const color = localStorage.getItem('connect-accent');
      if (color && /^#[0-9a-f]{6}$/i.test(color)) setAccent(color);
      const packs = JSON.parse(localStorage.getItem('connect-sticker-packs') || 'null');
      if (Array.isArray(packs)) setEnabledPacks(STICKER_PACKS.map(p=>p.id).filter(id=>packs.includes(id)));
      const favorites = JSON.parse(localStorage.getItem('connect-sticker-favorites') || '[]');
      if (Array.isArray(favorites)) setStickerFavorites(favorites.filter((x): x is string => typeof x === 'string').slice(0,100));
      const recent = JSON.parse(localStorage.getItem('connect-sticker-recent') || '[]');
      if (Array.isArray(recent)) setStickerRecent(recent.filter((x): x is string => typeof x === 'string').slice(0,30));
    } catch { /* storage unavailable */ }
    void loadWallpaper().then(setWallpaper).catch(()=>{});
  }, []);
  function changeAccent(color: string) {
    if (!/^#[0-9a-f]{6}$/i.test(color)) return;
    setAccent(color); try { localStorage.setItem('connect-accent', color); } catch {}
  }
  function togglePack(id: StickerPackId) {
    setEnabledPacks(prev=>{const next=prev.includes(id)?prev.filter(x=>x!==id):[...prev,id];try{localStorage.setItem('connect-sticker-packs',JSON.stringify(next));}catch{}return next;});
  }
  function toggleFavorite(key: string) {
    setStickerFavorites(prev=>{const next=prev.includes(key)?prev.filter(x=>x!==key):[key,...prev].slice(0,100);try{localStorage.setItem('connect-sticker-favorites',JSON.stringify(next));}catch{}return next;});
  }
  async function changeWallpaper(file: File) {
    if (!file.type.startsWith('image/') || file.size>12*1024*1024) {setNotice('Выберите изображение до 12 МБ');return;}
    try { const url=await saveWallpaper(file);setWallpaper(url);setNotice('Фон чатов сохранён на этом устройстве'); }
    catch {setNotice('Не удалось сохранить фон. Попробуйте изображение поменьше');}
  }
  async function removeWallpaper() {await clearWallpaper();setWallpaper(null);}
  function clearLocalPreferences() {
    if (!window.confirm('Сбросить оформление, избранные стикеры и фон на этом устройстве? Переписки на сервере останутся.')) return;
    for (const key of ['connect-theme','connect-visual-scene','connect-accent','connect-sticker-packs','connect-sticker-favorites','connect-sticker-recent']) try{localStorage.removeItem(key);}catch{}
    setTheme('dark');setVisualScene('waves');setAccent('#087dff');setEnabledPacks(STICKER_PACKS.map(p=>p.id));setStickerFavorites([]);setStickerRecent([]);
    void removeWallpaper();setNotice('Локальные настройки сброшены');
  }
  async function exportChats() {
    if (!supabase || !user || busy) return;
    setBusy(true);
    try {
      const ids=conversations.filter(c=>c.user_a===user.id||c.user_b===user.id).map(c=>c.id);
      if (!ids.length){setNotice('Нет переписок для экспорта');return;}
      const all:Message[]=[];
      for (let offset=0;offset<50000;offset+=500) {
        const {data,error}=await supabase.from('messages').select(MESSAGE_COLUMNS).in('conversation_id',ids).order('created_at',{ascending:true}).range(offset,offset+499);
        if (error) throw error;
        all.push(...(data||[]) as Message[]);
        if (!data || data.length<500) break;
      }
      const payload={exported_at:new Date().toISOString(),account_id:user.id,conversations,messages:all};
      const blob=new Blob([JSON.stringify(payload,null,2)],{type:'application/json'});
      const url=URL.createObjectURL(blob);const link=document.createElement('a');link.href=url;link.download='connect-chats-export.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
      if(all.length>=50000)setNotice('Экспорт ограничен 50 000 сообщений');
    } catch {setNotice('Не удалось экспортировать переписки');}
    finally {setBusy(false);}
  }
  async function sendSticker(pack: StickerPackId, id: string) {
    if (!supabase || !user || !activeChat || busy) return;
    const body=stickerBody(pack,id);if (!stickerFromBody(body)) return;
    setBusy(true);setNotice('');
    const {data,error}=await supabase.from('messages').insert({conversation_id:activeChat,sender_id:user.id,body,reply_to:replyTo?.id||null}).select(MESSAGE_COLUMNS).single();
    setBusy(false);
    if (error || !data){setNotice('Не удалось отправить стикер: '+(error?.message||'Ошибка'));return;}
    setReplyTo(null);setStickerPicker(false);
    const key=pack+':'+id;
    setStickerRecent(prev=>{const next=[key,...prev.filter(x=>x!==key)].slice(0,30);try{localStorage.setItem('connect-sticker-recent',JSON.stringify(next));}catch{}return next;});
    const m=data as Message;setMessages(prev=>prev.some(x=>x.id===m.id)?prev:[...prev,m]);setLatest(prev=>({...prev,[activeChat]:m}));
    requestAnimationFrame(()=>{if(scrollRef.current)scrollRef.current.scrollTop=scrollRef.current.scrollHeight;});
  }
  function changeTheme(next: 'dark' | 'light') { setTheme(next); try { localStorage.setItem('connect-theme', next); } catch { /* no storage */ } }
  function changeVisualScene(next: VisualScene) {
    setVisualScene(next);
    try { localStorage.setItem('connect-visual-scene', next); } catch { /* Private browsing */ }
  }

  // The visual viewport shrinks when the iPhone keyboard appears. Keep the composer
  // inside it instead of moving the entire page (which caused the previous iOS bug).
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const update = () => {
      const native = (window as Window & {__CONNECT_ANDROID_VIEWPORT__?:{height:number;top:number}}).__CONNECT_ANDROID_VIEWPORT__;
      setFrame(native && Number.isFinite(native.height) && native.height > 0 ? {height:native.height,top:0} : {height:vv.height,top:vv.offsetTop});
    };
    window.addEventListener('connect:android-viewport', update);
    update(); vv.addEventListener('resize', update); vv.addEventListener('scroll', update);
    window.addEventListener('orientationchange', update);
    return () => { window.removeEventListener('connect:android-viewport',update);vv.removeEventListener('resize', update); vv.removeEventListener('scroll', update); window.removeEventListener('orientationchange', update); };
  }, []);
  useEffect(() => { activeChatRef.current = activeChat; }, [activeChat]);
  useEffect(() => {
    if (!user) { setClearedChats({}); return; }
    try { const raw=localStorage.getItem('connect-cleared-chats:'+user.id); setClearedChats(raw?JSON.parse(raw):{}); } catch { setClearedChats({}); }
  }, [user?.id]);

  useEffect(() => { setDirectoryReady(false); }, [user?.id]);

  const denyPrivateAccess = useCallback(() => {
    verifiedSessionRef.current = false;
    setConnectionStatus('online');
    setUser(null);setSetup(false);setAuthGate('denied');setLoading(false);
    setActiveChat(null);setProfileView(null);setMessages([]);
    setConversations([]);setProfiles([]);setAvatarUrls({});
    setLatest({});setUnread({});setAdmin(false);setSettingsPage('home');
    setMediaViewer(null);setMenuMessage(null);setForwardIds([]);
    setVideoNoteOpen(false);setCrop(null);setProfileMediaOpen(null);
  },[]);

  // The only path to the authenticated UI is a live, server-verified Supabase session.
  const verifyAuth = useCallback(async () => {
    if (!supabase) { setUser(null); setAuthGate('denied'); setLoading(false); return; }
    const sequence = ++authSequence.current;
    if(locallyLoggedOut()){
      if(loginInProgress.current)return;
      clearStoredConnectAuth();
      denyPrivateAccess();
      return;
    }
    // Recheck a running chat silently; never use startup loading for periodic auth.
    if (!verifiedSessionRef.current) { setAuthGate('checking'); setLoading(true); }
    // The network state is only a hint; a fresh boot still requires server verification.
    if (navigator.onLine === false) {
      if (verifiedSessionRef.current) setConnectionStatus('offline');
      else { setUser(null); setAuthGate('offline'); setLoading(false); }
      return;
    }
    let timer:ReturnType<typeof setTimeout> | undefined;
    let serverUnavailable = false;
    let controller:AbortController | undefined;
    try {
      const {data,error} = await Promise.race([
        supabase.auth.getSession(),
        new Promise<never>((_,reject) => { timer=setTimeout(()=>reject(new Error('SESSION_CHECK_TIMEOUT')),12000); }),
      ]);
      if (sequence !== authSequence.current) return;
      if (error && !data.session) {
        const code = error.name || '';
        if (code !== 'AuthSessionMissingError' && code !== 'AuthApiError') throw error;
      }
      const session = data.session;
      if (!session?.access_token) {
        clearStoredConnectAuth();
        denyPrivateAccess();
        void Promise.resolve().then(()=>window.__connectPrepareSession?.(null)).catch(()=>{});
        return;
      }
      controller = new AbortController();
      if(timer)clearTimeout(timer);
      timer=setTimeout(()=>controller?.abort(),12000);
      const clientInfo=androidAccountClientInfo((window as Window & {readonly __CONNECT_CLIENT_INFO__?:unknown}).__CONNECT_CLIENT_INFO__);
      const response = await fetch('/api/auth/verify', {
        method:'GET',credentials:'same-origin',cache:'no-store',
        headers:{Authorization:`Bearer ${session.access_token}`,...(clientInfo?{'X-Connect-Client-Info':clientInfo}:{})},signal:controller.signal,
      }).catch((error:unknown)=>{serverUnavailable=true;throw error;});
      if (sequence !== authSequence.current) return;
      if (response.status === 401 || response.status === 403) {
        clearStoredConnectAuth();
        denyPrivateAccess();
        void Promise.resolve().then(()=>window.__connectPrepareSession?.(null)).catch(()=>{});
        return;
      }
      if (!response.ok) {
        serverUnavailable = response.status===429 || response.status>=500;
        throw new Error('SESSION_SERVER_UNAVAILABLE');
      }
      const result = await response.json();
      if (!result?.ok || result.userId !== session.user.id) {
        clearStoredConnectAuth(); denyPrivateAccess();
        void Promise.resolve().then(()=>window.__connectPrepareSession?.(null)).catch(()=>{});
        return;
      }
      if (sequence !== authSequence.current) return;
      await window.__connectPrepareSession?.(session);
      if (sequence !== authSequence.current) return;
      verifiedSessionRef.current = true;
      setConnectionStatus('online');
      setUser(session.user); setAuthGate('verified'); setLoading(false);
      setAdmin(result.admin===true);
      if (invited || passwordRecoveryPending.current) setSetup(true);
      passwordRecoveryPending.current=false;
    } catch (error) {
      if (sequence === authSequence.current) {
        // Only genuine transport/timeout failures may keep a previously verified UI mounted.
        const transient = serverUnavailable || (error instanceof Error && (
          error.message==='SESSION_CHECK_TIMEOUT' || error.name==='AbortError' ||
          error.name==='AuthRetryableFetchError'
        ));
        if (verifiedSessionRef.current && transient) {
          setConnectionStatus('reconnecting');
        } else {
          verifiedSessionRef.current = false;
          setUser(null); setAuthGate('offline'); setLoading(false);
        }
      }
    } finally {if(timer)clearTimeout(timer);controller?.abort();}
  },[invited,denyPrivateAccess]);

  useEffect(() => {
    if(!supabase){setAuthGate('denied');setLoading(false);return;}
    let active=true;
    const {data:{subscription}}=supabase.auth.onAuthStateChange((event,session)=>{
      if(!active)return;
      if(event==='SIGNED_OUT'||!session){
        // CONNECT_PWA_LOGOUT_SESSION_RECOVERY_20261117
        ++authSequence.current;
        denyPrivateAccess();
        void Promise.resolve().then(()=>window.__connectPrepareSession?.(null)).catch(()=>{});
      } else if(event==='INITIAL_SESSION'||event==='SIGNED_IN'||event==='TOKEN_REFRESHED'||event==='USER_UPDATED'||event==='PASSWORD_RECOVERY'){
        if(event==='PASSWORD_RECOVERY')passwordRecoveryPending.current=true;
        // Supabase auth callbacks must not await other auth methods synchronously.
        queueMicrotask(()=>{if(active)void verifyAuth();});
      }
    });
    void verifyAuth();
    const onOffline=()=>{
      ++authSequence.current;
      if(verifiedSessionRef.current) { setConnectionStatus('offline'); return; }
      setUser(null);setAuthGate('offline');setLoading(false);
    };
    const onReturn=()=>{
      if(document.visibilityState!=='visible')return;
      if(navigator.onLine!==false) setConnectionStatus(s=>s==='offline'?'reconnecting':s);
      void verifyAuth();
    };
    window.addEventListener('offline',onOffline);
    window.addEventListener('online',onReturn);
    window.addEventListener('focus',onReturn);
    window.addEventListener('pageshow',onReturn);
    document.addEventListener('visibilitychange',onReturn);
    const timer=window.setInterval(onReturn,60000);
    return ()=>{
      active=false;++authSequence.current;subscription.unsubscribe();
      window.removeEventListener('offline',onOffline);
      window.removeEventListener('online',onReturn);
      window.removeEventListener('focus',onReturn);
      window.removeEventListener('pageshow',onReturn);
      document.removeEventListener('visibilitychange',onReturn);
      window.clearInterval(timer);
    };
  },[verifyAuth,denyPrivateAccess]);

  // Re-register the current FCM token after login or token rotation, not only
  // when the user manually opens the notification settings screen.
  useEffect(() => {
    if(!supabase || !user || !window.ConnectAndroid) return;
    let cancelled=false;
    void supabase.auth.getSession().then(({data})=>{
      if(!cancelled && data.session?.user.id===user.id && data.session.access_token)
        window.ConnectAndroid?.register(data.session.access_token);
    }).catch(()=>{});
    return ()=>{cancelled=true;};
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[user?.id]);

  async function authenticatedRequest(path:string,body?:object){
    if(!supabase)throw new Error('Нет соединения');
    const {data:{session}}=await supabase.auth.getSession();
    if(!session)throw new Error('Сначала войдите в аккаунт');
    const res=await fetch(path,{method:body?'POST':'GET',headers:{Authorization:`Bearer ${session.access_token}`,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
    const json=await res.json().catch(()=>({error:'Ошибка ответа сервера'}));
    if(!res.ok)throw new Error(json.error||'Ошибка сервера');
    return json;
  }
  const stickerCatalogEpoch=useRef(0);
  const stickerVisibilityRefreshedAt=useRef(0);
  const stickerPriority=useRef<Set<string>>(new Set());
  const [stickerCatalogReady,setStickerCatalogReady]=useState(false);
  // A referenced personal sticker can be readable through a sent message even
  // when the recipient cannot enumerate its owner's private sticker pack.
  const [stickerUnavailableIds,setStickerUnavailableIds]=useState<string[]>([]);
  const stickerLookupAt=useRef<Map<string,number>>(new Map());
  useEffect(()=>{
    const ids=new Set<string>();
    for(const m of messages){
      const found=m.body.match(/^\[\[connect-custom-sticker:([0-9a-f-]{36})\]\]$/);
      if(found)ids.add(found[1]);
    }
    stickerPriority.current=ids;
  },[messages]);
  useEffect(()=>{stickerCatalogEpoch.current++;stickerLookupAt.current.clear();setStickerUnavailableIds([]);setStickerCatalogReady(false);setCustomStickerUrls({});},[user?.id]);
  const loadCustomStickers=useCallback(async()=>{
    if(!supabase||!user)return;
    const epoch=++stickerCatalogEpoch.current;
    const viewer=user.id;
    const packs=await supabase.from('connect_sticker_packs').select('id,name,emoji,owner_id,is_public,created_at').order('created_at',{ascending:false});
    if(epoch!==stickerCatalogEpoch.current||packs.error)return;
    const list=(packs.data||[]) as CustomPack[];
    setCustomPacks(list);
    if(!list.length){setCustomStickers([]);setCustomStickerUrls({});setStickerCatalogReady(true);return;}
    const stickers=await supabase.from('connect_stickers').select('id,pack_id,name,storage_path,position').in('pack_id',list.map(p=>p.id)).order('position');
    if(epoch!==stickerCatalogEpoch.current||stickers.error)return;
    const items=(stickers.data||[]) as CustomSticker[];
    setCustomStickers(items);
    setStickerCatalogReady(true);
    // Prioritize stickers referenced by the open history. Do not wait for
    // hundreds of Storage signing requests before presenting any of them.
    const queue=[...items].sort((a,b)=>Number(stickerPriority.current.has(b.id))-Number(stickerPriority.current.has(a.id)));
    let cursor=0;
    const worker=async()=>{
      while(epoch===stickerCatalogEpoch.current&&cursor<queue.length){
        const st=queue[cursor++];
        const identity='/storage/v1/object/sign/connect-stickers/'+st.storage_path;
        try {
          const local=await resolveCachedMedia(identity,viewer);
          if(epoch!==stickerCatalogEpoch.current)return;
          if(isCachedMediaUrl(local)){
            setCustomStickerUrls(prev=>prev[st.id]===local?prev:{...prev,[st.id]:local});
            continue;
          }
          const {data}=await supabase!.storage.from('connect-stickers').createSignedUrl(st.storage_path,3600);
          if(epoch!==stickerCatalogEpoch.current)return;
          if(!data?.signedUrl)continue;
          const signed=mediaUrl(data.signedUrl);
          // CONNECT_ANDROID_STICKER_OFFLINE_FIRST_20261117: download at most once
          // for this account/path, then display the local Blob instead of a network URL.
          await prefetchStickerWebp(signed,viewer);
          if(epoch!==stickerCatalogEpoch.current)return;
          const cached=await resolveCachedMedia(identity,viewer);
          if(epoch!==stickerCatalogEpoch.current)return;
          const source=isCachedMediaUrl(cached)?cached:signed;
          setCustomStickerUrls(prev=>prev[st.id]===source?prev:{...prev,[st.id]:source});
        }catch{/* Retry on next login/visibility refresh; never expose private packs. */}
      }
    };
    await Promise.all(Array.from({length:Math.min(4,queue.length)},()=>worker()));
  },[user?.id]);
  useEffect(()=>{void loadCustomStickers()},[loadCustomStickers]);
  // CONNECT_ANDROID_REFERENCED_STICKER_RECOVERY_20261116
  // The pack catalog is deliberately RLS-filtered. Resolve only IDs already
  // present in the user's received chat messages, never browse private packs.
  useEffect(()=>{
    const client=supabase,owner=user?.id;
    if(!client||!owner||!stickerCatalogReady)return;
    const current=Date.now();
    const known=new Set(customStickers.map(st=>st.id));
    const missing=[...stickerPriority.current].filter(id=>
      !known.has(id)&&current-(stickerLookupAt.current.get(id)||0)>=20000
    ).slice(0,24);
    if(!missing.length)return;
    for(const id of missing)stickerLookupAt.current.set(id,current);
    let alive=true;
    void (async()=>{
      const {data,error}=await client.from('connect_stickers')
        .select('id,pack_id,name,storage_path,position').in('id',missing);
      if(!alive||error)return;
      const found=(data||[]) as CustomSticker[];
      const foundIds=new Set(found.map(st=>st.id));
      const urls=await Promise.all(found.map(async st=>{
        try{
          const identity='/storage/v1/object/sign/connect-stickers/'+st.storage_path;
          const local=await resolveCachedMedia(identity,owner);
          if(isCachedMediaUrl(local))return [st.id,local] as const;
          const {data:signed}=await client.storage.from('connect-stickers').createSignedUrl(st.storage_path,3600);
          if(!signed?.signedUrl)return null;
          const url=mediaUrl(signed.signedUrl);
          await prefetchStickerWebp(url,owner);
          if(!alive)return null;
          const cached=await resolveCachedMedia(identity,owner);
          return [st.id,isCachedMediaUrl(cached)?cached:url] as const;
        }catch{return null;}
      }));
      if(!alive)return;
      setStickerUnavailableIds(prev=>[...new Set([...prev.filter(id=>!foundIds.has(id)),...missing.filter(id=>!foundIds.has(id))])].slice(-150));
      if(found.length)setCustomStickers(prev=>{
        const byId=new Map(prev.map(st=>[st.id,st]));
        for(const st of found)byId.set(st.id,st);
        return [...byId.values()];
      });
      if(urls.some(Boolean))setCustomStickerUrls(prev=>{
        const next={...prev};
        for(const entry of urls)if(entry)next[entry[0]]=entry[1];
        return next;
      });
    })();
    return()=>{alive=false;};
  },[messages,stickerCatalogReady,customStickers,user?.id]);
  async function createCustomPack(){
    if(!supabase||!user||!packName.trim()||busy)return;
    setBusy(true);
    const {error}=await supabase.from('connect_sticker_packs').insert({name:packName.trim().slice(0,60),emoji:packEmoji.slice(0,8)||'🎨',owner_id:user.id,is_public:packPublic});
    setBusy(false);if(error)setNotice('Не удалось создать набор: '+error.message);else{setPackName('');await loadCustomStickers();setNotice('Набор создан');}
  }
  async function convertStickerOnServer(file:File):Promise<Blob>{
    if(!supabase||!supabaseUrl||!supabaseKey)throw new Error('Нет соединения с сервером');
    const {data:{session},error}=await supabase.auth.getSession();
    if(error||!session?.access_token)throw new Error('Войдите в Connect для загрузки стикера');
    // FIX4 sends the actual File bytes through the existing authenticated proxy.
    // The previous functions.invoke({body:file}) reached Supabase as 0 bytes on iOS.
    return convertStickerWebpOnServer(file,{
      endpoint:supabaseUrl+'/functions/v1/connect-sticker-webp-convert',
      accessToken:session.access_token,
      apiKey:supabaseKey,
      transport:supabaseFetch,
    });
  }
  async function uploadCustomStickers(packId:string,files:File[]){ // CONNECT_PWA_STICKER_PICKER_IOS_FIX_20261115
    if(!supabase||!user||!packId||!files.length||busy)return;
    const pack=customPacks.find(p=>p.id===packId);
    if(!pack||pack.owner_id!==user.id)return;
    setBusy(true);
    setNotice('Обрабатываю '+Math.min(files.length,30)+' стикер(ов)…');
    try{
      for(const file of files.slice(0,30)){
        const prepared=await prepareStickerFile(file,convertStickerOnServer);
        const ext=prepared.type==='image/gif'?'gif':'webp';
        const path=`${user.id}/${pack.id}/${crypto.randomUUID()}.${ext}`;
        const uploaded=await supabase.storage.from('connect-stickers')
          .upload(path,prepared,{contentType:prepared.type,upsert:false});
        if(uploaded.error)throw uploaded.error;
        const saved=await supabase.from('connect_stickers').insert({
          pack_id:pack.id,name:file.name.replace(/\.[^.]+$/,'').slice(0,60),storage_path:path
        });
        if(saved.error){await supabase.storage.from('connect-stickers').remove([path]);throw saved.error;}
      }
      await loadCustomStickers();setNotice('Стикеры добавлены. JPG и PNG сохраняются в WebP.');
    }catch(e){setNotice('Не удалось загрузить: '+(e instanceof Error?e.message:'Ошибка'));}
    finally{setBusy(false);}
  }
  function toggleStickerSelection(id:string){
    setSelectedStickerIds(prev=>prev.includes(id)?prev.filter(x=>x!==id):[...prev,id]);
  }
  async function deleteCustomStickers(items:CustomSticker[]){
    if(!supabase||!user||busy||!items.length)return;
    const ownPackIds=new Set(customPacks.filter(p=>p.owner_id===user.id).map(p=>p.id));
    const chosen=items.filter(st=>ownPackIds.has(st.pack_id));
    if(!chosen.length)return;
    const question=chosen.length===1?'Удалить стикер навсегда из набора?':'Удалить выбранные стикеры навсегда ('+chosen.length+' шт.)?';
    if(!window.confirm(question+' Файлы будут удалены с сервера. Ранее отправленные сообщения останутся в чатах как «Стикер недоступен».'))return;
    setBusy(true);
    try{
      const {data,error}=await supabase.from('connect_stickers').delete()
        .in('id',chosen.map(st=>st.id)).select('id');
      if(error)throw error;
      if((data||[]).length!==chosen.length)throw new Error('Некоторые стикеры не были удалены');
      setSelectedStickerIds([]);
      await loadCustomStickers();
      setNotice('Удалено стикеров: '+chosen.length+'. Файлы удалит серверная очистка не позднее следующего ежедневного запуска.');
    }catch(error){setNotice('Ошибка удаления: '+(error instanceof Error?error.message:String(error)));}
    finally{setBusy(false);}
  }
  async function deleteCustomSticker(st:CustomSticker){await deleteCustomStickers([st]);}
  async function deleteCustomPack(pack:CustomPack){
    if(!supabase||!user||busy||pack.owner_id!==user.id||!window.confirm(`Удалить набор «${pack.name}» со всеми стикерами? Файлы будут очищены на сервере.`))return;
    setBusy(true);
    try{
      const {data,error}=await supabase.from('connect_sticker_packs').delete()
        .eq('id',pack.id).eq('owner_id',user.id).select('id');
      if(error||!data?.length)throw error||new Error('Набор не удалён');
      setEditingStickerPack(null);setSelectedStickerIds([]);setCustomPack('');
      await loadCustomStickers();
      setNotice('Набор удалён. Файлы поставлены в очередь безопасной очистки.');
    }catch(error){setNotice('Ошибка удаления набора: '+(error instanceof Error?error.message:String(error)));}
    finally{setBusy(false);}
  }
  // Convert previously uploaded PNG/JPEG when its owner opens Settings → Stickers.
  // Upload + download-verify + conditional DB path switch; the old path is queued
  // by a database trigger and only removed after the new object is active.
  useEffect(()=>{
    if(!supabase||!user||busy||settingsPage!=='stickers')return;
    const ownPacks=new Set(customPacks.filter(p=>p.owner_id===user.id).map(p=>p.id));
    const candidate=customStickers.find(st=>ownPacks.has(st.pack_id)&&
      /\.(png|jpe?g)$/i.test(st.storage_path)&&!migratedStickerAttempts.current.has(st.id));
    if(!candidate)return;
    migratedStickerAttempts.current.add(candidate.id);
    void (async()=>{
      setBusy(true);
      let freshPath='';
      try{
        const old=await supabase!.storage.from('connect-stickers').download(candidate.storage_path);
        if(old.error||!old.data)throw old.error||new Error('Исходный стикер недоступен');
        const inputType=/\.png$/i.test(candidate.storage_path)?'image/png':'image/jpeg';
        const next=await prepareStickerFile(new File([old.data],candidate.name+'.png',{type:inputType}));
        if(next.type!=='image/webp')throw new Error('Конвертация не создала WebP');
        freshPath=`${user!.id}/${candidate.pack_id}/${crypto.randomUUID()}.webp`;
        const up=await supabase!.storage.from('connect-stickers').upload(freshPath,next,{contentType:'image/webp',upsert:false});
        if(up.error)throw up.error;
        const check=await supabase!.storage.from('connect-stickers').download(freshPath);
        if(check.error||!check.data||check.data.size!==next.size)throw new Error('Не удалось проверить загруженный WebP');
        const update=await supabase!.from('connect_stickers').update({storage_path:freshPath})
          .eq('id',candidate.id).eq('storage_path',candidate.storage_path).select('id');
        if(update.error||update.data?.length!==1)throw update.error||new Error('Стикер изменён на другом устройстве');
        freshPath=''; // The new file is active. Trigger queued the old PNG for server GC.
        await loadCustomStickers();
        setNotice('Старый PNG преобразован в WebP.');
      }catch(error){
        if(freshPath)await supabase!.storage.from('connect-stickers').remove([freshPath]);
        setNotice('Конвертация старого стикера: '+(error instanceof Error?error.message:String(error)));
      }finally{setBusy(false);}
    })();
  },[settingsPage,user?.id,busy,customStickers,customPacks,loadCustomStickers]);
  function customStickerUrl(st:CustomSticker){return customStickerUrls[st.id]||''}
  async function sendCustomSticker(st:CustomSticker){
    if(!supabase||!user||!activeChat||busy)return;
    const savedPack = customPacks.find(pack => pack.id === st.pack_id);
    if(savedPack?.owner_id === user.id && savedPack.name === IOS_FAVORITE_PACK) {
      try {
        const result = await supabase.storage.from('connect-stickers').download(st.storage_path);
        if (result.error || !result.data) throw result.error || new Error('Не удалось загрузить стикер');
        const ext = /\.(png|webp|gif)$/i.exec(st.storage_path)?.[1]?.toLowerCase() || 'png';
        const mime = ext === 'gif' ? 'image/gif' : ext === 'webp' ? 'image/webp' : 'image/png';
        await sendAttachment(new File([result.data], `sticker-${Date.now()}.${ext}`, {type:mime}));
        setStickerPicker(false);
      } catch (error) {
        setNotice('Не удалось отправить стикер: '+(error instanceof Error?error.message:String(error)));
      }
      return;
    }
    setBusy(true);
    const {error}=await supabase.from('messages').insert({conversation_id:activeChat,sender_id:user.id,body:`[[connect-custom-sticker:${st.id}]]`,reply_to:replyTo?.id||null});
    setBusy(false);if(error)setNotice(error.message);else{setStickerPicker(false);setReplyTo(null);}
  }
  async function inviteMember(){
    if(!inviteEmail.trim()||busy)return;
    setBusy(true);setInviteLink('');
    try{const r=await authenticatedRequest('/api/admin/invite',{email:inviteEmail.trim()});setInviteLink(r.link);setNotice('Ссылка создана. Отправьте её приглашённому.');}
    catch(e){setNotice(e instanceof Error?e.message:'Ошибка приглашения');}finally{setBusy(false);}
  }
  async function deleteMyAccount(){
    if(!user||busy)return;
    if(!window.confirm('Удалить аккаунт навсегда? Вы исчезнете из контактов, а отправленные сообщения сохранятся у собеседников под именем «Удалённый пользователь».'))return;
    const answer=window.prompt('Для подтверждения напишите УДАЛИТЬ');
    if(answer!=='УДАЛИТЬ')return;
    const pass=window.prompt('Введите текущий пароль для подтверждения');
    if(!pass)return;
    setBusy(true);
    try{await authenticatedRequest('/api/account/delete',{password:pass});await logout();setNotice('Аккаунт удалён');}
    catch(e){setNotice(e instanceof Error?e.message:'Не удалось удалить аккаунт');}
    finally{setBusy(false);}
  }
  const directoryOwner=useRef(user?.id);directoryOwner.current=user?.id;
  const avatarDirectoryCache=useRef(createAvatarDirectoryCache());
  const directoryInFlight=useRef<{user:string;pending:Promise<void>}|null>(null);
  const loadDirectory = useCallback(async () => {
    if (!supabase || !user) return;
    const viewer=user.id;
    // Focus, Android lifecycle and periodic presence events can overlap. One
    // directory request is enough; keep distinct accounts isolated.
    if(directoryInFlight.current?.user===viewer)return directoryInFlight.current.pending;
    const request=(async()=>{
      const [p,c]=await Promise.all([
        supabase.from('profiles').select('id,display_name,is_blocked,bio,avatar_path,last_seen_at,online_until'),
        supabase.from('conversations').select('id,user_a,user_b,created_at').order('created_at',{ascending:false}),
      ]);
      if(directoryOwner.current!==viewer)return;
      if(!c.error)setConversations((c.data||[]) as Conversation[]);
      setDirectoryReady(true);
      if(!p.error&&!c.error)void readNativeCatalog(viewer,'inbox').then(snapshot=>{
        if(directoryOwner.current===viewer)return writeNativeCatalog(viewer,'inbox',{profiles:p.data||[],conversations:c.data||[]},snapshot.epoch);
      }).catch(()=>{});
      if(p.error)setNotice(p.error.message);
      else{
        const directory=(p.data||[]) as Profile[];
        setProfiles(directory);
        setPresence(Object.fromEntries(directory.map(p=>[p.id,{last_seen_at:p.last_seen_at,online_until:p.online_until}])));
        const avatars=await avatarDirectoryCache.current.resolve(viewer,directory,{
          readCached:path=>resolveCachedStorageFile(viewer,'connect-avatars',path),
          signBatch:async paths=>{
            if(!paths.length)return {};
            const batch=await supabase.storage.from('connect-avatars').createSignedUrls(paths,3600);
            if(batch.error)throw batch.error;
            return Object.fromEntries((batch.data||[]).filter(x=>x.path&&x.signedUrl).map(x=>[x.path!,mediaUrl(x.signedUrl!)]));
          },
          warm:async url=>prefetchCachedMedia(url,viewer),
        });
        if(directoryOwner.current===viewer)setAvatarUrls(old=>{
          const a=Object.keys(old),b=Object.keys(avatars);
          return a.length===b.length&&b.every(k=>old[k]===avatars[k])?old:avatars;
        });
      }
      if(c.error)setNotice(c.error.message);
      else setConversations((c.data||[]) as Conversation[]);
      setDirectoryReady(true);
    })();
    const pending={user:viewer,pending:request};directoryInFlight.current=pending;
    try{await request;}finally{if(directoryInFlight.current===pending)directoryInFlight.current=null;}
  },[user?.id]);
  useEffect(()=>{
    let alive=true;setHydratedOwner(null);setDirectoryReady(false);setActiveChat(null);setProfileView(null);setProfiles([]);setConversations([]);setMessages([]);setLatest({});setAvatarUrls({});setUnread({});readCache.current={};
    if(!user?.id)return;
    void readNativeCatalog<{profiles:Profile[];conversations:Conversation[]}>(user.id,'inbox').then(async snapshot=>{
      if(alive&&snapshot.value){setProfiles(snapshot.value.profiles||[]);setConversations(snapshot.value.conversations||[]);setDirectoryReady(true);
        const localLatest:Record<string,Message>={},localUnread:Record<string,number>={};
        for(const chat of (snapshot.value.conversations||[]).slice(0,8)){
          const saved=await readChatHistory<Message>(user.id,chat.id).catch(()=>null);if(!alive)return;
          if(saved?.messages.length){const rows=saved.messages;localLatest[chat.id]=rows[rows.length-1];localUnread[chat.id]=rows.filter(m=>m.sender_id!==user.id&&m.created_at>saved.readAt).length;if(saved.readAt)readCache.current[chat.id]=saved.readAt;}
        }
        if(alive){setLatest(localLatest);setUnread(localUnread);}

        void Promise.all((snapshot.value.profiles||[]).filter(p=>p.avatar_path).map(async p=>[p.id,await resolveCachedStorageFile(user.id,'connect-avatars',p.avatar_path!)] as const)).then(rows=>{if(alive)setAvatarUrls(Object.fromEntries(rows.filter((r):r is readonly[string,string]=>!!r[1])));});}
    }).catch(()=>{}).finally(()=>{if(alive){setHydratedOwner(user.id);void loadDirectory();}});
    return()=>{alive=false;};
  },[loadDirectory,user?.id]);
  useEffect(()=>{
    if(!user)return;
    const timer=window.setInterval(()=>{if(document.visibilityState==='visible'&&inlineVideoForeground)void loadDirectory()},30000);
    const refresh=()=>{if(document.visibilityState==='visible'){
      void loadDirectory();
      if(Date.now()-stickerVisibilityRefreshedAt.current>10*60*1000){
        stickerVisibilityRefreshedAt.current=Date.now();void loadCustomStickers();
      }
    }};
    document.addEventListener('visibilitychange',refresh);
    return()=>{window.clearInterval(timer);document.removeEventListener('visibilitychange',refresh)};
  },[user?.id,loadDirectory,loadCustomStickers]);

  useEffect(()=>{
    if(!supabase || !user) return;
    let active=true,running=false,desired=inlineVideoForeground&&document.visibilityState==='visible',nextPush=0;
    const owner=new AbortController();
    const pulse=async(online:boolean)=>{
      if(!active||running||navigator.onLine===false)return;
      running=true;const now=new Date();
      try{
        const {error}=await chatSyncDeadline(signal=>supabase.from('profiles').update({
          last_seen_at:now.toISOString(),online_until:online?new Date(now.getTime()+75000).toISOString():now.toISOString()
        }).eq('id',user.id).abortSignal(signal),owner.signal);
        nextPush=Date.now()+(error?15000:40000);
      }catch{nextPush=Date.now()+15000;}
      finally{running=false;if(active&&desired!==online)void pulse(desired);}
    };
    const onVisibility=()=>{desired=inlineVideoForeground&&document.visibilityState==='visible';void pulse(desired);};
    void pulse(desired);
    const interval=window.setInterval(()=>{setClock(Date.now());if(desired&&Date.now()>=nextPush)void pulse(true);},15000);
    document.addEventListener('visibilitychange',onVisibility);
    window.addEventListener('connect:native-lifecycle',onVisibility);
    window.addEventListener('online',onVisibility);
    return()=>{
      active=false;owner.abort();window.clearInterval(interval);document.removeEventListener('visibilitychange',onVisibility);
      window.removeEventListener('connect:native-lifecycle',onVisibility);window.removeEventListener('online',onVisibility);
    };
  },[user?.id]);

  const markDelivered = useCallback(async (id:string, iso:string)=>{
    if(!supabase || !user || document.visibilityState!=='visible')return;
    if(deliveredCache.current[id] && deliveredCache.current[id]>=iso)return;
    deliveredCache.current[id]=iso;
    const {error}=await supabase.from('conversation_user_state').upsert(
      {conversation_id:id,user_id:user.id,last_delivered_at:iso},
      {onConflict:'conversation_id,user_id'}
    );
    if(error){delete deliveredCache.current[id];console.error('Delivery:',error.message);}
  },[user?.id]);

  const markRead = useCallback(async (id: string, iso: string) => {
    if (!supabase || !user || document.visibilityState!=='visible') return;
    readSyncPending.current[id]=readSyncPending.current[id]>iso?readSyncPending.current[id]:iso;
    if(readSyncBusy.current[id])return;
    readSyncBusy.current[id]=true;
    try { while(readSyncPending.current[id]) {
    iso=readSyncPending.current[id];delete readSyncPending.current[id];
    if (readCache.current[id] && readCache.current[id] >= iso) continue;
    readCache.current[id] = iso;
    const inbox=pwaInboxSummary.current;
    const remaining=inbox?.owner===user.id
      ? (inbox.lastIncoming[id] && chatTimeKey(inbox.lastIncoming[id])<=chatTimeKey(iso)?0:null)
      : recentMessagesRef.current.filter(m=>m.conversation_id===id && m.sender_id!==user.id && m.created_at>iso).length;
    if(remaining!==null)setUnread(prev => prev[id]!==remaining ? { ...prev, [id]:remaining } : prev);
    const { error } = await supabase.from('conversation_user_state').upsert(
      { conversation_id: id, user_id: user.id, last_read_at: iso },
      { onConflict: 'conversation_id,user_id' },
    );
    if (error) { delete readCache.current[id]; console.error('Read receipt:', error.message); }
    else {
      window.ConnectAndroid?.dismissConversationNotifications(id,iso);
      navigator.serviceWorker?.controller?.postMessage({type:'CONNECT_READ',userId:user.id,conversationId:id,readAt:iso});
      // A signed-in read receipt also clears Android notifications on other devices.
      const {data:{session}}=await supabase.auth.getSession();
      if(session) void fetch('/api/push/read',{
        method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${session.access_token}`},
        body:JSON.stringify({conversationId:id,readAt:iso})
      }).catch(()=>{});
    }
    }} finally {readSyncBusy.current[id]=false;}
  }, [user?.id]);

  // Android native notifications follow the chat the user is actually viewing.
  useEffect(() => {
    const sync = () => window.ConnectAndroid?.setActiveConversation(
      document.visibilityState === 'visible' && tab === 'chats' && activeChat ? activeChat : ''
    );
    sync();
    document.addEventListener('visibilitychange', sync);
    return () => {
      document.removeEventListener('visibilitychange', sync);
      window.ConnectAndroid?.setActiveConversation('');
    };
  }, [activeChat, tab]);

  const updateActivity=useCallback((id:string,kind:string|null):Promise<void>=>{
    if(!supabase||!user)return Promise.resolve();
    const now=Date.now(),last=activityLast.current;
    if(last.chat===id&&last.kind===(kind||'')&&now-last.at<4000)return Promise.resolve();
    activityLast.current={chat:id,kind:kind||'',at:now};
    const until=kind?new Date(now+activityTtl(kind)).toISOString():null;
    const values:Record<string,unknown>={conversation_id:id,user_id:user.id,typing_until:kind==='typing'?until:null,recording_until:kind==='voice'?until:null};
    if(activitySupported.current){values.activity_kind=kind;values.activity_until=until;}
    // Serialize status writes so a delayed cleanup cannot overwrite the next status.
    const client=supabase;
    const write=activityWriteQueue.current.then(async()=>{
      const {error}=await client.from('conversation_user_state').upsert(values,{onConflict:'conversation_id,user_id'});
      if(error)console.warn('Connect activity update failed:',error.message);
    });
    activityWriteQueue.current=write.catch(()=>{});
    return activityWriteQueue.current;
  },[user?.id]);
  const updateTyping=useCallback((id:string,value:boolean)=>updateActivity(id,value?'typing':null),[updateActivity]);
  const updateRecording=useCallback((id:string,value:boolean)=>updateActivity(id,value?'voice':null),[updateActivity]);
  useEffect(()=>{
    if(!activeChat)return;
    const kind=composerActivity(videoNoteRecording,stickerPicker,filePickerOpen);
    if(!kind)return;
    void updateActivity(activeChat,kind);
    const pulse=setInterval(()=>void updateActivity(activeChat,kind),kind==='file'?25000:4000);
    const hidden=()=>{
      const isVisible=document.visibilityState==='visible';
      // A system file picker can temporarily hide a mobile PWA; keep its short-lived status.
      if(kind==='file' && !isVisible)return;
      void updateActivity(activeChat,isVisible?kind:null);
    };
    document.addEventListener('visibilitychange',hidden);
    return()=>{clearInterval(pulse);document.removeEventListener('visibilitychange',hidden);void updateActivity(activeChat,null);};
  },[activeChat,videoNoteRecording,stickerPicker,filePickerOpen,updateActivity]);
  // Private account state realtime: separate from the seven-second inbox summary.
  // Authorized broadcast delivers changes; REST snapshots reconcile missed rows and deletions.
  useEffect(()=>{
    if(!supabase||!user||hydratedOwner!==user.id)return;
    const client=supabase,owner=user.id;
    stateRowsRef.current={owner,rows:[]};
    setConversationStateRows(stateRowsRef.current);setPeerStates({});
    const stateSync=createConversationStateSync({
      visible:()=>activePreviewUser.current===owner&&inlineVideoForeground&&document.visibilityState==='visible'&&navigator.onLine!==false,
      connected:()=>client.realtime.isConnected(),
      load:signal=>chatSyncDeadline(s=>client.from('conversation_user_state').select('*').abortSignal(s),signal),
      subscribe:(event,status)=>{
        const topic='connect-state:'+owner;
        // The SDK reuses a channel object for matching topics. An unsuccessful
        // removal must not let us attach a second handler to that old object.
        const stale=client.getChannels().find(ch=>ch.topic==='realtime:'+topic);
        if(stale){void client.removeChannel(stale).catch(()=>{});throw new Error('state subscription closing');}
        const channel=client.channel(topic,{config:{private:true}})
          .on('broadcast',{event:'state'},message=>event(message.payload)).subscribe(status);
        return()=>client.removeChannel(channel);
      },
      onRows:rows=>{
        if(activePreviewUser.current!==owner)return;
        const previous=stateRowsRef.current.owner===owner?stateRowsRef.current.rows:[];
        stateRowsRef.current={owner,rows};setConversationStateRows(stateRowsRef.current);
        setPeerStates(Object.fromEntries(rows.filter(st=>st.user_id!==owner).map(st=>[st.conversation_id,{delivered:st.last_delivered_at,read:st.last_read_at}])));
        const priorRead=new Map(previous.filter(row=>row.user_id===owner).map(row=>[row.conversation_id,row.last_read_at]));
        const inbox=pwaInboxSummary.current;
        for(const row of rows){
          if(row.user_id!==owner||!row.last_read_at)continue;
          const id=row.conversation_id,at=row.last_read_at;
          if(!readCache.current[id]||chatTimeKey(readCache.current[id])<chatTimeKey(at))readCache.current[id]=at;
          const previousAt=priorRead.get(id);
          if(previousAt&&chatTimeKey(previousAt)>=chatTimeKey(at))continue;
          const newest=inbox?.owner===owner?inbox.lastIncoming[id]:null;
          if(newest&&chatTimeKey(newest)<=chatTimeKey(at)){
            setUnread(old=>old[id]?{...old,[id]:0}:old);
            window.ConnectAndroid?.dismissConversationNotifications(id,at);
          }
        }
      },
    });
    const resume=()=>stateSync.resume();
    void stateSync.tick();const stateInterval=window.setInterval(()=>void stateSync.tick(),1000);
    document.addEventListener('visibilitychange',resume);window.addEventListener('online',resume);
    window.addEventListener('offline',resume);window.addEventListener('connect:native-lifecycle',resume);
    return()=>{
      stateSync.dispose();window.clearInterval(stateInterval);
      document.removeEventListener('visibilitychange',resume);window.removeEventListener('online',resume);
      window.removeEventListener('offline',resume);window.removeEventListener('connect:native-lifecycle',resume);
    };
  },[user?.id,hydratedOwner]);

  // A small server-side inbox summary; existing cached history remains local.
  useEffect(() => {
    if (!supabase || !user || hydratedOwner!==user.id) return;
    let alive=true,refreshing=false,retrySummaryAt=0,nextRunAt=0,failures=0;
    const inboxWork=new AbortController();
    const inboxDeadline=<T,>(load:(signal:AbortSignal)=>PromiseLike<T>)=>chatSyncDeadline(load,inboxWork.signal);
    type SummaryRow={chat_id:string;preview:Message|null;unread_count:number;last_incoming_at:string|null;read_at:string|null};
    const validTimes=(times:Record<string,string>)=>Object.fromEntries(Object.entries(times).filter(([,at])=>Number.isFinite(Date.parse(at))));
    const refresh=async()=>{
      if(!alive||refreshing||!inlineVideoForeground||document.visibilityState==='hidden'||navigator.onLine===false||Date.now()<nextRunAt)return;
      refreshing=true;
      try{
      const legacy=()=>supabase.from('messages').select(MESSAGE_COLUMNS).is('deleted_at',null).order('created_at', { ascending:false }).limit(1000);
      const loadInbox=async()=>{
        if(Date.now()>=retrySummaryAt){
          const {hiddenMessages,clearedChats}=visibilityFilter.current;
          const client=supabase;
          const summary=await inboxDeadline(signal=>client.rpc('connect_pwa_inbox_summary',{
            p_cleared:validTimes(clearedChats),p_read:validTimes(readCache.current),
            p_hidden:hiddenMessages.filter(id=>/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)),
          }).abortSignal(signal));
          if(!summary.error)return {summary:(summary.data||[]) as SummaryRow[],rows:null,error:null};
          // Allow a safe rollout while the optional endpoint is absent, not on general errors.
          if(summary.error.code!=='PGRST202'&&summary.error.code!=='42883')return {summary:null,rows:null,error:summary.error};
          retrySummaryAt=Date.now()+60000;
        }
        const {data,error}=await inboxDeadline(signal=>legacy().abortSignal(signal));
        return {summary:null,rows:(data||[]) as Message[],error};
      };
      const inboxResult = await loadInbox();
      if (!alive) return;
      if (inboxResult.error) { setNotice(inboxResult.error?.message || 'Ошибка обновления'); return; }
      const {hiddenMessages:hidden,clearedChats:cleared}=visibilityFilter.current;
      const recent=(inboxResult.summary?.flatMap(row=>row.preview?[row.preview]:[])??inboxResult.rows??[]).filter(m=>!m.deleted_at && !hidden.includes(m.id) && (!cleared[m.conversation_id] || m.created_at>cleared[m.conversation_id]));
      recentMessagesRef.current=recent;
      const states = stateRowsRef.current.owner===user.id?stateRowsRef.current.rows:[];
      const newest: Record<string, Message> = {}; const counts: Record<string, number> = {};
      const serverRead: Record<string, string> = {};
      for (const row of states) if (row.user_id === user.id && row.last_read_at) serverRead[row.conversation_id] = row.last_read_at;
      for (const [id, at] of Object.entries(serverRead)) if (!readCache.current[id] || chatTimeKey(readCache.current[id]) < chatTimeKey(at)) readCache.current[id] = at;
      // Clear notifications for chats read on another device, on the next visible sync.
      const newestIncoming: Record<string, string> = {};
      if(inboxResult.summary){
        for(const row of inboxResult.summary)if(row.last_incoming_at)newestIncoming[row.chat_id]=row.last_incoming_at;
        pwaInboxSummary.current={owner:user.id,lastIncoming:newestIncoming};
      }else{
        pwaInboxSummary.current=null;
        for (const m of recent) if (m.sender_id !== user.id && !newestIncoming[m.conversation_id])
          newestIncoming[m.conversation_id] = m.created_at;
      }
      for (const [id, at] of Object.entries(serverRead))
        if (at && newestIncoming[id] && chatTimeKey(newestIncoming[id]) <= chatTimeKey(at))
          window.ConnectAndroid?.dismissConversationNotifications(id,at);
      for (const m of recent) {
        if (!newest[m.conversation_id]) newest[m.conversation_id] = m;
        if (!inboxResult.summary && m.sender_id !== user.id && m.created_at > (readCache.current[m.conversation_id] || '')) counts[m.conversation_id] = (counts[m.conversation_id] || 0) + 1;
      }
      setLatest(newest);
      const summary=inboxResult.summary;
      if(summary)setUnread(previous=>{
        const current:Record<string,number>={};
        for(const row of summary){
          const local=readCache.current[row.chat_id]||'';
          const changed=local&&(!row.read_at||chatTimeKey(local)>chatTimeKey(row.read_at));
          current[row.chat_id]=changed
            ? (!row.last_incoming_at||chatTimeKey(row.last_incoming_at)<=chatTimeKey(local)?0:(previous[row.chat_id]||0))
            : row.unread_count;
        }
        return current;
      });else setUnread(counts);
      if(!inboxResult.summary)void seedInboxHistory(user.id,recent,readCache.current,inboxWork.signal).catch(()=>{});
      for(const [id,iso] of Object.entries(newestIncoming))void markDelivered(id,iso);
      failures=0;
      }catch(error){failures=Math.min(5,failures+1);if(alive)setNotice(error instanceof Error?error.message:'Ошибка обновления');}
      finally{nextRunAt=Date.now()+(failures?Math.min(60000,3000*2**failures):7000);refreshing=false;}
    };
    void refresh();
    const interval=window.setInterval(()=>void refresh(),1000);
    const onVisible=(event:Event)=>{
      if(inlineVideoForeground&&document.visibilityState==='visible'){
        if(!failures||event.type==='online')nextRunAt=0;
        void refresh();
      }
    };
    document.addEventListener('visibilitychange',onVisible);
    window.addEventListener('online',onVisible);
    window.addEventListener('connect:native-lifecycle',onVisible);
    return()=>{
      alive=false;inboxWork.abort();window.clearInterval(interval);
      document.removeEventListener('visibilitychange',onVisible);
      window.removeEventListener('online',onVisible);
      window.removeEventListener('connect:native-lifecycle',onVisible);
    };
  },[user?.id,hydratedOwner,markDelivered]);

  useEffect(() => {
    if (!supabase || !activeChat || !user) return;
    let alive = true;
    let firstLoad = true;
    let firstLoadPending = false;
    let refreshing = false;
    let cacheHydrated = false;
    historyGeneration.current++;historyPaging.current=false;historyTouched.current=false;historyAppend.current=false;
    historyOldest.current=null;historyNewest.current=null;setNewerHistory(false);
    setMessages([]); setTyping(false); setPeerRecording(false); setMenuMessage(null);
    setChatHistoryLoading(true);setHistoryHasMore(false);setHistoryReadyChat(null);
    setChatReadingEntry(null); setShowChatJump(false);
    chatPositionedRef.current = null;
    previousLast.current = ''; stickToBottom.current = false;
    const id = activeChat;
    const historyPageSize=30,unreadBeforeSize=8;
    let realtime=false,historyFailures=0,nextHistoryAt=0;
    const historyWork=new AbortController();
    const historyDeadline=<T,>(load:(signal:AbortSignal)=>PromiseLike<T>)=>chatSyncDeadline(load,historyWork.signal);
    void supabase.from('conversation_user_state').upsert({ conversation_id: id, user_id: user.id }, { onConflict: 'conversation_id,user_id', ignoreDuplicates: true });
    const refresh = async () => {
      if (!alive || !cacheHydrated || document.visibilityState === 'hidden' || !inlineVideoForeground || navigator.onLine===false || Date.now()<nextHistoryAt || firstLoadPending || refreshing) return;
      refreshing = true;
      if (firstLoad) firstLoadPending = true;
      try {
      const [messageResult, entryStateResult] = await Promise.all([
        (()=>{let query=supabase.from('messages').select(MESSAGE_COLUMNS).eq('conversation_id',id).is('deleted_at',null);const upper=historyNewest.current;if(!firstLoad&&historyNewer.current&&upper)query=query.or(`created_at.lt.${upper.created_at},and(created_at.eq.${upper.created_at},id.lte.${upper.id})`);return historyDeadline(signal=>query.order('created_at',{ascending:false}).order('id',{ascending:false}).limit(historyPageSize).abortSignal(signal));})(),
        firstLoad ? historyDeadline(signal=>supabase.from('conversation_user_state').select('last_read_at')
          .eq('conversation_id', id).eq('user_id', user.id).abortSignal(signal).maybeSingle()) : Promise.resolve(null),
      ]);
      if (!alive) return;
      const { data, error } = messageResult;
      if(error)throw new Error(error.message);
      chatNetworkVerified(user.id,id);
      let incoming = ((data || []) as Message[]).reverse();
      const firstResponse=firstLoad;let recentered=false;
      if(firstLoad){
        const readAt=[readCache.current[id]||'',entryStateResult?.data?.last_read_at||''].sort((a,b)=>chatTimeKey(a).localeCompare(chatTimeKey(b)))[1];
        const latest=incoming[incoming.length-1],cachedUpper=historyNewest.current,recent=incoming;let restoredCached=false;
        if(cachedUpper&&(historyNewer.current||historyTouched.current)){
          const {data:windowRows,error:windowError}=await supabase.from('messages').select(MESSAGE_COLUMNS).eq('conversation_id',id).is('deleted_at',null).or(`created_at.lt.${cachedUpper.created_at},and(created_at.eq.${cachedUpper.created_at},id.lte.${cachedUpper.id})`).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(historyPageSize);
          if(windowError)throw windowError;if(!alive)return;incoming=((windowRows||[])as Message[]).reverse();
          if(incoming.length){restoredCached=true;setNewerHistory(!!latest&&compareChatMessages(latest,incoming[incoming.length-1])>0);}else{incoming=recent;recentered=true;setNewerHistory(false);}
        }
        if(!restoredCached&&readAt&&latest?.sender_id!==user.id&&incoming.length&&chatTimeKey(incoming[0].created_at)>chatTimeKey(readAt)){
          const {data:unreadRow,error:unreadError}=await supabase.from('messages').select(MESSAGE_COLUMNS).eq('conversation_id',id).is('deleted_at',null).neq('sender_id',user.id).gt('created_at',readAt).order('created_at',{ascending:true}).order('id',{ascending:true}).limit(1).maybeSingle();
          if(unreadError)throw unreadError;if(!alive)return;
          if(unreadRow){const anchor=unreadRow as Message;const [before,after]=await Promise.all([
            supabase.from('messages').select(MESSAGE_COLUMNS).eq('conversation_id',id).is('deleted_at',null).or(`created_at.lt.${anchor.created_at},and(created_at.eq.${anchor.created_at},id.lt.${anchor.id})`).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(unreadBeforeSize),
            supabase.from('messages').select(MESSAGE_COLUMNS).eq('conversation_id',id).is('deleted_at',null).or(`created_at.gt.${anchor.created_at},and(created_at.eq.${anchor.created_at},id.gte.${anchor.id})`).order('created_at',{ascending:true}).order('id',{ascending:true}).limit(historyPageSize-unreadBeforeSize)
          ]);if(before.error||after.error)throw before.error||after.error;if(!alive)return;
            incoming=[...((before.data||[])as Message[]).reverse(),...(after.data||[])as Message[]];recentered=true;
            setNewerHistory(!!latest&&!!incoming.length&&compareChatMessages(latest,incoming[incoming.length-1])>0);
          }
        }
        setHistoryHasMore(recentered?incoming.length>=unreadBeforeSize:incoming.length===historyPageSize);
      }
      for(const row of incoming)if(row.deleted_at){serverDeleted.current.add(row.id);void dropCachedMessage(user.id,id,row.id).catch(()=>{});}
      if(recentered&&!historyTouched.current)chatPositionedRef.current=null;
      if(incoming.length){if(firstResponse||!historyOldest.current)historyOldest.current=incoming[0];if(firstResponse||!historyNewest.current||compareChatMessages(incoming[incoming.length-1],historyNewest.current)>0)historyNewest.current=incoming[incoming.length-1];}
      if (firstLoad) {
        firstLoad = false;
        firstLoadPending = false;
        // Snapshot the read boundary BEFORE anything becomes visible. Never
        // declare all 500 messages read just because the chat was opened.
        const serverAt = entryStateResult?.data?.last_read_at || '';
        const localAt = readCache.current[id] || '';
        const readAt = serverAt > localAt ? serverAt : localAt;
        if (readAt > localAt) readCache.current[id] = readAt;
        const displayed = incoming.filter(m => !m.deleted_at && !hiddenMessages.includes(m.id)
          && (!clearedChats[id] || m.created_at > clearedChats[id]));
        const unreadIndex = displayed.findIndex(m => m.sender_id !== user.id && m.created_at > readAt);
        let anchorIndex = unreadIndex >= 0 ? Math.max(0, unreadIndex - 1) : displayed.length - 1;
        // If my own message is the newest, return to it rather than a stale read receipt.
        if (displayed[displayed.length-1]?.sender_id === user.id) anchorIndex = displayed.length - 1;
        setChatReadingEntry({ chatId:id, readAt,
          firstUnreadId:unreadIndex >= 0 ? displayed[unreadIndex].id : null,
          anchorId:displayed[anchorIndex]?.id || null });
      }
      setMessages(prev => {
        // A 500-row response is a recent window, not proof that older cached
        // messages were deleted. A shorter complete response supersedes cache.
        const firstIncoming=incoming[0];
        const older=!recentered&&incoming.length===historyPageSize ? prev.filter(m=>m.conversation_id===id&&firstIncoming&&compareChatMessages(m,firstIncoming)<0&&!m.deleted_at&&!serverDeleted.current.has(m.id)) : [];
        const queued=prev.filter(m=>m.id.startsWith('local-')&&m.conversation_id===id);
        const merged=[...older,...incoming,...queued].filter(m=>!m.deleted_at&&!serverDeleted.current.has(m.id)).sort(compareChatMessages);
        if(prev.length===merged.length&&prev.every((m,i)=>m.id===merged[i].id&&m.body===merged[i].body&&m.edited_at===merged[i].edited_at&&m.deleted_at===merged[i].deleted_at&&m.attachment_path===merged[i].attachment_path))return prev;
        return merged;
      });
      if(!incoming.length)void wipeChatHistory(user.id,id).catch(()=>{});
      setChatHistoryLoading(false);setHistoryReadyChat(id);
      // Read receipts are updated from messages actually shown in the viewport.
      historyFailures=0;
      } catch (error) { historyFailures=Math.min(5,historyFailures+1);if(alive){setChatHistoryLoading(false);setNotice(error instanceof Error?error.message:'Ошибка обновления чата');} }
      finally { nextHistoryAt=Date.now()+(historyFailures?Math.min(60000,3000*2**historyFailures):realtime?30000:5000);refreshing=false;firstLoadPending=false; }
    };
    // Read cache before the first network fetch so we never flash "no messages".
    void readChatHistory<Message>(user.id,id).then(snapshot=>{
      if(!alive||!snapshot?.messages.length)return;
      const readAt=readCache.current[id]>snapshot.readAt?readCache.current[id]:snapshot.readAt;
      const candidate=readAt?snapshot.messages.findIndex(m=>!m.deleted_at&&m.sender_id!==user.id&&chatTimeKey(m.created_at)>chatTimeKey(readAt)):-1;
      const offset=candidate>=0?Math.max(0,candidate-unreadBeforeSize):Math.max(0,snapshot.messages.length-historyPageSize);
      const saved=snapshot.messages.slice(offset,offset+historyPageSize);
      historyOldest.current=saved[0];historyNewest.current=saved[saved.length-1];setNewerHistory(!!snapshot.hasNewer||offset+saved.length<snapshot.messages.length);
      setMessages(saved);
      if(!chatNetworkDue(user.id,id)){firstLoad=false;firstLoadPending=false;}
      const unreadIndex=saved.findIndex(m=>m.sender_id!==user.id&&m.created_at>readAt);
      const anchorIndex=unreadIndex>=0?Math.max(0,unreadIndex-1):saved.length-1;
      setChatReadingEntry({chatId:id,readAt,firstUnreadId:unreadIndex>=0?saved[unreadIndex].id:null,anchorId:saved[anchorIndex]?.id||null});
      setChatHistoryLoading(false);setHistoryReadyChat(id);
      setHistoryHasMore(true);
    }).catch(()=>{}).finally(()=>{cacheHydrated=true;if(alive)void refresh();});
    const channel = supabase.channel('connect-chat-' + id).on('postgres_changes', {
      event: '*', schema: 'public', table: 'messages', filter: 'conversation_id=eq.' + id,
    }, payload => {
      if (!alive) return;
      if (payload.eventType === 'DELETE') {
        const removedId=(payload.old as {id?:string})?.id;
        if (removedId){setMessages(prev=>prev.filter(row=>row.id!==removedId));void dropCachedMessage(user.id,id,removedId).catch(()=>{});}
        return;
      }
      const m = payload.new as Message;
      if (!m?.id) return;
      if(m.deleted_at)void dropCachedMessage(user.id,id,m.id).catch(()=>{});
      if(historyNewer.current&&historyNewest.current&&compareChatMessages(m,historyNewest.current)>0){
        void writeChatHistory(user.id,id,[m],readCache.current[id]||'').catch(()=>{});setShowChatJump(true);
        if(m.sender_id!==user.id)return;
        setNewerHistory(false);historyOldest.current=m;historyNewest.current=m;setMessages([m]);void refresh();return;
      }
      const optimistic=optimisticSend.current;
      const replaceOptimistic=optimistic&&optimistic.chat===id&&m.sender_id===user.id&&
        m.body===optimistic.body&&m.reply_to===optimistic.reply&&m.created_at>=optimistic.at;
      setMessages(prev=>{
        const without=replaceOptimistic?prev.filter(x=>x.id!==optimistic!.id):prev;
        const exists=without.some(x=>x.id===m.id);
        return exists?without.map(x=>x.id===m.id?m:x):[...without,m].sort(compareChatMessages);
      });
      // The viewport scan acknowledges messages only after they are actually shown.
    }).subscribe(status=>{
      const wasLive=realtime;realtime=status==='SUBSCRIBED';
      if(wasLive!==realtime&&!historyFailures)nextHistoryAt=0;
      if(realtime||wasLive)void refresh();
    });
    const interval=window.setInterval(()=>void refresh(),1000);
    const onVisible=(event:Event)=>{if(document.visibilityState==='visible'&&inlineVideoForeground){
      if(!historyFailures||event.type==='online')nextHistoryAt=0;
      void refresh();
    }};
    document.addEventListener('visibilitychange',onVisible);
    window.addEventListener('online',onVisible);
    window.addEventListener('connect:native-lifecycle',onVisible);
    return () => {
      historyGeneration.current++;
      alive=false;historyWork.abort();window.clearInterval(interval);document.removeEventListener('visibilitychange',onVisible);
      window.removeEventListener('online',onVisible);window.removeEventListener('connect:native-lifecycle',onVisible);
      if (scrollCheckFrame.current !== null) cancelAnimationFrame(scrollCheckFrame.current);
      scrollCheckFrame.current = null;
      void supabase.removeChannel(channel);
    };
  }, [activeChat, user?.id, markRead]);

  // Activity expires locally, even when no further packets arrive or a peer
  // disappears. Switching chats projects the cached row without another GET.
  useEffect(()=>{
    const rows=conversationStateRows.owner===user?.id?conversationStateRows.rows:[];
    let expiry:ReturnType<typeof setTimeout>|undefined;
    const project=()=>{
      const view=projectConversationActivity(rows,user?.id||'',activeChat,Date.now());
      setPeerActivity(view.activity);setTyping(view.typing);setPeerRecording(view.recording);
      if(view.nextExpiry!==null)expiry=setTimeout(project,Math.min(60000,Math.max(1,view.nextExpiry-Date.now())));
    };
    project();return()=>{if(expiry!==undefined)clearTimeout(expiry);};
  },[conversationStateRows,activeChat,user?.id]);

  useEffect(()=>{
    if(!user?.id||!activeChat||!messages.some(m=>m.conversation_id===activeChat))return;
    const userId=user.id,chatId=activeChat;
    const rows=messages.filter(m=>m.conversation_id===chatId&&!m.id.startsWith('local-')&&!m.deleted_at&&!hiddenMessages.includes(m.id)&&!serverDeleted.current.has(m.id));
    const timer=window.setTimeout(()=>{void writeChatHistory(userId,chatId,rows,readCache.current[chatId]||'').catch(()=>{});},400);
    return()=>window.clearTimeout(timer);
  },[user?.id,activeChat,messages,hiddenMessages]);

  async function loadOlderChatMessages(){await loadHistoryPage(false);}
  async function loadNewerChatMessages(){await loadHistoryPage(true);}
  async function loadHistoryPage(forward:boolean){
    if(!supabase||!user||!activeChat||historyPaging.current||!(forward?historyNewer.current:historyHasMore))return;
    const id=activeChat,generation=historyGeneration.current,cursor=(forward?historyNewest.current:historyOldest.current)||(forward?visibleMessages[visibleMessages.length-1]:visibleMessages[0]);
    if(!cursor)return;
    const scrollPageSize=30;
    historyPaging.current=true;
    setHistoryLoadingMore(true);
    const root=scrollRef.current;
    const first=Array.from(root?.querySelectorAll<HTMLElement>('.message-day-group[id]')||[]).find(node=>node.getBoundingClientRect().bottom>(root?.getBoundingClientRect().top||0));
    if(first)olderHistoryAnchor.current={id:first.id,top:first.getBoundingClientRect().top};
    try{
      const cached=await(forward?readNewerChatHistory<Message>(user.id,id,cursor.created_at,cursor.id):readOlderChatHistory<Message>(user.id,id,cursor.created_at,cursor.id)).catch(()=>null);
      if(activeChatRef.current!==id||historyGeneration.current!==generation)return;
      const merge=(rows:Message[])=>setMessages(prev=>{
        const byId=new Map(prev.map(m=>[m.id,m]));for(const row of rows)if(!row.deleted_at&&!serverDeleted.current.has(row.id))byId.set(row.id,row);
        let next=[...byId.values()].sort(compareChatMessages);
        if(next.length>400){next=forward?next.slice(-400):next.slice(0,400);if(forward)setHistoryHasMore(true);else setNewerHistory(true);}
        if(forward){historyAppend.current=true;stickToBottom.current=false;}
        historyOldest.current=next[0]||null;historyNewest.current=next[next.length-1]||null;
        if(prev.length===next.length&&prev.every((m,i)=>JSON.stringify(m)===JSON.stringify(next[i])))return prev;return next;
      });
      if(cached?.messages.length){merge(forward?cached.messages.slice(0,scrollPageSize):cached.messages.slice(-scrollPageSize));if(forward)setNewerHistory(!!cached.hasNewer||cached.messages.length>scrollPageSize);else setHistoryHasMore(!!cached.hasMore||cached.messages.length>scrollPageSize);}
      const {data,error}=await supabase.from('messages').select(MESSAGE_COLUMNS).eq('conversation_id',id).is('deleted_at',null)
        .or(`created_at.${forward?'gt':'lt'}.${cursor.created_at},and(created_at.eq.${cursor.created_at},id.${forward?'gt':'lt'}.${cursor.id})`).order('created_at',{ascending:forward}).order('id',{ascending:forward}).limit(scrollPageSize);
      if(error)throw error;
      if(activeChatRef.current!==id||historyGeneration.current!==generation)return;
      const rows=(forward?(data||[]):[...(data||[])].reverse())as Message[];
      for(const row of rows)if(row.deleted_at){serverDeleted.current.add(row.id);await dropCachedMessage(user.id,id,row.id).catch(()=>{});}
      void writeChatHistory(user.id,id,rows,readCache.current[id]||'').catch(()=>{});
      if(rows.length){if(forward)historyNewest.current=rows[rows.length-1];else historyOldest.current=rows[0];merge(rows);}
      if(forward)setNewerHistory(rows.length===scrollPageSize);else setHistoryHasMore(rows.length===scrollPageSize);
    }catch(e){if(historyGeneration.current===generation){olderHistoryAnchor.current=null;setNotice('Не удалось загрузить историю: '+(e instanceof Error?e.message:String(e)));}}
    finally{if(historyGeneration.current===generation){historyPaging.current=false;setHistoryLoadingMore(false);}}
  }
  useLayoutEffect(()=>{
    const point=olderHistoryAnchor.current;if(!point)return;
    const root=scrollRef.current,node=document.getElementById(point.id);
    if(root&&node){root.scrollTop+=node.getBoundingClientRect().top-point.top;olderHistoryAnchor.current=null;}
  },[messages]);

  // Position before paint; a chat with unread messages starts at its read
  // boundary, not at an arbitrary retained browser scroll offset.
  useLayoutEffect(() => {
    if (!activeChat || !messages.length || chatReadingEntry?.chatId !== activeChat
        || chatPositionedRef.current === activeChat) return;
    const root = scrollRef.current;
    if (!root) return;
    let saved=savedChatAnchors.current[activeChat];
    if (!saved && user?.id) try { saved=JSON.parse(sessionStorage.getItem('connect-reading-anchor:'+user.id+':'+activeChat)||'null'); } catch {}
    const savedItem=!chatReadingEntry.firstUnreadId && saved?.items.find(item=>document.getElementById(item.id));
    const anchor = savedItem ? document.getElementById(savedItem.id) : chatReadingEntry.anchorId
      ? root.querySelector<HTMLElement>('#msg-' + chatReadingEntry.anchorId) : null;
    if (anchor) {
      const scrollOffset = anchor.getBoundingClientRect().top - root.getBoundingClientRect().top;
      root.scrollTop = Math.max(0, root.scrollTop + scrollOffset - (savedItem ? savedItem.top : 14));
    } else root.scrollTop = root.scrollHeight;
    chatPositionedRef.current = activeChat;
    const below = root.scrollHeight - root.scrollTop - root.clientHeight;
    stickToBottom.current = below < 110;
    setShowChatJump(below > 170);
    captureChatAnchor();
    requestAnimationFrame(() => { if (chatPositionedRef.current === activeChat) trackScroll(); });
  }, [activeChat, chatReadingEntry, messages.length]);

  useEffect(() => {
    if (!activeChat || !messages.length || chatPositionedRef.current !== activeChat) return;
    const last = messages[messages.length - 1];
    if (previousLast.current === last.id) return; // edits/deletions never force a jump
    if(historyAppend.current){historyAppend.current=false;previousLast.current=last.id;return;}
    const previousIndex=messages.findIndex(message=>message.id===previousLast.current);
    const initial = previousLast.current === '';
    previousLast.current = last.id;
    if (!initial && previousIndex < 0) return; // removal/replacement never requests bottom
    if (initial) return; // useLayoutEffect already placed the chat correctly
    if (stickToBottom.current || last.sender_id === user?.id) requestAnimationFrame(() => {
      if (chatPositionedRef.current !== activeChat) return;
      const el = scrollRef.current;
      if (el) { el.scrollTop = el.scrollHeight; stickToBottom.current = true; setShowChatJump(false); }
      if (last.sender_id !== user?.id) void markRead(activeChat, last.created_at);
    });
    else if (last.sender_id !== user?.id) {
      // If a new message arrived while reading above the bottom, show a divider.
      setChatReadingEntry(prev => prev?.chatId === activeChat && !prev.firstUnreadId
        ? { ...prev, firstUnreadId:last.id } : prev);
    }
  }, [activeChat, messages, user?.id, markRead]);

  useLayoutEffect(() => {
    if (chatPositionedRef.current===activeChat) restoreChatAnchor();
  }, [messages,hiddenMessages,frame,profileView,profileMediaOpen]);
  useEffect(() => {
    const root=scrollRef.current;
    if (!root || !activeChat || profileView) return;
    let frameId:number|undefined;
    const observer=new ResizeObserver(()=>{
      if(frameId!==undefined)return;
      frameId=requestAnimationFrame(()=>{frameId=undefined;restoreChatAnchor();});
    });
    observer.observe(root);
    if(root.firstElementChild)observer.observe(root.firstElementChild);
    return()=>{observer.disconnect();if(frameId!==undefined)cancelAnimationFrame(frameId);};
  },[activeChat,profileView,profileMediaOpen]);

  function trackScroll() {
    const el = scrollRef.current;
    if (!el || !activeChat || chatPositionedRef.current !== activeChat) return;
    const remaining = el.scrollHeight - el.scrollTop - el.clientHeight;
    stickToBottom.current = remaining < 110 && !historyNewer.current;
    if(el.scrollTop<90&&historyHasMore&&!historyPaging.current)void loadOlderChatMessages();
    else if(remaining<160&&historyNewer.current&&!historyPaging.current)void loadNewerChatMessages();
    setShowChatJump(remaining > 170);
    // Throttle the read-receipt scan to one animation frame per scroll burst.
    if (scrollCheckFrame.current !== null || document.visibilityState !== 'visible') return;
    scrollCheckFrame.current = requestAnimationFrame(() => {
      scrollCheckFrame.current = null;
      if (!el.isConnected || chatPositionedRef.current !== activeChat) return;
      const visible=captureChatAnchor();
      if(!visible)return;
      const {nodes,bounds:viewport,first,last}=visible;
      for (let i = last; i >= first; i--) {
        const rect = nodes[i].getBoundingClientRect();
        if (rect.top >= viewport.bottom - 15 || rect.bottom <= viewport.top + 8) continue;
        const visiblePixels = Math.min(rect.bottom, viewport.bottom) - Math.max(rect.top, viewport.top);
        if (visiblePixels < Math.min(rect.height * 0.55, 72)) continue;
        const m = messagesById.get(nodes[i].id.slice(4));
        if (m && m.sender_id !== user?.id) { queueVisibleRead(activeChat,m.created_at); break; }
      }
    });
  }

  function jumpToReadingPoint() {
    if(historyNewer.current){void loadNewerChatMessages();return;}
    const root = scrollRef.current;
    if (!root || !activeChat) return;
    const readAt = readCache.current[activeChat] || chatReadingEntry?.readAt || '';
    const last = messages[messages.length-1];
    const target = [...messages].reverse().find(m => m.created_at <= readAt
      || (last?.sender_id === user?.id && m.id === last?.id));
    const node = target ? root.querySelector<HTMLElement>('#msg-' + target.id) : null;
    // Earlier in history: return to the last read message (or my last sent one).
    // Below that point: continue to the latest message. Never jump backwards.
    if (node && node.getBoundingClientRect().top > root.getBoundingClientRect().bottom - 25) {
      const offset = node.getBoundingClientRect().top - root.getBoundingClientRect().top;
      root.scrollTo({ top:root.scrollTop + offset - 15, behavior:'smooth' });
    } else root.scrollTo({ top:root.scrollHeight, behavior:'smooth' });
  }

  function changeDraft(value: string) {
    setDraft(value); if (!activeChat) return;
    const now = Date.now(); lastKeypress.current = now;
    if (value.trim() && now - lastTypingSent.current > 1500) { lastTypingSent.current = now; void updateTyping(activeChat, true); }
    if (!value.trim()) void updateTyping(activeChat, false);
  }
  useEffect(() => {
    if (!activeChat || !user) return;
    const id = activeChat;
    const interval = window.setInterval(() => {
      if (lastKeypress.current && Date.now() - lastKeypress.current < 3500) void updateTyping(id, true);
      else if (lastKeypress.current) { lastKeypress.current = 0; void updateTyping(id, false); }
    }, 2000);
    return () => { window.clearInterval(interval); lastKeypress.current = 0; void updateTyping(id, false); };
  }, [activeChat, user?.id, updateTyping]);

  const ownProfile = profiles.find(p=>p.id===user?.id);
  const viewedProfile = profiles.find(p=>p.id===profileView);
  function showProfile(id: string) {
    const p=profiles.find(x=>x.id===id); if(!p) return;
    setProfileView(id); setProfileMediaOpen(null); setEditName(p.display_name); setEditBio(p.bio || ''); setMenuMessage(null);
  }
  useEffect(()=>{
    const open=(event:Event)=>{
      const id=(event as CustomEvent<{ownerId:string}>).detail?.ownerId;
      const person=profiles.find(p=>p.id===id);
      if(!person)return;
      showProfile(person.id);setProfileMediaOpen('music');
    };
    window.addEventListener('connect:music-open',open);
    return()=>window.removeEventListener('connect:music-open',open);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[profiles]);
  async function saveProfile(e: FormEvent) {
    e.preventDefault(); if(!supabase || !user || !ownProfile || busy) return;
    const name=editName.trim();
    if(name.length<1 || name.length>60 || editBio.length>160){setNotice('Имя: 1–60 символов; о себе: до 160');return;}
    setBusy(true);
    const {error}=await supabase.from('profiles').update({display_name:name,bio:editBio.trim()}).eq('id',user.id);
    setBusy(false);
    if(error){setNotice('Не удалось сохранить: '+error.message);return;}
    setProfiles(prev=>prev.map(p=>p.id===user.id?{...p,display_name:name,bio:editBio.trim()}:p));
    setNotice('Профиль сохранён');
  }
  function selectAvatar(file?: File) {
    if (!file) return;
    if (!['image/jpeg','image/png','image/webp'].includes(file.type)) {setNotice('Выберите JPG, PNG или WebP');return;}
    const url = URL.createObjectURL(file);
    setCrop(prev=>{if(prev) URL.revokeObjectURL(prev.url);return {file,url};});
  }
  function closeCrop() {setCrop(prev=>{if(prev)URL.revokeObjectURL(prev.url);return null;});}
  async function uploadAvatar(file?: File) {
    if(!file || !supabase || !user || busy) return;
    if(!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size>2*1024*1024){setNotice('Выберите JPG, PNG или WebP до 2 МБ');return;}
    setBusy(true);
    const ext=file.type==='image/png'?'png':file.type==='image/webp'?'webp':'jpg';
    const path=`${user.id}/avatar-${Date.now()}.${ext}`;
    const uploaded=await supabase.storage.from('connect-avatars').upload(path,file,{contentType:file.type,upsert:false});
    if(uploaded.error){setBusy(false);setNotice('Ошибка загрузки: '+uploaded.error.message);return;}
    const updated=await supabase.from('profiles').update({avatar_path:path}).eq('id',user.id);
    if(updated.error){setBusy(false);setNotice('Не удалось сохранить аватар: '+updated.error.message);return;}
    const signed=await supabase.storage.from('connect-avatars').createSignedUrl(path,3600);
    if(signed.data?.signedUrl)setAvatarUrls(prev=>({...prev,[user.id]:mediaUrl(signed.data!.signedUrl)}));
    setProfiles(prev=>prev.map(p=>p.id===user.id?{...p,avatar_path:path}:p));
    setBusy(false);setNotice('Аватар обновлён'); closeCrop();
  }
  const contacts = profiles.filter(p => !p.is_blocked && p.id !== user?.id);
  const chats = conversations.filter(c => !clearedChats[c.id] || (latest[c.id] && latest[c.id].created_at > clearedChats[c.id])).map(c => ({
    ...c,
    other: profiles.find(p => p.id === (c.user_a === user?.id ? c.user_b : c.user_a)),
    last: latest[c.id], count: unread[c.id] || 0,
  })).sort((a, b) => (b.last?.created_at || b.created_at).localeCompare(a.last?.created_at || a.created_at));
  useEffect(()=>{
    if(!user)return;for(const m of messages)if(!serverDeleted.current.has(m.id)&&!m.deleted_at)void linkMessageMedia(user.id,m.id,[...(m.attachment_path?[m.attachment_path]:[]),...parseAlbum(m.body).map(x=>x.path)]).catch(()=>{});
  },[messages,user?.id]);
  // Retried private storage cleanups contain only object paths, never message text.
  useEffect(()=>{
    if(!supabase||!user)return;
    void supabase.functions.invoke('connect-delete-forever',{body:{cleanup_pending:true}}).catch(()=>{});
  },[user?.id]);
  useEffect(()=>{
    if(!supabase||!user)return;let active=true,running=false;
    const key='connect-deletion-cursor:'+user.id;
    const reconcile=async()=>{if(running||!active)return;running=true;try{
      let cursor={time:'1970-01-01T00:00:00.000Z',id:'00000000-0000-0000-0000-000000000000'};
      try{const stored=JSON.parse(localStorage.getItem(key)||'null');if(stored&&Number.isFinite(Date.parse(stored.time))&&/^[0-9a-f-]{36}$/i.test(stored.id))cursor=stored;}catch{}
      for(let batch=0;batch<10&&active;batch++){
        const {data,error}=await supabase!.rpc('connect_deleted_since',{p_after:cursor.time,p_id:cursor.id,p_limit:200});if(error||!Array.isArray(data)||!data.length)break;
        for(const row of data){serverDeleted.current.add(row.message_id);setMessages(prev=>prev.some(m=>m.id===row.message_id)?prev.filter(m=>m.id!==row.message_id):prev);await purgeDeletedMedia(user.id,row.message_id);await dropCachedMessageById(user.id,row.message_id);if(!active)return;cursor={time:row.deleted_at,id:row.message_id};}
        localStorage.setItem(key,JSON.stringify(cursor));if(data.length<200)break;
      }
    }catch{/* Retry without advancing cursor on storage/network failures. */}finally{running=false;}};
    const resumed=()=>{if(document.visibilityState==='visible'&&inlineVideoForeground&&navigator.onLine!==false)void reconcile();};resumed();const timer=setInterval(resumed,45000);document.addEventListener('visibilitychange',resumed);
    return()=>{active=false;clearInterval(timer);document.removeEventListener('visibilitychange',resumed);};
  },[user?.id]);
  const visibleMessages=messages.filter(m=>m.conversation_id===activeChat&&!serverDeleted.current.has(m.id)&&!m.deleted_at && !hiddenMessages.includes(m.id) && (!activeChat || !clearedChats[activeChat] || m.created_at>clearedChats[activeChat]));
  useEffect(()=>{
    if(historyReadyChat!==activeChat||visibleMessages.length||historyLoadingMore)return;
    if(historyHasNewer)void loadNewerChatMessages();else if(historyHasMore)void loadOlderChatMessages();
  // Reconcile pages containing only locally hidden rows without an empty-chat flash.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[activeChat,historyReadyChat,visibleMessages.length,historyLoadingMore,historyHasNewer,historyHasMore]);
  const reactionChat = authGate==='verified' ? activeChat : null;
  const reactionIds = reactionChat ? visibleMessages.filter(m=>/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(m.id)).map(m=>m.id).join(',') : '';
  const reactions = useMessageReactions(supabase,reactionChat,user?.id || null,reactionIds,true);
  const reactionIdSet = useMemo(()=>new Set(reactionIds.split(',')),[reactionIds]);
  const canReact = (m:Message) => reactions.ready && reactionChat===m.conversation_id && !m.deleted_at && reactionIdSet.has(m.id);
  async function chooseReaction(m:Message,emoji:ReactionEmoji) {
    if(!canReact(m))return;
    setMenuMessage(null);
    try { await reactions.react(m.id,emoji); }
    catch { setNotice('Не удалось сохранить реакцию. Попробуйте ещё раз.'); }
  }
  const searchMatches=chatQuery.trim()?visibleMessages.filter(m=>m.body.toLocaleLowerCase('ru-RU').includes(chatQuery.trim().toLocaleLowerCase('ru-RU'))):[];
  function showMatch(index:number){if(!searchMatches.length)return;const i=(index+searchMatches.length)%searchMatches.length;setSearchPosition(i);requestAnimationFrame(()=>document.getElementById('msg-'+searchMatches[i].id)?.scrollIntoView({behavior:'smooth',block:'center'}));}
  function highlightMessage(body:string){if(!chatSearchOpen||!chatQuery.trim())return body;const i=body.toLocaleLowerCase('ru-RU').indexOf(chatQuery.trim().toLocaleLowerCase('ru-RU'));return i<0?body:<>{body.slice(0,i)}<mark className="chat-search-mark">{body.slice(i,i+chatQuery.trim().length)}</mark>{body.slice(i+chatQuery.trim().length)}</>;}
  useEffect(()=>{if(!user)return;try{setHiddenMessages(JSON.parse(localStorage.getItem('connect-hidden-messages:'+user.id)||'[]'));}catch{setHiddenMessages([])}},[user?.id]);
  function hideMessages(ids:string[]){if(!user)return;const next=Array.from(new Set([...hiddenMessages,...ids]));setHiddenMessages(next);try{localStorage.setItem('connect-hidden-messages:'+user.id,JSON.stringify(next))}catch{}for(const id of ids)void dropCachedMessageById(user.id,id).catch(()=>{});setSelectedIds([]);setSelectionMode(false);setMenuMessage(null);}
  function beginForward(ids:string[]){setForwardIds(ids);setMenuMessage(null);setChatActions(false);}
  async function forwardTo(contact:Profile) {
    if (!supabase || !user || busy) return;
    const items = visibleMessages.filter(m => forwardIds.includes(m.id));
    if (!items.length) { setForwardIds([]); return; }
    setBusy(true);
    try {
      let chat = conversations.find(c => (c.user_a === user.id && c.user_b === contact.id) || (c.user_b === user.id && c.user_a === contact.id));
      if (!chat) {
        const [a,b] = [user.id, contact.id].sort();
        const {data,error} = await supabase.from('conversations').upsert({user_a:a,user_b:b},{onConflict:'user_a,user_b'}).select('id,user_a,user_b,created_at').single();
        if (error || !data) throw error || new Error('Не удалось открыть чат');
        chat = data as Conversation;
        setConversations(prev => [chat!, ...prev]);
      }
      let count = 0;
      for (const m of items) {
        const original=forwardedMessage(m.body);
        const senderName=original.from||profiles.find(p=>p.id===m.sender_id)?.display_name||(m.sender_id===user.id?ownProfile?.display_name:null)||'Пользователь';
        const copiedPaths:string[]=[];
        const bucket=supabase.storage.from('connect-attachments');
        const copyMedia=async(source:string,size?:number|null,mime?:string|null):Promise<string>=>{
          const suffix=source.match(/__(?:img|vid)_\d{1,5}x\d{1,5}$/)?.[0]||'';
          const destination=`${chat!.id}/${user.id}/${crypto.randomUUID()}${suffix}`;
          const copied=await bucket.copy(source,destination);
          if(copied.error){
            if(!size||size>6*1024*1024)throw new Error('Не удалось скопировать вложение: '+copied.error.message);
            const downloaded=await bucket.download(source);
            if(downloaded.error||!downloaded.data||downloaded.data.size>6*1024*1024)throw new Error('Не удалось прочитать вложение');
            const uploaded=await bucket.upload(destination,downloaded.data,{contentType:mime||downloaded.data.type||'application/octet-stream',upsert:false});
            if(uploaded.error)throw uploaded.error;
          }
          copiedPaths.push(destination);
          const sibling=supportsPhotoPreview(source)?'__thumb.webp':/__vid_\d{1,5}x\d{1,5}$/.test(source)?'__poster.jpg':null;
          if(sibling){
            try{
              const result=await bucket.copy(source+sibling,destination+sibling);
              if(!result.error)copiedPaths.push(destination+sibling);
              else {
                // Storage COPY can be restricted even though signed downloads are allowed.
                const fallback=await bucket.download(source+sibling);
                if(!fallback.error&&fallback.data&&fallback.data.size<=1024*1024){
                  const upload=await bucket.upload(destination+sibling,fallback.data,{contentType:sibling.endsWith('webp')?'image/webp':'image/jpeg',upsert:false});
                  if(!upload.error)copiedPaths.push(destination+sibling);
                }
              }
            }catch{/* Preview is optional; original is authoritative. */}
          }
          return destination;
        };
        try{
          const path=m.attachment_path?await copyMedia(m.attachment_path,m.attachment_size,m.attachment_type):null;
          const album=parseAlbum(original.text);
          let body=original.text;
          if(album.length){
            const copied:AlbumItem[]=[];
            for(const media of album)copied.push({...media,path:await copyMedia(media.path)});
            body=ALBUM_PREFIX+JSON.stringify(copied)+']]';
          }
          const {error}=await supabase.from('messages').insert({
            conversation_id:chat.id,sender_id:user.id,body:forwardBody(senderName,body),
            attachment_path:path,attachment_name:path?m.attachment_name:null,
            attachment_type:path?m.attachment_type:null,attachment_size:path?m.attachment_size:null,
            attachment_kind:path?m.attachment_kind:null,
          });
          if(error)throw error;
          count++;
        }catch(error){
          if(copiedPaths.length)await bucket.remove(copiedPaths).catch(()=>{});
          throw error;
        }
      }
      setForwardIds([]); setSelectedIds([]); setSelectionMode(false);
      enterChat(chat.id); setNotice('Переслано: ' + count);
    } catch (error) {
      setNotice('Не удалось переслать: ' + (error instanceof Error ? error.message : String(error)));
    } finally { setBusy(false); }
  }
  // CONNECT_PWA_HARD_DELETE_UNIFIED_QUALITY_20261115
  async function eraseMessage(m:Message){
    if(!supabase||!user)return {error:new Error('Нет соединения')};
    // The server verifies the sender, physically deletes the message row,
    // writes a content-free tombstone, and removes unreferenced media.
    // No fallback to a soft-delete: do not claim success if the server fails.
    const {data,error}=await supabase.functions.invoke<{deleted:boolean;pending_files?:number}>(
      'connect-delete-forever',{body:{message_id:m.id}}
    );
    if(error||!data?.deleted)return {error:error||new Error('Удаление не подтверждено сервером')};
    await dropCachedMessage(user.id,m.conversation_id,m.id).catch(()=>{});
    for(const path of [m.attachment_path,...parseAlbum(m.body).map(x=>x.path)]){
      if(path)await clearCachedMedia('temporary','connect-attachments/'+path);
    }
    if((data.pending_files||0)>0)setNotice('Сообщение удалено. Вложение ожидает очистки на сервере.');
    return {error:null};
  }
  async function removeForEveryone(ids:string[]){if(!supabase||!user||busy)return;const own=visibleMessages.filter(m=>ids.includes(m.id)&&m.sender_id===user.id);if(!own.length){setNotice('Можно удалить у всех только свои сообщения');return;}if(!window.confirm('Удалить '+own.length+' сообщ. у обоих участников?'))return;setBusy(true);let failed='';for(const m of own){const r=await eraseMessage(m);if(r.error){failed=r.error.message;break;}}setBusy(false);if(failed)setNotice('Не удалось удалить: '+failed);else{setMessages(prev=>prev.filter(m=>!own.some(x=>x.id===m.id)));setSelectedIds([]);setSelectionMode(false);setMenuMessage(null);}}
  function selectOne(id:string){setSelectedIds(prev=>prev.includes(id)?prev.filter(x=>x!==id):[...prev,id]);}
  function startSelection(ids:string[]=[]){setSelectionMode(true);setSelectedIds(ids);setChatActions(false);setMenuMessage(null);}
  function resetChatTools(){setSelectionMode(false);setSelectedIds([]);setChatActions(false);setChatSearchOpen(false);setChatQuery('');setForwardIds([]);}

  // A cleared conversation is hidden from the list, but must remain openable from Contacts.
  const selected = conversations.map(c => ({
    ...c,
    other: profiles.find(p => p.id === (c.user_a === user?.id ? c.user_b : c.user_a)),
    last: latest[c.id], count: unread[c.id] || 0,
  })).find(c => c.id === activeChat);
  const currentName = selected?.other?.display_name || 'Собеседник';
  const peerPresence = selected?.other ? presence[selected.other.id] : undefined;
  const activityText:Record<string,string>={typing:'Печатает…',voice:'Записывает голосовое…',video:'Записывает видео…',sticker:'Выбирает стикер…',file:'Выбирает файл…'};
  const activePeerKind=visiblePeerActivity(peerActivity,activeChat,Date.now());
  const peerStatus = activePeerKind?activityText[activePeerKind]||formatPresence(peerPresence,clock):peerRecording?'Записывает голосовое…':typing?'Печатает…':formatPresence(peerPresence,clock);
  const currentPeerState=activeChat?peerStates[activeChat]:undefined;
  const filteredChats = chats.filter(c => (c.other?.display_name || '').toLocaleLowerCase('ru-RU').includes(search.toLocaleLowerCase('ru-RU')));
  useEffect(()=>{if(chatSearchOpen&&chatQuery.trim()&&searchMatches.length){const match=searchMatches[Math.min(searchPosition,searchMatches.length-1)];requestAnimationFrame(()=>document.getElementById('msg-'+match.id)?.scrollIntoView({behavior:'smooth',block:'center'}));}},[chatQuery,chatSearchOpen,searchMatches.length]);
  const filteredContacts = contacts.filter(p => p.display_name.toLocaleLowerCase('ru-RU').includes(search.toLocaleLowerCase('ru-RU')));
  const unreadTotal = Object.values(unread).reduce((sum, n) => sum + n, 0);


  // CONNECT_PWA_HOME_ICON_BADGE_V1 — authoritative foreground reconciliation.
  const [badgeCalls,setBadgeCalls]=useState<{userId:string;count:number;latest:string}>({userId:'',count:0,latest:''});
  useEffect(()=>{
    const listener=(event:Event)=>{
      const item=(event as CustomEvent<{userId:string;count:number;latest:string}>).detail;
      if(!item?.userId||item.userId!==user?.id)return;
      const count=Math.min(9999,Math.max(0,Math.floor(Number(item.count)||0)));
      const latest=typeof item.latest==='string'?item.latest:'';
      setBadgeCalls(prev=>prev.userId===item.userId&&prev.count===count&&prev.latest===latest?prev:{userId:item.userId,count,latest});
    };
    window.addEventListener('connect:badge:missed',listener);
    return()=>window.removeEventListener('connect:badge:missed',listener);
  },[user?.id]);
  // Include chats already read: their last known message time prevents a delayed push
  // from turning a cleared badge back on.
  const badgeMessages=useMemo(()=>Object.fromEntries(
    [...new Set([...Object.keys(latest),...Object.keys(unread)])].map(id=>[id,Math.max(0,unread[id]||0)])
  ),[unread,latest]);
  const badgeMessageLatest=useMemo(()=>Object.fromEntries(Object.keys(badgeMessages).map(id=>[id,latest[id]?.created_at||''])),[badgeMessages,latest]);
  const badgeSignature=JSON.stringify({chats:badgeMessages,latest:badgeMessageLatest});
  useEffect(()=>{
    if(window.ConnectAndroid)return;
    const userId=user?.id||'';
    const calls=badgeCalls.userId===userId?badgeCalls.count:0;
    const count=userId?Math.min(9999,unreadTotal+calls):0;
    const nav=navigator as Navigator&{setAppBadge?:(n:number)=>Promise<void>;clearAppBadge?:()=>Promise<void>};
    // The browser displays the badge only when installed/permissioned; no extra prompt.
    if(count>0)void nav.setAppBadge?.(count).catch(()=>{});
    else if(nav.clearAppBadge)void nav.clearAppBadge().catch(()=>{});
    else void nav.setAppBadge?.(0).catch(()=>{});
    if(!('serviceWorker'in navigator))return;
    const snapshot={type:'CONNECT_BADGE_SNAPSHOT',userId,
      chats:userId?badgeMessages:{},latest:userId?badgeMessageLatest:{},
      missed:calls,callsLatest:badgeCalls.userId===userId?badgeCalls.latest:''};
    const send=(worker:ServiceWorker|null|undefined)=>worker?.postMessage(snapshot);
    if(navigator.serviceWorker.controller)send(navigator.serviceWorker.controller);
    else void navigator.serviceWorker.ready.then(reg=>send(reg.active)).catch(()=>{});
  },[user?.id,unreadTotal,badgeSignature,badgeCalls.userId,badgeCalls.count,badgeCalls.latest]);
  function clearConversation(id: string) {
    if (!user || !window.confirm('Очистить переписку только на этом устройстве? У собеседника сообщения останутся.')) return;
    const next={...clearedChats,[id]:new Date().toISOString()};
    setClearedChats(next);
    try { localStorage.setItem('connect-cleared-chats:'+user.id,JSON.stringify(next)); } catch {}
    if (activeChat===id) exitChat();
    setNotice('Переписка скрыта на этом устройстве');
  }
  function enterChat(id: string) { setPeerActivity(null);setTyping(false);setPeerRecording(false);setFilePickerOpen(false);setVideoNoteRecording(false);setChatDisplayReady(user?.id&&(warmedChatWindows.current.get(user.id+":"+id)||0)>Date.now()?id:null); resetChatTools(); setListActions(null); setActiveChat(id); setTab('chats'); setSearch(''); setReplyTo(null); setEditing(null); setDraft(''); setMenuMessage(null); }
  useEffect(() => {
    function openFromAndroid() {
      const chatId=window.__connectAndroidPendingChat;
      if(!chatId || !conversations.some(c=>c.id===chatId)) return;
      delete window.__connectAndroidPendingChat;
      enterChat(chatId);
    }
    window.addEventListener('connect:android-open-chat',openFromAndroid);
    openFromAndroid();
    return ()=>window.removeEventListener('connect:android-open-chat',openFromAndroid);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[conversations,user?.id]);
  function exitChat() { setFilePickerOpen(false);setVideoNoteRecording(false);setPeerActivity(null);setPeerRecording(false);captureChatAnchor(); flushVisibleRead(); resetChatTools(); setActiveChat(null); setReplyTo(null); setEditing(null); setDraft(''); setMenuMessage(null); setTyping(false); }
  function switchTab(t: Tab) { setSettingsPage('home'); setFilePickerOpen(false);setStickerPicker(false); setTab(t); setSearch(''); setNotice(''); setProfileView(null); setProfileMediaOpen(null); }
  // Keep one in-memory navigation stack. Swipe restoration must not create new entries.
  useEffect(() => {
    const history = gestureHistory.current;
    if(!user?.id) { history.owner='';history.entries=[];history.cursor=-1;history.restoring=false;return; }
    if(history.owner!==user.id) { history.owner=user.id;history.entries=[];history.cursor=-1;history.restoring=false; }
    const view:ConnectGestureView={tab,chat:activeChat,profile:profileView,media:profileMediaOpen,settings:settingsPage};
    if(history.restoring) { history.restoring=false;return; }
    const same=(a:ConnectGestureView|undefined,b:ConnectGestureView)=>Boolean(a && a.tab===b.tab && a.chat===b.chat && a.profile===b.profile && a.media===b.media && a.settings===b.settings);
    if(same(history.entries[history.cursor],view))return;
    // Native back buttons and bottom tabs must move the cursor too, not push duplicate screens.
    if(same(history.entries[history.cursor-1],view)){history.cursor--;return;}
    if(same(history.entries[history.cursor+1],view)){history.cursor++;return;}
    history.entries=[...history.entries.slice(0,history.cursor+1),view].slice(-24);
    history.cursor=history.entries.length-1;
  },[user?.id,tab,activeChat,profileView,profileMediaOpen,settingsPage]);

  useEffect(() => {
    if(!user?.id || isNativeMediaRuntime())return;
    const shell=shellRef.current;
    if(!shell)return;
    // CONNECT_PWA_LIST_PARITY_GESTURE_V1_20261114: PWA-only layout, never Android WebView.
    shell.setAttribute('data-connect-pwa-list-parity','true');
    let started:{x:number;y:number;edge:'back'|'forward'}|null=null;
    function start(e: Event){
      started=null;
      // This is a DOM listener, not the React TouchEvent imported for message gestures.
      const touches=(e as Event & {touches:TouchList}).touches;
      if(touches.length!==1 || crop || mediaViewer || videoNoteOpen || !!menuMessage || !!forwardIds.length || selectionMode || stickerPicker || chatSearchOpen || chatActions)return;
      if(document.querySelector('.connect-call-backdrop,.connect-call-history-screen'))return;
      // A root tab never starts swipe navigation, even away from the bottom dock.
      const currentView=gestureHistory.current.entries[gestureHistory.current.cursor];
      if(!currentView || (!currentView.chat && !currentView.profile && !currentView.media && currentView.settings==='home'))return;
      const target=e.target;
      // Keep the entire bottom navigation dock outside swipe history, even near screen edges.
      if(target instanceof Element && target.closest('.bottom-nav,.nav-tab,.connect-calls-tab'))return;
      const dock=shell!.querySelector<HTMLElement>('.bottom-nav');
      if(dock && touches[0].clientY>=dock.getBoundingClientRect().top-12)return;
      if(target instanceof Element && target.closest('input,textarea,select,[contenteditable="true"],.bubble,.context-overlay,.sticker-picker,.connect-vnote-backdrop,.connect-media-overlay'))return;
      const rect=shell!.getBoundingClientRect(),x=touches[0].clientX,y=touches[0].clientY;
      if(x>=rect.left && x<=rect.left+28)started={x,y,edge:'back'};
      else if(x<=rect.right && x>=rect.right-28)started={x,y,edge:'forward'};
    }
    function end(e: Event){
      const changedTouches=(e as Event & {changedTouches:TouchList}).changedTouches;
      if(!started || changedTouches.length!==1)return;
      const origin=started;started=null;
      // Do not navigate if a gesture ends on or within the bottom dock's hit zone.
      const dock=shell!.querySelector<HTMLElement>('.bottom-nav');
      if((e.target instanceof Element && e.target.closest('.bottom-nav,.nav-tab,.connect-calls-tab')) ||
        (dock && changedTouches[0].clientY>=dock.getBoundingClientRect().top-12))return;
      const dx=changedTouches[0].clientX-origin.x,dy=changedTouches[0].clientY-origin.y;
      const direction=connectSwipeDirection(origin.edge,dx,dy);
      if(!direction)return;
      const history=gestureHistory.current,step=history.cursor+direction;
      if(step<0||step>=history.entries.length)return;
      const target=history.entries[step];
      if(target.chat && !conversations.some(c=>c.id===target.chat))return;
      if(target.profile && !profiles.some(p=>p.id===target.profile))return;
      if(!connectAllowHistorySwipe(history.entries[history.cursor],target,direction))return;
      e.preventDefault();
      history.cursor=step;
      history.restoring=true;
      if(activeChat && target.chat!==activeChat)exitChat();
      if(target.chat && target.chat!==activeChat)enterChat(target.chat);
      if(!target.chat)setActiveChat(null);
      if(target.profile)showProfile(target.profile);
      else {setProfileView(null);setProfileMediaOpen(null);}
      setProfileMediaOpen(target.media);
      setTab(target.tab);setSettingsPage(target.settings);setSearch('');setListActions(null);setStickerPicker(false);
    }
    function cancel(){started=null;}
    shell.addEventListener('touchstart',start,{passive:true});
    shell.addEventListener('touchend',end,{passive:false});
    shell.addEventListener('touchcancel',cancel,{passive:true});
    return()=>{shell.removeEventListener('touchstart',start);shell.removeEventListener('touchend',end);shell.removeEventListener('touchcancel',cancel);};
  },[user?.id,tab,activeChat,profileView,profileMediaOpen,settingsPage,crop,mediaViewer,videoNoteOpen,menuMessage,forwardIds.length,selectionMode,stickerPicker,chatSearchOpen,chatActions,conversations,profiles]);

  async function openContact(p: Profile) {
    if (!supabase || !user || busy) return;
    setBusy(true); setNotice('');
    let chat = conversations.find(c => (c.user_a === user.id && c.user_b === p.id) || (c.user_b === user.id && c.user_a === p.id));
    if (!chat) {
      const [a, b] = [user.id, p.id].sort();
      const { data, error } = await supabase.from('conversations').upsert({ user_a: a, user_b: b }, { onConflict: 'user_a,user_b' }).select('id,user_a,user_b,created_at').single();
      if (error || !data) { setBusy(false); setNotice('Не удалось открыть чат: ' + (error?.message || 'Ошибка')); return; }
      chat = data as Conversation; setConversations(prev => [chat!, ...prev.filter(c => c.id !== chat!.id)]);
    }
    setBusy(false); enterChat(chat.id);
  }

  function startReply(m: Message) { setReplyTo(m); setEditing(null); setMenuMessage(null); inputRef.current?.focus(); }
  function startEdit(m: Message) { setEditing(m); setReplyTo(null); setDraft(m.body); setMenuMessage(null); inputRef.current?.focus(); }
  function cancelCompose() { setEditing(null); setReplyTo(null); setDraft(''); }
  async function copyText(m: Message) {
    try {
      if(window.ConnectNative)await window.ConnectNative.request('clipboard',{text:m.body});
      else await navigator.clipboard.writeText(m.body);
      setNotice('Текст скопирован');
    }
    catch { setNotice('Не удалось скопировать текст'); }
    setMenuMessage(null);
  }
  async function deleteMessage(m: Message) {
    if (!supabase || !user || busy || m.sender_id !== user.id || m.deleted_at) return;
    setMenuMessage(null);
    if (!window.confirm('Удалить это сообщение у обоих участников?')) return;
    setBusy(true);
    const { error } = await eraseMessage(m);
    setBusy(false);
    if (error) { setNotice('Не удалось удалить: ' + error.message); return; }
    setMessages(prev => prev.filter(x => x.id !== m.id));
  }
  const optimisticSend=useRef<{id:string;chat:string;body:string;reply:string|null;at:string}|null>(null);
  async function sendMessage(e: FormEvent) {
    e.preventDefault();
    if (!supabase || !user || !activeChat || !draft.trim() || busy) return;
    const body=draft.trim(),chat=activeChat,reply=replyTo?.id||null;
    setBusy(true);setNotice('');
    if(editing){
      const {error}=await supabase.from('messages').update({body}).eq('id',editing.id).eq('sender_id',user.id);
      setBusy(false);if(error){setNotice('Не удалось изменить: '+error.message);return;}
      setMessages(prev=>prev.map(m=>m.id===editing.id?{...m,body,edited_at:new Date().toISOString()}:m));
      cancelCompose();return;
    }
    const tempId='local-'+crypto.randomUUID(),at=new Date().toISOString();
    optimisticSend.current={id:tempId,chat,body,reply,at};
    const optimistic:Message={id:tempId,conversation_id:chat,sender_id:user.id,body,created_at:at,
      edited_at:null,deleted_at:null,reply_to:reply,attachment_path:null,attachment_name:null,
      attachment_type:null,attachment_size:null,attachment_kind:null};
    setMessages(prev=>[...prev,optimistic].sort(compareChatMessages));
    setDraft('');setReplyTo(null);lastKeypress.current=0;void updateTyping(chat,false);
    requestAnimationFrame(()=>{const el=scrollRef.current;if(el&&activeChat===chat)el.scrollTop=el.scrollHeight;});
    const {data,error}=await supabase.from('messages').insert({conversation_id:chat,sender_id:user.id,body,reply_to:reply}).select(MESSAGE_COLUMNS).single();
    setBusy(false);
    if(error||!data){
      setMessages(prev=>prev.filter(m=>m.id!==tempId));
      if(activeChat===chat){setDraft(current=>current||body);setReplyTo(current=>current||replyTo);}
      setNotice('Не удалось отправить: '+(error?.message||'Ошибка'));
      if(optimisticSend.current?.id===tempId)optimisticSend.current=null;
      return;
    }
    const m=data as Message;
    if(optimisticSend.current?.id===tempId)optimisticSend.current=null;
    setMessages(prev=>{
      const without=prev.filter(x=>x.id!==tempId);
      return without.some(x=>x.id===m.id)?without:[...without,m].sort(compareChatMessages);
    });
    setLatest(prev=>({...prev,[chat]:m}));
  }


  // CONNECT_PWA_CHAT_MEDIA_ENTRY_V2
  useEffect(() => {
    if(!supabase||!user)return;
    let cancelled=false;
    const client=supabase,viewer=user.id,epoch=mediaCacheEpoch();
    const current=()=>!cancelled&&mediaCacheOwner()===viewer&&mediaCacheEpoch()===epoch;
    // Reconsider existing entries on chat entry; the resolver owns their real TTL.
    if(isNativeMediaRuntime()){
      if(!activeChat)return;
      const selected=messages.filter(m=>!m.deleted_at&&m.conversation_id===activeChat);
      const paths=Array.from(new Set([...selected].reverse().flatMap(m=>[...(m.attachment_path?[m.attachment_path]:[]),...parseAlbum(m.body).map(x=>x.path)])));
      let cursor=0,audioWarm=0;
      const worker=async()=>{
        while(current()&&cursor<paths.length){
          const path=paths[cursor++],meta=selected.find(m=>m.attachment_path===path);
          try{
            const url=await resolveAttachmentMedia(path,viewer);
            if(!url||!current())continue;
            setAttachmentUrls(prev=>!current()||prev[path]===url?prev:{...prev,[path]:url});
            // No audio original is downloaded on chat entry.
          }catch{/* One failed attachment must not block the rest. */}
        }
      };
      void Promise.all(Array.from({length:Math.min(4,paths.length)},()=>worker())).catch(()=>{});
      return()=>{cancelled=true;};
    }
    if(!activeChat||historyReadyChat!==activeChat)return;
    const chatId=activeChat;
    // Newest first. UI can open while older attachments continue preparing.
    const entries=[...new Map(messages.filter(m=>m.conversation_id===chatId&&!m.deleted_at&&!serverDeleted.current.has(m.id))
      .flatMap(m=>[
        ...(m.attachment_path?[{path:m.attachment_path,kind:m.attachment_kind||'file',size:m.attachment_size||0}]:[]),
        ...parseAlbum(m.body).map(x=>({path:x.path,kind:x.kind,size:0}))
      ]).filter(item=>Boolean(item.path)).map(item=>[item.path,item] as const)).values()].reverse();
    // Set readiness as soon as the recent set is prepared; outer timer is a hard cap.
    let offset=0,recentLeft=Math.min(10,entries.length);
    if(!recentLeft)setChatDisplayReady(chatId);
    const worker=async()=>{
      while(current()&&offset<entries.length){
        const index=offset++,item=entries[index],path=item.path;
        try{
          const url=await resolveAttachmentMedia(path,viewer);
          if(!url||!current())continue;
          setAttachmentUrls(prev=>!current()||prev[path]===url?prev:{...prev,[path]:url});
          if(item.kind==='image'&&supportsPhotoPreview(path)){
            const thumb=photoPreviewPath(path),thumbIdentity='/storage/v1/object/sign/connect-attachments/'+thumb;
            let local=await resolveCachedMedia(thumbIdentity,viewer);
            if(!isCachedMediaUrl(local)){
              const thumbUrl=await resolveAttachmentMedia(thumb,viewer);
              if(thumbUrl){
                await prefetchCachedMedia(thumbUrl,viewer);
                const hydrated=await resolveCachedMedia(thumbIdentity,viewer);
                local=isCachedMediaUrl(hydrated)?hydrated:thumbUrl;
              }else local='';
            }
            if(current())setPhotoPreviews(prev=>!current()||prev[path]=== (local||null)?prev:{...prev,[path]:local||null});
          }
          if(item.kind==='video')await cachedChatPoster(path).catch(()=>null);
          // No original prefetch: the first playback response persists its bytes.
        }catch{/* Never let a failed attachment block message navigation. */}
        finally{
          if(index<10&&--recentLeft===0&&current()){
            warmedChatWindows.current.set(viewer+':'+chatId,Date.now()+42*60*1000);
            setChatDisplayReady(chatId);
          }
        }
      }
    };
    void Promise.all(Array.from({length:Math.min(3,entries.length)},()=>worker())).catch(()=>{});
    return()=>{cancelled=true;};
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[activeChat,historyReadyChat,messages,user?.id]);

  useEffect(()=>{
    if(!supabase||!user)return;
    const owner=user.id,epoch=mediaCacheEpoch();let cancelled=false;
    const paths=[...new Set(messages.filter(m=>m.conversation_id===activeChat).flatMap(m=>[
      ...(m.attachment_kind==='image'&&m.attachment_path?[m.attachment_path]:[]),
      ...parseAlbum(m.body).filter(x=>x.kind==='image').map(x=>x.path)
    ]).filter(supportsPhotoPreview))].filter(path=>
      !photoPreviewRequests.current.has(path)&&!photoPreviewRetryTimers.current.has(path)&&
      (photoPreviewAttempts.current.get(path)||0)<3);
    if(!paths.length)return;
    paths.forEach(path=>{
      photoPreviewRequests.current.add(path);
      photoPreviewAttempts.current.set(path,(photoPreviewAttempts.current.get(path)||0)+1);
    });
    void Promise.all(paths.map(async path=>{
      try{
        const local=await resolveCachedStorageFile(owner,'connect-attachments',photoPreviewPath(path));
        if(local)return {path,url:local};
        const signed=await resolveAttachmentMedia(photoPreviewPath(path),owner);
        if(!signed)return {path,url:null};void prefetchCachedMedia(signed,owner);
        return {path,url:signed};
      }catch{return {path,url:null};}
    })).then(items=>{
      if(!cancelled&&activePreviewUser.current===owner&&mediaCacheEpoch()===epoch){
        setPhotoPreviews(prev=>{const next={...prev};for(const item of items)next[item.path]=item.url;return next;});
        for(const item of items){if(item.url)photoPreviewAttempts.current.delete(item.path);else retryPhotoPreview(item.path);}
      }
    }).finally(()=>{for(const path of paths)photoPreviewRequests.current.delete(path);});
    return()=>{cancelled=true;for(const path of paths)photoPreviewRequests.current.delete(path);};
  },[messages,activeChat,user?.id,photoPreviewRetry]);
  useEffect(()=>{
    photoPreviewRequests.current.clear();photoPreviewAttempts.current.clear();
    for(const timer of photoPreviewRetryTimers.current.values())window.clearTimeout(timer);
    photoPreviewRetryTimers.current.clear();setPhotoPreviews({});
  },[user?.id]);
  useEffect(()=>{
    const online=()=>{photoPreviewRequests.current.clear();photoPreviewAttempts.current.clear();setPhotoPreviewRetry(v=>v+1);};
    window.addEventListener('online',online);return()=>window.removeEventListener('online',online);
  },[]);

  // Prefetch only small preview images and avatars. Never bulk-download
  // large original videos or audio on slow/mobile connections.
  useEffect(()=>{
    if(!user?.id)return;
    const connection=(navigator as Navigator & {connection?:{saveData?:boolean;effectiveType?:string}}).connection;
    if(connection?.saveData||connection?.effectiveType==='2g')return;
    const paths=messages.filter(m=>m.conversation_id===activeChat).slice(-35).flatMap(m=>[
      ...(m.attachment_kind==='image'&&m.attachment_path?[m.attachment_path]:[]),
      ...parseAlbum(m.body).filter(x=>x.kind==='image').map(x=>x.path)
    ]);
    const urls=[...new Set([...Object.values(avatarUrls), ...paths.map(p=>photoPreviews[p]).filter((v):v is string=>typeof v==='string')])].filter(Boolean).slice(-22);
    let stopped=false;
    const timer=window.setTimeout(()=>{void(async()=>{for(const src of urls){if(stopped)break;await prefetchCachedMedia(src,user.id);}})();},650);
    return()=>{stopped=true;window.clearTimeout(timer);};
  },[user?.id,activeChat,photoPreviews,avatarUrls,messages]);

  function isKeyboardSticker(m: Message): boolean {
    return m.attachment_kind === 'image' && /^sticker-\d+\.(png|webp|gif|jpe?g)$/i.test(m.attachment_name || '');
  }

  // Connect iOS sticker favorites v1: save a private durable copy, not a temporary photo link.
  async function saveKeyboardStickerFavorite(m: Message) {
    if (!supabase || !user || !m.attachment_path || !isKeyboardSticker(m) || busy) return;
    setMenuMessage(null);
    setBusy(true);
    let storedPath: string | null = null;
    try {
      const source = await supabase.storage.from('connect-attachments').download(m.attachment_path);
      if (source.error || !source.data) throw new Error(source.error?.message || 'Файл недоступен');
      let imageBlob: Blob = await prepareStickerFile(new File(
        [source.data],m.attachment_name||'sticker.png',
        {type:(m.attachment_type||source.data.type||'image/png').toLowerCase()}
      ),convertStickerOnServer);
      const mime=imageBlob.type;
      const hash = await crypto.subtle.digest('SHA-256', await imageBlob.arrayBuffer());
      const fingerprint = Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, '0')).join('').slice(0, 48);
      const name = 'iOS-' + fingerprint;
      let pack = customPacks.find(item => item.owner_id === user.id && item.name === IOS_FAVORITE_PACK);
      if (!pack) {
        const existing = await supabase.from('connect_sticker_packs')
          .select('id,name,emoji,owner_id,is_public,created_at')
          .eq('owner_id', user.id).eq('name', IOS_FAVORITE_PACK).maybeSingle();
        if (existing.error) throw existing.error;
        if (existing.data) pack = existing.data as CustomPack;
        else {
          const created = await supabase.from('connect_sticker_packs')
            .insert({name:IOS_FAVORITE_PACK,emoji:'⭐',owner_id:user.id,is_public:false})
            .select('id,name,emoji,owner_id,is_public,created_at').single();
          if (created.error || !created.data) throw created.error || new Error('Не удалось создать избранное');
          pack = created.data as CustomPack;
        }
      }
      const duplicate = await supabase.from('connect_stickers').select('id')
        .eq('pack_id', pack.id).eq('name', name).limit(1);
      if (duplicate.error) throw duplicate.error;
      if (duplicate.data?.length) {
        setNotice('Этот стикер уже в избранном');
        await loadCustomStickers();
        return;
      }
      const ext = mime === 'image/gif' ? 'gif' : mime === 'image/webp' ? 'webp' : 'png';
      storedPath = `${user.id}/${pack.id}/${crypto.randomUUID()}.${ext}`;
      const uploaded = await supabase.storage.from('connect-stickers')
        .upload(storedPath, imageBlob, {contentType:mime,upsert:false});
      if (uploaded.error) throw uploaded.error;
      const inserted = await supabase.from('connect_stickers')
        .insert({pack_id:pack.id,name,storage_path:storedPath});
      if (inserted.error) throw inserted.error;
      storedPath = null;
      await loadCustomStickers();
      setNotice('Стикер добавлен в избранное');
    } catch (error) {
      if (storedPath) await supabase.storage.from('connect-stickers').remove([storedPath]);
      setNotice('Не удалось сохранить стикер: ' + (error instanceof Error ? error.message : String(error)));
    } finally { setBusy(false); }
  }

  function handleComposerPaste(event: React.ClipboardEvent<HTMLInputElement>) {
    // iOS custom keyboard stickers may be delivered as image clipboard items.
    const clipboard = event.clipboardData;
    if (!clipboard || busy || recording || editing) return;
    const item = Array.from(clipboard.items || []).find(entry => entry.kind === 'file' && entry.type.startsWith('image/'));
    const pasted = item?.getAsFile() || Array.from(clipboard.files || []).find(file => file.type.startsWith('image/'));
    if (!pasted) return; // Keep normal text and Unicode emoji paste untouched.
    event.preventDefault();
    const ext = pasted.type === 'image/gif' ? 'gif' : pasted.type === 'image/webp' ? 'webp' : pasted.type === 'image/jpeg' ? 'jpg' : 'png';
    const image = new File([pasted], `sticker-${Date.now()}.${ext}`, { type: pasted.type || 'image/png' });
    void sendAttachment(image);
  }

  function chooseAttachments(list:FileList|null){
    const files=Array.from(list||[]);
    if(!files.length)return;
    setPendingFiles(prev=>[...prev,...files].slice(0,20));
    if(files.length+pendingFiles.length>20)setNotice('Можно выбрать не более 20 файлов за раз');
  }
  async function sendSelectedFiles(){
    if(!pendingFiles.length||busy)return;
    const files=[...pendingFiles];
    const media=files.filter(f=>f.type.startsWith('image/')||f.type.startsWith('video/'));
    const docs=files.filter(f=>!f.type.startsWith('image/')&&!f.type.startsWith('video/'));
    if(media.length&&docs.length){setNotice('Выберите отдельно медиа для альбома и документы');return}
    if(files.some(f=>f.size<1||f.size>100*1024*1024)){setNotice('Максимальный размер одного файла — 100 МБ');return}
    if(docs.length){
      for(const file of docs)await sendAttachment(file);
      setPendingFiles([]);
      return;
    }
    if(media.length===1){await sendAttachment(media[0]);setPendingFiles([]);return}
    await sendAlbum(media);
  }
  async function sendAlbum(files:File[]){
    if(!supabase||!user||!activeChat||busy||files.length<2)return;
    const client=supabase,uid=user.id,chatId=activeChat;
    setBusy(true);setUploadProgress(0);setNotice('');
    const items:AlbumItem[]=[];
    try{
      const {data:{session}}=await client.auth.getSession();
      if(!session)throw Error('Сессия завершена');
      for(let i=0;i<files.length;i++){
        let file=files[i];
        // Reduce supported media BEFORE creating thumbnails, uploading, or recording album MIME.
        const prepared=await connectOptimizeMedia(file,{native:isNativeMediaRuntime(),onProgress:f=>setUploadProgress(Math.round(((i+f*.35)/files.length)*100))});
        file=prepared.file;
        let path=`${chatId}/${uid}/${crypto.randomUUID()}`;
        let thumb:Blob|null=null,poster:Blob|null=null;
        if(file.type.startsWith('image/') && file.type!=='image/gif'){
          const size=await connectImageFileSize(file);
          if(size&&size.width<100000&&size.height<100000){
            path+=`__img_${size.width}x${size.height}`;
            thumb=await makePhotoPreview(file);
          }
        } else if(file.type.startsWith('video/')){
          const info=await connectVideoFilePreview(file);
          if(info&&info.size.width<100000&&info.size.height<100000){
            path+=`__vid_${info.size.width}x${info.size.height}`;
            poster=info.poster;
          }
        }
        if(file.size<=6*1024*1024){
          const {error}=await client.storage.from('connect-attachments').upload(path,file,{contentType:file.type||'application/octet-stream',upsert:false});
          if(error)throw error;
        }else{
          await new Promise<void>((resolve,reject)=>{
            const upload=new tus.Upload(file,{
              endpoint:useSupabaseProxy?window.location.origin+'/supabase-storage/storage/v1/upload/resumable':`${supabaseUrl.replace('.supabase.co','.storage.supabase.co')}/storage/v1/upload/resumable`,
              retryDelays:[0,3000,5000,10000,20000],headers:{authorization:`Bearer ${session.access_token}`,'x-upsert':'false'},
              uploadDataDuringCreation:true,removeFingerprintOnSuccess:true,
              metadata:{bucketName:'connect-attachments',objectName:path,contentType:file.type||'application/octet-stream'},chunkSize:6*1024*1024,
              onError:reject,onSuccess:()=>resolve(),onProgress:(done,total)=>setUploadProgress(Math.round(((i+done/total)/files.length)*100))
            });upload.start();
          });
        }
        if(thumb)await client.storage.from('connect-attachments').upload(photoPreviewPath(path),thumb,{contentType:'image/webp',upsert:false}).catch(()=>{});
        if(poster)await client.storage.from('connect-attachments').upload(path+'__poster.jpg',poster,{contentType:'image/jpeg',upsert:false}).catch(()=>{});
        items.push({path,name:file.name.slice(0,240),kind:file.type.startsWith('video/')?'video':'image'});
        setUploadProgress(Math.round((i+1)/files.length*100));
      }
      const {data,error}=await client.from('messages').insert({conversation_id:chatId,sender_id:uid,body:ALBUM_PREFIX+JSON.stringify(items)+']]',reply_to:replyTo?.id||null}).select(MESSAGE_COLUMNS).single();
      if(error||!data)throw error||Error('Не удалось создать альбом');
      const m=data as Message;
      setMessages(prev=>prev.some(x=>x.id===m.id)?prev:[...prev,m]);
      setLatest(prev=>({...prev,[chatId]:m}));
      setReplyTo(null);setPendingFiles([]);
      const urls=await Promise.all(items.map(async x=>({path:x.path,url:await resolveAttachmentMedia(x.path,uid)})));
      setAttachmentUrls(prev=>{if(mediaCacheOwner()!==uid)return prev;const next={...prev};urls.forEach(x=>{if(x.url)next[x.path]=x.url});return next});
      requestAnimationFrame(()=>{if(scrollRef.current)scrollRef.current.scrollTop=scrollRef.current.scrollHeight});
    }catch(e){setNotice('Не удалось отправить альбом: '+(e instanceof Error?e.message:String(e)))}
    finally{setBusy(false);setUploadProgress(null)}
  }
  async function sendAttachment(file: File, kindOverride?: 'audio') {
    if (!supabase || !user || !activeChat || busy) return;
    if (file.size < 1 || file.size > 100*1024*1024) {setNotice('Максимальный размер файла — 100 МБ');return;}
    const chatId=activeChat;
    const kind = kindOverride || (file.type.startsWith('image/')?'image':file.type.startsWith('video/')?'video':'file');
    let path=`${chatId}/${user.id}/${crypto.randomUUID()}`;
    setBusy(true);setUploadProgress(0);setNotice('');
    try {
      // The same preparation is used for a single file and every item in an album.
      // It retains the original file when iOS cannot safely encode the audio/video.
      const prepared=await connectOptimizeMedia(file,{native:isNativeMediaRuntime(),onProgress:f=>setUploadProgress(Math.round(f*35))});
      file=prepared.file;
      // Locally recorded PWA audio already exists in memory: build its wave
      // without downloading the uploaded object again.
      if(kind==='audio'&&!isNativeMediaRuntime()&&file.size>0&&file.size<=2*1024*1024){
        const localVoiceUrl=URL.createObjectURL(file);
        void prewarmChatWave(user.id,path,localVoiceUrl,file.size).finally(()=>URL.revokeObjectURL(localVoiceUrl));
      }
      // The dimensions travel with the storage path, so the recipient can reserve
      // an accurate layout before downloading a newly sent photo.
      if (kind === 'image' && !/^sticker-\d+\.(?:png|webp|gif|jpe?g)$/i.test(file.name)) {
        const size = await connectImageFileSize(file);
        if (size && size.width < 100000 && size.height < 100000)
          path += `__img_${size.width}x${size.height}`;
      }
      // Create a reliable first-frame preview once for each ordinary video.
      // The dimensions go in its storage path so layout is stable before downloading.
      let photoPreview: Blob | null = null;
      if(kind==='image' && supportsPhotoPreview(path))photoPreview=await makePhotoPreview(file);
      let videoPoster: Blob | null = null;
      if (kind === 'video') {
        const preview = await connectVideoFilePreview(file);
        if (preview && preview.size.width < 100000 && preview.size.height < 100000) {
          if(!/^connect-video-note-\d+\.(?:mp4|webm)$/i.test(file.name))path += `__vid_${preview.size.width}x${preview.size.height}`;
          videoPoster = preview.poster;
        }
      }
      const {data:{session}}=await supabase.auth.getSession();
      if(!session) throw new Error('Сессия завершена. Войдите снова.');
      if (file.size <= 6*1024*1024) {
        const {error}=await supabase.storage.from('connect-attachments').upload(path,file,{contentType:file.type || 'application/octet-stream',upsert:false});
        if(error) throw error;
      } else {
        await new Promise<void>((resolve,reject)=>{
          const upload=new tus.Upload(file,{
            endpoint:useSupabaseProxy ? window.location.origin + '/supabase-storage/storage/v1/upload/resumable' : `${supabaseUrl.replace('.supabase.co','.storage.supabase.co')}/storage/v1/upload/resumable`,
            retryDelays:[0,3000,5000,10000,20000],
            headers:{authorization:`Bearer ${session.access_token}`,'x-upsert':'false'},
            uploadDataDuringCreation:true,
            removeFingerprintOnSuccess:true,
            metadata:{bucketName:'connect-attachments',objectName:path,contentType:file.type || 'application/octet-stream'},
            chunkSize:6*1024*1024,
            onError:reject,
            onSuccess:()=>resolve(),
            onProgress:(done,total)=>setUploadProgress(Math.round(done/total*100)),
          });
          upload.start();
        });
      }
      // Preview uploads are optional and never invalidate the original.
      if(photoPreview && kind==='image'){
        await supabase.storage.from('connect-attachments').upload(photoPreviewPath(path),photoPreview,
          {contentType:'image/webp',upsert:false}).catch(()=>{});
      }
      // The still image is optional: upload failures must not block video messages.
      if (videoPoster && kind === 'video') {
        await supabase.storage.from('connect-attachments').upload(path + '__poster.jpg', videoPoster,
          {contentType:'image/jpeg',upsert:false}).catch(() => {});
      }
      const {data,error}=await supabase.from('messages').insert({
        conversation_id:chatId,sender_id:user.id,body:'',reply_to:replyTo?.id || null,
        attachment_path:path,attachment_name:file.name.slice(0,240),attachment_type:file.type || 'application/octet-stream',
        attachment_size:file.size,attachment_kind:kind
      }).select(MESSAGE_COLUMNS).single();
      if(error || !data) throw error || new Error('Сообщение не создано');
      const m=data as Message;
      setMessages(prev=>prev.some(x=>x.id===m.id)?prev:[...prev,m]);
      setLatest(prev=>({...prev,[chatId]:m}));
      setReplyTo(null);
      const signed=await resolveAttachmentMedia(path,user.id);
      if(signed)setAttachmentUrls(prev=>mediaCacheOwner()===user.id?{...prev,[path]:signed}:prev);
      requestAnimationFrame(()=>{const el=scrollRef.current;if(el)el.scrollTop=el.scrollHeight;});
    } catch(e) {
      setNotice('Не удалось отправить вложение: '+(e instanceof Error?e.message:String(e)));
    } finally {setBusy(false);setUploadProgress(null);}
  }
  async function beginRecording() {
    if(window.ConnectNative){
      if(!activeChat||recording||recordingFinalizing.current)return;
      recordingFinalizing.current=true;
      const chat=activeChat;
      try{
        await window.ConnectNative.request('recordVoice:start');
        if(activeChatRef.current!==chat){await window.ConnectNative.request('recordVoice:cancel');return;}
        recordingChat.current=chat;recordingStarted.current=performance.now();setRecording(true);setRecordSeconds(0);
        void updateRecording(activeChat,true);
        recordInterval.current=window.setInterval(()=>{setRecordSeconds(Math.floor((performance.now()-recordingStarted.current)/1000));const chat=recordingChat.current;if(chat)void updateRecording(chat,true);},1000);
      }catch(e){setNotice(e instanceof Error?e.message:'Не удалось включить микрофон');}
      finally{recordingFinalizing.current=false;}
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder==='undefined') {
      setNotice('Запись звука недоступна в этом браузере');return;
    }
    if (!activeChat || recordingFinalizing.current) return;
    let stream:MediaStream|null=null;
    try {
      stream=await navigator.mediaDevices.getUserMedia({audio:true});
      // Android WebView records/plays Opus in WebM more reliably than MP4 audio.
      const formats=window.ConnectAndroid
        ? ['audio/webm;codecs=opus','audio/webm','audio/mp4;codecs=mp4a.40.2','audio/mp4']
        : ['audio/mp4;codecs=mp4a.40.2','audio/mp4','audio/webm;codecs=opus','audio/webm'];
      const mime=formats.find(x=>MediaRecorder.isTypeSupported(x));
      const recorder=new MediaRecorder(stream,{...(mime?{mimeType:mime}:{}),...(!isNativeMediaRuntime()?{audioBitsPerSecond:56000}:{})});
      audioChunks.current=[];recordingStream.current=stream;mediaRecorder.current=recorder;
      recordingChat.current=activeChat;recordingStarted.current=performance.now();
      let failed=false;let sendOnStop=true;
      recorder.ondataavailable=e=>{if(e.data.size>0)audioChunks.current.push(e.data);};
      recorder.onerror=()=>{failed=true;setNotice('Ошибка записи аудио. Попробуйте ещё раз.');};
      recorder.onstop=()=>{
        const chunks=audioChunks.current;
        const durationMs=performance.now()-recordingStarted.current;
        const chat=recordingChat.current;
        const type=recorder.mimeType || mime || 'audio/webm';
        const blob=new Blob(chunks,{type});
        stream?.getTracks().forEach(track=>track.stop());
        recordingStream.current=null;mediaRecorder.current=null;recordingChat.current=null;
        recordingFinalizing.current=false;recordingSend.current=null;
        if(recordInterval.current!==null)window.clearInterval(recordInterval.current);
        recordInterval.current=null;setRecording(false);setRecordSeconds(0);
        if(chat)void updateRecording(chat,false);
        if(!sendOnStop)return;
        if(failed || blob.size<1000 || durationMs<700){
          setNotice('Голосовое не записалось полностью. Попробуйте ещё раз.');return;
        }
        const ext=type.includes('mp4')?'m4a':type.includes('ogg')?'ogg':'webm';
        void sendAttachment(new File([blob],`Голосовое-${Date.now()}.${ext}`,{type}),'audio');
      };
      recorder.onstart=()=>{recordingStarted.current=performance.now();setRecording(true);setRecordSeconds(0);};
      recorder.start(250);
      void updateRecording(activeChat,true);
      recordInterval.current=window.setInterval(()=>{
        setRecordSeconds(Math.floor((performance.now()-recordingStarted.current)/1000));
        const chat=recordingChat.current;if(chat)void updateRecording(chat,true);
      },250);
      recordingSend.current=(send:boolean)=>{sendOnStop=send;};
    } catch(e){
      stream?.getTracks().forEach(track=>track.stop());
      recordingFinalizing.current=false;
      setNotice('Не удалось включить микрофон: '+(e instanceof Error?e.message:String(e)));
    }
  }
  function finishRecording(send:boolean) {
    if(window.ConnectNative){
      if(recordingFinalizing.current)return;
      recordingFinalizing.current=true;
      const chat=recordingChat.current;
      void window.ConnectNative.request('recordVoice:stop',{send}).then((file:File|null)=>{if(file&&chat===activeChatRef.current)void sendAttachment(file,'audio');})
        .catch(e=>setNotice(e instanceof Error?e.message:'Не удалось завершить запись'))
        .finally(()=>{recordingFinalizing.current=false;recordingChat.current=null;setRecording(false);setRecordSeconds(0);if(recordInterval.current!==null)clearInterval(recordInterval.current);recordInterval.current=null;if(chat)void updateRecording(chat,false);});
      return;
    }
    const recorder=mediaRecorder.current;
    if(!recorder || recorder.state==='inactive' || recordingFinalizing.current)return;
    recordingFinalizing.current=true;recordingSend.current?.(send);
    try{recorder.stop();}catch(e){
      recordingFinalizing.current=false;
      setNotice('Не удалось завершить запись: '+(e instanceof Error?e.message:String(e)));
    }
  }
  async function openNativeVideoNote(){
    if(!window.ConnectNative){setVideoNoteOpen(true);return;}
    const chat=activeChat;nativeVideoChat.current=chat;
    try{const file:File|null=await window.ConnectNative.request('recordVideo:open');if(file&&chat===activeChatRef.current)await sendAttachment(file);}
    catch(e){setNotice(e instanceof Error?e.message:'Не удалось записать видеокружок');}
    finally{if(nativeVideoChat.current===chat)nativeVideoChat.current=null;setVideoNoteRecording(false);if(chat)void updateActivity(chat,null);}
  }
  useEffect(()=>{
    const stopped=(event:Event)=>{const state=(event as CustomEvent).detail;if(state?.kind==='video'){setVideoNoteRecording(nativeVideoActivity(state.recording===true,nativeVideoChat.current,activeChatRef.current));return;}if(state?.kind!=='voice'||state.recording)return;const chat=recordingChat.current;if(recordInterval.current!==null)clearInterval(recordInterval.current);recordInterval.current=null;setRecording(false);setRecordSeconds(0);if(chat)void updateRecording(chat,false);};
    window.addEventListener('connect:native-recording',stopped);
    return()=>window.removeEventListener('connect:native-recording',stopped);
  },[user?.id]);
  useEffect(()=>()=>{if(window.ConnectNative&&recordingChat.current){const chat=recordingChat.current;void window.ConnectNative.request('recordVoice:cancel').catch(()=>{});void updateRecording(chat,false);recordingChat.current=null;if(recordInterval.current!==null)clearInterval(recordInterval.current);recordInterval.current=null;setRecording(false);}},[activeChat]);
  useEffect(()=>{const error=(event:Event)=>setNotice(String((event as CustomEvent).detail||'Ошибка Android'));window.addEventListener('connect:native-error',error);return()=>window.removeEventListener('connect:native-error',error);},[]);
  useEffect(()=>{
    const root=scrollRef.current;
    if(!root||!CSS.supports('content-visibility','auto'))return;
    // Preserve each measured height before letting Chromium skip offscreen
    // message paint. Unmeasured placeholder estimates would move read anchors.
    const observer=new ResizeObserver(entries=>{
      for(const entry of entries){const node=entry.target as HTMLElement;const height=entry.contentRect.height;
        if(height>0){node.style.containIntrinsicSize=`auto ${height}px`;node.style.contentVisibility='auto';}}
    });
    root.querySelectorAll<HTMLElement>('.message-day-group').forEach(node=>observer.observe(node));
    return()=>observer.disconnect();
  },[activeChat,profileView,messages.length]);
  const gallery = visibleMessages.flatMap(m => [
    ...(m.attachment_path && (m.attachment_kind==='image'||m.attachment_kind==='video') && !isVideoNote(m) && !isKeyboardSticker(m)
      ? [{path:m.attachment_path,name:m.attachment_name||'Медиа',kind:m.attachment_kind as 'image'|'video'}] : []),
    ...parseAlbum(m.body),
  ].map(item=>({...item,messageId:m.id,senderId:m.sender_id,createdAt:m.created_at})))
    .filter(item=>Boolean(attachmentUrls[item.path]))
    .map(item=>({...item,url:attachmentUrls[item.path]}));
  const galleryIndex = mediaViewer ? gallery.findIndex(item => item.path === mediaViewer.path) : -1;
  useEffect(()=>{
    if(!mediaViewer || galleryIndex<0)return;
    for(const index of [galleryIndex-1,galleryIndex+1]){
      const item=gallery[index];
      if(item?.kind==='image') { const image=new Image(); image.src=item.url; }
    }
  },[galleryIndex,mediaViewer?.path]);
  function stepGallery(delta:number) {
    if (!mediaViewer || galleryIndex < 0 || !gallery.length) return;
    const next = galleryIndex + delta;
    if (next >= 0 && next < gallery.length) setMediaViewer(gallery[next]);
  }
  useEffect(() => {
    if (!mediaViewer) return;
    const onKey = (event:KeyboardEvent) => {
      if (event.key === 'Escape') setMediaViewer(null);
      if (event.key === 'ArrowLeft') stepGallery(-1);
      if (event.key === 'ArrowRight') stepGallery(1);
    };
    window.addEventListener('keydown',onKey);
    return () => window.removeEventListener('keydown',onKey);
  },[mediaViewer,galleryIndex,gallery.length]);
  async function saveAttachment(path: string, name: string) {
    if (!supabase) return;
    setSavingMedia(true);
    try {
      const filename = (name || 'connect-file').replace(/[\\/\x00-\x1f]/g, '_');
      const {data, error} = await supabase.storage.from('connect-attachments').download(path);
      if (error || !data) throw error || new Error('Файл недоступен');
      const file = new File([data], filename, {type:data.type || 'application/octet-stream'});
      if(window.ConnectNative){const url=URL.createObjectURL(file);const a=document.createElement('a');a.href=url;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);return;}
      // Native share sheets can save media in installed Files/Gallery apps.
      if (navigator.canShare?.({files:[file]}) && navigator.share) {
        try { await navigator.share({files:[file],title:filename}); return; }
        catch (e) { if ((e as Error).name === 'AbortError') return; }
      }
      // Android WebView often ignores blob: downloads. Use a real HTTPS download URL.
      if (/Android/i.test(navigator.userAgent)) {
        const signed = await supabase.storage.from('connect-attachments').createSignedUrl(path,120,{download:filename});
        if (!signed.error && signed.data?.signedUrl) {
          const a=document.createElement('a');a.href=mediaUrl(signed.data.signedUrl);a.target='_blank';a.rel='noopener noreferrer';
          document.body.appendChild(a);a.click();a.remove();return;
        }
      }
      const url = URL.createObjectURL(data);
      const a = document.createElement('a'); a.href=url; a.download=filename;
      document.body.appendChild(a); a.click(); a.remove();
      window.setTimeout(()=>URL.revokeObjectURL(url),60000);
    } catch (e) {
      // A signed URL with Content-Disposition=attachment is a fallback for
      // Android WebViews that do not handle blob: downloads.
      const {data,error} = await supabase.storage.from('connect-attachments').createSignedUrl(path,120,{download:name || 'connect-file'});
      if (!error && data?.signedUrl) window.open(mediaUrl(data.signedUrl),'_blank','noopener,noreferrer');
      else setNotice('Не удалось сохранить вложение: '+(e instanceof Error?e.message:String(e)));
    } finally { setSavingMedia(false); }
  }
  function openMenu(m: Message, element: HTMLElement) {
    if (m.deleted_at) return;
    const rect = element.getBoundingClientRect(); const root = shellRef.current?.getBoundingClientRect();
    const height = root?.height || window.innerHeight;
    const optionsHeight = (m.sender_id === user?.id ? 360 : 270) + (canReact(m) ? 58 : 0);
    setMenuTop(Math.min(Math.max(12, rect.top - (root?.top || 0) - 14), Math.max(12, height - optionsHeight - 12)));
    setMenuSide(m.sender_id === user?.id ? 'right' : 'left');
    setMenuMessage(m); setSwipe(null);
    try { if ('vibrate' in navigator) navigator.vibrate(9); } catch { /* iOS doesn't support vibration */ }
  }
  function clearGestureTimer() { if (gesture.current?.timer !== null && gesture.current?.timer !== undefined) window.clearTimeout(gesture.current.timer); if (gesture.current) gesture.current.timer = null; }
  function touchStart(e: TouchEvent<HTMLDivElement>, m: Message) {
    if (selectionMode) return;
    if (m.deleted_at || !e.touches[0]) return;
    clearGestureTimer(); const touch = e.touches[0]; const element = e.currentTarget;
    gesture.current = { id: m.id, x: touch.clientX, y: touch.clientY, dx: 0, dy: 0, opened: false, timer: window.setTimeout(() => {
      if (gesture.current?.id === m.id) { gesture.current.opened = true; suppressMessageClick.current=Date.now()+1000;openMenu(m, element); }
    }, 480) };
  }
  function touchMove(e: TouchEvent<HTMLDivElement>, m: Message) {
    const g = gesture.current; if (!g || g.id !== m.id || !e.touches[0] || g.opened) return;
    g.dx = e.touches[0].clientX - g.x; g.dy = e.touches[0].clientY - g.y;
    if (Math.abs(g.dx) > 12 || Math.abs(g.dy) > 12) clearGestureTimer();
    if (g.dx > 0 && g.dx > Math.abs(g.dy) * 1.25) setSwipe({ id: m.id, offset: Math.min(76, Math.max(0, g.dx)) });
    else setSwipe(null);
  }
  function touchEnd(m: Message) {
    if (selectionMode) return;
    const g = gesture.current; if (!g || g.id !== m.id) return;
    if(g.opened)suppressMessageClick.current=Date.now()+600;
    clearGestureTimer(); gesture.current = null; setSwipe(null);
    if (!g.opened && g.dx > 58 && g.dx > Math.abs(g.dy) * 1.3 && !m.deleted_at) startReply(m);
  }
  function bubbleKey(e: ReactKeyboardEvent<HTMLDivElement>, m: Message) {
    if(e.target!==e.currentTarget)return;
    if ((e.key === 'Enter' || e.key === ' ') && !m.deleted_at) { e.preventDefault(); openMenu(m, e.currentTarget); }
  }

  async function login(e: FormEvent) {
    e.preventDefault(); if (!supabase) return;
    loginInProgress.current=true;
    setBusy(true); setNotice('');
    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    try {
      const result = await Promise.race([
        supabase.auth.signInWithPassword({ email, password }),
        new Promise<never>((_, reject) => {
          timeoutId = setTimeout(() => reject(new Error('Сервер авторизации не отвечает (15 секунд). Проверьте соединение.')), 15000);
        }),
      ]);
      if (result.error) setNotice('Не удалось войти: ' + result.error.message);
      else {
        try{localStorage.removeItem(CONNECT_LOCAL_LOGOUT_FLAG);}catch{}
        void verifyAuth();
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Ошибка соединения с сервером');
    } finally {
      if (timeoutId !== undefined) clearTimeout(timeoutId);
      loginInProgress.current=false;
      setBusy(false);
    }
  }
  async function savePassword(e: FormEvent) {
    e.preventDefault(); if (!supabase) return;
    if (newPassword.length < 8) { setNotice('Пароль должен содержать не менее 8 символов'); return; }
    setBusy(true); const { error } = await supabase.auth.updateUser({ password: newPassword }); setBusy(false);
    if (error) { setNotice(error.message); return; }
    setSetup(false); setNewPassword(''); setNotice('Пароль установлен');
    window.history.replaceState({}, '', window.location.pathname);
  }
  async function logout() {
    if (!supabase) return;
    // A missing remote session is NOT a reason to leave the private UI unlocked.
    ++authSequence.current;
    verifiedSessionRef.current = false;
    setConnectionStatus('online');
    const accountId=user?.id;
    try{localStorage.setItem(CONNECT_LOCAL_LOGOUT_FLAG,'1');}catch{}
    setAuthGate('denied');setUser(null); setLoading(false); setSetup(false);
    void window.__connectPrepareSession?.(null).catch(()=>{});
    setBusy(true);setNotice('');
    exitChat();setProfiles([]);setConversations([]);setMessages([]);
    setLatest({});setUnread({});readCache.current={};setPassword('');
    setAvatarUrls({});
    if(accountId)forgetUserChatPresentation(accountId);
    warmedChatWindows.current.clear();signedMediaLinks.clear(accountId||'');
    let signoutTimeout:ReturnType<typeof setTimeout>|undefined;
    try {
      const {error}=await Promise.race([
        supabase.auth.signOut({ scope: 'local' }),
        new Promise<{error:Error}>((resolve)=>{signoutTimeout=setTimeout(()=>resolve({error:new Error('signout_timeout')}),4500);}),
      ]);
      if(error && error.name!=='AuthSessionMissingError'){
        setNotice('Локальный выход выполнен. Серверный выход не подтверждён.');
      }
    }catch{
      setNotice('Локальный выход выполнен. Серверный выход не подтверждён.');
    }finally{
      if(signoutTimeout)clearTimeout(signoutTimeout);
      // Even if Supabase returns Auth session missing or the network fails,
      // ensure a cold PWA restart cannot reopen from stale local credentials.
      clearStoredConnectAuth();
      // Android clears SQLite before removing its authenticated owner lease.
      if(accountId&&!window.ConnectNative)void wipeUserHistory(accountId).catch(()=>{});
      setBusy(false);
    }
  }

  const keyboardOpen = frame ? window.innerHeight - frame.height - frame.top > 130 : false;
  const screenStyle: CSSProperties | undefined = frame ? { height: `${frame.height}px`, top: `${frame.top}px`, paddingBottom: keyboardOpen ? '0px' : undefined } : undefined;
  return <div className={'connect-app ' + theme + (keyboardOpen ? ' keyboard-open' : '')} data-visual-scene={visualScene} data-connect-pwa-list-parity={isNativeMediaRuntime() ? 'true' : undefined} ref={shellRef} style={{...screenStyle, '--accent':accent,'--accent2':accent} as CSSProperties}>
    {splashVisible && <ConnectSplashScreen ready={!loading && (!user || directoryReady)} onComplete={finishSplash}/>}
    {user && authGate==='verified' && connectionStatus!=='online' && <div role="status" aria-live="polite"
      style={{position:'fixed',zIndex:1500,top:'calc(env(safe-area-inset-top, 0px) + 10px)',left:'50%',transform:'translateX(-50%)',
        background:'rgba(22,27,34,.9)',color:'#fff',border:'1px solid rgba(255,255,255,.16)',borderRadius:20,
        padding:'5px 12px',fontSize:12,lineHeight:1.4,whiteSpace:'nowrap',pointerEvents:'none',boxShadow:'0 3px 14px rgba(0,0,0,.17)'}}>
      {connectionStatus==='offline'?'Нет соединения':'Восстанавливаем соединение…'}</div>}
    {supabase && user && authGate==='verified' && !setup && <ConnectPushGuardian supabase={supabase} userId={user.id}/>}
    {!supabase ? <div className="connection-error"><Icon name="info" size={32}/><h2>Подключение не настроено</h2><p>Проверьте NEXT_PUBLIC_SUPABASE_URL и NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY в Vercel.</p></div>
      : loading || authGate==='checking' || user&&hydratedOwner!==user.id ? <div className="loading-screen"><img src="/icon-192.png" alt=""/><p>Подключаем Connect…</p></div>
        : authGate==='offline' ? <div className="login-screen" role="status">
            <div className="login-brand"><img src="/icon-192.png" alt=""/><h1>Connect</h1></div>
            <div className="login-form"><h2>Проверка входа</h2><p className="login-hint">Сервер авторизации недоступен. Переписки и настройки закрыты до подтверждения сессии.</p><button className="primary-action" type="button" onClick={()=>void verifyAuth()}>Повторить проверку</button><button className="settings-action secondary" type="button" onClick={()=>void logout()}>Выйти и войти заново</button></div>
          </div>
        : !user || authGate!=='verified' || setup ? <div className="login-screen">
          <div className="login-brand"><img src="/icon-192.png" alt=""/><h1>Connect</h1><p>Личные разговоры. Только свои.</p></div>
          <form className="login-form" onSubmit={setup ? savePassword : login}>
            <h2>{setup ? 'Создать пароль' : 'Вход в Connect'}</h2>
            {setup ? <input className="field" type="password" autoComplete="new-password" minLength={8} required value={newPassword} onChange={e => setNewPassword(e.target.value)} placeholder="Новый пароль (от 8 символов)"/>
              : <><input className="field" type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} placeholder="Электронная почта"/><input className="field" type="password" autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)} placeholder="Пароль"/></>}
            <button className="primary-action" disabled={busy} type="submit">{busy ? 'Подключение…' : setup ? 'Сохранить пароль' : 'Войти'}</button>
            <p className="login-hint">Вход доступен только участникам с учётной записью.</p>
          </form>
          {!setup && <button type="button" className="connect-invite-register" onClick={() => window.dispatchEvent(new Event('connect:open-registration-invite'))}>У меня есть код приглашения</button>}
        </div>
          : profileView && viewedProfile ? <div className="profile-view">
            {profileMediaOpen ? <ConnectProfileMedia key={`${profileView}:${profileMediaOpen}`} client={supabase!} viewerId={user.id} userId={profileView} isOwner={profileView===user.id} kind={profileMediaOpen} onBack={()=>setProfileMediaOpen(null)} onAvatar={selectAvatar}/> : <>
            <header className="profile-top"><button className="icon-btn" type="button" onClick={()=>setProfileView(null)} aria-label="Назад"><Icon name="back" size={25}/></button><strong>{profileView===user.id?'Мой профиль':'Профиль'}</strong></header>
            <div className="profile-content">
              <div className="profile-hero">
                <Avatar size="lg" name={viewedProfile.display_name} id={viewedProfile.id} url={avatarUrls[viewedProfile.id]}/>
                <h2>{viewedProfile.display_name}</h2>
                <p>{viewedProfile.bio || 'Информация о себе не указана'}</p>
                <ConnectMusicStatus client={supabase!} profileId={viewedProfile.id}/>
                {profileView===user.id && <><button type="button" className="avatar-change" disabled={busy} onClick={()=>avatarInput.current?.click()}><Icon name="camera" size={17}/> Изменить фото</button><input ref={avatarInput} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={e=>{selectAvatar(e.target.files?.[0]);e.currentTarget.value='';}}/></>}
              </div>
              <nav className="connect-profile-library-links" aria-label="Медиатека профиля">
                <button type="button" className="connect-profile-library-link" onClick={()=>setProfileMediaOpen('photos')}><span className="connect-profile-library-link-icon" aria-hidden="true">▧</span><span className="connect-profile-library-link-text"><strong>{profileView===user.id ? 'Мои фото' : 'Фото'}</strong><small>{profileView===user.id ? 'Коллекция фотографий и выбор аватара' : 'Фотографии пользователя'}</small></span><span className="connect-profile-library-link-arrow" aria-hidden="true">›</span></button>
                <button type="button" className="connect-profile-library-link" onClick={()=>setProfileMediaOpen('videos')}><span className="connect-profile-library-link-icon" aria-hidden="true">▶</span><span className="connect-profile-library-link-text"><strong>{profileView===user.id ? 'Мои видео' : 'Видео'}</strong><small>{profileView===user.id ? 'Мои видеозаписи' : 'Видеозаписи пользователя'}</small></span><span className="connect-profile-library-link-arrow" aria-hidden="true">›</span></button>
                <button type="button" className="connect-profile-library-link" onClick={()=>setProfileMediaOpen('music')}><span className="connect-profile-library-link-icon" aria-hidden="true">♫</span><span className="connect-profile-library-link-text"><strong>{profileView===user.id ? 'Моя музыка' : 'Музыка'}</strong><small>{profileView===user.id ? 'Треки и встроенный аудиоплеер' : 'Музыка и встроенный плеер'}</small></span><span className="connect-profile-library-link-arrow" aria-hidden="true">›</span></button>
              </nav>
              {profileView===user.id ? <form className="profile-edit connect-profile-edit-inline" onSubmit={saveProfile}>
                <section className="connect-profile-edit-section"><span className="connect-profile-library-link-icon"><Icon name="user" size={24}/></span><div className="connect-profile-edit-fields"><label htmlFor="connect-profile-name">Имя</label><input id="connect-profile-name" maxLength={60} required value={editName} onChange={e=>setEditName(e.target.value)}/></div></section>
                <section className="connect-profile-edit-section"><span className="connect-profile-library-link-icon"><Icon name="info" size={24}/></span><div className="connect-profile-edit-fields"><label htmlFor="connect-profile-bio">Информация о себе</label><textarea id="connect-profile-bio" maxLength={160} rows={3} value={editBio} onChange={e=>setEditBio(e.target.value)} placeholder="Расскажите немного о себе"/></div></section>
                <small>{editBio.length}/160 · Фото JPG, PNG или WebP до 2 МБ</small>
                <button type="submit" className="primary-action" disabled={busy}>Сохранить изменения</button>
              </form> : <div className="profile-about"><span>О себе</span><p>{viewedProfile.bio || 'Пока ничего не рассказал(а)'}</p></div>}
            </div>
            </>}
          </div>
          : activeChat && selected ? <div className={"chat-view"+(!isNativeMediaRuntime()&&chatDisplayReady!==activeChat?" connect-chat-preparing":"")}>
            <header className="chat-header">
              <button type="button" className="icon-btn back-btn" onClick={exitChat} aria-label="Назад к чатам"><Icon name="back" size={28}/></button>
              <button type="button" className="chat-person-link" onClick={()=>selected.other && showProfile(selected.other.id)}>
                <Avatar name={currentName} id={selected.other?.id} url={selected.other ? avatarUrls[selected.other.id] : undefined}/>
                <span className="chat-header-person"><strong>{currentName}</strong><small className={typing || peerRecording || peerActivity ? 'typing-label' : ''}>{peerStatus}</small></span>
              </button>
              <button type="button" className="icon-btn chat-clear-btn" aria-label="Меню чата" onClick={()=>setChatActions(v=>!v)}><Icon name="dots" size={23}/></button>
              {chatActions&&<div className="chat-actions-menu"><button type="button" onClick={()=>{setChatSearchOpen(true);setChatActions(false);}}>Найти в чате</button><button type="button" onClick={()=>startSelection()}>Выбрать сообщения</button><button type="button" className="destructive" onClick={()=>{setChatActions(false);clearConversation(activeChat);}}>Удалить переписку</button></div>}
            </header>
            {chatSearchOpen&&<div className="chat-search-bar"><Icon name="search" size={18}/><input autoFocus placeholder="Поиск по чату" value={chatQuery} onChange={e=>{setChatQuery(e.target.value);setSearchPosition(0)}}/><small>{searchMatches.length?`${searchPosition+1}/${searchMatches.length}`:'0'}</small><button type="button" onClick={()=>showMatch(searchPosition-1)}>↑</button><button type="button" onClick={()=>showMatch(searchPosition+1)}>↓</button><button type="button" onClick={()=>{setChatSearchOpen(false);setChatQuery('')}} aria-label="Закрыть поиск"><Icon name="close" size={17}/></button></div>}
            {selectionMode&&<div className="selection-toolbar"><button type="button" onClick={()=>{setSelectionMode(false);setSelectedIds([])}}>Отмена</button><strong>Выбрано: {selectedIds.length}</strong><button type="button" disabled={!selectedIds.length} onClick={()=>beginForward(selectedIds)}>Переслать</button><button type="button" disabled={!selectedIds.length} onClick={()=>hideMessages(selectedIds)}>У себя</button><button type="button" disabled={!selectedIds.length||selectedIds.some(id=>visibleMessages.find(m=>m.id===id)?.sender_id!==user.id)} onClick={()=>void removeForEveryone(selectedIds)}>У всех</button></div>}
            {!isNativeMediaRuntime()&&chatDisplayReady!==activeChat&&<div className="connect-chat-entry-overlay" role="status" aria-label="Подготовка переписки" style={wallpaper?{backgroundImage:`linear-gradient(#00000018,#00000018),url(${wallpaper})`,backgroundSize:'cover',backgroundPosition:'center'}:undefined}><span className="connect-chat-entry-pulse" aria-hidden="true"><i/><i/><i/></span></div>}
            <div className={"message-scroll"+(wallpaper?" has-wallpaper":"")} style={wallpaper?{backgroundImage:`linear-gradient(#00000018,#00000018),url(${wallpaper})`}:undefined} ref={scrollRef} onScroll={trackScroll} onPointerDownCapture={()=>{historyTouched.current=true}} onWheelCapture={()=>{historyTouched.current=true}} aria-label="История сообщений">
              <div className="message-stream">
                {historyHasMore&&<button type="button" className="connect-history-more" disabled={historyLoadingMore} onClick={()=>void loadOlderChatMessages()}>{historyLoadingMore?'Загружаем…':'Предыдущие сообщения'}</button>}
                {visibleMessages.length === 0 ? <div className="empty-chat"><Icon name="message" size={32}/><span>{chatHistoryLoading||historyReadyChat!==activeChat||historyHasNewer||historyLoadingMore?'Загружаем переписку…':'Напишите первое сообщение'}</span></div> : visibleMessages.map((m,index) => {
                  const mine = m.sender_id === user.id;
                  const reactionPills = !selectionMode && canReact(m) ? reactions.groups.get(m.id) : undefined;
                  const replied = m.reply_to ? visibleMessages.find(x => x.id === m.reply_to) : undefined;
                  const divider=messageDayDivider(m.created_at,visibleMessages[index-1]?.created_at,clock);
                  return <div key={m.id} id={"msg-"+m.id} className="message-day-group">
                    {chatReadingEntry?.chatId === activeChat && chatReadingEntry.firstUnreadId === m.id
                      && <div className="connect-new-messages" role="separator"><span>Новые сообщения</span></div>}
                    {divider&&<div className="date-separator connect-message-date" role="separator" aria-label={divider.label}><span><time dateTime={divider.day}>{divider.label}</time></span></div>}
                    <div className={'message-row ' + (mine ? 'outgoing' : 'incoming') + (selectedIds.includes(m.id)?' is-selected':'')}>
                    {selectionMode&&<input className="message-select-check" type="checkbox" aria-label="Выбрать сообщение" checked={selectedIds.includes(m.id)} onChange={()=>selectOne(m.id)}/>}
                    {swipe?.id === m.id && <span className="swipe-reply-icon"><Icon name="reply" size={22}/></span>}
                    <div className={'bubble ' + (mine ? 'sent' : 'received') + (m.deleted_at ? ' removed' : '') + (!m.deleted_at && (stickerFromBody(forwardedMessage(m.body).text) || /^\[\[connect-custom-sticker:[0-9a-f-]{36}\]\]$/.test(forwardedMessage(m.body).text) || isKeyboardSticker(m) || (!m.attachment_path && /^\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*$/u.test(forwardedMessage(m.body).text.trim()))) ? ' sticker-bubble' : '') + (!m.deleted_at && !m.attachment_path && /^\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*$/u.test(forwardedMessage(m.body).text.trim()) ? ' emoji-only' : '') + (!m.deleted_at && (parseAlbum(m.body).length>0 || (m.attachment_path && (m.attachment_kind==='image'||m.attachment_kind==='video') && !isKeyboardSticker(m))) ? ' media-only' : '') + (!m.deleted_at && isVideoNote(m) ? ' video-note-bubble' : '') + (!m.deleted_at && !isVideoNote(m) && (parseAlbum(m.body).length>0 || (m.attachment_path && (m.attachment_kind==='image'||m.attachment_kind==='video') && !isKeyboardSticker(m))) ? ' connect-unified-media' : '') + ((m.attachment_kind==='audio'||isPlayableAudioFile(m)) ? ' voice-note-bubble' : '')}
                      style={swipe?.id===m.id ? { transform:`translate3d(${swipe.offset}px,0,0)` } : undefined}
                      onTouchStart={e => touchStart(e, m)} onTouchMove={e => touchMove(e, m)}
                      onTouchEnd={() => touchEnd(m)} onTouchCancel={() => { clearGestureTimer(); gesture.current = null; setSwipe(null); }}
                      onPointerMoveCapture={e=>{const g=gesture.current;if(g&&e.target instanceof Element&&e.target.closest('.voice-wave')&&(Math.abs(e.clientX-g.x)>8||Math.abs(e.clientY-g.y)>8)){clearGestureTimer();gesture.current=null;setSwipe(null);}}}
                      onClickCapture={e=>{if(selectionMode){e.preventDefault();e.stopPropagation();selectOne(m.id);}else if(Date.now()<suppressMessageClick.current){e.preventDefault();e.stopPropagation();}}}
                      onClick={()=>{if(selectionMode)selectOne(m.id)}}
                      onContextMenu={e => { e.preventDefault(); if(selectionMode)selectOne(m.id);else openMenu(m, e.currentTarget); }}
                      onKeyDown={e => bubbleKey(e, m)} tabIndex={m.deleted_at ? -1 : 0}
                      role="button" aria-label="Удерживайте, чтобы открыть действия с сообщением">
                      {replied && <button type="button" className="quote-box" onClick={e=>{e.stopPropagation();document.getElementById('msg-'+replied.id)?.scrollIntoView({behavior:'smooth',block:'center'});}} onTouchStart={e=>e.stopPropagation()} aria-label="Перейти к исходному сообщению"><strong>{replied.sender_id === user.id ? 'Вы' : currentName}</strong><span>{messagePreview(replied,user.id)}</span></button>}
                      <div className="bubble-body"><>
                        {forwardedMessage(m.body).from && <div className="connect-forward-compact" title={`Переслано от ${forwardedMessage(m.body).from}`}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M14 5l6 6-6 6"/><path d="M20 11H9a6 6 0 0 0-6 6v2"/></svg><span>от {forwardedMessage(m.body).from}</span></div>}
                        {parseAlbum(m.body).length>0 && <div className="connect-album-grid">{parseAlbum(m.body).map((item,i)=><button type="button" key={item.path} className="connect-media-thumb" onClick={e=>{e.stopPropagation();if(attachmentUrls[item.path])setMediaViewer({...item,url:attachmentUrls[item.path]})}} aria-label={`Открыть файл ${i+1}`}>{attachmentUrls[item.path]?(item.kind==='image'?(imageInChat(item.path)?<img src={imageInChat(item.path)} alt={item.name} loading="lazy" onError={()=>failedPhotoPreview(item.path)}/>:<span>{photoPreviews[item.path]===null?'Открыть фото':'Миниатюра…'}</span>):<><VideoThumbnail src={attachmentUrls[item.path]} path={item.path}/><span className="connect-media-play">▶</span></>):<span>Загрузка…</span>}</button>)}</div>}
                        {m.attachment_path && <div className={isKeyboardSticker(m) ? "attachment-preview keyboard-sticker-preview" : m.attachment_kind==='image' ? "attachment-preview connect-adaptive-photo" : m.attachment_kind==='video' && !isVideoNote(m) ? "attachment-preview connect-adaptive-video" : "attachment-preview"} style={m.attachment_kind==='image' && !isKeyboardSticker(m) ? connectPhotoFrameStyle(m.attachment_path) : m.attachment_kind==='video' && !isVideoNote(m) ? connectVideoFrameStyle(m.attachment_path) : undefined}>
                          {!attachmentUrls[m.attachment_path] ? (isKeyboardSticker(m) ? <span className="connect-keyboard-sticker-loading" aria-label="Загрузка стикера"/> : (isNativeMediaRuntime()?<span>Загрузка вложения…</span>:<span className="connect-media-unavailable" aria-label="Подготовка вложения">{m.attachment_kind==='video'?'▶':m.attachment_kind==='audio'?'♪':m.attachment_kind==='image'?'▧':'◇'}</span>))
                            : m.attachment_kind==='image' ? (isKeyboardSticker(m)
                              ? <img className="connect-keyboard-sticker" src={attachmentUrls[m.attachment_path]} alt="Стикер" draggable={false} loading="lazy"/>
                              : <button type="button" className="connect-media-thumb connect-adaptive-image" onClick={e=>{e.stopPropagation();setMediaViewer({url:attachmentUrls[m.attachment_path!],path:m.attachment_path!,name:m.attachment_name || 'Фото.jpg',kind:'image'})}} aria-label="Открыть фото">{imageInChat(m.attachment_path!)
                                 ? <img src={imageInChat(m.attachment_path!)} alt={m.attachment_name || 'Фото'} loading="lazy"
                                     onError={()=>failedPhotoPreview(m.attachment_path!)}
                                     onLoad={e=>{if(!supportsPhotoPreview(m.attachment_path!))connectUpdatePhotoSize(e.currentTarget,m.attachment_path!);}}/>
                                 : <span>{photoPreviews[m.attachment_path!]===null?'Открыть фото':'Миниатюра…'}</span>}</button>)
                            : isVideoNote(m) ? <VideoNoteBubble src={attachmentUrls[m.attachment_path]} name={m.attachment_name||'Видеокружок'} path={m.attachment_path} sentAt={m.created_at} mine={mine} delivered={Boolean(currentPeerState?.delivered && currentPeerState.delivered>=m.created_at || currentPeerState?.read && currentPeerState.read>=m.created_at)} read={Boolean(currentPeerState?.read && currentPeerState.read>=m.created_at)}/>
                            : m.attachment_kind==='video' ? <ConnectInlineAutoplayVideo src={attachmentUrls[m.attachment_path]} path={m.attachment_path} onOpen={()=>setMediaViewer({url:attachmentUrls[m.attachment_path!],path:m.attachment_path!,name:m.attachment_name || 'Видео.mp4',kind:'video'})}/>
                            : m.attachment_kind==='audio' ? <div className="connect-audio-download"><VoicePlayer src={attachmentUrls[m.attachment_path]} path={m.attachment_path} byteSize={m.attachment_size||0} voiceNote sentAt={m.created_at} mine={mine} delivered={Boolean(currentPeerState?.delivered && currentPeerState.delivered>=m.created_at || currentPeerState?.read && currentPeerState.read>=m.created_at)} read={Boolean(currentPeerState?.read && currentPeerState.read>=m.created_at)}/></div>
                            : isPlayableAudioFile(m) ? <VoicePlayer src={attachmentUrls[m.attachment_path]} path={m.attachment_path} byteSize={m.attachment_size||0} sentAt={m.created_at} mine={mine} fileName={m.attachment_name||'Аудиофайл'} onSave={()=>void saveAttachment(m.attachment_path!,m.attachment_name||'Аудиофайл')} delivered={Boolean(currentPeerState?.delivered&&currentPeerState.delivered>=m.created_at||currentPeerState?.read&&currentPeerState.read>=m.created_at)} read={Boolean(currentPeerState?.read&&currentPeerState.read>=m.created_at)}/>
                            : <button type="button" className="attachment-file" onClick={e=>{e.stopPropagation();void saveAttachment(m.attachment_path!,m.attachment_name || 'Файл')}}><Icon name="file" size={23}/><span>{m.attachment_name || 'Файл'}<small>{m.attachment_size ? (m.attachment_size/1048576).toFixed(1)+' МБ' : ''} · Скачать</small></span></button>}
                        </div>}
                        {/^\[\[connect-custom-sticker:([0-9a-f-]{36})\]\]$/.test(forwardedMessage(m.body).text) ? (()=>{const id=forwardedMessage(m.body).text.match(/^\[\[connect-custom-sticker:([0-9a-f-]{36})\]\]$/)?.[1];const st=customStickers.find(x=>x.id===id);const link=st?customStickerUrl(st):'';return link?<img className="sent-sticker" src={link} alt="Стикер" loading="lazy"/>:(!st&&stickerUnavailableIds.includes(id||'')?<span>Стикер удалён или недоступен</span>:<span className="connect-sticker-loading" role="status" aria-label="Загрузка стикера"><i/></span>)})() : stickerFromBody(forwardedMessage(m.body).text) ? <img className="sent-sticker" src={stickerUrl(stickerFromBody(forwardedMessage(m.body).text)!)} alt="Стикер" loading="lazy"/> : (parseAlbum(m.body).length ? null : forwardedMessage(m.body).text ? highlightMessage(forwardedMessage(m.body).text) : null)}
                      </></div>
                      {m.attachment_kind!=='audio' && !isPlayableAudioFile(m) && !isVideoNote(m) && <div className="bubble-meta">{!m.deleted_at && isPlayableAudioFile(m) && <button type="button" className="connect-inline-audio-save" onClick={e=>{e.stopPropagation();void saveAttachment(m.attachment_path!,m.attachment_name || 'Аудиофайл')}}>Сохранить</button>}{m.edited_at && !m.deleted_at && <span>изменено · </span>}{timeLabel(m.created_at)}{mine && <MessageChecks delivered={Boolean(currentPeerState?.delivered && currentPeerState.delivered>=m.created_at || currentPeerState?.read && currentPeerState.read>=m.created_at)} read={Boolean(currentPeerState?.read && currentPeerState.read>=m.created_at)}/>}</div>}
                    </div>
                  </div>
                  {!!reactionPills?.length&&<div className={'connect-message-reactions '+(mine?'is-outgoing':'')} role="group" aria-label="Реакции на сообщение">
                    {reactionPills.map(({emoji,count,mine:pressed})=><button type="button" key={emoji} aria-label={`Реакция ${emoji}, ${count}`} aria-pressed={pressed} onClick={()=>void chooseReaction(m,emoji)}><span aria-hidden="true">{emoji}</span><small>{count}</small></button>)}
                  </div>}
                  </div>;
                })}
                {historyHasNewer&&<button type="button" className="connect-history-more" disabled={historyLoadingMore} onClick={()=>void loadNewerChatMessages()}>{historyLoadingMore?'Загружаем…':'Следующие сообщения'}</button>}
              </div>
            </div>
            {(showChatJump||historyHasNewer) && <button type="button" className="connect-chat-jump" onClick={jumpToReadingPoint}
              aria-label="Вниз к последнему прочитанному или последнему сообщению" title="К последнему сообщению">
              <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="2"
                strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 4v15m-7-7 7 7 7-7" />
              </svg>
            </button>}
            <form className="chat-composer" onSubmit={sendMessage}>
              {(replyTo || editing) && <div className="compose-context"><div className="context-stripe"/><div className="compose-context-text"><strong>{editing ? 'Редактирование' : `Ответ: ${replyTo?.sender_id === user.id ? 'Вы' : currentName}`}</strong><span>{editing?.body || replyTo?.body}</span></div><button type="button" className="icon-btn dismiss-context" onClick={cancelCompose} aria-label="Отменить"><Icon name="close" size={20}/></button></div>}
              {pendingFiles.length>0 && <div className="connect-album-compose">
                <div className="connect-album-heading"><strong>Выбрано: {pendingFiles.length}</strong><button type="button" onClick={()=>setPendingFiles([])}>Отмена</button></div>
                <div className="connect-album-previews">{pendingFiles.map((file,i)=><PendingAttachment key={i} file={file} onRemove={()=>setPendingFiles(prev=>prev.filter((_,j)=>j!==i))}/>)}</div>
                <button className="connect-album-send" type="button" disabled={busy} onClick={()=>void sendSelectedFiles()}>{busy?'Отправляем…':pendingFiles.length>1?'Отправить выбранное':'Отправить файл'}</button>
              </div>}
              {uploadProgress!==null && <div className="upload-status">Отправка файла: {uploadProgress}%<progress max={100} value={uploadProgress}/></div>}
              {recording && <RecordingBar started={recordingStarted.current} stream={recordingStream.current} onCancel={()=>finishRecording(false)} onSend={()=>finishRecording(true)}/>}
              <input ref={attachmentInput} type="file" multiple hidden onChange={e=>{setFilePickerOpen(false);chooseAttachments(e.currentTarget.files);e.currentTarget.value='';}}/>
              {stickerPicker && <div className="sticker-picker">
                <div className="sticker-picker-tabs">
                  {STICKER_PACKS.filter(p=>enabledPacks.includes(p.id)).map(p=><button key={p.id} type="button" className={stickerPack===p.id?'active':''} onClick={()=>{setStickerPack(p.id);setCustomPack('')}}>{p.emoji} {p.name}</button>)}
                  {customPacks.filter(p=>p.name!==IOS_FAVORITE_PACK).map(p=><button key={p.id} type="button" className={customPack===p.id?'active':''} onClick={()=>{setCustomPack(p.id);setStickerPack('speed')}}>{p.emoji} {p.name}</button>)}
                  <button type="button" className={stickerPack==='favorites'?'active':''} onClick={()=>{setStickerPack('favorites');setCustomPack('')}}>⭐</button>
                  <button type="button" className={stickerPack==='recent'?'active':''} onClick={()=>{setStickerPack('recent');setCustomPack('')}}>🕒</button>
                </div>
                <div className="sticker-grid">{!customPack && stickerPack==='favorites' && customStickers
                  .filter(st => customPacks.some(pack => pack.id===st.pack_id && pack.owner_id===user.id && pack.name===IOS_FAVORITE_PACK))
                  .map(st => <div key={'ios-saved-'+st.id} className="sticker-choice">
                    <button type="button" onClick={()=>void sendCustomSticker(st)} disabled={busy} aria-label="Отправить сохранённый стикер"><img src={customStickerUrl(st)} alt="Стикер"/></button>
                    <button type="button" className="sticker-fav" onClick={()=>void deleteCustomSticker(st)} aria-label="Удалить из избранного">★</button>
                  </div>)}{customPack?customStickers.filter(st=>st.pack_id===customPack).map(st=><button key={st.id} type="button" className="sticker-choice" onClick={()=>void sendCustomSticker(st)} disabled={busy}><img src={customStickerUrl(st)} alt="Стикер"/></button>):(stickerPack==='favorites'?stickerFavorites:stickerPack==='recent'?stickerRecent:STICKER_PACKS.find(p=>p.id===stickerPack)?.stickers.map(st=>stickerPack+':'+st.id)||[]).map(key=>{const [pack,id]=key.split(':');const found=STICKER_PACKS.find(p=>p.id===pack)?.stickers.find(st=>st.id===id);if(!found)return null;return <div key={key} className="sticker-choice"><button type="button" onClick={()=>void sendSticker(pack as StickerPackId,id)} disabled={busy} aria-label="Отправить стикер"><img src={stickerUrl({pack,id})} alt="Стикер"/></button><button type="button" className="sticker-fav" onClick={()=>toggleFavorite(key)} aria-label="В избранное">{stickerFavorites.includes(key)?'★':'☆'}</button></div>;})}</div>
              </div>}
              <div className="compose-line"><button type="button" className="composer-extra" onClick={()=>{setFilePickerOpen(false);setStickerPicker(x=>!x);}} aria-label="Стикеры"><Icon name="smile" size={24}/></button><button className="composer-extra" type="button" disabled={busy || recording || Boolean(editing)} onClick={()=>{setStickerPicker(false);filePickerOpenedAt.current=Date.now();setFilePickerOpen(true);if(activeChat)void updateActivity(activeChat,'file');attachmentInput.current?.click();}} aria-label="Прикрепить фото, видео или файл"><Icon name="plus" size={23}/></button><input ref={inputRef} type="text" autoComplete="off" enterKeyHint="send" aria-label="Сообщение" maxLength={10000} value={draft} onChange={e => changeDraft(e.target.value)} onPaste={handleComposerPaste} placeholder={editing ? 'Изменить сообщение…' : 'Сообщение…'}/><button className="send-button" type="submit" disabled={busy || !draft.trim()} aria-label={editing ? 'Сохранить' : 'Отправить'}><Icon name={editing ? 'check' : 'send'} size={23}/></button>{!draft.trim() && !editing && !recording && <button className="composer-extra" type="button" disabled={busy} onClick={()=>void openNativeVideoNote()} aria-label="Записать видеокружок"><Icon name="camera" size={22}/></button>}{!draft.trim() && !editing && <button className="composer-extra" type="button" disabled={busy} onClick={()=>recording?finishRecording(true):void beginRecording()} aria-label="Записать голосовое"><Icon name={recording?'stop':'mic'} size={22}/></button>}</div>
            </form>
          </div>
            : <><div className="main-view">
              {tab === 'chats' && <>
                <header className="home-header"><div className="home-brand"><img src="/icon-192.png" alt=""/><h1>Connect</h1></div></header>
                <div className="section-heading"><h2>Чаты</h2>{unreadTotal > 0 && <span className="heading-count">{unreadTotal > 99 ? '99+' : unreadTotal}</span>}</div>
                <div className="search-field"><Icon name="search" size={19}/><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Поиск по чатам" aria-label="Поиск по чатам"/></div>
                <div className="scroll-content chat-rows">
                  {filteredChats.length === 0 ? <div className="empty-state"><Icon name="chats" size={38}/><strong>{search ? 'Ничего не найдено' : 'Пока нет переписок'}</strong><span>{search ? 'Попробуйте другое имя' : 'Откройте «Контакты» и начните разговор'}</span></div>
                    : filteredChats.map(c => <div className="dialog-entry" key={c.id}><button type="button" className="dialog-row" key={c.id}
                    onTouchStart={e=>{const t=e.touches[0];if(!t)return;const state={timer:null as number|null,x:t.clientX,y:t.clientY,opened:false};state.timer=window.setTimeout(()=>{state.opened=true;setListActions(c.id)},480);listHold.current=state}}
                    onTouchMove={e=>{const t=e.touches[0],h=listHold.current;if(h&&t&&(Math.abs(t.clientX-h.x)>12||Math.abs(t.clientY-h.y)>12)){if(h.timer!==null)clearTimeout(h.timer);h.timer=null}}}
                    onTouchEnd={()=>{if(listHold.current?.timer!==null&&listHold.current?.timer!==undefined)clearTimeout(listHold.current.timer);}}
                    onContextMenu={e=>{e.preventDefault();setListActions(c.id)}}
                    onClick={() => {if(listHold.current?.opened){listHold.current=null;return;}enterChat(c.id)}}><PresenceAvatar name={c.other?.display_name || 'Собеседник'} id={c.other?.id} url={c.other ? avatarUrls[c.other.id] : undefined} online={formatPresence(presence[c.other?.id || ''], clock) === 'В сети'}/><div className="dialog-summary"><strong>{c.other?.display_name || 'Собеседник'}</strong><span>{messagePreview(c.last, user.id)}</span></div><div className="dialog-meta"><time>{listTimeLabel(c.last?.created_at || c.created_at)}</time>{c.count > 0 && <span className="unread-pill">{c.count > 99 ? '99+' : c.count}</span>}</div></button>{listActions===c.id&&<div className="list-chat-popover"><button type="button" onClick={()=>{setListActions(null);clearConversation(c.id)}}>Удалить переписку</button><button type="button" onClick={()=>setListActions(null)}>Отмена</button></div>}</div>)}
                </div>
              </>}
              {tab === 'contacts' && <>
                <header className="simple-header"><h1>Контакты</h1><span className="subtle-counter">{contacts.length}</span></header>
                <div className="search-field"><Icon name="search" size={19}/><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Поиск контактов" aria-label="Поиск контактов"/></div>
                <div className="section-caption">МОИ КОНТАКТЫ</div>
                <div className="scroll-content contact-rows">
                  {filteredContacts.length === 0 ? <div className="empty-state"><Icon name="contacts" size={38}/><strong>{search ? 'Контакт не найден' : 'Контактов пока нет'}</strong><span>{search ? 'Попробуйте другое имя' : 'Контакты появятся после приглашения участников'}</span></div>
                    : filteredContacts.map(p => <button type="button" className="contact-row" key={p.id} disabled={busy} onClick={() => void openContact(p)}><PresenceAvatar name={p.display_name} id={p.id} url={avatarUrls[p.id]} online={formatPresence(presence[p.id], clock) === 'В сети'}/><span className="contact-text"><strong>{p.display_name}</strong><small>{p.bio || "Открыть переписку"}</small></span><Icon name="chevron" size={19}/></button>)}
                </div>
              </>}
              {tab === 'settings' && <>
                <header className="simple-header">{settingsPage!=='home' && <button type="button" className="icon-btn" onClick={()=>setSettingsPage('home')} aria-label="Назад"><Icon name="back" size={24}/></button>}<h1>{({home:'Настройки',appearance:'Оформление',notifications:'Уведомления',stickers:'Стикеры',members:'Участники',usage:'Хранилище и трафик',data:'Данные',privacy:'Приватность',devices:'Устройства',about:'О приложении'} as Record<SettingsPage,string>)[settingsPage]}</h1></header>
                <div className="scroll-content settings-content">
                  {settingsPage==='home' && <>
                    <button type="button" className="settings-profile" onClick={()=>showProfile(user.id)}><Avatar size="lg" name={ownProfile?.display_name||'Мой профиль'} id={user.id} url={avatarUrls[user.id]}/><div><strong>{ownProfile?.display_name||'Мой профиль'}</strong><span>{ownProfile?.bio||user.email}</span></div><Icon name="chevron" size={19}/></button>
                    <div className="settings-group settings-menu">
                      {([{id:'appearance',icon:'sun',title:'Оформление',subtitle:'Тема, цвет и фон чатов'},{id:'stickers',icon:'message',title:'Стикеры',subtitle:'Наборы и избранное'},...(admin?[{id:'members' as SettingsPage,icon:'contacts' as IconName,title:'Управление участниками',subtitle:'Приглашения в Connect'},{id:'usage' as SettingsPage,icon:'file' as IconName,title:'Хранилище и трафик',subtitle:'Статистика Supabase'}]:[]),{id:'notifications',icon:'info',title:'Уведомления',subtitle:'Звуки и push-уведомления'},{id:'data',icon:'file',title:'Данные и хранилище',subtitle:'Экспорт и очистка'},{id:'privacy',icon:'shield',title:'Приватность',subtitle:'Безопасность переписок'},{id:'devices',icon:'devices',title:'Устройства',subtitle:'Активные сеансы Connect'},{id:'about',icon:'info',title:'О приложении',subtitle:'Версия и разработчики'}] as {id:SettingsPage;icon:IconName;title:string;subtitle:string}[]).map((item,i,items)=><div key={item.id} className={settingsMenuSegmentClasses(items,i)}>{i>0&&<div className="setting-divider"/>}<button type="button" className="settings-menu-row" onClick={()=>setSettingsPage(item.id)}><span className="setting-icon"><Icon name={SETTINGS_ICON_OVERRIDES[item.id] ?? item.icon} size={19}/></span><span><strong>{item.title}</strong><small>{item.subtitle}</small></span><Icon name="chevron" size={19}/></button></div>)}
                    </div><button type="button" className="logout-button" onClick={()=>void logout()}><Icon name="logout" size={20}/> Выйти из аккаунта</button>
                  </>}
                  {settingsPage==='appearance' && <>
                    <h3>Тема приложения</h3><div className="settings-group"><div className="settings-theme"><span className="setting-icon"><Icon name={theme==='dark'?'moon':'sun'} size={19}/></span><div><strong>Режим отображения</strong><small>На этом устройстве</small></div></div><div className="theme-buttons"><button type="button" className={theme==='dark'?'current':''} onClick={()=>changeTheme('dark')}>Тёмная</button><button type="button" className={theme==='light'?'current':''} onClick={()=>changeTheme('light')}>Светлая</button></div></div>
                    <h3>Темы оформления</h3>
                    <div className="settings-group connect-theme-gallery">
                      <p className="settings-hint">Выберите фон и настроение Connect. Светлая и тёмная тема, а также цвет кнопок настраиваются отдельно.</p>
                      <div className="connect-theme-grid" role="group" aria-label="Темы оформления">
                        {VISUAL_SCENES.map(scene => <button key={scene.id} type="button"
                          className={'connect-theme-choice' + (visualScene === scene.id ? ' is-selected' : '')}
                          aria-pressed={visualScene === scene.id}
                          onClick={() => changeVisualScene(scene.id)}>
                          <span className="connect-theme-thumbnail" data-preview-scene={scene.id} aria-hidden="true">
                            <span className="connect-theme-thumbnail-wave"/>
                            <span className="connect-theme-thumbnail-header"><Icon name="back" size={10}/><span>Connect</span><Icon name="dots" size={10}/></span>
                            <span className="connect-theme-thumbnail-bubble">Привет!<span>12:30 ✓</span></span>
                            <span className="connect-theme-thumbnail-bubble two">На связи<span>12:31</span></span>
                            <span className="connect-theme-thumbnail-composer"><Icon name="smile" size={11}/><span>Сообщение…</span><Icon name="send" size={11}/></span>
                            <span className="connect-theme-thumbnail-nav"><Icon name="chats" size={11}/><Icon name="contacts" size={11}/><Icon name="settings" size={11}/></span>
                          </span>
                          <span className="connect-theme-choice-label"><strong>{scene.title}</strong><small>{scene.description}</small></span>
                          {visualScene === scene.id && <span className="connect-theme-selected-mark" aria-hidden="true">✓</span>}
                        </button>)}
                      </div>
                    </div>
                    <h3>Цветовая схема</h3><div className="settings-group"><div className="accent-options">{['#087dff','#8055dc','#dc477e','#198f78','#b46b26','#cc4545','#60748b'].map(c=><button type="button" key={c} className={accent===c?'selected':''} style={{background:c}} aria-label={'Цвет '+c} onClick={()=>changeAccent(c)}>{accent===c?'✓':''}</button>)}<label className="accent-custom" title="Свой цвет">＋<input type="color" aria-label="Свой цвет" value={accent} onChange={e=>changeAccent(e.target.value)}/></label></div><p className="settings-hint">Цвет кнопок, ссылок и исходящих сообщений</p></div>
                    <h3>Фон переписок</h3><div className="settings-group wallpaper-settings"><input type="file" ref={wallpaperInput} hidden accept="image/*" onChange={e=>{const file=e.currentTarget.files?.[0];e.currentTarget.value='';if(file)void changeWallpaper(file);}}/>{wallpaper&&<img className="wallpaper-preview" src={wallpaper} alt="Выбранный фон"/>}<button type="button" className="settings-action" onClick={()=>wallpaperInput.current?.click()}>Выбрать изображение</button>{wallpaper&&<button type="button" className="settings-action secondary" onClick={()=>void removeWallpaper()}>Удалить фон</button>}<p className="settings-hint">Фон хранится только на этом устройстве. До 12 МБ.</p></div>
                  </>}
                  {settingsPage==='notifications' && <div className="settings-group"><ConnectNotificationSettings supabase={supabase!} userId={user.id}/></div>}
                  {settingsPage==='stickers' && <><p className="settings-hint">Общие наборы доступны всем пользователям. Выбирайте, какие показывать в чате.</p><div className="settings-group">{STICKER_PACKS.map((p,i)=><div key={p.id}>{i>0&&<div className="setting-divider"/>}<label className="sticker-pack-setting"><span className="sticker-pack-emoji">{p.emoji}</span><span><strong>{p.name}</strong><small>{p.description} · {p.stickers.length} шт.</small></span><input type="checkbox" checked={enabledPacks.includes(p.id)} onChange={()=>togglePack(p.id)}/></label></div>)}</div><h3>Мои наборы</h3><div className="settings-group data-settings"><input className="field" placeholder="Название нового набора" maxLength={60} value={packName} onChange={e=>setPackName(e.target.value)}/><label className="settings-hint">Эмодзи набора <input className="field" style={{maxWidth:75}} value={packEmoji} onChange={e=>setPackEmoji(e.target.value)}/></label><label className="settings-hint"><input type="checkbox" checked={packPublic} onChange={e=>setPackPublic(e.target.checked)}/> Доступен всем участникам Connect</label><button type="button" className="settings-action" disabled={busy||!packName.trim()} onClick={()=>void createCustomPack()}>Создать набор</button></div>
                    {customPacks.filter(p=>p.owner_id===user.id).map(p=><div key={p.id} className="settings-group data-settings">
                      <strong>{p.emoji} {p.name} · {customStickers.filter(st=>st.pack_id===p.id).length} шт.</strong>
                      <small>{p.is_public?'Общий набор':'Личный набор'}</small>
                      {editingStickerPack===p.id&&<p className="settings-hint">Выберите стикеры для удаления. После подтверждения они исчезнут из всех наборов и файлового хранилища.</p>}
                      <div className={'connect-custom-grid'+(editingStickerPack===p.id?' is-editing':'')}>
                        {customStickers.filter(st=>st.pack_id===p.id).map(st=><button key={st.id} type="button" disabled={busy}
                          title={editingStickerPack===p.id?'Выбрать или снять выбор':'Редактировать набор'}
                          aria-pressed={editingStickerPack===p.id?selectedStickerIds.includes(st.id):undefined}
                          onClick={()=>{if(editingStickerPack===p.id)toggleStickerSelection(st.id);else{setEditingStickerPack(p.id);setSelectedStickerIds([st.id]);}}}>
                          <img src={customStickerUrl(st)} alt={st.name||'Стикер'}/>
                          {editingStickerPack===p.id&&<span className="connect-sticker-check" aria-hidden="true">{selectedStickerIds.includes(st.id)?'✓':'○'}</span>}
                        </button>)}
                      </div>
                      <button className="settings-action secondary" type="button" disabled={busy} onClick={()=>{
                        if(editingStickerPack===p.id){setEditingStickerPack(null);setSelectedStickerIds([]);}
                        else{setEditingStickerPack(p.id);setSelectedStickerIds([]);}
                      }}>{editingStickerPack===p.id?'Готово':'Редактировать стикеры'}</button>
                      {editingStickerPack===p.id&&<button className="settings-action" type="button"
                        disabled={busy||selectedStickerIds.length===0}
                        onClick={()=>void deleteCustomStickers(customStickers.filter(st=>st.pack_id===p.id&&selectedStickerIds.includes(st.id)))}>
                        Удалить выбранные ({selectedStickerIds.length})
                      </button>}
                      <label className={'settings-action connect-sticker-upload-action'+(busy?' is-busy':'')}>
                        <span>Добавить стикеры</span>
                        <input type="file" className="connect-sticker-upload-input"
                          accept="image/jpeg,image/png,image/webp,image/gif,.jpg,.jpeg,.png,.webp,.gif"
                          multiple disabled={busy} aria-label={'Добавить стикеры в набор '+p.name}
                          onChange={e=>{
                            // Snapshot FileList BEFORE clearing the native input: it is a live collection.
                            const input=e.currentTarget;
                            const selected=Array.from(input.files||[]);
                            input.value='';
                            if(selected.length)void uploadCustomStickers(p.id,selected);
                          }}/>
                      </label>
                      <button className="settings-action secondary" type="button" disabled={busy} onClick={()=>void deleteCustomPack(p)}>Удалить набор</button>

                    </div>)}
                    <p className="settings-hint">В чате нажмите ☺ рядом с полем сообщения. Есть избранное и недавно отправленные.</p></>}
                  {settingsPage==='usage' && admin && <ConnectAdminUsage supabase={supabase!} userId={user.id}/>}
                  {settingsPage==='members' && admin && <div className="settings-group data-settings"><strong>Приглашения</strong><p className="settings-hint">Создавайте одноразовые коды для новых участников. Код действует 24 часа.</p><button type="button" className="settings-action" onClick={()=>window.dispatchEvent(new Event('connect:open-invitations'))}>Коды приглашений</button><button type="button" className="settings-action" onClick={()=>window.dispatchEvent(new Event('connect:open-hidden-invitations'))}>Коды для скрытых</button><div style={{marginTop:20}}><ConnectHiddenMembers request={authenticatedRequest} onChanged={()=>void loadDirectory()}/></div></div>}
                  {settingsPage==='data' && <><CacheSettings userId={user.id}/><div className="settings-group data-settings"><strong>Локальные данные</strong><p className="settings-hint">Сбросит тему, цвет, фон и настройки стикеров на этом устройстве. Переписки, файлы и голосовые на сервере останутся.</p><button type="button" className="settings-action secondary" onClick={clearLocalPreferences}>Очистить локальные настройки</button></div><div className="settings-group data-settings"><strong>Экспорт переписки</strong><p className="settings-hint">Экспорт всех доступных переписок в JSON (до 50 000 сообщений). Файлы вложений в архив не входят.</p><button type="button" className="settings-action" disabled={busy||conversations.length===0} onClick={()=>void exportChats()}>Экспортировать переписки</button></div></>}
                  {settingsPage==='devices' && <DeviceSettings key={user.id} userId={user.id} getSession={()=>supabase!.auth.getSession()}/>}
                  {settingsPage==='privacy' && <><div className="settings-group data-settings"><strong>Личные переписки</strong><p className="settings-hint">Сообщения доступны участникам диалога в рамках настроенных правил доступа. Это не означает сквозное шифрование.</p></div><div className="settings-group data-settings"><strong>Удаление аккаунта</strong><p className="settings-hint">Учётная запись и личные данные будут удалены. Отправленные сообщения останутся у собеседников от имени «Удалённый пользователь».</p><button type="button" className="settings-action secondary" disabled={busy} onClick={()=>void deleteMyAccount()}>Удалить аккаунт навсегда</button></div></>}
                  {settingsPage==='about' && <ConnectOtaSettings/>}
                </div>
              </>}
            </div><nav ref={bindPwaDockDrag} className="bottom-nav" aria-label="Основная навигация">
              {([{ id: 'chats' as const, label: 'Чаты', icon: 'chats' as const }, { id: 'contacts' as const, label: 'Контакты', icon: 'contacts' as const }, { id: 'settings' as const, label: 'Настройки', icon: 'settings' as const }]).map(item => <button type="button" key={item.id} className={'nav-tab' + (tab === item.id ? ' selected' : '')} onClick={() => switchTab(item.id)}><span className="nav-symbol"><Icon name={item.icon} size={24}/>{item.id === 'chats' && unreadTotal > 0 && <em className="connect-nav-count" aria-hidden="true">{unreadTotal > 99 ? '99+' : unreadTotal}</em>}</span><small>{item.label}</small></button>)}
            </nav></>}
    {authGate==='verified' && user && crop && <AvatarCropper url={crop.url} saving={busy} onCancel={closeCrop} onSave={blob=>void uploadAvatar(new File([blob],'avatar.jpg',{type:'image/jpeg'}))}/>}
    {notice && <button type="button" className="notice-toast"  role="status" onClick={() => setNotice('')}>{notice} <Icon name="close" size={16}/></button>}
    {authGate==='verified' && user && forwardIds.length>0&&<div className="forward-overlay"><div className="forward-dialog"><header><strong>Переслать сообщения</strong><button type="button" onClick={()=>setForwardIds([])}><Icon name="close" size={21}/></button></header><p>Выберите получателя · {forwardIds.length} сообщ.</p><div className="forward-contacts">{contacts.map(p=><button type="button" key={p.id} disabled={busy} onClick={()=>void forwardTo(p)}><Avatar name={p.display_name} id={p.id} url={avatarUrls[p.id]}/><span>{p.display_name}</span><Icon name="chevron" size={18}/></button>)}</div></div></div>}
    {authGate==='verified' && user && videoNoteOpen && <VideoNoteRecorder onClose={()=>{setVideoNoteRecording(false);setVideoNoteOpen(false)}} onRecordingChange={setVideoNoteRecording} onSend={file=>{setVideoNoteRecording(false);setVideoNoteOpen(false);void sendAttachment(file)}}/>}
    {authGate==='verified' && user && mediaViewer && <ConnectGalleryViewer
      items={galleryIndex>=0?gallery:[...gallery,mediaViewer]}
      currentPath={mediaViewer.path}
      onClose={()=>setMediaViewer(null)}
      onStep={stepGallery}
      onSave={item=>saveAttachment(item.path,item.name)}
      onFetch={async item=>{
        if(!supabase)throw new Error('Хранилище недоступно');
        const {data,error}=await supabase.storage.from('connect-attachments').download(item.path);
        if(error||!data)throw error||new Error('Файл недоступен');
        return data;
      }}
      onForward={item=>{if(item.messageId){beginForward([item.messageId]);setMediaViewer(null);}}}
      onJump={item=>{
        if(!item.messageId)return;
        const id=item.messageId;
        setMediaViewer(null);
        requestAnimationFrame(()=>{
          const node=document.getElementById('msg-'+id);
          if(node)node.scrollIntoView({block:'center',behavior:'smooth'});
          else setNotice('Сообщение не найдено в загруженной истории');
        });
      }}
    />}
    {authGate==='verified' && user && menuMessage && <div className="context-overlay" role="presentation" onClickCapture={e=>{if(Date.now()<suppressMessageClick.current){e.preventDefault();e.stopPropagation();}}} onPointerDownCapture={()=>{suppressMessageClick.current=0;clearGestureTimer();gesture.current=null;}} onKeyDownCapture={()=>{suppressMessageClick.current=0;}}><button className="context-backdrop" aria-label="Закрыть меню" type="button" onClick={() => setMenuMessage(null)}/><div className={"floating-menu menu-"+menuSide} role="dialog" aria-modal="true" aria-label="Действия с сообщением" style={{ top: `${menuTop}px` }}>
      {canReact(menuMessage)&&<div className="connect-reaction-picker" role="group" aria-label="Выбрать реакцию">
        {MESSAGE_REACTIONS.map(emoji=><button type="button" key={emoji} aria-label={`Реакция ${emoji}`} aria-pressed={reactions.groups.get(menuMessage.id)?.some(entry=>entry.emoji===emoji&&entry.mine)??false} onClick={()=>void chooseReaction(menuMessage,emoji)}>{emoji}</button>)}
      </div>}
      {isKeyboardSticker(menuMessage) && <button type="button" onClick={() => void saveKeyboardStickerFavorite(menuMessage)} disabled={busy}><Icon name="plus" size={22}/>Добавить в избранное</button>}
      <button type="button" onClick={() => beginForward([menuMessage.id])}><Icon name="forward" size={22}/>Переслать</button>
      <button type="button" onClick={() => startSelection([menuMessage.id])}><Icon name="check" size={22}/>Выбрать</button>
      <button type="button" onClick={() => {hideMessages([menuMessage.id])}}><Icon name="trash" size={22}/>Удалить у себя</button>
      <button type="button" onClick={() => startReply(menuMessage)}><Icon name="reply" size={23}/>Ответить</button>
      {menuMessage.sender_id === user?.id && <button type="button" onClick={() => startEdit(menuMessage)}><Icon name="edit" size={22}/>Редактировать</button>}
      <button type="button" onClick={() => void copyText(menuMessage)}><Icon name="copy" size={22}/>Скопировать текст</button>
      {menuMessage.sender_id === user?.id && <><div className="menu-separator"/><button type="button" className="destructive" onClick={() => void removeForEveryone([menuMessage.id])}><Icon name="trash" size={22}/>Удалить у всех</button></>}
    </div></div>}
  </div>;
}
