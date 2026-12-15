import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, AppState, BackHandler, FlatList, Keyboard, KeyboardAvoidingView, Linking, Modal, Platform, Pressable, Share, StatusBar, Text, TextInput, Vibration, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Contacts from 'expo-contacts/legacy';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import * as Notifications from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import { requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder } from 'expo-audio';
import { CHIRP_KEY, SESSION_KEY, RECEIVE_KEY, TALKIE_TASK, handleTalkiePush, playRemoteAudio, playTalkie, processPendingTalkies } from './talkies';
import { clearCachedConversations, loadCachedConversations, loadCachedMessages, saveCachedConversations, saveCachedMessages } from './src/cache';
import { API, CONTACT_NAMES_KEY, Contact, Conversation, COUNTRIES, FriendRequest, INVITE_URL, Message, Person, Relationship, Screen, VOICE_RECORDING_PRESET, WS_URL } from './src/types';
import { formatChatTime, isAudioFileName, normalizePhone } from './src/utils';
import { styles } from './src/styles';
import { HoldToTalkButton } from './src/components/HoldToTalkButton';
import { WelcomeScreen } from './src/screens/WelcomeScreen';
import { OtpScreen, PhoneScreen, ProfileScreen } from './src/screens/AuthScreens';
import { QuietModeScreen } from './src/screens/QuietModeScreen';
import { ChatsScreen } from './src/screens/ChatsScreen';
import { FriendsScreen, RequestsScreen } from './src/screens/FriendsScreen';
import { ChatScreen } from './src/screens/ChatScreen';
import type { TranscriptSearchPage } from './src/components/TranscriptSearch';
import { relay, RelayChats, RelayNav, RelayPeople, RelayRadio, RelayTab } from './src/screens/RelayScreens';
import { DEFAULT_QUIET_MODE, QuietModeConfig, isQuietActiveNow, loadQuietMode, saveQuietMode } from './src/quietMode';

const RELAY_INTERFACE_KEY = 'relay-interface-enabled';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false,
  }),
});

