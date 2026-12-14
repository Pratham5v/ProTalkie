import React from 'react';
import { Keyboard, Pressable, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { OnboardingSteps, PrimaryButton, ScreenHeader } from '../components/CommonUI';
import { Contact } from '../types';
import { getInitials } from '../utils';
import { styles } from '../styles';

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
}) {
  return (
    <>
      {profileReturn ? (
        <ScreenHeader
          title="Profile & Settings"
          onBack={onBack}
          right={<View style={styles.headerBrand}><MaterialCommunityIcons name="radio-handheld" size={17} color="#dc0909" /></View>}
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
      <View style={styles.authScreen}>
        {!profileReturn && <OnboardingSteps step={3} />}
        <ScrollView style={styles.flex} contentContainerStyle={styles.authBody} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <View style={styles.profileHero}>
            <View style={styles.profileHeroAvatar}>
              <Text style={styles.profileHeroAvatarText}>{getInitials(profileName || '?')}</Text>
            </View>
            <View style={styles.stepPill}><Text style={styles.stepPillText}>{profileReturn ? 'ACCOUNT' : 'STEP 3 OF 3'}</Text></View>
          </View>
          <Text style={styles.authHeading}>{profileReturn ? 'Your profile' : 'What should we\ncall you?'}</Text>
          <Text style={styles.authDescription}>{profileReturn ? `Signed in as ${me?.phone}` : `Your name is shown to friends instead of just ${me?.phone}.`}</Text>
          <Text style={styles.fieldLabel}>DISPLAY NAME</Text>
          <View style={styles.phoneField}>
            <TextInput
              style={styles.phoneInput}
              placeholder="Enter your name"
              placeholderTextColor="#a4a4a4"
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
            <View style={styles.settingsCard}>
              <Text style={styles.settingsCardTitle}>WALKIE-TALKIE & ACCOUNT</Text>
              <View style={styles.settingsRow}>
                <View style={[styles.settingsRowLeft, styles.flex]}>
                  <View style={styles.settingsIcon}><Ionicons name="color-palette-outline" size={17} color="#262626" /></View>
                  <View style={styles.flex}>
                    <Text style={styles.settingsRowLabel}>Relay interface</Text>
                    <Text style={styles.settingsRowSub}>{relayEnabled ? 'Radio, Chats and People' : 'Classic interface active'}</Text>
                  </View>
                </View>
                <Switch accessibilityLabel="Relay interface" value={relayEnabled} onValueChange={onToggleRelay}
                  trackColor={{ false: '#d4d0c8', true: '#ffda39' }} thumbColor="#ffffff" />
              </View>
              <Pressable onPress={onToggleReceiving} style={({ pressed }) => [styles.settingsRow, pressed && styles.pressed]}>
                <View style={styles.settingsRowLeft}>
                  <View style={[styles.settingsIcon, receiving && styles.settingsIconLive]}>
                    <MaterialCommunityIcons name="radio-handheld" size={17} color={receiving ? '#16a34a' : '#7a746c'} />
                  </View>
                  <View>
                    <Text style={styles.settingsRowLabel}>Auto-play Talkies</Text>
                    <Text style={styles.settingsRowSub}>{receiving ? 'Live · Incoming voice plays automatically' : 'Paused · Saved in chat only'}</Text>
                  </View>
                </View>
                <Switch
                  value={receiving}
                  onValueChange={onToggleReceiving}
                  trackColor={{ false: '#d4d0c8', true: '#2fb344' }}
                  thumbColor="#ffffff"
                />
              </Pressable>
              <Pressable onPress={onToggleChirp} style={({ pressed }) => [styles.settingsRow, pressed && styles.pressed]}>
                <View style={styles.settingsRowLeft}>
                  <View style={[styles.settingsIcon, chirpEnabled && styles.settingsIconLive]}>
                    <Ionicons name="pulse" size={17} color={chirpEnabled ? '#16a34a' : '#7a746c'} />
                  </View>
                  <View>
                    <Text style={styles.settingsRowLabel}>Radio chirp</Text>
                    <Text style={styles.settingsRowSub}>{chirpEnabled ? 'Plays squelch tone before & after Talkies' : 'Silent transitions'}</Text>
                  </View>
                </View>
                <Switch
                  value={chirpEnabled}
                  onValueChange={onToggleChirp}
                  trackColor={{ false: '#d4d0c8', true: '#2fb344' }}
                  thumbColor="#ffffff"
                />
              </Pressable>
              <Pressable disabled={busy} onPress={onSendTestNotification} style={({ pressed }) => [styles.settingsRow, pressed && styles.pressed]}>
                <View style={styles.settingsRowLeft}>
                  <View style={styles.settingsIcon}><Ionicons name="notifications-outline" size={17} color="#c81414" /></View>
                  <View>
                    <Text style={styles.settingsRowLabel}>Test Android notification</Text>
                    <Text style={styles.settingsRowSub}>Verify FCM push delivery</Text>
                  </View>
                </View>
                <Text style={styles.notificationAction}>{busy ? 'Sending…' : 'Send'}</Text>
              </Pressable>
              <Pressable onPress={onSignOut} style={({ pressed }) => [styles.settingsRow, styles.settingsRowLast, pressed && styles.pressed]}>
                <View style={styles.settingsRowLeft}>
                  <View style={[styles.settingsIcon, styles.settingsIconDanger]}><Ionicons name="log-out-outline" size={17} color="#b91c1c" /></View>
                  <View>
                    <Text style={[styles.settingsRowLabel, styles.settingsDangerText]}>Sign out</Text>
                    <Text style={styles.settingsRowSub}>{me?.phone}</Text>
                  </View>
                </View>
                <Ionicons name="chevron-forward" size={16} color="#b5afa6" />
              </Pressable>
            </View>
          )}
        </ScrollView>
        <View style={styles.bottom}>
          <PrimaryButton label={profileReturn ? 'Save changes' : 'Finish & start chatting'} onPress={onSave} disabled={profileName.trim().length === 0} busy={busy} />
        </View>
      </View>
    </>
  );
}
