import { Modal, ScrollView, StyleSheet, Text, View } from 'react-native';
import { colors, fonts } from '../theme';
import { Button, Small } from './ui';

export type TermsKind = 'credit' | 'pay' | 'waitlist';

type Props = {
  kind: TermsKind | null; // null hides the pop-up
  windowHours: number;
  noShowPenalty: number;
  onAgree: () => void;
  onClose: () => void;
};

// Shown before every booking: the member must press "I agree" to go ahead.
export function BookingTerms({ kind, windowHours, noShowPenalty, onAgree, onClose }: Props) {
  const h = `${windowHours} hours`;
  const extra =
    noShowPenalty > 0
      ? ` In addition, ${noShowPenalty === 1 ? 'one credit' : `${noShowPenalty} credits`} will be deducted from your following month’s allowance.`
      : '';
  const terms = [
    kind === 'waitlist'
      ? 'By joining the waiting list, you agree that if a space becomes available you may be booked into this class automatically, and the terms below will then apply to your booking.'
      : 'By confirming this booking, you agree to the following terms.',
    `Cancellations made at least ${h} before the class start time will have the class credit returned to your account.`,
    `Cancellations made less than ${h} before the class start time are not eligible for a refund, and the class credit will be forfeited.`,
    `If you do not attend a class you have booked and have not cancelled it, the class credit will be forfeited.${extra}`,
    'Moving a booking to another class is treated as a cancellation of the original booking and is subject to the same terms.',
  ];
  if (kind === 'pay')
    terms.push(
      'Pay as you go payments are non-refundable. Where a booking is cancelled in time, the payment is returned to your account as a class credit.',
    );

  return (
    <Modal visible={kind !== null} transparent animationType="fade" onRequestClose={onClose}>
      <View style={st.backdrop}>
        <View style={st.box}>
          <Text style={st.title}>Booking terms</Text>
          <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 10 }}>
            <Text style={st.lead}>{terms[0]}</Text>
            {terms.slice(1).map((t, i) => (
              <View key={i} style={st.row}>
                <Text style={st.num}>{i + 1}.</Text>
                <Text style={st.term}>{t}</Text>
              </View>
            ))}
          </ScrollView>
          <Small style={{ marginTop: 14, textAlign: 'center' }}>
            Pressing “I agree” confirms that you have read and accept these terms.
          </Small>
          <Button title="I agree" onPress={onAgree} style={{ marginTop: 12 }} />
          <Button kind="ghost" title="Go back" onPress={onClose} style={{ marginTop: 8 }} />
        </View>
      </View>
    </Modal>
  );
}

const st = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.7)', justifyContent: 'center', padding: 20 },
  box: {
    maxHeight: '90%',
    width: '100%',
    maxWidth: 460,
    alignSelf: 'center',
    backgroundColor: colors.card,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.line,
    padding: 20,
  },
  title: { fontFamily: fonts.display, fontSize: 24, color: colors.text, marginBottom: 12 },
  lead: { fontFamily: fonts.bodySemi, fontSize: 15, lineHeight: 21, color: colors.text },
  row: { flexDirection: 'row', gap: 8 },
  num: { fontFamily: fonts.bodyBold, fontSize: 14, lineHeight: 20, color: colors.pink, width: 18 },
  term: { flex: 1, fontFamily: fonts.body, fontSize: 14, lineHeight: 20, color: colors.text2 },
});