function AppContent() {
  const [screen, setScreen] = useState<Screen>('welcome');
  const [relayEnabled, setRelayEnabled] = useState(false);
  const [relayTab, setRelayTab] = useState<RelayTab>('radio');
  const [radioChoice, setRadioChoice] = useState<Conversation | null>(null);
  const [radioReplayMap, setRadioReplayMap] = useState<Record<string, Message | null>>({});
  const [country, setCountry] = useState(COUNTRIES[0]);
  const [countryPicker, setCountryPicker] = useState(false);
  const [isDemo, setIsDemo] = useState(false);
  const [number, setNumber] = useState('');
  const [otp, setOtp] = useState('');
  const [profileName, setProfileName] = useState('');
  const [profileReturn, setProfileReturn] = useState<'chats' | 'friends' | null>(null);
  const [countdown, setCountdown] = useState(0);
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [token, setToken] = useState('');
  const [me, setMe] = useState<Contact | null>(null);
  const [people, setPeople] = useState<Person[]>([]);
  const [contactNames, setContactNames] = useState<Record<string, string>>({});
  const [synced, setSynced] = useState(false);
  const [query, setQuery] = useState('');
  const [chatQuery, setChatQuery] = useState('');
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selected, setSelected] = useState<Conversation | null>(null);
  const [chatReturn, setChatReturn] = useState<'chats' | 'friends'>('chats');
  const [requestReturn, setRequestReturn] = useState<'chats' | 'friends'>('friends');
  const [incoming, setIncoming] = useState<FriendRequest[]>([]);
  const [outgoing, setOutgoing] = useState<FriendRequest[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [firstUnreadId, setFirstUnreadId] = useState<string | null>(null);
  const [hasMoreOlder, setHasMoreOlder] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [text, setText] = useState('');
  const [replyingTo, setReplyingTo] = useState<Message | null>(null);
  const [reactionTarget, setReactionTarget] = useState<Message | null>(null);
  const [deviceToken, setDeviceToken] = useState('');
  const [homeTarget, setHomeTarget] = useState<Conversation | null>(null);
  const [receiving, setReceiving] = useState(true);
  const [chirpEnabled, setChirpEnabled] = useState(true);
  const [pingBusy, setPingBusy] = useState(false);
  const [quietMode, setQuietMode] = useState<QuietModeConfig>(DEFAULT_QUIET_MODE);
  const [talkieBusy, setTalkieBusy] = useState(false);
  const [mediaBusy, setMediaBusy] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [attachOpen, setAttachOpen] = useState(false);
  const [viewerImage, setViewerImage] = useState<string | null>(null);
  const [viewerVideo, setViewerVideo] = useState<string | null>(null);
  const [isTalking, setIsTalking] = useState(false);
  const [isLocked, setIsLocked] = useState(false);
  const [isCanceling, setIsCanceling] = useState(false);
  const [liveActivity, setLiveActivity] = useState<Record<string, { kind: 'typing' | 'recording'; expiresAt: number }>>({});
  const isLockedRef = useRef(false);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [playProgress, setPlayProgress] = useState(0);
  const [playbackRate, setPlaybackRate] = useState<1 | 1.5 | 2>(1);
  const recorder = useAudioRecorder(relayEnabled ? { ...VOICE_RECORDING_PRESET, isMeteringEnabled: true } : VOICE_RECORDING_PRESET);
  const held = useRef(false);
  const startPromise = useRef<Promise<boolean> | null>(null);
  const talkTarget = useRef<Conversation | null>(null);
  const talkStarted = useRef(0);
  const micGrantedRef = useRef<boolean | null>(null);
  const markedReadRef = useRef<Set<string>>(new Set());
  const firstUnreadCheckedRef = useRef<string | null>(null);
  const lastScrolledCountRef = useRef(0);
  const chatListRef = useRef<FlatList<Message>>(null);
  const otpInput = useRef<React.ComponentRef<typeof TextInput>>(null);
  const pendingNotifRef = useRef<{ type: string; conversationId?: string } | null>(null);
  const handledNotifIdRef = useRef<string | null>(null);
  const lastTapRef = useRef<{ phone: string; time: number }>({ phone: '', time: 0 });
  const dockDismissedRef = useRef(false);
  const screenRef = useRef(screen);
  const selectedIdRef = useRef(selected?.id || '');
  const meIdRef = useRef(me?.id || '');
  const wsRef = useRef<WebSocket | null>(null);
  const lastTypingSentRef = useRef(0);
  const typingStopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  screenRef.current = screen;
  selectedIdRef.current = selected?.id || '';
  meIdRef.current = me?.id || '';
  const phone = normalizePhone(number, country.code);
  const otpLength = isDemo ? 4 : 6;

  useEffect(() => {
    let active = true;
    SecureStore.getItemAsync(RELAY_INTERFACE_KEY).then(value => {
      if (active) setRelayEnabled(value === '1');
    }).catch(() => {});
    return () => { active = false; };
  }, []);

  async function updateRelayInterface(value: boolean) {
    await SecureStore.setItemAsync(RELAY_INTERFACE_KEY, value ? '1' : '0');
    setRelayTab(value ? 'radio' : 'chats');
    setRelayEnabled(value);
  }

  async function request(path: string, method = 'GET', body?: object) {
    let response: Response;
    try {
      response = await fetch(API + path, {
        method, headers: { 'Content-Type': 'application/json', 'ngrok-skip-browser-warning': 'true', ...(token ? { Authorization: 'Token ' + token } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    } catch {
      throw new Error('Cannot reach the server. Check that Django and your ngrok tunnel are running.');
    }
    if (response.status === 204) return null;
    const contentType = response.headers.get('content-type') || '';
    if (!contentType.toLowerCase().includes('application/json')) {
      if (response.status === 502 || response.status === 503 || response.status === 504) {
        throw new Error('The connection to Django is unavailable (HTTP ' + response.status + '). Check that Django and the ngrok tunnel are running.');
      }
      throw new Error('The server returned an unexpected response (HTTP ' + response.status + '). Check the backend URL and Django allowed hosts.');
    }
    let result;
    try { result = await response.json(); } catch { throw new Error('The server returned an invalid response. Please try again.'); }
    if (!response.ok) throw new Error(typeof result.detail === 'string' ? result.detail : 'Please check your information and try again.');
    return result;
  }

  const searchTranscripts = useCallback((conversationId: string, query: string, before?: string): Promise<TranscriptSearchPage> => {
    const cursor = before ? '&before=' + encodeURIComponent(before) : '';
    return request('/api/conversations/' + conversationId + '/transcripts/search/?q=' + encodeURIComponent(query) + cursor);
  }, [token]);

  async function run(fn: () => Promise<void>) {
    try { setBusy(true); await fn(); }
    catch (error) { Alert.alert('Unable to continue', error instanceof Error ? error.message : 'Please try again.'); }
    finally { setBusy(false); }
  }

  async function sendOtp() {
    if (!/^\+[1-9]\d{7,14}$/.test(phone)) throw new Error('Enter a valid mobile number.');
    await request('/api/auth/send-otp/', 'POST', { phone });
    setIsDemo(false); setOtp(''); setCountdown(45); setScreen('otp');
  }

  function beginDemo() {
    if (!/^\+[1-9]\d{7,14}$/.test(phone)) throw new Error('Enter a valid mobile number.');
    Keyboard.dismiss(); setIsDemo(true); setOtp(''); setCountdown(0); setScreen('otp');
  }

  async function verifyOtp() {
    const endpoint = isDemo ? '/api/auth/demo-login/' : '/api/auth/verify-otp/';
    const result = await request(endpoint, 'POST', { phone, code: otp });
    await SecureStore.setItemAsync(SESSION_KEY, JSON.stringify({ token: result.token, user: result.user, isDemo }));
    Keyboard.dismiss();
    setMe(result.user);
    setToken(result.token);
    if (!result.user?.name) { setProfileName(''); setProfileReturn(null); setScreen('profile'); }
    else { setScreen('chats'); }
  }

  async function saveProfile() {
    const trimmed = profileName.trim();
    if (!trimmed) throw new Error('Enter your name to continue.');
    const updated: Contact = await request('/api/profile/', 'PATCH', { name: trimmed });
    await SecureStore.setItemAsync(SESSION_KEY, JSON.stringify({ token, user: updated, isDemo }));
    Keyboard.dismiss();
    setMe(updated);
    setProfileReturn(null);
    setScreen(profileReturn || 'chats');
  }

  function confirmSignOut() {
    Alert.alert('Sign out', 'Are you sure you want to sign out?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: signOut },
    ]);
  }

  function sendWsEvent(type: 'typing.start' | 'typing.stop' | 'recording.start' | 'recording.stop', conversationId?: string) {
    if (!conversationId) return;
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(JSON.stringify({ type, conversation_id: conversationId }));
      } catch {}
    }
  }

  function signOut() {
    if (wsRef.current) { try { wsRef.current.close(); } catch {} wsRef.current = null; }
    setLiveActivity({});
    setRadioChoice(null);
    setRadioReplayMap({});
    setRelayTab('radio');
    setToken(''); setMe(null); setIsDemo(false); setPeople([]); setSynced(false); setConversations([]); setIncoming([]); setOutgoing([]);
    if (deviceToken) request('/api/notifications/android-device/', 'DELETE', { token: deviceToken }).catch(() => {});
    SecureStore.deleteItemAsync(SESSION_KEY).catch(() => {});
    clearCachedConversations().catch(() => {});
    setDeviceToken(''); setHomeTarget(null); dockDismissedRef.current = false; setSelected(null); setMessages([]); setOtp(''); setCountdown(0); setScreen('welcome');
  }

  async function registerAndroidNotifications(): Promise<string> {
    if (Platform.OS !== 'android') throw new Error('Use an Android device and the development build.');
    await Notifications.setNotificationChannelAsync('messages', { name: 'Messages', importance: Notifications.AndroidImportance.HIGH });
    const existing = await Notifications.getPermissionsAsync();
    const permission = existing.status === 'granted' ? existing : await Notifications.requestPermissionsAsync();
    if (permission.status !== 'granted') throw new Error('Allow notifications for Walkie Talkie in Android settings.');
    const pushToken = await Notifications.getDevicePushTokenAsync();
    if (pushToken.type !== 'android' || typeof pushToken.data !== 'string') throw new Error('An Android FCM token could not be obtained.');
    await request('/api/notifications/android-device/', 'POST', { token: pushToken.data });
    setDeviceToken(pushToken.data);
    return pushToken.data;
  }

  async function sendTestNotification() {
    const currentToken = deviceToken || await registerAndroidNotifications();
    await request('/api/notifications/test/', 'POST', { token: currentToken });
    Alert.alert('Test sent', 'FCM accepted the notification. Check your notification shade.');
  }

  function startTalkie(target: Conversation) {
    if (talkieBusy || held.current || startPromise.current || isLockedRef.current) return;
    held.current = true;
    isLockedRef.current = false;
    setIsLocked(false);
    setIsCanceling(false);
    talkTarget.current = target;
    Vibration.vibrate(18);
    startPromise.current = (async () => {
      if (micGrantedRef.current !== true) {
        const permission = await requestRecordingPermissionsAsync();
        micGrantedRef.current = permission.granted;
        if (!permission.granted) throw new Error('Allow microphone access to record a Talkie.');
      }
      if (!held.current && !isLockedRef.current) return false;
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true, interruptionMode: 'duckOthers' });
      await recorder.prepareToRecordAsync();
      if (!held.current && !isLockedRef.current) { try { await recorder.stop(); } catch {} return false; }
      recorder.record();
      talkStarted.current = Date.now();
      setIsTalking(true);
      sendWsEvent('recording.start', target.id);
      return true;
    })().catch(error => {
      held.current = false;
      isLockedRef.current = false;
      setIsLocked(false);
      setIsCanceling(false);
      Alert.alert('Unable to record', error instanceof Error ? error.message : 'Please try again.');
      return false;
    });
  }

  function lockTalkie() {
    if (!held.current && !startPromise.current) return;
    held.current = false;
    isLockedRef.current = true;
    setIsLocked(true);
    setIsCanceling(false);
    Vibration.vibrate(16);
  }

  async function cancelTalkie() {
    held.current = false;
    isLockedRef.current = false;
    setIsLocked(false);
    setIsCanceling(false);
    setIsTalking(false);
    Vibration.vibrate(24);
    const pending = startPromise.current;
    startPromise.current = null;
    if (pending) await pending.catch(() => false);
    try { await recorder.stop(); } catch {}
    if (talkTarget.current) sendWsEvent('recording.stop', talkTarget.current.id);
    talkTarget.current = null;
  }

  async function finishTalkie() {
    if (!startPromise.current) return;
    held.current = false;
    isLockedRef.current = false;
    setIsLocked(false);
    setIsCanceling(false);
    const started = await startPromise.current;
    startPromise.current = null;
    if (!started) return;
    Vibration.vibrate(12);
    setTalkieBusy(true);
    setIsTalking(false);
    try {
      await recorder.stop();
      const uri = recorder.uri;
      const target = talkTarget.current;
      if (target) sendWsEvent('recording.stop', target.id);
      if (!uri || !target) throw new Error('Could not save this recording.');
      const duration = Math.min(180000, Math.max(1, Date.now() - talkStarted.current));
      const form = new FormData();
      form.append('audio', { uri, name: 'talkie.m4a', type: 'audio/mp4' } as unknown as Blob);
      form.append('duration_ms', String(duration));
      const response = await fetch(API + '/api/conversations/' + target.id + '/talkies/', {
        method: 'POST', headers: { Authorization: 'Token ' + token, 'ngrok-skip-browser-warning': 'true' }, body: form,
      });
      if (!response.ok) {
        const result = await response.json().catch(() => ({}));
        throw new Error(result.detail || 'Unable to send this Talkie.');
      }
      const created: Message = await response.json().catch(() => null);
      if (created && selected?.id === target.id) {
        setMessages(current => (current.some(m => m.id === created.id) ? current : [...current, created]));
      }
      if (selected?.id === target.id) loadMessages(target.id).catch(() => {});
      loadConversations().catch(() => {});
    } catch (error) {
      Alert.alert('Unable to send Talkie', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      talkTarget.current = null;
      setTalkieBusy(false);
    }
  }

  async function toggleReceiving() {
    const next = !receiving;
    if (next) await processPendingTalkies().catch(() => {});
    await SecureStore.setItemAsync(RECEIVE_KEY, next ? 'true' : 'false');
    setReceiving(next);
  }

  async function toggleChirp() {
    const next = !chirpEnabled;
    await SecureStore.setItemAsync(CHIRP_KEY, next ? 'true' : 'false');
    setChirpEnabled(next);
  }

  const handlePlayTalkie = useCallback(async (conversationId: string, messageId: string) => {
    if (playingId === messageId) return;
    setPlayingId(messageId);
    setPlayProgress(0);
    try {
      await playTalkie(conversationId, messageId, token, { playbackRate, onProgress: progress => setPlayProgress(progress) });
    } catch (error) {
      Alert.alert('Unable to play Talkie', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setPlayingId(current => (current === messageId ? null : current));
      setPlayProgress(0);
    }
  }, [playingId, playbackRate, token]);

  const cyclePlaybackRate = useCallback(() => {
    setPlaybackRate(current => (current === 1 ? 1.5 : current === 1.5 ? 2 : 1));
  }, []);

  function uploadToPresignedUrl(uploadUrl: string, fileUri: string, fileName: string, mimeType: string, onProgress: (pct: number) => void) {
    return new Promise<void>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', uploadUrl);
      xhr.setRequestHeader('Content-Type', mimeType);
      xhr.upload.onprogress = event => {
        if (event.lengthComputable && event.total > 0) {
          onProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)));
        }
      };
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) resolve();
        else reject(new Error('S3 upload failed (HTTP ' + xhr.status + ').'));
      };
      xhr.onerror = () => reject(new Error('Network error while uploading media.'));
      xhr.send({ uri: fileUri, name: fileName, type: mimeType } as unknown as Blob);
    });
  }

  async function uploadMedia(targetId: string, fileUri: string, fileName: string, mimeType: string, mediaType: 'image' | 'video' | 'document', caption = '', durationMs?: number) {
    setMediaBusy(true);
    setUploadProgress(0);
    try {
      let created: Message | null = null;
      try {
        const presign = await request('/api/conversations/' + targetId + '/media/presign/', 'POST', {
          type: mediaType,
          filename: fileName,
          content_type: mimeType,
        });
        if (presign?.upload_url && presign?.key) {
          await uploadToPresignedUrl(presign.upload_url, fileUri, fileName, presign.content_type || mimeType, pct => setUploadProgress(pct));
          created = await request('/api/conversations/' + targetId + '/media/', 'POST', {
            type: mediaType,
            key: presign.key,
            ...(caption.trim() ? { text_body: caption.trim() } : mediaType === 'document' ? { text_body: fileName } : {}),
            ...(durationMs && durationMs > 0 ? { duration_ms: Math.round(durationMs) } : {}),
          });
        }
      } catch {
        created = null;
      }
      if (!created) {
        setUploadProgress(null);
        const form = new FormData();
        form.append('file', { uri: fileUri, name: fileName, type: mimeType } as unknown as Blob);
        form.append('type', mediaType);
        if (caption.trim()) form.append('text_body', caption.trim());
        if (durationMs && durationMs > 0) form.append('duration_ms', String(Math.round(durationMs)));
        const response = await fetch(API + '/api/conversations/' + targetId + '/media/', {
          method: 'POST', headers: { Authorization: 'Token ' + token, 'ngrok-skip-browser-warning': 'true' }, body: form,
        });
        if (!response.ok) {
          const result = await response.json().catch(() => ({}));
          throw new Error(result.detail || 'Unable to upload this file.');
        }
        created = await response.json();
      }
      if (created && selected?.id === targetId) {
        setMessages(current => (current.some(m => m.id === created!.id) ? current : [...current, created!]));
      }
      loadConversations().catch(() => {});
    } finally {
      setMediaBusy(false);
      setUploadProgress(null);
    }
  }

  async function pickFromLibrary() {
    if (!selected) return;
    setAttachOpen(false);
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) { Alert.alert('Permission needed', 'Allow photo library access to send photos and videos.'); return; }
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images', 'videos'], quality: 0.85 });
    if (result.canceled || !result.assets?.length) return;
    const asset = result.assets[0];
    const mediaType = asset.type === 'video' ? 'video' : 'image';
    await uploadMedia(selected.id, asset.uri, asset.fileName || (mediaType === 'video' ? 'video.mp4' : 'photo.jpg'), asset.mimeType || (mediaType === 'video' ? 'video/mp4' : 'image/jpeg'), mediaType, '', asset.duration ?? undefined);
  }

  async function takeWithCamera() {
    if (!selected) return;
    setAttachOpen(false);
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) { Alert.alert('Permission needed', 'Allow camera access to take photos and videos.'); return; }
    const result = await ImagePicker.launchCameraAsync({ mediaTypes: ['images', 'videos'], quality: 0.85 });
    if (result.canceled || !result.assets?.length) return;
    const asset = result.assets[0];
    const mediaType = asset.type === 'video' ? 'video' : 'image';
    await uploadMedia(selected.id, asset.uri, asset.fileName || (mediaType === 'video' ? 'camera.mp4' : 'camera.jpg'), asset.mimeType || (mediaType === 'video' ? 'video/mp4' : 'image/jpeg'), mediaType, '', asset.duration ?? undefined);
  }

  async function pickDocument() {
    if (!selected) return;
    setAttachOpen(false);
    const result = await DocumentPicker.getDocumentAsync({ type: ['audio/*', 'application/pdf', '*/*'], copyToCacheDirectory: true });
    if (result.canceled || !result.assets?.length) return;
    const asset = result.assets[0];
    await uploadMedia(selected.id, asset.uri, asset.name || 'attachment', asset.mimeType || 'application/octet-stream', 'document', asset.name || '');
  }

  const handleOpenMedia = useCallback(async (item: Message) => {
    if (!selected) return;
    let url = item.media_url || '';
    if (!url) {
      const res = await request('/api/conversations/' + selected.id + '/media/' + item.id + '/');
      url = res?.url || '';
    }
    if (!url) { Alert.alert('Unavailable', 'Could not load this attachment.'); return; }
    if (item.type === 'image') { setViewerImage(url); return; }
    if (item.type === 'video') { setViewerVideo(url); return; }
    if (isAudioFileName(item.text_body)) { await playRemoteAudio(url, item.duration_ms || 30000); return; }
    await Linking.openURL(url);
  }, [selected]);

  useEffect(() => {
    let active = true;
    (async () => {
      const [saved, enabled, chirp, cachedNames, cachedConvos, savedQuiet] = await Promise.all([
        SecureStore.getItemAsync(SESSION_KEY),
        SecureStore.getItemAsync(RECEIVE_KEY),
        SecureStore.getItemAsync(CHIRP_KEY),
        SecureStore.getItemAsync(CONTACT_NAMES_KEY),
        loadCachedConversations(),
        loadQuietMode(),
      ]);
      if (!active) return;
      setReceiving(enabled !== 'false');
      setChirpEnabled(chirp !== 'false');
      setQuietMode(savedQuiet);
      if (cachedNames) { try { setContactNames(JSON.parse(cachedNames)); } catch {} }
      if (cachedConvos.length > 0) {
        setConversations(cachedConvos);
        if (!dockDismissedRef.current) setHomeTarget(current => current || cachedConvos[0]);
      }
      if (saved) {
        try {
          const session = JSON.parse(saved) as { token: string; user: Contact; isDemo: boolean };
          setMe(session.user); setIsDemo(session.isDemo); setToken(session.token);
          if (!session.user?.name) { setProfileName(''); setProfileReturn(null); setScreen('profile'); }
          else { setScreen('chats'); }
        } catch { await SecureStore.deleteItemAsync(SESSION_KEY); }
      }
    })().catch(() => {});
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!token) return;
    requestRecordingPermissionsAsync().then(res => { micGrantedRef.current = res.granted; }).catch(() => {});
    Notifications.registerTaskAsync(TALKIE_TASK).catch(() => {});
    const listener = Notifications.addNotificationReceivedListener(notification => {
      const data = notification.request.content.data as Record<string, unknown> | undefined;
      if (!data) return;
      const convId = typeof data.conversation_id === 'string' ? data.conversation_id : '';
      if (data.type === 'talkie') {
        handleTalkiePush(data).catch(() => {});
        if (screenRef.current === 'chat' && selectedIdRef.current && (!convId || convId === selectedIdRef.current)) loadMessages(selectedIdRef.current).catch(() => {});
        loadConversations().catch(() => {});
      } else if (data.type === 'message') {
        if (screenRef.current === 'chat' && selectedIdRef.current && (!convId || convId === selectedIdRef.current)) loadMessages(selectedIdRef.current).catch(() => {});
        loadConversations().catch(() => {});
      } else if (data.type === 'friend_request') {
        loadRequests().catch(() => {});
      }
    });
    processPendingTalkies().catch(() => {});
    const appSub = AppState.addEventListener('change', state => {
      if (state === 'active') processPendingTalkies().catch(() => {});
    });
    return () => { listener.remove(); appSub.remove(); };
  }, [token]);

  useEffect(() => {
    if (!token) return;
    let active = true;
    let attempt = 0;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const connect = () => {
      if (!active) return;
      const existing = wsRef.current;
      if (existing && (existing.readyState === WebSocket.OPEN || existing.readyState === WebSocket.CONNECTING)) return;
      const ws = new WebSocket(`${WS_URL}?token=${encodeURIComponent(token)}`);
      wsRef.current = ws;

      ws.onopen = () => {
        attempt = 0;
      };

      ws.onmessage = event => {
        try {
          const data = JSON.parse(event.data) as Record<string, unknown>;
          if (data.type === 'message.created' && data.message && typeof data.message === 'object') {
            const msg = data.message as Message & { conversation_id?: string };
            const convId = msg.conversation_id || '';
            if (convId) {
              setLiveActivity(prev => {
                if (!prev[convId]) return prev;
                const next = { ...prev };
                delete next[convId];
                return next;
              });
            }
            if (screenRef.current === 'chat' && selectedIdRef.current && convId === selectedIdRef.current) {
              setMessages(current => (current.some(m => m.id === msg.id) ? current : [...current, msg]));
              if (msg.sender_id !== meIdRef.current && !msg.read_at && !markedReadRef.current.has(msg.id)) {
                markedReadRef.current.add(msg.id);
                request('/api/conversations/' + convId + '/messages/' + msg.id + '/read/', 'POST').catch(() => {});
              }
            }
            if (msg.type === 'voice') processPendingTalkies().catch(() => {});
            if (msg.type === 'ping' && msg.sender_id !== meIdRef.current && !isQuietActiveNow(quietMode)) {
              Vibration.vibrate([0, 90, 80, 90]);
            }
            loadConversations().catch(() => {});
          } else if (data.type === 'receipt.updated') {
            const msgId = typeof data.message_id === 'string' ? data.message_id : '';
            if (msgId) {
              setMessages(current =>
                current.map(m =>
                  m.id === msgId
                    ? {
                        ...m,
                        ...(data.received_at ? { received_at: String(data.received_at) } : {}),
                        ...(data.read_at ? { read_at: String(data.read_at) } : {}),
                        ...(data.auto_played_at ? { auto_played_at: String(data.auto_played_at) } : {}),
                      }
                    : m
                )
              );
            }
          } else if (data.type === 'message.reacted') {
            const msgId = typeof data.message_id === 'string' ? data.message_id : '';
            const reactions = Array.isArray(data.reactions) ? (data.reactions as Message['reactions']) : [];
            if (msgId) {
              setMessages(current => current.map(m => (m.id === msgId ? { ...m, reactions } : m)));
            }
          } else if (data.type === 'friend_request.updated') {
            loadRequests().catch(() => {});
            loadConversations().catch(() => {});
          } else if (data.type === 'live.activity') {
            const convId = typeof data.conversation_id === 'string' ? data.conversation_id : '';
            const ev = typeof data.event === 'string' ? data.event : '';
            if (!convId) return;
            if (ev === 'typing.start' || ev === 'recording.start') {
              const kind = ev === 'typing.start' ? 'typing' : 'recording';
              setLiveActivity(prev => ({ ...prev, [convId]: { kind, expiresAt: Date.now() + 4500 } }));
            } else {
              setLiveActivity(prev => {
                if (!prev[convId]) return prev;
                const next = { ...prev };
                delete next[convId];
                return next;
              });
            }
          }
        } catch {}
      };

      ws.onclose = () => {
        if (wsRef.current === ws) wsRef.current = null;
        if (!active) return;
        const delay = Math.min(15000, 1000 * Math.pow(2, attempt));
        attempt += 1;
        reconnectTimer = setTimeout(() => {
          if (active && AppState.currentState === 'active') connect();
        }, delay);
      };

      ws.onerror = () => {
        try { ws.close(); } catch {}
      };
    };

    connect();
    const appSub = AppState.addEventListener('change', state => {
      if (state === 'active') connect();
    });

    return () => {
      active = false;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      appSub.remove();
      if (wsRef.current) {
        try { wsRef.current.close(); } catch {}
        wsRef.current = null;
      }
    };
  }, [token]);

  useEffect(() => {
    if (!isTalking) return;
    const convId = talkTarget.current?.id;
    if (!convId) return;
    const timer = setInterval(() => sendWsEvent('recording.start', convId), 3000);
    return () => clearInterval(timer);
  }, [isTalking]);

  useEffect(() => {
    const entries = Object.entries(liveActivity);
    if (!entries.length) return;
    const now = Date.now();
    const soonest = Math.min(...entries.map(([, v]) => Math.max(100, v.expiresAt - now)));
    const timer = setTimeout(() => {
      const ts = Date.now();
      setLiveActivity(prev => {
        const next: typeof prev = {};
        let changed = false;
        for (const [k, v] of Object.entries(prev)) {
          if (v.expiresAt > ts) next[k] = v;
          else changed = true;
        }
        return changed ? next : prev;
      });
    }, soonest);
    return () => clearTimeout(timer);
  }, [liveActivity]);

  async function loadConversations() {
    const result: Conversation[] = await request('/api/conversations/');
    setConversations(result);
    saveCachedConversations(result).catch(() => {});
    if (result.length > 0 && !dockDismissedRef.current) setHomeTarget(current => current || result[0]);
  }

  async function pullRefresh(action: () => Promise<void>) {
    if (refreshing) return;
    setRefreshing(true);
    try { await action(); } catch {} finally { setRefreshing(false); }
  }

  async function loadMessages(id: string) {
    const incomingList: Message[] = await request('/api/conversations/' + id + '/messages/?limit=50');
    if (screenRef.current !== 'chat' || selectedIdRef.current !== id) return;
    if (firstUnreadCheckedRef.current !== id) {
      firstUnreadCheckedRef.current = id;
      const firstUnread = incomingList.find(m => m.sender_id !== me?.id && !m.read_at);
      setFirstUnreadId(firstUnread ? firstUnread.id : null);
      setHasMoreOlder(incomingList.length >= 50);
    }
    saveCachedMessages(id, incomingList).catch(() => {});
    setMessages(current => {
      const optimistics = current.filter(m => m.optimistic);
      const byId = new Map(current.map(message => [message.id, message]));
      const incomingIds = new Set(incomingList.map(message => message.id));
      const preservedOlder = current.filter(message => !message.optimistic && !incomingIds.has(message.id));
      const refreshed = incomingList.map(message => {
        const previous = byId.get(message.id);
        // A refresh that began earlier can finish after a request that saw the final transcript.
        if (message.transcript_status === 'pending' && previous?.transcript_status &&
          previous.transcript_status !== 'pending' && previous.transcript_status !== 'none') {
          return { ...message, transcript_status: previous.transcript_status, transcript: previous.transcript };
        }
        return message;
      });
      const mergedBase = [...preservedOlder, ...refreshed];
      const merged = optimistics.length ? [...mergedBase, ...optimistics] : mergedBase;
      if (
        current.length === merged.length &&
        current.every((m, idx) =>
          m.id === merged[idx].id &&
          m.read_at === merged[idx].read_at &&
          m.received_at === merged[idx].received_at &&
          m.auto_played_at === merged[idx].auto_played_at &&
          m.transcript === merged[idx].transcript &&
          m.transcript_status === merged[idx].transcript_status &&
          JSON.stringify(m.reactions || []) === JSON.stringify(merged[idx].reactions || [])
        )
      ) {
        return current;
      }
      return merged;
    });
    const unread = incomingList.filter(m => m.sender_id !== me?.id && !m.read_at && !markedReadRef.current.has(m.id));
    if (unread.length) {
      setConversations(current => current.map(c => (c.id === id ? { ...c, unread_count: 0 } : c)));
      unread.forEach(m => {
        markedReadRef.current.add(m.id);
        request('/api/conversations/' + id + '/messages/' + m.id + '/read/', 'POST').catch(() => {});
      });
    }
  }

  async function loadOlderMessages() {
    if (!selected || !hasMoreOlder || loadingOlder || !messages.length) return;
    const oldest = messages.find(m => !m.optimistic);
    if (!oldest) return;
    setLoadingOlder(true);
    try {
      const older: Message[] = await request(
        '/api/conversations/' + selected.id + '/messages/?limit=50&before=' + encodeURIComponent(oldest.sent_at)
      );
      setHasMoreOlder(older.length >= 50);
      if (older.length) {
        setMessages(current => {
          const existing = new Set(current.map(m => m.id));
          const uniqueOlder = older.filter(m => !existing.has(m.id));
          return uniqueOlder.length ? [...uniqueOlder, ...current] : current;
        });
      }
    } catch {
    } finally {
      setLoadingOlder(false);
    }
  }

  async function reactToMessage(messageId: string, emoji: string) {
    if (!selected) return;
    const res = await request('/api/conversations/' + selected.id + '/messages/' + messageId + '/react/', 'POST', { emoji });
    if (res && Array.isArray(res.reactions)) {
      setMessages(current => current.map(m => (m.id === messageId ? { ...m, reactions: res.reactions } : m)));
    }
  }

  async function sendTextMessage() {
    const body = text.trim();
    if (!body || !selected) return;
    const convId = selected.id;
    const reply = replyingTo;
    const optId = 'opt-' + Date.now();
    const optimistic: Message = {
      id: optId,
      sender_id: me?.id || '',
      text_body: body,
      reply_to: reply ? { id: reply.id, sender_id: reply.sender_id, type: reply.type, text_body: reply.text_body } : null,
      sent_at: new Date().toISOString(),
      type: 'text',
      duration_ms: null,
      optimistic: true,
    };
    setText('');
    setReplyingTo(null);
    if (typingStopTimerRef.current) { clearTimeout(typingStopTimerRef.current); typingStopTimerRef.current = null; }
    sendWsEvent('typing.stop', convId);
    setMessages(current => [...current, optimistic]);
    try {
      const created: Message = await request('/api/conversations/' + convId + '/messages/', 'POST', {
        text: body,
        ...(reply && !reply.optimistic ? { reply_to_id: reply.id } : {}),
      });
      setMessages(current => {
        const withoutOpt = current.filter(m => m.id !== optId);
        return withoutOpt.some(m => m.id === created.id) ? withoutOpt : [...withoutOpt, created];
      });
      loadConversations().catch(() => {});
    } catch (error) {
      setMessages(current => current.filter(m => m.id !== optId));
      setText(body);
      setReplyingTo(reply);
      Alert.alert('Unable to send', error instanceof Error ? error.message : 'Please try again.');
    }
  }

  async function invite() {
    if (!INVITE_URL) { Alert.alert('Invite link not configured', 'Add the app invite link when it is available.'); return; }
    await Share.share({ message: 'Join me on Walkie Talkie: ' + INVITE_URL });
  }

  async function syncContacts() {
    const permission = await Contacts.requestPermissionsAsync();
    if (permission.status !== 'granted') { Alert.alert('Contacts access needed', 'Allow contacts access to find people you know.'); return; }
    let offset = 0;
    let more = true;
    const found: Person[] = [];
    while (more) {
      const result = await Contacts.getContactsAsync({ fields: [Contacts.Fields.PhoneNumbers], pageSize: 500, pageOffset: offset });
      result.data.forEach(contact => {
        (contact.phoneNumbers || []).forEach(item => {
          if (!item.number) return;
          const value = normalizePhone(item.number, country.code);
          if (/^\+[1-9]\d{7,14}$/.test(value) && value !== me?.phone) found.push({ name: contact.name || value, phone: value, registered: false });
        });
      });
      offset += result.data.length;
      more = result.hasNextPage && result.data.length > 0;
    }
    const unique = Array.from(new Map(found.map(person => [person.phone, person])).values());
    const registered = new Map<string, Relationship>();
    for (let i = 0; i < unique.length; i += 1000) {
      const result = await request('/api/contacts/match/', 'POST', { phones: unique.slice(i, i + 1000).map(person => person.phone) });
      result.matches.forEach((item: Contact & { relationship: Relationship }) => registered.set(item.phone, item.relationship));
    }
    const sorted = unique.map(person => ({ ...person, registered: registered.has(person.phone), relationship: registered.get(person.phone) || 'none' })).sort((a, b) => a.name.localeCompare(b.name));
    setPeople(sorted);
    const nextNames: Record<string, string> = { ...contactNames };
    sorted.filter(p => p.registered).forEach(p => { nextNames[p.phone] = p.name; });
    setContactNames(nextNames);
    const serialized = JSON.stringify(nextNames);
    if (serialized.length < 1800) SecureStore.setItemAsync(CONTACT_NAMES_KEY, serialized).catch(() => {});
    setSynced(true);
  }

  async function openChat(phoneNumber: string, from: 'chats' | 'friends' = 'friends') {
    const conversation = await request('/api/conversations/', 'POST', { phone: phoneNumber });
    const cached = await loadCachedMessages(conversation.id);
    setChatReturn(from); setSelected(conversation); setMessages(cached); setReplyingTo(null); setScreen('chat');
  }

  async function loadRequests() {
    const result = await request('/api/friend-requests/');
    setIncoming(result.incoming); setOutgoing(result.outgoing);
  }

  async function refreshRelationships() {
    if (!people.length) return;
    const matches = new Map<string, Relationship>();
    for (let i = 0; i < people.length; i += 1000) {
      const result = await request('/api/contacts/match/', 'POST', { phones: people.slice(i, i + 1000).map(person => person.phone) });
      result.matches.forEach((item: Contact & { relationship: Relationship }) => matches.set(item.phone, item.relationship));
    }
    setPeople(current => current.map(person => ({ ...person, registered: matches.has(person.phone), relationship: matches.get(person.phone) || 'none' })));
  }

  async function sendFriendRequest(person: Person) {
    const result = await request('/api/friend-requests/', 'POST', { phone: person.phone });
    setPeople(current => current.map(item => item.phone === person.phone ? { ...item, relationship: result.status } : item));
    await loadRequests();
  }

  async function respondToRequest(id: string, action: 'accept' | 'decline') {
    await request('/api/friend-requests/' + id + '/respond/', 'POST', { action });
    await loadRequests(); await refreshRelationships();
  }

  function showRequests(from: 'chats' | 'friends') {
    setRequestReturn(from); setScreen('requests'); loadRequests().catch(() => {});
  }

  async function openConversationById(conversationId: string) {
    let target = conversations.find(item => item.id === conversationId);
    if (!target) {
      const list: Conversation[] = await request('/api/conversations/');
      setConversations(list);
      target = list.find(item => item.id === conversationId);
    }
    if (!target) return;
    const cached = await loadCachedMessages(target.id);
    setChatReturn('chats'); setSelected(target); setMessages(cached); setScreen('chat');
  }

  function handleNotificationResponse(response: Notifications.NotificationResponse | null) {
    if (!response) return;
    const notifId = response.notification.request.identifier;
    if (handledNotifIdRef.current === notifId) return;
    handledNotifIdRef.current = notifId;
    const data = response.notification.request.content.data as Record<string, unknown> | undefined;
    if (!data) return;
    if (data.type === 'friend_request') {
      if (token) showRequests('chats'); else pendingNotifRef.current = { type: 'friend_request' };
      return;
    }
    if (data.type === 'message' || data.type === 'talkie') {
      const conversationId = typeof data.conversation_id === 'string' ? data.conversation_id : '';
      if (!conversationId) return;
      if (token) openConversationById(conversationId).catch(() => {});
      else pendingNotifRef.current = { type: 'message', conversationId };
    }
  }

  function goBack() {
    Keyboard.dismiss();
    if (relayEnabled && screen === 'chats' && relayTab === 'radio') {
      if (held.current || isLockedRef.current || talkTarget.current) {
        if (!talkieBusy) cancelTalkie().catch(() => {});
      } else {
        setRelayTab('chats');
      }
      return true;
    }
    if (screen === 'phone') { setScreen('welcome'); return true; }
    if (screen === 'otp') { setOtp(''); setScreen('phone'); return true; }
    if (screen === 'quiet') { setScreen('profile'); return true; }
    if (screen === 'profile' && profileReturn) { setScreen(profileReturn); setProfileReturn(null); return true; }
    if (screen === 'friends') { setScreen('chats'); return true; }
    if (screen === 'requests') { setScreen(requestReturn); return true; }
    if (screen === 'chat') {
      if (isTalking || isLocked) cancelTalkie().catch(() => {});
      firstUnreadCheckedRef.current = null;
      setFirstUnreadId(null);
      setHasMoreOlder(false);
      setReactionTarget(null);
      setSelected(null); setMessages([]); setScreen(chatReturn); loadConversations().catch(() => {});
      return true;
    }
    return false;
  }

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', goBack);
    return () => subscription.remove();
  }, [screen, chatReturn, requestReturn, profileReturn, token, relayEnabled, relayTab, talkieBusy, isTalking, isLocked]);

  useEffect(() => {
    Notifications.getLastNotificationResponseAsync().then(handleNotificationResponse).catch(() => {});
  }, []);

  useEffect(() => {
    if (!token) return;
    registerAndroidNotifications().catch(() => {});
    loadRequests().catch(() => {});
    const pending = pendingNotifRef.current;
    if (pending) {
      pendingNotifRef.current = null;
      if (pending.type === 'friend_request') showRequests('chats');
      else if (pending.type === 'message' && pending.conversationId) openConversationById(pending.conversationId).catch(() => {});
    }
    const response = Notifications.addNotificationResponseReceivedListener(handleNotificationResponse);
    return () => response.remove();
  }, [token]);

  useEffect(() => {
    if (!token) return;
    loadRequests().catch(() => {});
    if (screen === 'friends' || screen === 'requests') refreshRelationships().catch(() => {});
  }, [token, screen, people.length]);

  useEffect(() => {
    if (countdown <= 0) return;
    const timer = setTimeout(() => setCountdown(value => value - 1), 1000);
    return () => clearTimeout(timer);
  }, [countdown]);

  useEffect(() => {
    if (screen !== 'otp') return;
    const timer = setTimeout(() => otpInput.current?.focus(), 120);
    return () => clearTimeout(timer);
  }, [screen]);

  useEffect(() => {
    if (!token || screen !== 'chats') return;
    let active = true;
    const refresh = async () => {
      try {
        const result: Conversation[] = await request('/api/conversations/');
        if (active) {
          setConversations(result);
          saveCachedConversations(result).catch(() => {});
          if (result.length > 0 && !dockDismissedRef.current) setHomeTarget(current => current || result[0]);
        }
      } catch {}
    };
    refresh();
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') refresh(); });
    return () => { active = false; subscription.remove(); };
  }, [token, screen]);

  useEffect(() => {
    if (screen !== 'chat') { lastScrolledCountRef.current = 0; return; }
    if (messages.length > lastScrolledCountRef.current && lastScrolledCountRef.current > 0) {
      chatListRef.current?.scrollToOffset({ offset: 0, animated: true });
    }
    lastScrolledCountRef.current = messages.length;
  }, [screen, messages.length]);

  useEffect(() => {
    if (!token || !selected || screen !== 'chat') return;
    loadMessages(selected.id).catch(() => {});
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') loadMessages(selected.id).catch(() => {}); });
    return () => { subscription.remove(); };
  }, [token, selected?.id, screen]);

  // The server saves the transcript asynchronously without publishing a second chat event.
  const hasRecentPendingTranscript = messages.slice(-50).some(message =>
    message.type === 'voice' && message.transcript_status === 'pending'
  );

  useEffect(() => {
    if (!token || !selected || screen !== 'chat' || !hasRecentPendingTranscript) return;
    const conversationId = selected.id;
    let stopped = false;
    let delay = 1500;
    let timer: ReturnType<typeof setTimeout>;

    function scheduleRefresh() {
      timer = setTimeout(async () => {
        if (stopped) return;
        if (AppState.currentState === 'active') {
          await loadMessages(conversationId).catch(() => {});
          delay = Math.min(15000, delay * 2);
        }
        if (!stopped) scheduleRefresh();
      }, delay);
    }

    scheduleRefresh();
    return () => { stopped = true; clearTimeout(timer); };
  }, [token, selected?.id, screen, hasRecentPendingTranscript]);

  const reversedMessages = useMemo(() => [...messages].reverse(), [messages]);
  const peopleByPhone = useMemo(() => new Map(people.map(person => [person.phone, person])), [people]);
  const { friends, available, others } = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q ? people.filter(person => (person.name + ' ' + person.phone).toLowerCase().includes(q)) : people;
    return {
      friends: list.filter(person => person.registered && person.relationship === 'friends'),
      available: list.filter(person => person.registered && person.relationship !== 'friends'),
      others: list.filter(person => !person.registered),
    };
  }, [people, query]);

  const resolveName = (phoneNumber?: string, fallbackName?: string) =>
    (phoneNumber && (peopleByPhone.get(phoneNumber)?.name || contactNames[phoneNumber])) || fallbackName || phoneNumber || '';

  const filteredConversations = useMemo(() => {
    const q = chatQuery.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter(item => {
      const name = resolveName(item.contact.phone, item.contact.name).toLowerCase();
      return name.includes(q) || item.contact.phone.toLowerCase().includes(q);
    });
  }, [conversations, chatQuery, peopleByPhone, contactNames]);

  const titleName = resolveName(selected?.contact.phone, selected?.contact.name);
  const firstName = titleName.trim().split(/\s+/)[0] || 'friend';
  const lastTheirMessage = [...messages].reverse().find(item => item.sender_id !== me?.id);
  const lastHeardTime = formatChatTime(lastTheirMessage?.sent_at);
  const selectedActivity = selected ? liveActivity[selected.id]?.kind || null : null;
  const chatSubtitle = isTalking
    ? 'Recording Talkie…'
    : selectedActivity === 'recording'
      ? 'recording Talkie…'
      : selectedActivity === 'typing'
        ? 'typing…'
        : receiving
          ? (lastHeardTime ? `Live · last heard ${lastHeardTime}` : 'Live')
          : 'Walkie Talkie OFF';
  const homeName = resolveName(homeTarget?.contact.phone, homeTarget?.contact.name);
  const homeActivity = homeTarget ? liveActivity[homeTarget.id]?.kind || null : null;

  const radioTarget = conversations.find(item => item.id === radioChoice?.id) || radioChoice || conversations[0] || null;
  const radioChoices = radioTarget && !conversations.some(item => item.id === radioTarget.id)
    ? [radioTarget, ...conversations] : conversations;
  const radioIndex = radioChoices.findIndex(item => item.id === radioTarget?.id);
  const radioView = relayEnabled && screen === 'chats' && relayTab === 'radio';
  const radioId = radioTarget?.id;
  const radioLastSentAt = radioTarget?.last_message?.sent_at;
  const radioRecording = radioView && (isTalking || isLocked);
  const latestTalkie = radioId && radioId in radioReplayMap ? radioReplayMap[radioId] : null;

  useEffect(() => {
    if (!radioView || !radioId || !token) return;
    let active = true;
    request(`/api/conversations/${radioId}/messages/?limit=50`).then((items: Message[]) => {
      if (!active) return;
      const latest = items.reduce<Message | null>((found, item) =>
        item.type === 'voice' && (!found || item.sent_at > found.sent_at) ? item : found, null);
      setRadioReplayMap(prev => (prev[radioId]?.id === latest?.id && radioId in prev ? prev : { ...prev, [radioId]: latest }));
    }).catch(() => {});
    return () => { active = false; };
  }, [radioView, radioId, radioLastSentAt, token]);

  async function sendPing(target: Conversation) {
    if (pingBusy) return;
    setPingBusy(true);
    try {
      const sent = await request('/api/conversations/' + target.id + '/ping/', 'POST') as Message;
      Vibration.vibrate(15);
      if (selected?.id === target.id) {
        setMessages(current => (current.some(m => m.id === sent.id) ? current : [...current, sent]));
      }
      setConversations(current => current.map(c =>
        c.id === target.id
          ? { ...c, last_message: { type: sent.type, text_body: sent.text_body, sent_at: sent.sent_at, sender_id: sent.sender_id } }
          : c
      ));
    } catch (e: unknown) {
      Alert.alert('Unable to ping', e instanceof Error ? e.message : 'Could not send ping.');
    } finally {
      setPingBusy(false);
    }
  }

  function openSettings() {
    if (held.current || isLockedRef.current || isTalking || talkieBusy) return;
    setProfileName(me?.name || '');
    setProfileReturn(screen === 'friends' ? 'friends' : 'chats');
    setScreen('profile');
  }

  function showRelayTab(tab: RelayTab) {
    if (held.current || isLockedRef.current || isTalking) return;
    Keyboard.dismiss();
    setRelayTab(tab);
    setScreen(tab === 'people' ? 'friends' : 'chats');
  }

  function chooseRadio(target: Conversation) {
    if (held.current || isLockedRef.current || isTalking) return;
    setRadioChoice(target);
    showRelayTab('radio');
  }

  function showPersonRadio(person: Person) {
    run(async () => {
      const target = conversations.find(item => item.contact.phone === person.phone) ||
        await request('/api/conversations/', 'POST', { phone: person.phone });
      chooseRadio(target);
    });
  }

  function personAction(person: Person) {
    const rel = person.relationship || 'none';
    if (!person.registered) run(invite);
    else if (rel === 'friends') run(() => openChat(person.phone, 'friends'));
    else if (rel === 'incoming') showRequests('friends');
    else if (rel === 'none') run(() => sendFriendRequest(person));
  }

  function radioNeighbor(offset: number) {
    if (radioChoices.length < 2 || radioIndex < 0) return undefined;
    const item = radioChoices[(radioIndex + offset + radioChoices.length) % radioChoices.length];
    return { name: resolveName(item.contact.phone, item.contact.name), select: () => chooseRadio(item) };
  }

  const talkButton = (target: Conversation, compact = false) => (
    <HoldToTalkButton
      relay={relayEnabled}
      compact={compact}
      disabled={talkieBusy}
      isTalking={isTalking}
      isBusy={talkieBusy}
      isCanceling={isCanceling}
      onStart={() => {
        if (radioView && !compact) setRadioChoice(target);
        startTalkie(target);
      }}
      onFinish={() => { finishTalkie().catch(() => {}); }}
      onCancel={() => { cancelTalkie().catch(() => {}); }}
      onLock={lockTalkie}
      onCancelIntent={setIsCanceling}
    />
  );

  return (
    <SafeAreaView style={[styles.safe, relayEnabled && { backgroundColor: relay.radio }]} edges={['top', 'bottom']}>
      <StatusBar barStyle={relayEnabled ? 'light-content' : 'dark-content'} />
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {screen === 'welcome' && <WelcomeScreen onGetStarted={() => setScreen('phone')} />}
        {screen === 'phone' && (
          <PhoneScreen
            country={country}
            number={number}
            busy={busy}
            onChangeNumber={setNumber}
            onOpenCountryPicker={() => setCountryPicker(true)}
            onBack={() => setScreen('welcome')}
            onSendOtp={() => run(sendOtp)}
            onDemoLogin={() => run(async () => beginDemo())}
          />
        )}
        {screen === 'otp' && (
          <OtpScreen
            isDemo={isDemo}
            phone={phone}
            otp={otp}
            otpLength={otpLength}
            countdown={countdown}
            busy={busy}
            otpInputRef={otpInput}
            onChangeOtp={setOtp}
            onResend={() => run(sendOtp)}
            onVerify={() => run(verifyOtp)}
            onEditPhone={() => { setScreen('phone'); setOtp(''); }}
          />
        )}
        {screen === 'profile' && (
          <ProfileScreen
            me={me}
            profileName={profileName}
            profileReturn={profileReturn}
            receiving={receiving}
            chirpEnabled={chirpEnabled}
            busy={busy}
            onChangeName={setProfileName}
            onBack={goBack}
            onSave={() => run(saveProfile)}
            onToggleReceiving={() => run(toggleReceiving)}
            onToggleChirp={() => run(toggleChirp)}
            onSendTestNotification={() => run(sendTestNotification)}
            onSignOut={confirmSignOut}
            relayEnabled={relayEnabled}
            onToggleRelay={value => run(() => updateRelayInterface(value))}
            quietMode={quietMode}
            onOpenQuietMode={() => setScreen('quiet')}
          />
        )}
        {screen === 'quiet' && (
          <QuietModeScreen
            config={quietMode}
            relayMode={relayEnabled}
            onBack={goBack}
            onSave={next => run(async () => {
              await saveQuietMode(next);
              setQuietMode(next);
              setScreen('profile');
            })}
          />
        )}
        {radioView && <RelayRadio
          target={radioTarget} name={resolveName(radioTarget?.contact.phone, radioTarget?.contact.name)}
          choices={radioChoices.map(item => ({ id: item.id, name: resolveName(item.contact.phone, item.contact.name), select: () => chooseRadio(item) }))}
          selectedId={radioTarget?.id}
          previous={radioNeighbor(-1)} next={radioNeighbor(1)}
          receiving={receiving} onToggle={() => run(toggleReceiving)} onSettings={openSettings}
          onChat={() => {
            if (radioTarget && !held.current && !isLockedRef.current && !isTalking) {
              run(() => openChat(radioTarget.contact.phone, 'chats'));
            }
          }}
          onPing={radioTarget ? () => { sendPing(radioTarget).catch(() => {}); } : undefined}
          pingBusy={pingBusy}
          onPeople={() => showRelayTab('people')} talkButton={radioTarget && talkButton(radioTarget)}
          latest={latestTalkie} playing={!!latestTalkie && playingId === latestTalkie.id} progress={playProgress}
          playbackBusy={!!playingId} onPlay={() => { if (radioId && latestTalkie) handlePlayTalkie(radioId, latestTalkie.id); }}
          isTalking={isTalking} isLocked={isLocked} isCanceling={isCanceling} talkieBusy={talkieBusy} recorder={recorder}
          onCancel={() => { cancelTalkie().catch(() => {}); }} onFinish={() => { finishTalkie().catch(() => {}); }}
        />}
        {relayEnabled && screen === 'chats' && !radioView && <RelayChats
          conversations={filteredConversations} query={chatQuery} onQuery={setChatQuery}
          resolveName={resolveName} myId={me?.id} refreshing={refreshing}
          onRefresh={() => pullRefresh(async () => { await Promise.all([loadConversations(), loadRequests(), processPendingTalkies()]); })}
          onChat={item => run(() => openChat(item.contact.phone, 'chats'))} onRadio={chooseRadio}
          onPeople={() => showRelayTab('people')} onSettings={openSettings}
        />}
        {relayEnabled && screen === 'friends' && <RelayPeople
          query={query} onQuery={setQuery} synced={synced} friends={friends} available={available} others={others}
          requests={incoming} resolveName={resolveName} busy={busy} refreshing={refreshing}
          onRefresh={() => pullRefresh(async () => { await Promise.all([loadRequests(), refreshRelationships()]); })}
          onSync={() => run(syncContacts)} onInvite={() => run(invite)} onRequests={() => showRequests('friends')}
          onPerson={personAction} onRadio={showPersonRadio}
          onRespond={(id, action) => run(() => respondToRequest(id, action))} onSettings={openSettings}
        />}
        {relayEnabled && !radioRecording && (screen === 'chats' || screen === 'friends') && (
          <RelayNav active={screen === 'friends' ? 'people' : radioView ? 'radio' : 'chats'} incomingCount={incoming.length} onTab={showRelayTab} />
        )}
        {!relayEnabled && screen === 'chats' && (
          <ChatsScreen
            me={me}
            conversations={conversations}
            filteredConversations={filteredConversations}
            incomingCount={incoming.length}
            chatQuery={chatQuery}
            homeTarget={homeTarget}
            homeName={homeName}
            receiving={receiving}
            busy={busy}
            refreshing={refreshing}
            isTalking={isTalking}
            isLocked={isLocked}
            isCanceling={isCanceling}
            talkieBusy={talkieBusy}
            remoteActivity={homeActivity}
            recorder={recorder}
            resolveName={resolveName}
            onChangeQuery={setChatQuery}
            onRefresh={() => pullRefresh(async () => { await Promise.all([loadConversations(), loadRequests(), processPendingTalkies()]); })}
            onOpenRequests={() => showRequests('chats')}
            onOpenProfile={() => { setProfileName(me?.name || ''); setProfileReturn('chats'); setScreen('profile'); }}
            onOpenFriends={() => setScreen('friends')}
            onTapConversation={convo => {
              const now = Date.now();
              if (lastTapRef.current.phone === convo.contact.phone && now - lastTapRef.current.time < 320) {
                lastTapRef.current = { phone: '', time: 0 };
                run(() => openChat(convo.contact.phone, 'chats'));
                return;
              }
              lastTapRef.current = { phone: convo.contact.phone, time: now };
              dockDismissedRef.current = false;
              setHomeTarget(convo);
            }}
            onOpenChat={p => run(() => openChat(p, 'chats'))}
            onCloseDock={() => { if (isTalking || isLocked) cancelTalkie().catch(() => {}); dockDismissedRef.current = true; setHomeTarget(null); }}
            onCancelTalkie={() => { cancelTalkie().catch(() => {}); }}
            onFinishTalkie={() => { finishTalkie().catch(() => {}); }}
            onToggleReceiving={() => run(toggleReceiving)}
            renderTalkButton={target => talkButton(target)}
          />
        )}
        {!relayEnabled && screen === 'friends' && (
          <FriendsScreen
            query={query}
            synced={synced}
            friends={friends}
            available={available}
            others={others}
            incomingCount={incoming.length}
            receiving={receiving}
            busy={busy}
            refreshing={refreshing}
            onChangeQuery={setQuery}
            onBack={() => setScreen('chats')}
            onSyncContacts={() => run(syncContacts)}
            onShowRequests={() => showRequests('friends')}
            onInvite={() => run(invite)}
            onRefresh={() => pullRefresh(async () => { await Promise.all([loadRequests(), refreshRelationships()]); })}
            onPersonAction={personAction}
          />
        )}
        {screen === 'requests' && (
          <RequestsScreen
            incoming={incoming}
            outgoing={outgoing}
            busy={busy}
            refreshing={refreshing}
            relayMode={relayEnabled}
            resolveName={resolveName}
            onBack={goBack}
            onRefresh={() => pullRefresh(async () => { await Promise.all([loadRequests(), refreshRelationships()]); })}
            onRespond={(id, action) => run(() => respondToRequest(id, action))}
          />
        )}
        {screen === 'chat' && selected && (
          <ChatScreen
            key={selected.id}
            selected={selected}
            onSearchTranscripts={searchTranscripts}
            onPing={() => { sendPing(selected).catch(() => {}); }}
            pingBusy={pingBusy}
            onOpenRadio={relayEnabled ? () => {
              if (held.current || isTalking || isLocked || talkieBusy) return;
              goBack();
              chooseRadio(selected);
            } : undefined}
            myId={me?.id}
            titleName={titleName}
            firstName={firstName}
            chatSubtitle={chatSubtitle}
            receiving={receiving}
            isTalking={isTalking}
            isLocked={isLocked}
            isCanceling={isCanceling}
            talkieBusy={talkieBusy}
            mediaBusy={mediaBusy}
            uploadProgress={uploadProgress}
            loadingOlder={loadingOlder}
            firstUnreadId={firstUnreadId}
            refreshing={refreshing}
            reversedMessages={reversedMessages}
            playingId={playingId}
            playProgress={playProgress}
            playbackRate={playbackRate}
            replyingTo={replyingTo}
            reactionTarget={reactionTarget}
            text={text}
            attachOpen={attachOpen}
            viewerImage={viewerImage}
            viewerVideo={viewerVideo}
            recorder={recorder}
            chatListRef={chatListRef}
            onBack={goBack}
            onToggleReceiving={() => run(toggleReceiving)}
            onRefresh={() => pullRefresh(() => loadMessages(selected.id))}
            onLoadOlder={() => { loadOlderMessages().catch(() => {}); }}
            onPlayTalkie={messageId => { handlePlayTalkie(selected.id, messageId); }}
            onCycleSpeed={cyclePlaybackRate}
            onOpenMedia={item => { run(() => handleOpenMedia(item)); }}
            onSetReplyingTo={setReplyingTo}
            onOpenReactions={msg => setReactionTarget(msg)}
            onCloseReactions={() => setReactionTarget(null)}
            onReact={(messageId, emoji) => { run(() => reactToMessage(messageId, emoji)); }}
            onChangeText={value => {
              setText(value);
              if (value.trim().length > 0) {
                const now = Date.now();
                if (now - lastTypingSentRef.current > 2000) {
                  lastTypingSentRef.current = now;
                  sendWsEvent('typing.start', selected.id);
                }
                if (typingStopTimerRef.current) clearTimeout(typingStopTimerRef.current);
                typingStopTimerRef.current = setTimeout(() => sendWsEvent('typing.stop', selected.id), 2500);
              } else {
                if (typingStopTimerRef.current) { clearTimeout(typingStopTimerRef.current); typingStopTimerRef.current = null; }
                sendWsEvent('typing.stop', selected.id);
              }
            }}
            onSendText={sendTextMessage}
            onCancelTalkie={() => { cancelTalkie().catch(() => {}); }}
            onFinishTalkie={() => { finishTalkie().catch(() => {}); }}
            onSetAttachOpen={setAttachOpen}
            onPickFromLibrary={() => run(pickFromLibrary)}
            onTakeWithCamera={() => run(takeWithCamera)}
            onPickDocument={() => run(pickDocument)}
            onCloseViewerImage={() => setViewerImage(null)}
            onCloseViewerVideo={() => setViewerVideo(null)}
            renderTalkButton={target => talkButton(target, true)}
          />
        )}
        <Modal visible={countryPicker} transparent animationType="slide" onRequestClose={() => setCountryPicker(false)}>
          <View style={styles.modalShade}>
            <View style={styles.modalCard}>
              <View style={styles.sheetHandle} />
              <Text style={styles.modalTitle}>Select country code</Text>
              {COUNTRIES.map(item => (
                <Pressable key={item.name} style={styles.countryRow} onPress={() => { setCountry(item); setCountryPicker(false); }}>
                  <Text style={[styles.countryRowText, country.code === item.code && styles.countryRowActive]}>{item.flag}  {item.name}</Text>
                  <View style={styles.countryRight}>
                    <Text style={[styles.countryRowText, country.code === item.code && styles.countryRowActive]}>{item.code}</Text>
                    {country.code === item.code && <Ionicons name="checkmark" size={18} color="#d90909" />}
                  </View>
                </Pressable>
              ))}
              <Pressable onPress={() => setCountryPicker(false)}><Text style={styles.cancel}>Cancel</Text></Pressable>
            </View>
          </View>
        </Modal>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export default function App() {
  return <SafeAreaProvider><AppContent /></SafeAreaProvider>;
}
