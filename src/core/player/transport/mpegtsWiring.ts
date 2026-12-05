// mpegts.js event wiring and player construction, split from `mpegtsEngine.ts`
// so the transport itself stays a lifecycle: errors (with the HTTP status when
// the provider refused), MEDIA_INFO → stream details, LOADING_COMPLETE → the
// end is real (and an EMPTY_STREAM error when no media ever arrived), and the
// loader's speed sample the stall detector reads.
import type Mpegts from 'mpegts.js';
import type { LoadOptions } from '../engine/PlayerEngine';
import {
  detailsOf,
  EMPTY_STREAM,
  mpegtsConfig,
  mpegtsErrorMessage,
  type MpegtsErrorInfo,
} from './mpegtsConfig';
import type { TransportListener } from './transport';

export type MpegtsModule = typeof Mpegts;

/** Wires the library's events; returns `finished()` = the download completed (a live pipe's end is then real). */
export function wireMpegts(
  player: Mpegts.Player,
  events: Mpegts.Events,
  listener: TransportListener,
): () => boolean {
  let sawMedia = false;
  let finished = false;
  player.on(events.ERROR, (type: string, detail: string, info?: MpegtsErrorInfo) =>
    listener.onError(mpegtsErrorMessage(type, detail, info)),
  );
  player.on(events.MEDIA_INFO, (info: Mpegts.MSEPlayerMediaInfo) => {
    sawMedia = true;
    listener.onDetails(detailsOf(info));
  });
  player.on(events.LOADING_COMPLETE, () => {
    finished = true;
    if (!sawMedia) listener.onError(EMPTY_STREAM);
  });
  return () => finished;
}

/** KB/s the loader saw in the last second (the MSE player's statistics; a native player reports none). */
export function speedOf(info: Mpegts.Player['statisticsInfo'] | undefined): number {
  return info !== undefined && 'speed' in info && typeof info.speed === 'number' ? info.speed : 0;
}

export function startPlayer(
  lib: MpegtsModule,
  video: HTMLVideoElement,
  url: string,
  isLive: boolean,
  options: LoadOptions,
): Mpegts.Player {
  const player = lib.createPlayer({ type: 'mpegts', url, isLive, cors: true }, mpegtsConfig(isLive));
  player.attachMediaElement(video);
  player.load();
  if (!isLive && options.startPositionMs !== undefined) player.currentTime = options.startPositionMs / 1000;
  return player;
}
