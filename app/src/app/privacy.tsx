import { router } from 'expo-router';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ModalHeader, RuleHeading, Small } from '../components/ui';
import { CONTACT, INTRO, SECTIONS, UPDATED } from '../lib/privacy';
import { colors, fonts } from '../theme';

// Readable before signing in (linked from the sign-in screen) and from Profile.
export default function Privacy() {
  const close = () => (router.canGoBack() ? router.back() : router.replace('/'));
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.ink }}>
      <ModalHeader title="Privacy policy" onClose={close} />
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 48, maxWidth: 640, width: '100%', alignSelf: 'center' }}>
        <Small>Last updated {UPDATED}</Small>
        <Text style={[st.p, { marginTop: 12 }]}>{INTRO}</Text>
        <View style={{ marginTop: 12 }}>
          {CONTACT.map((c) => (
            <Text key={c} style={st.contact}>{c}</Text>
          ))}
        </View>
        {SECTIONS.map((s) => (
          <View key={s.title}>
            <RuleHeading style={{ marginTop: 28 }}>{s.title}</RuleHeading>
            <View style={{ marginTop: 10, gap: 8 }}>
              {s.items.map((t) => (
                <Text key={t} style={st.p}>{t}</Text>
              ))}
              {s.after ? <Text style={[st.p, { color: colors.text }]}>{s.after}</Text> : null}
            </View>
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  p: { fontFamily: fonts.body, fontSize: 15, lineHeight: 22, color: colors.text2 },
  contact: { fontFamily: fonts.bodySemi, fontSize: 14, lineHeight: 21, color: colors.text },
});
