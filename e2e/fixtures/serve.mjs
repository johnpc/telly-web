#!/usr/bin/env node
// Hermetic fixture server for the acceptance suite: serves the generated
// static site (gen-fixtures.mjs --out e2e/fixtures/site) on 127.0.0.1:8090
// with CORS + Range support, exactly like GitHub Pages does for the public
// demo. Nothing in a scenario may reach the network beyond this host.
//
// FIXTURE_THROTTLE=realtime paces every `*.ts` stream body at the stream's own
// bitrate (size ÷ PCR span), in 188-byte-aligned chunks every 100 ms, so the
// buffer gate is exercised on a ~1× pipe like a real provider's instead of a
// disk-speed burst. FIXTURE_PREROLL_SEC=N (default 0) sends the first N
// seconds of media at once, imitating a provider's pre-roll burst. Ranges
// still work (the container sniff reads the first 1504 bytes); playlists, EPG,
// logos and MP4 are never paced. The mode is announced on every `.ts` response
// as `X-Fixture-Throttle: realtime; preroll=N` so a leg can prove its server.
//
// Misbehaving providers need no env: `/broken/*`, `/flaky/*`, `/nocors/*`
// (playlist faults, ./misbehaving.mjs) and the path-addressed stream fault
// catalog `/iffy/<profile>/…` (./iffy/router.mjs, docs/stream-resilience.md).
import { createServer } from 'node:http';
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { join, extname, normalize } from 'node:path';
import { createIffy } from './iffy/router.mjs';
import { misbehavingProviders, withoutCors } from './misbehaving.mjs';
import { alignDown, bytesPerSecondOf } from './tsRate.mjs';

const ROOT = new URL('./site/', import.meta.url).pathname;
const PORT = Number(process.env.FIXTURE_PORT ?? 8090);
const THROTTLED = process.env.FIXTURE_THROTTLE === 'realtime';
const PREROLL_SEC = Number(process.env.FIXTURE_PREROLL_SEC ?? 0);
const TICK_MS = 100;
const TYPES = {
  '.m3u': 'audio/x-mpegurl',
  '.m3u8': 'application/vnd.apple.mpegurl',
  '.xml': 'application/xml',
  '.gz': 'application/gzip',
  '.ts': 'video/mp2t',
  '.mp4': 'video/mp4',
  '.png': 'image/png',
  '.html': 'text/html',
};

// ---- real-time pacing (FIXTURE_THROTTLE) -------------------------------------
const rates = new Map();
/** Bytes per second of a `.ts` fixture, computed once from its PCR span. */
function bytesPerSecond(path) {
  const known = rates.get(path);
  if (known !== undefined) return known;
  const rate = bytesPerSecondOf(readFileSync(path), path);
  rates.set(path, rate);
  console.info(`paced ${path.slice(ROOT.length)}: ${(rate / 1024).toFixed(1)} KB/s`);
  return rate;
}

/** Writes `buf` (bytes `fileStart..` of the file) at `rate` B/s after an instant pre-roll; stops when the client goes. */
function pace(res, buf, fileStart, rate) {
  const preroll = Math.round(rate * PREROLL_SEC);
  const t0 = Date.now();
  let sent = 0;
  let timer = null;
  res.on('close', () => clearTimeout(timer));
  res.on('error', () => clearTimeout(timer));
  const tick = () => {
    if (res.destroyed) return;
    const due = Math.min(buf.length, preroll + Math.floor((rate * (Date.now() - t0)) / 1000));
    const upto = due === buf.length ? due : alignDown(due, fileStart);
    if (upto > sent) {
      res.write(buf.subarray(sent, upto));
      sent = upto;
    }
    if (sent >= buf.length) return res.end();
    timer = setTimeout(tick, TICK_MS);
  };
  tick();
}

/** Sends the body: paced for a `.ts` in throttle mode, streamed from disk otherwise. */
function sendBody(res, path, start, end) {
  if (!THROTTLED || extname(path) !== '.ts') return createReadStream(path, { start, end }).pipe(res);
  pace(res, readFileSync(path).subarray(start, end + 1), start, bytesPerSecond(path));
}

// ---- the fault catalog's source: News One re-encoded with a 2 s GOP (keyframe-aligned HLS segments) --
const SOURCE = new URL('./streams/iffy-source.ts', import.meta.url).pathname;
const sourceBytes = readFileSync(SOURCE);
const iffy = createIffy(sourceBytes, bytesPerSecondOf(sourceBytes, SOURCE));
const misbehaving = misbehavingProviders(ROOT);

createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', '*');
  res.setHeader(
    'Access-Control-Expose-Headers',
    'Content-Length, Content-Range, Accept-Ranges, X-Fixture-Throttle',
  );
  if (req.method === 'OPTIONS') return res.writeHead(204).end();
  if (misbehaving.serve(url.pathname, res) || iffy(req, res, url.pathname)) return undefined;
  const plain = withoutCors(url.pathname, res) ?? decodeURIComponent(url.pathname);
  const path = normalize(join(ROOT, plain));
  if (!path.startsWith(ROOT) || !existsSync(path) || statSync(path).isDirectory())
    return res.writeHead(404).end();
  const size = statSync(path).size;
  res.setHeader('Content-Type', TYPES[extname(path)] ?? 'application/octet-stream');
  res.setHeader('Accept-Ranges', 'bytes');
  if (THROTTLED && extname(path) === '.ts') {
    res.setHeader('X-Fixture-Throttle', `realtime; preroll=${PREROLL_SEC}`);
  }
  const range = /bytes=(\d*)-(\d*)/.exec(req.headers.range ?? '');
  if (range) {
    const start = range[1] ? Number(range[1]) : 0;
    const end = range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${size}`,
      'Content-Length': end - start + 1,
    });
    return sendBody(res, path, start, end);
  }
  res.writeHead(200, { 'Content-Length': size });
  sendBody(res, path, 0, size - 1);
}).listen(PORT, '127.0.0.1', () =>
  console.info(
    `fixture server on http://127.0.0.1:${PORT}${THROTTLED ? ` (streams paced at real-time rate, pre-roll ${PREROLL_SEC} s)` : ''}`,
  ),
);
