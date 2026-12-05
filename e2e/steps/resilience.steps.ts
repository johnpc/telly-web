// Stream-resilience steps (contract rows C1-C14, docs/stream-resilience.md in
// telly-iffy). The provider misbehaving is never a user action: the Given
// rewrites the channel's stream request to the fixture server's fault catalog
// (`/iffy/<profile>/…`, a live pipe: chunked, no length) and cold-starts the
// app, exactly like the one-stream provider precedent. Every budget is
// measured from a real observation recorded by a probe installed before the
// app loads — data-state transitions on the video surface, `waiting` events,
// the Reconnecting pill's text, the runway bar and the Retry card sampled every
// 100 ms — plus the `telly-play` console lines (the health log). Sleeps only
// bound an absence check ("keeps playing for N seconds").
import type { Page } from '@playwright/test';
import { Before, expect, FIXTURE_HOST, Given, Then, When } from './world';

interface Transition {
  t: number;
  state: string;
}
interface Pill {
  t: number;
  label: string;
}
interface Presence {
  t: number;
  present: boolean;
}
interface ResilienceProbe {
  transitions: Transition[];
  waits: number[];
  pills: Pill[];
  bars: Presence[];
  trouble: Presence[];
  /** The element's media events in order (`t state`), for failure evidence. */
  events: string[];
}

declare global {
  interface Window {
    __resilienceProbe?: ResilienceProbe;
  }
}

const EMPTY: ResilienceProbe = { transitions: [], waits: [], pills: [], bars: [], trouble: [], events: [] };
const SAMPLE_MS = 100;
/** Poll slack on top of a budget: the budget itself is asserted on recorded timestamps. */
const SLACK_MS = 3_000;

/** Runs in the page before any app script (serialised: it may not close over module values). */
function installProbe(sampleMs: number): void {
  const probe: ResilienceProbe = { transitions: [], waits: [], pills: [], bars: [], trouble: [], events: [] };
  window.__resilienceProbe = probe;
  let adopted: HTMLVideoElement | null = null;
  const isSurface = (node: Node): node is HTMLVideoElement =>
    node instanceof HTMLVideoElement && node.dataset.testid === 'video-surface';
  const adopt = (video: HTMLVideoElement): void => {
    if (adopted === video) return;
    adopted = video;
    video.addEventListener('waiting', () => probe.waits.push(performance.now()));
    for (const name of [
      'play',
      'pause',
      'playing',
      'waiting',
      'emptied',
      'loadstart',
      'abort',
      'error',
      'seeking',
      'seeked',
    ]) {
      video.addEventListener(name, () =>
        probe.events.push(`${(performance.now() / 1000).toFixed(2)} ${name}`),
      );
    }
  };
  new MutationObserver((records) => {
    for (const record of records) {
      if (!isSurface(record.target)) continue;
      adopt(record.target);
      if (record.attributeName === 'data-gate') {
        probe.events.push(
          `${(performance.now() / 1000).toFixed(2)} gate:${record.target.dataset.gate ?? ''}`,
        );
        continue;
      }
      probe.transitions.push({ t: performance.now(), state: record.target.dataset.state ?? '' });
    }
  }).observe(document, { subtree: true, attributes: true, attributeFilter: ['data-state', 'data-gate'] });
  let lastPill: string | null = null;
  const presence = (list: Presence[], selector: string): void => {
    const present = document.querySelector(selector) !== null;
    if ((list.at(-1)?.present ?? false) !== present) list.push({ t: performance.now(), present });
  };
  setInterval(() => {
    const video = document.querySelector('video[data-testid="video-surface"]');
    if (video instanceof HTMLVideoElement) adopt(video);
    const pill = document.querySelector('[data-testid="reconnecting"]')?.textContent ?? null;
    if (pill !== lastPill && pill !== null) probe.pills.push({ t: performance.now(), label: pill });
    lastPill = pill;
    presence(probe.bars, '[data-testid="runway-progress"]');
    presence(probe.trouble, '[data-testid="stream-trouble"]');
  }, sampleMs);
}

