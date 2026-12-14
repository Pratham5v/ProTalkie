import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Conversation, Person } from '../types';
import { getInitials } from '../utils';
import { styles } from '../styles';

export function PersonRow({
  person,
  from = 'friends',
  isLast = false,
  convo,
  isTalkTarget = false,
  myId,
  receiving,
  busy,
  onPress,
}: {
  person: Person;
  from?: 'chats' | 'friends';
  isLast?: boolean;
  convo?: Conversation;
  isTalkTarget?: boolean;
  myId?: string;
  receiving: boolean;
  busy: boolean;
  onPress?: () => void;
}) {
  const relationship = person.relationship || 'none';
  const label = !person.registered
    ? 'Invite'
    : relationship === 'outgoing'
      ? 'Pending'
      : relationship === 'incoming'
        ? 'Respond'
        : relationship === 'none' && from !== 'chats'
          ? 'Add'
          : '';
  const last = convo?.last_message;
  const preview = last
    ? (last.sender_id === myId ? 'You: ' : '') +
      (last.type === 'voice'
        ? 'Talkie'
        : last.type === 'ping'
          ? (last.sender_id === myId ? 'Pinged' : 'Pinged you')
          : last.type === 'text'
            ? last.text_body
            : last.type === 'image'
              ? 'Photo'
              : last.type === 'video'
                ? 'Video'
                : 'File')
    : 'Tap to talk · Double-tap to chat';
  const unreadCount = from === 'chats' ? (convo?.unread_count || 0) : 0;
  const when = last ? new Date(last.sent_at) : null;
  const time =
    when && !Number.isNaN(when.getTime())
      ? when.toDateString() === new Date().toDateString()
        ? when.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
        : when.toLocaleDateString([], { day: 'numeric', month: 'short' })
      : '';

  return (
    <Pressable
      style={({ pressed }) => [
        styles.person,
        !isLast && styles.personDivider,
        isTalkTarget && styles.personSelected,
        pressed && onPress && styles.pressed,
      ]}
      disabled={!onPress || busy}
      onPress={onPress}
    >
      <View style={styles.avatarWrap}>
        <View style={[styles.avatar, from === 'chats' && styles.avatarSquircle]}>
          <Text style={[styles.avatarText, from === 'chats' && styles.avatarTextLarge]}>{getInitials(person.name)}</Text>
        </View>
        {from === 'chats' && receiving && <View style={styles.avatarLiveDot} />}
      </View>
      <View style={styles.personInfo}>
        <View style={styles.personTopRow}>
          <Text style={styles.personName} numberOfLines={1}>{person.name}</Text>
          {from === 'chats' && !!time && <Text style={styles.chatTime}>{time}</Text>}
        </View>
        <View style={styles.personSubRow}>
          {from === 'chats' && last?.type === 'voice' && <Ionicons name="pulse" size={13} color="#d90909" style={{ marginRight: 5 }} />}
          {from === 'chats' && last?.type === 'image' && <Ionicons name="image-outline" size={12} color="#7a746c" style={{ marginRight: 4 }} />}
          {from === 'chats' && last?.type === 'video' && <Ionicons name="videocam-outline" size={12} color="#7a746c" style={{ marginRight: 4 }} />}
          {from === 'chats' && last?.type === 'document' && <Ionicons name="document-text-outline" size={12} color="#7a746c" style={{ marginRight: 4 }} />}
          <Text numberOfLines={1} style={[styles.mutedSmall, styles.flex, from === 'chats' && last?.type === 'voice' && styles.talkiePreviewText]}>
            {from === 'chats' ? preview : person.phone}
          </Text>
          {unreadCount > 0 && (
            <View style={styles.unreadBadge}>
              <Text style={styles.unreadBadgeText}>{unreadCount > 99 ? '99+' : unreadCount}</Text>
            </View>
          )}
        </View>
      </View>
      {from !== 'chats' &&
        (label ? (
          <View style={relationship === 'outgoing' ? styles.pendingPill : styles.actionPill}>
            <Text style={relationship === 'outgoing' ? styles.pendingText : styles.inviteText}>{label}</Text>
          </View>
        ) : (
          <Ionicons name="chevron-forward" size={18} color="#b5afa6" />
        ))}
    </Pressable>
  );
}
