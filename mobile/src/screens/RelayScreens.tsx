import React from 'react';
import { Animated, FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAudioRecorderState } from 'expo-audio';
import { AudioRecorder } from '../components/HoldToTalkButton';
import { Conversation, FriendRequest, Message, Person } from '../types';
import { buildWaveform, formatChatTime, formatDuration, getInitials } from '../utils';

export const relay = {
  paper: '#faf9f5',
  ink: '#191a19',
  muted: '#9a9c95',
  line: '#32332f',
  soft: '#20211e',
  surface2: '#2a2b27',
  yellow: '#ffda39',
  radio: '#141513',
};
export type RelayTab = 'radio' | 'chats' | 'people';
type Icon = React.ComponentProps<typeof Ionicons>['name'];
const tabs: { key: RelayTab; title: string; icon: Icon }[] = [
  { key: 'radio', title: 'Radio', icon: 'radio-outline' },
  { key: 'chats', title: 'Chats', icon: 'chatbubbles-outline' },
  { key: 'people', title: 'People', icon: 'people-outline' },
];

export function RelayIcon({ name, label, onPress, dark = false, accent = false, disabled = false }: {
  name: Icon; label: string; onPress: () => void; dark?: boolean; accent?: boolean; disabled?: boolean;
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={onPress}
    style={({ pressed }) => [ui.icon, (dark || !accent) && ui.iconDark, accent && ui.accent, (pressed || disabled) && ui.dim]}>
    <Ionicons name={name} size={21} color={accent ? relay.ink : relay.paper} />
  </Pressable>;
}

export function RelayNav({ active, incomingCount, onTab }: { active: RelayTab; incomingCount: number; onTab: (tab: RelayTab) => void }) {
  return <View style={ui.nav}>
    {tabs.map(({ key, title, icon }) => {
      const selected = active === key;
      const color = selected ? relay.yellow : '#8f918a';
      return <Pressable key={key} accessibilityRole="tab" accessibilityState={{ selected }}
        accessibilityLabel={key === 'people' && incomingCount ? `People, ${incomingCount} pending requests` : title}
        onPress={() => onTab(key)} style={ui.navTab}>
        <View style={ui.navIconWrap}>
          <Ionicons name={icon} color={color} size={23} />
          {key === 'people' && incomingCount > 0 && <View style={ui.notice} />}
        </View>
        <Text style={[ui.navLabel, { color }, selected && ui.bold]}>{title}</Text>
      </Pressable>;
    })}
  </View>;
}

function Avatar({ name, size = 48 }: { name: string; size?: number; dark?: boolean }) {
  return <View accessible={false} style={[ui.avatar, { width: size, height: size, borderRadius: size / 2 }]}>
    <Text style={{ color: relay.yellow, fontSize: size * 0.31, fontWeight: '700' }}>{getInitials(name)}</Text>
  </View>;
}

function Search({ value, onChange, placeholder }: { value: string; onChange: (s: string) => void; placeholder: string }) {
  return <View style={ui.search}>
    <Ionicons name="search-outline" size={18} color={relay.muted} />
    <TextInput accessibilityLabel={placeholder} placeholder={placeholder} placeholderTextColor={relay.muted}
      value={value} onChangeText={onChange} style={ui.searchInput} returnKeyType="search" />
    {!!value && <RelayIcon name="close" label="Clear search" onPress={() => onChange('')} />}
  </View>;
}

type ResolveName = (phone?: string, fallback?: string) => string;
export function RelayChats({ conversations, query, onQuery, resolveName, myId, refreshing, onRefresh, onChat, onRadio, onPeople, onSettings }: {
  conversations: Conversation[]; query: string; onQuery: (s: string) => void; resolveName: ResolveName; myId?: string;
  refreshing: boolean; onRefresh: () => void; onChat: (c: Conversation) => void; onRadio: (c: Conversation) => void;
  onPeople: () => void; onSettings: () => void;
}) {
  return <View style={ui.canvas}>
    <View style={ui.header}>
      <Text accessibilityRole="header" style={[ui.title, ui.grow]}>Chats</Text>
      <RelayIcon name="settings-outline" label="Settings" onPress={onSettings} />
      <RelayIcon name="create-outline" label="New chat" onPress={onPeople} accent />
    </View>
    <Search value={query} onChange={onQuery} placeholder="Search chats" />
    <FlatList data={conversations} keyExtractor={c => c.id} keyboardShouldPersistTaps="handled"
      contentContainerStyle={conversations.length === 0 ? ui.emptyListContainer : ui.listPad}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={relay.yellow} colors={[relay.yellow]} />}
      ListHeaderComponent={conversations.length > 0 ? <Text style={ui.section}>Recent · {conversations.length}</Text> : undefined}
      ListEmptyComponent={
        <View style={ui.emptyCard}>
          <View style={ui.emptyCardIcon}><Ionicons name="chatbubbles-outline" size={26} color={relay.yellow} /></View>
          <Text style={ui.emptyCardTitle}>{query.trim() ? 'No matching chats' : 'No conversations yet'}</Text>
          <Text style={ui.emptyCardSub}>{query.trim() ? 'Try another name or phone number.' : 'Pick a friend from People to send a Talkie or message.'}</Text>
          {!query.trim() && (
            <Pressable onPress={onPeople} accessibilityRole="button" style={({ pressed }) => [ui.action, ui.accent, pressed && ui.dim]}>
              <Text style={ui.actionText}>Find people</Text>
            </Pressable>
          )}
        </View>
      }
      renderItem={({ item, index }) => {
        const name = resolveName(item.contact.phone, item.contact.name);
        const last = item.last_message;
        const preview = !last ? 'Tap to start talking' : (last.sender_id === myId ? 'You: ' : '') +
          (last.type === 'text' ? last.text_body : last.type === 'voice' ? 'Talkie' : last.type === 'ping' ? (last.sender_id === myId ? 'Pinged' : 'Pinged you') : last.type === 'image' ? 'Photo' : last.type === 'video' ? 'Video' : 'File');
        const mediaIcon = last?.type === 'voice' ? 'mic-outline'
          : last?.type === 'ping' ? 'flash-outline'
          : last?.type === 'image' ? 'image-outline'
          : last?.type === 'video' ? 'videocam-outline'
          : last?.type === 'document' ? 'document-text-outline'
          : null;
        return <View style={[ui.chatCard, index < conversations.length - 1 && ui.chatCardGap]}>
          <Pressable accessibilityRole="button" style={({ pressed }) => [ui.row, ui.grow, pressed && ui.dim]} onPress={() => onChat(item)}>
            <Avatar name={name} size={48} />
            <View style={ui.grow}>
              <View style={ui.row}>
                <Text numberOfLines={1} style={[ui.name, ui.grow]}>{name}</Text>
                {last && <Text style={[ui.secondary, !!item.unread_count && { color: relay.yellow }]}>{formatChatTime(last.sent_at)}</Text>}
              </View>
              <View style={ui.row}>
                {mediaIcon && <Ionicons name={mediaIcon} size={14} color={relay.muted} />}
                <Text numberOfLines={1} style={[ui.secondary, ui.grow]}>{preview}</Text>
                {!!item.unread_count && (
                  <View style={ui.unreadBadge}><Text style={ui.unreadText}>{item.unread_count}</Text></View>
                )}
              </View>
            </View>
          </Pressable>
          <RelayIcon name="radio-outline" label={`Open radio for ${name}`} onPress={() => onRadio(item)} />
        </View>;
      }}
    />
  </View>;
}

