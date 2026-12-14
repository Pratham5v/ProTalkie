import React from 'react';
import { Keyboard, Pressable, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { OnboardingSteps, PrimaryButton, ScreenHeader } from '../components/CommonUI';
import { Contact } from '../types';
import { getInitials } from '../utils';
import { styles } from '../styles';
import { QuietModeConfig, getQuietSubtitle, isQuietActiveNow } from '../quietMode';

export function PhoneScreen({
  country,
  number,
  busy,
  onChangeNumber,
  onOpenCountryPicker,
  onBack,
  onSendOtp,
  onDemoLogin,
}: {
  country: { flag: string; name: string; code: string };
  number: string;
  busy: boolean;
  onChangeNumber: (value: string) => void;
  onOpenCountryPicker: () => void;
  onBack: () => void;
  onSendOtp: () => void;
  onDemoLogin: () => void;
}) {
  return (
    <>
      <ScreenHeader
        title=""
        onBack={() => { Keyboard.dismiss(); onBack(); }}
        right={<View style={styles.headerBrand}><MaterialCommunityIcons name="radio-handheld" size={17} color="#dc0909" /></View>}
      />
      <View style={styles.authScreen}>
        <OnboardingSteps step={1} />
        <ScrollView style={styles.flex} contentContainerStyle={styles.authBody} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <View style={styles.stepPill}><Text style={styles.stepPillText}>STEP 1 OF 3</Text></View>
          <Text style={styles.authHeading}>Verify your{'\n'}mobile number</Text>
          <Text style={styles.authDescription}>Enter your phone number to continue with SMS verification or try instant demo sign in.</Text>
          <Text style={styles.fieldLabel}>PHONE NUMBER</Text>
          <View style={styles.phoneField}>
            <Pressable accessibilityLabel="Choose country code" style={styles.countryButton} onPress={onOpenCountryPicker}>
              <Text style={styles.countryFlag}>{country.flag}</Text>
              <Text style={styles.countryCode}>{country.code}</Text>
              <Ionicons name="chevron-down" size={14} color="#666" />
            </Pressable>
            <TextInput
              style={styles.phoneInput}
              placeholder="Enter your number"
              placeholderTextColor="#a4a4a4"
              value={number}
              onChangeText={onChangeNumber}
              keyboardType="phone-pad"
              autoComplete="tel"
              returnKeyType="done"
              onSubmitEditing={() => { if (number.trim().length > 0 && !busy) onSendOtp(); }}
            />
            {number.length > 0 && (
              <Pressable accessibilityLabel="Clear number" hitSlop={8} style={styles.clearPhoneBtn} onPress={() => onChangeNumber('')}>
                <Ionicons name="close-circle" size={18} color="#aaa" />
              </Pressable>
            )}
          </View>
          <View style={styles.privateHint}>
            <Ionicons name="lock-closed-outline" size={15} color="#777" />
            <Text style={styles.helper}>Your number is used to identify your account and find friends.</Text>
          </View>
        </ScrollView>
        <View style={styles.bottom}>
          <PrimaryButton label="Continue" onPress={onSendOtp} disabled={number.trim().length === 0} busy={busy} />
          <Pressable
            style={({ pressed }) => [styles.demoCardBtn, number.trim().length === 0 && styles.demoCardBtnDisabled, pressed && number.trim().length > 0 && styles.pressed]}
            disabled={busy || number.trim().length === 0}
            onPress={onDemoLogin}
          >
            <Ionicons name="flask-outline" size={17} color={number.trim().length === 0 ? '#aaa' : '#c80a0a'} />
            <View style={styles.flex}>
              <Text style={[styles.demoOptionText, number.trim().length === 0 && { color: '#aaa' }]}>Demo sign in</Text>
              <Text style={styles.demoOptionHint}>No SMS required · Use code 1234</Text>
            </View>
            <Ionicons name="chevron-forward" size={16} color={number.trim().length === 0 ? '#ccc' : '#c80a0a'} />
          </Pressable>
        </View>
      </View>
    </>
  );
}

export function OtpScreen({
  isDemo,
  phone,
  otp,
  otpLength,
  countdown,
  busy,
  otpInputRef,
  onChangeOtp,
  onResend,
  onVerify,
  onEditPhone,
}: {
  isDemo: boolean;
  phone: string;
  otp: string;
  otpLength: number;
  countdown: number;
  busy: boolean;
  otpInputRef: React.RefObject<React.ComponentRef<typeof TextInput> | null>;
  onChangeOtp: (value: string) => void;
  onResend: () => void;
  onVerify: () => void;
  onEditPhone: () => void;
}) {
  return (
    <>
      <ScreenHeader
        title=""
        onBack={() => { Keyboard.dismiss(); onEditPhone(); }}
        right={<View style={styles.headerBrand}><MaterialCommunityIcons name="radio-handheld" size={17} color="#dc0909" /></View>}
      />
      <View style={styles.authScreen}>
        <OnboardingSteps step={2} />
        <ScrollView style={styles.flex} contentContainerStyle={styles.authBody} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <View style={styles.stepPill}><Text style={styles.stepPillText}>STEP 2 OF 3</Text></View>
          <Text style={styles.authHeading}>Enter your{'\n'}verification code</Text>
          <Text style={styles.authDescription}>{isDemo ? 'Enter the 4-digit demo code for ' : 'We sent a 6-digit code to '}<Text style={styles.strong}>{phone}</Text></Text>
          <Pressable style={styles.otpRow} onPress={() => otpInputRef.current?.focus()}>
            {Array.from({ length: otpLength }).map((_, i) => (
              <View key={i} style={[styles.otpBox, !!otp[i] && styles.otpFilled, i === otp.length && styles.otpActive]}>
                <Text style={styles.otpDigit}>{otp[i] || ''}</Text>
              </View>
            ))}
          </Pressable>
          <TextInput
            ref={otpInputRef}
            style={styles.hiddenInput}
            value={otp}
            onChangeText={value => onChangeOtp(value.replace(/\D/g, '').slice(0, otpLength))}
            keyboardType="number-pad"
            textContentType="oneTimeCode"
            autoComplete="sms-otp"
            maxLength={otpLength}
            accessibilityLabel="Verification code"
          />
          {!isDemo && (
            <Pressable style={({ pressed }) => [styles.resendBtn, pressed && countdown <= 0 && styles.pressed]} disabled={countdown > 0 || busy} onPress={onResend}>
              <Ionicons name="refresh" size={14} color={countdown > 0 ? '#999' : '#d60808'} />
              <Text style={[styles.resend, countdown <= 0 && styles.resendReady]}>{countdown > 0 ? 'Resend code in ' + countdown + 's' : 'Resend code'}</Text>
            </Pressable>
          )}
        </ScrollView>
        <View style={styles.bottom}>
          <Pressable style={({ pressed }) => pressed && styles.pressed} onPress={() => { Keyboard.dismiss(); onEditPhone(); }}>
            <Text style={styles.editPhone}>Edit phone number</Text>
          </Pressable>
          <PrimaryButton label="Verify & continue" onPress={onVerify} disabled={otp.length !== otpLength} busy={busy} />
        </View>
      </View>
    </>
  );
}

export function ProfileScreen({
  me,
  profileName,
  profileReturn,
  receiving,
  chirpEnabled,
  busy,
  onChangeName,
  onBack,
  onSave,
  onToggleReceiving,
  onToggleChirp,
  onSendTestNotification,
  onSignOut,
  relayEnabled,
  onToggleRelay,
  quietMode,
  onOpenQuietMode,
}: {
  me: Contact | null;
  profileName: string;
  profileReturn: 'chats' | 'friends' | null;
  receiving: boolean;
  chirpEnabled: boolean;
  busy: boolean;
  onChangeName: (value: string) => void;
  onBack: () => void;
  onSave: () => void;
  onToggleReceiving: () => void;
  onToggleChirp: () => void;
  onSendTestNotification: () => void;
  onSignOut: () => void;
  relayEnabled: boolean;
  onToggleRelay: (value: boolean) => void;
  quietMode: QuietModeConfig;
  onOpenQuietMode: () => void;
}) {
  const isRelay = Boolean(relayEnabled && profileReturn);
  const quietNow = isQuietActiveNow(quietMode);
  return (
    <>
      {profileReturn ? (
        <ScreenHeader
          title="Profile & Settings"
          onBack={onBack}
          relayMode={isRelay}
          right={
            <View style={[styles.headerBrand, isRelay && { backgroundColor: '#ffda39' }]}>
              {isRelay ? <Ionicons name="pulse" size={17} color="#191a19" /> : <MaterialCommunityIcons name="radio-handheld" size={17} color="#dc0909" />}
            </View>
          }
        />
      ) : (
        <View style={styles.header}>
          <View style={styles.headerSide} />
          <View style={styles.headerSide} />
          <View style={[styles.headerSide, styles.alignRight]}>
            <View style={styles.headerBrand}><MaterialCommunityIcons name="radio-handheld" size={17} color="#dc0909" /></View>
          </View>
        </View>
      )}
      <View style={[styles.authScreen, isRelay && { backgroundColor: '#141513' }]}>
        {!profileReturn && <OnboardingSteps step={3} />}
        <ScrollView style={styles.flex} contentContainerStyle={styles.authBody} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <View style={styles.profileHero}>
            <View style={[styles.profileHeroAvatar, isRelay && { backgroundColor: '#2a2b27', borderColor: '#ffda39', borderWidth: 2 }]}>
              <Text style={[styles.profileHeroAvatarText, isRelay && { color: '#ffda39' }]}>{getInitials(profileName || '?')}</Text>
            </View>
            <View style={[styles.stepPill, isRelay && { backgroundColor: '#2a2b27' }]}><Text style={[styles.stepPillText, isRelay && { color: '#ffda39' }]}>{profileReturn ? 'ACCOUNT' : 'STEP 3 OF 3'}</Text></View>
          </View>
          <Text style={[styles.authHeading, isRelay && { color: '#faf9f5' }]}>{profileReturn ? 'Your profile' : 'What should we\ncall you?'}</Text>
          <Text style={[styles.authDescription, isRelay && { color: '#9a9c95' }]}>{profileReturn ? `Signed in as ${me?.phone}` : `Your name is shown to friends instead of just ${me?.phone}.`}</Text>
          <Text style={[styles.fieldLabel, isRelay && { color: '#9a9c95' }]}>DISPLAY NAME</Text>
          <View style={[styles.phoneField, isRelay && { backgroundColor: '#20211e', borderColor: '#32332f' }]}>
            <TextInput
              style={[styles.phoneInput, isRelay && { color: '#faf9f5' }]}
              placeholder="Enter your name"
              placeholderTextColor={isRelay ? '#6e706a' : '#a4a4a4'}
              value={profileName}
              onChangeText={onChangeName}
              autoCapitalize="words"
              autoComplete="name"
              maxLength={80}
              autoFocus={!profileReturn}
              returnKeyType="done"
              onSubmitEditing={() => { if (profileName.trim().length > 0 && !busy) onSave(); }}
            />
            {profileName.length > 0 && (
              <Pressable accessibilityLabel="Clear name" hitSlop={8} style={styles.clearPhoneBtn} onPress={() => onChangeName('')}>
                <Ionicons name="close-circle" size={18} color="#aaa" />
              </Pressable>
            )}
          </View>
          {profileReturn && (
            <View style={[styles.settingsCard, isRelay && { backgroundColor: '#20211e', borderColor: '#32332f' }]}>
              <Text style={[styles.settingsCardTitle, isRelay && { color: '#9a9c95' }]}>WALKIE-TALKIE & ACCOUNT</Text>
              <View style={[styles.settingsRow, isRelay && { borderBottomColor: '#2c2d29' }]}>
                <View style={[styles.settingsRowLeft, styles.flex]}>
                  <View style={[styles.settingsIcon, isRelay && { backgroundColor: '#2a2b27' }]}><Ionicons name="color-palette-outline" size={17} color={isRelay ? '#ffda39' : '#262626'} /></View>
                  <View style={styles.flex}>
                    <Text style={[styles.settingsRowLabel, isRelay && { color: '#faf9f5' }]}>Relay interface</Text>
                    <Text style={[styles.settingsRowSub, isRelay && { color: '#9a9c95' }]}>{relayEnabled ? 'Radio, Chats and People' : 'Classic interface active'}</Text>
                  </View>
                </View>
                <Switch accessibilityLabel="Relay interface" value={relayEnabled} onValueChange={onToggleRelay}
                  trackColor={{ false: '#d4d0c8', true: '#ffda39' }} thumbColor="#ffffff" />
              </View>
              <Pressable onPress={onToggleReceiving} style={({ pressed }) => [styles.settingsRow, isRelay && { borderBottomColor: '#2c2d29' }, pressed && styles.pressed]}>
                <View style={styles.settingsRowLeft}>
                  <View style={[styles.settingsIcon, isRelay && { backgroundColor: '#2a2b27' }, receiving && !isRelay && styles.settingsIconLive]}>
                    <MaterialCommunityIcons name="radio-handheld" size={17} color={receiving ? (isRelay ? '#ffda39' : '#16a34a') : (isRelay ? '#7a7c75' : '#7a746c')} />
                  </View>
                  <View>
                    <Text style={[styles.settingsRowLabel, isRelay && { color: '#faf9f5' }]}>Auto-play Talkies</Text>
                    <Text style={[styles.settingsRowSub, isRelay && { color: '#9a9c95' }]}>{receiving ? 'Live · Incoming voice plays automatically' : 'Paused · Saved in chat only'}</Text>
                  </View>
                </View>
                <Switch
                  value={receiving}
                  onValueChange={onToggleReceiving}
                  trackColor={{ false: '#3a3b36', true: isRelay ? '#ffda39' : '#2fb344' }}
                  thumbColor="#ffffff"
                />
              </Pressable>
              <Pressable onPress={onOpenQuietMode} style={({ pressed }) => [styles.settingsRow, isRelay && { borderBottomColor: '#2c2d29' }, pressed && styles.pressed]}>
                <View style={[styles.settingsRowLeft, styles.flex]}>
                  <View style={[styles.settingsIcon, isRelay && { backgroundColor: '#2a2b27' }, quietNow && !isRelay && styles.settingsIconLive]}>
                    <Ionicons name={quietMode.enabled ? 'moon' : 'moon-outline'} size={17} color={quietMode.enabled ? (isRelay ? '#ffda39' : '#16a34a') : (isRelay ? '#7a7c75' : '#7a746c')} />
                  </View>
                  <View style={styles.flex}>
                    <Text style={[styles.settingsRowLabel, isRelay && { color: '#faf9f5' }]}>Quiet Mode</Text>
                    <Text numberOfLines={1} style={[styles.settingsRowSub, isRelay && { color: '#9a9c95' }]}>{getQuietSubtitle(quietMode)}</Text>
                  </View>
                </View>
                <Ionicons name="chevron-forward" size={16} color={isRelay ? '#9a9c95' : '#b5afa6'} />
              </Pressable>
              <Pressable onPress={onToggleChirp} style={({ pressed }) => [styles.settingsRow, isRelay && { borderBottomColor: '#2c2d29' }, pressed && styles.pressed]}>
                <View style={styles.settingsRowLeft}>
                  <View style={[styles.settingsIcon, isRelay && { backgroundColor: '#2a2b27' }, chirpEnabled && !isRelay && styles.settingsIconLive]}>
                    <Ionicons name="pulse" size={17} color={chirpEnabled ? (isRelay ? '#ffda39' : '#16a34a') : (isRelay ? '#7a7c75' : '#7a746c')} />
                  </View>
                  <View>
                    <Text style={[styles.settingsRowLabel, isRelay && { color: '#faf9f5' }]}>Radio chirp</Text>
                    <Text style={[styles.settingsRowSub, isRelay && { color: '#9a9c95' }]}>{chirpEnabled ? 'Plays squelch tone before & after Talkies' : 'Silent transitions'}</Text>
                  </View>
                </View>
                <Switch
                  value={chirpEnabled}
                  onValueChange={onToggleChirp}
                  trackColor={{ false: '#3a3b36', true: isRelay ? '#ffda39' : '#2fb344' }}
                  thumbColor="#ffffff"
                />
              </Pressable>
              <Pressable disabled={busy} onPress={onSendTestNotification} style={({ pressed }) => [styles.settingsRow, isRelay && { borderBottomColor: '#2c2d29' }, pressed && styles.pressed]}>
                <View style={styles.settingsRowLeft}>
                  <View style={[styles.settingsIcon, isRelay && { backgroundColor: '#2a2b27' }]}><Ionicons name="notifications-outline" size={17} color={isRelay ? '#ffda39' : '#c81414'} /></View>
                  <View>
                    <Text style={[styles.settingsRowLabel, isRelay && { color: '#faf9f5' }]}>Test Android notification</Text>
                    <Text style={[styles.settingsRowSub, isRelay && { color: '#9a9c95' }]}>Verify FCM push delivery</Text>
                  </View>
                </View>
                <Text style={[styles.notificationAction, isRelay && { color: '#ffda39' }]}>{busy ? 'Sending…' : 'Send'}</Text>
              </Pressable>
              <Pressable onPress={onSignOut} style={({ pressed }) => [styles.settingsRow, styles.settingsRowLast, pressed && styles.pressed]}>
                <View style={styles.settingsRowLeft}>
                  <View style={[styles.settingsIcon, styles.settingsIconDanger, isRelay && { backgroundColor: '#2e1a1a' }]}><Ionicons name="log-out-outline" size={17} color={isRelay ? '#f87171' : '#b91c1c'} /></View>
                  <View>
                    <Text style={[styles.settingsRowLabel, styles.settingsDangerText, isRelay && { color: '#f87171' }]}>Sign out</Text>
                    <Text style={[styles.settingsRowSub, isRelay && { color: '#9a9c95' }]}>{me?.phone}</Text>
                  </View>
                </View>
                <Ionicons name="chevron-forward" size={16} color={isRelay ? '#9a9c95' : '#b5afa6'} />
              </Pressable>
            </View>
          )}
        </ScrollView>
        <View style={[styles.bottom, isRelay && { backgroundColor: '#141513', borderTopColor: '#2e2f2b' }]}>
          <PrimaryButton label={profileReturn ? 'Save changes' : 'Finish & start chatting'} onPress={onSave} disabled={profileName.trim().length === 0} busy={busy} relayMode={isRelay} />
        </View>
      </View>
    </>
  );
}
