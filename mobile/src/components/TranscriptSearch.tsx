import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Keyboard, Modal, Pressable, ScrollView, StatusBar, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { formatDuration } from '../utils';

export type TranscriptMatch = {
  id: string;
  sender_id: string;
  sent_at: string;
  duration_ms: number | null;
  transcript: string;
};

export type TranscriptSearchPage = {
  results: TranscriptMatch[];
  next_before: string | null;
};

type Props = {
  conversationId: string;
  titleName: string;
  myId?: string;
  relayEnabled: boolean;
  playingId: string | null;
  playProgress: number;
  playbackBlocked: boolean;
  onSearch: (conversationId: string, query: string, before?: string) => Promise<TranscriptSearchPage>;
  onClose: () => void;
  onPlay: (id: string) => void;
};

const classic = { background: '#fff', field: '#f1f3f2', ink: '#17201d', muted: '#52625b', accent: '#176354', mark: '#e0f2e9', line: '#e3e9e6' };
const dark = { background: '#191a19', field: '#2a2b27', ink: '#faf9f5', muted: '#b4b5af', accent: '#ffda39', mark: '#49401b', line: '#373932' };

function MatchText({ text, query, colors, excerpt = false }: {
  text: string; query: string; colors: typeof classic; excerpt?: boolean;
}) {
  const index = text.toLowerCase().indexOf(query.toLowerCase());
  const start = excerpt ? Math.max(0, index - 28) : 0;
  const end = excerpt ? Math.min(text.length, start + Math.max(170, index - start + query.length + 36)) : text.length;
  return (
    <Text numberOfLines={excerpt ? 3 : undefined} selectable={!excerpt} style={[ui.copy, { color: colors.ink }]}>
      {start > 0 ? '…' : ''}
      {index < 0 ? text.slice(start, end) : <>
        {text.slice(start, index)}
        <Text style={{ backgroundColor: colors.mark, fontWeight: '700' }}>{text.slice(index, index + query.length)}</Text>
        {text.slice(index + query.length, end)}
      </>}
      {end < text.length ? '…' : ''}
    </Text>
  );
}

