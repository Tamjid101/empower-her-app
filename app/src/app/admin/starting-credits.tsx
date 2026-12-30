// Launch: starting credits for members who already pay by Direct Debit. Preview first (who gets
// what, worked out from each member's next GoCardless payment), then give them in one tap.
// Safe to run again: members already given are skipped, so it also covers people linked later.
import { useCallback, useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { a, AdminHeader } from '../../components/admin';
import { Button, Card, ErrorText, Loading, Small } from '../../components/ui';
import { friendlyError, startingCredits, type StartingRow } from '../../lib/api';
import { colors, fonts } from '../../theme';

const nice = (ymd: string | null) => {
  if (!ymd) return '–';
  const d = new Date(`${ymd}T12:00:00Z`);
  return d.toLocaleDateString('en-GB', { timeZone: 'Europe/London', day: 'numeric', month: 'short' });
};

export default function StartingCredits() {
  const [data, setData] = useState<{ from: string; rows: StartingRow[]; total: number; unlinked: string[] } | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [done, setDone] = useState(false);

  const preview = useCallback(async () => {
    setErr('');
    try {
      setData(await startingCredits(false));
    } catch (e) {
      setErr(friendlyError(e));
      setData({ from: '', rows: [], total: 0, unlinked: [] });
    }
  }, []);
  useEffect(() => {
    preview();
  }, [preview]);

  async function give() {
    setBusy(true);
    setErr('');
    try {
      setData(await startingCredits(true));
      setDone(true);
      setConfirm(false);
    } catch (e) {
      setErr(friendlyError(e));
    }
    setBusy(false);
  }

  if (!data) return <Loading />;
  const toGive = data.rows.filter((r) => r.status === 'to give');
  const tone = (s: string) => (s === 'given' ? colors.green : s === 'to give' ? colors.text : s === 'already given' ? colors.text3 : colors.citrus);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.ink }}>
      <AdminHeader title="Starting credits" />
      <ScrollView contentContainerStyle={a.page}>
        <Small>
          Members who already pay by Direct Debit get their fair share of their plan’s credits until their first payment in the app, plus next month’s credits in advance. Next month’s can be booked now but only for classes from their next payment date, so nobody goes over their allowance (Holiday Mode on a member’s page lets them use them early). Their monthly payments then keep them a month ahead.
          Run <Text style={{ fontFamily: fonts.bodyBold, color: colors.text }}>Link Direct Debits</Text> first. Safe to run again later: anyone already given is skipped.
        </Small>

        <Text style={a.section}>{done ? 'Done' : 'Preview'}</Text>
        {data.rows.length === 0 ? (
          <Small>No members with a linked Direct Debit yet. Run Link Direct Debits on the dashboard first.</Small>
        ) : (
          <View style={a.list}>
            {data.rows.map((r) => (
              <View key={r.member_id} style={[a.row, { alignItems: 'flex-start' }]}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={a.rowTitle}>{r.name}</Text>
                  <Small>
                    {r.plan} ({r.monthly}/month) · next payment {nice(r.next_charge)}
                  </Small>
                  {r.now != null && r.next_charge ? (
                    <Small>
                      {r.now} to use now + {r.credits - r.now} for classes from {nice(r.next_charge)}
                    </Small>
                  ) : null}
                  <Small style={{ color: tone(r.status) }}>{r.status}</Small>
                </View>
                <Text style={{ fontFamily: fonts.displayBold, fontSize: 20, color: colors.text, fontVariant: ['tabular-nums'] }}>{r.credits}</Text>
              </View>
            ))}
          </View>
        )}

        {data.unlinked.length ? (
          <Card style={{ marginTop: 16, gap: 6 }}>
            <Text style={a.rowTitle}>Active, but no Direct Debit linked ({data.unlinked.length})</Text>
            <Small>These members won’t get starting credits automatically. Link them, or add credits on their page.</Small>
            <Small style={{ color: colors.text }}>{data.unlinked.join(', ')}</Small>
          </Card>
        ) : null}

        <ErrorText>{err}</ErrorText>
        {!done && toGive.length ? (
          confirm ? (
            <View style={{ gap: 10, marginTop: 18 }}>
              <Small style={{ color: colors.text }}>
                Give {data.total} credits to {toGive.length} member{toGive.length === 1 ? '' : 's'}? Each gets a message in the app.
              </Small>
              <Button title={`Yes, give ${data.total} credits`} loading={busy} onPress={give} />
              <Button title="Not yet" kind="ghost" onPress={() => setConfirm(false)} />
            </View>
          ) : (
            <Button title="Give starting credits" style={{ marginTop: 18 }} onPress={() => setConfirm(true)} />
          )
        ) : null}
        {done ? <Small style={{ marginTop: 12, color: colors.green }}>Starting credits given. Members can see them under Profile → Credit history.</Small> : null}
        <Button title="Refresh preview" kind="ghost" style={{ marginTop: 12 }} onPress={() => { setDone(false); preview(); }} />
      </ScrollView>
    </SafeAreaView>
  );
}
