import * as SecureStore from 'expo-secure-store';
import { Conversation, Message } from './types';

const CONVOS_CACHE_KEY = 'walkie_cache_convos';
const MSGS_CACHE_PREFIX = 'walkie_cache_msgs_';
const MAX_STORE_BYTES = 1800;

async function writeBounded(key: string, items: unknown[]) {
  let slice = items;
  while (slice.length > 0) {
    const raw = JSON.stringify(slice);
    if (raw.length <= MAX_STORE_BYTES) {
      await SecureStore.setItemAsync(key, raw);
      return;
    }
    slice = slice.slice(0, Math.max(1, Math.floor(slice.length * 0.7)));
    if (slice.length === 1 && JSON.stringify(slice).length > MAX_STORE_BYTES) return;
  }
  await SecureStore.deleteItemAsync(key).catch(() => {});
}

export async function loadCachedConversations(): Promise<Conversation[]> {
  try {
    const raw = await SecureStore.getItemAsync(CONVOS_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function saveCachedConversations(list: Conversation[]): Promise<void> {
  try {
    const compact = list.slice(0, 15).map(c => ({
      id: c.id,
      contact: c.contact,
      unread_count: c.unread_count || 0,
      last_message: c.last_message
        ? { ...c.last_message, text_body: (c.last_message.text_body || '').slice(0, 60) }
        : null,
    }));
    await writeBounded(CONVOS_CACHE_KEY, compact);
  } catch {}
}

export async function clearCachedConversations(): Promise<void> {
  await SecureStore.deleteItemAsync(CONVOS_CACHE_KEY).catch(() => {});
}

export async function loadCachedMessages(conversationId: string): Promise<Message[]> {
  try {
    const raw = await SecureStore.getItemAsync(MSGS_CACHE_PREFIX + conversationId);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function saveCachedMessages(conversationId: string, list: Message[]): Promise<void> {
  try {
    const recent = list.filter(m => !m.optimistic).slice(-15).map(m => ({
      id: m.id,
      sender_id: m.sender_id,
      type: m.type,
      text_body: (m.text_body || '').slice(0, 120),
      duration_ms: m.duration_ms,
      sent_at: m.sent_at,
      received_at: m.received_at ?? null,
      read_at: m.read_at ?? null,
      auto_played_at: m.auto_played_at ?? null,
      reactions: m.reactions,
    }));
    // Keep newest messages if trimming is required
    let slice = recent;
    while (slice.length > 0) {
      const raw = JSON.stringify(slice);
      if (raw.length <= MAX_STORE_BYTES) {
        await SecureStore.setItemAsync(MSGS_CACHE_PREFIX + conversationId, raw);
        return;
      }
      slice = slice.slice(Math.max(1, Math.floor(slice.length * 0.3)));
      if (slice.length === 1 && JSON.stringify(slice).length > MAX_STORE_BYTES) return;
    }
  } catch {}
}
