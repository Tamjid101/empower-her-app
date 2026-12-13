import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Body, Button, Card, ErrorText, Loading, ModalHeader, Small } from '../components/ui';
import { friendlyError, getSettings, getTiers, manageMembership, minutesText, noShowRule, startDirectDebit, type Settings, type Tier } from '../lib/api';
import { dateMedium, pounds } from '../lib/format';
import { useSession } from '../lib/session';
import { colors, fonts } from '../theme';

export default function Membership() {
  const { profile, refreshProfile } = useSession();
  const [tiers, setTiers] = useState<Tier[] | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const [done, setDone] = useState('');
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [rules, setRules] = useState<Settings | null>(null);

  useEffect(() => {
    getSettings().then(setRules).catch(() => {});
  }, []);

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
  const member = status === 'active' || status === 'past_due' || status === 'paused';
  const directDebit = Boolean(profile?.gocardless_subscription_id);
  const current = tiers?.find((t) => t.id === profile?.tier_id);

  async function run(key: string, fn: () => Promise<unknown>, ok = '') {
    setErr('');
    setDone('');
    setBusy(key);
    try {
      await fn();
      await refreshProfile();
      setDone(ok);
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
        await WebBrowser.openAuthSessionAsync(await startDirectDebit(picked), 'empowerher://');
        // the subscription starts once GoCardless confirms the mandate
        setTimeout(refreshProfile, 4000);
      },
      'Thanks! If you finished setting up your Direct Debit, your credits arrive when the first payment clears (a few working days).',
    );

  const changePlan = () =>
    run('change', () => manageMembership('change_plan', { tier_id: picked! }), 'Plan changed. The new price and credits start from your next payment.');

  const cancel = () =>
    run(
      'cancel',
      async () => {
        await manageMembership('cancel');
        setConfirmCancel(false);
      },
      'Your membership is cancelled. No more payments will be taken, and you can use the credits you have until they expire.',
    );

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.ink }}>
      <ModalHeader title="Membership" onClose={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: 48 }}>
        {member ? (
          <Card style={{ marginBottom: 18, borderColor: status === 'past_due' ? 'rgba(255,99,99,0.5)' : colors.line }}>
            <Text style={st.title}>{current?.name ?? 'Your'} membership</Text>
            <Small>
              {status === 'past_due'
                ? 'Your last Direct Debit didn’t go through. Please check with your bank, or message the studio.'
                : status === 'paused'
                  ? `Paused${profile?.paused_at ? ` since ${dateMedium(new Date(profile.paused_at))}` : ''}. No payments are taken and your credits won’t expire until it restarts.`
                  : `You have ${profile?.credits ?? 0} credits to use.`}
            </Small>
            {profile && profile.pending_penalty > 0 ? (
              <Small style={{ color: colors.red, marginTop: 6 }}>
                {profile.pending_penalty} credit{profile.pending_penalty === 1 ? '' : 's'} will come off next month for missed classes.
              </Small>
            ) : null}
            {!directDebit ? <Small style={{ marginTop: 10 }}>To change or cancel your membership, message the studio.</Small> : null}
          </Card>
        ) : (
          <Body muted style={{ marginBottom: 18 }}>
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
                <Pressable key={t.id} onPress={() => setPicked(t.id)} accessibilityRole="radio" accessibilityState={{ checked: on }}>
                  <View style={[st.tier, on && st.tierOn]}>
                    <View style={{ flex: 1 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        <Text style={st.title}>{t.name}</Text>
                        {isCurrent ? <Text style={st.tag}>CURRENT</Text> : null}
                      </View>
                      <Small>
                        {t.monthly_credits} classes a month
                        {t.price_pence > 0 && t.monthly_credits > 0 ? ` · ${pounds(Math.round(t.price_pence / t.monthly_credits))} a class` : ''}
                      </Small>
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
              <View style={[st.tier, { borderStyle: 'dashed' }]}>
                <View style={{ flex: 1 }}>
                  <Text style={st.title}>Pay as you go</Text>
                  <Small>No membership. Pay by card when you book.</Small>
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
            {confirmCancel ? (
              <Card style={{ borderColor: 'rgba(255,99,99,0.5)' }}>
                <Text style={st.title}>Cancel your membership?</Text>
                <Body muted style={{ marginVertical: 8 }}>
                  Your Direct Debit stops. You keep the credits you have until they expire, and can rejoin any time.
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

        <Card style={{ marginTop: 24 }}>
          <Text style={st.title}>The rules</Text>
          <Small style={st.rule}>• Each class uses one credit.</Small>
          <Small style={st.rule}>
            • {rules && rules.credit_valid_months === 1 ? 'Unused credits expire at the end of the month.' : 'Unused credits carry over to the next month, then expire.'} Your oldest credits are used first.
          </Small>
          <Small style={st.rule}>• Cancel at least {rules?.cancel_window_hours ?? 24} hours before and you get the credit back. Later than that, the credit is used.</Small>
          {rules ? <Small style={st.rule}>• {noShowRule(rules)}</Small> : null}
          <Small style={st.rule}>
            • Full class? Join the waiting list. If a space opens we’ll ask you if you want it, and you’ll have {minutesText(rules?.waitlist_offer_minutes ?? 120)} to accept before it goes to the next person. Nothing is taken unless you accept.
          </Small>
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  tier: { flexDirection: 'row', alignItems: 'center', padding: 18, borderRadius: 22, backgroundColor: colors.card, borderWidth: 1.5, borderColor: colors.line },
  tierOn: { borderColor: colors.pink, backgroundColor: colors.plum },
  title: { fontFamily: fonts.displayBold, fontSize: 18, color: colors.text },
  price: { fontFamily: fonts.display, fontSize: 22, color: colors.text },
  tag: { fontFamily: fonts.bodyBold, fontSize: 10, color: colors.hot, backgroundColor: colors.pinkSoft, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, overflow: 'hidden' },
  rule: { marginTop: 6 },
});
