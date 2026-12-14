import { Modal, ScrollView, StyleSheet, Text, View } from 'react-native';
import { minutesText, type Settings } from '../lib/api';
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
  const h = `${rules?.cancel_window_hours ?? 24} hours`;
  const pen = rules?.noshow_credit_penalty ?? 0;
  const free = rules?.noshow_free_strikes ?? 0;
  const credits = pen === 1 ? 'one credit' : `${pen} credits`;
  const extra =
    pen === 0
      ? ''
      : free === 0
        ? ` In addition, ${credits} will be deducted from your following month’s allowance.`
        : ` Each no-show is recorded as a strike. ${free === 1 ? 'Your first strike serves' : `Your first ${free} strikes serve`} as a warning; each subsequent strike will result in ${credits} being deducted from your following month’s allowance.` +
          (rules?.strike_expiry_months ? ` Strikes are cleared after ${rules.strike_expiry_months} month${rules.strike_expiry_months === 1 ? '' : 's'}.` : '');
  const terms = [
    kind === 'waitlist'
      ? `By joining the waiting list, you agree that if a space becomes available you will be notified and asked to accept it within ${minutesText(rules?.waitlist_offer_minutes ?? 120)}. If you do not respond in time, the space will be offered to the next person. The terms below apply if you accept a space.`
      : 'By confirming this booking, you agree to the following terms.',
    `Cancellations made at least ${h} before the class start time will have the class credit returned to your account.`,
    `Cancellations made less than ${h} before the class start time are not eligible for a refund, and the class credit will be forfeited.`,
    `If you do not attend a class you have booked and have not cancelled it, this will be recorded as a no-show and the class credit will be forfeited.${extra}`,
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
          <Text accessibilityRole="header" style={st.title}>Booking terms</Text>
          <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 10 }}>
            <Text style={st.lead}>{terms[0]}</Text>
            {terms.slice(1).map((t, i) => (
              <View key={i} style={st.row}>
                <Text style={st.num}>{i + 1}</Text>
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
});
