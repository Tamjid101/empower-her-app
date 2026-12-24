import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { TierBadge } from '../../components/TierBadge';
import { Body, Button, Card, Chevron, CountBadge, ErrorText, H1, Label, Small } from '../../components/ui';
import { deleteMyAccount, friendlyError, getTiers, myAttendedCount, myBookings, myCalendarToken, myReferralCode, myReferrals, updateMyProfile, type MyBooking, type Tier, getSettings } from '../../lib/api';
import { inviteLink, shareInvite } from '../../lib/referral';
import { subscribeToMyClasses } from '../../lib/calendar';
import { useSession } from '../../lib/session';
import { supabase } from '../../lib/supabase';
import { disableWebPush, enableWebPush, forgetWebPush, webPushState, type WebPushState } from '../../lib/webpush';
import { colors, fonts } from '../../theme';
import { empowerMe } from '../../lib/features';
import { startTour } from '../../lib/tour';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export default function Profile() {
  const { profile, refreshProfile, version, unread } = useSession();
  const [hist, setHist] = useState<MyBooking[]>([]);
  // counted on the server, the same way milestone messages are (the history list is capped)
  const [attended, setAttended] = useState<number | null>(null);
  // her private calendar link, fetched ahead so tapping the button opens the calendar straight away
  // (browsers block windows that open after waiting on the server)
  const [calToken, setCalToken] = useState<string | null>(null);
  useEffect(() => {
    myCalendarToken().then(setCalToken).catch(() => {});
  }, []);
  // Empower Me shows once Fatima switches it on (she can see it before then)
  const [progressOn, setProgressOn] = useState(false);
  useEffect(() => {
    getSettings().then((st) => setProgressOn(!!st?.progress_enabled)).catch(() => {});
    // (early access is on her profile)
  }, []);
  const [tiers, setTiers] = useState<Tier[]>([]);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState('');
  const [err, setErr] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [push, setPush] = useState<WebPushState>('native');
  useEffect(() => {
    webPushState().then(setPush);
  }, []);

  async function togglePush(on: boolean) {
    try {
      setPush(on ? await enableWebPush() : await disableWebPush());
    } catch (e) {
      setErr(friendlyError(e));
    }
  }

  async function signOut() {
    await forgetWebPush().catch(() => {});
    // phone app: stop this phone getting her notifications once she's signed out
    if (Platform.OS !== 'web' && profile?.id) {
      await supabase.from('profiles').update({ expo_push_token: null }).eq('id', profile.id).then(() => {}, () => {});
    }
    await supabase.auth.signOut();
  }

  const load = useCallback(async () => {
    try {
      const [b, t, n] = await Promise.all([myBookings(), getTiers(), myAttendedCount().catch(() => null)]);
      setHist(b);
      setAttended(n);
      setTiers(t);
    } catch (e) {
      setErr(friendlyError(e));
    }
  }, []);
  useEffect(() => {
    load();
  }, [load, version]);
  useFocusEffect(useCallback(() => void load(), [load]));

  const stats = useMemo(() => passport(hist), [hist]);
  const tier = tiers.find((t) => t.id === profile?.tier_id);

  async function saveName() {
    try {
      await updateMyProfile({ full_name: name.trim() });
      await refreshProfile();
      setEditing(false);
    } catch (e) {
      setErr(friendlyError(e));
    }
  }

  async function setFlag(field: 'email_opt_in' | 'health_notes_consent', value: boolean) {
    try {
      await updateMyProfile({ [field]: value });
      await refreshProfile();
    } catch (e) {
      setErr(friendlyError(e));
    }
  }

  async function deleteAccount() {
    setBusy(true);
    try {
      await deleteMyAccount();
      await supabase.auth.signOut();
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  const p = profile;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.ink }} edges={['top']}>
      <ScrollView contentContainerStyle={st.wrap}>
        <H1 style={{ marginTop: 8, marginBottom: 14, fontSize: 34, lineHeight: 40 }}>Profile</H1>

        <View style={st.pass}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <View style={{ flex: 1 }}>
              <Text style={st.passSub}>
                {profile ? `Member since ${MONTHS[new Date(profile.created_at).getMonth()]} ${new Date(profile.created_at).getFullYear()}` : ''}
              </Text>
              <Text style={st.passName} numberOfLines={2} adjustsFontSizeToFit>{profile?.full_name || 'Member'}</Text>
            </View>
            <View style={{ marginLeft: 10 }}>
              <TierBadge tier={tier?.name} />
            </View>
          </View>
          <View style={st.big}>
            <Big n={String(attended ?? stats.attended)} label="classes attended" />
            <Big n={String(stats.streak)} label="week streak" />
            <Big n={stats.hours} label="hours trained" />
            <Big n={stats.favCoach ?? '–'} label="favourite coach" />
          </View>
        </View>

        <Label style={st.h}>Classes per month</Label>
        <View style={st.months}>
          {stats.months.map((m) => (
            <View key={m.label} style={st.monthCol}>
              <Text style={st.monthN}>{m.n}</Text>
              <View style={[st.monthBar, { height: 6 + (m.n / Math.max(1, stats.maxMonth)) * 64 }, m.current && { backgroundColor: colors.pink }]} />
              <Small style={m.current ? { color: colors.text } : undefined}>{m.label}</Small>
            </View>
          ))}
        </View>

        <Label style={st.h}>Milestones</Label>
        <Milestones attended={attended ?? stats.attended} />

        <Label style={st.h}>Membership</Label>
        <Card>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <View>
              <Text style={st.rowTitle}>{tier ? `${tier.name} membership` : 'No membership yet'}</Text>
              <Small>
                {profile?.membership_status === 'active'
                  ? `${tier?.monthly_credits ?? 0} classes a month`
                  : profile?.membership_status === 'past_due'
                    ? 'Payment needs attention'
                    : profile?.membership_status === 'paused'
                      ? 'Paused'
                      : 'Choose a plan, or pay as you go'}
              </Small>
            </View>
            <Pressable onPress={() => router.push('/credits')} style={{ alignItems: 'flex-end' }}>
              <Text style={st.credits}>{profile?.credits ?? 0}</Text>
              <Small>credits left</Small>
            </Pressable>
          </View>
          <Button title={profile && ['active', 'past_due', 'paused'].includes(profile.membership_status) ? 'Manage membership' : 'Choose a membership'} onPress={() => router.push('/membership')} style={{ marginTop: 14 }} />
        </Card>

        <Label style={st.h}>Account</Label>
        <Card style={{ padding: 0 }}>
          {editing ? (
            <View style={{ padding: 16, gap: 10 }}>
              <TextInput value={name} onChangeText={setName} style={st.input} placeholder="Your name" placeholderTextColor={colors.text3} autoFocus />
              <Button title="Save" onPress={saveName} />
            </View>
          ) : (
            <Row title="Name" value={profile?.full_name || 'Add your name'} onPress={() => { setName(profile?.full_name ?? ''); setEditing(true); }} />
          )}
          <Row title="Email" value={profile?.email ?? ''} />
          <Row title="Messages" value="›" badge={unread} onPress={() => router.push('/notifications')} />
          {empowerMe() && (progressOn || profile?.progress_early_access || profile?.role === 'admin') ? <Row title="Empower Me - My Progress" value="›" onPress={() => router.push('/progress')} /> : null}
          <Row title="Credit history" value="›" onPress={() => router.push('/credits')} />
          <Row title="App tour" value="›" onPress={() => { router.navigate('/'); setTimeout(startTour, 400); }} />
          <Row title="Privacy policy" value="›" onPress={() => router.push('/privacy')} />
          {push === 'off' || push === 'on' || push === 'blocked' || push === 'needs-install' ? (
            <ToggleRow
              title="Phone notifications"
              sub={
                push === 'blocked'
                  ? "Blocked on this phone. Allow them for this site in your phone's settings."
                  : push === 'needs-install'
                    ? 'Add the app to your Home Screen first, then open it from there.'
                    : 'Reminders, waiting list spaces and studio news'
              }
              value={push === 'on'}
              disabled={push === 'blocked' || push === 'needs-install'}
              onChange={togglePush}
            />
          ) : null}
          <ToggleRow title="Booking emails" sub="Confirmations and reminders" value={p?.email_opt_in ?? true} onChange={(v) => setFlag('email_opt_in', v)} />
          <ToggleRow
            title="Health notes"
            sub="Let your coach keep private notes on injuries or health to keep you safe"
            value={p?.health_notes_consent ?? false}
            onChange={(v) => setFlag('health_notes_consent', v)}
          />
          {profile?.role === 'admin' ? <Row title="Studio dashboard" value="›" onPress={() => router.push('/admin')} highlight /> : null}
        </Card>

        <BringAFriend />

        {/* one-time: her bookings then appear in her phone's calendar by themselves */}
        <Card style={{ marginTop: 16, gap: 8 }}>
          <Text style={st.rowTitle}>Sync my classes to my calendar</Text>
          <Small>
            Set it up once and every class you book appears in your calendar automatically, and cancelled ones disappear. Google Calendar can take a few hours to show new bookings.
          </Small>
          <Button
            kind="ghost"
            title="Set up calendar sync"
            disabled={!calToken}
            onPress={() => calToken && subscribeToMyClasses(calToken)}
          />
        </Card>

        <Card style={{ marginTop: 16 }}>
          <Text style={st.rowTitle}>Empower Her Club</Text>
          <Small>Private Studio Gym, Woodford IG8 0AX</Small>
          <Small>07960 405088 · Empowerherbooking@gmail.com</Small>
        </Card>

        <ErrorText>{err}</ErrorText>
        <Button kind="ghost" title="Sign out" onPress={signOut} style={{ marginTop: 16 }} />
        {confirmDelete ? (
          <Card style={{ marginTop: 12, borderColor: 'rgba(255,99,99,0.5)' }}>
            <Body>This deletes your account, bookings and credits for good, and stops your Direct Debit.</Body>
            <Button kind="danger" title="Delete my account" onPress={deleteAccount} loading={busy} style={{ marginTop: 12 }} />
            <Button kind="ghost" title="Keep my account" onPress={() => setConfirmDelete(false)} style={{ marginTop: 8 }} />
          </Card>
        ) : (
          <Pressable onPress={() => setConfirmDelete(true)} style={{ padding: 16, alignItems: 'center' }}>
            <Small>Delete my account</Small>
          </Pressable>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function passport(hist: MyBooking[]) {
  const attended = hist.filter((b) => b.status === 'attended' || (b.status === 'booked' && new Date(b.session.starts_at) < new Date()));
  const minutes = attended.reduce((a, b) => a + b.session.class_type.duration_min, 0);
  const coaches = new Map<string, number>();
  attended.forEach((b) => b.session.trainer && coaches.set(b.session.trainer.name, (coaches.get(b.session.trainer.name) ?? 0) + 1));
  const favCoach = [...coaches.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

  // consecutive weeks (Mon-start) with at least one class, counting back from this or last week
  const weekOf = (d: Date) => {
    const x = new Date(d);
    x.setHours(0, 0, 0, 0);
    x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
    return x.getTime();
  };
  const weeks = new Set(attended.map((b) => weekOf(new Date(b.session.starts_at))));
  let streak = 0;
  let w = weekOf(new Date());
  if (!weeks.has(w)) w -= 7 * 86400000;
  while (weeks.has(w)) {
    streak++;
    w -= 7 * 86400000;
  }

  const now = new Date();
  const months = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - 5 + i, 1);
    const n = attended.filter((b) => {
      const s = new Date(b.session.starts_at);
      return s.getFullYear() === d.getFullYear() && s.getMonth() === d.getMonth();
    }).length;
    return { label: MONTHS[d.getMonth()], n, current: i === 5 };
  });
  return {
    attended: attended.length,
    hours: (minutes / 60).toFixed(minutes % 60 ? 1 : 0),
    favCoach,
    streak,
    months,
    maxMonth: Math.max(...months.map((m) => m.n)),
  };
}

// Bring a friend: share her invite link. The friend's first class is free; when the friend joins a
// monthly plan they both get a free class.
function BringAFriend() {
  const [code, setCode] = useState<string | null>(null);
  const [stats, setStats] = useState<{ joined: number; rewarded: number } | null>(null);
  const [msg, setMsg] = useState('');
  useEffect(() => {
    myReferralCode().then(setCode).catch(() => {});
    myReferrals().then(setStats).catch(() => {});
  }, []);
  return (
    <Card style={{ marginTop: 16, gap: 8, borderWidth: 1.5, borderColor: colors.pink }}>
      <Text style={st.rowTitle}>Bring a friend 💕</Text>
      <Small>Your friend’s first class is free. When she joins a monthly plan, you both get a free class.</Small>
      {stats && stats.joined > 0 ? (
        <Small style={{ color: colors.text }}>
          {stats.joined} friend{stats.joined === 1 ? '' : 's'} joined · {stats.rewarded} on a monthly plan
        </Small>
      ) : null}
      <Button
        title="Share my invite link"
        disabled={!code}
        onPress={() =>
          code &&
          shareInvite(code).then((r) => setMsg(r === 'copied' ? 'Link copied. Paste it into WhatsApp or a message.' : r === 'failed' ? `Your link: ${inviteLink(code)}` : ''))
        }
      />
      {msg ? <Small>{msg}</Small> : null}
    </Card>
  );
}

// 25, 50, 100 and 200 classes: reached ones in pink, and how many to go for the next
const MILESTONES = [25, 50, 100, 200];
function Milestones({ attended }: { attended: number }) {
  const next = MILESTONES.find((m) => attended < m);
  return (
    <View>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        {MILESTONES.map((m) => {
          const got = attended >= m;
          return (
            <View
              key={m}
              accessibilityLabel={`${m} classes${got ? ', reached' : ''}`}
              style={[st.ms, got ? { backgroundColor: colors.pink, borderColor: colors.pink } : m === next ? { borderColor: colors.pink } : null]}
            >
              <Text style={[st.msN, got && { color: colors.ink }]}>{m}</Text>
              <Text style={[st.msL, got && { color: colors.ink }]}>{got ? 'done ✓' : 'classes'}</Text>
            </View>
          );
        })}
      </View>
      <Small style={{ marginTop: 8 }}>
        {next ? `${next - attended} more class${next - attended === 1 ? '' : 'es'} to reach ${next}.` : 'All milestones reached. Incredible!'}
      </Small>
    </View>
  );
}

const Big = ({ n, label }: { n: string; label: string }) => (
  <View style={st.bigCell}>
    <Text style={st.bigN} numberOfLines={1} adjustsFontSizeToFit>{n}</Text>
    <Text style={st.bigL}>{label}</Text>
  </View>
);

function Row({ title, value, onPress, highlight, badge = 0 }: { title: string; value: string; onPress?: () => void; highlight?: boolean; badge?: number }) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} accessibilityRole={onPress ? 'button' : undefined} style={({ pressed }) => [st.row, pressed && { backgroundColor: colors.card2 }]}>
      <Text style={[st.rowTitle, highlight && { color: colors.hot }, badge > 0 && { flex: 1 }]}>{title}</Text>
      <CountBadge n={badge} style={{ marginRight: 8 }} />
      {value === '›' ? <Chevron color={highlight ? colors.hot : colors.text2} /> : <Text style={st.rowValue} numberOfLines={1}>{value}</Text>}
    </Pressable>
  );
}
function ToggleRow({ title, sub, value, onChange, disabled }: { title: string; sub: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <View style={st.row}>
      <View style={{ flex: 1, paddingRight: 12 }}>
        <Text style={st.rowTitle}>{title}</Text>
        <Small>{sub}</Small>
      </View>
      <Switch value={value} onValueChange={onChange} disabled={disabled} accessibilityLabel={title} trackColor={{ true: colors.pink, false: '#333' }} thumbColor="#fff" {...({ activeThumbColor: "#fff" } as object)} />
    </View>
  );
}