/** The channels a scenario can route through the catalog, and the catalog stream each one maps to. */
const CHANNELS: Record<string, { number: number; file: string; target: string }> = {
  'News One': { number: 1, file: 'news-one.ts', target: 'stream.ts' },
  'HLS Live': { number: 31, file: 'hls-live.m3u8', target: 'index.m3u8' },
};

/** Per-scenario marks (page clock, ms) and the health log. */
let tuneAt = 0;
let firstFrameAt: number | null = null;
let stopAt: number | null = null;
let pillAt: number | null = null;
let log: string[] = [];

Before({ tags: '@stream-resilience' }, async ({ page }) => {
  tuneAt = 0;
  firstFrameAt = null;
  stopAt = null;
  pillAt = null;
  log = [];
  page.on('console', (message) => {
    const text = message.text();
    if (text.startsWith('telly-play')) log.push(text);
  });
  await page.addInitScript(installProbe, SAMPLE_MS);
});

const readProbe = (page: Page): Promise<ResilienceProbe> =>
  page.evaluate((empty) => window.__resilienceProbe ?? empty, EMPTY);
const pageNow = (page: Page): Promise<number> => page.evaluate(() => performance.now());
const screen = (page: Page) => page.getByTestId('playback-screen');

const channelOf = (name: string) => {
  const channel = CHANNELS[name];
  if (channel === undefined) throw new Error(`no catalog mapping for channel "${name}"`);
  return channel;
};

Given(
  'the channel {string} streams through the {string} fault profile',
  async ({ world }, name: string, profile: string) => {
    const { file, target } = channelOf(name);
    // Fail-first counters and HLS clocks live in the fixture server across scenarios: start clean.
    expect((await world.page.request.get(`${FIXTURE_HOST}/reset`)).status()).toBe(200);
    const pattern = new RegExp(`/streams/${file.replace('.', '\\.')}(\\?|$)`);
    await world.page.route(pattern, (route) =>
      route.continue({ url: `${FIXTURE_HOST}/iffy/${profile}/${target}` }),
    );
    await world.relaunch();
  },
);

/** The cold start already tunes channel 1; any other channel is a direct number entry. */
When('I tune to {string}', async ({ world }, name: string) => {
  const { page } = world;
  const { number } = channelOf(name);
  await expect(page.getByTestId('app-root')).toHaveAttribute('data-route', 'Playback');
  if ((await screen(page).getAttribute('data-channel-name')) !== name) {
    for (const digit of String(number)) await page.keyboard.press(digit);
    await page.keyboard.press('Enter');
    await expect(screen(page)).toHaveAttribute('data-channel-name', name);
    tuneAt = await pageNow(page);
    return;
  }
  // The first data-state write of this document is the boot tune.
  tuneAt = (await readProbe(page)).transitions[0]?.t ?? 0;
});

/** Polls the probe until `pick` yields a value, within `budgetMs` + slack; returns it. */
async function awaitProbe<T>(
  page: Page,
  budgetMs: number,
  what: string,
  pick: (p: ResilienceProbe) => T | null,
): Promise<T> {
  let found = null as T | null;
  try {
    await expect
      .poll(
        async () => {
          found = pick(await readProbe(page));
          return found !== null;
        },
        { timeout: budgetMs + SLACK_MS, message: what },
      )
      .toBe(true);
  } catch (error) {
    throw new Error(`${what} — never observed; ${await evidence(page)}`, { cause: error });
  }
  const result: T | null = found;
  if (result === null) throw new Error(`unreachable: ${what}`);
  return result;
}

