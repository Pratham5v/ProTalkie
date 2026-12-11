import React from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { styles } from '../styles';

export function PrimaryButton({
  label,
  onPress,
  disabled = false,
  busy = false,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  busy?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled || busy}
      style={({ pressed }) => [styles.primary, (disabled || busy) && styles.primaryDisabled, pressed && !disabled && styles.pressed]}
    >
      {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryText}>{label}</Text>}
    </Pressable>
  );
}

export function ScreenHeader({
  title,
  onBack,
  right,
}: {
  title: string;
  onBack: () => void;
  right?: React.ReactNode;
}) {
  return (
    <View style={styles.header}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Go back"
        onPress={onBack}
        hitSlop={12}
        style={({ pressed }) => [styles.headerCircleBtn, pressed && styles.pressed]}
      >
        <Ionicons name="chevron-back" size={20} color="#1b1b1b" />
      </Pressable>
      <Text numberOfLines={1} style={styles.headerTitle}>{title}</Text>
      <View style={[styles.headerSide, styles.alignRight]}>{right}</View>
    </View>
  );
}

export function OnboardingSteps({ step }: { step: 1 | 2 | 3 }) {
  return (
    <View style={styles.stepBar}>
      {[1, 2, 3].map(n => (
        <View key={n} style={[styles.stepSegment, n <= step && styles.stepSegmentActive]} />
      ))}
    </View>
  );
}
