import React, { useCallback, useMemo, useRef } from 'react';
import { Animated, PanResponder, Text, View } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import { formatDuration } from '../utils';
import { styles } from '../styles';

export type AudioRecorder = ReturnType<typeof useAudioRecorder>;

export const RecordingBanner = React.memo(function RecordingBanner({
  recorder,
  isLocked,
  isCanceling,
}: {
  recorder: AudioRecorder;
  isLocked: boolean;
  isCanceling: boolean;
}) {
  const state = useAudioRecorderState(recorder, 250);
  return (
    <View style={[styles.recordingBanner, isCanceling && styles.recordingBannerCancel]}>
      <View style={[styles.recordingDot, isCanceling && styles.recordingDotCancel]} />
      <Text style={[styles.recordingBannerText, isCanceling && styles.recordingBannerTextCancel]}>
        {isCanceling
          ? 'Release to cancel Talkie'
          : isLocked
            ? `Locked · ${formatDuration(state.durationMillis)}`
            : `Recording Talkie · ${formatDuration(state.durationMillis)} · Release to send`}
      </Text>
    </View>
  );
});

export const RecordingDockSubtitle = React.memo(function RecordingDockSubtitle({
  recorder,
  isLocked,
  isCanceling,
}: {
  recorder: AudioRecorder;
  isLocked: boolean;
  isCanceling: boolean;
}) {
  const state = useAudioRecorderState(recorder, 250);
  return (
    <Text style={[styles.talkSubtitle, isCanceling && styles.talkSubtitleCancel]}>
      {isCanceling
        ? 'Release to cancel'
        : isLocked
          ? `Locked · ${formatDuration(state.durationMillis)}`
          : `${Math.floor(state.durationMillis / 1000)}s · Release to send`}
    </Text>
  );
});

type HoldToTalkProps = {
  compact?: boolean;
  disabled?: boolean;
  isTalking: boolean;
  isBusy: boolean;
  isCanceling: boolean;
  onStart: () => void;
  onFinish: () => void;
  onCancel: () => void;
  onLock: () => void;
  onCancelIntent: (canceling: boolean) => void;
};

export const HoldToTalkButton = React.memo(function HoldToTalkButton({
  compact = false,
  disabled = false,
  isTalking,
  isBusy,
  isCanceling,
  onStart,
  onFinish,
  onCancel,
  onLock,
  onCancelIntent,
}: HoldToTalkProps) {
  const dragX = useRef(new Animated.Value(0)).current;
  const settledRef = useRef(false);
  const cancelIntentRef = useRef(false);
  const cbRef = useRef({ onStart, onFinish, onCancel, onLock, onCancelIntent, disabled, compact });
  cbRef.current = { onStart, onFinish, onCancel, onLock, onCancelIntent, disabled, compact };

  const resetGesture = useCallback(() => {
    cancelIntentRef.current = false;
    cbRef.current.onCancelIntent(false);
    Animated.spring(dragX, { toValue: 0, useNativeDriver: true, friction: 7, tension: 120 }).start();
  }, [dragX]);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => !cbRef.current.disabled,
        onMoveShouldSetPanResponder: () => !cbRef.current.disabled,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => {
          if (cbRef.current.disabled) return;
          settledRef.current = false;
          cancelIntentRef.current = false;
          cbRef.current.onCancelIntent(false);
          cbRef.current.onStart();
        },
        onPanResponderMove: (_, g) => {
          if (settledRef.current || cbRef.current.disabled) return;
          const maxRight = cbRef.current.compact ? 36 : 64;
          const clampedX = Math.max(-88, Math.min(maxRight, g.dx));
          dragX.setValue(clampedX);

          const nextCancel = g.dx < -24;
          if (nextCancel !== cancelIntentRef.current) {
            cancelIntentRef.current = nextCancel;
            cbRef.current.onCancelIntent(nextCancel);
          }

          if (g.dx <= -72) {
            settledRef.current = true;
            resetGesture();
            cbRef.current.onCancel();
            return;
          }

          const lockTriggered = cbRef.current.compact
            ? g.dx >= 26 || g.dy <= -38
            : g.dx >= 50;
          if (lockTriggered) {
            settledRef.current = true;
            resetGesture();
            cbRef.current.onLock();
          }
        },
        onPanResponderRelease: () => {
          const shouldCancel = cancelIntentRef.current;
          const alreadySettled = settledRef.current;
          settledRef.current = true;
          resetGesture();
          if (alreadySettled) return;
          if (shouldCancel) cbRef.current.onCancel();
          else cbRef.current.onFinish();
        },
        onPanResponderTerminate: () => {
          const alreadySettled = settledRef.current;
          settledRef.current = true;
          resetGesture();
          if (!alreadySettled) cbRef.current.onCancel();
        },
      }),
    [dragX, resetGesture]
  );

  return (
    <Animated.View
      {...panResponder.panHandlers}
      accessibilityRole="button"
      accessibilityLabel="Hold to talk"
      style={[
        compact ? styles.talkCompact : styles.talkMain,
        isTalking && !isCanceling && styles.talkRecording,
        isTalking && isCanceling && styles.talkCanceling,
        isBusy && styles.talkDisabled,
        { transform: [{ translateX: dragX }] },
      ]}
    >
      {isTalking && isCanceling ? (
        <Ionicons name="trash-outline" size={compact ? 22 : 32} color="#fff" />
      ) : compact ? (
        <MaterialCommunityIcons name="radio-handheld" size={22} color="#fff" />
      ) : (
        <Ionicons name="mic-outline" size={34} color="#fff" />
      )}
    </Animated.View>
  );
});