const st = StyleSheet.create({
  wrap: { padding: 18, paddingBottom: 48 },
  h: { marginTop: 24, marginBottom: 10 },
  pass: { marginHorizontal: -18, paddingHorizontal: 20, paddingTop: 18, paddingBottom: 16, backgroundColor: colors.card },
  passName: { fontFamily: fonts.display, fontSize: 38, lineHeight: 40, color: colors.pink, textTransform: 'uppercase', marginTop: 4, letterSpacing: -0.5 },
  passSub: { fontFamily: fonts.bodySemi, fontSize: 15, color: colors.pink },
  big: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 14, marginTop: 16, paddingTop: 12, borderTopWidth: 1.5, borderTopColor: 'rgba(228,31,144,0.4)' },
  bigCell: { width: '50%' },
  ms: { flex: 1, aspectRatio: 1, maxWidth: 84, borderRadius: 999, borderWidth: 2, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' },
  msN: { fontFamily: fonts.display, fontSize: 22, lineHeight: 24, color: colors.text },
  msL: { fontFamily: fonts.bodySemi, fontSize: 11, color: colors.text3 },
  bigN: { fontFamily: fonts.display, fontSize: 34, lineHeight: 38, color: colors.pink, textTransform: 'uppercase', marginRight: 8 },
  bigL: { fontFamily: fonts.bodySemi, fontSize: 13, color: colors.pink },
  months: { flexDirection: 'row', alignItems: 'flex-end', gap: 10, height: 130 },
  monthCol: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', gap: 6 },
  monthN: { fontFamily: fonts.displayBold, fontSize: 15, color: colors.text },
  monthBar: { width: '100%', maxWidth: 34, borderRadius: 3, backgroundColor: colors.dim },
  credits: { fontFamily: fonts.display, fontSize: 30, color: colors.text },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: colors.line, minHeight: 52 },
  rowTitle: { fontFamily: fonts.bodySemi, fontSize: 15, color: colors.text },
  rowValue: { fontFamily: fonts.body, fontSize: 14, color: colors.text3, flexShrink: 1, marginLeft: 12 },
  input: { height: 48, borderRadius: 10, backgroundColor: colors.ink2, borderWidth: 1, borderColor: colors.line, color: colors.text, paddingHorizontal: 14, fontFamily: fonts.body, fontSize: 16 },
});
