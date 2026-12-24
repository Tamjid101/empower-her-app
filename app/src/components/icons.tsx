import Svg, { Circle, Path, Rect } from 'react-native-svg';

import type { ColorValue } from 'react-native';
type P = { color: ColorValue; size?: number };
const base = (size = 24) => ({ width: size, height: size, viewBox: '0 0 24 24', fill: 'none' as const });
const line = { strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };

export const HomeIcon = ({ color, size }: P) => (
  <Svg {...base(size)}>
    <Path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" stroke={color} {...line} />
  </Svg>
);
export const CalendarIcon = ({ color, size }: P) => (
  <Svg {...base(size)}>
    <Rect x={3} y={5} width={18} height={16} rx={3} stroke={color} {...line} />
    <Path d="M3 10h18M8 3v4M16 3v4" stroke={color} {...line} />
  </Svg>
);
export const TicketIcon = ({ color, size }: P) => (
  <Svg {...base(size)}>
    <Path d="M4 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2a3 3 0 0 0 0 6v2a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-2a3 3 0 0 0 0-6z" stroke={color} {...line} />
    <Path d="M10 9h4M10 15h4" stroke={color} {...line} />
  </Svg>
);
export const PersonIcon = ({ color, size }: P) => (
  <Svg {...base(size)}>
    <Circle cx={12} cy={8} r={4} stroke={color} {...line} />
    <Path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" stroke={color} {...line} />
  </Svg>
);
export const BellIcon = ({ color, size }: P) => (
  <Svg {...base(size)}>
    <Path d="M6 16V11a6 6 0 1 1 12 0v5l2 2H4z" stroke={color} {...line} />
    <Path d="M10 21h4" stroke={color} {...line} />
  </Svg>
);
export const TickIcon = ({ color, size = 96 }: P) => (
  <Svg width={size} height={size} viewBox="0 0 100 100">
    <Circle cx={50} cy={50} r={45} stroke={color} strokeWidth={5} fill="none" />
    <Path d="M30 52l13 13 27-29" stroke="#fff" strokeWidth={7} strokeLinecap="round" strokeLinejoin="round" fill="none" />
  </Svg>
);

// ---- Empower Me ----
// a trophy cup: personal bests
export const TrophyIcon = ({ color, size }: P) => (
  <Svg {...base(size)}>
    <Path d="M7 4h10v5a5 5 0 0 1-10 0z" stroke={color} {...line} />
    <Path d="M7 6H4v1a3 3 0 0 0 3 3M17 6h3v1a3 3 0 0 1-3 3M12 14v3M8 21h8M9 17h6v4H9z" stroke={color} {...line} />
  </Svg>
);
// a rising line: progress
export const TrendIcon = ({ color, size }: P) => (
  <Svg {...base(size)}>
    <Path d="M3 17l6-6 4 4 8-8" stroke={color} {...line} />
    <Path d="M15 7h6v6" stroke={color} {...line} />
  </Svg>
);
// a dumbbell: a workout
export const DumbbellIcon = ({ color, size }: P) => (
  <Svg {...base(size)}>
    <Path d="M7 8v8M4 10v4M17 8v8M20 10v4M7 12h10" stroke={color} {...line} />
  </Svg>
);
export const PlusIcon = ({ color, size }: P) => (
  <Svg {...base(size)}>
    <Path d="M12 5v14M5 12h14" stroke={color} {...line} />
  </Svg>
);
export const CloseIcon = ({ color, size }: P) => (
  <Svg {...base(size)}>
    <Path d="M6 6l12 12M18 6 6 18" stroke={color} {...line} />
  </Svg>
);
export const ArrowUpIcon = ({ color, size }: P) => (
  <Svg {...base(size)}>
    <Path d="M12 19V5M6 11l6-6 6 6" stroke={color} {...line} />
  </Svg>
);
export const ArrowDownIcon = ({ color, size }: P) => (
  <Svg {...base(size)}>
    <Path d="M12 5v14M6 13l6 6 6-6" stroke={color} {...line} />
  </Svg>
);
// a padlock: private
export const LockIcon = ({ color, size }: P) => (
  <Svg {...base(size)}>
    <Rect x={5} y={11} width={14} height={10} rx={2} stroke={color} {...line} />
    <Path d="M8 11V8a4 4 0 0 1 8 0v3" stroke={color} {...line} />
  </Svg>
);