export function RelayPeople({ query, onQuery, synced, friends, available, others, requests, resolveName, busy, refreshing, onRefresh, onSync, onInvite, onRequests, onPerson, onRadio, onRespond, onSettings }: {
  query: string; onQuery: (s: string) => void; synced: boolean; friends: Person[]; available: Person[]; others: Person[];
  requests: FriendRequest[]; resolveName: ResolveName; busy: boolean; refreshing: boolean; onRefresh: () => void; onSync: () => void;
  onInvite: () => void; onRequests: () => void; onPerson: (p: Person) => void; onRadio: (p: Person) => void;
  onRespond: (id: string, action: 'accept' | 'decline') => void; onSettings: () => void;
}) {
  const sections = [{ title: 'Friends', people: friends }, { title: 'On Walkie Talkie', people: available }, { title: 'Invite contacts', people: others }];
  const visibleRequests = requests.filter(({ sender }) =>
    `${resolveName(sender?.phone, sender?.name)} ${sender?.phone || ''}`.toLowerCase().includes(query.trim().toLowerCase()));
  type PeopleRow = { key: string; heading: string } | { key: string; person: Person; firstInGroup: boolean; lastInGroup: boolean };
  const rows: PeopleRow[] = sections.flatMap(section => section.people.length ? [
    { key: section.title, heading: `${section.title} · ${section.people.length}` },
    ...section.people.map((person, idx) => ({
      key: person.phone,
      person,
      firstInGroup: idx === 0,
      lastInGroup: idx === section.people.length - 1,
    })),
  ] : []);

  return <View style={ui.canvas}>
    <View style={ui.header}>
      <Text accessibilityRole="header" style={[ui.title, ui.grow]}>People</Text>
      <Pressable onPress={onSync} disabled={busy} accessibilityRole="button" accessibilityLabel="Sync contacts" style={({ pressed }) => [ui.syncPill, (pressed || busy) && ui.dim]}>
        <Ionicons name="sync-outline" size={15} color={relay.paper} />
        <Text style={ui.syncPillText}>Sync</Text>
      </Pressable>
      <RelayIcon name="settings-outline" label="Settings" onPress={onSettings} />
      <RelayIcon name="person-add-outline" label="Share invitation" onPress={onInvite} accent />
    </View>
    <Search value={query} onChange={onQuery} placeholder="Search people or phone" />
    <FlatList data={synced ? rows : []} keyExtractor={item => item.key} keyboardShouldPersistTaps="handled"
      contentContainerStyle={ui.listPad}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={relay.yellow} colors={[relay.yellow]} />}
      ListHeaderComponent={<>
        <Pressable onPress={onRequests} accessibilityRole="button" style={({ pressed }) => [ui.requestsCard, pressed && ui.dim]}>
          <View style={ui.requestsIcon}><Ionicons name="notifications-outline" size={19} color={relay.yellow} /></View>
          <View style={ui.grow}>
            <Text style={ui.name}>Friend requests</Text>
            <Text style={ui.secondary}>{requests.length ? `${requests.length} pending` : 'View incoming & sent'}</Text>
          </View>
          {!!requests.length && <View style={ui.unreadBadge}><Text style={ui.unreadText}>{requests.length}</Text></View>}
          <Ionicons name="chevron-forward" size={16} color={relay.muted} />
        </Pressable>
        {visibleRequests.map(item => {
          const name = resolveName(item.sender?.phone, item.sender?.name);
          return <View key={item.id} style={ui.requestInlineCard}>
            <Avatar size={42} name={name} />
            <View style={ui.grow}>
              <Text style={ui.name} numberOfLines={1}>{name}</Text>
              <Text style={ui.secondary} numberOfLines={1}>Wants to connect</Text>
            </View>
            <Pressable accessibilityRole="button" disabled={busy} onPress={() => onRespond(item.id, 'accept')} style={({ pressed }) => [ui.pillBtn, ui.accent, pressed && ui.dim]}>
              <Text style={ui.pillBtnInk}>Accept</Text>
            </Pressable>
            <RelayIcon name="close" label={`Decline request from ${name}`} disabled={busy} onPress={() => onRespond(item.id, 'decline')} />
          </View>;
        })}
        {!synced && (
          <View style={ui.syncHeroCard}>
            <View style={ui.emptyCardIcon}><Ionicons name="people-outline" size={28} color={relay.yellow} /></View>
            <Text style={ui.emptyCardTitle}>Find people you know</Text>
            <Text style={ui.emptyCardSub}>Sync your contacts to see who is already on Walkie Talkie and invite friends.</Text>
            <Pressable onPress={onSync} disabled={busy} accessibilityRole="button" style={({ pressed }) => [ui.action, ui.accent, (pressed || busy) && ui.dim]}>
              <Ionicons name="sync-outline" size={17} color={relay.ink} />
              <Text style={ui.actionText}>{busy ? 'Syncing contacts…' : 'Sync contacts'}</Text>
            </Pressable>
          </View>
        )}
      </>}
      ListEmptyComponent={synced ? (
        <View style={ui.emptyCard}>
          <Text style={ui.emptyCardTitle}>{query.trim() ? 'No matching contacts' : 'No contacts found'}</Text>
          <Text style={ui.emptyCardSub}>{query.trim() ? 'Try a different name or number.' : 'Tap Sync above to refresh your contacts.'}</Text>
        </View>
      ) : undefined}
      renderItem={({ item }) => {
        if ('heading' in item) return <Text accessibilityRole="header" style={ui.section}>{item.heading}</Text>;
        const person = item.person;
        const friend = person.relationship === 'friends';
        const statusLabel = !person.registered ? 'Invite' : person.relationship === 'outgoing' ? 'Pending' : person.relationship === 'incoming' ? 'Respond' : 'Add';
        return <View style={[
          ui.groupRow,
          item.firstInGroup && ui.groupRowFirst,
          item.lastInGroup && ui.groupRowLast,
          !item.lastInGroup && ui.rowDivider,
        ]}>
          <Pressable accessibilityRole="button" style={({ pressed }) => [ui.row, ui.grow, pressed && ui.dim]} onPress={() => onPerson(person)} disabled={busy || person.relationship === 'outgoing'}>
            <Avatar name={person.name} size={42} />
            <View style={ui.grow}>
              <Text style={ui.name} numberOfLines={1}>{person.name}</Text>
              <Text style={ui.secondary} numberOfLines={1}>{person.phone}</Text>
            </View>
            {!friend && (
              <View style={[
                ui.pillBtn,
                person.relationship === 'none' && person.registered ? ui.accent
                  : person.relationship === 'incoming' ? ui.pillBtnWarn
                  : ui.pillBtnDark,
              ]}>
                <Text style={person.relationship === 'none' && person.registered ? ui.pillBtnInk : ui.pillBtnLight}>{statusLabel}</Text>
              </View>
            )}
          </Pressable>
          {friend && <RelayIcon name="radio-outline" label={`Open radio for ${person.name}`} disabled={busy} onPress={() => onRadio(person)} />}
        </View>;
      }}
    />
  </View>;
}

