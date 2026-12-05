// Fault-profile grammar for the `/iffy/` catalog — the port of the reference
// `tools/iffy-stream/profiles.py` (telly-iffy, docs/stream-resilience.md):
// `name[;key=value...]`, members composed with `+`, the ONE parser every
// route uses. An unknown name or key is an error, never ignored, so a typo in
// a scenario cannot silently test the happy path.

export const CATALOG = {
  clean: {},
  realtime: { rate: 1, preroll: 0 },
  'slow-ramp': { ramp: 1, fraction: 0.1 },
  stall: { at: 10, for: 8 },
  drop: { at: 10 },
  reset: { at: 10 },
  dead: {},
  eof: {},
  'slow-ttfb': { ms: 5000 },
  'fail-first': { n: 1, status: 503 },
  redirect: { scheme: 'http', hops: 1 },
  'wrong-type': { type: 'video/mp4' },
  unaligned: { offset: 4 },
  starve: { rate: 0.7 },
  'hls-404': { seq: 2 },
  'hls-stale': { at: 10, for: 15 },
};

const PACED = new Set(['realtime', 'slow-ramp', 'stall', 'drop', 'reset', 'slow-ttfb', 'starve']);
const PACING_OWNERS = ['realtime', 'starve'];

export class ProfileError extends Error {}

function coerce(name, key, fallback, raw) {
  if (typeof fallback !== 'number') return raw;
  const value = Number(raw);
  if (!Number.isFinite(value)) throw new ProfileError(`profile ${name}: ${key}=${raw} is not a number`);
  return value;
}

/** The text of one member with only its non-default options, so a redirect target is canonical. */
function render(name, opts) {
  const extras = Object.entries(opts)
    .filter(([key, value]) => CATALOG[name][key] !== value)
    .map(([key, value]) => `${key}=${value}`);
  return extras.length === 0 ? name : `${name};${extras.join(';')}`;
}

function parseMember(member, opts) {
  const [name, ...pairs] = member.split(';');
  if (!(name in CATALOG)) throw new ProfileError(`unknown profile '${name}'`);
  if (name in opts) throw new ProfileError(`profile '${name}' given twice`);
  const values = { ...CATALOG[name] };
  for (const pair of pairs) {
    const [key, raw = ''] = pair.split('=');
    if (!(key in values)) throw new ProfileError(`unknown key '${key}' for profile '${name}'`);
    values[key] = coerce(name, key, values[key], raw);
  }
  opts[name] = values;
  return name;
}

/** Parses `realtime;rate=0.9+wrong-type+unaligned` into a composed profile; throws `ProfileError`. */
export function parseProfile(text) {
  const opts = {};
  const names = text.split('+').map((member) => parseMember(member, opts));
  if (PACING_OWNERS.filter((owner) => owner in opts).length > 1) {
    throw new ProfileError('realtime and starve both own pacing; pick one');
  }
  const has = (name) => name in opts;
  const num = (name, key) => Number(opts[name][key]);
  return {
    names,
    has,
    get: (name, key) => opts[name][key],
    num,
    /** True when bytes flow at a clocked rate instead of a disk burst. */
    paced: names.some((name) => PACED.has(name)),
    /** Media seconds per wall second: 1 unless `realtime;rate=` or `starve;rate=` says otherwise. */
    rate: PACING_OWNERS.filter(has).map((owner) => num(owner, 'rate'))[0] ?? 1,
    prerollSec: has('realtime') ? num('realtime', 'preroll') : 0,
    /** The profile minus one member (a redirect's target), `clean` when nothing is left. */
    without: (name) =>
      names
        .filter((n) => n !== name)
        .map((n) => render(n, opts[n]))
        .join('+') || 'clean',
    text: () => names.map((n) => render(n, opts[n])).join('+'),
  };
}
