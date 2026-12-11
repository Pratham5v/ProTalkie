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
import { SESSION_KEY, RECEIVE_KEY, TALKIE_TASK, handleTalkiePush, playRemoteAudio, playTalkie, processPendingTalkies } from './talkies';
import { API, CONTACT_NAMES_KEY, Contact, Conversation, COUNTRIES, FriendRequest, INVITE_URL, Message, Person, Relationship, Screen, VOICE_RECORDING_PRESET } from './src/types';
import { formatChatTime, isAudioFileName, normalizePhone } from './src/utils';
import { styles } from './src/styles';
import { HoldToTalkButton } from './src/components/HoldToTalkButton';
import { WelcomeScreen } from './src/screens/WelcomeScreen';
import { OtpScreen, PhoneScreen, ProfileScreen } from './src/screens/AuthScreens';
import { ChatsScreen } from './src/screens/ChatsScreen';
import { FriendsScreen, RequestsScreen } from './src/screens/FriendsScreen';
import { ChatScreen } from './src/screens/ChatScreen';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false,
  }),
});

function AppContent() {
  const [screen, setScreen] = useState<Screen>('welcome');
  const [country, setCountry] = useState(COUNTRIES[0]);
  const [countryPicker, setCountryPicker] = useState(false);
  const [isDemo, setIsDemo] = useState(false);
  const [number, setNumber] = useState('');
  const [otp, setOtp] = useState('');
  const [profileName, setProfileName] = useState('');
  const [profileReturn, setProfileReturn] = useState<'chats' | null>(null);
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
  const [text, setText] = useState('');
  const [replyingTo, setReplyingTo] = useState<Message | null>(null);
  const [deviceToken, setDeviceToken] = useState('');
  const [homeTarget, setHomeTarget] = useState<Conversation | null>(null);
  const [receiving, setReceiving] = useState(true);
  const [talkieBusy, setTalkieBusy] = useState(false);
  const [mediaBusy, setMediaBusy] = useState(false);
  const [attachOpen, setAttachOpen] = useState(false);
  const [viewerImage, setViewerImage] = useState<string | null>(null);
  const [viewerVideo, setViewerVideo] = useState<string | null>(null);
  const [isTalking, setIsTalking] = useState(false);
  const [isLocked, setIsLocked] = useState(false);
  const [isCanceling, setIsCanceling] = useState(false);
  const isLockedRef = useRef(false);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [playProgress, setPlayProgress] = useState(0);
  const [playbackRate, setPlaybackRate] = useState<1 | 1.5 | 2>(1);
  const recorder = useAudioRecorder(VOICE_RECORDING_PRESET);
  const held = useRef(false);
  const startPromise = useRef<Promise<boolean> | null>(null);
  const talkTarget = useRef<Conversation | null>(null);
  const talkStarted = useRef(0);
  const micGrantedRef = useRef<boolean | null>(null);
  const markedReadRef = useRef<Set<string>>(new Set());
  const lastScrolledCountRef = useRef(0);
  const chatListRef = useRef<FlatList<Message>>(null);
  const otpInput = useRef<React.ComponentRef<typeof TextInput>>(null);
  const pendingNotifRef = useRef<{ type: string; conversationId?: string } | null>(null);
  const handledNotifIdRef = useRef<string | null>(null);
  const lastTapRef = useRef<{ phone: string; time: number }>({ phone: '', time: 0 });
  const dockDismissedRef = useRef(false);
  const screenRef = useRef(screen);
  const selectedIdRef = useRef(selected?.id || '');
  screenRef.current = screen;
  selectedIdRef.current = selected?.id || '';
  const phone = normalizePhone(number, country.code);
  const otpLength = isDemo ? 4 : 6;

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
    setScreen('chats');
  }

  function confirmSignOut() {
    Alert.alert('Sign out', 'Are you sure you want to sign out?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: signOut },
    ]);
  }

  function signOut() {
    setToken(''); setMe(null); setIsDemo(false); setPeople([]); setSynced(false); setConversations([]); setIncoming([]); setOutgoing([]);
    if (deviceToken) request('/api/notifications/android-device/', 'DELETE', { token: deviceToken }).catch(() => {});
    SecureStore.deleteItemAsync(SESSION_KEY).catch(() => {});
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
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      if (!held.current && !isLockedRef.current) { try { await recorder.stop(); } catch {} return false; }
      recorder.record();
      talkStarted.current = Date.now();
      setIsTalking(true);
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

  async function uploadMedia(targetId: string, fileUri: string, fileName: string, mimeType: string, mediaType: 'image' | 'video' | 'document', caption = '', durationMs?: number) {
    setMediaBusy(true);
    try {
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
      const created: Message = await response.json();
      if (selected?.id === targetId) setMessages(current => (current.some(m => m.id === created.id) ? current : [...current, created]));
      loadConversations().catch(() => {});
    } finally {
      setMediaBusy(false);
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
      const [saved, enabled, cachedNames] = await Promise.all([
        SecureStore.getItemAsync(SESSION_KEY),
        SecureStore.getItemAsync(RECEIVE_KEY),
        SecureStore.getItemAsync(CONTACT_NAMES_KEY),
      ]);
      if (!active) return;
      setReceiving(enabled !== 'false');
      if (cachedNames) { try { setContactNames(JSON.parse(cachedNames)); } catch {} }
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
    const interval = setInterval(() => { if (AppState.currentState === 'active') processPendingTalkies().catch(() => {}); }, 30000);
    return () => { listener.remove(); appSub.remove(); clearInterval(interval); };
  }, [token]);

  async function loadConversations() {
    const result: Conversation[] = await request('/api/conversations/');
    setConversations(result);
    if (result.length > 0 && !dockDismissedRef.current) setHomeTarget(current => current || result[0]);
  }

  async function pullRefresh(action: () => Promise<void>) {
    if (refreshing) return;
    setRefreshing(true);
    try { await action(); } catch {} finally { setRefreshing(false); }
  }

  async function loadMessages(id: string) {
    const incomingList: Message[] = await request('/api/conversations/' + id + '/messages/?limit=80');
    setMessages(current => {
      const optimistics = current.filter(m => m.optimistic);
      const merged = optimistics.length ? [...incomingList, ...optimistics] : incomingList;
      if (
        current.length === merged.length &&
        current.every((m, idx) =>
          m.id === merged[idx].id &&
          m.read_at === merged[idx].read_at &&
          m.received_at === merged[idx].received_at &&
          m.auto_played_at === merged[idx].auto_played_at
        )
      ) {
        return current;
      }
      return merged;
    });
    const unread = incomingList.filter(m => m.sender_id !== me?.id && !m.read_at && !markedReadRef.current.has(m.id));
    if (unread.length) {
      unread.forEach(m => {
        markedReadRef.current.add(m.id);
        request('/api/conversations/' + id + '/messages/' + m.id + '/read/', 'POST').catch(() => {});
      });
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
    setChatReturn(from); setSelected(conversation); setMessages([]); setReplyingTo(null); setScreen('chat');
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
    setChatReturn('chats'); setSelected(target); setMessages([]); setScreen('chat');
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
    if (screen === 'phone') { setScreen('welcome'); return true; }
    if (screen === 'otp') { setOtp(''); setScreen('phone'); return true; }
    if (screen === 'profile' && profileReturn) { setScreen(profileReturn); setProfileReturn(null); return true; }
    if (screen === 'friends') { setScreen('chats'); return true; }
    if (screen === 'requests') { setScreen(requestReturn); return true; }
    if (screen === 'chat') {
      if (isTalking || isLocked) cancelTalkie().catch(() => {});
      setSelected(null); setMessages([]); setScreen(chatReturn); loadConversations().catch(() => {});
      return true;
    }
    return false;
  }

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', goBack);
    return () => subscription.remove();
  }, [screen, chatReturn, requestReturn, token]);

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
    const update = () => { loadRequests().catch(() => {}); if (screen === 'friends' || screen === 'requests') refreshRelationships().catch(() => {}); };
    update();
    const timer = setInterval(update, 30000);
    return () => clearInterval(timer);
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
          if (result.length > 0 && !dockDismissedRef.current) setHomeTarget(current => current || result[0]);
        }
      } catch {}
    };
    refresh();
    const timer = setInterval(() => { if (AppState.currentState === 'active') refresh(); }, 30000);
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') refresh(); });
    return () => { active = false; clearInterval(timer); subscription.remove(); };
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
    const timer = setInterval(() => { if (AppState.currentState === 'active') loadMessages(selected.id).catch(() => {}); }, 30000);
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') loadMessages(selected.id).catch(() => {}); });
    return () => { clearInterval(timer); subscription.remove(); };
  }, [token, selected?.id, screen]);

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
  const chatSubtitle = isTalking ? 'Recording Talkie…' : receiving ? (lastHeardTime ? `Live · last heard ${lastHeardTime}` : 'Live') : 'Walkie Talkie OFF';
  const homeName = resolveName(homeTarget?.contact.phone, homeTarget?.contact.name);

  const talkButton = (target: Conversation, compact = false) => (
    <HoldToTalkButton
      compact={compact}
      disabled={talkieBusy}
      isTalking={isTalking}
      isBusy={talkieBusy}
      isCanceling={isCanceling}
      onStart={() => startTalkie(target)}
      onFinish={() => { finishTalkie().catch(() => {}); }}
      onCancel={() => { cancelTalkie().catch(() => {}); }}
      onLock={lockTalkie}
      onCancelIntent={setIsCanceling}
    />
  );

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <StatusBar barStyle="dark-content" />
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
            busy={busy}
            onChangeName={setProfileName}
            onBack={goBack}
            onSave={() => run(saveProfile)}
            onToggleReceiving={() => run(toggleReceiving)}
            onSendTestNotification={() => run(sendTestNotification)}
            onSignOut={confirmSignOut}
          />
        )}
        {screen === 'chats' && (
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
        {screen === 'friends' && (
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
            onPersonAction={person => {
              const rel = person.relationship || 'none';
              if (!person.registered) run(invite);
              else if (rel === 'friends') run(() => openChat(person.phone, 'friends'));
              else if (rel === 'incoming') showRequests('friends');
              else if (rel === 'none') run(() => sendFriendRequest(person));
            }}
          />
        )}
        {screen === 'requests' && (
          <RequestsScreen
            incoming={incoming}
            outgoing={outgoing}
            busy={busy}
            refreshing={refreshing}
            resolveName={resolveName}
            onBack={goBack}
            onRefresh={() => pullRefresh(async () => { await Promise.all([loadRequests(), refreshRelationships()]); })}
            onRespond={(id, action) => run(() => respondToRequest(id, action))}
          />
        )}
        {screen === 'chat' && selected && (
          <ChatScreen
            selected={selected}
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
            refreshing={refreshing}
            reversedMessages={reversedMessages}
            playingId={playingId}
            playProgress={playProgress}
            playbackRate={playbackRate}
            replyingTo={replyingTo}
            text={text}
            attachOpen={attachOpen}
            viewerImage={viewerImage}
            viewerVideo={viewerVideo}
            recorder={recorder}
            chatListRef={chatListRef}
            onBack={goBack}
            onToggleReceiving={() => run(toggleReceiving)}
            onRefresh={() => pullRefresh(() => loadMessages(selected.id))}
            onPlayTalkie={messageId => { handlePlayTalkie(selected.id, messageId); }}
            onCycleSpeed={cyclePlaybackRate}
            onOpenMedia={item => { run(() => handleOpenMedia(item)); }}
            onSetReplyingTo={setReplyingTo}
            onChangeText={setText}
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