/** What the surface did, for a failure message: the last transitions and the element's buffer. */
async function evidence(page: Page): Promise<string> {
  const probe = await readProbe(page);
  const element = await page.evaluate(() => {
    const v = document.querySelector('video[data-testid="video-surface"]');
    if (!(v instanceof HTMLVideoElement)) return 'no video';
    const ranges = Array.from(
      { length: v.buffered.length },
      (_, i) => `${v.buffered.start(i).toFixed(2)}-${v.buffered.end(i).toFixed(2)}`,
    );
    return `t=${v.currentTime.toFixed(2)} paused=${v.paused} readyState=${v.readyState} buffered=[${ranges.join(',')}] error=${v.error?.code ?? '-'}`;
  });
  const transitions = probe.transitions.slice(-8).map((x) => `${(x.t / 1000).toFixed(1)}s ${x.state}`);
  const label = await page
    .getByTestId('runway-label')
    .textContent()
    .catch(() => null);
  return `${element}; label ${label}; transitions ${transitions.join(' > ')}; pills ${probe.pills.map((p) => p.label).join('|')}; events ${probe.events.slice(-24).join(', ')}`;
}

async function playbackStartsWithin(page: Page, seconds: number, from: number): Promise<void> {
  const playing = await awaitProbe(
    page,
    seconds * 1000,
    'a first frame (data-state Playing)',
    (p) => p.transitions.find((x) => x.state === 'Playing' && x.t > from) ?? null,
  );
  expect((playing.t - from) / 1000, 'seconds from the tune to the first frame').toBeLessThanOrEqual(seconds);
  firstFrameAt = playing.t;
}

Then('playback starts within {int} seconds', async ({ world }, seconds: number) =>
  playbackStartsWithin(world.page, seconds, tuneAt),
);

/** After OK on Retry: measured from the moment the card went (the re-tune is what took it away). */
Then('playback starts within {int} seconds of the retry', async ({ world }, seconds: number) => {
  const gone = await awaitProbe(
    world.page,
    2_000,
    'the Retry card closing',
    (p) => p.trouble.find((x) => !x.present && p.trouble.indexOf(x) > 0) ?? null,
  );
  // The card's absence is sampled every SAMPLE_MS while the first frame is an exact transition, and a
  // bursting fixture plays inside that window: the anchor is pulled back by one sample.
  await playbackStartsWithin(world.page, seconds, gone.t - SAMPLE_MS);
});

/** The first frame's picture stops: the surface leaves Playing (an underrun, a drop, a reset). */
Then('the picture stops within {int} seconds', async ({ world }, seconds: number) => {
  const from = firstFrameAt;
  if (from === null) throw new Error('the picture never started');
  const stop = await awaitProbe(
    world.page,
    seconds * 1000,
    'the surface leaving Playing',
    (p) => p.transitions.find((x) => x.t > from && x.state !== 'Playing') ?? null,
  );
  expect((stop.t - from) / 1000).toBeLessThanOrEqual(seconds);
  stopAt = stop.t;
});

Then(
  'the runway bar appears within {int} second of the picture stopping',
  async ({ world }, seconds: number) => {
    const from = stopAt;
    if (from === null) throw new Error('the picture never stopped');
    const bar = await awaitProbe(
      world.page,
      seconds * 1000,
      'the runway bar',
      (p) => p.bars.find((x) => x.present && x.t >= from - SAMPLE_MS) ?? null,
    );
    expect((bar.t - from) / 1000).toBeLessThanOrEqual(seconds);
  },
);

async function pillWithin(page: Page, label: string, seconds: number, from: number): Promise<void> {
  const pill = await awaitProbe(
    page,
    seconds * 1000,
    `the pill "${label}"`,
    (p) => p.pills.find((x) => x.label === label && x.t >= from - SAMPLE_MS) ?? null,
  );
  expect((pill.t - from) / 1000, `seconds until "${label}"`).toBeLessThanOrEqual(seconds);
  pillAt = pill.t;
}

Then(
  'the player shows {string} within {int} seconds of the picture stopping',
  async ({ world }, label: string, seconds: number) => {
    if (stopAt === null) throw new Error('the picture never stopped');
    await pillWithin(world.page, label, seconds, stopAt);
  },
);

