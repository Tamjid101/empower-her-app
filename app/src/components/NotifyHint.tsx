import { useEffect, useState, type ReactNode } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { enableWebPush, webPushState, type WebPushState } from '../lib/webpush';
import { colors, fonts, radius } from '../theme';
import { Button } from './ui';

const KEY = 'eh-notify-hint-hidden';
const hidden = () => Platform.OS === 'web' && typeof localStorage !== 'undefined' && localStorage.getItem(KEY) === '1';

// "Turn on notifications", in the web app only, while they're off. Shows `otherwise` when there's nothing to ask.
export function NotifyHint({ otherwise }: { otherwise?: ReactNode }) {
  const [state, setState] = useState<WebPushState | null>(null);
  const [gone, setGone] = useState(hidden);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  useEffect(() => {
    webPushState().then(setState);
  }, []);

  if (state === 'on' && msg) {
    return (
      <View style={st.box}>
        <Text style={st.title}>Notifications are on</Text>
        <Text style={st.body}>{msg}</Text>
      </View>
    );
  }
  if (state !== 'off' || gone) return <>{otherwise}</>;

  async function turnOn() {
    setBusy(true);
    try {
      const s = await enableWebPush();
      if (s === 'on') setMsg("We'll let you know about reminders, waiting list spaces and studio news.");
      setState(s);
    } catch {
      setMsg('');
      setState('off');
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={st.box}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
        <Text style={st.title}>Get class reminders on your phone</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Not now"
          onPress={() => {
            if (typeof localStorage !== 'undefined') localStorage.setItem(KEY, '1');
            setGone(true);
          }}
          style={st.x}
        >
          <Svg width={14} height={14} viewBox="0 0 24 24" fill="none">
            <Path d="M6 6l12 12M18 6 6 18" stroke={colors.text2} strokeWidth={2.6} strokeLinecap="round" />
          </Svg>
        </Pressable>
      </View>
      <Text style={st.body}>Hear straight away when a waiting list space opens up, plus a reminder before each class.</Text>
      <Button title={busy ? 'Turning on…' : 'Turn on notifications'} disabled={busy} onPress={turnOn} style={{ marginTop: 12 }} />
    </View>
  );
}

const st = StyleSheet.create({
  box: { borderRadius: radius.card, borderWidth: 1.5, borderColor: colors.pink, backgroundColor: colors.pinkSoft, padding: 14, paddingHorizontal: 16 },
  title: { flex: 1, fontFamily: fonts.bodyBold, fontSize: 15, lineHeight: 20, color: colors.text },
  body: { fontFamily: fonts.body, fontSize: 14, lineHeight: 21, color: colors.text, marginTop: 4 },
  x: { width: 32, height: 32, marginTop: -6, marginRight: -8, alignItems: 'center', justifyContent: 'center' },
});
