import React, { useState } from 'react';
import { ActivityIndicator, FlatList, Image, Modal, Pressable, RefreshControl, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AudioRecorder, RecordingBanner } from '../components/HoldToTalkButton';
import { MessageBubble, VideoModalPlayer } from '../components/MessageBubble';
import { TranscriptSearch } from '../components/TranscriptSearch';
import type { TranscriptSearchPage } from '../components/TranscriptSearch';
import { Conversation, Message } from '../types';
import { getInitials, replyPreviewLabel } from '../utils';
import { styles } from '../styles';
import { relay, RelayIcon } from './RelayScreens';

const QUICK_EMOJIS = ['❤️', '😂', '😮', '😢', '🙏', '👍'];

export function ChatScreen({
  selected,
  onSearchTranscripts,
  onOpenRadio,
  myId,
  titleName,
  firstName,
  chatSubtitle,
  receiving,
  isTalking,
  isLocked,
  isCanceling,
  talkieBusy,
  mediaBusy,
  uploadProgress,
  loadingOlder,
  firstUnreadId,
  refreshing,
  reversedMessages,
  playingId,
  playProgress,
  playbackRate,
  replyingTo,
  reactionTarget,
  text,
  attachOpen,
  viewerImage,
  viewerVideo,
  recorder,
  chatListRef,
  onBack,
  onToggleReceiving,
  onRefresh,
  onLoadOlder,
  onPlayTalkie,
  onCycleSpeed,
  onOpenMedia,
  onSetReplyingTo,
  onOpenReactions,
  onCloseReactions,
  onReact,
  onChangeText,
  onSendText,
  onCancelTalkie,
  onFinishTalkie,
  onSetAttachOpen,
  onPickFromLibrary,
  onTakeWithCamera,
  onPickDocument,
  onCloseViewerImage,
  onCloseViewerVideo,
  renderTalkButton,
  onPing,
  pingBusy = false,
}: {
  selected: Conversation;
  onSearchTranscripts: (conversationId: string, query: string, before?: string) => Promise<TranscriptSearchPage>;
  onOpenRadio?: () => void;
  onPing?: () => void;
  pingBusy?: boolean;
  myId?: string;
  titleName: string;
  firstName: string;
  chatSubtitle: string;
  receiving: boolean;
  isTalking: boolean;
  isLocked: boolean;
  isCanceling: boolean;
  talkieBusy: boolean;
  mediaBusy: boolean;
  uploadProgress: number | null;
  loadingOlder: boolean;
  firstUnreadId: string | null;
  refreshing: boolean;
  reversedMessages: Message[];
  playingId: string | null;
  playProgress: number;
  playbackRate: 1 | 1.5 | 2;
  replyingTo: Message | null;
  reactionTarget: Message | null;
  text: string;
  attachOpen: boolean;
  viewerImage: string | null;
  viewerVideo: string | null;
  recorder: AudioRecorder;
  chatListRef: React.RefObject<FlatList<Message> | null>;
  onBack: () => void;
  onToggleReceiving: () => void;
  onRefresh: () => void;
  onLoadOlder: () => void;
  onPlayTalkie: (messageId: string) => void;
  onCycleSpeed: () => void;
  onOpenMedia: (item: Message) => void;
  onSetReplyingTo: (msg: Message | null) => void;
  onOpenReactions: (msg: Message) => void;
  onCloseReactions: () => void;
  onReact: (messageId: string, emoji: string) => void;
  onChangeText: (value: string) => void;
  onSendText: () => void;
  onCancelTalkie: () => void;
  onFinishTalkie: () => void;
  onSetAttachOpen: (open: boolean) => void;
  onPickFromLibrary: () => void;
  onTakeWithCamera: () => void;
  onPickDocument: () => void;
  onCloseViewerImage: () => void;
  onCloseViewerVideo: () => void;
  renderTalkButton: (target: Conversation) => React.ReactNode;
}) {
  const [searchOpen, setSearchOpen] = useState(false);
  return (
    <>
      <View style={[styles.chatHeader, onOpenRadio && { backgroundColor: relay.radio, borderBottomColor: '#2e2f2b' }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Go back" onPress={onBack} hitSlop={12} style={styles.chatBackBtn}>
          <Ionicons name="chevron-back" size={24} color={onOpenRadio ? relay.paper : '#1a1a1a'} />
        </Pressable>
        <View style={[styles.chatAvatarRing, receiving && styles.chatAvatarRingLive, onOpenRadio && { borderColor: receiving ? relay.yellow : '#32332f' }]}>
          <View style={[styles.chatAvatar, onOpenRadio && { backgroundColor: relay.surface2 }]}>
            <Text style={[styles.chatAvatarText, onOpenRadio && { color: relay.yellow }]}>{getInitials(titleName)}</Text>
          </View>
        </View>
        <View style={styles.chatHeaderMeta}>
          <Text numberOfLines={1} style={[styles.chatHeaderName, onOpenRadio && { color: relay.paper }]}>{titleName}</Text>
          <Text numberOfLines={1} style={[styles.chatHeaderStatus, !receiving && !isTalking && styles.chatHeaderStatusOff, isTalking && styles.chatHeaderStatusRecording, onOpenRadio && !isTalking && { color: receiving ? relay.yellow : relay.muted }, onOpenRadio && isTalking && { color: '#f87171' }]}>
            {chatSubtitle}
          </Text>
        </View>
        <View style={styles.chatHeaderActions}>
          <Pressable accessibilityRole="button" accessibilityLabel="Search transcripts in this chat"
            disabled={isTalking || isLocked || talkieBusy} onPress={() => setSearchOpen(true)} style={styles.chatHeaderIconBtn}>
            <Ionicons name="search-outline" size={21} color={onOpenRadio ? relay.paper : '#1e1e1e'} />
          </Pressable>
          {onPing && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Ping ${firstName}`}
              disabled={pingBusy}
              onPress={onPing}
              hitSlop={8}
              style={({ pressed }) => [styles.chatHeaderIconBtn, (pressed || pingBusy) && styles.pressed]}
            >
              <Ionicons name="flash-outline" size={20} color={onOpenRadio ? relay.yellow : '#c81414'} />
            </Pressable>
          )}
          {onOpenRadio && <RelayIcon name="radio-outline" label="Open radio" onPress={onOpenRadio} accent />}
          <Pressable accessibilityRole="button" accessibilityLabel="Toggle Walkie Talkie receiving" onPress={onToggleReceiving} hitSlop={8} style={styles.chatHeaderIconBtn}>
            <Ionicons name={receiving ? 'notifications-outline' : 'notifications-off-outline'} size={21} color={receiving ? (onOpenRadio ? relay.paper : '#1e1e1e') : (onOpenRadio ? relay.muted : '#999')} />
          </Pressable>
        </View>
      </View>

      {searchOpen && (
        <TranscriptSearch
          conversationId={selected.id} titleName={titleName} myId={myId} relayEnabled={!!onOpenRadio}
          playingId={playingId} playProgress={playProgress} playbackBlocked={talkieBusy || isTalking}
          onSearch={onSearchTranscripts} onClose={() => setSearchOpen(false)} onPlay={onPlayTalkie}
        />
      )}

      <FlatList
        ref={chatListRef}
        style={[styles.chatListBg, onOpenRadio && { backgroundColor: relay.radio }]}
        contentContainerStyle={styles.messageList}
        inverted={reversedMessages.length > 0}
        data={reversedMessages}
        keyExtractor={item => item.id}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={onOpenRadio ? relay.yellow : '#00a884'} colors={[onOpenRadio ? relay.yellow : '#00a884']} />}
        onEndReached={onLoadOlder}
        onEndReachedThreshold={0.3}
        ListFooterComponent={
          loadingOlder ? (
            <View style={styles.olderLoader}>
              <ActivityIndicator size="small" color={onOpenRadio ? relay.yellow : '#00a884'} />
            </View>
          ) : undefined
        }
        ListEmptyComponent={
          <View style={styles.chatEmptyState}>
            <View style={[styles.chatEmptyPill, onOpenRadio && { backgroundColor: relay.soft, borderColor: relay.line, borderWidth: 1 }]}>
              <Text style={[styles.chatEmptyPillText, onOpenRadio && { color: relay.muted }]}>No messages yet · Hold the Talkie button or send a text</Text>
            </View>
          </View>
        }
        renderItem={({ item, index }) => {
          const isMine = item.sender_id === myId;
          const prev = index + 1 < reversedMessages.length ? reversedMessages[index + 1] : null;
          const showDatePill = !prev || new Date(item.sent_at).toDateString() !== new Date(prev.sent_at).toDateString();
          const isPlayingThis = playingId === item.id;
          return (
            <MessageBubble
              item={item}
              relayEnabled={!!onOpenRadio}
              isMine={isMine}
              myId={myId}
              contactLabel={firstName}
              showDatePill={showDatePill}
              showUnreadDivider={item.id === firstUnreadId}
              isPlayingThis={isPlayingThis}
              playProgress={isPlayingThis ? playProgress : 0}
              playbackRate={playbackRate}
              disablePlay={talkieBusy || (playingId !== null && playingId !== item.id)}
              onPlayTalkie={onPlayTalkie}
              onCycleSpeed={onCycleSpeed}
              onOpenMedia={onOpenMedia}
              onReply={msg => onSetReplyingTo(msg)}
              onOpenReactions={onOpenReactions}
              onReact={onReact}
              onJumpToReply={replyId => {
                const targetIdx = reversedMessages.findIndex(m => m.id === replyId);
                if (targetIdx >= 0) {
                  chatListRef.current?.scrollToIndex({ index: targetIdx, animated: true, viewPosition: 0.5 });
                }
              }}
            />
          );
        }}
      />

      {replyingTo && (
        <View style={[styles.replyBar, onOpenRadio && { backgroundColor: relay.soft, borderTopColor: relay.line }]}>
          <View style={[styles.replyBarAccent, onOpenRadio && { backgroundColor: relay.yellow }]} />
          <View style={styles.replyBarBody}>
            <Text numberOfLines={1} style={[styles.replyBarSender, onOpenRadio && { color: relay.yellow }]}>{replyingTo.sender_id === myId ? 'You' : firstName}</Text>
            <Text numberOfLines={1} style={[styles.replyBarPreview, onOpenRadio && { color: relay.muted }]}>{replyPreviewLabel(replyingTo)}</Text>
          </View>
          <Pressable accessibilityLabel="Cancel reply" hitSlop={8} onPress={() => onSetReplyingTo(null)} style={styles.replyBarClose}>
            <Ionicons name="close" size={18} color={onOpenRadio ? relay.muted : '#777'} />
          </Pressable>
        </View>
      )}

      {isTalking && <RecordingBanner recorder={recorder} isLocked={isLocked} isCanceling={isCanceling} />}
      {mediaBusy && (
        <View style={[styles.uploadingBanner, onOpenRadio && { backgroundColor: relay.soft, borderTopColor: relay.line }]}>
          <View style={styles.uploadingTopRow}>
            <ActivityIndicator size="small" color={onOpenRadio ? relay.yellow : '#c81414'} />
            <Text style={[styles.uploadingBannerText, onOpenRadio && { color: relay.paper }]}>
              {uploadProgress !== null ? `Uploading media… ${uploadProgress}%` : 'Uploading media…'}
            </Text>
          </View>
          {uploadProgress !== null && (
            <View style={styles.uploadProgressTrack}>
              <View style={[styles.uploadProgressFill, onOpenRadio && { backgroundColor: relay.yellow }, { width: `${Math.min(100, Math.max(4, uploadProgress))}%` }]} />
            </View>
          )}
        </View>
      )}

      {isLocked ? (
        <View style={[styles.compose, onOpenRadio && { backgroundColor: relay.radio, borderTopColor: '#2e2f2b' }]}>
          <Pressable accessibilityRole="button" accessibilityLabel="Cancel Talkie" onPress={onCancelTalkie} style={({ pressed }) => [styles.lockedCancelBtn, pressed && styles.pressed]}>
            <Ionicons name="trash-outline" size={20} color="#dc0808" />
            <Text style={styles.lockedCancelText}>Cancel</Text>
          </Pressable>
          <View style={styles.lockedCenter}>
            <View style={styles.recordingDot} />
            <Text style={[styles.lockedCenterText, onOpenRadio && { color: relay.paper }]}>Recording locked</Text>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Send Talkie" onPress={onFinishTalkie} style={({ pressed }) => [styles.lockedSendBtn, onOpenRadio && { backgroundColor: relay.yellow }, pressed && styles.pressed]}>
            <Ionicons name="arrow-up" size={21} color={onOpenRadio ? relay.ink : '#fff'} />
          </Pressable>
        </View>
      ) : (
        <View style={[styles.composeWrap, onOpenRadio && { backgroundColor: relay.radio }]}>
          {isTalking && !isCanceling && (
            <View style={[styles.lockFloatPill, onOpenRadio && { backgroundColor: relay.soft, borderColor: relay.line }]}>
              <Ionicons name="lock-closed-outline" size={13} color={onOpenRadio ? relay.yellow : '#423e38'} />
              <Text style={[styles.lockFloatText, onOpenRadio && { color: relay.paper }]}>Swipe → or ↑ to lock</Text>
            </View>
          )}
          <View style={[styles.compose, onOpenRadio && { backgroundColor: relay.radio, borderTopColor: '#2e2f2b' }]}>
            {isTalking ? (
              <View style={[styles.slideCancelTrack, onOpenRadio && { backgroundColor: relay.soft }, isCanceling && styles.slideCancelTrackActive]}>
                <Ionicons name="chevron-back" size={16} color={isCanceling ? '#dc0808' : (onOpenRadio ? relay.muted : '#667781')} />
                <Text style={[styles.slideCancelText, onOpenRadio && { color: relay.muted }, isCanceling && styles.slideCancelTextActive]}>
                  {isCanceling ? 'Release to cancel' : 'Slide left to cancel'}
                </Text>
              </View>
            ) : (
              <View style={[styles.composePill, onOpenRadio && { backgroundColor: relay.soft, borderColor: relay.line, borderWidth: 1 }]}>
                <TextInput
                  style={[styles.composeInput, onOpenRadio && { color: relay.paper }]}
                  placeholder="Message"
                  placeholderTextColor={onOpenRadio ? relay.muted : '#667781'}
                  value={text}
                  onChangeText={onChangeText}
                  multiline
                />
                <Pressable accessibilityRole="button" accessibilityLabel="Attach media" disabled={mediaBusy} onPress={() => onSetAttachOpen(true)} hitSlop={6} style={({ pressed }) => [styles.composeIconBtn, pressed && styles.pressed]}>
                  <Ionicons name="attach" size={22} color={onOpenRadio ? relay.muted : '#54656f'} style={{ transform: [{ rotate: '-45deg' }] }} />
                </Pressable>
                {text.trim().length === 0 && (
                  <Pressable accessibilityRole="button" accessibilityLabel="Open camera" disabled={mediaBusy} onPress={onTakeWithCamera} hitSlop={6} style={({ pressed }) => [styles.composeIconBtn, pressed && styles.pressed]}>
                    <Ionicons name="camera-outline" size={21} color={onOpenRadio ? relay.muted : '#54656f'} />
                  </Pressable>
                )}
              </View>
            )}
            {text.trim().length > 0 && !isTalking ? (
              <Pressable accessibilityLabel="Send message" style={[styles.sendButton, onOpenRadio && { backgroundColor: relay.yellow }]} onPress={onSendText}>
                <Ionicons name="send" size={18} color={onOpenRadio ? relay.ink : '#fff'} style={{ marginLeft: 2 }} />
              </Pressable>
            ) : (
              renderTalkButton(selected)
            )}
          </View>
        </View>
      )}

      <Modal visible={attachOpen} transparent animationType="slide" onRequestClose={() => onSetAttachOpen(false)}>
        <View style={styles.modalShade}>
          <View style={[styles.modalCard, onOpenRadio && { backgroundColor: relay.soft, borderTopWidth: 1, borderColor: relay.line }]}>
            <View style={[styles.sheetHandle, onOpenRadio && { backgroundColor: '#3f403b' }]} />
            <Text style={[styles.modalTitle, onOpenRadio && { color: relay.paper }]}>Share in chat</Text>
            <Pressable style={({ pressed }) => [styles.attachOptionRow, pressed && styles.pressed]} onPress={onPickFromLibrary}>
              <View style={[styles.attachOptionIcon, onOpenRadio && { backgroundColor: relay.surface2 }]}><Ionicons name="images-outline" size={20} color={onOpenRadio ? relay.yellow : '#c81414'} /></View>
              <View style={styles.flex}><Text style={[styles.attachOptionTitle, onOpenRadio && { color: relay.paper }]}>Photo or Video</Text><Text style={[styles.attachOptionSub, onOpenRadio && { color: relay.muted }]}>Choose from your gallery</Text></View>
              <Ionicons name="chevron-forward" size={18} color={onOpenRadio ? relay.muted : '#bbb'} />
            </Pressable>
            <Pressable style={({ pressed }) => [styles.attachOptionRow, pressed && styles.pressed]} onPress={onTakeWithCamera}>
              <View style={[styles.attachOptionIcon, onOpenRadio && { backgroundColor: relay.surface2 }]}><Ionicons name="camera-outline" size={20} color={onOpenRadio ? relay.yellow : '#c81414'} /></View>
              <View style={styles.flex}><Text style={[styles.attachOptionTitle, onOpenRadio && { color: relay.paper }]}>Camera</Text><Text style={[styles.attachOptionSub, onOpenRadio && { color: relay.muted }]}>Take a new photo or video</Text></View>
              <Ionicons name="chevron-forward" size={18} color={onOpenRadio ? relay.muted : '#bbb'} />
            </Pressable>
            <Pressable style={({ pressed }) => [styles.attachOptionRow, pressed && styles.pressed]} onPress={onPickDocument}>
              <View style={[styles.attachOptionIcon, onOpenRadio && { backgroundColor: relay.surface2 }]}><Ionicons name="musical-notes-outline" size={20} color={onOpenRadio ? relay.yellow : '#c81414'} /></View>
              <View style={styles.flex}><Text style={[styles.attachOptionTitle, onOpenRadio && { color: relay.paper }]}>Audio or File</Text><Text style={[styles.attachOptionSub, onOpenRadio && { color: relay.muted }]}>Send audio tracks, PDFs, or documents</Text></View>
              <Ionicons name="chevron-forward" size={18} color={onOpenRadio ? relay.muted : '#bbb'} />
            </Pressable>
            <Pressable onPress={() => onSetAttachOpen(false)}><Text style={[styles.cancel, onOpenRadio && { color: relay.muted }]}>Cancel</Text></Pressable>
          </View>
        </View>
      </Modal>
      {viewerImage && (
        <Modal visible transparent animationType="fade" onRequestClose={onCloseViewerImage}>
          <View style={styles.viewerBackdrop}>
            <Pressable accessibilityLabel="Close image" onPress={onCloseViewerImage} style={styles.viewerCloseBtn}>
              <Ionicons name="close" size={24} color="#fff" />
            </Pressable>
            <Image source={{ uri: viewerImage }} style={styles.viewerImage} resizeMode="contain" />
          </View>
        </Modal>
      )}
      {viewerVideo && <VideoModalPlayer uri={viewerVideo} onClose={onCloseViewerVideo} />}
      {reactionTarget && (
        <Modal visible transparent animationType="fade" onRequestClose={onCloseReactions}>
          <Pressable style={styles.reactionModalBackdrop} onPress={onCloseReactions}>
            <View style={[styles.reactionSheet, onOpenRadio && { backgroundColor: relay.soft, borderColor: relay.line, borderWidth: 1 }]}>
              <View style={styles.reactionEmojiRow}>
                {QUICK_EMOJIS.map(emoji => {
                  const active = reactionTarget.reactions?.some(r => r.emoji === emoji && r.me);
                  return (
                    <Pressable
                      key={emoji}
                      onPress={() => {
                        onReact(reactionTarget.id, emoji);
                        onCloseReactions();
                      }}
                      style={({ pressed }) => [styles.reactionOptionBtn, active && styles.reactionOptionBtnActive, pressed && styles.pressed]}
                    >
                      <Text style={styles.reactionOptionEmoji}>{emoji}</Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          </Pressable>
        </Modal>
      )}
    </>
  );
}
