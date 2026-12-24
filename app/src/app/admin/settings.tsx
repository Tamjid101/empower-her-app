import { useCallback, useEffect, useState } from "react";
import { Pressable, ScrollView, Switch, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { a, AdminHeader, Field } from "../../components/admin";
import { Button, Card, ErrorText, Loading, Small } from "../../components/ui";
import {
  getClassTypes,
  getFullSettings,
  getTrainers,
  getVenues,
  saveClassType,
  saveSettings,
  saveTier,
  saveTrainer,
  saveVenue,
  type ClassType,
  type FullSettings,
  type Trainer,
  type Venue,
} from "../../lib/admin";
import { friendlyError, getTiers, type Tier } from "../../lib/api";
import { pounds, ukLocalToDate } from "../../lib/format";
import { colors } from "../../theme";
import { empowerMe } from "../../lib/features";

const COLOURS = [
  "#E41F90",
  "#FF56B4",
  "#FFD166",
  "#B69CFF",
  "#8EF0B8",
  "#6EC8FF",
  "#FF8A5B",
];
type Edit =
  | {
      kind: "tier";
      v: {
        id?: string;
        name: string;
        credits: string;
        price: string;
        gc: string;
        active: boolean;
      };
    }
  | {
      kind: "venue";
      v: { id?: string; name: string; address: string; active: boolean };
    }
  | {
      kind: "type";
      v: {
        id?: string;
        name: string;
        description: string;
        colour: string;
        duration: string;
        cost: string;
        spaces: string;
        active: boolean;
      };
    }
  | {
      kind: "trainer";
      v: { id?: string; name: string; bio: string; active: boolean };
    };

export default function Settings() {
  const [s, setS] = useState<FullSettings | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const [payg, setPayg] = useState("");
  const [reviewUrl, setReviewUrl] = useState("");
  // launch countdown: members can't book before this time
  const [openDate, setOpenDate] = useState("");
  const [openTime, setOpenTime] = useState("");
  const [venues, setVenues] = useState<Venue[]>([]);
  const [tiers, setTiers] = useState<Tier[]>([]);
  const [types, setTypes] = useState<ClassType[]>([]);
  const [trainers, setTrainers] = useState<Trainer[]>([]);
  const [edit, setEdit] = useState<Edit | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState("");
  const [done, setDone] = useState("");

  const load = useCallback(async () => {
    try {
      const [st, t, ct, tr, v] = await Promise.all([
        getFullSettings(),
        getTiers(),
        getClassTypes(),
        getTrainers(),
        getVenues(),
      ]);
      setS(st);
      setPayg(String(st.payg_price_pence / 100));
      setReviewUrl(st.google_review_url ?? "");
      if (st.bookings_open_at) {
        const d = new Date(st.bookings_open_at);
        setOpenDate(
          d.toLocaleDateString("en-CA", { timeZone: "Europe/London" }),
        );
        setOpenTime(
          d.toLocaleTimeString("en-GB", {
            timeZone: "Europe/London",
            hour: "2-digit",
            minute: "2-digit",
          }),
        );
      } else {
        setOpenDate("");
        setOpenTime("");
      }
      setVenues(v);
      setForm({
        cancel_window_hours: String(st.cancel_window_hours),
        checkin_opens_minutes: String(st.checkin_opens_minutes),
        reminder_minutes: String(st.reminder_minutes),
        noshow_credit_penalty: String(st.noshow_credit_penalty),
        noshow_free_strikes: String(st.noshow_free_strikes),
        strike_expiry_months: String(st.strike_expiry_months),
        late_cancel_free_per_month: String(st.late_cancel_free_per_month),
        late_cancel_credit_penalty: String(st.late_cancel_credit_penalty),
        default_capacity: String(st.default_capacity),
        credit_valid_months: String(st.credit_valid_months),
        waitlist_offer_minutes: String(st.waitlist_offer_minutes),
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
    setErr("");
    setDone("");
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
      if (!Number.isInteger(n) || n < 0)
        return setErr("Use whole numbers for the rules");
      nums[k] = n;
    }
    if (nums.default_capacity < 1)
      return setErr("Spaces per class must be at least 1");
    if (nums.credit_valid_months < 1 || nums.credit_valid_months > 12)
      return setErr("Credits must last between 1 and 12 months");
    if (nums.waitlist_offer_minutes < 5)
      return setErr(
        "Give people at least 5 minutes to accept a waiting-list space",
      );
    const price = Math.round(Number(payg) * 100);
    if (!Number.isFinite(price) || price < 0)
      return setErr("Check the pay as you go price");
    run(
      "rules",
      () => saveSettings({ ...nums, payg_price_pence: price }),
      "Rules saved",
    );
  }

  function saveEdit() {
    if (!edit) return;
    if (!edit.v.name.trim()) return setErr("Give it a name");
    if (edit.kind === "tier") {
      const v = edit.v;
      const credits = Number(v.credits);
      const price = Math.round(Number(v.price) * 100);
      if (
        !Number.isInteger(credits) ||
        credits < 0 ||
        !Number.isFinite(price) ||
        price < 0
      )
        return setErr("Check the credits and price");
      return run(
        "edit",
        async () => {
          await saveTier({
            id: v.id,
            name: v.name.trim(),
            monthly_credits: credits,
            price_pence: price,
            gocardless_ref: v.gc.trim() || null,
            active: v.active,
            ...(v.id ? {} : { sort_order: tiers.length + 1 }),
          });
          setEdit(null);
        },
        "Plan saved",
      );
    }
    if (edit.kind === "type") {
      const v = edit.v;
      const duration = Number(v.duration);
      const cost = Number(v.cost);
      const spaces = Number(v.spaces);
      if (
        !Number.isInteger(duration) ||
        duration < 1 ||
        !Number.isInteger(cost) ||
        cost < 0
      )
        return setErr("Check the length and credit cost");
      if (!Number.isInteger(spaces) || spaces < 1)
        return setErr("Spaces must be at least 1");
      return run(
        "edit",
        async () => {
          await saveClassType({
            id: v.id,
            name: v.name.trim(),
            description: v.description.trim(),
            colour: v.colour,
            duration_min: duration,
            credits_cost: cost,
            capacity: spaces,
            active: v.active,
          });
          setEdit(null);
        },
        "Class type saved",
      );
    }
    if (edit.kind === "venue") {
      const v = edit.v;
      return run(
        "edit",
        async () => {
          await saveVenue({
            id: v.id,
            name: v.name.trim(),
            address: v.address.trim(),
            active: v.active,
          });
          setEdit(null);
        },
        "Venue saved",
      );
    }
    const v = edit.v;
    run(
      "edit",
      async () => {
        await saveTrainer({
          id: v.id,
          name: v.name.trim(),
          bio: v.bio.trim(),
          active: v.active,
        });
        setEdit(null);
      },
      "Coach saved",
    );
  }

  if (!s) return err ? <ErrorText>{err}</ErrorText> : <Loading />;
  const f = (k: string) => ({
    value: form[k],
    onChangeText: (v: string) => setForm({ ...form, [k]: v }),
    keyboardType: "number-pad" as const,
  });

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.ink }}>
      <AdminHeader title="Settings" />
      <ScrollView contentContainerStyle={a.page}>
        {edit ? (
          <Card style={{ gap: 14 }}>
            <Text style={[a.section, { marginTop: 0, marginBottom: 0 }]}>
              {edit.v.id ? "Edit" : "New"}{" "}
              {
                {
                  tier: "plan",
                  type: "class type",
                  trainer: "coach",
                  venue: "venue",
                }[edit.kind]
              }
            </Text>
            <Field
              label="Name"
              value={edit.v.name}
              onChangeText={(name) =>
                setEdit({ ...edit, v: { ...edit.v, name } } as Edit)
              }
            />
            {edit.kind === "tier" ? (
              <>
                <View
                  style={{
                    flexDirection: "row",
                    gap: 10,
                    alignItems: "flex-end",
                  }}
                >
                  <Field
                    label="Classes a month"
                    value={edit.v.credits}
                    keyboardType="number-pad"
                    onChangeText={(credits) =>
                      setEdit({ kind: "tier", v: { ...edit.v, credits } })
                    }
                  />
                  <Field
                    label="Price per month (£)"
                    value={edit.v.price}
                    keyboardType="decimal-pad"
                    onChangeText={(price) =>
                      setEdit({ kind: "tier", v: { ...edit.v, price } })
                    }
                  />
                </View>
                <Small>
                  Paid monthly by Direct Debit. A new price applies to new
                  members; existing members move when their plan is changed.
                </Small>
              </>
            ) : null}
            {edit.kind === "type" ? (
              <>
                <Field
                  label="Description"
                  multiline
                  value={edit.v.description}
                  onChangeText={(description) =>
                    setEdit({ kind: "type", v: { ...edit.v, description } })
                  }
                />
                <View
                  style={{
                    flexDirection: "row",
                    gap: 10,
                    alignItems: "flex-end",
                  }}
                >
                  <Field
                    label="Length (minutes)"
                    value={edit.v.duration}
                    keyboardType="number-pad"
                    onChangeText={(duration) =>
                      setEdit({ kind: "type", v: { ...edit.v, duration } })
                    }
                  />
                  <Field
                    label="Credits per class"
                    value={edit.v.cost}
                    keyboardType="number-pad"
                    onChangeText={(cost) =>
                      setEdit({ kind: "type", v: { ...edit.v, cost } })
                    }
                  />
                </View>
                <View style={{ gap: 6 }}>
                  <Field
                    label="Spaces per class"
                    value={edit.v.spaces}
                    keyboardType="number-pad"
                    onChangeText={(spaces) =>
                      setEdit({ kind: "type", v: { ...edit.v, spaces } })
                    }
                  />
                  <Small>
                    Changing this updates the weekly timetable and every
                    upcoming class of this type. You can still change one class
                    on its own page.
                  </Small>
                </View>
                <Small>Colour</Small>
                <View
                  style={{ flexDirection: "row", gap: 10, flexWrap: "wrap" }}
                >
                  {COLOURS.map((c) => (
                    <Pressable
                      key={c}
                      accessibilityLabel={`Colour ${c}`}
                      onPress={() =>
                        setEdit({ kind: "type", v: { ...edit.v, colour: c } })
                      }
                      style={{
                        width: 36,
                        height: 36,
                        borderRadius: 18,
                        backgroundColor: c,
                        borderWidth: 3,
                        borderColor:
                          edit.v.colour === c ? colors.text : "transparent",
                      }}
                    />
                  ))}
                </View>
              </>
            ) : null}
            {edit.kind === "venue" ? (
              <>
                <Small>
                  Classes at this venue show its name; the address goes in
                  calendar entries.
                </Small>
                <Field
                  label="Address"
                  value={edit.v.address}
                  onChangeText={(address) =>
                    setEdit({ kind: "venue", v: { ...edit.v, address } })
                  }
                />
                {edit.v.id ? (
                  <Small>
                    Renaming a venue doesn’t change classes already on the
                    timetable.
                  </Small>
                ) : null}
              </>
            ) : null}
            {edit.kind === "trainer" ? (
              <Field
                label="About (optional)"
                multiline
                value={edit.v.bio}
                onChangeText={(bio) =>
                  setEdit({ kind: "trainer", v: { ...edit.v, bio } })
                }
              />
            ) : null}
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
              }}
            >
              <Text style={a.rowTitle}>
                {
                  {
                    tier: "Members can choose this plan",
                    type: "In use",
                    trainer: "Coaching",
                    venue: "In use",
                  }[edit.kind]
                }
              </Text>
              <Switch
                value={edit.v.active}
                onValueChange={(active) =>
                  setEdit({ ...edit, v: { ...edit.v, active } } as Edit)
                }
                trackColor={{ true: colors.pink, false: "#333" }}
                thumbColor="#fff"
                {...({ activeThumbColor: "#fff" } as object)}
              />
            </View>
            <Button title="Save" loading={busy === "edit"} onPress={saveEdit} />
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
                    setEdit({
                      kind: "tier",
                      v: {
                        id: t.id,
                        name: t.name,
                        credits: String(t.monthly_credits),
                        price: String(t.price_pence / 100),
                        gc: t.gocardless_ref ?? "",
                        active: t.active,
                      },
                    })
                  }
                >
                  <View style={{ flex: 1 }}>
                    <Text
                      style={[a.rowTitle, !t.active && { color: colors.text3 }]}
                    >
                      {t.name}
                    </Text>
                    <Small>
                      {t.monthly_credits} classes ·{" "}
                      {t.price_pence ? pounds(t.price_pence) : "no price yet"}
                      {t.active ? "" : " · hidden"}
                    </Small>
                  </View>
                  <Small>Edit</Small>
                </Pressable>
              ))}
            </View>
            <Button
              kind="ghost"
              title="Add a plan"
              style={{ marginTop: 10 }}
              onPress={() =>
                setEdit({
                  kind: "tier",
                  v: {
                    name: "",
                    credits: "8",
                    price: "",
                    gc: "",
                    active: true,
                  },
                })
              }
            />

            <Text style={a.section}>Booking rules</Text>
            <Card style={{ gap: 14 }}>
              <View
                style={{
                  flexDirection: "row",
                  gap: 10,
                  alignItems: "flex-end",
                }}
              >
                <Field
                  label="Free cancel up to (hours before)"
                  {...f("cancel_window_hours")}
                />
                <Field
                  label="Check-in opens (minutes before)"
                  {...f("checkin_opens_minutes")}
                />
              </View>
              <Field
                label="Reminder (minutes before)"
                {...f("reminder_minutes")}
              />
              <View
                style={{
                  flexDirection: "row",
                  gap: 10,
                  alignItems: "flex-end",
                }}
              >
                <Field
                  label="Credits last (months)"
                  {...f("credit_valid_months")}
                />
                <Field
                  label="Pay as you go (£)"
                  value={payg}
                  onChangeText={setPayg}
                  keyboardType="decimal-pad"
                />
              </View>
              <Small style={{ color: colors.text3, marginTop: -6 }}>
                2 months = the month they’re paid for, plus the next.
              </Small>
              <Field
                label="Time to accept a waiting-list space (minutes)"
                {...f("waitlist_offer_minutes")}
              />
              <Small style={{ color: colors.text3, marginTop: -6 }}>
                When a space opens, the next person is asked to accept it.
                Nothing is taken until they do. If they don’t answer in time, it
                goes to the next person. 120 = 2 hours.
              </Small>
              <Field
                label="Late cancellations each month that are only a strike"
                {...f("late_cancel_free_per_month")}
              />
              <Field
                label="Credits off next month for each late cancellation after that"
                {...f("late_cancel_credit_penalty")}
              />
              <Small style={{ color: colors.text3, marginTop: -6 }}>
                Late cancellation = less than the cancel window before class.
                With 1 and 0 (your terms): the first each calendar month is a
                strike and the credit is returned; after that the class credit
                is used, with nothing extra taken. You can excuse any of them
                from the member’s page, which gives the credit back.
              </Small>
              <Field
                label="Credits off next month for each no-show"
                {...f("noshow_credit_penalty")}
              />
              <Small style={{ color: colors.text3, marginTop: -6 }}>
                A no-show (booked, didn’t come, didn’t cancel) always uses the
                class credit. 0 = nothing extra, as in your booking terms.
              </Small>
              <Button
                title="Save rules"
                loading={busy === "rules"}
                onPress={saveRules}
              />
            </Card>

            <Text style={a.section}>Booking opens</Text>
            <Card style={{ gap: 12 }}>
              <Small style={{ color: colors.text3 }}>
                {s?.bookings_open_at &&
                new Date(s.bookings_open_at).getTime() > Date.now()
                  ? "Members can sign up now, but can’t book until this time (they see a countdown). You can always book."
                  : "Booking is open to everyone."}
              </Small>
              <View style={{ flexDirection: "row", gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <Field
                    label="Date (YYYY-MM-DD)"
                    value={openDate}
                    onChangeText={setOpenDate}
                    placeholder="2027-01-01"
                    autoCapitalize="none"
                  />
                </View>
                <View style={{ width: 110 }}>
                  <Field
                    label="Time (UK)"
                    value={openTime}
                    onChangeText={setOpenTime}
                    placeholder="00:00"
                  />
                </View>
              </View>
              <Button
                title="Save opening time"
                loading={busy === "open"}
                onPress={() => {
                  const d = ukLocalToDate(openDate, openTime || "00:00");
                  if (!d)
                    return setErr(
                      "Enter the date as YYYY-MM-DD and the time as HH:MM",
                    );
                  run(
                    "open",
                    () => saveSettings({ bookings_open_at: d.toISOString() }),
                    "Opening time saved",
                  );
                }}
              />
              <Button
                kind="ghost"
                title="Open booking now"
                loading={busy === "opennow"}
                onPress={() =>
                  run(
                    "opennow",
                    () => saveSettings({ bookings_open_at: null }),
                    "Booking is open to everyone",
                  )
                }
              />
            </Card>

            {empowerMe() ? (
              <>
                <Text style={a.section}>Empower Me</Text>
                <Card style={{ gap: 10 }}>
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 12,
                    }}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={a.rowTitle}>
                        Progress tracking for members
                      </Text>
                      <Small>
                        {s.progress_enabled
                          ? "On: members see the workouts you add and can log their numbers."
                          : "Off: only you can see it while you try it out."}
                      </Small>
                    </View>
                    <Switch
                      accessibilityLabel="Progress tracking for members"
                      value={!!s.progress_enabled}
                      disabled={busy === "progress"}
                      onValueChange={(v) =>
                        run(
                          "progress",
                          () => saveSettings({ progress_enabled: v }),
                          v
                            ? "Empower Me is on for members"
                            : "Empower Me is switched off",
                        )
                      }
                      trackColor={{ true: colors.pink, false: "#333" }}
                      thumbColor="#fff"
                      {...({ activeThumbColor: "#fff" } as object)}
                    />
                  </View>
                  <Small style={{ color: colors.text3 }}>
                    Add a class’s workout from its register (Admin → tap the
                    class → Workout).
                  </Small>
                </Card>
              </>
            ) : null}

            <Text style={a.section}>Google reviews</Text>
            <Card style={{ gap: 12 }}>
              <Field
                label="Your Google review link"
                value={reviewUrl}
                onChangeText={setReviewUrl}
                autoCapitalize="none"
                placeholder="https://g.page/r/..."
              />
              <Small style={{ color: colors.text3, marginTop: -6 }}>
                Members are asked once, after their 5th class, to leave a Google
                review. Get the link from your Google Business Profile → “Ask
                for reviews”. Leave it empty to switch the prompt off.
              </Small>
              <Button
                title="Save review link"
                loading={busy === "review"}
                onPress={() => {
                  const v = reviewUrl.trim();
                  if (v && !/^https:\/\/\S+$/.test(v))
                    return setErr("The review link should start with https://");
                  run(
                    "review",
                    () => saveSettings({ google_review_url: v || null }),
                    v ? "Review link saved" : "Review prompt switched off",
                  );
                }}
              />
            </Card>

            <Text style={a.section}>Class types</Text>
            <View style={a.list}>
              {types.map((t) => (
                <Pressable
                  key={t.id}
                  style={a.row}
                  onPress={() =>
                    setEdit({
                      kind: "type",
                      v: {
                        id: t.id,
                        name: t.name,
                        description: t.description,
                        colour: t.colour,
                        duration: String(t.duration_min),
                        cost: String(t.credits_cost),
                        spaces: String(t.capacity),
                        active: t.active,
                      },
                    })
                  }
                >
                  <View
                    style={{
                      width: 12,
                      height: 12,
                      borderRadius: 6,
                      backgroundColor: t.colour,
                    }}
                  />
                  <View style={{ flex: 1 }}>
                    <Text
                      style={[a.rowTitle, !t.active && { color: colors.text3 }]}
                    >
                      {t.name}
                    </Text>
                    <Small>
                      {t.duration_min} min · {t.credits_cost} credit
                      {t.credits_cost === 1 ? "" : "s"}
                      {t.active ? "" : " · not in use"}
                    </Small>
                  </View>
                  <Small>Edit</Small>
                </Pressable>
              ))}
            </View>
            <Button
              kind="ghost"
              title="Add a class type"
              style={{ marginTop: 10 }}
              onPress={() =>
                setEdit({
                  kind: "type",
                  v: {
                    name: "",
                    description: "",
                    colour: COLOURS[0],
                    duration: "60",
                    cost: "1",
                    spaces: "7",
                    active: true,
                  },
                })
              }
            />

            <Text style={a.section}>Venues</Text>
            <View style={a.list}>
              {venues.map((v) => (
                <Pressable
                  key={v.id}
                  style={a.row}
                  onPress={() =>
                    setEdit({
                      kind: "venue",
                      v: {
                        id: v.id,
                        name: v.name,
                        address: v.address,
                        active: v.active,
                      },
                    })
                  }
                >
                  <View style={{ flex: 1 }}>
                    <Text
                      style={[a.rowTitle, !v.active && { color: colors.text3 }]}
                    >
                      {v.name}
                    </Text>
                    <Small>
                      {v.address || "No address"}
                      {v.active ? "" : " · not in use"}
                    </Small>
                  </View>
                  <Small>Edit</Small>
                </Pressable>
              ))}
            </View>
            <Button
              kind="ghost"
              title="Add a venue"
              style={{ marginTop: 10 }}
              onPress={() =>
                setEdit({
                  kind: "venue",
                  v: { name: "", address: "", active: true },
                })
              }
            />

            <Text style={a.section}>Coaches</Text>
            <View style={a.list}>
              {trainers.map((t) => (
                <Pressable
                  key={t.id}
                  style={a.row}
                  onPress={() =>
                    setEdit({
                      kind: "trainer",
                      v: {
                        id: t.id,
                        name: t.name,
                        bio: t.bio,
                        active: t.active,
                      },
                    })
                  }
                >
                  <Text
                    style={[
                      a.rowTitle,
                      { flex: 1 },
                      !t.active && { color: colors.text3 },
                    ]}
                  >
                    {t.name}
                  </Text>
                  <Small>Edit</Small>
                </Pressable>
              ))}
            </View>
            <Button
              kind="ghost"
              title="Add a coach"
              style={{ marginTop: 10 }}
              onPress={() =>
                setEdit({
                  kind: "trainer",
                  v: { name: "", bio: "", active: true },
                })
              }
            />
          </>
        )}
        <ErrorText>{err}</ErrorText>
        {done ? (
          <Small
            style={{ color: colors.green, marginTop: 12, textAlign: "center" }}
          >
            {done}
          </Small>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}
