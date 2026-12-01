import { describe, expect, it, vi } from 'vitest';
import { fetchBytes, fetchPlaylist, fetchPlaylistText, parseFeedUrl, proxied } from './playlistFetcher';

const M3U = '#EXTM3U url-tvg="http://e"\n#EXTINF:-1,A\nhttp://s/a.ts\n';

function responder(table: Readonly<Record<string, () => Response>>): typeof fetch {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    const match = Object.keys(table).find((key) => url.includes(key));
    if (match === undefined) throw new TypeError('Failed to fetch');
    return table[match]?.() ?? new Response('');
  }) as unknown as typeof fetch;
}

describe('playlistFetcher', () => {
  it('proxies only when a base is set', () => {
    expect(proxied('http://p/a b.m3u', '')).toBe('http://p/a b.m3u');
    expect(proxied('http://p/a b.m3u', undefined)).toBe('http://p/a b.m3u');
    expect(proxied('http://p/x?y=1', ' https://proxy/?url= ')).toBe(
      'https://proxy/?url=http%3A%2F%2Fp%2Fx%3Fy%3D1',
    );
  });

  it('accepts only absolute http(s) URLs with a host', () => {
    expect(parseFeedUrl(' http://p/list.m3u ')?.host).toBe('p');
    expect(parseFeedUrl('https://p')?.protocol).toBe('https:');
    expect(parseFeedUrl('ftp://p/list.m3u')).toBeNull();
    expect(parseFeedUrl('not-a-url')).toBeNull();
    expect(parseFeedUrl('http://')).toBeNull();
  });

  it('reports a URL that is not http(s) as INVALID_URL without a request', async () => {
    const fetchImpl = responder({});
    const result = await fetchPlaylist('ftp://p/list.m3u', { fetchImpl });
    expect(result).toMatchObject({ ok: false, failure: { kind: 'INVALID_URL' } });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('fetches directly first and records what answered', async () => {
    const fetchImpl = responder({
      'list.m3u': () => new Response(M3U, { headers: { 'content-type': 'audio/x-mpegurl' }, status: 200 }),
    });
    const result = await fetchPlaylist('http://p/list.m3u', { fetchImpl, clock: () => 0 });
    expect(result.ok).toBe(true);
    expect(result.attempt).toMatchObject({
      proxied: false,
      proxyConfigured: false,
      status: 200,
      contentType: 'audio/x-mpegurl',
      bytes: M3U.length,
    });
    if (result.ok) expect(result.shape).toMatchObject({ hasHeader: true, extinfCount: 1 });
  });

  it('falls back to the proxy on a network failure and marks the attempt proxied', async () => {
    const fetchImpl = responder({ 'https://cors/': () => new Response(M3U) });
    const result = await fetchPlaylist('http://p/blocked.m3u', { proxyBase: 'https://cors/', fetchImpl });
    expect(result.ok).toBe(true);
    expect(result.attempt).toMatchObject({ proxied: true, proxyConfigured: true });
    expect(fetchImpl).toHaveBeenLastCalledWith(
      'https://cors/http%3A%2F%2Fp%2Fblocked.m3u',
      expect.objectContaining({ signal: expect.anything() }),
    );
  });

  it('reports an HTTP error from the source as HTTP_STATUS, never retried through the proxy', async () => {
    const fetchImpl = responder({ 'http://p/bad': () => new Response('', { status: 403 }) });
    const result = await fetchPlaylist('http://p/bad', { proxyBase: 'https://cors/', fetchImpl });
    expect(result).toMatchObject({ ok: false, failure: { kind: 'HTTP_STATUS', status: 403 } });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    await expect(fetchPlaylistText('http://p/bad', { fetchImpl })).rejects.toThrow('HTTP 403 from provider');
  });

  it('blames CORS when the browser refuses and no proxy is configured', async () => {
    const result = await fetchPlaylist('https://p/list.m3u', {
      fetchImpl: responder({}),
      pageProtocol: 'https:',
    });
    expect(result).toMatchObject({ ok: false, failure: { kind: 'CORS_BLOCKED' } });
  });

  it('blames mixed content for an http feed on an https page with no proxy', async () => {
    const result = await fetchPlaylist('http://p/list.m3u', {
      fetchImpl: responder({}),
      pageProtocol: 'https:',
    });
    expect(result).toMatchObject({ ok: false, failure: { kind: 'MIXED_CONTENT' } });
  });

  it('blames CORS when the proxy fails too', async () => {
    const result = await fetchPlaylist('http://p/list.m3u', {
      fetchImpl: responder({}),
      proxyBase: 'https://cors/',
      pageProtocol: 'https:',
    });
    expect(result).toMatchObject({ ok: false, failure: { kind: 'CORS_BLOCKED' } });
    expect(result.attempt.proxied).toBe(true);
  });

  it('reports a non-network throw as UNREACHABLE', async () => {
    const fetchImpl = vi.fn(() => Promise.reject(new RangeError('nope'))) as unknown as typeof fetch;
    const result = await fetchPlaylist('http://p/list.m3u', { fetchImpl });
    expect(result).toMatchObject({ ok: false, failure: { kind: 'UNREACHABLE' } });
  });

  it('reports an empty body and a body that is not a playlist', async () => {
    const empty = await fetchPlaylist('http://p/e.m3u', {
      fetchImpl: responder({ 'e.m3u': () => new Response('   \n') }),
    });
    expect(empty).toMatchObject({ ok: false, failure: { kind: 'EMPTY_BODY' } });
    const html = await fetchPlaylist('http://p/h.m3u', {
      fetchImpl: responder({
        'h.m3u': () =>
          new Response('<!DOCTYPE html>\n<html>login</html>', {
            headers: { 'content-type': 'text/html' },
          }),
      }),
    });
    expect(html).toMatchObject({
      ok: false,
      failure: { kind: 'NOT_A_PLAYLIST', contentType: 'text/html', firstLine: '<!DOCTYPE html>' },
    });
  });

  it('times out with how long it waited and how much arrived', async () => {
    const fetchImpl = vi.fn(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
        }),
    ) as unknown as typeof fetch;
    const result = await fetchPlaylist('http://p/slow.m3u', { fetchImpl, timeoutMs: 5 });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.failure.kind).toBe('TIMED_OUT');
      if (result.failure.kind === 'TIMED_OUT') expect(result.failure.bytesReceived).toBe(0);
    }
  });

  it('blames nothing it cannot prove when the body dies after the headers', async () => {
    // A CORS or mixed-content verdict is impossible here: the response arrived.
    const fetchImpl = vi.fn(
      async () =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(new TextEncoder().encode('#EXTM3U\n'));
              controller.error(new TypeError('network error'));
            },
          }),
        ),
    ) as unknown as typeof fetch;
    const result = await fetchPlaylist('http://p/list.m3u', { fetchImpl, pageProtocol: 'https:' });
    expect(result).toMatchObject({ ok: false, failure: { kind: 'UNREACHABLE' } });
  });

  it('fetches bytes and forwards an abort signal', async () => {
    const controller = new AbortController();
    const fetchImpl = vi.fn(async () => new Response(new Uint8Array([1, 2, 3]))) as unknown as typeof fetch;
    const bytes = await fetchBytes('http://e/epg.xml.gz', 'EPG', { fetchImpl, signal: controller.signal });
    expect([...bytes]).toEqual([1, 2, 3]);
    const failing = responder({ 'http://e/x': () => new Response('', { status: 404 }) });
    await expect(fetchBytes('http://e/x', 'EPG', { fetchImpl: failing })).rejects.toThrow(
      'HTTP 404 from provider while downloading EPG',
    );
  });

  it('passes the caller abort through to the request', async () => {
    const controller = new AbortController();
    const fetchImpl = vi.fn(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
        }),
    ) as unknown as typeof fetch;
    const pending = fetchPlaylist('http://p/list.m3u', { fetchImpl, signal: controller.signal });
    controller.abort();
    // A caller's own abort is not a provider verdict: it stays UNREACHABLE.
    expect(await pending).toMatchObject({ ok: false, failure: { kind: 'UNREACHABLE' } });
  });
});
