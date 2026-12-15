import React, { useMemo, useRef, useState } from 'react';
import { StyleSheet, Animated, Image, Modal, PanResponder, Pressable, Text, Vibration, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { VideoView, useVideoPlayer } from 'expo-video';
import { Message } from '../types';
import {
  buildWaveform,
  formatChatTime,
  formatDatePill,
  formatDuration,
  getMessageStatus,
  isAudioFileName,
  replyPreviewLabel,
} from '../utils';
import { styles } from '../styles';

function VideoThumbPreview({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri, instance => {
    instance.muted = true;
  });
  return <VideoView player={player} style={styles.videoThumb} contentFit="cover" nativeControls={false} />;
}

export function VideoModalPlayer({ uri, onClose }: { uri: string; onClose: () => void }) {
  const player = useVideoPlayer(uri, instance => {
    instance.play();
  });
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.viewerBackdrop}>
        <Pressable accessibilityLabel="Close video" onPress={onClose} style={styles.viewerCloseBtn}>
          <Ionicons name="close" size={24} color="#fff" />
        </Pressable>
        <VideoView player={player} style={styles.viewerVideo} contentFit="contain" nativeControls />
      </View>
    </Modal>
  );
}

function TalkieTranscript({ transcript, status, relayEnabled }: {
  transcript?: string;
  status?: Message['transcript_status'];
  relayEnabled: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const text = transcript?.trim();
  if (!status || status === 'none') return null;

  const available = status === 'completed' && !!text;
  const muted = relayEnabled ? '#b4b5af' : '#54656f';
  const accent = relayEnabled ? '#ffda39' : '#176354';
  const label = status === 'pending' ? 'Transcribing…'
    : status === 'no_speech' ? 'No speech detected'
      : 'Transcript unavailable';

  return (
    <View style={[transcriptStyles.section, { borderTopColor: relayEnabled ? '#4f514b' : '#c5d4cc' }]}>
      {available ? (
        <>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded }}
            onPress={() => setExpanded(value => !value)}
            style={transcriptStyles.control}
          >
            <Ionicons name="document-text-outline" size={15} color={accent} />
            <Text style={[transcriptStyles.action, { color: accent }]}>{expanded ? 'Hide transcript' : 'Show transcript'}</Text>
            <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={14} color={accent} />
          </Pressable>
          {expanded && <Text selectable style={[transcriptStyles.body, { color: relayEnabled ? '#faf9f5' : '#111b21' }]}>{text}</Text>}
        </>
      ) : (
        <Text accessibilityLiveRegion="polite" style={[transcriptStyles.status, { color: muted }]}>{label}</Text>
      )}
    </View>
  );
}

const transcriptStyles = StyleSheet.create({
  section: { borderTopWidth: StyleSheet.hairlineWidth, marginTop: 3 },
  control: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 7, paddingVertical: 5 },
  action: { flex: 1, fontSize: 13, fontWeight: '600' },
  body: { fontSize: 14, lineHeight: 21, paddingBottom: 7 },
  status: { fontSize: 12, paddingVertical: 7 },
});

type MessageBubbleProps = {
  relayEnabled?: boolean;
  item: Message;
  isMine: boolean;
  myId?: string;
  contactLabel: string;
  showDatePill: boolean;
  showUnreadDivider?: boolean;
  isPlayingThis: boolean;
  playProgress: number;
  playbackRate: 1 | 1.5 | 2;
  disablePlay: boolean;
  onPlayTalkie: (messageId: string) => void;
  onCycleSpeed: () => void;
  onOpenMedia: (item: Message) => void;
  onReply: (item: Message) => void;
  onOpenReactions: (item: Message) => void;
  onReact: (messageId: string, emoji: string) => void;
  onJumpToReply: (messageId: string) => void;
};

