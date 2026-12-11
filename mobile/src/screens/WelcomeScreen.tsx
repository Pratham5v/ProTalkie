import React from 'react';
import { ScrollView, Text, View } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { PrimaryButton } from '../components/CommonUI';
import { styles } from '../styles';

export function WelcomeScreen({ onGetStarted }: { onGetStarted: () => void }) {
  return (
    <ScrollView contentContainerStyle={styles.welcomeContent} bounces={false} showsVerticalScrollIndicator={false}>
      <View style={styles.welcomeTop}>
        <View style={styles.brandMark}><MaterialCommunityIcons name="radio-handheld" size={20} color="#fff" /></View>
        <Text style={styles.welcomeWordmark}>Walkie Talkie</Text>
        <View style={styles.welcomeLiveBadge}><View style={styles.welcomeLiveDot} /><Text style={styles.welcomeLiveText}>VOICE</Text></View>
      </View>
      <View style={styles.heroArt}>
        <View style={styles.heroCircleOne} /><View style={styles.heroCircleTwo} />
        <View style={styles.signalLeft}><View style={styles.signalBar1}/><View style={styles.signalBar2}/><View style={styles.signalBar3}/><View style={styles.signalBar4}/><View style={styles.signalBar1}/></View>
        <View style={styles.radioShadow}><View style={styles.radioAntenna}/><View style={styles.radioBody}><View style={styles.radioTop}><View style={styles.radioDial}/><View style={styles.radioDialSmall}/></View><View style={styles.radioScreen}><Text style={styles.radioScreenText}>CONNECTED</Text><View style={styles.screenLine}/><View style={styles.screenShortLine}/></View><View style={styles.speakerLines}><View style={styles.speakerLine}/><View style={styles.speakerLine}/><View style={styles.speakerLine}/><View style={styles.speakerLine}/></View><View style={styles.radioButton}/></View></View>
        <View style={styles.heroBubble}><Ionicons name="chatbubble-ellipses" size={24} color="#df1010" /></View>
        <View style={styles.heroDotOne}/><View style={styles.heroDotTwo}/>
      </View>
      <View style={styles.welcomeCopy}>
        <View style={styles.eyebrowRow}><View style={styles.eyebrowLine}/><Text style={styles.eyebrow}>STAY CLOSE, ALWAYS</Text></View>
        <Text style={styles.welcomeTitle}>Conversations{'\n'}that feel instant.</Text>
        <Text style={styles.welcomeSubtitle}>Hold to speak like a real walkie-talkie, or drop a quick message—right when it matters.</Text>
        <View style={styles.featureRow}>
          <View style={styles.featureChip}><MaterialCommunityIcons name="radio-handheld" size={14} color="#c81414" /><Text style={styles.featureChipText}>Push-to-Talk</Text></View>
          <View style={styles.featureChip}><Ionicons name="flash" size={14} color="#c81414" /><Text style={styles.featureChipText}>Auto-play</Text></View>
          <View style={styles.featureChip}><Ionicons name="lock-closed" size={14} color="#c81414" /><Text style={styles.featureChipText}>Private</Text></View>
        </View>
      </View>
      <View style={styles.welcomeAction}>
        <PrimaryButton label="Get started" onPress={onGetStarted} />
        <Text style={styles.welcomeFootnote}>Simple, personal voice & text.</Text>
      </View>
    </ScrollView>
  );
}
