import { Image, StyleSheet, Text, View } from 'react-native';
import { colors, fonts } from '../theme';

// The member's plan on her pass: the Empower Her mark cast in bronze, silver or gold foil
// (Fatima's idea), with the plan name underneath. The metal images are rendered from
// assets/brand/mark.png, so they stay true to the logo.
const METALS = {
  bronze: require('../../assets/badges/bronze.png'),
  silver: require('../../assets/badges/silver.png'),
  gold: require('../../assets/badges/gold.png'),
} as const;
const MARK = require('../../assets/brand/mark.png');
// the plan name is lettered in the same metal as the kettlebell
const INK = { bronze: '#CD8656', silver: '#D0D4DA', gold: '#E2A84A' } as const;

export function TierBadge({ tier, width = 78 }: { tier?: string | null; width?: number }) {
  const key = (tier ?? '').toLowerCase() as keyof typeof METALS;
  const metal = METALS[key];
  return (
    <View style={st.wrap} accessible accessibilityLabel={tier ? `${tier} member` : 'Member'}>
      {metal ? (
        <Image source={metal} style={{ width, height: width * (476 / 360) }} resizeMode="contain" />
      ) : (
        // no plan yet: the plain mark in pink, so it reads on the black pass
        <Image source={MARK} style={{ width: width * 0.8, height: width * 0.8 * (476 / 360), tintColor: colors.pink, margin: width * 0.1 }} resizeMode="contain" />
      )}
      <Text style={[st.label, { color: metal ? INK[key] : colors.pink }]}>{tier ? tier.toUpperCase() : 'MEMBER'}</Text>
    </View>
  );
}

const st = StyleSheet.create({
  wrap: { alignItems: 'center' },
  label: { fontFamily: fonts.display, fontSize: 12, lineHeight: 14, letterSpacing: 1.2, color: colors.pink, marginTop: 2 },
});
