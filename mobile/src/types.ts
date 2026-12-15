import { AudioQuality, RecordingOptions, RecordingPresets } from 'expo-audio';

export const VOICE_RECORDING_PRESET: RecordingOptions = {
  ...RecordingPresets.HIGH_QUALITY,
  extension: '.m4a',
  sampleRate: 22050,
  numberOfChannels: 1,
  bitRate: 32000,
  ios: {
    ...RecordingPresets.HIGH_QUALITY.ios,
    audioQuality: AudioQuality.MEDIUM,
  },
};

export const API = (process.env.EXPO_PUBLIC_API_URL || 'http://10.0.2.2:8000').replace(/\/$/, '');
export const WS_URL = API.replace(/^http/i, 'ws') + '/ws/events/';
export const INVITE_URL = process.env.EXPO_PUBLIC_INVITE_URL || '';
export const CONTACT_NAMES_KEY = 'walkie_contact_names';
export const COUNTRIES = [
  { flag: '🇮🇳', name: 'India', code: '+91' },
  { flag: '🇺🇸', name: 'United States', code: '+1' },
  { flag: '🇬🇧', name: 'United Kingdom', code: '+44' },
  { flag: '🇦🇪', name: 'United Arab Emirates', code: '+971' },
];

export type Relationship = 'none' | 'incoming' | 'outgoing' | 'friends';
export type Person = { id?: string; name: string; phone: string; registered: boolean; relationship?: Relationship };
export type Contact = { id: string; phone: string; name?: string };
export type Conversation = {
  id: string;
  contact: Contact;
  unread_count?: number;
  last_message?: { type: string; text_body: string; sent_at: string; sender_id: string } | null;
};
export type MessageStatus = 'sending' | 'sent' | 'delivered' | 'read';
export type ReplySummary = { id: string; sender_id: string; type: string; text_body: string };
export type ReactionSummary = { emoji: string; count: number; me: boolean };
export type Message = {
  id: string;
  sender_id: string;
  text_body: string;
  media_url?: string | null;
  reply_to?: ReplySummary | null;
  reactions?: ReactionSummary[];
  sent_at: string;
  type: string;
  duration_ms: number | null;
  transcript?: string;
  transcript_status?: 'none' | 'pending' | 'completed' | 'no_speech' | 'failed';
  status?: string;
  delivered_at?: string | null;
  received_at?: string | null;
  read_at?: string | null;
  played_at?: string | null;
  heard_at?: string | null;
  auto_played_at?: string | null;
  is_delivered?: boolean;
  is_read?: boolean;
  optimistic?: boolean;
};
export type Screen = 'welcome' | 'phone' | 'otp' | 'profile' | 'quiet' | 'chats' | 'friends' | 'requests' | 'chat';
export type FriendRequest = { id: string; sender?: Contact; recipient?: Contact };
