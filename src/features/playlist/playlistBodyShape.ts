// What a 200 body actually is. A provider that answers a login page, an
// HTML error page or an Xtream JSON blob still answers 200, so "it
// downloaded" is not "it is a playlist": the shape facts below are both the
// NOT_A_PLAYLIST / EMPTY_BODY rule and the lines the diagnostics report
// quotes back ("#EXTM3U present: no / first line: <!DOCTYPE html>").
import { isExtInf, isHeader } from './m3uParser';
import { EMPTY_BODY, notAPlaylist, type PlaylistLoadFailure } from './playlistLoadFailure';

/** How many body lines the report quotes (redacted). */
export const REPORT_LINES = 3;

export interface PlaylistShape {
  hasHeader: boolean;
  extinfCount: number;
  /** The first non-blank lines, for the report. */
  firstLines: string[];
}

export const EMPTY_SHAPE: PlaylistShape = { hasHeader: false, extinfCount: 0, firstLines: [] };

/** Header presence, `#EXTINF` count and the opening lines of `text`. */
export function shapeOf(text: string): PlaylistShape {
  const lines = text.split(/\r?\n/);
  const shape: PlaylistShape = { hasHeader: false, extinfCount: 0, firstLines: [] };
  for (const raw of lines) {
    const line = raw.trim();
    if (line === '') continue;
    if (isHeader(line)) shape.hasHeader = true;
    if (isExtInf(line)) shape.extinfCount += 1;
    if (shape.firstLines.length < REPORT_LINES) shape.firstLines.push(line);
  }
  return shape;
}

/** The first non-blank line, or '' for an empty body. */
export function firstLineOf(shape: PlaylistShape): string {
  return shape.firstLines[0] ?? '';
}

/** EMPTY_BODY / NOT_A_PLAYLIST, or null when the body really is an M3U. */
export function bodyFailure(
  text: string,
  shape: PlaylistShape,
  contentType: string | null,
): PlaylistLoadFailure | null {
  if (text.trim() === '') return EMPTY_BODY;
  if (shape.hasHeader || shape.extinfCount > 0) return null;
  return notAPlaylist(contentType, firstLineOf(shape));
}
