import { describe, expect, it } from 'vitest';
import { redactLine, redactUrl, REDACTED } from './redactUrl';

describe('redactUrl', () => {
  it('keeps the shape and drops the Xtream path credentials', () => {
    expect(redactUrl('http://provider.tv:8080/live/johnny/s3cret/1234.ts')).toBe(
      'http://provider.tv:8080/live/***/***/1234.ts',
    );
    // The bare shape without a kind keyword is the same credential pair.
    expect(redactUrl('http://provider.tv/johnny/s3cret/1234')).toBe('http://provider.tv/***/***/1234');
  });

  it('redacts the usual query keys and the userinfo, keeping harmless params', () => {
    expect(redactUrl('http://p/get.php?username=johnny&password=s3cret&type=m3u_plus&output=ts')).toBe(
      'http://p/get.php?username=***&password=***&type=m3u_plus&output=ts',
    );
    expect(redactUrl('http://p/x?token=abc&sig=def&mac=00:11&page=2')).toBe(
      'http://p/x?token=***&sig=***&mac=***&page=2',
    );
    const userinfo = redactUrl('http://johnny:s3cret@p/list.m3u');
    expect(userinfo).toContain(`${REDACTED}:${REDACTED}@`);
    expect(userinfo).not.toContain('s3cret');
  });

  it('leaves a short, credential-free URL readable', () => {
    expect(redactUrl('http://127.0.0.1:8090/playlist.m3u')).toBe('http://127.0.0.1:8090/playlist.m3u');
    expect(redactUrl('https://example.com/iptv/list.m3u')).toBe('https://example.com/iptv/list.m3u');
  });

  it('never echoes something that is not a URL, and says when there is nothing', () => {
    expect(redactUrl('johnny:s3cret')).toBe('<not a URL>');
    expect(redactUrl(null)).toBe('none');
    expect(redactUrl('   ')).toBe('none');
  });

  it('redacts every URL inside a playlist line', () => {
    const line = '#EXTINF:-1 tvg-logo="http://p/live/u/p/logo.png",A';
    expect(redactLine(line)).toBe('#EXTINF:-1 tvg-logo="http://p/live/***/***/logo.png",A');
    expect(redactLine('http://p/live/johnny/s3cret/9.ts')).not.toContain('s3cret');
    expect(redactLine('plain text')).toBe('plain text');
  });
});
