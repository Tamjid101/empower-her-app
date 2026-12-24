// the calendar month in the UK ('2026-12'), which is how the studio counts strikes each month
export const londonMonth = (d: Date | string = new Date()) => {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit' }).formatToParts(new Date(d));
  return `${p.find((x) => x.type === 'year')?.value}-${p.find((x) => x.type === 'month')?.value}`;
};

// Dates and times shown in UK time, whatever the phone's setting.
const TZ = 'Europe/London';

const part = (d: Date, opts: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: TZ, ...opts }).format(d);

export const time = (d: Date) => part(d, { hour: '2-digit', minute: '2-digit', hour12: false });
export const dayKey = (d: Date) => part(d, { year: 'numeric', month: '2-digit', day: '2-digit' }); // dd/mm/yyyy
export const weekdayShort = (d: Date) => part(d, { weekday: 'short' });
export const weekdayLong = (d: Date) => part(d, { weekday: 'long' });
export const dayNum = (d: Date) => part(d, { day: 'numeric' });
export const dayMonth = (d: Date) => part(d, { day: 'numeric', month: 'short' });
export const dateMedium = (d: Date) => part(d, { weekday: 'short', day: 'numeric', month: 'short' });
export const dateLong = (d: Date) => part(d, { weekday: 'long', day: 'numeric', month: 'long' });

export function relativeDay(d: Date, now = new Date()) {
  const k = dayKey(d);
  if (k === dayKey(now)) return 'Today';
  const tmr = new Date(now.getTime() + 86400000);
  if (k === dayKey(tmr)) return 'Tomorrow';
  const yst = new Date(now.getTime() - 86400000);
  if (k === dayKey(yst)) return 'Yesterday';
  return dateMedium(d);
}

export function countdown(ms: number) {
  const t = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(t / 86400);
  const h = Math.floor((t % 86400) / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t % 60;
  const p = (n: number) => String(n).padStart(2, '0');
  if (d > 0) return { big: `${d}d ${p(h)}h`, parts: [String(d), p(h)], units: ['d', 'h'] };
  return { big: `${p(h)}:${p(m)}:${p(s)}`, parts: [p(h), p(m), p(s)], units: [':', ':'] };
}

// £13, £46, £11.50: pence only when there are some
export const pounds = (pence: number) =>
  new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP', minimumFractionDigits: pence % 100 === 0 ? 0 : 2 }).format(pence / 100);
// whole pounds for big headline figures: £3,120
export const poundsWhole = (pence: number) =>
  new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP', maximumFractionDigits: 0 }).format(Math.round(pence / 100));

export function greeting(now = new Date()) {
  const h = Number(part(now, { hour: 'numeric', hour12: false }));
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

// "2026-12-24" + "18:30" in UK time → a real Date (handles GMT/BST)
export function ukLocalToDate(date: string, hhmm: string): Date | null {
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date.trim());
  const tm = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!dm || !tm) return null;
  const guess = Date.UTC(+dm[1], +dm[2] - 1, +dm[3], +tm[1], +tm[2]);
  const shown = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(guess));
  const [h, m] = shown.split(':').map(Number);
  const offsetMin = ((h * 60 + m - (+tm[1] * 60 + +tm[2])) + 1440 * 1.5) % 1440 - 720; // London minus UTC
  return new Date(guess - offsetMin * 60000);
}
