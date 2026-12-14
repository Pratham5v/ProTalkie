import React from 'react';
import { Pressable, RefreshControl, ScrollView, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { PrimaryButton, ScreenHeader } from '../components/CommonUI';
import { PersonRow } from '../components/PersonRow';
import { FriendRequest, Person } from '../types';
import { getInitials } from '../utils';
import { styles } from '../styles';

export function FriendsScreen({
  query,
  synced,
  friends,
  available,
  others,
  incomingCount,
  receiving,
  busy,
  refreshing,
  onChangeQuery,
  onBack,
  onSyncContacts,
  onShowRequests,
  onInvite,
  onRefresh,
  onPersonAction,
}: {
  query: string;
  synced: boolean;
  friends: Person[];
  available: Person[];
  others: Person[];
  incomingCount: number;
  receiving: boolean;
  busy: boolean;
  refreshing: boolean;
  onChangeQuery: (value: string) => void;
  onBack: () => void;
  onSyncContacts: () => void;
  onShowRequests: () => void;
  onInvite: () => void;
  onRefresh: () => void;
  onPersonAction: (person: Person) => void;
}) {
  return (
    <View style={styles.appCanvas}>
      <ScreenHeader
        title="Add Friends"
        onBack={onBack}
        right={
          <Pressable onPress={onSyncContacts} accessibilityLabel="Sync contacts" hitSlop={8} style={({ pressed }) => [styles.syncPillBtn, pressed && styles.pressed]}>
            <Ionicons name="sync-outline" size={15} color="#1f1f1f" />
            <Text style={styles.syncPillText}>Sync</Text>
          </Pressable>
        }
      />
      <View style={styles.friendsTopWrap}>
        <View style={styles.searchWrap}>
          <Ionicons name="search" size={17} color="#969696" />
          <TextInput style={styles.searchInput} placeholder="Search name or number" placeholderTextColor="#999" value={query} onChangeText={onChangeQuery} returnKeyType="search" />
          {query.length > 0 && (
            <Pressable hitSlop={8} onPress={() => onChangeQuery('')}>
              <Ionicons name="close-circle" size={17} color="#aaa" />
            </Pressable>
          )}
        </View>
        <View style={styles.friendsActionCard}>
          <Pressable style={({ pressed }) => [styles.friendsActionRow, styles.personDivider, pressed && styles.pressed]} onPress={onShowRequests}>
            <View style={styles.requestIcon}><Ionicons name="person-add-outline" size={18} color="#cf0808" /></View>
            <Text style={styles.shareLabel}>Friend requests</Text>
            {incomingCount > 0 && <View style={styles.requestCountPill}><Text style={styles.requestCount}>{incomingCount}</Text></View>}
            <Ionicons name="chevron-forward" size={17} color="#b5afa6" />
          </Pressable>
          <Pressable style={({ pressed }) => [styles.friendsActionRow, pressed && styles.pressed]} onPress={onInvite}>
            <View style={styles.shareCircle}><Ionicons name="share-social" size={18} color="#df0000" /></View>
            <Text style={styles.shareLabel}>Share invite link</Text>
            <Ionicons name="chevron-forward" size={17} color="#b5afa6" />
          </Pressable>
        </View>
      </View>
      {!synced ? (
        <View style={styles.contactsIntro}>
          <View style={styles.contactsIcon}><Ionicons name="people-outline" size={28} color="#d60808" /></View>
          <Text style={styles.emptyTitle}>Find people you know</Text>
          <Text style={styles.emptyDescription}>Sync your contacts to see who is already on Walkie Talkie and invite others.</Text>
          <View style={styles.syncAction}><PrimaryButton label="Sync contacts" onPress={onSyncContacts} busy={busy} /></View>
        </View>
      ) : (
        <ScrollView
          style={styles.flex}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.peopleList}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#d90909" colors={['#d90909']} />}
        >
          <Text style={styles.sectionLabel}>FRIENDS · {friends.length}</Text>
          <View style={styles.groupCard}>
            {friends.length === 0 ? (
              <Text style={styles.emptyHint}>No matching friends found.</Text>
            ) : (
              friends.map((person, idx) => (
                <PersonRow
                  key={person.phone}
                  person={person}
                  from="friends"
                  isLast={idx === friends.length - 1}
                  receiving={receiving}
                  busy={busy}
                  onPress={() => onPersonAction(person)}
                />
              ))
            )}
          </View>
          {available.length > 0 && (
            <>
              <Text style={styles.sectionLabel}>ON WALKIE TALKIE · {available.length}</Text>
              <View style={styles.groupCard}>
                {available.map((person, idx) => (
                  <PersonRow
                    key={person.phone}
                    person={person}
                    from="friends"
                    isLast={idx === available.length - 1}
                    receiving={receiving}
                    busy={busy}
                    onPress={person.relationship === 'outgoing' ? undefined : () => onPersonAction(person)}
                  />
                ))}
              </View>
            </>
          )}
          {others.length > 0 && (
            <>
              <Text style={styles.sectionLabel}>INVITE TO JOIN · {others.length}</Text>
              <View style={styles.groupCard}>
                {others.map((person, idx) => (
                  <PersonRow
                    key={person.phone}
                    person={person}
                    from="friends"
                    isLast={idx === others.length - 1}
                    receiving={receiving}
                    busy={busy}
                    onPress={() => onPersonAction(person)}
                  />
                ))}
              </View>
            </>
          )}
        </ScrollView>
      )}
    </View>
  );
}

