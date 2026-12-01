// Turning what a browser tells us into the typed cause. A browser never
// says "CORS": a blocked request, a mixed-content block and a refused
// connection all surface as the SAME bare `TypeError: Failed to fetch`, so
// the cause has to be reasoned out from the scheme pair and whether a proxy
// was available — which is exactly the information the generic
// "Could not load the playlist" message used to throw away.
import { CORS_BLOCKED, MIXED_CONTENT, type PlaylistLoadFailure, UNREACHABLE } from './playlistLoadFailure';

/** What the classifier needs to know about the attempt that failed. */
export interface NetworkContext {
  url: string;
  /** `location.protocol` of the page ("https:"), or null off a document (tests, workers). */
  pageProtocol: string | null;
  proxyConfigured: boolean;
  /** True once the proxied form has also failed. */
  triedProxy: boolean;
}

const NETWORK_MESSAGE = /failed to fetch|fetch failed|load failed|networkerror|network error/i;

/** A transport-level failure (no HTTP response at all), as every engine words it. */
export function isNetworkError(error: unknown): boolean {
  if (error instanceof TypeError) return true;
  return error instanceof Error && NETWORK_MESSAGE.test(error.message);
}

/** An https page may not fetch an http feed at all; the proxy is the only way through. */
export function isMixedContent(ctx: Pick<NetworkContext, 'url' | 'pageProtocol'>): boolean {
  return ctx.pageProtocol === 'https:' && /^http:/i.test(ctx.url);
}

/**
 * The typed cause of a request that never produced a response: mixed content
 * where the schemes say so, CORS_BLOCKED where the browser refused and no
 * proxy saved it, UNREACHABLE where the failure was not a network one.
 */
export function networkFailure(error: unknown, ctx: NetworkContext): PlaylistLoadFailure {
  if (!isNetworkError(error)) return UNREACHABLE;
  if (!ctx.proxyConfigured && isMixedContent(ctx)) return MIXED_CONTENT;
  if (ctx.proxyConfigured && !ctx.triedProxy) return UNREACHABLE;
  return CORS_BLOCKED;
}
