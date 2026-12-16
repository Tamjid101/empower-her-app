import Svg, { Circle, Defs, LinearGradient, Path, Stop, Text as SvgText } from 'react-native-svg';
import { colors, fonts } from '../theme';

// The member's plan as a kettlebell in its metal: bronze, silver or gold (Fatima's idea).
// Flat and graphic to sit on the pink pass: ink outline, a three-stop metal fill, one soft highlight.
const METALS: Record<string, [string, string, string]> = {
  bronze: ['#F6C29A', '#C97A3D', '#8A4A1D'],
  silver: ['#FFFFFF', '#C8CDD3', '#8B929A'],
  gold: ['#FFEAA8', '#E8B53A', '#A6741A'],
};
const STARS: Record<string, number> = { bronze: 1, silver: 2, gold: 3 };

export function TierBadge({ tier, size = 74 }: { tier?: string | null; size?: number }) {
  const key = (tier ?? '').toLowerCase();
  const metal = METALS[key];
  const label = tier ? tier.toUpperCase() : 'EH';
  const stars = STARS[key] ?? 0;
  const id = `metal-${key || 'none'}`;
  const fill = metal ? `url(#${id})` : 'none';
  const ink = colors.ink;
  // label size shrinks for longer plan names so it always sits inside the bell
  const fs = label.length <= 4 ? 13 : label.length <= 6 ? 10 : 8;

  return (
    <Svg width={size} height={size * 1.12} viewBox="0 0 80 90" accessibilityLabel={tier ? `${tier} member` : 'Member'}>
      <Defs>
        {metal ? (
          <LinearGradient id={id} x1="0.15" y1="0" x2="0.85" y2="1">
            <Stop offset="0" stopColor={metal[0]} />
            <Stop offset="0.5" stopColor={metal[1]} />
            <Stop offset="1" stopColor={metal[2]} />
          </LinearGradient>
        ) : null}
      </Defs>
      {/* handle: an outlined band, filled with the metal */}
      <Path
        d="M19 40 V22 Q19 6 35 6 H45 Q61 6 61 22 V40 H51 V24 Q51 16 44 16 H36 Q29 16 29 24 V40 Z"
        fill={fill}
        stroke={ink}
        strokeWidth={2.5}
        strokeLinejoin="round"
      />
      {/* bell */}
      <Circle cx={40} cy={58} r={29} fill={fill} stroke={ink} strokeWidth={2.5} />
      {/* a single soft highlight, top left */}
      {metal ? <Path d="M20 50 Q24 37 37 33" stroke="#FFFFFF" strokeOpacity={0.55} strokeWidth={3} strokeLinecap="round" fill="none" /> : null}
      <SvgText x={40} y={stars ? 60 : 63} fontSize={fs} fontFamily={fonts.display} fill={ink} textAnchor="middle" letterSpacing={0.3}>
        {label}
      </SvgText>
      {Array.from({ length: stars }, (_, i) => {
        const cx = 40 + (i - (stars - 1) / 2) * 10;
        return <Path key={i} d={star(cx, 72, 4.2)} fill={ink} />;
      })}
    </Svg>
  );
}

// a five-point star centred on (cx, cy)
function star(cx: number, cy: number, r: number) {
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const rad = i % 2 === 0 ? r : r * 0.45;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    pts.push(`${(cx + rad * Math.cos(a)).toFixed(2)} ${(cy + rad * Math.sin(a)).toFixed(2)}`);
  }
  return `M${pts.join(' L')} Z`;
}
