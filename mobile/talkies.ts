import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import * as SecureStore from 'expo-secure-store';
import * as TaskManager from 'expo-task-manager';
import { isQuietActiveNow, loadQuietMode } from './src/quietMode';

const API = (process.env.EXPO_PUBLIC_API_URL || 'http://10.0.2.2:8000').replace(/\/$/, '');
export const SESSION_KEY = 'walkie_session';
export const RECEIVE_KEY = 'talkie_receive_enabled';
export const CHIRP_KEY = 'talkie_chirp_enabled';
export const TALKIE_TASK = 'walkie-talkie-background-notification';

const CHIRP_IN = require('./assets/chirp-in.wav');
const CHIRP_OUT = require('./assets/chirp-out.wav');

async function playChirp(kind: 'in' | 'out') {
  try {
    await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true, shouldPlayInBackground: true, interruptionMode: 'duckOthers' });
    const player = createAudioPlayer(kind === 'in' ? CHIRP_IN : CHIRP_OUT, { updateInterval: 50 });
    try {
      await new Promise<void>(resolve => {
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          clearTimeout(timeout);
          sub.remove();
          resolve();
        };
        const sub = player.addListener('playbackStatusUpdate', status => {
          if (status.didJustFinish) finish();
        });
        const timeout = setTimeout(finish, 450);
        try { player.play(); } catch { finish(); }
      });
    } finally {
      player.remove();
    }
  } catch {}
}

type Pending = { id:string; conversation_id:string; url?:string; duration_ms?:number | null };
type TalkiePushData = { type?:string; message_id?:string; conversation_id?:string; url?:string; duration_ms?:string | number };
let processing: Promise<void> | null = null;
let recheckPending = false;
let playbackTail: Promise<void> = Promise.resolve();
const handledIds = new Set<string>();

function rememberHandled(id: string) {
  if (handledIds.size > 100) {
    const oldest = handledIds.values().next().value;
    if (oldest) handledIds.delete(oldest);
  }
  handledIds.add(id);
}

async function api(path:string, token:string, method='GET') {
  const response = await fetch(API + path, {
    method,
    headers:{Authorization:'Token ' + token, 'ngrok-skip-browser-warning':'true'},
  });
  if (!response.ok) throw new Error('Could not access the Talkie.');
  return response.json();
}

function inPlaybackQueue(action:() => Promise<void>) {
  const next = playbackTail.catch(() => {}).then(action);
  playbackTail = next;
  return next;
}

type PlayOptions = {
  playbackRate?: number;
  onProgress?: (progress: number) => void;
};

async function playUrl(url:string, durationMs:number, options?: PlayOptions) {
  await setAudioModeAsync({allowsRecording:false, playsInSilentMode:true, shouldPlayInBackground:true, interruptionMode:'duckOthers'});
  const player = createAudioPlayer(url, {updateInterval:120});
  try {
    await new Promise<void>((resolve,reject) => {
      let done = false;
      const finish = (error?: Error) => {
        if (done) return;
        done = true;
        clearTimeout(timeout);
        subscription.remove();
        options?.onProgress?.(0);
        if (error) reject(error); else resolve();
      };
      const subscription = player.addListener('playbackStatusUpdate', status => {
        if (status.duration > 0) {
          options?.onProgress?.(Math.min(1, Math.max(0, status.currentTime / status.duration)));
        }
        if (status.didJustFinish) finish();
      });
      const timeout = setTimeout(() => finish(new Error('Talkie playback timed out.')), Math.max(30000, durationMs + 25000));
      try {
        if (options?.playbackRate && options.playbackRate !== 1) {
          player.playbackRate = options.playbackRate;
        }
        player.setActiveForLockScreen(true, {title:'Walkie Talkie', artist:'Talkie'});
        player.play();
      } catch {
        finish(new Error('Unable to play this Talkie.'));
      }
    });
  } finally {
    try { player.setActiveForLockScreen(false); } catch {}
    player.remove();
  }
}

