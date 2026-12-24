// Master switches for features that are built but not released yet.
// Empower Me (progress tracking, PBs, own records, whiteboard scanning) appears for everyone from
// 10pm UK time on 24 December 2026 (UK is on GMT then, so 22:00 UTC). The database switches it
// on for members at the same moment (a one-off scheduled job). Before then it's hidden from
// everyone, studio admin included.
export const EMPOWER_ME_FROM = Date.parse('2026-12-24T17:30:00Z'); // released early, on 24 Dec
export const empowerMe = () => Date.now() >= EMPOWER_ME_FROM;
