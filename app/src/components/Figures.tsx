// The animated stick figures from the redesign: a woman deadlifting (strength)
// and a woman throwing a jab (boxing). Poses are worked out in code and redrawn
// every screen frame while the screen is showing. With Reduce Motion on,
// they stand still.
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import Svg, { Circle, G, Line, Path } from 'react-native-svg';
import { colors } from '../theme';

function useReduceMotion() {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduce).catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduce);
    return () => sub.remove();
  }, []);
  return reduce;
}

// where we are in a loop of `periodMs`, from 0 to 1; null when not animating
function useLoop(periodMs: number, still: number) {
  const reduce = useReduceMotion();
  const [t, setT] = useState(still);
  useFocusEffect(
    useCallback(() => {
      if (reduce) {
        setT(still);
        return;
      }
      // redraw on every screen frame (smooth at 60fps; the browser pauses it in the background)
      const start = Date.now();
      let id = requestAnimationFrame(function tick() {
        setT(((Date.now() - start) % periodMs) / periodMs);
        id = requestAnimationFrame(tick);
      });
      return () => cancelAnimationFrame(id);
    }, [reduce, periodMs, still]),
  );
  return { t, reduce };
}

// easing like CSS cubic-bezier(x1, y1, x2, y2)
function bezier(x1: number, y1: number, x2: number, y2: number) {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const xs = (u: number) => ((ax * u + bx) * u + cx) * u;
  const ys = (u: number) => ((ay * u + by) * u + cy) * u;
  return (x: number) => {
    let lo = 0, hi = 1, u = x;
    for (let i = 0; i < 20; i++) {
      u = (lo + hi) / 2;
      if (xs(u) < x) lo = u;
      else hi = u;
    }
    return ys(u);
  };
}
const easeLift = bezier(0.45, 0, 0.25, 1);
const easeDrop = bezier(0.5, 0, 0.9, 0.6);
const easeJab = bezier(0.3, 0, 0.2, 1);

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
// blend two SVG paths that have the same commands, number by number
function lerpPath(a: string, b: string, k: number) {
  const nb = b.match(/-?\d*\.?\d+/g) ?? [];
  let i = 0;
  return a.replace(/-?\d*\.?\d+/g, (n) => String(Math.round(lerp(Number(n), Number(nb[i++]), k) * 10) / 10));
}

// bottom of the lift (bar on the floor) and lockout (standing tall)
const DOWN = { leg: 'M84 137 L66 136 L80 110 L46 98', torso: 'M46 98 L74 68', arm: 'M74 68 L73 121', head: [84, 58], tail: 'M77 51 Q67 45 66 57', plate: [73, 121] };
const UP = { leg: 'M84 137 L66 136 L68 107 L66 71', torso: 'M66 71 L64 31', arm: 'M64 31 L67 87', head: [63, 17], tail: 'M55 13 Q46 19 50 31', plate: [67, 87] };
const DROP = 'M0 -4.5 Q3.4 0.5 0 3.6 Q-3.4 0.5 0 -4.5z';

// 0–.24 bar rests on the floor, .24–.54 pull to lockout, .54–.66 hold, .66–.94 set it down, then it lands
function liftAmount(t: number) {
  if (t < 0.24) return 0;
  if (t < 0.54) return easeLift((t - 0.24) / 0.3);
  if (t < 0.66) return 1;
  if (t < 0.94) return 1 - easeDrop((t - 0.66) / 0.28);
  return 0;
}

type LifterProps = { width?: number; height?: number; color?: string; plate?: string; hole?: string; floor?: string; sweat?: string };

