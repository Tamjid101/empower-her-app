// First-open walkthrough, like a game's tutorial: the screen dims, a pink ring lands on each part
// of the app, and a speech bubble says what it's for in a few words. Shown once per phone;
// replay it from Profile → App tour.
import { useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { finishTour, measureTarget, startTour, tourSeen, useTourOpen } from '../lib/tour';
import { useSession } from '../lib/session';
import { colors, fonts, radius } from '../theme';

type Spot = { x: number; y: number; w: number; h: number } | null;
type Step = { title: string; text: string; tab?: number; target?: string; adminOnly?: boolean };

const STEPS: Step[] = [
  { title: 'Welcome!', text: 'Quick tour. 20 seconds.' },
  { title: 'Home', text: 'Your next class and your credits.', tab: 0 },
  { title: 'Book here', text: 'Tap a class to book. Or book a few at once.', tab: 1 },
  { title: 'Your bookings', text: 'Cancel or move a class.', tab: 2 },
  { title: 'Messages', text: 'Studio news lands here.', target: 'bell' },
  { title: 'Your profile', text: 'Membership, Credits and Empower Me - My Progress.', tab: 3 },
  { title: 'You’re in control', text: 'Manage everything from your Studio dashboard.', tab: 3, adminOnly: true },
  { title: 'You’re all set!', text: 'Replay this any time in Profile.' },
];

const TAB_BAR = 84;

// on the web build the tabs are real page elements: ring the icon and label tightly
function measureTab(i: number): Spot {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return null;
  const tab = document.querySelectorAll('[role="tab"]')[i] as HTMLElement | undefined;
  if (!tab) return null;
  const parts = [tab.querySelector('svg'), ...Array.from(tab.querySelectorAll('div')).filter((d) => d.children.length === 0 && d.textContent?.trim())].filter(Boolean) as Element[];
  const rects = (parts.length ? parts : [tab]).map((e) => e.getBoundingClientRect()).filter((r) => r.width && r.height);
  if (!rects.length) return null;
  const x0 = Math.min(...rects.map((r) => r.left)), y0 = Math.min(...rects.map((r) => r.top));
  const x1 = Math.max(...rects.map((r) => r.right)), y1 = Math.max(...rects.map((r) => r.bottom));
  const pad = 10;
  return { x: x0 - pad, y: y0 - pad + 2, w: x1 - x0 + pad * 2, h: y1 - y0 + pad * 2 - 2 };
}
const fallbackTab = (i: number, width: number, height: number): Spot => {
  const w = width / 4;
  return { x: i * w + w / 2 - 34, y: height - TAB_BAR + 2, w: 68, h: 56 };
};
const BUBBLE_W = 300;

export function AppTour() {
  const { profile } = useSession();
  const open = useTourOpen();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const steps = useMemo(() => STEPS.filter((s) => !s.adminOnly || profile?.role === 'admin'), [profile?.role]);
  const [i, setI] = useState(0);
  const [spot, setSpot] = useState<Spot>(null);
  const [anim] = useState(() => new Animated.Value(0));

  // first time on this phone: start once Home has had a moment to draw
  useEffect(() => {
    if (!profile || tourSeen()) return;
    const t = setTimeout(startTour, 900);
    return () => clearTimeout(t);
  }, [profile]);
  useEffect(() => {
    if (open) setI(0);
  }, [open]);

  const step = steps[Math.min(i, steps.length - 1)];

  // where the ring goes for this step
  useEffect(() => {
    if (!open) return;
    let live = true;
    (async () => {
      let s: Spot = null;
      if (step.tab != null) {
        s = measureTab(step.tab) ?? fallbackTab(step.tab, width, height);
      } else if (step.target) {
        const m = await measureTarget(step.target);
        if (!m) {
          // not on screen (e.g. not on Home): skip this step
          if (live) setI((n) => n + 1);
          return;
        }
        s = { x: m.x - 8, y: m.y - 8, w: m.w + 16, h: m.h + 16 };
      }
      if (!live) return;
      setSpot(s);
      anim.setValue(0);
      const still = await AccessibilityInfo.isReduceMotionEnabled().catch(() => false);
      if (still) anim.setValue(1);
      else Animated.timing(anim, { toValue: 1, duration: 260, easing: Easing.out(Easing.exp), useNativeDriver: Platform.OS !== 'web' }).start();
    })();
    return () => {
      live = false;
    };
  }, [open, i, step, width, height, anim]);

  if (!open) return null;

  const last = i >= steps.length - 1;
  const next = () => (last ? finishTour() : setI(i + 1));

  // the bubble sits above the ring (tab bar) or below it (top of screen); centred with no ring
  const below = spot != null && spot.y < height / 2;
  const bubbleLeft = spot ? Math.min(Math.max(spot.x + spot.w / 2 - BUBBLE_W / 2, 12), width - BUBBLE_W - 12) : (width - BUBBLE_W) / 2;
  const tailLeft = spot ? Math.min(Math.max(spot.x + spot.w / 2 - bubbleLeft - 9, 22), BUBBLE_W - 40) : 0;
  const bubblePos = !spot
    ? { top: Math.max(insets.top + 40, height / 2 - 110) }
    : below
      ? { top: spot.y + spot.h + 16 }
      : { bottom: height - spot.y + 16 };
  const shift = anim.interpolate({ inputRange: [0, 1], outputRange: [below ? -10 : 10, 0] });

  return (
    <View style={StyleSheet.absoluteFill} accessibilityViewIsModal pointerEvents="box-none">
      {/* dimmed screen with a hole where the ring is */}
      {spot ? (
        <>
          <View style={[st.scrim, { left: 0, right: 0, top: 0, height: spot.y }]} />
          <View style={[st.scrim, { left: 0, right: 0, top: spot.y + spot.h, bottom: 0 }]} />
          <View style={[st.scrim, { left: 0, width: spot.x, top: spot.y, height: spot.h }]} />
          <View style={[st.scrim, { left: spot.x + spot.w, right: 0, top: spot.y, height: spot.h }]} />
          <Animated.View pointerEvents="none" style={[st.ring, { left: spot.x, top: spot.y, width: spot.w, height: spot.h, opacity: anim }]} />
        </>
      ) : (
        <View style={[st.scrim, StyleSheet.absoluteFill]} />
      )}

      <Animated.View
        accessibilityLiveRegion="polite"
        style={[st.bubble, { left: bubbleLeft, width: BUBBLE_W, opacity: anim, transform: [{ translateY: shift }] }, bubblePos]}
      >
        {spot ? <View style={[st.tail, below ? { top: -8 } : { bottom: -8 }, { left: tailLeft }]} /> : null}
        <Text accessibilityRole="header" style={st.title}>
          {step.title}
        </Text>
        <Text style={st.text}>{step.text}</Text>
        <View style={st.row}>
          <View style={st.dots} accessibilityLabel={`Step ${i + 1} of ${steps.length}`}>
            {steps.map((_, n) => (
              <View key={n} style={[st.dot, n === i && st.dotOn]} />
            ))}
          </View>
          {!last ? (
            <Pressable accessibilityRole="button" onPress={finishTour} hitSlop={8} style={st.skip}>
              <Text style={st.skipText}>Skip</Text>
            </Pressable>
          ) : null}
          <Pressable accessibilityRole="button" onPress={next} style={({ pressed }) => [st.next, pressed && { opacity: 0.85 }]}>
            <Text style={st.nextText}>{i === 0 ? 'Let’s go' : last ? 'Done' : 'Next'}</Text>
          </Pressable>
        </View>
      </Animated.View>
    </View>
  );
}

const st = StyleSheet.create({
  scrim: { position: 'absolute', backgroundColor: 'rgba(14,13,15,0.82)' },
  ring: { position: 'absolute', borderRadius: 16, borderWidth: 2.5, borderColor: colors.pink },
  bubble: { position: 'absolute', backgroundColor: colors.pink, borderRadius: radius.sheet, paddingHorizontal: 20, paddingTop: 18, paddingBottom: 14, gap: 4 },
  tail: { position: 'absolute', width: 18, height: 18, backgroundColor: colors.pink, transform: [{ rotate: '45deg' }], borderRadius: 3 },
  title: { fontFamily: fonts.display, fontSize: 24, lineHeight: 28, color: colors.ink, textTransform: 'uppercase' },
  text: { fontFamily: fonts.bodySemi, fontSize: 16, lineHeight: 22, color: colors.ink },
  row: { flexDirection: 'row', alignItems: 'center', marginTop: 12, gap: 8 },
  dots: { flex: 1, flexDirection: 'row', gap: 5 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: 'rgba(14,13,15,0.3)' },
  dotOn: { width: 16, backgroundColor: colors.ink },
  skip: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 },
  skipText: { fontFamily: fonts.bodyBold, fontSize: 15, color: colors.ink },
  next: { minHeight: 44, paddingHorizontal: 20, borderRadius: 22, backgroundColor: colors.ink, justifyContent: 'center' },
  nextText: { fontFamily: fonts.bodyBold, fontSize: 15, color: colors.text },
});
