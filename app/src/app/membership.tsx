import { useLocalSearchParams } from 'expo-router';
import { goBack } from '../lib/nav';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Body, Button, Card, ErrorText, Loading, ModalHeader, RuleHeading, Small } from '../components/ui';
import { friendlyError, getSettings, getTiers, manageMembership, openPaymentPage, startDirectDebit, type Settings, type Tier } from '../lib/api';
import { studioTerms } from '../lib/terms';
import { dateMedium, pounds } from '../lib/format';
import { useSession } from '../lib/session';
import { colors, fonts, radius } from '../theme';

export default function Membership() {
  const { profile, refreshProfile } = useSession();
  const [tiers, setTiers] = useState<Tier[] | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const [done, setDone] = useState('');
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [rules, setRules] = useState<Settings | null>(null);
  const terms = studioTerms(rules);

  useEffect(() => {
    getSettings().then(setRules).catch(() => {});
  }, []);

  // back from GoCardless in the web app
  const { payment } = useLocalSearchParams<{ payment?: string }>();
  useEffect(() => {
    if (payment === 'success') {
      setDone('Thanks! Your Direct Debit is set up. Your credits arrive when the first payment clears (a few working days).');
      setTimeout(refreshProfile, 4000);
    }
  }, [payment]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    getTiers()
      .then((t) => {
        const live = t.filter((x) => x.active);
        setTiers(live);
        setPicked(profile?.tier_id ?? live[1]?.id ?? live[0]?.id ?? null);
      })
      .catch((e) => setErr(friendlyError(e)));
  }, [profile?.tier_id]);

  const status = profile?.membership_status ?? 'none';
  const directDebit = Boolean(profile?.gocardless_subscription_id);
  // Direct Debit set up but the first payment hasn't cleared yet: she's a member already
  // (can change or cancel it), not someone to offer sign-up to again
  const starting = directDebit && !(status === 'active' || status === 'past_due' || status === 'paused');
  const member = status === 'active' || status === 'past_due' || status === 'paused' || starting;
  const current = tiers?.find((t) => t.id === profile?.tier_id);

  async function run(key: string, fn: () => Promise<unknown>, ok: string | (() => string) = '') {
    setErr('');
    setDone('');
    setBusy(key);
    try {
      await fn();
      await refreshProfile();
      setDone(typeof ok === 'function' ? ok() : ok);
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setBusy(null);
    }
  }

  const join = () =>
    run(
      'join',
      async () => {
        if (!picked) return;
        if (!(await openPaymentPage(await startDirectDebit(picked)))) return;
        // the subscription starts once GoCardless confirms the mandate
        setTimeout(refreshProfile, 4000);
      },
      'Thanks! If you finished setting up your Direct Debit, your credits arrive when the first payment clears (a few working days).',
    );

  const changePlan = () =>
    run('change', () => manageMembership('change_plan', { tier_id: picked! }), 'Plan changed. The new price and credits start from your next payment.');

  const longDate = (ymd: string) => new Date(`${ymd}T12:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'Europe/London', weekday: 'long', day: 'numeric', month: 'long' });
  const cancel = () => {
    let final: string | null | undefined;
    return run(
      'cancel',
      async () => {
        final = (await manageMembership('cancel')).final_payment_date;
        setConfirmCancel(false);
      },
      () =>
        final
          ? `Cancellation confirmed. Your final Direct Debit will be collected on ${longDate(final)}, and you keep your class credits for that final month.`
          : 'Your membership is cancelled. No more payments will be taken, and you can use the credits you have until they expire.',
    );
  };
  const keep = () =>
    run(
      'keep',
      () => manageMembership('keep'),
      'Great to have you staying! Your membership carries on as normal.',
    );
  const ending = profile?.cancel_requested_at ? profile.final_payment_date ?? null : undefined;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.ink }}>
      <ModalHeader title="Membership" onClose={() => goBack()} />
      <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: 48 }}>
        {member ? (
          <Card style={{ marginTop: 8, marginBottom: 18, borderWidth: 1.5, borderColor: status === 'past_due' ? colors.red : colors.pink }}>
            <Text style={st.status}>{starting ? 'Starting soon' : status === 'past_due' ? 'Payment needed' : status === 'paused' ? 'Paused' : 'Active'}</Text>
            <Text style={st.title}>{current?.name ?? 'Your'} membership</Text>
            <Small>
              {starting
                ? 'Your Direct Debit is set up. Your credits arrive when the first payment clears (a few working days).'
                : status === 'past_due'
                ? 'Your last Direct Debit didn’t go through. Please check with your bank, or message the studio.'
                : status === 'paused'
                  ? `Paused${profile?.paused_at ? ` since ${dateMedium(new Date(profile.paused_at))}` : ''}. No payments are taken and your credits won’t expire until it restarts.`
                  : `${profile?.credits ?? 0} class ${profile?.credits === 1 ? 'credit' : 'credits'} remaining`}
            </Small>
            {profile && profile.pending_penalty > 0 ? (
              <Small style={{ color: colors.red, marginTop: 6 }}>
                {profile.pending_penalty} credit{profile.pending_penalty === 1 ? '' : 's'} will come off next month for late cancellations.
              </Small>
            ) : null}
            {!directDebit ? <Small style={{ marginTop: 10 }}>To make changes to your membership, contact the Empower Her team.</Small> : null}
          </Card>
        ) : (
          <Body muted style={{ marginTop: 4, marginBottom: 18 }}>
            Pick a plan and pay monthly by Direct Debit. Your credits are added each time a payment goes through.
          </Body>
        )}

        {!tiers ? (
          <Loading />
        ) : (
          <View style={{ gap: 12 }}>
            {tiers.map((t) => {
              const on = picked === t.id;
              const isCurrent = member && profile?.tier_id === t.id;
              return (
                <Pressable
                  key={t.id}
                  onPress={() => setPicked(t.id)}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  accessibilityLabel={`${t.name}, ${t.monthly_credits} classes per month, ${t.price_pence > 0 ? pounds(t.price_pence) : 'no price set'} per month${isCurrent ? ', your current plan' : ''}`}
                >
                  <View style={[st.tier, on && st.tierOn]}>
                    <View style={[st.radio, on && { borderColor: colors.pink }]}>{on ? <View style={st.radioDot} /> : null}</View>
                    <View style={{ flex: 1 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        <Text style={st.title}>{t.name}</Text>
                        {isCurrent ? <Text style={st.tag}>Current</Text> : null}
                      </View>
                      <Text style={st.tierLine}>{t.monthly_credits} classes per month</Text>
                      {t.price_pence > 0 && t.monthly_credits > 0 ? (
                        <Text style={st.tierLine}>{pounds(Math.round(t.price_pence / t.monthly_credits))} per class</Text>
                      ) : null}
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      <Text style={st.price}>{t.price_pence > 0 ? pounds(t.price_pence) : '—'}</Text>
                      <Small>per month</Small>
                    </View>
                  </View>
                </Pressable>
              );
            })}
            {rules && rules.payg_price_pence > 0 ? (
              <View style={[st.tier, { borderStyle: 'dashed', paddingLeft: 18 }]}>
                <View style={{ flex: 1 }}>
                  <Text style={st.title}>Pay as you go</Text>
                  <Small style={{ marginTop: 4 }}>No monthly commitment. Simply book and pay as you go.</Small>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={st.price}>{pounds(rules.payg_price_pence)}</Text>
                  <Small>per class</Small>
                </View>
              </View>
            ) : null}
          </View>
        )}

        {tiers && !member ? (
          <View style={{ marginTop: 22, gap: 10 }}>
            <Button title="Set up Direct Debit" onPress={join} loading={busy === 'join'} disabled={!picked || Boolean(busy)} />
            <Small style={{ textAlign: 'center', marginTop: 4 }}>
              You’ll fill in your bank details on GoCardless’s secure page. Credits arrive once the first payment clears (a few working days).
            </Small>
          </View>
        ) : null}

        {tiers && member && directDebit ? (
          <View style={{ marginTop: 22, gap: 10 }}>
            {picked && picked !== profile?.tier_id ? (
              <Button title={`Switch to ${tiers.find((t) => t.id === picked)?.name}`} onPress={changePlan} loading={busy === 'change'} disabled={Boolean(busy)} />
            ) : (
              <Small style={{ textAlign: 'center' }}>To change plan, pick a different one above.</Small>
            )}
            {ending !== undefined ? (
              <Card style={{ borderColor: 'rgba(255,99,99,0.5)' }}>
                <Text style={st.title}>Your membership is ending</Text>
                <Body muted style={{ marginVertical: 8 }}>
                  {ending ? `Your final Direct Debit will be collected on ${longDate(ending)}. ` : ''}You keep your class credits for that final month. Changed your mind?
                </Body>
                <Button title="Keep my membership" onPress={keep} loading={busy === 'keep'} />
              </Card>
            ) : confirmCancel ? (
              <Card style={{ borderColor: 'rgba(255,99,99,0.5)' }}>
                <Text style={st.title}>Cancel your membership?</Text>
                <Body muted style={{ marginVertical: 8 }}>
                  As class credits are allocated one month in advance, all membership cancellations require one month’s notice. Your final Direct Debit will be collected as normal, and you will retain access to your class credits for that final month.
                </Body>
                <Button kind="danger" title="Yes, cancel" onPress={cancel} loading={busy === 'cancel'} />
                <Button kind="ghost" title="Keep my membership" onPress={() => setConfirmCancel(false)} style={{ marginTop: 10 }} />
              </Card>
            ) : (
              <Button kind="ghost" title="Cancel membership" onPress={() => setConfirmCancel(true)} disabled={Boolean(busy)} />
            )}
          </View>
        ) : null}

        <ErrorText>{err}</ErrorText>
        {done ? <Small style={{ color: colors.green, marginTop: 12, textAlign: 'center' }}>{done}</Small> : null}

        <RuleHeading style={{ marginTop: 30 }}>Membership & booking terms</RuleHeading>
        <View style={{ marginTop: 12, gap: 10 }}>
          {[terms.credit, terms.rollover, terms.notice, terms.cancel(true), terms.late(true), terms.noShow(true), terms.reschedule, terms.waitlist].map((r, i) => (
            <View key={i} style={{ flexDirection: 'row', gap: 10 }}>
              <Text style={st.num}>{i + 1}</Text>
              <Text style={st.rule}>{r}</Text>
            </View>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  tier: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 76, paddingVertical: 16, paddingHorizontal: 16, borderRadius: radius.card, backgroundColor: colors.card, borderWidth: 1.5, borderColor: colors.line },
  tierOn: { borderColor: colors.pink, backgroundColor: colors.plum },
  radio: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: colors.text3, alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 12, height: 12, borderRadius: 6, backgroundColor: colors.pink },
  status: { fontFamily: fonts.bodyBold, fontSize: 13, color: colors.hot, marginBottom: 2 },
  title: { fontFamily: fonts.display, fontSize: 18, lineHeight: 24, color: colors.text, textTransform: 'uppercase' },
  tierLine: { fontFamily: fonts.bodySemi, fontSize: 14, lineHeight: 20, color: colors.text, marginTop: 4 },
  price: { fontFamily: fonts.display, fontSize: 24, color: colors.text },
  tag: { fontFamily: fonts.bodyBold, fontSize: 12, color: colors.ink, backgroundColor: colors.hot, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10, overflow: 'hidden' },
  num: { fontFamily: fonts.display, fontSize: 15, lineHeight: 21, color: colors.pink, width: 16 },
  rule: { flex: 1, fontFamily: fonts.body, fontSize: 15, lineHeight: 21, color: colors.text2 },
});
