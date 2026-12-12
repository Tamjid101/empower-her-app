import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { a, AdminHeader, Field } from '../../components/admin';
import { Button, Card, ErrorText, Loading, Small } from '../../components/ui';
import {
  getClassTypes,
  getFullSettings,
  getTrainers,
  saveClassType,
  saveSettings,
  saveTier,
  saveTrainer,
  type ClassType,
  type FullSettings,
  type Trainer,
} from '../../lib/admin';
import { friendlyError, getTiers, type Tier } from '../../lib/api';
import { pounds } from '../../lib/format';
import { colors } from '../../theme';

const COLOURS = ['#E41F90', '#FF56B4', '#FFD166', '#B69CFF', '#8EF0B8', '#6EC8FF', '#FF8A5B'];
type Edit =
  | { kind: 'tier'; v: { id?: string; name: string; credits: string; price: string; stripe: string; gc: string; active: boolean } }
  | { kind: 'type'; v: { id?: string; name: string; description: string; colour: string; duration: string; cost: string; active: boolean } }
  | { kind: 'trainer'; v: { id?: string; name: string; bio: string; active: boolean } };

export default function Settings() {
  const [s, setS] = useState<FullSettings | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const [roll, setRoll] = useState(false);
  const [tiers, setTiers] = useState<Tier[]>([]);
  const [types, setTypes] = useState<ClassType[]>([]);
  const [trainers, setTrainers] = useState<Trainer[]>([]);
  const [edit, setEdit] = useState<Edit | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const [done, setDone] = useState('');

  const load = useCallback(async () => {
    try {
      const [st, t, ct, tr] = await Promise.all([getFullSettings(), getTiers(), getClassTypes(), getTrainers()]);
      setS(st);
      setRoll(st.credits_roll_over);
      setForm({
        cancel_window_hours: String(st.cancel_window_hours),
        checkin_opens_minutes: String(st.checkin_opens_minutes),
        reminder_minutes: String(st.reminder_minutes),
        noshow_credit_penalty: String(st.noshow_credit_penalty),
        default_capacity: String(st.default_capacity),
      });
      setTiers(t);
      setTypes(ct);
      setTrainers(tr);
    } catch (e) {
      setErr(friendlyError(e));
    }
  }, []);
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

  function saveRules() {
    const nums: Record<string, number> = {};
    for (const [k, v] of Object.entries(form)) {
      const n = Number(v);
      if (!Number.isInteger(n) || n < 0) return setErr('Use whole numbers for the rules');
      nums[k] = n;
    }
    if (nums.default_capacity < 1) return setErr('Spaces per class must be at least 1');
    run('rules', () => saveSettings({ ...nums, credits_roll_over: roll }), 'Rules saved');
  }

  function saveEdit() {
    if (!edit) return;
    if (!edit.v.name.trim()) return setErr('Give it a name');
    if (edit.kind === 'tier') {
      const v = edit.v;
      const credits = Number(v.credits);
      const price = Math.round(Number(v.price) * 100);
      if (!Number.isInteger(credits) || credits < 0 || !Number.isFinite(price) || price < 0) return setErr('Check the credits and price');
      return run(
        'edit',
        async () => {
          await saveTier({
            id: v.id,
            name: v.name.trim(),
            monthly_credits: credits,
            price_pence: price,
            stripe_price_id: v.stripe.trim() || null,
            gocardless_ref: v.gc.trim() || null,
            active: v.active,
            ...(v.id ? {} : { sort_order: tiers.length + 1 }),
          });
          setEdit(null);
        },
        'Plan saved',
      );
    }
    if (edit.kind === 'type') {
      const v = edit.v;
      const duration = Number(v.duration);
      const cost = Number(v.cost);
      if (!Number.isInteger(duration) || duration < 1 || !Number.isInteger(cost) || cost < 0) return setErr('Check the length and credit cost');
      return run(
        'edit',
        async () => {
          await saveClassType({ id: v.id, name: v.name.trim(), description: v.description.trim(), colour: v.colour, duration_min: duration, credits_cost: cost, active: v.active });
          setEdit(null);
        },
        'Class type saved',
      );
    }
    const v = edit.v;
    run(
      'edit',
      async () => {
        await saveTrainer({ id: v.id, name: v.name.trim(), bio: v.bio.trim(), active: v.active });
        setEdit(null);
      },
      'Coach saved',
    );
  }

  if (!s) return err ? <ErrorText>{err}</ErrorText> : <Loading />;
  const f = (k: string) => ({ value: form[k], onChangeText: (v: string) => setForm({ ...form, [k]: v }), keyboardType: 'number-pad' as const });

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.ink }}>
      <AdminHeader title="Settings" />
      <ScrollView contentContainerStyle={a.page}>
        {edit ? (
          <Card style={{ gap: 14 }}>
            <Text style={[a.section, { marginTop: 0, marginBottom: 0 }]}>
              {edit.v.id ? 'Edit' : 'New'} {edit.kind === 'tier' ? 'plan' : edit.kind === 'type' ? 'class type' : 'coach'}
            </Text>
            <Field label="Name" value={edit.v.name} onChangeText={(name) => setEdit({ ...edit, v: { ...edit.v, name } } as Edit)} />
            {edit.kind === 'tier' ? (
              <>
                <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-end' }}>
                  <Field label="Classes a month" value={edit.v.credits} keyboardType="number-pad" onChangeText={(credits) => setEdit({ kind: 'tier', v: { ...edit.v, credits } })} />
                  <Field label="Price per month (£)" value={edit.v.price} keyboardType="decimal-pad" onChangeText={(price) => setEdit({ kind: 'tier', v: { ...edit.v, price } })} />
                </View>
                <Field label="Stripe price ID" hint="From Stripe → Products. Starts with price_" value={edit.v.stripe} autoCapitalize="none" onChangeText={(stripe) => setEdit({ kind: 'tier', v: { ...edit.v, stripe } })} />
                <Field label="GoCardless reference (optional)" value={edit.v.gc} autoCapitalize="none" onChangeText={(gc) => setEdit({ kind: 'tier', v: { ...edit.v, gc } })} />
              </>
            ) : null}
            {edit.kind === 'type' ? (
              <>
                <Field label="Description" multiline value={edit.v.description} onChangeText={(description) => setEdit({ kind: 'type', v: { ...edit.v, description } })} />
                <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-end' }}>
                  <Field label="Length (minutes)" value={edit.v.duration} keyboardType="number-pad" onChangeText={(duration) => setEdit({ kind: 'type', v: { ...edit.v, duration } })} />
                  <Field label="Credits per class" value={edit.v.cost} keyboardType="number-pad" onChangeText={(cost) => setEdit({ kind: 'type', v: { ...edit.v, cost } })} />
                </View>
                <Small>Colour</Small>
                <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap' }}>
                  {COLOURS.map((c) => (
                    <Pressable
                      key={c}
                      accessibilityLabel={`Colour ${c}`}
                      onPress={() => setEdit({ kind: 'type', v: { ...edit.v, colour: c } })}
                      style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: c, borderWidth: 3, borderColor: edit.v.colour === c ? '#fff' : 'transparent' }}
                    />
                  ))}
                </View>
              </>
            ) : null}
            {edit.kind === 'trainer' ? <Field label="About (optional)" multiline value={edit.v.bio} onChangeText={(bio) => setEdit({ kind: 'trainer', v: { ...edit.v, bio } })} /> : null}
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Text style={a.rowTitle}>{edit.kind === 'tier' ? 'Members can choose this plan' : edit.kind === 'type' ? 'In use' : 'Coaching'}</Text>
              <Switch value={edit.v.active} onValueChange={(active) => setEdit({ ...edit, v: { ...edit.v, active } } as Edit)} trackColor={{ true: colors.pink, false: '#333' }} thumbColor="#fff" />
            </View>
            <Button title="Save" loading={busy === 'edit'} onPress={saveEdit} />
            <Button kind="ghost" title="Close" onPress={() => setEdit(null)} />
          </Card>
        ) : (
          <>
            <Text style={[a.section, { marginTop: 4 }]}>Plans</Text>
            <View style={a.list}>
              {tiers.map((t) => (
                <Pressable
                  key={t.id}
                  style={a.row}
                  onPress={() =>
                    setEdit({ kind: 'tier', v: { id: t.id, name: t.name, credits: String(t.monthly_credits), price: (t.price_pence / 100).toFixed(2), stripe: t.stripe_price_id ?? '', gc: t.gocardless_ref ?? '', active: t.active } })
                  }
                >
                  <View style={{ flex: 1 }}>
                    <Text style={[a.rowTitle, !t.active && { color: colors.text3 }]}>{t.name}</Text>
                    <Small>
                      {t.monthly_credits} classes · {t.price_pence ? pounds(t.price_pence) : 'no price yet'}
                      {t.stripe_price_id ? '' : ' · not linked to Stripe'}
                      {t.active ? '' : ' · hidden'}
                    </Small>
                  </View>
                  <Small>Edit</Small>
                </Pressable>
              ))}
            </View>
            <Button kind="ghost" title="Add a plan" style={{ marginTop: 10 }} onPress={() => setEdit({ kind: 'tier', v: { name: '', credits: '8', price: '', stripe: '', gc: '', active: true } })} />

            <Text style={a.section}>Booking rules</Text>
            <Card style={{ gap: 14 }}>
              <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-end' }}>
                <Field label="Free cancel up to (hours before)" {...f('cancel_window_hours')} />
                <Field label="Check-in opens (minutes before)" {...f('checkin_opens_minutes')} />
              </View>
              <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-end' }}>
                <Field label="Reminder (minutes before)" {...f('reminder_minutes')} />
                <Field label="Credits lost per no-show" {...f('noshow_credit_penalty')} />
              </View>
              <Field label="Spaces per class (default)" {...f('default_capacity')} />
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <View style={{ flex: 1 }}>
                  <Text style={a.rowTitle}>Unused credits carry over</Text>
                  <Small>Off: credits reset each month when the membership renews.</Small>
                </View>
                <Switch value={roll} onValueChange={setRoll} trackColor={{ true: colors.pink, false: '#333' }} thumbColor="#fff" />
              </View>
              <Button title="Save rules" loading={busy === 'rules'} onPress={saveRules} />
            </Card>

            <Text style={a.section}>Class types</Text>
            <View style={a.list}>
              {types.map((t) => (
                <Pressable
                  key={t.id}
                  style={a.row}
                  onPress={() =>
                    setEdit({ kind: 'type', v: { id: t.id, name: t.name, description: t.description, colour: t.colour, duration: String(t.duration_min), cost: String(t.credits_cost), active: t.active } })
                  }
                >
                  <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: t.colour }} />
                  <View style={{ flex: 1 }}>
                    <Text style={[a.rowTitle, !t.active && { color: colors.text3 }]}>{t.name}</Text>
                    <Small>
                      {t.duration_min} min · {t.credits_cost} credit{t.credits_cost === 1 ? '' : 's'}
                      {t.active ? '' : ' · not in use'}
                    </Small>
                  </View>
                  <Small>Edit</Small>
                </Pressable>
              ))}
            </View>
            <Button kind="ghost" title="Add a class type" style={{ marginTop: 10 }} onPress={() => setEdit({ kind: 'type', v: { name: '', description: '', colour: COLOURS[0], duration: '45', cost: '1', active: true } })} />

            <Text style={a.section}>Coaches</Text>
            <View style={a.list}>
              {trainers.map((t) => (
                <Pressable key={t.id} style={a.row} onPress={() => setEdit({ kind: 'trainer', v: { id: t.id, name: t.name, bio: t.bio, active: t.active } })}>
                  <Text style={[a.rowTitle, { flex: 1 }, !t.active && { color: colors.text3 }]}>{t.name}</Text>
                  <Small>Edit</Small>
                </Pressable>
              ))}
            </View>
            <Button kind="ghost" title="Add a coach" style={{ marginTop: 10 }} onPress={() => setEdit({ kind: 'trainer', v: { name: '', bio: '', active: true } })} />
          </>
        )}
        <ErrorText>{err}</ErrorText>
        {done ? <Small style={{ color: colors.green, marginTop: 12, textAlign: 'center' }}>{done}</Small> : null}
      </ScrollView>
    </SafeAreaView>
  );
}