const ticks = Array.from({ length: 72 }, (_, index) => index * 5);
function Wave({ seed, progress = 0, playing = false }: { seed: string; progress?: number; playing?: boolean }) {
  return <View style={ui.wave} importantForAccessibility="no-hide-descendants">
    {buildWaveform(seed, 42).map((height, index) => {
      const active = index / 42 <= progress;
      return <View key={index} style={[ui.waveBar, playing && active && ui.waveBarPlaying, {
        height,
        opacity: active ? 1 : 0.42,
      }]} />;
    })}
  </View>;
}

type RadioChoice = { id: string; name: string; select: () => void };

const CAROUSEL_SLOT = 92;
function ContactCarousel({ choices, selectedId, previous, next }: {
  choices: RadioChoice[]; selectedId?: string;
  previous?: { name: string; select: () => void }; next?: { name: string; select: () => void };
}) {
  const { width } = useWindowDimensions();
  const listRef = React.useRef<FlatList<RadioChoice>>(null);
  const selectedIndex = Math.max(0, choices.findIndex(c => c.id === selectedId));
  const sidePad = Math.max(0, (width - CAROUSEL_SLOT) / 2);
  const scrollX = React.useRef(new Animated.Value(selectedIndex * CAROUSEL_SLOT)).current;
  const skipSyncIdRef = React.useRef<string | null>(null);
  const hasMomentumRef = React.useRef(false);
  const dragTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  React.useEffect(() => {
    if (choices.length <= 1) return;
    if (skipSyncIdRef.current && skipSyncIdRef.current === selectedId) {
      skipSyncIdRef.current = null;
      return;
    }
    listRef.current?.scrollToOffset({ offset: selectedIndex * CAROUSEL_SLOT, animated: true });
  }, [selectedId, selectedIndex, choices.length]);

  React.useEffect(() => () => {
    if (dragTimerRef.current) clearTimeout(dragTimerRef.current);
  }, []);

  const commitOffset = (offsetX: number) => {
    if (choices.length <= 1) return;
    const idx = Math.max(0, Math.min(choices.length - 1, Math.round(offsetX / CAROUSEL_SLOT)));
    const nextChoice = choices[idx];
    if (nextChoice && nextChoice.id !== selectedId) {
      skipSyncIdRef.current = nextChoice.id;
      nextChoice.select();
    }
  };

  if (choices.length <= 1) {
    return <View style={ui.carouselSingle}><Avatar name={choices[0]?.name || ''} size={108} dark /></View>;
  }

  return <View style={ui.carouselWrap}>
    <Animated.FlatList
      ref={listRef}
      horizontal
      data={choices}
      keyExtractor={item => item.id}
      showsHorizontalScrollIndicator={false}
      snapToInterval={CAROUSEL_SLOT}
      snapToAlignment="start"
      disableIntervalMomentum
      decelerationRate="fast"
      bounces={false}
      scrollEventThrottle={16}
      contentContainerStyle={{ paddingHorizontal: sidePad, alignItems: 'center' }}
      getItemLayout={(_, index) => ({ length: CAROUSEL_SLOT, offset: CAROUSEL_SLOT * index, index })}
      initialScrollIndex={selectedIndex}
      onScroll={Animated.event(
        [{ nativeEvent: { contentOffset: { x: scrollX } } }],
        { useNativeDriver: true }
      )}
      onScrollBeginDrag={() => {
        hasMomentumRef.current = false;
        if (dragTimerRef.current) clearTimeout(dragTimerRef.current);
      }}
      onMomentumScrollBegin={() => {
        hasMomentumRef.current = true;
        if (dragTimerRef.current) clearTimeout(dragTimerRef.current);
      }}
      onScrollEndDrag={e => {
        const offsetX = e.nativeEvent.contentOffset.x;
        const vx = Math.abs(e.nativeEvent.velocity?.x ?? 0);
        if (!hasMomentumRef.current && vx < 0.08) {
          if (dragTimerRef.current) clearTimeout(dragTimerRef.current);
          dragTimerRef.current = setTimeout(() => {
            if (!hasMomentumRef.current) commitOffset(offsetX);
          }, 40);
        }
      }}
      onMomentumScrollEnd={e => {
        hasMomentumRef.current = false;
        commitOffset(e.nativeEvent.contentOffset.x);
      }}
      renderItem={({ item, index }) => {
        const center = index * CAROUSEL_SLOT;
        const scale = scrollX.interpolate({
          inputRange: [center - CAROUSEL_SLOT, center, center + CAROUSEL_SLOT],
          outputRange: [0.56, 1, 0.56],
          extrapolate: 'clamp',
        });
        const opacity = scrollX.interpolate({
          inputRange: [center - CAROUSEL_SLOT, center, center + CAROUSEL_SLOT],
          outputRange: [0.55, 1, 0.55],
          extrapolate: 'clamp',
        });
        const active = item.id === selectedId;
        return <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Select ${item.name}`}
          onPress={active ? undefined : item.select}
          style={ui.carouselSlot}
        >
          <Animated.View style={[ui.carouselRing, active && ui.carouselRingActive, { opacity, transform: [{ scale }] }]}>
            <Avatar name={item.name} size={108} dark />
          </Animated.View>
        </Pressable>;
      }}
    />
    {previous && (
      <Pressable accessibilityRole="button" accessibilityLabel={`Select ${previous.name}`} onPress={previous.select} hitSlop={12} style={[ui.carouselArrow, ui.carouselArrowLeft]}>
        <Ionicons name="chevron-back" size={18} color="#9a9c95" />
      </Pressable>
    )}
    {next && (
      <Pressable accessibilityRole="button" accessibilityLabel={`Select ${next.name}`} onPress={next.select} hitSlop={12} style={[ui.carouselArrow, ui.carouselArrowRight]}>
        <Ionicons name="chevron-forward" size={18} color="#9a9c95" />
      </Pressable>
    )}
  </View>;
}

export function RelayRadio({ target, name, choices, selectedId, previous, next, receiving, onToggle, onSettings, onChat, onPing, pingBusy = false, onPeople, talkButton, latest,
  playing, progress, playbackBusy, onPlay, isTalking, isLocked, isCanceling, talkieBusy, recorder, onFinish, onCancel }: {
  target: Conversation | null; name: string; choices?: RadioChoice[]; selectedId?: string;
  previous?: { name: string; select: () => void }; next?: { name: string; select: () => void };
  receiving: boolean; onToggle: () => void; onSettings: () => void; onChat: () => void; onPing?: () => void; pingBusy?: boolean; onPeople: () => void;
  talkButton: React.ReactNode; latest: Message | null; playing: boolean; progress: number; playbackBusy: boolean;
  onPlay: () => void; isTalking: boolean; isLocked: boolean; isCanceling: boolean; talkieBusy: boolean;
  recorder: AudioRecorder; onFinish: () => void; onCancel: () => void;
}) {
  const recording = isTalking || isLocked;
  const firstName = name.split(' ')[0] || name;
  return <View style={ui.radio}>
    <ScrollView contentContainerStyle={ui.radioContent} keyboardShouldPersistTaps="handled" scrollEnabled={!recording}>
      {recording ? (
        <View style={ui.recordTopBar}>
          <View style={[ui.row, ui.grow]}>
            <Avatar name={name} size={40} dark />
            <View style={ui.grow}>
              <Text style={ui.recordTalkingTo}>Talking to</Text>
              <Text numberOfLines={1} style={ui.recordTargetName}>{name}</Text>
            </View>
          </View>
          <View style={[ui.livePill, !receiving && ui.livePillMuted]}>
            <View style={[ui.liveDot, !receiving && { backgroundColor: '#9a9c95' }]} />
            <Text style={[ui.livePillText, !receiving && { color: '#b4b5af' }]}>{receiving ? 'Live' : 'Silent'}</Text>
          </View>
        </View>
      ) : (
        <View style={ui.header}>
          <Ionicons name="pulse" size={25} color={relay.yellow} />
          <Text style={[ui.brand, ui.grow]}>Relay</Text>
          <Pressable onPress={onToggle} accessibilityRole="switch" accessibilityState={{ checked: receiving }} accessibilityLabel="Autoplay Talkies" style={[ui.autoplay, receiving && ui.autoplayOn]}>
            <Ionicons name={receiving ? 'volume-high-outline' : 'volume-mute-outline'} size={17} color={receiving ? relay.yellow : '#b4b5af'} />
            <Text style={ui.light}>{receiving ? 'Autoplay on' : 'Autoplay off'}</Text>
          </Pressable>
          <RelayIcon name="settings-outline" label="Settings" dark onPress={onSettings} />
        </View>
      )}
      {target ? <>
        {recording ? (
          <RecordingStatus recorder={recorder} firstName={firstName} locked={isLocked} canceling={isCanceling} />
        ) : (
          <View style={ui.recipient}>
            <ContactCarousel choices={choices || [{ id: target.id, name, select: () => {} }]} selectedId={selectedId ?? target.id} previous={previous} next={next} />
            <Text numberOfLines={1} style={ui.recipientName}>{name}</Text>
            <View style={ui.radioActionRow}>
              <Pressable accessibilityRole="button" style={({ pressed }) => [ui.chatLink, pressed && ui.dim]} onPress={onChat}>
                <Ionicons name="chatbubble-outline" size={16} color="#cdcdc6" /><Text style={ui.light}>Open chat</Text>
              </Pressable>
              {onPing && (
                <Pressable accessibilityRole="button" accessibilityLabel={`Ping ${name}`} disabled={pingBusy} style={({ pressed }) => [ui.chatLink, ui.pingPill, (pressed || pingBusy) && ui.dim]} onPress={onPing}>
                  <Ionicons name="flash" size={15} color={relay.yellow} /><Text style={[ui.light, { color: relay.yellow }]}>{pingBusy ? 'Pinging…' : 'Ping'}</Text>
                </Pressable>
              )}
            </View>
          </View>
        )}
        <View style={ui.centerStageWrap}>
          {recording && !isLocked && (
            <View style={ui.sideGestureWrap} pointerEvents="none">
              <View style={[ui.sideGestureCircle, isCanceling && ui.sideGestureCircleCancel]}>
                <Ionicons name="trash-outline" size={21} color={isCanceling ? '#fff' : '#b4b5af'} />
              </View>
              <Text style={[ui.sideGestureLabel, isCanceling && { color: '#f87171' }]}>Slide left{'\n'}to cancel</Text>
            </View>
          )}
          {isLocked ? (
            <View style={ui.lockedStage}>
              <Pressable accessibilityRole="button" accessibilityLabel="Discard Talkie" onPress={onCancel} style={({ pressed }) => [ui.sideGestureWrap, pressed && ui.dim]}>
                <View style={ui.sideGestureCircle}>
                  <Ionicons name="trash-outline" size={22} color="#f87171" />
                </View>
                <Text style={ui.sideGestureLabel}>Discard</Text>
              </Pressable>
              <View style={ui.lockedCenterOrb}>
                <Ionicons name="lock-closed" size={32} color="#fff" />
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel="Send Talkie" onPress={onFinish} style={({ pressed }) => [ui.sideGestureWrap, pressed && ui.dim]}>
                <View style={ui.lockedSendCircle}>
                  <Ionicons name="send" size={21} color={relay.ink} style={{ marginLeft: 2 }} />
                </View>
                <Text style={[ui.sideGestureLabel, { color: relay.yellow }]}>Send</Text>
              </Pressable>
            </View>
          ) : (
            <View style={ui.dial}>
              {recording ? (
                <View pointerEvents="none" style={[ui.dialRecordingRing, isCanceling && ui.dialRecordingRingCancel]} />
              ) : (
                <View pointerEvents="none" style={StyleSheet.absoluteFill}>
                  {ticks.map(angle => <View key={angle} style={[ui.tickTrack, { transform: [{ rotate: `${angle}deg` }] }]}><View style={[ui.tick, angle % 30 === 0 && ui.tickLong]} /></View>)}
                  <View style={ui.dialWell} />
                </View>
              )}
              {talkButton}
            </View>
          )}
          {recording && !isLocked && (
            <View style={ui.sideGestureWrap} pointerEvents="none">
              <View style={ui.sideGestureCircle}>
                <Ionicons name="lock-closed-outline" size={21} color="#b4b5af" />
              </View>
              <Text style={ui.sideGestureLabel}>Slide right{'\n'}to lock</Text>
            </View>
          )}
        </View>
        {recording ? (
          <View style={ui.recordBottomSpacer} />
        ) : latest ? <Pressable accessibilityRole="button" accessibilityLabel="Play last Talkie"
          disabled={playbackBusy || talkieBusy || recording} onPress={onPlay} style={({ pressed }) => [ui.last, playbackBusy && !playing && ui.dim, pressed && ui.dim]}>
          <View style={[ui.icon, playing ? ui.accent : ui.iconDark]}><Ionicons name={playing ? 'volume-high' : 'play'} size={19} color={playing ? relay.ink : relay.paper} /></View>
          <View style={ui.grow}>
            <View style={ui.row}><Text style={[ui.light, ui.grow]}>{playing ? 'Playing Talkie' : 'Last Talkie'}</Text>
              <Text style={ui.lightMuted}>{formatChatTime(latest.sent_at)}</Text></View>
            <Wave seed={latest.id} progress={playing ? progress : 0} playing={playing} />
          </View>
          <Text style={ui.lightMuted}>{formatDuration(latest.duration_ms ?? 0)}</Text>
        </Pressable> : (
          <View style={[ui.last, ui.lastEmpty]}>
            <View style={[ui.icon, ui.iconDark]}><Ionicons name="mic-outline" size={18} color="#7e8078" /></View>
            <Text style={ui.lightMuted}>{talkieBusy ? 'Sending Talkie…' : 'No recent Talkies'}</Text>
          </View>
        )}
      </> : <View style={ui.radioEmpty}>
        <Ionicons name="radio-outline" size={46} color={relay.yellow} />
        <Text style={ui.recipientName}>Ready to talk?</Text>
        <Text style={ui.lightMuted}>Choose someone from People to start.</Text>
        <Pressable onPress={onPeople} style={[ui.action, ui.accent]} accessibilityRole="button"><Text style={ui.actionText}>Find friends</Text></Pressable>
      </View>}
    </ScrollView>
  </View>;
}

function RecordingStatus({ recorder, firstName, locked, canceling }: {
  recorder: AudioRecorder; firstName: string; locked: boolean; canceling: boolean;
}) {
  const { durationMillis, metering } = useAudioRecorderState(recorder, 120);
  const [levels, setLevels] = React.useState<number[]>(() => Array(34).fill(5));
  React.useEffect(() => {
    if (metering === undefined) return;
    const height = Math.max(5, Math.min(54, 54 * Math.pow(10, metering / 36)));
    setLevels(previous => [...previous.slice(1), height]);
  }, [durationMillis, metering]);
  return <View style={ui.recordStatusWrap}>
    <View style={ui.recordBadgeRow}>
      <View style={[ui.recordBadgeDot, locked && { backgroundColor: relay.yellow }]} />
      <Text accessibilityLiveRegion="polite" style={[ui.recordBadgeText, locked && { color: relay.yellow }]}>
        {canceling ? 'CANCELING' : locked ? 'LOCKED' : 'RECORDING'}
      </Text>
    </View>
    <Text style={ui.timer}>{durationMillis < 1000 ? '0:00' : formatDuration(durationMillis)}</Text>
    <View style={ui.recordMeter} importantForAccessibility="no-hide-descendants">
      {levels.map((height, index) => {
        const recent = index >= levels.length - 10;
        return <View key={index} style={[ui.recordLevel, recent && ui.recordLevelHot, canceling && ui.recordLevelCancel, { height }]} />;
      })}
    </View>
    <Text accessibilityLiveRegion="polite" style={ui.recordPrompt}>
      {locked ? 'Recording locked' : canceling ? 'Release to discard' : 'Release to send'}
    </Text>
    <Text style={ui.recordSubPrompt}>
      {locked ? 'Tap Send when you are ready' : canceling ? 'Your Talkie will not be sent' : `${firstName} hears it the moment it lands`}
    </Text>
  </View>;
}

const ui = StyleSheet.create({
  canvas: { flex: 1, backgroundColor: relay.radio },
  grow: { flex: 1, minWidth: 0 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 18, paddingVertical: 10, alignSelf: 'stretch' },
  title: { fontSize: 32, letterSpacing: -1.2, fontWeight: '700', color: relay.paper },
  brand: { fontSize: 26, letterSpacing: -1, fontWeight: '700', color: relay.paper },
  icon: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: relay.soft },
  iconDark: { backgroundColor: relay.surface2, borderWidth: 1, borderColor: '#373833' },
  accent: { backgroundColor: relay.yellow },
  dim: { opacity: 0.6 },
  nav: { flexDirection: 'row', backgroundColor: relay.radio, borderTopColor: '#2e2f2b', borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 6, paddingBottom: 4 },
  navTab: { flex: 1, minHeight: 50, alignItems: 'center', justifyContent: 'center', gap: 3 },
  navIconWrap: { position: 'relative', alignItems: 'center', justifyContent: 'center' },
  navLabel: { fontSize: 11, fontWeight: '600', letterSpacing: 0.1 },
  bold: { fontWeight: '700' },
  notice: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#e05b2b', position: 'absolute', top: -1, right: -5, borderWidth: 1.5, borderColor: relay.radio },
  avatar: { backgroundColor: relay.surface2, borderWidth: 1, borderColor: '#3a3b36', alignItems: 'center', justifyContent: 'center' },
  search: { marginHorizontal: 18, marginBottom: 10, minHeight: 44, borderRadius: 14, paddingHorizontal: 13, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: relay.soft, borderWidth: 1, borderColor: relay.line },
  searchInput: { flex: 1, minWidth: 0, minHeight: 44, color: relay.paper, fontSize: 15 },
  listPad: { paddingBottom: 24 },
  emptyListContainer: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 18, paddingBottom: 40 },
  chatCard: { flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 18, paddingHorizontal: 14, paddingVertical: 12, borderRadius: 18, backgroundColor: relay.soft, borderWidth: 1, borderColor: relay.line },
  chatCardGap: { marginBottom: 10 },
  groupRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 18, paddingHorizontal: 14, paddingVertical: 11, backgroundColor: relay.soft, borderLeftWidth: 1, borderRightWidth: 1, borderColor: relay.line },
  groupRowFirst: { borderTopLeftRadius: 18, borderTopRightRadius: 18, borderTopWidth: 1 },
  groupRowLast: { borderBottomLeftRadius: 18, borderBottomRightRadius: 18, borderBottomWidth: 1, marginBottom: 6 },
  rowDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#2c2d29' },
  name: { fontSize: 16, fontWeight: '700', color: relay.paper, letterSpacing: -0.2 },
  secondary: { fontSize: 13, color: relay.muted, marginTop: 2 },
  unreadBadge: { backgroundColor: relay.yellow, minWidth: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  unreadText: { color: relay.ink, fontSize: 11, fontWeight: '800', fontVariant: ['tabular-nums'] },
  section: { color: relay.muted, fontSize: 11, fontWeight: '700', letterSpacing: 0.9, textTransform: 'uppercase', paddingHorizontal: 22, paddingTop: 14, paddingBottom: 8 },
  requestsCard: { marginHorizontal: 18, marginTop: 4, marginBottom: 8, borderRadius: 18, backgroundColor: relay.soft, borderWidth: 1, borderColor: relay.line, paddingHorizontal: 14, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 12 },
  requestsIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: relay.surface2, borderWidth: 1, borderColor: '#373833', alignItems: 'center', justifyContent: 'center' },
  requestInlineCard: { flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 18, marginBottom: 8, paddingHorizontal: 14, paddingVertical: 11, borderRadius: 18, backgroundColor: '#25241b', borderWidth: 1, borderColor: '#453e1f' },
  syncPill: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 36, paddingHorizontal: 12, borderRadius: 18, backgroundColor: relay.surface2, borderWidth: 1, borderColor: '#373833' },
  syncPillText: { color: relay.paper, fontSize: 13, fontWeight: '600' },
  syncHeroCard: { marginHorizontal: 18, marginTop: 12, borderRadius: 22, backgroundColor: relay.soft, borderWidth: 1, borderColor: relay.line, padding: 24, alignItems: 'center', gap: 10 },
  emptyCard: { marginHorizontal: 18, marginTop: 10, borderRadius: 22, backgroundColor: relay.soft, borderWidth: 1, borderColor: relay.line, padding: 24, alignItems: 'center', gap: 10 },
  emptyCardIcon: { width: 56, height: 56, borderRadius: 28, backgroundColor: relay.surface2, borderWidth: 1, borderColor: '#373833', alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
  emptyCardTitle: { fontSize: 18, fontWeight: '700', color: relay.paper, textAlign: 'center' },
  emptyCardSub: { fontSize: 13, color: relay.muted, textAlign: 'center', lineHeight: 19, marginBottom: 4 },
  pillBtn: { paddingHorizontal: 13, paddingVertical: 7, borderRadius: 999 },
  pillBtnDark: { backgroundColor: relay.surface2, borderWidth: 1, borderColor: '#373833' },
  pillBtnWarn: { backgroundColor: '#2f2b19', borderWidth: 1, borderColor: '#5c5124' },
  pillBtnInk: { color: relay.ink, fontSize: 13, fontWeight: '700' },
  pillBtnLight: { color: relay.paper, fontSize: 13, fontWeight: '600' },
  action: { minHeight: 44, borderRadius: 24, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20, flexDirection: 'row', gap: 8 },
  actionText: { color: relay.ink, fontSize: 14, fontWeight: '700' },
  radio: { flex: 1, backgroundColor: relay.radio },
  radioContent: { flexGrow: 1, alignItems: 'center', justifyContent: 'space-between', paddingBottom: 18, gap: 12 },
  autoplay: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, paddingHorizontal: 13, borderRadius: 999, backgroundColor: '#242522', borderWidth: 1, borderColor: '#353632' },
  autoplayOn: { borderColor: '#ffda3966', backgroundColor: '#2b2a20' },
  light: { color: relay.paper, fontSize: 14, fontWeight: '600' },
  lightMuted: { color: '#b4b5af', fontSize: 13, fontVariant: ['tabular-nums'] },
  recipient: { alignItems: 'center', alignSelf: 'stretch' },
  carouselSingle: { alignItems: 'center', justifyContent: 'center', height: 118 },
  carouselWrap: { width: '100%', height: 118, justifyContent: 'center', position: 'relative' },
  carouselSlot: { width: CAROUSEL_SLOT, height: 118, alignItems: 'center', justifyContent: 'center' },
  carouselRing: { padding: 3, borderRadius: 60, borderWidth: 2, borderColor: 'transparent' },
  carouselRingActive: { borderColor: '#353632' },
  carouselArrow: { position: 'absolute', top: 40, width: 34, height: 34, alignItems: 'center', justifyContent: 'center' },
  carouselArrowLeft: { left: 12 },
  carouselArrowRight: { right: 12 },
  recipientName: { color: relay.paper, fontSize: 30, letterSpacing: -0.9, fontWeight: '700', marginTop: 10 },
  chatLink: { flexDirection: 'row', gap: 6, alignItems: 'center', minHeight: 34, paddingHorizontal: 13, borderRadius: 999, backgroundColor: '#242522', borderWidth: 1, borderColor: '#353632', marginTop: 8 },
  radioActionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  pingPill: { borderColor: '#ffda3944', backgroundColor: '#29271c' },
  centerStageWrap: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', alignSelf: 'stretch', minHeight: 268, paddingHorizontal: 10 },
  dial: { width: 268, height: 268, alignItems: 'center', justifyContent: 'center' },
  tickTrack: { position: 'absolute', left: 132, width: 4, height: 268, alignItems: 'center' },
  tick: { height: 6, width: 1.5, backgroundColor: '#777971' },
  tickLong: { height: 9, backgroundColor: '#a6a89e' },
  dialWell: { position: 'absolute', top: 13, bottom: 13, left: 13, right: 13, borderRadius: 121, borderWidth: 1, borderColor: '#353632', backgroundColor: '#242522' },
  dialRecordingRing: { position: 'absolute', width: 204, height: 204, borderRadius: 102, borderWidth: 10, borderColor: '#ef444428' },
  dialRecordingRingCancel: { borderColor: '#ef444455' },
  sideGestureWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8 },
  sideGestureCircle: { width: 54, height: 54, borderRadius: 27, backgroundColor: '#242522', borderWidth: 1, borderColor: '#3a3b36', alignItems: 'center', justifyContent: 'center' },
  sideGestureCircleCancel: { backgroundColor: '#ef4444', borderColor: '#ef4444' },
  sideGestureLabel: { fontSize: 11, fontWeight: '600', color: '#9a9c95', textAlign: 'center', lineHeight: 15 },
  lockedStage: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-evenly', width: '100%', paddingHorizontal: 14 },
  lockedCenterOrb: { width: 108, height: 108, borderRadius: 54, backgroundColor: '#ef4444', borderWidth: 8, borderColor: '#ef444430', alignItems: 'center', justifyContent: 'center' },
  lockedSendCircle: { width: 58, height: 58, borderRadius: 29, backgroundColor: relay.yellow, alignItems: 'center', justifyContent: 'center' },
  recordTopBar: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 18, paddingVertical: 10, alignSelf: 'stretch' },
  recordTalkingTo: { color: '#9a9c95', fontSize: 12, fontWeight: '500' },
  recordTargetName: { color: relay.paper, fontSize: 16, fontWeight: '700' },
  livePill: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#16291b', borderWidth: 1, borderColor: '#24472d', paddingHorizontal: 11, paddingVertical: 5, borderRadius: 999 },
  livePillMuted: { backgroundColor: '#242522', borderColor: '#353632' },
  liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#22c55e' },
  livePillText: { color: '#4ade80', fontSize: 12, fontWeight: '700' },
  recordStatusWrap: { alignItems: 'center', paddingHorizontal: 22, alignSelf: 'stretch', gap: 8 },
  recordBadgeRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  recordBadgeDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#ef4444' },
  recordBadgeText: { color: '#f87171', fontSize: 12, fontWeight: '700', letterSpacing: 1.4 },
  timer: { color: relay.paper, fontSize: 64, fontWeight: '700', letterSpacing: -2.5, fontVariant: ['tabular-nums'] },
  recordMeter: { height: 56, width: '88%', flexDirection: 'row', alignItems: 'center', gap: 3, marginVertical: 4 },
  recordLevel: { flex: 1, backgroundColor: '#4c4d47', borderRadius: 2 },
  recordLevelHot: { backgroundColor: '#ef4444' },
  recordLevelCancel: { backgroundColor: '#ef4444' },
  recordPrompt: { color: relay.paper, fontSize: 18, fontWeight: '700', marginTop: 4 },
  recordSubPrompt: { color: '#9a9c95', fontSize: 13, textAlign: 'center' },
  recordBottomSpacer: { height: 62 },
  last: { flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 18, alignSelf: 'stretch', minHeight: 68, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 18, backgroundColor: '#242522', borderWidth: 1, borderColor: '#353632' },
  lastEmpty: { justifyContent: 'flex-start' },
  wave: { height: 24, flexDirection: 'row', alignItems: 'center', gap: 2 },
  waveBar: { flex: 1, borderRadius: 2, backgroundColor: relay.paper },
  waveBarPlaying: { backgroundColor: relay.yellow },
  radioEmpty: { alignItems: 'center', justifyContent: 'center', flex: 1, gap: 12, padding: 16 },
});
