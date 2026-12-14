import React from 'react';
import { ActivityIndicator, FlatList, Image, Modal, Pressable, RefreshControl, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AudioRecorder, RecordingBanner } from '../components/HoldToTalkButton';
import { MessageBubble, VideoModalPlayer } from '../components/MessageBubble';
import { Conversation, Message } from '../types';
import { getInitials, replyPreviewLabel } from '../utils';
import { styles } from '../styles';

const QUICK_EMOJIS = ['❤️', '😂', '😮', '😢', '🙏', '👍'];

export function ChatScreen({
  selected,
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
}: {
  selected: Conversation;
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
  return (
    <>
      <View style={styles.chatHeader}>
        <Pressable accessibilityRole="button" accessibilityLabel="Go back" onPress={onBack} hitSlop={12} style={styles.chatBackBtn}>
          <Ionicons name="chevron-back" size={24} color="#1a1a1a" />
        </Pressable>
        <View style={[styles.chatAvatarRing, receiving && styles.chatAvatarRingLive]}>
          <View style={styles.chatAvatar}>
            <Text style={styles.chatAvatarText}>{getInitials(titleName)}</Text>
          </View>
        </View>
        <View style={styles.chatHeaderMeta}>
          <Text numberOfLines={1} style={styles.chatHeaderName}>{titleName}</Text>
          <Text numberOfLines={1} style={[styles.chatHeaderStatus, !receiving && !isTalking && styles.chatHeaderStatusOff, isTalking && styles.chatHeaderStatusRecording]}>
            {chatSubtitle}
          </Text>
        </View>
        <View style={styles.chatHeaderActions}>
          <Pressable accessibilityRole="button" accessibilityLabel="Toggle Walkie Talkie receiving" onPress={onToggleReceiving} hitSlop={8} style={styles.chatHeaderIconBtn}>
            <Ionicons name={receiving ? 'notifications-outline' : 'notifications-off-outline'} size={21} color={receiving ? '#1e1e1e' : '#999'} />
          </Pressable>
        </View>
      </View>

      <FlatList
        ref={chatListRef}
        style={styles.chatListBg}
        contentContainerStyle={styles.messageList}
        inverted={reversedMessages.length > 0}
        data={reversedMessages}
        keyExtractor={item => item.id}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#00a884" colors={['#00a884']} />}
        onEndReached={onLoadOlder}
        onEndReachedThreshold={0.3}
        ListFooterComponent={
          loadingOlder ? (
            <View style={styles.olderLoader}>
              <ActivityIndicator size="small" color="#00a884" />
            </View>
          ) : undefined
        }
        ListEmptyComponent={
          <View style={styles.chatEmptyState}>
            <View style={styles.chatEmptyPill}>
              <Text style={styles.chatEmptyPillText}>No messages yet · Hold the Talkie button or send a text</Text>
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
        <View style={styles.replyBar}>
          <View style={styles.replyBarAccent} />
          <View style={styles.replyBarBody}>
            <Text numberOfLines={1} style={styles.replyBarSender}>{replyingTo.sender_id === myId ? 'You' : firstName}</Text>
            <Text numberOfLines={1} style={styles.replyBarPreview}>{replyPreviewLabel(replyingTo)}</Text>
          </View>
          <Pressable accessibilityLabel="Cancel reply" hitSlop={8} onPress={() => onSetReplyingTo(null)} style={styles.replyBarClose}>
            <Ionicons name="close" size={18} color="#777" />
          </Pressable>
        </View>
      )}

      {isTalking && <RecordingBanner recorder={recorder} isLocked={isLocked} isCanceling={isCanceling} />}
      {mediaBusy && (
        <View style={styles.uploadingBanner}>
          <View style={styles.uploadingTopRow}>
            <ActivityIndicator size="small" color="#c81414" />
            <Text style={styles.uploadingBannerText}>
              {uploadProgress !== null ? `Uploading media… ${uploadProgress}%` : 'Uploading media…'}
            </Text>
          </View>
          {uploadProgress !== null && (
            <View style={styles.uploadProgressTrack}>
              <View style={[styles.uploadProgressFill, { width: `${Math.min(100, Math.max(4, uploadProgress))}%` }]} />
            </View>
          )}
        </View>
      )}

      {isLocked ? (
        <View style={styles.compose}>
          <Pressable accessibilityRole="button" accessibilityLabel="Cancel Talkie" onPress={onCancelTalkie} style={({ pressed }) => [styles.lockedCancelBtn, pressed && styles.pressed]}>
            <Ionicons name="trash-outline" size={20} color="#dc0808" />
            <Text style={styles.lockedCancelText}>Cancel</Text>
          </Pressable>
          <View style={styles.lockedCenter}>
            <View style={styles.recordingDot} />
            <Text style={styles.lockedCenterText}>Recording locked</Text>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Send Talkie" onPress={onFinishTalkie} style={({ pressed }) => [styles.lockedSendBtn, pressed && styles.pressed]}>
            <Ionicons name="arrow-up" size={21} color="#fff" />
          </Pressable>
        </View>
      ) : (
        <View style={styles.composeWrap}>
          {isTalking && !isCanceling && (
            <View style={styles.lockFloatPill}>
              <Ionicons name="lock-closed-outline" size={13} color="#423e38" />
              <Text style={styles.lockFloatText}>Swipe → or ↑ to lock</Text>
            </View>
          )}
          <View style={styles.compose}>
            {isTalking ? (
              <View style={[styles.slideCancelTrack, isCanceling && styles.slideCancelTrackActive]}>
                <Ionicons name="chevron-back" size={16} color={isCanceling ? '#dc0808' : '#667781'} />
                <Text style={[styles.slideCancelText, isCanceling && styles.slideCancelTextActive]}>
                  {isCanceling ? 'Release to cancel' : 'Slide left to cancel'}
                </Text>
              </View>
            ) : (
              <View style={styles.composePill}>
                <TextInput
                  style={styles.composeInput}
                  placeholder="Message"
                  placeholderTextColor="#667781"
                  value={text}
                  onChangeText={onChangeText}
                  multiline
                />
                <Pressable accessibilityRole="button" accessibilityLabel="Attach media" disabled={mediaBusy} onPress={() => onSetAttachOpen(true)} hitSlop={6} style={({ pressed }) => [styles.composeIconBtn, pressed && styles.pressed]}>
                  <Ionicons name="attach" size={22} color="#54656f" style={{ transform: [{ rotate: '-45deg' }] }} />
                </Pressable>
                {text.trim().length === 0 && (
                  <Pressable accessibilityRole="button" accessibilityLabel="Open camera" disabled={mediaBusy} onPress={onTakeWithCamera} hitSlop={6} style={({ pressed }) => [styles.composeIconBtn, pressed && styles.pressed]}>
                    <Ionicons name="camera-outline" size={21} color="#54656f" />
                  </Pressable>
                )}
              </View>
            )}
            {text.trim().length > 0 && !isTalking ? (
              <Pressable accessibilityLabel="Send message" style={styles.sendButton} onPress={onSendText}>
                <Ionicons name="send" size={18} color="#fff" style={{ marginLeft: 2 }} />
              </Pressable>
            ) : (
              renderTalkButton(selected)
            )}
          </View>
        </View>
      )}

      <Modal visible={attachOpen} transparent animationType="slide" onRequestClose={() => onSetAttachOpen(false)}>
        <View style={styles.modalShade}>
          <View style={styles.modalCard}>
            <View style={styles.sheetHandle} />
            <Text style={styles.modalTitle}>Share in chat</Text>
            <Pressable style={({ pressed }) => [styles.attachOptionRow, pressed && styles.pressed]} onPress={onPickFromLibrary}>
              <View style={styles.attachOptionIcon}><Ionicons name="images-outline" size={20} color="#c81414" /></View>
              <View style={styles.flex}><Text style={styles.attachOptionTitle}>Photo or Video</Text><Text style={styles.attachOptionSub}>Choose from your gallery</Text></View>
              <Ionicons name="chevron-forward" size={18} color="#bbb" />
            </Pressable>
            <Pressable style={({ pressed }) => [styles.attachOptionRow, pressed && styles.pressed]} onPress={onTakeWithCamera}>
              <View style={styles.attachOptionIcon}><Ionicons name="camera-outline" size={20} color="#c81414" /></View>
              <View style={styles.flex}><Text style={styles.attachOptionTitle}>Camera</Text><Text style={styles.attachOptionSub}>Take a new photo or video</Text></View>
              <Ionicons name="chevron-forward" size={18} color="#bbb" />
            </Pressable>
            <Pressable style={({ pressed }) => [styles.attachOptionRow, pressed && styles.pressed]} onPress={onPickDocument}>
              <View style={styles.attachOptionIcon}><Ionicons name="musical-notes-outline" size={20} color="#c81414" /></View>
              <View style={styles.flex}><Text style={styles.attachOptionTitle}>Audio or File</Text><Text style={styles.attachOptionSub}>Send audio tracks, PDFs, or documents</Text></View>
              <Ionicons name="chevron-forward" size={18} color="#bbb" />
            </Pressable>
            <Pressable onPress={() => onSetAttachOpen(false)}><Text style={styles.cancel}>Cancel</Text></Pressable>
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
            <View style={styles.reactionSheet}>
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
              <Pressable
                onPress={() => {
                  const target = reactionTarget;
                  onCloseReactions();
                  onSetReplyingTo(target);
                }}
                style={({ pressed }) => [styles.reactionReplyBtn, pressed && styles.pressed]}
              >
                <Ionicons name="arrow-undo-outline" size={16} color="#1f1f1f" />
                <Text style={styles.reactionReplyText}>Reply</Text>
              </Pressable>
            </View>
          </Pressable>
        </Modal>
      )}
    </>
  );
}