export function TranscriptSearch({ conversationId, titleName, myId, relayEnabled, playingId, playProgress,
  playbackBlocked, onSearch, onClose, onPlay }: Props) {
  const colors = relayEnabled ? dark : classic;
  const [text, setText] = useState('');
  const [page, setPage] = useState<TranscriptSearchPage | null>(null);
  const [selected, setSelected] = useState<TranscriptMatch | null>(null);
  const [error, setError] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [retry, setRetry] = useState(0);
  const version = useRef(0);
  const query = text.trim();
  const progressWidth: `${number}%` = `${Math.max(0, Math.min(1, playProgress)) * 100}%`;

  useEffect(() => {
    const current = ++version.current;
    setPage(null);
    setError(false);
    setLoadingMore(false);
    if (query.length < 2) return;
    const timer = setTimeout(async () => {
      try {
        const result = await onSearch(conversationId, query);
        if (version.current === current) setPage(result);
      } catch {
        if (version.current === current) setError(true);
      }
    }, 300);
    return () => {
      version.current += 1;
      clearTimeout(timer);
    };
  }, [conversationId, onSearch, query, retry]);

  async function loadMore() {
    if (!page?.next_before || loadingMore) return;
    const current = version.current;
    setLoadingMore(true);
    setError(false);
    try {
      const next = await onSearch(conversationId, query, page.next_before);
      if (version.current === current) {
        setPage({ results: [...page.results, ...next.results], next_before: next.next_before });
      }
    } catch {
      if (version.current === current) setError(true);
    } finally {
      if (version.current === current) setLoadingMore(false);
    }
  }

  function back() {
    if (selected) setSelected(null);
    else onClose();
  }

  function titleFor(match: TranscriptMatch) {
    return (match.sender_id === myId ? 'You' : titleName) + ' · ' + formatDuration(match.duration_ms);
  }

  return (
    <Modal visible animationType="slide" onRequestClose={back}>
      <StatusBar barStyle={relayEnabled ? 'light-content' : 'dark-content'} />
      <SafeAreaView style={[ui.surface, { backgroundColor: colors.background }]}>
        <View style={[ui.header, { borderColor: colors.line }]}>
          <Pressable accessibilityRole="button" accessibilityLabel={selected ? 'Back to search results' : 'Close transcript search'} style={ui.icon} onPress={back}>
            <Ionicons name="chevron-back" size={24} color={colors.ink} />
          </Pressable>
          <View style={ui.grow}>
            <Text accessibilityRole="header" style={[ui.title, { color: colors.ink }]}>{selected ? 'Talkie' : 'Search transcripts'}</Text>
            <Text numberOfLines={1} style={[ui.meta, { color: colors.muted }]}>{titleName}</Text>
          </View>
        </View>

        {selected ? (
          <ScrollView contentContainerStyle={ui.detail}>
            <Text style={[ui.resultTitle, { color: colors.ink }]}>{titleFor(selected)}</Text>
            <Text style={[ui.meta, { color: colors.muted }]}>{new Date(selected.sent_at).toLocaleString()}</Text>
            <Pressable accessibilityRole="button"
              disabled={playbackBlocked || playingId !== null} onPress={() => onPlay(selected.id)}
              style={[ui.play, { backgroundColor: colors.field }, (playbackBlocked || (playingId && playingId !== selected.id)) && ui.dim]}>
              <Ionicons name={playingId === selected.id ? 'volume-high' : 'play'} size={21} color={colors.accent} />
              <Text style={[ui.resultTitle, { color: colors.accent }]}>{playingId === selected.id ? 'Playing Talkie' : 'Play original Talkie'}</Text>
            </Pressable>
            {playingId === selected.id && <View style={[ui.track, { backgroundColor: colors.field }]}>
              <View style={[ui.track, { width: progressWidth, backgroundColor: colors.accent }]} />
            </View>}
            <MatchText text={selected.transcript} query={query} colors={colors} />
          </ScrollView>
        ) : (
          <>
            <View style={[ui.field, { backgroundColor: colors.field }]}>
              <Ionicons name="search-outline" size={19} color={colors.muted} />
              <TextInput accessibilityLabel="Search transcripts in this chat" placeholder="Search words or phrases"
                placeholderTextColor={colors.muted} style={[ui.input, { color: colors.ink }]}
                value={text} maxLength={120} onChangeText={setText} returnKeyType="search" autoCorrect={false} />
              {!!text && <Pressable accessibilityRole="button" accessibilityLabel="Clear search" style={ui.icon} onPress={() => setText('')}>
                <Ionicons name="close-circle" size={19} color={colors.muted} />
              </Pressable>}
            </View>
            <FlatList
              data={page?.results ?? []}
              keyExtractor={item => item.id}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              renderItem={({ item }) => (
                <Pressable accessibilityRole="button" onPress={() => { Keyboard.dismiss(); setSelected(item); }}
                  style={[ui.result, { borderColor: colors.line }]}>
                  <Ionicons name="mic-outline" size={21} color={colors.accent} />
                  <View style={ui.grow}>
                    <View style={ui.resultTop}>
                      <Text numberOfLines={1} style={[ui.resultTitle, ui.grow, { color: colors.ink }]}>{titleFor(item)}</Text>
                      <Text style={[ui.meta, { color: colors.muted }]}>{new Date(item.sent_at).toLocaleDateString()}</Text>
                    </View>
                    <MatchText text={item.transcript} query={query} colors={colors} excerpt />
                  </View>
                  <Ionicons name="chevron-forward" size={16} color={colors.muted} />
                </Pressable>
              )}
              ListEmptyComponent={
                query.length < 2 ? <Text style={[ui.notice, { color: colors.muted }]}>Enter at least 2 characters.</Text>
                : error ? <Pressable accessibilityRole="button" onPress={() => setRetry(value => value + 1)}>
                  <Text style={[ui.notice, { color: colors.accent }]}>Search unavailable. Tap to retry.</Text>
                </Pressable>
                : page ? <Text style={[ui.notice, { color: colors.muted }]}>No Talkies match your search.</Text>
                : <ActivityIndicator style={ui.notice} color={colors.accent} accessibilityLabel="Searching transcripts" />
              }
              ListFooterComponent={page?.next_before ? (
                <Pressable accessibilityRole="button" disabled={loadingMore} onPress={loadMore}>
                  <Text style={[ui.notice, { color: colors.accent }]}>{loadingMore ? 'Loading…' : error ? 'Retry loading more' : 'Load more results'}</Text>
                </Pressable>
              ) : undefined}
            />
          </>
        )}
      </SafeAreaView>
    </Modal>
  );
}

const ui = StyleSheet.create({
  surface: { flex: 1 },
  header: { minHeight: 61, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  icon: { width: 44, height: 44, justifyContent: 'center', alignItems: 'center' },
  grow: { flex: 1, minWidth: 0 },
  title: { fontSize: 19, fontWeight: '700' },
  meta: { fontSize: 12, marginTop: 2 },
  field: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10, margin: 14, paddingLeft: 13, paddingRight: 5, borderRadius: 14 },
  input: { flex: 1, minHeight: 46, fontSize: 16 },
  result: { minHeight: 74, paddingHorizontal: 18, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  resultTop: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 },
  resultTitle: { fontSize: 15, fontWeight: '700' },
  copy: { fontSize: 15, lineHeight: 22 },
  notice: { textAlign: 'center', paddingVertical: 20, paddingHorizontal: 14, fontSize: 14 },
  detail: { padding: 20, gap: 12 },
  play: { minHeight: 52, borderRadius: 12, alignItems: 'center', flexDirection: 'row', gap: 12, paddingHorizontal: 14 },
  track: { height: 4, borderRadius: 2 },
  dim: { opacity: 0.5 },
});
