// Empower Me: pieces shared by the member's progress screen and the coach's view of a member who shares.
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line, Path } from 'react-native-svg';
import { formatMeasure, type HistoryRow, type Measure } from '../lib/api';
import { dayMonth } from '../lib/format';
import { colors, fonts } from '../theme';
import { TrophyIcon } from './icons';
import { Small } from './ui';

export type ExerciseSummary = {
  key: string;
  name: string;
  measure: Measure;
  lowerIsBetter: boolean;
  best: number;
  latest: number;
  points: { value: number; at: string; pb: boolean }[];
};

// group history rows into one summary per exercise, most recently done first
export function summarise(rows: HistoryRow[]): ExerciseSummary[] {
  const m = new Map<string, ExerciseSummary>();
  for (const r of rows) {
    const k = `${r.exercise_key}|${r.measure}`;
    let e = m.get(k);
    if (!e) {
      e = { key: k, name: r.exercise_name, measure: r.measure, lowerIsBetter: r.lower_is_better, best: r.value, latest: r.value, points: [] };
      m.set(k, e);
    }
    e.points.push({ value: r.value, at: r.starts_at, pb: r.is_pb });
    e.best = r.lower_is_better ? Math.min(e.best, r.value) : Math.max(e.best, r.value);
    e.latest = r.value;
    e.name = r.exercise_name;
  }
  return [...m.values()].sort((x, y) => Date.parse(y.points[y.points.length - 1].at) - Date.parse(x.points[x.points.length - 1].at));
}

// a simple line of every time she's recorded an exercise; personal bests are filled pink
export function ProgressChart({ e }: { e: ExerciseSummary }) {
  const [w, setW] = useState(0);
  const h = 132;
  const pad = { l: 8, r: 8, t: 14, b: 14 };
  const vals = e.points.map((p) => p.value);
  let lo = Math.min(...vals);
  let hi = Math.max(...vals);
  if (hi === lo) {
    hi += 1;
    lo = Math.max(0, lo - 1);
  }
  const x = (i: number) => pad.l + (e.points.length === 1 ? (w - pad.l - pad.r) / 2 : (i * (w - pad.l - pad.r)) / (e.points.length - 1));
  // for times where faster is better, lower sits higher so "up" always means better
  const y = (v: number) => {
    const f = (v - lo) / (hi - lo);
    return pad.t + (e.lowerIsBetter ? f : 1 - f) * (h - pad.t - pad.b);
  };
  const d = e.points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.value).toFixed(1)}`).join(' ');
  const first = e.points[0];
  const last = e.points[e.points.length - 1];
  return (
    <View
      onLayout={(ev) => setW(ev.nativeEvent.layout.width)}
      accessible
      accessibilityLabel={`${e.name}: ${e.points.map((p) => `${formatMeasure(p.value, e.measure)} on ${dayMonth(new Date(p.at))}`).join(', ')}`}
    >
      {w ? (
        <Svg width={w} height={h}>
          {[0, 0.5, 1].map((f) => (
            <Line key={f} x1={0} x2={w} y1={pad.t + f * (h - pad.t - pad.b)} y2={pad.t + f * (h - pad.t - pad.b)} stroke={colors.line} strokeWidth={1} />
          ))}
          <Path d={d} stroke={colors.hot} strokeWidth={2.5} fill="none" strokeLinejoin="round" strokeLinecap="round" />
          {e.points.map((p, i) => (
            <Circle key={i} cx={x(i)} cy={y(p.value)} r={p.pb ? 5.5 : 4} fill={p.pb ? colors.pink : colors.ink} stroke={colors.hot} strokeWidth={2} />
          ))}
        </Svg>
      ) : (
        <View style={{ height: h }} />
      )}
      <View style={st.axis}>
        <Small style={st.tab}>{dayMonth(new Date(first.at))}</Small>
        <Small style={st.tab}>
          {e.lowerIsBetter ? 'Fastest' : 'Best'} {formatMeasure(e.best, e.measure)}
        </Small>
        <Small style={st.tab}>{dayMonth(new Date(last.at))}</Small>
      </View>
    </View>
  );
}

// one row per exercise: her best, with the graph opening underneath when tapped
export function ExerciseBests({ list, open: initial }: { list: ExerciseSummary[]; open?: string }) {
  const [open, setOpen] = useState<string | null>(initial ?? null);
  return (
    <View>
      {list.map((e, i) => {
        const on = open === e.key;
        const times = e.points.length;
        const pbs = e.points.filter((p) => p.pb).length;
        return (
          <View key={e.key} style={[st.row, i === list.length - 1 && { borderBottomWidth: 0 }]}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: on }}
              accessibilityLabel={`${e.name}, best ${formatMeasure(e.best, e.measure)}. ${on ? 'Hide' : 'Show'} graph`}
              onPress={() => setOpen(on ? null : e.key)}
              style={({ pressed }) => [st.head, pressed && { opacity: 0.7 }]}
            >
              <View style={{ flex: 1 }}>
                <Text style={st.name} numberOfLines={1}>
                  {e.name}
                </Text>
                <Small>
                  {times === 1 ? 'Recorded once' : `Recorded ${times} times`}
                  {pbs ? ` · ${pbs} PB${pbs === 1 ? '' : 's'}` : ''}
                  {times > 1 ? ` · last ${formatMeasure(e.latest, e.measure)}` : ''}
                </Small>
              </View>
              {e.latest === e.best && pbs ? <TrophyIcon color={colors.hot} size={18} /> : null}
              <Text style={st.best}>{formatMeasure(e.best, e.measure)}</Text>
            </Pressable>
            {on ? (
              <View style={{ paddingBottom: 14 }}>
                {times > 1 ? <ProgressChart e={e} /> : <Small>Record it again after your next class to start your graph.</Small>}
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

const st = StyleSheet.create({
  row: { borderBottomWidth: 1, borderBottomColor: colors.line },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 64, paddingVertical: 10 },
  name: { fontFamily: fonts.displayBold, fontSize: 16, lineHeight: 21, color: colors.text, textTransform: 'uppercase' },
  best: { fontFamily: fonts.displayBold, fontSize: 20, color: colors.text, fontVariant: ['tabular-nums'] },
  axis: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 },
  tab: { fontVariant: ['tabular-nums'] },
});