export function RequestsScreen({
  incoming,
  outgoing,
  busy,
  refreshing,
  relayMode = false,
  resolveName,
  onBack,
  onRefresh,
  onRespond,
}: {
  incoming: FriendRequest[];
  outgoing: FriendRequest[];
  busy: boolean;
  refreshing: boolean;
  relayMode?: boolean;
  resolveName: (phone?: string, fallback?: string) => string;
  onBack: () => void;
  onRefresh: () => void;
  onRespond: (id: string, action: 'accept' | 'decline') => void;
}) {
  return (
    <View style={[styles.appCanvas, relayMode && { backgroundColor: '#141513' }]}>
      <ScreenHeader title="Friend Requests" onBack={onBack} relayMode={relayMode} />
      <ScrollView
        style={styles.flex}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.peopleList}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={relayMode ? '#ffda39' : '#d90909'} colors={[relayMode ? '#ffda39' : '#d90909']} />}
      >
        <Text style={[styles.sectionLabel, relayMode && { color: '#9a9c95' }]}>RECEIVED · {incoming.length}</Text>
        {incoming.length === 0 ? (
          <View style={[styles.emptyCard, relayMode && { backgroundColor: '#20211e', borderColor: '#32332f' }]}>
            <View style={[styles.emptyCardIcon, relayMode && { backgroundColor: '#2a2b27' }]}><Ionicons name="person-add-outline" size={22} color={relayMode ? '#ffda39' : '#c81414'} /></View>
            <Text style={[styles.emptyCardTitle, relayMode && { color: '#faf9f5' }]}>No friend requests</Text>
            <Text style={[styles.emptyCardSub, relayMode && { color: '#9a9c95' }]}>When someone adds you on Walkie Talkie, their request will show up here.</Text>
          </View>
        ) : (
          <View style={[styles.groupCard, relayMode && { backgroundColor: '#20211e', borderColor: '#32332f' }]}>
            {incoming.map((item, idx) => {
              const senderName = resolveName(item.sender?.phone, item.sender?.name);
              return (
                <View key={item.id} style={[styles.requestItem, idx < incoming.length - 1 && styles.personDivider, relayMode && idx < incoming.length - 1 && { borderBottomColor: '#2c2d29' }]}>
                  <View style={styles.requestInfo}>
                    <View style={[styles.avatar, relayMode && { backgroundColor: '#2a2b27' }]}><Text style={[styles.avatarText, relayMode && { color: '#ffda39' }]}>{getInitials(senderName)}</Text></View>
                    <View style={styles.personInfo}>
                      <Text style={[styles.personName, relayMode && { color: '#faf9f5' }]}>{senderName}</Text>
                      <Text style={[styles.mutedSmall, relayMode && { color: '#9a9c95' }]}>{item.sender?.phone}</Text>
                    </View>
                  </View>
                  <View style={styles.requestActions}>
                    <Pressable disabled={busy} style={({ pressed }) => [styles.acceptButton, relayMode && { backgroundColor: '#ffda39' }, pressed && styles.pressed]} onPress={() => onRespond(item.id, 'accept')}>
                      <Text style={[styles.acceptText, relayMode && { color: '#191a19' }]}>Accept</Text>
                    </Pressable>
                    <Pressable disabled={busy} style={({ pressed }) => [styles.declineButton, relayMode && { backgroundColor: '#2a2b27' }, pressed && styles.pressed]} onPress={() => onRespond(item.id, 'decline')}>
                      <Text style={[styles.declineText, relayMode && { color: '#faf9f5' }]}>Decline</Text>
                    </Pressable>
                  </View>
                </View>
              );
            })}
          </View>
        )}
        {outgoing.length > 0 && (
          <>
            <Text style={[styles.sectionLabel, relayMode && { color: '#9a9c95' }]}>SENT · {outgoing.length}</Text>
            <View style={[styles.groupCard, relayMode && { backgroundColor: '#20211e', borderColor: '#32332f' }]}>
              {outgoing.map((item, idx) => {
                const recipientName = resolveName(item.recipient?.phone, item.recipient?.name);
                return (
                  <View key={item.id} style={[styles.person, idx < outgoing.length - 1 && styles.personDivider, relayMode && idx < outgoing.length - 1 && { borderBottomColor: '#2c2d29' }]}>
                    <View style={[styles.avatar, relayMode && { backgroundColor: '#2a2b27' }]}><Text style={[styles.avatarText, relayMode && { color: '#ffda39' }]}>{getInitials(recipientName)}</Text></View>
                    <View style={styles.personInfo}>
                      <Text style={[styles.personName, relayMode && { color: '#faf9f5' }]}>{recipientName}</Text>
                      <Text style={[styles.mutedSmall, relayMode && { color: '#9a9c95' }]}>{item.recipient?.phone}</Text>
                    </View>
                    <View style={[styles.pendingPill, relayMode && { backgroundColor: '#2a2b27' }]}><Text style={[styles.pendingText, relayMode && { color: '#9a9c95' }]}>Pending</Text></View>
                  </View>
                );
              })}
            </View>
          </>
        )}
      </ScrollView>
    </View>
  );
}