export function playRemoteAudio(url:string, durationMs=30000, options?: PlayOptions):Promise<void> {
  return inPlaybackQueue(() => playUrl(url, durationMs, options));
}

export function playTalkie(conversationId:string, messageId:string, token:string, options?: PlayOptions):Promise<void> {
  return inPlaybackQueue(async () => {
    const clip = await api('/api/conversations/' + conversationId + '/talkies/' + messageId + '/playback/', token);
    await playUrl(clip.url, clip.duration_ms || 3000, options);
  });
}

export async function handleTalkiePush(data?: TalkiePushData | Record<string, unknown>): Promise<void> {
  if (!data || data.type !== 'talkie') return;
  const messageId = typeof data.message_id === 'string' ? data.message_id : '';
  const conversationId = typeof data.conversation_id === 'string' ? data.conversation_id : '';
  const url = typeof data.url === 'string' ? data.url : '';
  const durationMs = Number(data.duration_ms) || 3000;
  if (!messageId || !conversationId || !url) {
    return processPendingTalkies();
  }
  if (handledIds.has(messageId)) return;
  const session = await SecureStore.getItemAsync(SESSION_KEY);
  if (!session) return;
  const token = (JSON.parse(session) as {token:string}).token;
  rememberHandled(messageId);
  const [enabledFlag, chirpFlag, quiet] = await Promise.all([
    SecureStore.getItemAsync(RECEIVE_KEY),
    SecureStore.getItemAsync(CHIRP_KEY),
    loadQuietMode(),
  ]);
  const quietNow = isQuietActiveNow(quiet);
  const enabled = !quietNow && enabledFlag !== 'false';
  if (enabled) {
    const chirp = !(quietNow && quiet.silenceChirp) && chirpFlag !== 'false';
    await inPlaybackQueue(async () => {
      if (chirp) await playChirp('in');
      await playUrl(url, durationMs);
      if (chirp) await playChirp('out');
    });
  }
  api('/api/conversations/' + conversationId + '/talkies/' + messageId + '/played/', token, 'POST').catch(() => {});
}

export function processPendingTalkies(): Promise<void> {
  if (processing) {
    recheckPending = true;
    return processing;
  }
  processing = (async () => {
    const session = await SecureStore.getItemAsync(SESSION_KEY);
    if (!session) return;
    const token = (JSON.parse(session) as {token:string}).token;
    do {
      recheckPending = false;
      const pending:Pending[] = await api('/api/talkies/pending/', token);
      for (const item of pending) {
        if (handledIds.has(item.id)) continue;
        rememberHandled(item.id);
        const [enabledFlag, chirpFlag, quiet] = await Promise.all([
          SecureStore.getItemAsync(RECEIVE_KEY),
          SecureStore.getItemAsync(CHIRP_KEY),
          loadQuietMode(),
        ]);
        const quietNow = isQuietActiveNow(quiet);
        const enabled = !quietNow && enabledFlag !== 'false';
        if (enabled) {
          const chirp = !(quietNow && quiet.silenceChirp) && chirpFlag !== 'false';
          if (chirp) await inPlaybackQueue(() => playChirp('in'));
          if (item.url) {
            await inPlaybackQueue(() => playUrl(item.url!, item.duration_ms || 3000));
          } else {
            await playTalkie(item.conversation_id, item.id, token);
          }
          if (chirp) await inPlaybackQueue(() => playChirp('out'));
        }
        api('/api/conversations/' + item.conversation_id + '/talkies/' + item.id + '/played/', token, 'POST').catch(() => {});
      }
    } while (recheckPending);
  })().finally(() => { processing = null; });
  return processing;
}

TaskManager.defineTask(TALKIE_TASK, async ({data, error}) => {
  if (error) return;
  try {
    const payload = (data as { notification?: { request?: { content?: { data?: TalkiePushData } } } } | undefined)?.notification?.request?.content?.data;
    if (payload?.type === 'talkie') {
      await handleTalkiePush(payload);
    } else {
      await processPendingTalkies();
    }
  } catch { /* the chat copy remains available */ }
});