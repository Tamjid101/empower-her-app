import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { hideHint, hintHidden, installState, onInstallChange, promptInstall } from '../lib/install';
import { colors, fonts, radius } from '../theme';
import { Button } from './ui';

// "Add Empower Her to your home screen", shown in the browser only, until installed or dismissed.
export function InstallHint({ dismissible = true }: { dismissible?: boolean }) {
  const [state, setState] = useState(installState);
  const [hidden, setHidden] = useState(() => dismissible && hintHidden());
  useEffect(() => onInstallChange(() => setState(installState())), []);

  if (hidden || state === 'native' || state === 'installed') return null;

  return (
    <View style={st.box}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
        <Text style={st.title}>Put Empower Her on your home screen</Text>
        {dismissible ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Hide"
            onPress={() => {
              hideHint();
              setHidden(true);
            }}
            style={st.x}
          >
            <Svg width={14} height={14} viewBox="0 0 24 24" fill="none">
              <Path d="M6 6l12 12M18 6 6 18" stroke={colors.text2} strokeWidth={2.6} strokeLinecap="round" />
            </Svg>
          </Pressable>
        ) : null}
      </View>
      {state === 'ios' ? (
        <Text style={st.body}>
          In Safari, tap{' '}
          <Svg width={15} height={15} viewBox="0 0 24 24" fill="none">
            <Path d="M12 3v12M7 8l5-5 5 5M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" stroke={colors.hot} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
          </Svg>{' '}
          <Text style={st.strong}>Share</Text>, then <Text style={st.strong}>Add to Home Screen</Text>. It opens like an app, full screen.
        </Text>
      ) : state === 'prompt' ? (
        <>
          <Text style={st.body}>It opens like an app, full screen, with no app store needed.</Text>
          <Button title="Install the app" onPress={() => promptInstall().then(() => setState(installState()))} style={{ marginTop: 12 }} />
        </>
      ) : (
        <Text style={st.body}>
          Open your browser menu (<Text style={st.strong}>⋮</Text>) and tap <Text style={st.strong}>Install app</Text> or <Text style={st.strong}>Add to Home screen</Text>.
        </Text>
      )}
    </View>
  );
}

const st = StyleSheet.create({
  box: { borderRadius: radius.card, borderWidth: 1.5, borderColor: colors.pink, backgroundColor: colors.pinkSoft, padding: 14, paddingHorizontal: 16 },
  title: { flex: 1, fontFamily: fonts.bodyBold, fontSize: 15, lineHeight: 20, color: colors.text },
  body: { fontFamily: fonts.body, fontSize: 14, lineHeight: 21, color: colors.text, marginTop: 4 },
  strong: { fontFamily: fonts.bodyBold, color: colors.text },
  x: { width: 32, height: 32, marginTop: -6, marginRight: -8, alignItems: 'center', justifyContent: 'center' },
});
