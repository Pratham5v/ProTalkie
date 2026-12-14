import { Message, MessageStatus, ReplySummary } from './types';

export function getMessageStatus(msg: Message): MessageStatus {
  if (msg.optimistic) return 'sending';
  const s = (msg.status || '').toLowerCase();
  if (msg.read_at || msg.played_at || msg.heard_at || msg.auto_played_at || msg.is_read || s === 'read' || s === 'played' || s === 'heard') return 'read';
  if (msg.delivered_at || msg.received_at || msg.is_delivered || s === 'delivered' || s === 'received') return 'delivered';
  return 'sent';
}

export function formatChatTime(iso?: string | null) {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
}

export function formatDatePill(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return 'Today';
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return date.toLocaleDateString([], { day: 'numeric', month: 'short' });
}

export function formatDuration(ms: number | null) {
  const totalSec = Math.max(1, Math.round((ms || 0) / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

export function getInitials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

export function buildWaveform(seed: string, count = 26) {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const bars: number[] = [];
  for (let i = 0; i < count; i++) {
    hash ^= i + 1;
    hash = Math.imul(hash, 16777619);
    const norm = ((hash >>> 0) % 100) / 100;
    const envelope = Math.sin(((i + 0.5) / count) * Math.PI);
    bars.push(Math.round(5 + (norm * 0.65 + envelope * 0.35) * 20));
  }
  return bars;
}

export function normalizePhone(raw: string, code: string) {
  const clean = raw.replace(/[^0-9+]/g, '');
  if (clean.startsWith('+')) return clean;
  if (clean.startsWith('00')) return '+' + clean.slice(2);
  return code + clean.replace(/^0+/, '');
}

export function isAudioFileName(name?: string) {
  return /\.(mp3|m4a|wav|aac|ogg|flac|opus)$/i.test(name || '');
}

export function replyPreviewLabel(reply: ReplySummary | Message) {
  if (reply.type === 'voice') return 'Talkie';
  if (reply.type === 'ping') return 'Ping';
  if (reply.type === 'image') return reply.text_body ? `Photo: ${reply.text_body}` : 'Photo';
  if (reply.type === 'video') return reply.text_body ? `Video: ${reply.text_body}` : 'Video';
  if (reply.type === 'document') return reply.text_body || 'File';
  return reply.text_body || '';
}
