import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Linking, Pressable, ScrollView, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { a, AdminHeader, Choice, Field, Stat } from '../../../components/admin';
import { ExerciseBests, summarise, type ExerciseSummary } from '../../../components/Progress';
import { Button, Card, ErrorText, Loading, Pill, Small } from '../../../components/ui';
import {
  addNote,
  adjustCredits,
  deleteNote,
  getMember,
  getNotes,
  memberBookings,
  removeStrike,
  setHolidayMode,
  deleteMember,
  memberCreditLots,
  setProgressAccess,
  updateMember,
  type MemberBooking,
  type Note,
} from '../../../lib/admin';
import {
  friendlyError,
  getSettings,
  nextMonthCredits,
  getStrikes,
  progressHistory,
  getTiers,
  manageMembership,
  strikeCounts,
  strikeOutcome,
  type Profile,
  type Strike,
  type Tier,
} from '../../../lib/api';
import { dateMedium, time } from '../../../lib/format';
import { useSession } from '../../../lib/session';
import { colors, fonts } from '../../../theme';
import { empowerMe } from '../../../lib/features';

export default function AdminMember() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { profile: me } = useSession();
  const [m, setM] = useState<Profile | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const scroller = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const askDelete = () => {
    setConfirmDelete(true);
    scroller.current?.scrollTo({ y: 0, animated: true });
  };
  const [ahead, setAhead] = useState<{ n: number; from: string } | null>(null);
  const [tiers, setTiers] = useState<Tier[]>([]);
  const [notes, setNotes] = useState<Note[]>([]);
  const [hist, setHist] = useState<MemberBooking[]>([]);
  const [strikes, setStrikes] = useState<Strike[]>([]);
  const [progress, setProgress] = useState<ExerciseSummary[]>([]); // Empower Me, only if she shares it
  const [strikeMonths, setStrikeMonths] = useState(0);
  const [tier, setTier] = useState<string | null>(null);
  const [status, setStatus] = useState('none');
  const [role, setRole] = useState('member');
  const [delta, setDelta] = useState('');
  const [why, setWhy] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const [done, setDone] = useState('');

  const load = useCallback(async () => {
    try {
      const [p, t, n, h, sk, se] = await Promise.all([getMember(id), getTiers(), getNotes(id), memberBookings(id), getStrikes(id), getSettings()]);
      setStrikes(sk);
      memberCreditLots(id)
        .then((l) => setAhead(nextMonthCredits(l)))
        .catch(() => setAhead(null));
      setStrikeMonths(se.strike_expiry_months);
      setM(p);
      setTiers(t);
      setNotes(n);
      setHist(h);
      setTier(p.tier_id);
      setStatus(p.membership_status);
      setRole(p.role);
      if (p.share_progress)
        progressHistory(id)
          .then((r) => setProgress(summarise(r)))
          .catch(() => setProgress([]));
      else setProgress([]);
    } catch (e) {
      setErr(friendlyError(e));
    }
  }, [id]);
  useEffect(() => {
    load();
  }, [load]);

  async function run(key: string, fn: () => Promise<unknown>, ok: string) {
    setErr('');
    setDone('');
    setBusy(key);
    try {
      await fn();
      await load();
      setDone(ok);
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setBusy(null);
    }
  }

  if (!m) return err ? <ErrorText>{err}</ErrorText> : <Loading />;
  const changed = tier !== m.tier_id || status !== m.membership_status || role !== m.role;
  const paused = m.membership_status === 'paused';
  const dd = Boolean(m.gocardless_subscription_id);

  // a plan change on a Direct Debit also changes the amount GoCardless takes
  const saveMembership = () =>
    run(
      'mem',
      async () => {
        if (dd && tier && tier !== m.tier_id)
          await manageMembership('change_plan', {
            member_id: m.id,
            tier_id: tier,
          });
        await updateMember(m.id, role, tier, status);
      },
      dd && tier !== m.tier_id ? 'Saved. The Direct Debit changes from the next payment.' : 'Membership saved',
    );
  const d = parseInt(delta, 10);
  const attended = hist.filter((b) => b.status === 'attended').length;
  const thisMonth = new Date().toISOString().slice(0, 7);
  const lateThisMonth = strikes.filter((x) => x.kind === 'late_cancel' && !x.removed_at && x.created_at.slice(0, 7) === thisMonth).length;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.ink }}>
      <AdminHeader
        title={m.full_name || 'Member'}
        right={
          m.role === 'admin' ? null : (
            <Pressable accessibilityRole="button" accessibilityLabel="Delete member" onPress={askDelete} style={{ minHeight: 44, paddingHorizontal: 12, justifyContent: 'center' }}>
              <Text style={{ fontFamily: fonts.bodyBold, fontSize: 15, color: colors.red }}>Delete</Text>
            </Pressable>
          )
        }
      />
      <ScrollView ref={scroller} contentContainerStyle={a.page}>
        {confirmDelete ? (
          <Card style={{ gap: 10, marginBottom: 18, borderColor: 'rgba(255,99,99,0.5)' }}>
            <Text style={a.rowTitle}>Delete {m.full_name || m.email}?</Text>
            <Small>
              This stops her Direct Debit and removes her account, bookings, credits and notes. It can’t be undone. Payment records are kept for your accounts.
            </Small>
            <Button
              kind="danger"
              title="Yes, delete her account"
              loading={busy === 'delete'}
              onPress={async () => {
                setErr('');
                setBusy('delete');
                try {
                  await deleteMember(m.id);
                  router.back();
                } catch (e) {
                  setErr(friendlyError(e));
                  setBusy(null);
                }
              }}
            />
            <Button kind="ghost" title="Keep her" onPress={() => setConfirmDelete(false)} />
          </Card>
        ) : null}
        <View style={{ flexDirection: 'row', gap: 16, flexWrap: 'wrap' }}>
          {m.email ? (
            <Pressable onPress={() => Linking.openURL(`mailto:${m.email}`)}>
              <Small style={{ color: colors.hot }}>{m.email}</Small>
            </Pressable>
          ) : null}
          {m.phone ? (
            <Pressable onPress={() => Linking.openURL(`tel:${m.phone}`)}>
              <Small style={{ color: colors.hot }}>{m.phone}</Small>
            </Pressable>
          ) : null}
        </View>

        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            gap: 10,
            marginTop: 16,
          }}
        >
          <Stat n={m.credits} label={m.holiday_mode ? 'credits to use now (Holiday Mode)' : 'credits to use now'} tone={colors.hot} />
          {ahead && !m.holiday_mode ? <Stat n={`+${ahead.n}`} label={`next month’s, from ${dateMedium(new Date(ahead.from))}`} /> : null}
          <Stat n={attended} label="attended (recent)" />
          <Stat n={lateThisMonth} label={lateThisMonth === 1 ? 'late cancel this month' : 'late cancels this month'} tone={lateThisMonth ? colors.red : undefined} />
          <Stat n={m.pending_penalty} label="off next month" tone={m.pending_penalty ? colors.red : undefined} />
        </View>

        <Text style={a.section}>Membership</Text>
        <Card style={{ gap: 14 }}>
          <Small>Plan</Small>
          <Choice
            value={tier}
            onChange={setTier}
            options={[
              { value: null, label: 'None' },
              ...tiers.map((t) => ({
                value: t.id,
                label: `${t.name} (${t.monthly_credits})`,
              })),
            ]}
          />
          <Small>Status</Small>
          {paused ? (
            <Text style={a.rowTitle}>
              Paused
              {m.paused_at ? ` since ${dateMedium(new Date(m.paused_at))}` : ''}
            </Text>
          ) : (
            <Choice
              value={status}
              onChange={setStatus}
              options={[
                { value: 'active', label: 'Active' },
                { value: 'past_due', label: 'Payment due' },
                { value: 'cancelled', label: 'Cancelled' },
                { value: 'none', label: 'None' },
              ]}
            />
          )}
          <Small>Access</Small>
          <Choice
            value={role}
            onChange={setRole}
            options={[
              { value: 'member', label: 'Member' },
              { value: 'admin', label: 'Studio admin' },
            ]}
          />
          {m.id === me?.id ? <Small>You can’t remove your own admin access.</Small> : null}
          <Small>
            {dd ? 'Paid by Direct Debit. ' : 'No Direct Debit linked (cash, or set up before the app: use “Link Direct Debits” on the Members page). '}
            Payments normally update this by themselves. Change it here to fix a mistake.
          </Small>
          {m.cancel_requested_at ? (
            <Small style={{ color: colors.citrus }}>
              She has cancelled (one month’s notice). {m.final_payment_date ? `Her final Direct Debit is on ${dateMedium(new Date(`${m.final_payment_date}T12:00:00Z`))}; after` : 'After'} that it stops by itself.
            </Small>
          ) : null}
          <Button title="Save membership" disabled={!changed} loading={busy === 'mem'} onPress={saveMembership} />
          {m.membership_status === 'active' || paused ? (
            <Button
              kind="ghost"
              title={paused ? 'Restart membership' : 'Pause membership'}
              loading={busy === 'pause'}
              onPress={() =>
                run(
                  'pause',
                  () =>
                    manageMembership(paused ? 'resume' : 'pause', {
                      member_id: m.id,
                    }),
                  paused
                    ? `Restarted.${dd ? ' Direct Debit payments start again.' : ''}`
                    : `Paused. ${dd ? 'No Direct Debit payments are taken, and her' : 'Her'} credits won’t expire until you restart it.`,
                )
              }
            />
          ) : null}
          {paused ? null : <Small>Pausing stops {dd ? 'Direct Debit payments and ' : ''}credits expiring, for injury, pregnancy or other exceptional reasons.</Small>}
        </Card>

        <Text style={a.section}>Adjust credits</Text>
        <Card style={{ gap: 12 }}>
          <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-end' }}>
            <Field label="Add or remove" value={delta} onChangeText={setDelta} keyboardType="numbers-and-punctuation" placeholder="e.g. 2 or -1" />
          </View>
          <Field label="Reason (the member sees this)" value={why} onChangeText={setWhy} placeholder="e.g. Class moved by the studio" />
          <Button
            title={Number.isFinite(d) && d !== 0 ? `${d > 0 ? 'Add' : 'Remove'} ${Math.abs(d)} credit${Math.abs(d) === 1 ? '' : 's'}` : 'Adjust credits'}
            disabled={!Number.isFinite(d) || d === 0}
            loading={busy === 'cred'}
            onPress={() =>
              run(
                'cred',
                async () => {
                  await adjustCredits(m.id, d, why.trim());
                  setDelta('');
                  setWhy('');
                },
                'Credits updated',
              )
            }
          />
        </Card>

        <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 12 }}>
          <View style={{ flex: 1 }}>
            <Text style={a.rowTitle}>Holiday Mode</Text>
            <Small>
              {m.holiday_mode
                ? 'She can use next month’s credits now. Whatever she uses won’t be there next month. Switch off when she’s booked.'
                : 'Going away next month? Let her use next month’s credits for classes this month.'}
            </Small>
          </View>
          <Switch
            accessibilityLabel="Holiday Mode"
            value={!!m.holiday_mode}
            disabled={busy === 'holiday'}
            onValueChange={(v) => run('holiday', () => setHolidayMode(m.id, v), v ? 'Holiday Mode is on' : 'Holiday Mode is off')}
            trackColor={{ true: colors.pink, false: '#333' }}
            thumbColor="#fff"
            {...({ activeThumbColor: '#fff' } as object)}
          />
        </Card>

        <Text style={a.section}>Late cancellations and no-shows</Text>
        <View style={a.list}>
          {strikes.length === 0 ? (
            <View style={a.row}>
              <Small>None</Small>
            </View>
          ) : (
            strikes.map((x) => {
              const counts = strikeCounts(x, strikeMonths);
              const pen = strikeOutcome(x);
              return (
                <View key={x.id} style={[a.row, { flexWrap: 'wrap' }]}>
                  <View style={{ flex: 1, minWidth: 160 }}>
                    <Text
                      style={[
                        a.rowTitle,
                        !counts && {
                          color: colors.text3,
                          textDecorationLine: 'line-through',
                        },
                      ]}
                    >
                      {x.kind === 'late_cancel' ? 'Late cancel · ' : 'No-show · '}
                      {x.class_name}
                    </Text>
                    <Small>
                      {x.class_at ? `${dateMedium(new Date(x.class_at))} · ` : ''}
                      {x.removed_at ? 'Excused' : counts ? pen : 'Expired'}
                    </Small>
                  </View>
                  {!x.removed_at ? (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => run(x.id + 'r', () => removeStrike(x.id), 'Excused. The member has been told.')}
                      style={{ minHeight: 44, justifyContent: 'center' }}
                    >
                      <Small style={{ color: colors.hot }}>{busy === x.id + 'r' ? '…' : 'Excuse'}</Small>
                    </Pressable>
                  ) : null}
                </View>
              );
            })
          )}
        </View>
        <Small style={{ marginTop: 6 }}>
          Only you can see this. The first late cancellation each month is a strike and her credit is returned; after that, the class credit is lost. Excusing one (for example, an
          emergency) removes it, gives her credit back and tells her.
        </Small>

        {empowerMe() ? (
          <>
            <Text style={a.section}>Empower Me progress</Text>
            <Card
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                marginBottom: 12,
              }}
            >
              <View style={{ flex: 1 }}>
                <Text style={a.rowTitle}>Early access</Text>
                <Small>
                  {m.progress_early_access ? 'She can use Empower Me now, including adding her own records.' : 'Let her use Empower Me before you switch it on for everyone.'}
                </Small>
              </View>
              <Switch
                accessibilityLabel="Early access to Empower Me"
                value={!!m.progress_early_access}
                disabled={busy === 'early'}
                onValueChange={(v) => run('early', () => setProgressAccess(m.id, v), v ? 'Early access to Empower Me is on' : 'Early access switched off')}
                trackColor={{ true: colors.pink, false: '#333' }}
                thumbColor="#fff"
                {...({ activeThumbColor: '#fff' } as object)}
              />
            </Card>
            {m.share_progress ? (
              progress.length ? (
                <>
                  <Small style={{ marginBottom: 4 }}>She shares her progress with you. Tap an exercise to see her graph.</Small>
                  <ExerciseBests list={progress} />
                </>
              ) : (
                <Small>She shares her progress with you, but hasn’t logged a workout yet.</Small>
              )
            ) : (
              <Small>Private. Members choose whether to share their numbers with you (Empower Me → Share my progress with my coach).</Small>
            )}
          </>
        ) : null}

        <Text style={a.section}>Private notes</Text>
        <Card style={{ gap: 12 }}>
          {m.health_notes_consent ? (
            <>
              <Small>Only studio admins can see these. Keep them to what helps you coach safely.</Small>
              <Field label="New note" value={note} onChangeText={setNote} multiline placeholder="e.g. Recovering from knee injury, no jumping" />
              <Button
                title="Add note"
                disabled={!note.trim()}
                loading={busy === 'note'}
                onPress={() =>
                  run(
                    'note',
                    async () => {
                      await addNote(m.id, note.trim());
                      setNote('');
                    },
                    'Note added',
                  )
                }
              />
            </>
          ) : (
            <Small>
              This member hasn’t agreed to health notes yet. They can turn it on in their profile.
              {notes.length ? ' Older notes are kept below until you delete them.' : ''}
            </Small>
          )}
          {notes.map((n) => (
            <View
              key={n.id}
              style={{
                borderTopWidth: 1,
                borderTopColor: colors.line,
                paddingTop: 10,
              }}
            >
              <Text style={a.rowTitle}>{n.body}</Text>
              <View
                style={{
                  flexDirection: 'row',
                  justifyContent: 'space-between',
                  marginTop: 4,
                }}
              >
                <Small>
                  {dateMedium(new Date(n.created_at))}
                  {n.author ? ` · ${n.author.full_name}` : ''}
                </Small>
                <Pressable onPress={() => run(n.id, () => deleteNote(n.id), 'Note deleted')} hitSlop={8}>
                  <Small style={{ color: colors.red }}>Delete</Small>
                </Pressable>
              </View>
            </View>
          ))}
        </Card>

        <Text style={a.section}>Recent bookings</Text>
        <View style={a.list}>
          {hist.length === 0 ? (
            <View style={a.row}>
              <Small>No bookings yet</Small>
            </View>
          ) : (
            hist.map((b) => (
              <View key={b.id} style={a.row}>
                <View style={{ flex: 1 }}>
                  <Text style={a.rowTitle}>{b.session.class_type.name}</Text>
                  <Small>
                    {dateMedium(new Date(b.session.starts_at))} · {time(new Date(b.session.starts_at))}
                  </Small>
                </View>
                <Pill kind={b.status} />
              </View>
            ))
          )}
        </View>

        <ErrorText>{err}</ErrorText>
        {done ? <Small style={{ color: colors.green, marginTop: 12, textAlign: 'center' }}>{done}</Small> : null}

        {m.role === 'admin' ? null : (
          <>
            <Text style={a.section}>Delete member</Text>
            <Button kind="ghost" title="Delete member…" onPress={askDelete} />
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