export const MessageBubble = React.memo(function MessageBubble({
  relayEnabled = false,
  item,
  isMine,
  myId,
  contactLabel,
  showDatePill,
  showUnreadDivider = false,
  isPlayingThis,
  playProgress,
  playbackRate,
  disablePlay,
  onPlayTalkie,
  onCycleSpeed,
  onOpenMedia,
  onReply,
  onOpenReactions,
  onReact,
  onJumpToReply,
}: MessageBubbleProps) {
  const status = isMine ? getMessageStatus(item) : null;
  const timeLabel = formatChatTime(item.sent_at);
  const heardLabel = formatChatTime(item.heard_at || item.played_at || item.auto_played_at);
  const bars = useMemo(() => (item.type === 'voice' ? buildWaveform(item.id) : []), [item.id, item.type]);
  const activeBars = isPlayingThis ? Math.max(1, Math.round(playProgress * bars.length)) : 0;

  const translateX = useRef(new Animated.Value(0)).current;
  const swipedRef = useRef(false);
  const itemRef = useRef(item);
  const onReplyRef = useRef(onReply);
  itemRef.current = item;
  onReplyRef.current = onReply;

  const panResponder = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_, gesture) =>
      gesture.dx > 12 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.6,
    onPanResponderMove: (_, gesture) => {
      if (gesture.dx <= 0) {
        translateX.setValue(0);
        return;
      }
      const clamped = Math.min(gesture.dx, 72);
      translateX.setValue(clamped);
      if (clamped >= 48 && !swipedRef.current) {
        swipedRef.current = true;
        Vibration.vibrate(10);
      }
    },
    onPanResponderRelease: (_, gesture) => {
      const triggered = swipedRef.current || gesture.dx >= 48;
      swipedRef.current = false;
      Animated.spring(translateX, { toValue: 0, useNativeDriver: true, friction: 7, tension: 80 }).start();
      if (triggered) onReplyRef.current(itemRef.current);
    },
    onPanResponderTerminate: () => {
      swipedRef.current = false;
      Animated.spring(translateX, { toValue: 0, useNativeDriver: true, friction: 7, tension: 80 }).start();
    },
  }), [translateX]);

  const replyIconOpacity = useMemo(() => translateX.interpolate({
    inputRange: [0, 20, 48],
    outputRange: [0, 0.4, 1],
    extrapolate: 'clamp',
  }), [translateX]);

  return (
    <View>
      {showDatePill && (
        <View style={styles.datePillWrap}>
          <View style={[styles.datePill, relayEnabled && { backgroundColor: '#20211e', borderColor: '#32332f', borderWidth: 1 }]}>
            <Text style={[styles.datePillText, relayEnabled && { color: '#9a9c95' }]}>{formatDatePill(item.sent_at)}</Text>
          </View>
        </View>
      )}
      {showUnreadDivider && (
        <View style={styles.unreadDividerWrap}>
          <View style={[styles.unreadDividerLine, relayEnabled && { backgroundColor: '#32332f' }]} />
          <View style={[styles.unreadDividerPill, relayEnabled && { backgroundColor: '#ffda39' }]}>
            <Text style={[styles.unreadDividerText, relayEnabled && { color: '#191a19' }]}>Unread messages</Text>
          </View>
          <View style={[styles.unreadDividerLine, relayEnabled && { backgroundColor: '#32332f' }]} />
        </View>
      )}
      <View style={styles.swipeRow} {...panResponder.panHandlers}>
        <Animated.View pointerEvents="none" style={[styles.swipeReplyHint, { opacity: replyIconOpacity }]}>
          <Ionicons name="arrow-undo" size={16} color={relayEnabled ? '#ffda39' : '#c81414'} />
        </Animated.View>
        <Animated.View style={{ transform: [{ translateX }] }}>
          <Pressable
            onLongPress={() => { Vibration.vibrate(10); onOpenReactions(item); }}
            delayLongPress={260}
            style={[
              styles.bubble,
              isMine ? styles.mine : styles.theirs,
              relayEnabled && (isMine
                ? { backgroundColor: '#2b2716', borderColor: '#4c431e', borderWidth: 1 }
                : { backgroundColor: '#20211e', borderColor: '#32332f', borderWidth: 1 }),
              item.type === 'voice' && styles.voiceBubbleCard,
            ]}
          >
            {item.reply_to && (
              <Pressable
                onPress={() => onJumpToReply(item.reply_to!.id)}
                style={[
                  styles.quotedBox,
                  isMine ? styles.quotedBoxMine : styles.quotedBoxTheirs,
                  relayEnabled && (isMine
                    ? { backgroundColor: '#211e11', borderLeftColor: '#ffda39' }
                    : { backgroundColor: '#2a2b27', borderLeftColor: '#9a9c95' }),
                ]}
              >
                <Text numberOfLines={1} style={[styles.quotedSender, relayEnabled && { color: '#ffda39' }]}>
                  {item.reply_to.sender_id === myId ? 'You' : contactLabel}
                </Text>
                <Text numberOfLines={1} style={[styles.quotedText, relayEnabled && { color: '#b4b5af' }]}>
                  {replyPreviewLabel(item.reply_to)}
                </Text>
              </Pressable>
            )}
            {item.type === 'voice' ? (
              <View style={styles.voiceWrap}>
                <View style={styles.voiceTopRow}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={isPlayingThis ? 'Playing Talkie' : 'Play Talkie'}
                    disabled={disablePlay}
                    onPress={() => onPlayTalkie(item.id)}
                    style={[
                      styles.voicePlayBtn,
                      isMine ? styles.voicePlayMine : styles.voicePlayTheirs,
                      relayEnabled && (isMine ? { backgroundColor: '#ffda39' } : { backgroundColor: '#2a2b27' }),
                    ]}
                  >
                    <Ionicons name={isPlayingThis ? 'volume-high' : 'play'} size={17} color={relayEnabled && isMine ? '#191a19' : '#fff'} style={!isPlayingThis ? { marginLeft: 2 } : undefined} />
                  </Pressable>
                  <View style={styles.waveformRow}>
                    {bars.map((height, barIdx) => {
                      const filled = isMine ? (isPlayingThis ? barIdx < activeBars : true) : barIdx < activeBars;
                      return (
                        <View
                          key={barIdx}
                          style={[
                            styles.waveBar,
                            { height },
                            relayEnabled
                              ? (isMine
                                  ? { backgroundColor: filled ? '#ffda39' : '#63592d' }
                                  : { backgroundColor: filled ? '#faf9f5' : '#4f514b' })
                              : (isMine
                                  ? (filled ? styles.waveBarMineActive : styles.waveBarMineIdle)
                                  : (filled ? styles.waveBarTheirsActive : styles.waveBarTheirsIdle)),
                          ]}
                        />
                      );
                    })}
                  </View>
                  <Text style={[styles.voiceDurLabel, isMine && styles.voiceDurLabelMine, relayEnabled && { color: '#b4b5af' }]}>
                    {formatDuration(item.duration_ms)}
                  </Text>
                </View>
                <View style={styles.voiceFooterRow}>
                  <Text style={[styles.metaTime, isMine && styles.metaTimeMine, relayEnabled && { color: '#9a9c95' }]}>
                    {timeLabel}{isMine && heardLabel ? ` · Heard ${heardLabel}` : ''}
                  </Text>
                  {isMine ? (
                    <View style={styles.tickWrap}>
                      <Ionicons
                        name={status === 'sending' ? 'time-outline' : status === 'sent' ? 'checkmark' : 'checkmark-done'}
                        size={15}
                        color={status === 'read' ? '#38bdf8' : (relayEnabled ? '#9a9c95' : '#7b6c6a')}
                      />
                    </View>
                  ) : (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Playback speed ${playbackRate}x`}
                      onPress={onCycleSpeed}
                      style={[styles.speedPill, relayEnabled && { backgroundColor: '#2a2b27' }]}
                    >
                      <Text style={[styles.speedPillText, relayEnabled && { color: '#faf9f5' }]}>{playbackRate}×</Text>
                    </Pressable>
                  )}
                </View>
                <TalkieTranscript
                  transcript={item.transcript}
                  status={item.transcript_status}
                  relayEnabled={relayEnabled}
                />
              </View>
            ) : item.type === 'image' ? (
              <View>
                <Pressable onPress={() => onOpenMedia(item)} onLongPress={() => { Vibration.vibrate(10); onOpenReactions(item); }} delayLongPress={260} style={styles.mediaImageWrap}>
                  {item.media_url ? (
                    <Image source={{ uri: item.media_url }} style={styles.mediaImage} resizeMode="cover" />
                  ) : (
                    <View style={styles.mediaPlaceholder}>
                      <Ionicons name="image-outline" size={28} color="#999" />
                    </View>
                  )}
                </Pressable>
                {!!item.text_body && <Text style={[styles.messageText, styles.mediaCaption, relayEnabled && { color: '#faf9f5' }]}>{item.text_body}</Text>}
                <View style={styles.textMetaRow}>
                  <Text style={[styles.metaTime, isMine && styles.metaTimeMine, relayEnabled && { color: '#9a9c95' }]}>{timeLabel}</Text>
                  {isMine && (
                    <Ionicons
                      name={status === 'sending' ? 'time-outline' : status === 'sent' ? 'checkmark' : 'checkmark-done'}
                      size={15}
                      color={status === 'read' ? '#38bdf8' : (relayEnabled ? '#9a9c95' : '#7b6c6a')}
                      style={styles.tickIcon}
                    />
                  )}
                </View>
              </View>
            ) : item.type === 'video' ? (
              <View>
                <Pressable onPress={() => onOpenMedia(item)} onLongPress={() => { Vibration.vibrate(10); onOpenReactions(item); }} delayLongPress={260} style={styles.videoCard}>
                  {item.media_url ? <VideoThumbPreview uri={item.media_url} /> : null}
                  <View style={styles.videoOverlay}>
                    <View style={styles.videoPlayCircle}>
                      <Ionicons name="play" size={22} color="#fff" style={{ marginLeft: 2 }} />
                    </View>
                    <View style={styles.videoMeta}>
                      <Text style={styles.videoLabel}>Video</Text>
                      {item.duration_ms ? <Text style={styles.videoDur}>{formatDuration(item.duration_ms)}</Text> : null}
                    </View>
                  </View>
                </Pressable>
                {!!item.text_body && <Text style={[styles.messageText, styles.mediaCaption, relayEnabled && { color: '#faf9f5' }]}>{item.text_body}</Text>}
                <View style={styles.textMetaRow}>
                  <Text style={[styles.metaTime, isMine && styles.metaTimeMine, relayEnabled && { color: '#9a9c95' }]}>{timeLabel}</Text>
                  {isMine && (
                    <Ionicons
                      name={status === 'sending' ? 'time-outline' : status === 'sent' ? 'checkmark' : 'checkmark-done'}
                      size={15}
                      color={status === 'read' ? '#38bdf8' : (relayEnabled ? '#9a9c95' : '#7b6c6a')}
                      style={styles.tickIcon}
                    />
                  )}
                </View>
              </View>
            ) : item.type === 'document' ? (
              <View>
                <Pressable onPress={() => onOpenMedia(item)} onLongPress={() => { Vibration.vibrate(10); onOpenReactions(item); }} delayLongPress={260} style={[styles.docCard, isMine && styles.docCardMine, relayEnabled && { backgroundColor: isMine ? '#211e11' : '#2a2b27' }]}>
                  <View style={[styles.docIconWrap, isMine && styles.docIconWrapMine, relayEnabled && { backgroundColor: '#141513' }]}>
                    <Ionicons
                      name={isAudioFileName(item.text_body) ? 'musical-notes' : 'document-text'}
                      size={20}
                      color={relayEnabled ? '#ffda39' : (isMine ? '#c81414' : '#141414')}
                    />
                  </View>
                  <View style={styles.docInfo}>
                    <Text numberOfLines={1} style={[styles.docTitle, relayEnabled && { color: '#faf9f5' }]}>{item.text_body || 'Attachment'}</Text>
                    <Text style={[styles.docSub, relayEnabled && { color: '#9a9c95' }]}>{isAudioFileName(item.text_body) ? 'Tap to play audio' : 'Tap to open file'}</Text>
                  </View>
                </Pressable>
                <View style={styles.textMetaRow}>
                  <Text style={[styles.metaTime, isMine && styles.metaTimeMine, relayEnabled && { color: '#9a9c95' }]}>{timeLabel}</Text>
                  {isMine && (
                    <Ionicons
                      name={status === 'sending' ? 'time-outline' : status === 'sent' ? 'checkmark' : 'checkmark-done'}
                      size={15}
                      color={status === 'read' ? '#38bdf8' : (relayEnabled ? '#9a9c95' : '#7b6c6a')}
                      style={styles.tickIcon}
                    />
                  )}
                </View>
              </View>
            ) : item.type === 'ping' ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 2 }}>
                <View
                  style={{
                    width: 34,
                    height: 34,
                    borderRadius: 17,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: relayEnabled ? (isMine ? '#3a341c' : '#2a2b27') : (isMine ? '#f3dcd9' : '#fde8e8'),
                  }}
                >
                  <Ionicons
                    name="flash"
                    size={17}
                    color={relayEnabled ? '#ffda39' : '#c81414'}
                  />
                </View>
                <View style={{ flexShrink: 1 }}>
                  <Text style={[styles.messageText, { fontWeight: '700' }, relayEnabled && { color: '#faf9f5' }]}>
                    {isMine ? `You pinged ${contactLabel}` : `${contactLabel} pinged you`}
                  </Text>
                  <Text style={[styles.metaTime, { marginTop: 2 }, relayEnabled && { color: '#9a9c95' }]}>
                    {isMine ? `Waiting for reply · ${timeLabel}` : `Reply or send a Talkie · ${timeLabel}`}
                  </Text>
                </View>
                {isMine && (
                  <Ionicons
                    name={status === 'sending' ? 'time-outline' : status === 'sent' ? 'checkmark' : 'checkmark-done'}
                    size={15}
                    color={status === 'read' ? '#38bdf8' : (relayEnabled ? '#9a9c95' : '#7b6c6a')}
                    style={styles.tickIcon}
                  />
                )}
              </View>
            ) : (
              <View>
                <Text style={[styles.messageText, relayEnabled && { color: '#faf9f5' }]}>{item.text_body}</Text>
                <View style={styles.textMetaRow}>
                  <Text style={[styles.metaTime, isMine && styles.metaTimeMine, relayEnabled && { color: '#9a9c95' }]}>{timeLabel}</Text>
                  {isMine && (
                    <Ionicons
                      name={status === 'sending' ? 'time-outline' : status === 'sent' ? 'checkmark' : 'checkmark-done'}
                      size={15}
                      color={status === 'read' ? '#38bdf8' : (relayEnabled ? '#9a9c95' : '#7b6c6a')}
                      style={styles.tickIcon}
                    />
                  )}
                </View>
              </View>
            )}
          </Pressable>
          {item.reactions && item.reactions.length > 0 && (
            <View style={[styles.reactionsRow, isMine ? styles.reactionsRowMine : styles.reactionsRowTheirs]}>
              {item.reactions.map(r => (
                <Pressable
                  key={r.emoji}
                  onPress={() => onReact(item.id, r.emoji)}
                  style={[
                    styles.reactionPill,
                    r.me && styles.reactionPillMine,
                    relayEnabled && { backgroundColor: '#20211e', borderColor: '#32332f' },
                    relayEnabled && r.me && { backgroundColor: '#2b2716', borderColor: '#ffda39' },
                  ]}
                >
                  <Text style={styles.reactionEmoji}>{r.emoji}</Text>
                  {r.count > 1 && <Text style={[styles.reactionCount, r.me && styles.reactionCountMine, relayEnabled && { color: '#faf9f5' }, relayEnabled && r.me && { color: '#ffda39' }]}>{r.count}</Text>}
                </Pressable>
              ))}
            </View>
          )}
        </Animated.View>
      </View>
    </View>
  );
});