export function Lifter({ width = 112, height = 116, color = colors.text, plate = colors.pink, hole = colors.ink, floor = colors.dim, sweat = '#A9E1FF' }: LifterProps) {
  const { t, reduce } = useLoop(3200, 0);
  const k = liftAmount(t);
  const head = [lerp(DOWN.head[0], UP.head[0], k), lerp(DOWN.head[1], UP.head[1], k)];
  const pl = [lerp(DOWN.plate[0], UP.plate[0], k), lerp(DOWN.plate[1], UP.plate[1], k)];

  // sweat sprays out from the head at the top of the lift: each drop leaves the edge of the head
  // and flies straight outwards, its point trailing back towards the head (Fatima's drawing)
  const drops = [
    { a: -165, dl: 0, far: 22 },
    { a: -125, dl: 0.04, far: 17 },
    { a: -58, dl: 0.02, far: 17 },
    { a: -12, dl: 0.06, far: 22 },
  ].map((d) => {
    const u = (t - (0.5 + d.dl)) / 0.26;
    if (reduce || u < 0 || u > 1) return null;
    const o = u < 0.15 ? u / 0.15 : 1 - (u - 0.15) / 0.85;
    const r = lerp(11, d.far, u);
    const rad = (d.a * Math.PI) / 180;
    return { x: head[0] + r * Math.cos(rad), y: head[1] + r * Math.sin(rad), o, rot: d.a + 270 };
  });
  // dust lines when the bar lands
  const since = t >= 0.94 ? t - 0.94 : t + 0.06;
  const puff = !reduce && since < 0.14 ? { len: Math.min(1, since / 0.06), o: since < 0.06 ? 0.9 : 0.9 * Math.max(0, 1 - (since - 0.06) / 0.08) } : null;

  return (
    <Svg width={width} height={height} viewBox="0 0 140 145" accessibilityRole="image" accessibilityLabel="Woman deadlifting a barbell off the floor">
      <Line x1={18} y1={140} x2={124} y2={140} stroke={floor} strokeWidth={3} strokeLinecap="round" />
      <G fill="none" stroke={color} strokeWidth={7} strokeLinecap="round" strokeLinejoin="round">
        <Path d={lerpPath(DOWN.leg, UP.leg, k)} />
        <Path d={lerpPath(DOWN.torso, UP.torso, k)} />
        <Circle cx={head[0]} cy={head[1]} r={9.5} fill={color} stroke="none" />
        <Path d={lerpPath(DOWN.tail, UP.tail, k)} strokeWidth={4.5} />
        <Path d={lerpPath(DOWN.arm, UP.arm, k)} />
        <Circle cx={pl[0]} cy={pl[1]} r={19} fill={plate} stroke={hole} strokeWidth={3} />
        <Circle cx={pl[0]} cy={pl[1]} r={4} fill={hole} stroke="none" />
      </G>
      {puff ? (
        <G stroke={color} strokeWidth={2.5} strokeLinecap="round" opacity={puff.o}>
          <Line x1={50} y1={138} x2={50 - 8 * puff.len} y2={138 - 7 * puff.len} />
          <Line x1={96} y1={138} x2={96 + 8 * puff.len} y2={138 - 7 * puff.len} />
        </G>
      ) : null}
      {reduce ? (
        <G fill={sweat}>
          <Path d={DROP} transform="translate(98 54) rotate(255)" />
          <Path d={DROP} transform="translate(91 43) rotate(210)" />
        </G>
      ) : (
        drops.map((d, i) => (d ? <Path key={i} d={DROP} fill={sweat} opacity={d.o} transform={`translate(${d.x} ${d.y}) rotate(${d.rot})`} /> : null))
      )}
    </Svg>
  );
}

// jab: 0–.4 guard, .4–.5 punch out, .5–.58 hold, .58–.7 back to guard
function jabAmount(t: number) {
  if (t < 0.4) return 0;
  if (t < 0.5) return easeJab((t - 0.4) / 0.1);
  if (t < 0.58) return 1;
  if (t < 0.7) return 1 - easeJab((t - 0.58) / 0.12);
  return 0;
}

export function Boxer({ width = 88, height = 106, color = colors.text }: { width?: number; height?: number; color?: string }) {
  const { t } = useLoop(1800, 0);
  const k = jabAmount(t);
  const reach = lerp(0.38, 1, k); // the arm stretches out from the shoulder
  return (
    <Svg width={width} height={height} viewBox="0 0 100 120" accessibilityRole="image" accessibilityLabel="Woman throwing a jab">
      <G fill="none" stroke={color} strokeWidth={6} strokeLinecap="round" strokeLinejoin="round">
        <Path d="M28 114 L42 78 L58 114" />
        <Path d="M42 78 L47 44" />
        <Circle cx={47} cy={28} r={9} fill={color} stroke="none" />
        <Path d="M39 22 Q29 27 33 40" strokeWidth={4} />
        <Path d="M47 48 L58 62 L64 40" />
        <Circle cx={65} cy={34} r={6.5} fill={color} stroke="none" />
        <Line x1={50} y1={50} x2={50 + 42 * reach} y2={50} />
        <Circle cx={66 + 24 * k} cy={50} r={7} fill={color} stroke="none" />
      </G>
    </Svg>
  );
}

// the right figure for a class: boxing classes get the boxer, everything else the lifter
export function ClassFigure({ name, onPink, size = 'large' }: { name: string; onPink?: boolean; size?: 'large' | 'small' }) {
  const boxing = /box/i.test(name);
  if (boxing) return <Boxer color={onPink ? colors.ink : colors.text} width={size === 'large' ? 96 : 80} height={size === 'large' ? 116 : 96} />;
  return onPink ? (
    <Lifter width={96} height={99} color={colors.ink} plate={colors.text} hole={colors.ink} floor="rgba(14,13,15,0.35)" sweat={colors.text} />
  ) : (
    <Lifter width={size === 'large' ? 112 : 92} height={size === 'large' ? 116 : 95} />
  );
}
