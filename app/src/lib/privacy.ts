// The app's privacy policy (shown at /privacy). PRIVACY.md in the repo root is the same text.
// Details from Fatima, 18 Dec 2026. Update UPDATED when anything here changes.

export const UPDATED = '24 December 2026';

export const INTRO =
  'Empower Her Club Ltd ("we", "us") runs the Empower Her Club app so members can book classes at our women-only studio. This policy explains what we collect, why, and what you can do about it. We are the data controller.';

export const CONTACT = [
  'Empower Her Club Ltd, a company registered in England and Wales, company number 16584305.',
  'Private Studio Gym, Woodford, IG8 0AX.',
  'Email: hello@empowerherclub.co.uk',
];

export const SECTIONS: { title: string; items: string[]; after?: string }[] = [
  {
    title: 'What we collect',
    items: [
      'Your account: your name, email address and, if you add it, your phone number.',
      'Your bookings: the classes you book, cancel or join the waiting list for, check-ins, attendance, late cancellations and missed classes.',
      'Your credits and membership: your plan, credit balance, credit history, and whether your membership is active, paused or cancelled.',
      'Payments: the amount, date and what each payment was for. Card details are handled by Stripe and bank details by GoCardless. We never see or store your full card or bank details.',
      'Health notes (only if you agree): if you turn on Health notes in your profile, your coach can record notes such as injuries so classes are safe for you. Only studio staff can see them. You can turn this off at any time.',
      'Messages: booking confirmations, reminders and studio announcements we send you.',
      'Notifications: if you allow phone notifications, a push address for your phone so we can send them. It is deleted when you sign out or turn notifications off.',
      'Calendar sync (only if you set it up): your calendar app checks a private link that lists the classes you have booked (class, time and place). The link can’t be guessed and shows nothing else.',
      'Empower Me progress (only if you use it): the weights, reps and times you record for each class, and your personal bests. Only you can see them, unless you switch on “Share my progress with my coach”; you can switch that off at any time.',
      'Whiteboard photos (only if you take one): a photo of the class workout board, sent to be read into the exercise list. We don’t keep the photo; only the exercise list is saved. Please don’t photograph people.',
    ],
    after: 'We don’t use advertising, tracking or analytics in the app, and we never sell your data.',
  },
  {
    title: 'Why we use it',
    items: [
      'To run your membership and bookings, take payments and send booking messages: to fulfil our contract with you.',
      'To keep payment records for our accounts: because the law requires it.',
      'To keep classes fair (the waiting list and our cancellation rules): our legitimate interests.',
      'Health notes: your explicit consent.',
      'Empower Me progress tracking: to provide the feature you choose to use (our contract with you). Sharing it with your coach: your choice, which you can change at any time.',
      'Emails about your bookings and studio news: our contract with you and our legitimate interests. You can turn emails off in your profile (Booking emails); messages still appear in the app.',
    ],
  },
  {
    title: 'Who we share it with',
    items: [
      'Only the services that make the app work, each bound by data-protection terms:',
      'Supabase: our database and sign-in, hosted in the EU (Ireland).',
      'Cloudflare: hosts the app.',
      'Resend: sends our emails.',
      'Your phone or browser’s notification service (for example Apple or Google): delivers notifications. They see the message, not your name or email.',
      'Stripe: card payments.',
      'GoCardless: monthly Direct Debits.',
      'Anthropic: reads whiteboard photos into the exercise list (Claude AI). Photos are processed in the US and may be kept by Anthropic for up to 30 days for safety checks, then deleted. They aren’t used to train AI.',
    ],
  },
  {
    title: 'How long we keep it',
    items: [
      'We keep your data while you’re a member. If you delete your account, your profile, bookings, credits, cancellation records and health notes are deleted straight away, and any Direct Debit is cancelled.',
      'Your Empower Me numbers are kept until you delete your account, when they are deleted with everything else.',
      'Payment records are kept without your name for 6 years, for tax and accounting.',
    ],
  },
  {
    title: 'Your rights',
    items: [
      'You can ask to see, correct or delete your data, object to how we use it, or ask for a copy.',
      'You can delete your account yourself in the app: Profile → Delete account. For anything else, email hello@empowerherclub.co.uk.',
      'If you’re unhappy with how we’ve handled your data, you can complain to the Information Commissioner’s Office (ico.org.uk).',
    ],
  },
  { title: 'Age', items: ['Membership and the app are for women aged 18 and over.'] },
  { title: 'Changes', items: ['If we change this policy we’ll update the date above and tell you in the app.'] },
];
