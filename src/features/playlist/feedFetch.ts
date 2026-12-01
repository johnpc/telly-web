// The ONE measured feed request (playlist and EPG alike): direct first, the
// CORS proxy as the fallback, with everything a diagnostics report needs
// recorded on the way — which form answered, HTTP status, content type, the
// final URL after redirects, bytes read and elapsed ms. A request that
// cannot complete comes back as a typed `PlaylistLoadFailure` instead of a
// bare `TypeError`, and one that never ends is cut off by its own timeout
// (the body is read incrementally so a timeout can say how far it got).
import { resolveStreamUrl } from '@/core/net/streamUrl';
import { AttemptLog, Deadline, type FeedAttempt } from './feedAttempt';
import { networkFailure } from './feedFailureRules';
import { readCounting } from './feedBody';
import { httpStatus, type PlaylistLoadFailure, timedOut, UNREACHABLE } from './playlistLoadFailure';

export const DEFAULT_FEED_TIMEOUT_MS = 60_000;

export type { FeedAttempt };

export interface FeedFetchOptions {
  /** The CORS proxy base; '' or undefined fetches the URL directly only. */
  proxyBase?: string;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  timeoutMs?: number;
  clock?: () => number;
  /** The page's scheme for the mixed-content rule; defaults to `location.protocol`. */
  pageProtocol?: string | null;
}

export type FeedResult =
  | { ok: true; body: Uint8Array; attempt: FeedAttempt }
  | { ok: false; failure: PlaylistLoadFailure; attempt: FeedAttempt };

/** The proxied form of a feed URL (same rules as streams: blob / same-origin / already-proxied stay direct). */
export function proxied(url: string, proxyBase: string | undefined): string {
  return resolveStreamUrl(url, proxyBase);
}

function pageProtocolOf(options: FeedFetchOptions): string | null {
  if (options.pageProtocol !== undefined) return options.pageProtocol;
  return typeof location === 'undefined' ? null : location.protocol;
}

/**
 * Fetches `url` and reads its whole body. Feeds are fetched DIRECTLY first
 * (a CORS-enabled https source needs no help) and only fall back to the
 * proxy when the direct request cannot complete at all — a CORS or
 * mixed-content block surfaces as a network error, never as an HTTP status.
 */
export async function fetchFeed(url: string, options: FeedFetchOptions = {}): Promise<FeedResult> {
  const clock = options.clock ?? Date.now;
  const base = options.proxyBase?.trim() ?? '';
  const viaProxy = proxied(url, base);
  const log = new AttemptLog(viaProxy !== url, clock(), clock);
  const deadline = new Deadline(options.timeoutMs ?? DEFAULT_FEED_TIMEOUT_MS, options.signal);
  try {
    return await run({ url, viaProxy, log, deadline, options });
  } finally {
    deadline.release();
  }
}

interface RunContext {
  url: string;
  /** The proxied form, equal to `url` when no proxy applies. */
  viaProxy: string;
  log: AttemptLog;
  deadline: Deadline;
  options: FeedFetchOptions;
}

function failed(ctx: RunContext, failure: PlaylistLoadFailure): FeedResult {
  return { ok: false, failure, attempt: ctx.log.snapshot() };
}

async function run(ctx: RunContext): Promise<FeedResult> {
  const connected = await connect(ctx);
  if (!('ok' in connected)) return failed(ctx, connected.failure);
  ctx.log.onResponse(connected.response);
  if (!connected.response.ok) return failed(ctx, httpStatus(connected.response.status));
  return readBody(ctx, connected.response);
}

/** The body, counted as it arrives so a timeout can report how far it got. */
async function readBody(ctx: RunContext, response: Response): Promise<FeedResult> {
  try {
    const body = await readCounting(response, (bytes) => {
      ctx.log.bytes = bytes;
    });
    return { ok: true, body, attempt: ctx.log.snapshot() };
  } catch {
    // The headers already arrived, so no CORS or mixed-content verdict can
    // explain this: the connection died mid-body (or ran out of time).
    const { elapsedMs, bytes } = ctx.log.snapshot();
    return failed(ctx, ctx.deadline.expired ? timedOut(elapsedMs, bytes) : UNREACHABLE);
  }
}

type Connected = { ok: true; response: Response } | { failure: PlaylistLoadFailure };

function request(ctx: RunContext, target: string): Promise<Response> {
  return (ctx.options.fetchImpl ?? fetch)(target, { signal: ctx.deadline.signal });
}

/** The direct request, or — when it cannot complete at all and a proxied form exists — that one. */
async function connect(ctx: RunContext): Promise<Connected> {
  try {
    return { ok: true, response: await request(ctx, ctx.url) };
  } catch (error) {
    const hopeless = ctx.viaProxy === ctx.url || ctx.deadline.expired;
    return hopeless ? { failure: failureFor(error, ctx) } : throughProxy(ctx);
  }
}

async function throughProxy(ctx: RunContext): Promise<Connected> {
  ctx.log.proxied = true;
  try {
    return { ok: true, response: await request(ctx, ctx.viaProxy) };
  } catch (error) {
    return { failure: failureFor(error, ctx) };
  }
}

function failureFor(error: unknown, ctx: RunContext): PlaylistLoadFailure {
  const { elapsedMs, bytes } = ctx.log.snapshot();
  if (ctx.deadline.expired) return timedOut(elapsedMs, bytes);
  return networkFailure(error, {
    url: ctx.url,
    pageProtocol: pageProtocolOf(ctx.options),
    proxyConfigured: ctx.viaProxy !== ctx.url,
    triedProxy: ctx.log.proxied,
  });
}
