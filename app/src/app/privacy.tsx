import { router } from 'expo-router';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, ModalHeader, RuleHeading, Small } from '../components/ui';
import { empowerMe } from '../lib/features';
import { CONTACT, INTRO, SECTIONS, UPDATED } from '../lib/privacy';

// lines about Empower Me only show once it's released
const EM = /Empower Me|Whiteboard photos|Anthropic/;
import { useSession } from '../lib/session';
import { colors, fonts } from '../theme';

// Readable before signing in (linked from the sign-in screen) and from Profile.
export default function Privacy() {
  const { session } = useSession();
  // Back to where she came from. If the page was opened on its own (e.g. the app reopened here)
  // there's nowhere to go back to: sign-in when signed out, home when signed in.
  const close = () => (router.canGoBack() ? router.back() : router.replace(session ? '/' : '/sign-in'));
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.ink }}>
      <ModalHeader title="Privacy policy" onClose={close} />
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 48, maxWidth: 640, width: '100%', alignSelf: 'center' }}>
        <Small>Last updated {empowerMe() ? UPDATED : '21 December 2026'}</Small>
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
              {s.items.filter((t) => empowerMe() || !EM.test(t)).map((t) => (
                <Text key={t} style={st.p}>{t}</Text>
              ))}
              {s.after ? <Text style={[st.p, { color: colors.text }]}>{s.after}</Text> : null}
            </View>
          </View>
        ))}
        {/* a big way out at the end too, in case the top corner is hard to reach on her phone */}
        <Button title="I understand" onPress={close} style={{ marginTop: 32 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  p: { fontFamily: fonts.body, fontSize: 15, lineHeight: 22, color: colors.text2 },
  contact: { fontFamily: fonts.bodySemi, fontSize: 14, lineHeight: 21, color: colors.text },
});
