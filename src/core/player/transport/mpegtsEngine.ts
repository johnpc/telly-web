// mpegts.js transport: raw MPEG-TS over HTTP (the IPTV default) demuxed in a
// worker and fed to MSE. The fixture channels are `.ts` FILES served with
// Range support, so a ranged-GET probe decides the mode: a Content-Length
// means a finite file (`isLive: false`, seekable); chunked / no length means a
// live pipe (`isLive: true`, no latency chasing — see mpegtsConfig). `lazyLoad`
// is off so a file keeps streaming like a channel instead of pausing its
// download. The transport also answers two resilience questions the engine
// cannot read off the element: `receiving()` (bytes still arrive — the loader's
// speed sample, so a stall is told apart from a runway build) and an
// EMPTY_STREAM error when the body ends before any media was in it. The
// library is imported on first use so the bundle stays small.
import type Mpegts from 'mpegts.js';
import type { LoadOptions } from '../engine/PlayerEngine';
import { attachBufferGate } from '../gate/gateWiring';
import { isLivePipe } from './mpegtsConfig';
import { speedOf, startPlayer, wireMpegts } from './mpegtsWiring';
import { NO_TRACKS, type TrackSnapshot } from '../engine/trackModels';
import type { Transport, TransportListener } from './transport';
import type { UrlProbe } from '../probe/urlProbe';
import { probeUrl } from '../probe/urlProbe';

import type { MpegtsModule } from './mpegtsWiring';

export type { MpegtsModule } from './mpegtsWiring';
export type MpegtsLoader = () => Promise<MpegtsModule>;

const importMpegts: MpegtsLoader = async () => (await import('mpegts.js')).default;

export class MpegtsTransport implements Transport {
  readonly kind = 'mpegts';
  readonly tracks: TrackSnapshot = NO_TRACKS;
  private player: Mpegts.Player | null = null;
  private detachGate: () => void = () => undefined;
  private generation = 0;

  constructor(
    private readonly loadLib: MpegtsLoader = importMpegts,
    private readonly probe: (url: string) => Promise<UrlProbe> = probeUrl,
  ) {}

  async load(
    video: HTMLVideoElement,
    url: string,
    options: LoadOptions,
    listener: TransportListener,
  ): Promise<void> {
    const generation = ++this.generation;
    const [lib, probe] = await Promise.all([this.loadLib(), this.probe(url)]);
    if (generation !== this.generation) return;
    const live = isLivePipe(options, probe);
    const player = startPlayer(lib, video, url, live, options);
    this.player = player;
    // A live pipe's buffered end is not its end until the download finishes (see `runwayReady`):
    // a provider's one-stream slate does finish, and must play out to Ended to be recognised.
    const finished = wireMpegts(player, lib.Events, listener);
    // A finite file's end is real at once; a live pipe's only once it finished. Nothing more arrives after LOADING_COMPLETE.
    this.detachGate = attachBufferGate(video, options, () => !live || finished(), finished).detach;
    listener.onTracksChanged(NO_TRACKS);
  }

  /** The loader's last-second speed: 0 KB/s means the provider has gone quiet (the stall detector's byte-level fact). */
  receiving(): boolean {
    return speedOf(this.player?.statisticsInfo) > 0;
  }

  stop(): void {
    this.generation += 1;
    this.detachGate();
    this.detachGate = () => undefined;
    const player = this.player;
    this.player = null;
    if (player === null) return;
    player.pause();
    player.unload();
    player.detachMediaElement();
    player.destroy();
  }

  /** A single-program TS has nothing to pick; the quick-bar shows the pickers empty. */
  selectVideo(): void {
    return undefined;
  }

  selectAudio(): void {
    return undefined;
  }

  selectText(): void {
    return undefined;
  }
}
