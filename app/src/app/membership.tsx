import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Body, Button, Card, ErrorText, Loading, ModalHeader, Small } from '../components/ui';
import { friendlyError, getSettings, getTiers, openBillingPortal, startMembershipCheckout, type Settings, type Tier } from '../lib/api';
import { pounds } from '../lib/format';
import { useSession } from '../lib/session';
import { colors, fonts } from '../theme';

export default function Membership() {
  const { profile, refreshProfile } = useSession();
  const [tiers, setTiers] = useState<Tier[] | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState('');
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

  const active = profile?.membership_status === 'active' || profile?.membership_status === 'past_due';
  const onCard = Boolean(profile?.stripe_customer_id);

  async function pay(provider: 'stripe' | 'gocardless') {
    if (!picked) return;
    setErr('');
    setBusy(provider);
    try {
      const url = await startMembershipCheckout(picked, provider);
      await WebBrowser.openAuthSessionAsync(url, 'empowerher://');
      // the webhook may take a few seconds to top up credits
      await refreshProfile();
      setTimeout(refreshProfile, 4000);
    } catch (e) {
      setErr(friendlyError(e) || "We couldn't open the payment page. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  async function manage() {
    setErr('');
    setBusy('portal');
    try {
      await WebBrowser.openAuthSessionAsync(await openBillingPortal(), 'empowerher://');
      await refreshProfile();
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.ink }}>
      <ModalHeader title="Membership" onClose={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: 48 }}>
        {active ? (
          <Card style={{ marginBottom: 18, borderColor: profile?.membership_status === 'past_due' ? 'rgba(255,99,99,0.5)' : colors.line }}>
            <Text style={st.title}>{tiers?.find((t) => t.id === profile?.tier_id)?.name ?? 'Your'} membership</Text>
            <Small>
              {profile?.membership_status === 'past_due'
                ? 'Your last payment didn\'t go through. Update your payment details to keep booking.'
                : `You have ${profile?.credits ?? 0} credits left this month.`}
            </Small>
            {profile && profile.pending_penalty > 0 ? (
              <Small style={{ color: colors.red, marginTop: 6 }}>
                {profile.pending_penalty} credit{profile.pending_penalty === 1 ? '' : 's'} will come off next month for missed classes.
              </Small>
            ) : null}
            {onCard ? (
              <Button kind="ghost" title="Payment details and invoices" onPress={manage} loading={busy === 'portal'} style={{ marginTop: 14 }} />
            ) : (
              <Small style={{ marginTop: 10 }}>To change or cancel a Direct Debit, message the studio.</Small>
            )}
          </Card>
        ) : (
          <Body muted style={{ marginBottom: 18 }}>
            Pick a plan. Your credits are added as soon as your first payment goes through, and top up every month.
          </Body>
        )}

        {!tiers ? (
          <Loading />
        ) : (
          <View style={{ gap: 12 }}>
            {tiers.map((t) => {
              const on = picked === t.id;
              const current = active && profile?.tier_id === t.id;
              return (
                <Pressable key={t.id} onPress={() => setPicked(t.id)} accessibilityRole="radio" accessibilityState={{ checked: on }}>
                  <View style={[st.tier, on && st.tierOn]}>
                    <View style={{ flex: 1 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        <Text style={st.title}>{t.name}</Text>
                        {current ? <Text style={st.tag}>CURRENT</Text> : null}
                      </View>
                      <Small>{t.monthly_credits} classes a month</Small>
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      <Text style={st.price}>{t.price_pence > 0 ? pounds(t.price_pence) : '—'}</Text>
                      <Small>{t.price_pence > 0 ? 'per month' : 'price to follow'}</Small>
                    </View>
                  </View>
                </Pressable>
              );
            })}
          </View>
        )}

        {tiers && !active ? (
          <View style={{ marginTop: 22, gap: 10 }}>
            <Button title="Pay by card" onPress={() => pay('stripe')} loading={busy === 'stripe'} disabled={!picked || Boolean(busy)} />
            <Button kind="ghost" title="Pay by Direct Debit" onPress={() => pay('gocardless')} loading={busy === 'gocardless'} disabled={!picked || Boolean(busy)} />
            <Small style={{ textAlign: 'center', marginTop: 4 }}>
              Payments open on a secure Stripe or GoCardless page. Direct Debit credits arrive once the first payment clears (a few working days).
            </Small>
          </View>
        ) : null}
        {tiers && active ? (
          <Small style={{ marginTop: 14, textAlign: 'center' }}>
            {onCard ? 'To change plan, use “Payment details and invoices” above.' : 'To change plan, message the studio.'}
          </Small>
        ) : null}

        <ErrorText>{err}</ErrorText>

        <Card style={{ marginTop: 24 }}>
          <Text style={st.title}>The rules</Text>
          <Small style={st.rule}>• Each class uses one credit.</Small>
          <Small style={st.rule}>• Cancel at least {rules?.cancel_window_hours ?? 24} hours before and you get the credit back.</Small>
          <Small style={st.rule}>• Missing a class without telling the studio takes one credit off next month.</Small>
          <Small style={st.rule}>• {rules?.credits_roll_over ? 'Unused credits carry over to the next month.' : "Unused credits don't carry over to the next month."}</Small>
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
