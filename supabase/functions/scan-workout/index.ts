// Empower Me: reads a photo of the class whiteboard into a workout (exercises, targets, what to
// record). The result is only a draft: the app shows it to be checked and corrected before saving.
//   POST { session_id, image (base64, no data: prefix), media_type: image/jpeg | image/png | image/webp }
// Needs the ANTHROPIC_API_KEY function secret. Who may scan, and how often, is checked by the
// database (start_workout_scan) using the caller's own sign-in.
import Anthropic from 'npm:@anthropic-ai/sdk@1.25.0';
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { cors, env, json } from '../_shared/util.ts';

const MODEL = 'claude-opus-5-6';
const MAX_BASE64 = 6_000_000; // ~4.5 MB photo; the app shrinks photos well below this
const TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
type Measure = 'weight' | 'reps' | 'time';
type Exercise = { name: string; target: string; measure: Measure; lower_is_better: boolean };

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['readable', 'exercises', 'notes'],
  properties: {
    readable: { type: 'boolean', description: 'false if the photo is not a workout board or is too unclear to read' },
    exercises: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['name', 'target', 'measure', 'lower_is_better'],
        properties: {
          name: { type: 'string', description: 'Exercise name, tidied and in sentence case, e.g. "Goblet squat"' },
          target: { type: 'string', description: 'Sets, reps, time or distance as written, e.g. "3 x 10", "40s", "4 rounds". Empty if none' },
          measure: { type: 'string', enum: ['weight', 'reps', 'time'] },
          lower_is_better: { type: 'boolean' },
        },
      },
    },
    notes: { type: 'string', description: 'Format and instructions from the board that are not exercises, e.g. "EMOM 20 min. 40s on, 20s off". Empty if none' },
  },
} as const;

const SYSTEM = `You read photos of the workout whiteboard at Empower Her Club, a women's strength and boxing studio. Members use the result to record what they lifted, how many reps they did, or how long they held something, so they can track personal bests.

Return each exercise on the board once, in the order written, as an exercise members can record a number against. For each one choose what a member would record:
- "weight" for anything done with a dumbbell, kettlebell, barbell or machine (deadlift, goblet squat, chest press, rows, swings with a kettlebell are usually weight).
- "reps" for bodyweight moves counted in reps (burpees, press-ups, sit-ups, jump squats).
- "time" for holds, rounds or work done for time (plank, wall sit, pad rounds, a run or row for time). Set lower_is_better true only when finishing faster is the goal (e.g. "for time", a 500 m row); a hold is better when longer.
Keep the target as written on the board ("3 x 10", "12-10-8", "45s"). Expand obvious gym shorthand in names (KB = kettlebell, DB = dumbbell, BB = barbell, RDL = Romanian deadlift) but don't invent exercises. Put the workout format, timings and coaching notes that aren't exercises in notes. Leave out warm-up mobility lists only if they are clearly labelled warm-up.
If the image isn't a workout board or you can't read it, set readable to false and return no exercises.`;

const clean = (s: unknown, max: number) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, max) : '');

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'not_allowed' }, 405);
  try {
    const auth = req.headers.get('Authorization');
    if (!auth) return json({ error: 'not_signed_in' }, 401);
    const body = (await req.json().catch(() => null)) as { session_id?: string; image?: string; media_type?: string } | null;
    if (!body?.session_id || typeof body.image !== 'string' || !body.image) return json({ error: 'no_photo' }, 400);
    const mediaType = TYPES.find((t) => t === body.media_type);
    if (!mediaType) return json({ error: 'photo_type' }, 400);
    if (body.image.length > MAX_BASE64) return json({ error: 'photo_too_big' }, 413);

    const apiKey = Deno.env.get('ANTHROPIC_API_KEY');
    if (!apiKey) return json({ error: 'scan_not_set_up' }, 503);

    // as the caller: are they allowed to add this class's workout, and under today's limit?
    const db = createClient(env('SUPABASE_URL'), env('SUPABASE_ANON_KEY'), {
      global: { headers: { Authorization: auth } },
      auth: { persistSession: false },
    });
    const gate = await db.rpc('start_workout_scan', { p_session: body.session_id });
    if (gate.error) {
      const code = ['not_signed_in', 'not_allowed', 'too_many_scans'].find((c) => gate.error!.message.includes(c)) ?? 'not_allowed';
      return json({ error: code }, code === 'too_many_scans' ? 429 : 403);
    }

    const client = new Anthropic({ apiKey });
    const request = {
      model: MODEL,
      max_tokens: 8000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: SYSTEM,
      output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: mediaType, data: body.image } },
            { type: 'text', text: 'Read this workout board.' },
          ],
        },
      ],
    };

    // a reply that never matched the schema is discarded and asked for once more
    let message: Anthropic.Beta.BetaMessage | null = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      // deno-lint-ignore no-explicit-any
      message = await client.beta.messages.create(request as any);
      if ((message.stop_reason as string) !== 'schema_enforcement_failed') break;
    }
    if (!message) return json({ error: 'scan_failed' }, 502);
    if (message.stop_reason === 'refusal') return json({ error: 'scan_unreadable' }, 422);
    if (message.stop_reason !== 'end_turn') {
      console.error('scan-workout stopped early', message.stop_reason);
      return json({ error: 'scan_failed' }, 502);
    }
    const text = [...message.content].reverse().find((b) => b.type === 'text');
    let out: { readable?: boolean; exercises?: unknown[]; notes?: string };
    try {
      out = JSON.parse(text && text.type === 'text' ? text.text : '');
    } catch {
      return json({ error: 'scan_failed' }, 502);
    }

    const exercises: Exercise[] = (Array.isArray(out.exercises) ? out.exercises : [])
      .map((x) => {
        const e = (x ?? {}) as Record<string, unknown>;
        const measure: Measure = e.measure === 'reps' || e.measure === 'time' ? e.measure : 'weight';
        return { name: clean(e.name, 80), target: clean(e.target, 60), measure, lower_is_better: measure === 'time' && e.lower_is_better === true };
      })
      .filter((e) => e.name)
      .slice(0, 30);
    if (!out.readable || exercises.length === 0) return json({ error: 'scan_unreadable' }, 422);

    console.log('scan-workout', { exercises: exercises.length, input: message.usage.input_tokens, output: message.usage.output_tokens });
    return json({ exercises, notes: clean(out.notes, 1000) });
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) return json({ error: 'scan_busy' }, 429);
    if (e instanceof Anthropic.AuthenticationError) {
      console.error('scan-workout: the Anthropic API key was refused');
      return json({ error: 'scan_not_set_up' }, 503);
    }
    if (e instanceof Anthropic.APIError) {
      console.error('scan-workout API error', e.status, e.message);
      return json({ error: 'scan_failed' }, 502);
    }
    console.error('scan-workout', e);
    return json({ error: 'scan_failed' }, 500);
  }
});
