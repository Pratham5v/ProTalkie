import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { PrimaryButton, ScreenHeader } from '../components/CommonUI';
import {
  QuietModeConfig,
  formatMinutes12h,
  getDaysSummary,
  getQuietDurationSummary,
  isQuietActiveNow,
} from '../quietMode';
import { relay } from './RelayScreens';

const WEEKDAYS = [
  { day: 1, short: 'M', label: 'Monday' },
  { day: 2, short: 'T', label: 'Tuesday' },
  { day: 3, short: 'W', label: 'Wednesday' },
  { day: 4, short: 'T', label: 'Thursday' },
  { day: 5, short: 'F', label: 'Friday' },
  { day: 6, short: 'S', label: 'Saturday' },
  { day: 0, short: 'S', label: 'Sunday' },
];

const FROM_PRESETS = [18 * 60, 20 * 60, 21 * 60, 22 * 60, 23 * 60];
const TO_PRESETS = [6 * 60, 7 * 60, 8 * 60, 9 * 60, 10 * 60];

export function QuietModeScreen({
  config,
  relayMode,
  onBack,
  onSave,
}: {
  config: QuietModeConfig;
  relayMode: boolean;
  onBack: () => void;
  onSave: (next: QuietModeConfig) => void;
}) {
  const [draft, setDraft] = useState<QuietModeConfig>(config);
  const [editingField, setEditingField] = useState<'start' | 'end' | null>('start');

  const activeNow = useMemo(() => isQuietActiveNow(draft), [draft]);
  const summary = useMemo(
    () => getQuietDurationSummary(draft.startMinutes, draft.endMinutes),
    [draft.startMinutes, draft.endMinutes]
  );

  const palette = relayMode
    ? {
        bg: relay.radio,
        card: relay.soft,
        surface: relay.surface2,
        border: relay.line,
        text: relay.paper,
        muted: relay.muted,
        accent: relay.yellow,
        accentText: relay.ink,
        liveBg: '#1c2b20',
        liveText: '#6ee7b7',
        quietBar: '#141513',
        quietBarBorder: '#373833',
        infoBg: '#20211e',
        switchOff: '#3a3b36',
      }
    : {
        bg: '#fdfbf9',
        card: '#ffffff',
        surface: '#f3efe9',
        border: '#ece6dd',
        text: '#161616',
        muted: '#78726a',
        accent: '#191a19',
        accentText: '#ffffff',
        liveBg: '#e7f4ea',
        liveText: '#15803d',
        quietBar: '#191a19',
        quietBarBorder: '#191a19',
        infoBg: '#f3efe9',
        switchOff: '#d4d0c8',
      };

  const adjustTime = (field: 'start' | 'end', deltaMinutes: number) => {
    setDraft(prev => {
      const current = field === 'start' ? prev.startMinutes : prev.endMinutes;
      const next = ((current + deltaMinutes) % 1440 + 1440) % 1440;
      return field === 'start' ? { ...prev, startMinutes: next } : { ...prev, endMinutes: next };
    });
  };

  const toggleDay = (day: number) => {
    setDraft(prev => {
      const exists = prev.days.includes(day);
      if (exists && prev.days.length === 1) return prev;
      const days = exists ? prev.days.filter(d => d !== day) : [...prev.days, day];
      return { ...prev, days };
    });
  };

  const renderTimeline = () => {
    const startPct = (draft.startMinutes / 1440) * 100;
    const endPct = (draft.endMinutes / 1440) * 100;
    const overnight = draft.startMinutes >= draft.endMinutes;

    return (
      <View style={s.timelineWrap}>
        <View style={[s.timelineBar, { backgroundColor: palette.liveBg, borderColor: palette.border }]}>
          {draft.startMinutes === draft.endMinutes ? (
            <View style={[s.timelineQuietSeg, { flex: 1, backgroundColor: palette.quietBar }]}>
              <Text style={s.timelineQuietText}>Quiet · 24h</Text>
            </View>
          ) : overnight ? (
            <>
              <View style={[s.timelineQuietSeg, { width: `${endPct}%`, backgroundColor: palette.quietBar }]}>
                {endPct >= 16 && <Text style={s.timelineQuietText}>Quiet</Text>}
              </View>
              <View style={[s.timelineLiveSeg, { width: `${Math.max(0, startPct - endPct)}%`, backgroundColor: palette.liveBg }]}>
                {startPct - endPct >= 18 && (
                  <Text style={[s.timelineLiveText, { color: palette.liveText }]}>{summary.liveLabel}</Text>
                )}
              </View>
              <View style={[s.timelineQuietSeg, { width: `${100 - startPct}%`, backgroundColor: palette.quietBar }]}>
                {100 - startPct >= 16 && <Text style={s.timelineQuietText}>Quiet</Text>}
              </View>
            </>
          ) : (
            <>
              <View style={[s.timelineLiveSeg, { width: `${startPct}%`, backgroundColor: palette.liveBg }]}>
                {startPct >= 18 && <Text style={[s.timelineLiveText, { color: palette.liveText }]}>Live</Text>}
              </View>
              <View style={[s.timelineQuietSeg, { width: `${endPct - startPct}%`, backgroundColor: palette.quietBar }]}>
                {endPct - startPct >= 18 && <Text style={s.timelineQuietText}>Quiet</Text>}
              </View>
              <View style={[s.timelineLiveSeg, { width: `${100 - endPct}%`, backgroundColor: palette.liveBg }]}>
                {100 - endPct >= 18 && <Text style={[s.timelineLiveText, { color: palette.liveText }]}>Live</Text>}
              </View>
            </>
          )}
        </View>
        <View style={s.timelineTicks}>
          {['12 AM', '6 AM', '12 PM', '6 PM', '12 AM'].map((label, idx) => (
            <Text key={idx} style={[s.timelineTickText, { color: palette.muted }]}>{label}</Text>
          ))}
        </View>
      </View>
    );
  };

  return (
    <View style={[s.root, { backgroundColor: palette.bg }]}>
      <ScreenHeader
        title="Quiet Mode"
        onBack={onBack}
        relayMode={relayMode}
        right={
          <View style={[s.statusPill, { backgroundColor: activeNow ? palette.accent : palette.surface, borderColor: palette.border }]}>
            <View style={[s.statusDot, { backgroundColor: activeNow ? (relayMode ? relay.ink : '#fff') : palette.muted }]} />
            <Text style={[s.statusPillText, { color: activeNow ? palette.accentText : palette.muted }]}>
              {activeNow ? 'Quiet' : draft.enabled ? 'Live' : 'Off'}
            </Text>
          </View>
        }
      />

      <ScrollView style={s.flex} contentContainerStyle={s.body} showsVerticalScrollIndicator={false}>
        <View style={[s.card, { backgroundColor: palette.card, borderColor: palette.border }]}>
          <View style={s.heroRow}>
            <View style={[s.moonBadge, { backgroundColor: draft.enabled ? palette.accent : palette.surface }]}>
              <Ionicons name={draft.enabled ? 'moon' : 'moon-outline'} size={21} color={draft.enabled ? palette.accentText : palette.muted} />
            </View>
            <View style={s.flex}>
              <Text style={[s.cardTitle, { color: palette.text }]}>Quiet Mode</Text>
              <Text style={[s.cardSub, { color: palette.muted }]}>
                Talkies arrive silently in your chats instead of playing out loud.
              </Text>
            </View>
            <Switch
              accessibilityLabel="Enable Quiet Mode"
              value={draft.enabled}
              onValueChange={enabled => setDraft(prev => ({ ...prev, enabled }))}
              trackColor={{ false: palette.switchOff, true: relayMode ? relay.yellow : '#16a34a' }}
              thumbColor="#ffffff"
            />
          </View>

          {draft.enabled && (
            <View style={[s.modeSegmentWrap, { backgroundColor: palette.surface, borderColor: palette.border }]}>
              <Pressable
                accessibilityRole="button"
                onPress={() => setDraft(prev => ({ ...prev, scheduled: true }))}
                style={[s.modeSegmentBtn, draft.scheduled && { backgroundColor: palette.accent }]}
              >
                <Ionicons name="time-outline" size={15} color={draft.scheduled ? palette.accentText : palette.muted} />
                <Text style={[s.modeSegmentText, { color: draft.scheduled ? palette.accentText : palette.muted }]}>Scheduled</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => setDraft(prev => ({ ...prev, scheduled: false }))}
                style={[s.modeSegmentBtn, !draft.scheduled && { backgroundColor: palette.accent }]}
              >
                <Ionicons name="moon-outline" size={15} color={!draft.scheduled ? palette.accentText : palette.muted} />
                <Text style={[s.modeSegmentText, { color: !draft.scheduled ? palette.accentText : palette.muted }]}>Always on</Text>
              </Pressable>
            </View>
          )}

          {draft.enabled && draft.scheduled && (
            <>
              {renderTimeline()}

              <View style={s.timePairRow}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setEditingField(prev => (prev === 'start' ? null : 'start'))}
                  style={[
                    s.timeBox,
                    { backgroundColor: palette.surface, borderColor: editingField === 'start' ? palette.accent : palette.border },
                  ]}
                >
                  <Text style={[s.timeBoxLabel, { color: palette.muted }]}>From</Text>
                  <Text style={[s.timeBoxValue, { color: palette.text }]}>{formatMinutes12h(draft.startMinutes)}</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setEditingField(prev => (prev === 'end' ? null : 'end'))}
                  style={[
                    s.timeBox,
                    { backgroundColor: palette.surface, borderColor: editingField === 'end' ? palette.accent : palette.border },
                  ]}
                >
                  <Text style={[s.timeBoxLabel, { color: palette.muted }]}>To</Text>
                  <Text style={[s.timeBoxValue, { color: palette.text }]}>{formatMinutes12h(draft.endMinutes)}</Text>
                </Pressable>
              </View>

              {editingField && (
                <View style={[s.adjusterCard, { backgroundColor: palette.surface, borderColor: palette.border }]}>
                  <View style={s.adjusterHeader}>
                    <Text style={[s.adjusterTitle, { color: palette.text }]}>
                      Adjust {editingField === 'start' ? 'Start Time' : 'End Time'}
                    </Text>
                    <View style={s.stepperRow}>
                      {[
                        { label: '-1h', delta: -60 },
                        { label: '-15m', delta: -15 },
                        { label: '+15m', delta: 15 },
                        { label: '+1h', delta: 60 },
                      ].map(step => (
                        <Pressable
                          key={step.label}
                          onPress={() => adjustTime(editingField, step.delta)}
                          style={({ pressed }) => [s.stepChip, { backgroundColor: palette.card, borderColor: palette.border }, pressed && s.dim]}
                        >
                          <Text style={[s.stepChipText, { color: palette.text }]}>{step.label}</Text>
                        </Pressable>
                      ))}
                    </View>
                  </View>
                  <View style={s.presetRow}>
                    {(editingField === 'start' ? FROM_PRESETS : TO_PRESETS).map(mins => {
                      const current = editingField === 'start' ? draft.startMinutes : draft.endMinutes;
                      const selected = current === mins;
                      return (
                        <Pressable
                          key={mins}
                          onPress={() => setDraft(prev => (editingField === 'start' ? { ...prev, startMinutes: mins } : { ...prev, endMinutes: mins }))}
                          style={[
                            s.presetChip,
                            { backgroundColor: selected ? palette.accent : palette.card, borderColor: selected ? palette.accent : palette.border },
                          ]}
                        >
                          <Text style={[s.presetChipText, { color: selected ? palette.accentText : palette.muted }]}>
                            {formatMinutes12h(mins)}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              )}

              <View style={s.durationRow}>
                <Ionicons name="time-outline" size={15} color={palette.muted} />
                <Text style={[s.durationText, { color: palette.muted }]}>{summary.durationLabel}</Text>
              </View>

              <View style={s.daysHeaderRow}>
                <Text style={[s.daysSummary, { color: palette.text }]}>{getDaysSummary(draft.days)}</Text>
                <View style={s.dayQuickRow}>
                  {[
                    { label: 'All', days: [0, 1, 2, 3, 4, 5, 6] },
                    { label: 'Weekdays', days: [1, 2, 3, 4, 5] },
                    { label: 'Weekends', days: [0, 6] },
                  ].map(preset => (
                    <Pressable key={preset.label} onPress={() => setDraft(prev => ({ ...prev, days: preset.days }))}>
                      <Text style={[s.dayQuickText, { color: relayMode ? relay.yellow : '#dc0909' }]}>{preset.label}</Text>
                    </Pressable>
                  ))}
                </View>
              </View>

              <View style={s.daysRow}>
                {WEEKDAYS.map(item => {
                  const selected = draft.days.includes(item.day);
                  return (
                    <Pressable
                      key={item.day}
                      accessibilityRole="button"
                      accessibilityLabel={`${item.label}, ${selected ? 'selected' : 'not selected'}`}
                      onPress={() => toggleDay(item.day)}
                      style={[
                        s.dayCircle,
                        {
                          backgroundColor: selected ? palette.accent : palette.surface,
                          borderColor: selected ? palette.accent : palette.border,
                        },
                      ]}
                    >
                      <Text style={[s.dayCircleText, { color: selected ? palette.accentText : palette.muted }]}>{item.short}</Text>
                    </Pressable>
                  );
                })}
              </View>
            </>
          )}
        </View>

        <View style={[s.card, { backgroundColor: palette.card, borderColor: palette.border }]}>
          <View style={s.optionRow}>
            <View style={[s.optionIcon, { backgroundColor: palette.surface }]}>
              <Ionicons name="pulse-outline" size={18} color={relayMode ? relay.yellow : '#16a34a'} />
            </View>
            <View style={s.flex}>
              <Text style={[s.optionTitle, { color: palette.text }]}>Silence radio chirp</Text>
              <Text style={[s.optionSub, { color: palette.muted }]}>Mute squelch tones while Quiet Mode is active</Text>
            </View>
            <Switch
              accessibilityLabel="Silence radio chirp"
              value={draft.silenceChirp}
              onValueChange={silenceChirp => setDraft(prev => ({ ...prev, silenceChirp }))}
              trackColor={{ false: palette.switchOff, true: relayMode ? relay.yellow : '#16a34a' }}
              thumbColor="#ffffff"
            />
          </View>
        </View>

        <View style={[s.infoCard, { backgroundColor: palette.infoBg, borderColor: palette.border }]}>
          <Ionicons name="information-circle-outline" size={19} color={palette.muted} style={{ marginTop: 1 }} />
          <Text style={[s.infoText, { color: palette.muted }]}>
            Talkies still land in your chats during quiet hours. Open any conversation and tap play whenever you are ready.
          </Text>
        </View>
      </ScrollView>

      <View style={[s.bottomBar, { backgroundColor: palette.bg, borderTopColor: palette.border }]}>
        <PrimaryButton
          label={draft.enabled ? (draft.scheduled ? 'Save schedule' : 'Enable Quiet Mode') : 'Save Quiet Mode'}
          onPress={() => onSave(draft)}
          relayMode={relayMode}
        />
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1, minWidth: 0 },
  dim: { opacity: 0.6 },
  body: { paddingHorizontal: 18, paddingTop: 10, paddingBottom: 24, gap: 14 },
  statusPill: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 11, paddingVertical: 6, borderRadius: 999, borderWidth: 1 },
  statusDot: { width: 7, height: 7, borderRadius: 4 },
  statusPillText: { fontSize: 12, fontWeight: '700' },
  card: { borderRadius: 20, borderWidth: 1, padding: 16, gap: 14 },
  heroRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  moonBadge: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
  cardTitle: { fontSize: 17, fontWeight: '700' },
  cardSub: { fontSize: 13, lineHeight: 18, marginTop: 2 },
  modeSegmentWrap: { flexDirection: 'row', borderRadius: 14, borderWidth: 1, padding: 4, gap: 4 },
  modeSegmentBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 36, borderRadius: 10 },
  modeSegmentText: { fontSize: 13, fontWeight: '700' },
  timelineWrap: { gap: 6 },
  timelineBar: { height: 34, borderRadius: 10, borderWidth: 1, flexDirection: 'row', overflow: 'hidden' },
  timelineQuietSeg: { height: '100%', alignItems: 'center', justifyContent: 'center' },
  timelineLiveSeg: { height: '100%', alignItems: 'center', justifyContent: 'center' },
  timelineQuietText: { color: '#faf9f5', fontSize: 11, fontWeight: '700' },
  timelineLiveText: { fontSize: 11, fontWeight: '700' },
  timelineTicks: { flexDirection: 'row', justifyContent: 'space-between' },
  timelineTickText: { fontSize: 11, fontWeight: '500', fontVariant: ['tabular-nums'] },
  timePairRow: { flexDirection: 'row', gap: 10 },
  timeBox: { flex: 1, borderRadius: 14, borderWidth: 1.5, paddingHorizontal: 14, paddingVertical: 12, gap: 4 },
  timeBoxLabel: { fontSize: 12, fontWeight: '600' },
  timeBoxValue: { fontSize: 22, fontWeight: '800', letterSpacing: -0.5, fontVariant: ['tabular-nums'] },
  adjusterCard: { borderRadius: 14, borderWidth: 1, padding: 12, gap: 10 },
  adjusterHeader: { gap: 8 },
  adjusterTitle: { fontSize: 12, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.6 },
  stepperRow: { flexDirection: 'row', gap: 8 },
  stepChip: { flex: 1, height: 34, borderRadius: 10, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  stepChipText: { fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },
  presetRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  presetChip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, borderWidth: 1 },
  presetChipText: { fontSize: 12, fontWeight: '600', fontVariant: ['tabular-nums'] },
  durationRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  durationText: { fontSize: 13, fontWeight: '500' },
  daysHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  daysSummary: { fontSize: 14, fontWeight: '700' },
  dayQuickRow: { flexDirection: 'row', gap: 12 },
  dayQuickText: { fontSize: 12, fontWeight: '700' },
  daysRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 6 },
  dayCircle: { width: 38, height: 38, borderRadius: 19, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  dayCircleText: { fontSize: 13, fontWeight: '700' },
  optionRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  optionIcon: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  optionTitle: { fontSize: 15, fontWeight: '700' },
  optionSub: { fontSize: 12, marginTop: 2 },
  infoCard: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, borderRadius: 16, borderWidth: 1, padding: 14 },
  infoText: { flex: 1, fontSize: 13, lineHeight: 19 },
  bottomBar: { paddingHorizontal: 18, paddingTop: 10, paddingBottom: 14, borderTopWidth: 1 },
});
