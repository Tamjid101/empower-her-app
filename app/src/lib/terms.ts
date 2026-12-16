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

  // the late-cancellation rule, with or without "(less than 24 hours' notice)" after the first words
  const late = (notice: boolean) => {
    const n = notice ? ` (less than ${h}’ notice)` : '';
    if (pen === 0) return `Late cancellations${n} are not refunded: the class credit is used.`;
    if (free === 0)
      return `Each late cancellation${n} will result in ${creditsWord(pen)} being deducted from your following month’s allowance, subject to the coach’s discretion.`;
    const first = free === 1 ? `Your first late cancellation${n} each calendar month will be recorded as a strike.` : `Your first ${word(free)} late cancellations${n} each calendar month will be recorded as strikes.`;
    return `${first} Any further late cancellations within the same month will result in ${creditsWord(pen)} being deducted from your following month’s allowance, subject to the coach’s discretion.`;
  };

  return {
    credit: 'Each class requires one credit.',
    rollover:
      months <= 1
        ? 'Unused credits expire at the end of the month. Your oldest credits are used first.'
        : `Unused credits roll over for ${months === 2 ? 'one month' : `${word(months - 1)} months`} only before expiring. Your oldest credits are used first.`,
    cancel: `Cancellations made at least ${h} before the class starts will have the class credit returned.`,
    late,
    noShow:
      'If you do not attend a booked class without cancelling or contacting us, you will lose the credit for that class.' +
      (noShowPen > 0 ? ` In addition, ${creditsWord(noShowPen)} will be deducted from your following month’s allowance.` : ''),
    reschedule: `Bookings can be rescheduled up to ${h} before the class starts. Requests within ${h} are subject to availability and the coach’s discretion.`,
    waitlist: `If a class is full, you can join the waiting list. When a space becomes available, you will be notified and have ${timeWords(r?.waitlist_offer_minutes ?? 120)} to accept before it is offered to the next person. A credit will only be deducted once you accept.`,
    window: h,
  };
}
