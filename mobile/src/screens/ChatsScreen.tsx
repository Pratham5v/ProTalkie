import React from 'react';
import { FlatList, Pressable, RefreshControl, Switch, Text, TextInput, View } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { AudioRecorder, RecordingDockSubtitle } from '../components/HoldToTalkButton';
import { PersonRow } from '../components/PersonRow';
import { Contact, Conversation } from '../types';
import { getInitials } from '../utils';
import { styles } from '../styles';

export function ChatsScreen({
  me,
  conversations,
  filteredConversations,
  incomingCount,
  chatQuery,
  homeTarget,
  homeName,
  receiving,
  busy,
  refreshing,
  isTalking,
  isLocked,
  isCanceling,
  talkieBusy,
  remoteActivity,
  recorder,
  resolveName,
  onChangeQuery,
  onRefresh,
  onOpenRequests,
  onOpenProfile,
  onOpenFriends,
  onTapConversation,
  onOpenChat,
  onCloseDock,
  onCancelTalkie,
  onFinishTalkie,
  onToggleReceiving,
  renderTalkButton,
}: {
  me: Contact | null;
  conversations: Conversation[];
  filteredConversations: Conversation[];
  incomingCount: number;
  chatQuery: string;
  homeTarget: Conversation | null;
  homeName: string;
  receiving: boolean;
  busy: boolean;
  refreshing: boolean;
  isTalking: boolean;
  isLocked: boolean;
  isCanceling: boolean;
  talkieBusy: boolean;
  remoteActivity?: 'typing' | 'recording' | null;
  recorder: AudioRecorder;
  resolveName: (phone?: string, fallback?: string) => string;
  onChangeQuery: (value: string) => void;
  onRefresh: () => void;
  onOpenRequests: () => void;
  onOpenProfile: () => void;
  onOpenFriends: () => void;
  onTapConversation: (convo: Conversation) => void;
  onOpenChat: (phone: string) => void;
  onCloseDock: () => void;
  onCancelTalkie: () => void;
  onFinishTalkie: () => void;
  onToggleReceiving: () => void;
  renderTalkButton: (target: Conversation) => React.ReactNode;
}) {
  return (
    <View style={styles.homeCanvas}>
      <View style={styles.homeHeader}>
        <View style={styles.homeBrandRow}>
          <View style={styles.homeBrandMark}><MaterialCommunityIcons name="radio-handheld" size={18} color="#fff" /></View>
          <Text style={styles.brand}>Walkie Talkie</Text>
        </View>
        <View style={styles.homeActions}>
          <Pressable accessibilityLabel="Friend requests" style={styles.headerCircleBtn} onPress={onOpenRequests}>
            <Ionicons name="notifications-outline" size={20} color="#262626" />
            {incomingCount > 0 && <View style={styles.requestDot} />}
          </Pressable>
          <Pressable accessibilityLabel="Profile and settings" onPress={onOpenProfile} style={({ pressed }) => [styles.headerAvatarBtn, pressed && styles.pressed]}>
            <Text style={styles.headerAvatarText}>{getInitials(me?.name || me?.phone || '?')}</Text>
          </Pressable>
        </View>
      </View>

      <FlatList
        style={styles.flex}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.chatList, homeTarget ? styles.chatListWithDock : styles.chatListWithFab]}
        data={filteredConversations}
        keyExtractor={item => item.id}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#d90909" colors={['#d90909']} />
        }
        ListHeaderComponent={
          <View style={styles.chatsTopArea}>
            <View style={styles.chatsTitleRow}>
              <View style={styles.chatsTitleBar}>
                <Text style={styles.pageHeading}>Chats</Text>
                <Text style={styles.chatsHeadingDot}>.</Text>
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel="Add friends" onPress={onOpenFriends} style={({ pressed }) => [styles.chatsAddSqBtn, pressed && styles.pressed]}>
                <Ionicons name="person-add-outline" size={19} color="#1b1b1b" />
              </Pressable>
            </View>
            {conversations.length > 0 && (
              <>
                <View style={styles.chatSearchWrap}>
                  <Ionicons name="search" size={17} color="#959088" />
                  <TextInput
                    style={styles.chatSearchInput}
                    placeholder="Search people"
                    placeholderTextColor="#959088"
                    value={chatQuery}
                    onChangeText={onChangeQuery}
                    returnKeyType="search"
                  />
                  {chatQuery.length > 0 && (
                    <Pressable hitSlop={8} onPress={() => onChangeQuery('')}>
                      <Ionicons name="close-circle" size={17} color="#aaa" />
                    </Pressable>
                  )}
                </View>
                <View style={styles.chatsMetaRow}>
                  <Text style={styles.chatsMetaLabel}>RECENT</Text>
                  <Text style={styles.chatsMetaLabel}>
                    {filteredConversations.length} {filteredConversations.length === 1 ? 'CONVERSATION' : 'CONVERSATIONS'}
                  </Text>
                </View>
              </>
            )}
          </View>
        }
        ListEmptyComponent={
          chatQuery.trim().length > 0 ? (
            <View style={styles.emptySearch}>
              <Ionicons name="search-outline" size={26} color="#b5afa6" />
              <Text style={styles.emptySearchText}>No chats match "{chatQuery.trim()}"</Text>
            </View>
          ) : (
            <View style={styles.empty}>
              <View style={styles.emptyIcon}><Ionicons name="chatbubbles-outline" size={30} color="#d60909" /></View>
              <Text style={styles.emptyTitle}>No conversations yet</Text>
              <Text style={styles.emptyDescription}>Find friends from your contacts to start talking live or sending messages.</Text>
              <Pressable style={({ pressed }) => [styles.emptyButton, pressed && styles.pressed]} onPress={onOpenFriends}>
                <Ionicons name="person-add-outline" size={16} color="#fff" />
                <Text style={styles.emptyButtonText}>Add friends</Text>
              </Pressable>
            </View>
          )
        }
        renderItem={({ item }) => (
          <View style={styles.convoRowWrap}>
            <PersonRow
              person={{ name: resolveName(item.contact.phone, item.contact.name), phone: item.contact.phone, registered: true, relationship: 'friends' }}
              from="chats"
              isLast
              convo={item}
              isTalkTarget={homeTarget?.id === item.id}
              myId={me?.id}
              receiving={receiving}
              busy={busy}
              onPress={() => onTapConversation(item)}
            />
          </View>
        )}
      />

      {homeTarget && (
        <View style={styles.talkDock}>
          <View style={styles.talkDockHeader}>
            <View style={styles.talkDockIdentity}>
              <View style={styles.dockAvatar}><Text style={styles.dockAvatarText}>{getInitials(homeName)}</Text></View>
              <View style={styles.talkDockTitle}>
                <Text style={styles.talkDockEyebrow}>TALKING TO</Text>
                <Text numberOfLines={1} style={styles.talkName}>{homeName}</Text>
              </View>
            </View>
            <View style={styles.talkDockActions}>
              <Pressable onPress={() => onOpenChat(homeTarget.contact.phone)} style={({ pressed }) => [styles.openChatButton, pressed && styles.pressed]}>
                <Ionicons name="chatbubble-outline" size={14} color="#1f1f1f" />
                <Text style={styles.openChatText}>Chat</Text>
                <Ionicons name="arrow-up" size={12} color="#6b655c" style={{ transform: [{ rotate: '45deg' }] }} />
              </Pressable>
              <Pressable accessibilityLabel="Close Talkie dock" hitSlop={8} onPress={onCloseDock} style={styles.closeDockBtn}>
                <Ionicons name="close" size={16} color="#777" />
              </Pressable>
            </View>
          </View>
          <View style={styles.dockDivider} />
          <View style={styles.talkCenter}>
            <View style={styles.dockStatusRow}>
              <View style={[styles.dockStatusDot, !receiving && styles.dockStatusDotOff, isTalking && !isCanceling && styles.dockStatusDotLive, isCanceling && styles.dockStatusDotCancel]} />
              {isTalking ? (
                <RecordingDockSubtitle recorder={recorder} isLocked={isLocked} isCanceling={isCanceling} />
              ) : (
                <Text style={styles.dockStatusText}>
                  {talkieBusy
                    ? 'SENDING TALKIE…'
                    : remoteActivity === 'recording'
                      ? 'RECORDING TALKIE…'
                      : remoteActivity === 'typing'
                        ? 'TYPING…'
                        : receiving
                          ? 'READY WHEN YOU ARE'
                          : 'RECEIVING PAUSED'}
                </Text>
              )}
            </View>
            {isLocked ? (
              <View style={styles.dockLockedRow}>
                <Pressable accessibilityLabel="Cancel Talkie" onPress={onCancelTalkie} style={({ pressed }) => [styles.dockCancelBtn, pressed && styles.pressed]}>
                  <Ionicons name="trash-outline" size={20} color="#dc0808" />
                  <Text style={styles.dockCancelText}>Cancel</Text>
                </Pressable>
                <Pressable accessibilityLabel="Send Talkie" onPress={onFinishTalkie} style={({ pressed }) => [styles.dockSendBtn, pressed && styles.pressed]}>
                  <Ionicons name="send" size={18} color="#fff" />
                  <Text style={styles.dockSendText}>Send Talkie</Text>
                </Pressable>
              </View>
            ) : (
              <>
                <View style={styles.dockGestureRow}>
                  <View style={styles.dockHintSlot}>
                    {isTalking && (
                      <View style={[styles.dockHintPill, isCanceling && styles.dockHintPillCancel]}>
                        <Ionicons name="chevron-back" size={13} color={isCanceling ? '#dc0808' : '#7a746c'} />
                        <Text style={[styles.dockHintText, isCanceling && styles.dockHintTextCancel]}>Cancel</Text>
                      </View>
                    )}
                  </View>
                  <View style={[styles.talkOuterRing, isTalking && !isCanceling && styles.talkOuterRingRecording, isTalking && isCanceling && styles.talkOuterRingCanceling]}>
                    {renderTalkButton(homeTarget)}
                  </View>
                  <View style={styles.dockHintSlot}>
                    {isTalking && !isCanceling && (
                      <View style={styles.dockHintPill}>
                        <Ionicons name="lock-closed-outline" size={12} color="#7a746c" />
                        <Text style={styles.dockHintText}>Lock</Text>
                        <Ionicons name="chevron-forward" size={13} color="#7a746c" />
                      </View>
                    )}
                  </View>
                </View>
                <Text style={styles.dockHoldLabel}>{isTalking ? (isCanceling ? 'Release to cancel' : 'Recording…') : 'Hold to talk'}</Text>
                <Text style={styles.dockHoldSub}>{isTalking ? 'Swipe ← cancel · → lock' : 'Release to send a Talkie'}</Text>
              </>
            )}
          </View>
          <View style={styles.dockDivider} />
          <View style={styles.dockFooter}>
            <View style={styles.dockFooterLeft}>
              <Ionicons name={receiving ? 'volume-medium-outline' : 'volume-mute-outline'} size={18} color="#6b655c" />
              <Text style={styles.dockFooterText}>{receiving ? 'Receiving on' : 'Receiving off'}</Text>
            </View>
            <Switch
              value={receiving}
              onValueChange={onToggleReceiving}
              trackColor={{ false: '#d4d0c8', true: '#2fb344' }}
              thumbColor="#ffffff"
            />
          </View>
        </View>
      )}
    </View>
  );
}
