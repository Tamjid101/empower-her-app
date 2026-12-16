import { Modal, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { Settings } from '../lib/api';
import { studioTerms } from '../lib/terms';
import { colors, fonts, radius } from '../theme';
import { Button, Small } from './ui';

export type TermsKind = 'credit' | 'pay' | 'waitlist';

type Props = {
  kind: TermsKind | null; // null hides the pop-up
  rules: Settings | null;
  onAgree: () => void;
  onClose: () => void;
};

// Shown before every booking: the member must press "I agree" to go ahead.
export function BookingTerms({ kind, rules, onAgree, onClose }: Props) {
  const t = studioTerms(rules);
  const h = t.window;
  const terms: { title: string; text: string }[] = [
    { title: `Cancellations with ${h}’ notice`, text: t.cancel },
    { title: `Late cancellations (less than ${h}’ notice)`, text: t.late(false) },
    { title: 'No-shows', text: t.noShow },
    { title: 'Rescheduling', text: t.reschedule },
  ];
  if (kind === 'pay')
    terms.push({ title: 'Pay as you go', text: 'Payments are non-refundable. Where a booking is cancelled in time, the payment is returned to your account as a class credit.' });
  const lead =
    kind === 'waitlist'
      ? `${t.waitlist} By joining, you agree to the terms below if you accept a space.`
      : 'By confirming your booking, you agree to the following terms:';

  return (
    <Modal visible={kind !== null} transparent animationType="fade" onRequestClose={onClose}>
      <View style={st.backdrop}>
        <View style={st.box}>
          <Text accessibilityRole="header" style={st.title}>Booking terms</Text>
          <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 10 }}>
            <Text style={st.lead}>{lead}</Text>
            {terms.map((t, i) => (
              <View key={i} style={st.row}>
                <Text style={st.num}>{i + 1}</Text>
                <Text style={st.term}>
                  <Text style={st.termTitle}>{t.title}</Text>
                  {'\n'}
                  {t.text}
                </Text>
              </View>
            ))}
          </ScrollView>
          <Small style={{ marginTop: 14, textAlign: 'center' }}>
            By pressing “I agree”, you confirm that you have read and accepted these terms.
          </Small>
          <Button title="I agree" onPress={onAgree} style={{ marginTop: 12 }} />
          <Button kind="ghost" title="Go back" onPress={onClose} style={{ marginTop: 8 }} />
        </View>
      </View>
    </Modal>
  );
}

const st = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(8,7,9,0.82)', justifyContent: 'center', padding: 16 },
  box: {
    maxHeight: '90%',
    width: '100%',
    maxWidth: 460,
    alignSelf: 'center',
    backgroundColor: colors.ink2,
    borderRadius: radius.sheet,
    borderWidth: 1.5,
    borderColor: colors.pink,
    padding: 22,
  },
  title: { fontFamily: fonts.display, fontSize: 28, lineHeight: 32, color: colors.text, textTransform: 'uppercase', marginBottom: 14 },
  lead: { fontFamily: fonts.bodySemi, fontSize: 15, lineHeight: 21, color: colors.text },
  row: { flexDirection: 'row', gap: 8 },
  num: { fontFamily: fonts.display, fontSize: 15, lineHeight: 20, color: colors.pink, width: 16 },
  term: { flex: 1, fontFamily: fonts.body, fontSize: 14, lineHeight: 20, color: colors.text2 },
  termTitle: { fontFamily: fonts.bodyBold, color: colors.text },
});
