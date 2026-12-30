// The studio's membership and booking terms, in Fatima's wording.
// One place for the words, so the booking pop-up, Membership and Credits always say the same thing.
// Numbers come from her settings, so changing a rule in the dashboard changes the wording too.
import type { Settings } from './api';

const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const word = (n: number) => WORDS[n] ?? String(n);
const creditsWord = (n: number) => `${word(n)} credit${n === 1 ? '' : 's'}`;
const timeWords = (min: number) =>
  min % 60 === 0 ? `${word(min / 60)} hour${min === 60 ? '' : 's'}` : `${min} minutes`;

type Rules = Pick<
  Settings,
  | 'cancel_window_hours'
  | 'credit_valid_months'
  | 'late_cancel_free_per_month'
  | 'late_cancel_credit_penalty'
  | 'noshow_credit_penalty'
  | 'waitlist_offer_minutes'
>;

export function studioTerms(r: Rules | null) {
  const h = `${r?.cancel_window_hours ?? 24} hours`;
  const free = r?.late_cancel_free_per_month ?? 1;
  const pen = r?.late_cancel_credit_penalty ?? 1;
  const noShowPen = r?.noshow_credit_penalty ?? 0;
  const months = r?.credit_valid_months ?? 2;

  // Her three cancellation rules. With `label`, each starts with its heading ("No-show (…): …"),
  // for plain lists; without it the text follows a separate title (the booking pop-up).
  const heads = {
    cancel: `Cancellation with ${h} or more notice`,
    late: `Late cancellation (less than ${h}’ notice)`,
    noShow: 'No-show (failure to attend without cancelling)',
  };
  const lab = (k: keyof typeof heads, text: string) => (label: boolean) => (label ? `${heads[k]}: ${text}` : text);
  const extra = `${pen === 1 ? 'one additional credit' : `${word(pen)} additional credits`} being deducted from the following month’s allowance, subject to the coach’s discretion`;
  // The studio's rule: the first late cancellation each calendar month is a strike and the credit is
  // returned; any more that month lose the booked class credit (plus extra credits, if she sets any).
  const firsts = free === 1 ? 'The first late cancellation each calendar month is a strike, and the class credit is returned.' : `The first ${word(free)} late cancellations each calendar month are strikes, and the class credit is returned.`;
  const after = `Any further late cancellations that month lose the booked class credit${pen > 0 ? `, with ${extra}` : ''}.`;
  const lateText =
    free === 0
      ? `The booked class credit is lost${pen > 0 ? `, with ${extra}` : ''}. There are no booking suspensions.`
      : `${firsts} ${after} Strikes reset each month. There are no booking suspensions.`;
  const noShowText =
    'The booked class credit is lost. ' +
    (noShowPen > 0
      ? `In addition, ${creditsWord(noShowPen)} will be deducted from the following month’s allowance.`
      : 'No additional credit is deducted from the following month.');

  return {
    credit: 'Each class requires one credit.',
    notice:
      'Membership cancellations: As class credits are allocated one month in advance, all membership cancellations require one month’s notice. Your final Direct Debit will be collected as normal, and you will retain access to your class credits for that final month.',
    rollover:
      months <= 1
        ? 'Unused credits expire at the end of the month. Your oldest credits are used first.'
        : `Unused credits roll over for ${months === 2 ? 'one month' : `${word(months - 1)} months`} only before expiring. Your oldest credits are used first.`,
    heads,
    cancel: lab('cancel', 'Class credit is returned.'),
    late: lab('late', lateText),
    noShow: lab('noShow', noShowText),
    reschedule: `Bookings can be rescheduled up to ${h} before the class starts. Requests within ${h} are subject to availability and the coach’s discretion.`,
    waitlist: `If a class is full, you can join the waiting list. When a space becomes available, you will be notified and have ${timeWords(r?.waitlist_offer_minutes ?? 120)} to accept before it is offered to the next person. A credit will only be deducted once you accept.`,
    window: h,
  };
}