Then('the player shows {string} within {int} seconds', async ({ world }, label: string, seconds: number) =>
  pillWithin(world.page, label, seconds, tuneAt),
);

Then('playback resumes within {int} seconds of the reconnect', async ({ world }, seconds: number) => {
  const from = pillAt;
  if (from === null) throw new Error('no reconnect was observed');
  const playing = await awaitProbe(
    world.page,
    seconds * 1000,
    'Playing after the reconnect',
    (p) => p.transitions.find((x) => x.state === 'Playing' && x.t > from) ?? null,
  );
  expect((playing.t - from) / 1000).toBeLessThanOrEqual(seconds);
  firstFrameAt = playing.t;
});

/** Waits a fixed window on the page clock, then proves nothing reconnected and the playhead moved. */
Then(
  'the picture keeps playing for {int} seconds without a reconnect',
  async ({ world }, seconds: number) => {
    const { page } = world;
    const from = firstFrameAt ?? (await pageNow(page));
    const video = page.locator('video[data-testid="video-surface"]');
    const positionAt = await video.evaluate((v: HTMLVideoElement) => v.currentTime);
    await expect
      .poll(() => pageNow(page), { timeout: seconds * 1000 + SLACK_MS })
      .toBeGreaterThanOrEqual(from + seconds * 1000);
    const probe = await readProbe(page);
    expect(
      probe.pills.filter((x) => x.t > from),
      'reconnect pills after the first frame',
    ).toEqual([]);
    expect(
      probe.trouble.filter((x) => x.present),
      'a Retry card',
    ).toEqual([]);
    expect(await video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThanOrEqual(
      positionAt + seconds * 0.7,
    );
  },
);

Then(
  'playback rebuffers at least once within {int} seconds without a reconnect',
  async ({ world }, seconds: number) => {
    const from = firstFrameAt;
    if (from === null) throw new Error('the picture never started');
    await awaitProbe(
      world.page,
      seconds * 1000,
      'a `waiting` after the first frame',
      (p) => p.waits.find((t) => t > from) ?? null,
    );
    const probe = await readProbe(world.page);
    expect(probe.pills.filter((x) => x.t > from)).toEqual([]);
    expect(probe.trouble.filter((x) => x.present)).toEqual([]);
  },
);

Then('the player offers Retry within {int} seconds', async ({ world }, seconds: number) => {
  const card = await awaitProbe(
    world.page,
    seconds * 1000,
    'the Retry card',
    (p) => p.trouble.find((x) => x.present && x.t > tuneAt) ?? null,
  );
  expect((card.t - tuneAt) / 1000, 'seconds from the tune to the Retry card').toBeLessThanOrEqual(seconds);
  await expect(world.page.getByTestId('stream-retry')).toBeVisible();
});

Then('the failure reads {string}', async ({ world }, detail: string) => {
  await expect(world.page.getByTestId('stream-trouble-detail')).toContainText(detail);
});

Then('the player never offered Retry', async ({ world }) => {
  expect((await readProbe(world.page)).trouble.filter((x) => x.present)).toEqual([]);
  await expect(world.page.getByTestId('stream-trouble')).toHaveCount(0);
});

Then('the player no longer shows Reconnecting', async ({ world }) => {
  await expect(world.page.getByTestId('reconnecting')).toHaveCount(0);
});

/** Every "Reconnecting n/N" the viewer saw has its `reconnect n/N in <ms>: <cause>` line (C13). */
Then('the health log recorded every reconnect attempt', async ({ world }) => {
  const labels = new Set((await readProbe(world.page)).pills.map((x) => x.label));
  expect(labels.size).toBeGreaterThan(0);
  for (const label of labels) {
    const attempt = /Reconnecting (\d+\/\d+)/.exec(label)?.[1];
    expect(
      log.some((line) => line.includes(`reconnect ${attempt} in `)),
      `log line for ${label}`,
    ).toBe(true);
  }
});
