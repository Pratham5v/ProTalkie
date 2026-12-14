import React from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { styles } from '../styles';

export function PrimaryButton({
  label,
  onPress,
  disabled = false,
  busy = false,
  relayMode = false,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  busy?: boolean;
  relayMode?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled || busy}
      style={({ pressed }) => [
        styles.primary,
        relayMode && { backgroundColor: '#ffda39' },
        (disabled || busy) && styles.primaryDisabled,
        pressed && !disabled && styles.pressed,
      ]}
    >
      {busy ? <ActivityIndicator color={relayMode ? '#191a19' : '#fff'} /> : <Text style={[styles.primaryText, relayMode && { color: '#191a19' }]}>{label}</Text>}
    </Pressable>
  );
}

export function ScreenHeader({
  title,
  onBack,
  right,
  relayMode = false,
}: {
  title: string;
  onBack: () => void;
  right?: React.ReactNode;
  relayMode?: boolean;
}) {
  return (
    <View style={[styles.header, relayMode && { backgroundColor: '#141513', borderBottomColor: '#2e2f2b' }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Go back"
        onPress={onBack}
        hitSlop={12}
        style={({ pressed }) => [styles.headerCircleBtn, relayMode && { backgroundColor: '#2a2b27', borderWidth: 1, borderColor: '#373833' }, pressed && styles.pressed]}
      >
        <Ionicons name="chevron-back" size={20} color={relayMode ? '#faf9f5' : '#1b1b1b'} />
      </Pressable>
      <Text numberOfLines={1} style={[styles.headerTitle, relayMode && { color: '#faf9f5' }]}>{title}</Text>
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
